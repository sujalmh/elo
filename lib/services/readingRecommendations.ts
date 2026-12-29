// Server-only Reading recommendations: deterministic candidate pool (own finished/shelf books +
// Crewmates' finished books + Open Library subject/author matches), deterministic ranking with
// grounded reasons (no LLM call), in-memory L1 cache + persistent `reading_recommendation_cache`
// by user + shelf/Crew fingerprint with expiry. Recommendations never include books already on
// the learner's shelf. Cache read/write failures are skipped gracefully.

import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ReadingRecommendation } from '@/lib/contracts';
import { getActiveMembership } from '@/lib/authz';
import {
  MANUAL_PROVIDER,
  OPEN_LIBRARY_PROVIDER,
  encodeBookId,
  isReadingSkillName,
  mapOpenLibraryDocsWithSubjects,
  parseBookId,
} from '@/lib/domain/reading';
import {
  RECOMMENDATION_COUNT,
  RECOMMENDATION_POOL_MAX,
  RECOMMENDATION_QUERY_MAX,
  buildRecommendationPool,
  collapseText,
  normalizeRecommendationKey,
  recommendationQueries,
  selectRecommendations,
  type RecommendationCandidate,
  type RecommendationQuery,
  type RecommendationSeed,
} from '@/lib/domain/readingRecommendations';
import { proofDateFor } from '@/lib/scoring/calendar';

const OPEN_LIBRARY_SEARCH_URL = 'https://openlibrary.org/search.json';
const OPEN_LIBRARY_TIMEOUT_MS = 3000;
const OPEN_LIBRARY_RESULTS_PER_QUERY = 6;
export const RECOMMENDATION_CACHE_TTL_MS = 30 * 60_000;
const CACHE_MAX_ENTRIES = 500;

const BOOK_CACHE_COLUMNS =
  'id, provider, provider_key, title, authors, cover_url, page_count, subjects, isbn13, first_publish_year';

interface BookCacheLite {
  id: string;
  provider: string;
  provider_key: string;
  title: string;
  authors: string[] | null;
  cover_url: string | null;
  page_count: number | null;
  subjects: string[] | null;
  isbn13?: string | null;
  first_publish_year?: number | null;
}

export interface RecommendationEntryRow {
  id: string;
  book_id: string | null;
  title: string;
  authors: string[] | null;
  cover_url: string | null;
  total_pages: number | null;
  status: 'want' | 'reading' | 'finished';
  updated_at?: string;
}

interface CrewFinishedRow {
  id: string;
  user_id: string;
  book_id: string | null;
  title: string;
  authors: string[] | null;
  cover_url: string | null;
  total_pages: number | null;
}

interface CrewMemberLite {
  user_id: string;
}

interface CrewProfileLite {
  id: string;
  display_name: string;
  share_reading: boolean | null;
}

interface CrewSkillLite {
  id: string;
  user_id: string;
  name: string;
}

export interface ReadingRecommendationDeps {
  /** Test seam for Open Library requests. */
  fetcher?: typeof fetch;
}

const recommendationCache = new Map<string, { expiresAt: number; value: ReadingRecommendation[] }>();

/** Clear the in-memory L1 recommendation cache (tests / explicit refresh). */
export function clearReadingRecommendationCache(): void {
  recommendationCache.clear();
}

function errorCodeOf(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) return String((error as { code?: unknown }).code);
  return error instanceof Error ? error.name : 'unknown';
}

function providerOf(cache: BookCacheLite | null | undefined): 'openlibrary' | 'manual' | null {
  if (!cache) return null;
  return cache.provider === OPEN_LIBRARY_PROVIDER || cache.provider === MANUAL_PROVIDER ? cache.provider : null;
}

export function recommendationFingerprint(input: {
  skillId: string;
  entries: readonly RecommendationEntryRow[];
  seeds: readonly RecommendationSeed[];
  now: Date;
}): string {
  const raw = JSON.stringify({
    date: proofDateFor(input.now),
    skillId: input.skillId,
    own: input.entries
      .map((entry) => [entry.id, entry.status, entry.book_id ?? '', entry.title, entry.updated_at ?? ''])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    crew: input.seeds
      .filter((seed) => seed.key.startsWith('crew:'))
      .map((seed) => [seed.key, seed.title, seed.crewmateName ?? ''])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  });
  return createHash('sha256').update(raw, 'utf8').digest('hex');
}

function cacheKeyFor(userId: string, fingerprint: string): string {
  return `${userId}|${fingerprint}`;
}

function remember(key: string, value: ReadingRecommendation[], nowMs: number = Date.now()): void {
  if (recommendationCache.size >= CACHE_MAX_ENTRIES) {
    const oldest = recommendationCache.keys().next().value;
    if (oldest) recommendationCache.delete(oldest);
  }
  recommendationCache.set(key, { expiresAt: nowMs + RECOMMENDATION_CACHE_TTL_MS, value });
}

function isRecommendationList(value: unknown): value is ReadingRecommendation[] {
  if (!Array.isArray(value)) return false;
  return value.every((item) => {
    if (!item || typeof item !== 'object') return false;
    const record = item as Record<string, unknown>;
    return (
      typeof record.bookId === 'string' &&
      typeof record.title === 'string' &&
      typeof record.reason === 'string' &&
      Array.isArray(record.authors)
    );
  });
}

async function readPersistentRecommendationCache(
  admin: SupabaseClient,
  userId: string,
  fingerprint: string,
): Promise<ReadingRecommendation[] | null> {
  try {
    if (typeof (admin as { from?: unknown }).from !== 'function') return null;
    const { data, error } = await admin
      .from('reading_recommendation_cache')
      .select('recommendations_json, expires_at')
      .eq('user_id', userId)
      .eq('fingerprint', fingerprint)
      .maybeSingle();
    if (error) {
      console.error('[reading] recommendation cache read failed (skipping cache)', { code: error.code });
      return null;
    }
    if (!data || typeof data !== 'object') return null;
    const row = data as { recommendations_json?: unknown; expires_at?: unknown };
    const expiresMs = typeof row.expires_at === 'string' ? Date.parse(row.expires_at) : NaN;
    if (!Number.isFinite(expiresMs) || expiresMs <= Date.now()) return null;
    if (!isRecommendationList(row.recommendations_json)) return null;
    return row.recommendations_json;
  } catch (error) {
    console.error('[reading] recommendation cache read threw (skipping cache)', {
      code: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}

async function writePersistentRecommendationCache(
  admin: SupabaseClient,
  userId: string,
  fingerprint: string,
  recommendations: ReadingRecommendation[],
): Promise<void> {
  try {
    if (typeof (admin as { from?: unknown }).from !== 'function') return;
    const nowMs = Date.now();
    const { error } = await admin.from('reading_recommendation_cache').upsert(
      {
        user_id: userId,
        fingerprint,
        recommendations_json: recommendations,
        created_at: new Date(nowMs).toISOString(),
        expires_at: new Date(nowMs + RECOMMENDATION_CACHE_TTL_MS).toISOString(),
      },
      { onConflict: 'user_id,fingerprint' },
    );
    if (error) console.error('[reading] recommendation cache write failed', { code: error.code });
  } catch (error) {
    console.error('[reading] recommendation cache write threw', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
}

async function fetchOpenLibraryCandidates(
  query: RecommendationQuery,
  fetcher: typeof fetch,
): Promise<RecommendationCandidate[]> {
  try {
    const url = `${OPEN_LIBRARY_SEARCH_URL}?q=${encodeURIComponent(query.q)}&limit=${OPEN_LIBRARY_RESULTS_PER_QUERY}&fields=key,title,author_name,cover_i,number_of_pages_median,isbn,first_publish_year,subject`;
    const response = await fetcher(url, {
      signal: AbortSignal.timeout(OPEN_LIBRARY_TIMEOUT_MS),
      headers: { Accept: 'application/json', 'User-Agent': 'Elo/1.0 (reading-recommendations)' },
    });
    if (!response.ok) return [];
    const json = await response.json().catch(() => null);
    return mapOpenLibraryDocsWithSubjects(json, OPEN_LIBRARY_RESULTS_PER_QUERY).map((doc) => ({
      bookId: doc.bookId,
      title: doc.title,
      authors: doc.authors,
      coverUrl: doc.coverUrl,
      pageCount: doc.pageCount,
      subjects: doc.subjects,
      seedKeys: [query.seedKey],
      crewSource: null,
      isbn13: doc.isbn13,
      firstPublishYear: doc.firstPublishYear,
    }));
  } catch {
    return [];
  }
}

async function computeReadingRecommendations(input: {
  userId: string;
  skillId: string;
  entries: readonly RecommendationEntryRow[];
  admin: SupabaseClient;
  now: Date;
  deps: ReadingRecommendationDeps;
}): Promise<ReadingRecommendation[]> {
  const { userId, skillId, entries, admin, now, deps } = input;
  const rawCandidates: RecommendationCandidate[] = [];
  const seeds: RecommendationSeed[] = [];

  /* ---- 1. Own shelf/entries: exclusion set + seeds from finished books (else shelf) ---- */
  const ownCacheIds = [...new Set(entries.map((entry) => entry.book_id).filter((id): id is string => Boolean(id)))];
  const ownCacheRows =
    ownCacheIds.length > 0
      ? ((await admin.from('book_cache').select(BOOK_CACHE_COLUMNS).in('id', ownCacheIds)).data as BookCacheLite[] | null) ??
        []
      : [];
  const ownCacheById = new Map(ownCacheRows.map((row) => [row.id, row]));

  const excludeBookIds = new Set<string>();
  const excludeTitles = new Set<string>();
  for (const entry of entries) {
    const cache = entry.book_id ? ownCacheById.get(entry.book_id) ?? null : null;
    const provider = providerOf(cache);
    if (cache && provider) excludeBookIds.add(encodeBookId(provider, cache.provider_key));
    excludeTitles.add(normalizeRecommendationKey(entry.title));
  }

  const finishedEntries = entries.filter((entry) => entry.status === 'finished');
  const ownSeedEntries = finishedEntries.length > 0 ? finishedEntries : entries;
  for (const entry of ownSeedEntries) {
    const cache = entry.book_id ? ownCacheById.get(entry.book_id) ?? null : null;
    seeds.push({
      key: `own:${entry.id}`,
      title: entry.title,
      authors: (entry.authors && entry.authors.length > 0 ? entry.authors : cache?.authors ?? []).map(collapseText).filter(Boolean),
      subjects: cache?.subjects ?? [],
      kind: entry.status === 'finished' ? 'finished' : 'shelf',
      crewmateName: null,
    });
  }

  /* ---- 2. Crewmates' finished books (privacy: Reading skill + shareReading !== false) ---- */
  const membership = await getActiveMembership(userId, admin);
  if (membership?.crewId) {
    const { data: membersData } = await admin
      .from('crew_members')
      .select('user_id')
      .eq('crew_id', membership.crewId)
      .eq('active', true)
      .order('joined_at', { ascending: true });
    const otherIds = ((membersData ?? []) as CrewMemberLite[])
      .map((row) => row.user_id)
      .filter((id) => typeof id === 'string' && id !== userId);

    if (otherIds.length > 0) {
      const [{ data: profilesData }, { data: skillsData }] = await Promise.all([
        admin.from('profiles').select('id, display_name, share_reading').in('id', otherIds),
        admin.from('skills').select('id, user_id, name').in('user_id', otherIds).eq('active', true),
      ]);
      const profileById = new Map(
        ((profilesData ?? []) as CrewProfileLite[]).map((row) => [row.id, row]),
      );
      const readingUserIds = new Set(
        ((skillsData ?? []) as CrewSkillLite[])
          .filter((row) => isReadingSkillName(row.name))
          .map((row) => row.user_id),
      );
      const readerIds = otherIds.filter(
        (id) => readingUserIds.has(id) && profileById.get(id)?.share_reading !== false,
      );

      if (readerIds.length > 0) {
        const { data: crewEntriesData } = await admin
          .from('reading_entries')
          .select('id, user_id, book_id, title, authors, cover_url, total_pages, status')
          .in('user_id', readerIds)
          .eq('status', 'finished')
          .order('updated_at', { ascending: false })
          .limit(12);
        const crewEntries = (crewEntriesData ?? []) as CrewFinishedRow[];
        const crewBookIds = [
          ...new Set(crewEntries.map((row) => row.book_id).filter((id): id is string => Boolean(id))),
        ];
        const crewCacheRows =
          crewBookIds.length > 0
            ? ((await admin.from('book_cache').select(BOOK_CACHE_COLUMNS).in('id', crewBookIds)).data as
                | BookCacheLite[]
                | null) ?? []
            : [];
        const crewCacheById = new Map(crewCacheRows.map((row) => [row.id, row]));

        for (const row of crewEntries) {
          const cache = row.book_id ? crewCacheById.get(row.book_id) ?? null : null;
          const provider = providerOf(cache);
          const profile = profileById.get(row.user_id);
          const crewmateName = collapseText(profile?.display_name) || 'A Crewmate';
          const cacheAuthors = (cache?.authors ?? []).map(collapseText).filter(Boolean);
          const authors = (row.authors && row.authors.length > 0 ? row.authors : cacheAuthors).map(collapseText).filter(Boolean);
          const subjects = cache?.subjects ?? [];
          const seedKey = `crew:${row.id}`;
          seeds.push({
            key: seedKey,
            title: row.title || cache?.title || 'Book',
            authors,
            subjects,
            kind: 'crew_finished',
            crewmateName,
          });
          if (cache && provider) {
            const title = collapseText(row.title || cache.title);
            rawCandidates.push({
              bookId: encodeBookId(provider, cache.provider_key),
              title,
              authors,
              coverUrl: row.cover_url ?? cache.cover_url ?? null,
              pageCount: cache.page_count ?? row.total_pages ?? null,
              subjects,
              seedKeys: [seedKey],
              crewSource: { crewmateName, title },
              isbn13: cache.isbn13 ?? null,
              firstPublishYear: cache.first_publish_year ?? null,
            });
          }
        }
      }
    }
  }

  /* ---- 3. L1 in-memory cache then persistent DB cache keyed by user + day/shelf fingerprint ---- */
  const fingerprint = recommendationFingerprint({ skillId, entries, seeds, now });
  const cacheKey = cacheKeyFor(userId, fingerprint);
  const cached = recommendationCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  const persisted = await readPersistentRecommendationCache(admin, userId, fingerprint);
  if (persisted) {
    remember(cacheKey, persisted);
    return persisted;
  }

  /* ---- 4. Open Library subject/author candidates from own + Crew seeds ---- */
  const queries = recommendationQueries(seeds, RECOMMENDATION_QUERY_MAX);
  if (queries.length > 0) {
    const fetcher = deps.fetcher ?? fetch;
    const lists = await Promise.all(queries.map((query) => fetchOpenLibraryCandidates(query, fetcher)));
    for (const list of lists) rawCandidates.push(...list);
  }

  /* ---- 5. Deterministic pool: exclude shelf titles/bookIds, dedupe, rank, cap 12 ---- */
  const pool = buildRecommendationPool({
    candidates: rawCandidates,
    excludeBookIds,
    excludeTitles,
    seeds,
    max: RECOMMENDATION_POOL_MAX,
  });
  if (pool.length === 0) {
    remember(cacheKey, []);
    await writePersistentRecommendationCache(admin, userId, fingerprint, []);
    return [];
  }

  // Cache Open Library pool entries so a tapped recommendation can be added by bookId via
  // POST /api/reading/entries (best-effort; never breaks recommendations).
  const cacheRows = pool.flatMap((candidate) => {
    if (!candidate.bookId.startsWith(`${OPEN_LIBRARY_PROVIDER}:`)) return [];
    const parsed = parseBookId(candidate.bookId);
    if (!parsed) return [];
    return [
      {
        provider: OPEN_LIBRARY_PROVIDER,
        provider_key: parsed.providerKey,
        title: candidate.title.slice(0, 240),
        authors: candidate.authors,
        cover_url: candidate.coverUrl,
        page_count: candidate.pageCount,
        isbn13: candidate.isbn13 ?? null,
        first_publish_year: candidate.firstPublishYear ?? null,
        subjects: candidate.subjects,
        fetched_at: new Date().toISOString(),
      },
    ];
  });
  if (cacheRows.length > 0) {
    const { error } = await admin.from('book_cache').upsert(cacheRows, { onConflict: 'provider,provider_key' });
    if (error) console.error('[reading] recommendation cache upsert failed', { code: error.code });
  }

  /* ---- 6. Deterministic ranking + grounded reasons (no LLM in the hot path) ---- */
  const recommendations = selectRecommendations({
    pool,
    seeds,
    aiPicks: null,
    count: RECOMMENDATION_COUNT,
  });
  remember(cacheKey, recommendations);
  await writePersistentRecommendationCache(admin, userId, fingerprint, recommendations);
  return recommendations;
}

/**
 * Top 3 Reading recommendations for one learner (never throws for Open Library/cache failures;
 * deterministic with no LLM call). Empty when there are no finished/shelf books or candidates.
 */
export async function getReadingRecommendations(input: {
  userId: string;
  skillId: string;
  entries: readonly RecommendationEntryRow[];
  admin: SupabaseClient;
  now?: Date;
  deps?: ReadingRecommendationDeps;
}): Promise<ReadingRecommendation[]> {
  try {
    return await computeReadingRecommendations({
      userId: input.userId,
      skillId: input.skillId,
      entries: input.entries,
      admin: input.admin,
      now: input.now ?? new Date(),
      deps: input.deps ?? {},
    });
  } catch (error) {
    console.error('[reading] recommendations skipped', { code: errorCodeOf(error) });
    return [];
  }
}
