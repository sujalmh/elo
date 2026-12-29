// Server-only Reading service: Open Library search + cache, shelf entries, reading sessions,
// 7-day pace overview, privacy flags and Crew reads. Attached to the user's Reading skill.

import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AvatarColor,
  BookSearchResponse,
  BookSearchResult,
  CreateReadingEntryRequest,
  CrewReadingMember,
  CrewReadingResponse,
  LogReadingSessionRequest,
  ReadingEntry,
  ReadingEntryResponse,
  ReadingOverviewResponse,
  ReadingPrivacyRequest,
  ReadingPrivacyResponse,
  ReadingSession,
  ReadingSessionResponse,
  ReadingStatus,
  SharedReadingContext,
  UpdateReadingEntryRequest,
} from '@/lib/contracts';
import {
  MANUAL_PROVIDER,
  OPEN_LIBRARY_PROVIDER,
  READING_SEARCH_LIMIT,
  computePagesPerDay7d,
  computeProgressPct,
  encodeBookId,
  isReadingSkillName,
  lastSevenProofDays,
  mapOpenLibraryDocs,
  parseBookId,
  type BookProvider,
} from '@/lib/domain/reading';
import { AppError } from '@/lib/domain/errors';
import { parseInput } from '@/lib/http';
import { requireActiveCrew } from '@/lib/authz';
import { proofDateFor } from '@/lib/scoring/calendar';
import { createAdminClient } from '@/lib/supabase/admin';
import { getReadingRecommendations } from '@/lib/services/readingRecommendations';

const OPEN_LIBRARY_SEARCH_URL = 'https://openlibrary.org/search.json';
const OPEN_LIBRARY_TIMEOUT_MS = 3000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const BOOK_CACHE_COLUMNS =
  'id, provider, provider_key, title, authors, cover_url, page_count, isbn13, subjects, first_publish_year';
const READING_ENTRY_COLUMNS =
  'id, user_id, skill_id, book_id, title, authors, cover_url, total_pages, current_page, status, rating, review_note, started_at, finished_at, created_at, updated_at';
const READING_SESSION_COLUMNS =
  'id, user_id, entry_id, proof_date, pages, minutes, note, checkin_id, created_at';

interface BookCacheRow {
  id: string;
  provider: BookProvider | string;
  provider_key: string;
  title: string;
  authors: string[] | null;
  cover_url: string | null;
  page_count: number | null;
  isbn13?: string | null;
  subjects?: string[] | null;
  first_publish_year?: number | null;
}

export interface ReadingEntryRow {
  id: string;
  user_id: string;
  skill_id: string;
  book_id: string | null;
  title: string;
  authors: string[] | null;
  cover_url: string | null;
  total_pages: number | null;
  current_page: number;
  status: ReadingStatus;
  rating: number | null;
  review_note: string | null;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ReadingSessionRow {
  id: string;
  user_id: string;
  entry_id: string;
  proof_date: string;
  pages: number;
  minutes: number | null;
  note: string | null;
  checkin_id: string | null;
  created_at: string;
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[reading] ${scope} failed`, { code: error?.code });
  throw AppError.internal('Could not load or save your Reading. Try again.');
}

/* ------------------------------------------------------------------ */
/* Schemas                                                              */
/* ------------------------------------------------------------------ */

const titleSchema = z.string().trim().min(1, 'Add a book title.').max(200, 'Keep the title to 200 characters or fewer.');
const authorsSchema = z
  .array(z.string().trim().min(1).max(120))
  .max(5)
  .optional();

export const createReadingEntrySchema = z
  .object({
    skillId: z.string().uuid(),
    bookId: z.string().trim().min(3).max(220).optional(),
    manual: z
      .object({
        title: titleSchema,
        authors: authorsSchema,
        totalPages: z.number().int().min(1).max(20000).optional(),
      })
      .strict()
      .optional(),
    status: z.enum(['want', 'reading', 'finished']).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.bookId || value.manual), {
    message: 'Pick a book from search or add its title manually.',
  }) satisfies z.ZodType<CreateReadingEntryRequest>;

export const updateReadingEntrySchema = z
  .object({
    status: z.enum(['want', 'reading', 'finished']).optional(),
    currentPage: z.number().int().min(0).max(20000).optional(),
    totalPages: z.number().int().min(1).max(20000).optional(),
    rating: z.number().int().min(1).max(5).nullable().optional(),
    reviewNote: z.string().trim().max(500, 'Keep your note to 500 characters or fewer.').nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.status !== undefined ||
      value.currentPage !== undefined ||
      value.totalPages !== undefined ||
      value.rating !== undefined ||
      value.reviewNote !== undefined,
    { message: 'Send at least one field to update.' },
  ) satisfies z.ZodType<UpdateReadingEntryRequest>;

export const logReadingSessionSchema = z
  .object({
    pages: z.number().int().min(1, 'Log at least 1 page.').max(5000),
    minutes: z.number().int().min(1).max(1440).optional(),
    note: z.string().trim().max(200, 'Keep the note to 200 characters or fewer.').optional(),
  })
  .strict() satisfies z.ZodType<LogReadingSessionRequest>;

export const readingPrivacySchema = z
  .object({
    shareReading: z.boolean().optional(),
    shareReadingPublic: z.boolean().optional(),
  })
  .strict()
  .refine((value) => value.shareReading !== undefined || value.shareReadingPublic !== undefined, {
    message: 'Send at least one privacy setting to update.',
  }) satisfies z.ZodType<ReadingPrivacyRequest>;

/* ------------------------------------------------------------------ */
/* Mapping                                                              */
/* ------------------------------------------------------------------ */

export function mapReadingEntry(row: ReadingEntryRow, bookId: string | null = null): ReadingEntry {
  return {
    id: row.id,
    skillId: row.skill_id,
    bookId,
    title: row.title,
    authors: row.authors ?? [],
    coverUrl: row.cover_url,
    totalPages: row.total_pages,
    currentPage: Number(row.current_page),
    progressPct: computeProgressPct(Number(row.current_page), row.total_pages),
    status: row.status,
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    reviewNote: row.review_note,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    updatedAt: row.updated_at,
  };
}

export function mapReadingSession(row: ReadingSessionRow, bookTitle: string): ReadingSession {
  return {
    id: row.id,
    entryId: row.entry_id,
    bookTitle,
    pages: Number(row.pages),
    minutes: Number(row.minutes ?? 0),
    note: row.note,
    proofDate: row.proof_date,
    checkinId: row.checkin_id,
    createdAt: row.created_at,
  };
}

/** Build the public/checkin reading context ({title, authors, progressPct}) from an entry row. */
export function sharedReadingContext(row: {
  title: string;
  authors?: string[] | null;
  current_page?: number | null;
  total_pages?: number | null;
}): SharedReadingContext {
  return {
    title: row.title,
    authors: row.authors ?? [],
    progressPct: computeProgressPct(Number(row.current_page ?? 0), row.total_pages ?? null),
  };
}

/* ------------------------------------------------------------------ */
/* Reading skill resolution                                             */
/* ------------------------------------------------------------------ */

interface SkillRowLite {
  id: string;
  name: string;
  catalogue_id?: string | null;
}

async function readingSkillMap(
  admin: SupabaseClient,
  skills: SkillRowLite[],
): Promise<Set<string>> {
  const catalogueIds = [...new Set(skills.map((s) => s.catalogue_id).filter((v): v is string => Boolean(v)))];
  const catalogueSlugs = new Map<string, string>();
  if (catalogueIds.length > 0) {
    const { data, error } = await admin.from('skill_catalogue').select('id, slug').in('id', catalogueIds);
    if (error) dbFail('catalogue read', error);
    for (const row of (data ?? []) as Array<{ id: string; slug: string }>) catalogueSlugs.set(row.id, row.slug);
  }
  const ids = new Set<string>();
  for (const skill of skills) {
    if (isReadingSkillName(skill.name)) {
      ids.add(skill.id);
      continue;
    }
    if (skill.catalogue_id && catalogueSlugs.get(skill.catalogue_id) === 'reading') ids.add(skill.id);
  }
  return ids;
}

/** Resolve the user's Reading shelf skill (honors profile.active_skill_id or a requested skill). */
export async function resolveReadingSkill(
  admin: SupabaseClient,
  userId: string,
  requestedSkillId?: string | null,
): Promise<{ id: string; name: string }> {
  if (requestedSkillId && !UUID_PATTERN.test(requestedSkillId)) {
    throw AppError.validation('That skill id is not valid.');
  }
  const { data: skillData, error: skillError } = await admin
    .from('skills')
    .select('id, name, catalogue_id, active')
    .eq('user_id', userId)
    .eq('active', true);
  if (skillError) dbFail('skills read', skillError);
  const skills = (skillData ?? []) as Array<SkillRowLite & { active?: boolean }>;
  if (skills.length === 0) {
    throw new AppError('conflict', 'Add a Reading skill to your shelf first.');
  }
  const readingIds = await readingSkillMap(admin, skills);
  const readingSkills = skills.filter((s) => readingIds.has(s.id));

  if (requestedSkillId) {
    const requested = readingSkills.find((s) => s.id === requestedSkillId);
    if (!requested) throw AppError.validation('That skill is not your Reading skill.');
    return { id: requested.id, name: requested.name };
  }
  if (readingSkills.length === 0) {
    throw new AppError('conflict', 'Add a Reading skill to your shelf first.');
  }
  const { data: profileData } = await admin
    .from('profiles')
    .select('active_skill_id')
    .eq('id', userId)
    .maybeSingle();
  const activeSkillId = (profileData as { active_skill_id?: string | null } | null)?.active_skill_id ?? null;
  const chosen = readingSkills.find((s) => s.id === activeSkillId) ?? readingSkills[0];
  return { id: chosen.id, name: chosen.name };
}

/* ------------------------------------------------------------------ */
/* Privacy flags                                                        */
/* ------------------------------------------------------------------ */

interface ReadingPrivacyRow {
  share_reading: boolean | null;
  share_reading_public: boolean | null;
}

export async function getReadingPrivacyRow(
  admin: SupabaseClient,
  userId: string,
): Promise<{ shareReading: boolean; shareReadingPublic: boolean }> {
  const { data, error } = await admin
    .from('profiles')
    .select('share_reading, share_reading_public')
    .eq('id', userId)
    .maybeSingle();
  if (error) dbFail('privacy read', error);
  const row = (data as ReadingPrivacyRow | null) ?? null;
  return {
    shareReading: row?.share_reading !== false,
    shareReadingPublic: row?.share_reading_public === true,
  };
}

export async function updateReadingPrivacy(
  userId: string,
  input: ReadingPrivacyRequest,
  admin: SupabaseClient = createAdminClient(),
): Promise<ReadingPrivacyResponse> {
  const data = parseInput(readingPrivacySchema, input, 'Reading privacy');
  const patch: Record<string, unknown> = {};
  if (data.shareReading !== undefined) patch.share_reading = data.shareReading;
  if (data.shareReadingPublic !== undefined) patch.share_reading_public = data.shareReadingPublic;

  const { data: updated, error } = await admin
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select('share_reading, share_reading_public')
    .maybeSingle();
  if (error) dbFail('privacy update', error);
  if (!updated) throw AppError.notFound('Profile not found.');
  const row = updated as ReadingPrivacyRow;
  return { shareReading: row.share_reading !== false, shareReadingPublic: row.share_reading_public === true };
}

/* ------------------------------------------------------------------ */
/* Open Library search + cache                                          */
/* ------------------------------------------------------------------ */

export async function searchBooks(
  query: string,
  admin: SupabaseClient = createAdminClient(),
  fetcher: typeof fetch = fetch,
): Promise<BookSearchResponse> {
  const q = typeof query === 'string' ? query.trim().replace(/\s+/g, ' ') : '';
  if (q.length < 1 || q.length > 100) {
    throw AppError.validation('Type a book title or author to search.');
  }

  let results: BookSearchResult[] = [];
  try {
    const url = `${OPEN_LIBRARY_SEARCH_URL}?q=${encodeURIComponent(q)}&limit=${READING_SEARCH_LIMIT}&fields=key,title,author_name,cover_i,number_of_pages_median,isbn,first_publish_year`;
    const response = await fetcher(url, {
      signal: AbortSignal.timeout(OPEN_LIBRARY_TIMEOUT_MS),
      headers: { Accept: 'application/json', 'User-Agent': 'Elo/1.0 (reading-skill)' },
    });
    if (response.ok) {
      const json = await response.json().catch(() => null);
      results = mapOpenLibraryDocs(json, READING_SEARCH_LIMIT);
    }
  } catch {
    // Open Library timeout/network → empty results; clients can still add a book manually.
    results = [];
  }

  if (results.length > 0) {
    const rows = results.map((result) => {
      const parsed = parseBookId(result.bookId);
      return {
        provider: OPEN_LIBRARY_PROVIDER,
        provider_key: parsed?.providerKey ?? result.bookId,
        title: result.title,
        authors: result.authors,
        cover_url: result.coverUrl,
        page_count: result.pageCount,
        isbn13: result.isbn13,
        first_publish_year: result.firstPublishYear,
        fetched_at: new Date().toISOString(),
      };
    });
    const { error } = await admin
      .from('book_cache')
      .upsert(rows, { onConflict: 'provider,provider_key' });
    if (error) {
      // Cache write failure must not break search results.
      console.error('[reading] book cache upsert failed', { code: error.code });
    }
  }

  return { results };
}

/* ------------------------------------------------------------------ */
/* Entries                                                              */
/* ------------------------------------------------------------------ */

async function assertReadingSkill(admin: SupabaseClient, userId: string, skillId: string): Promise<void> {
  const { data, error } = await admin
    .from('skills')
    .select('id, name, catalogue_id')
    .eq('id', skillId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) dbFail('skill read', error);
  const skill = (data as SkillRowLite | null) ?? null;
  if (!skill) throw AppError.notFound("Could not find that skill.");
  const ids = await readingSkillMap(admin, [skill]);
  if (!ids.has(skill.id)) {
    throw AppError.validation('Books live inside your Reading skill. Add Reading to your shelf first.');
  }
}

async function bookIdForEntry(
  admin: SupabaseClient,
  bookCacheId: string | null,
): Promise<string | null> {
  if (!bookCacheId) return null;
  const { data, error } = await admin
    .from('book_cache')
    .select('provider, provider_key')
    .eq('id', bookCacheId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as { provider: string; provider_key: string };
  if (row.provider !== OPEN_LIBRARY_PROVIDER && row.provider !== MANUAL_PROVIDER) return null;
  return encodeBookId(row.provider, row.provider_key);
}

export async function createReadingEntry(
  userId: string,
  input: CreateReadingEntryRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ReadingEntryResponse> {
  const data = parseInput(createReadingEntrySchema, input, 'Reading entry');
  await assertReadingSkill(admin, userId, data.skillId);

  let book: BookCacheRow;
  if (data.bookId) {
    const parsed = parseBookId(data.bookId);
    if (!parsed) throw AppError.validation('Pick a book from search or add it manually.');
    const { data: cacheData, error: cacheError } = await admin
      .from('book_cache')
      .select(BOOK_CACHE_COLUMNS)
      .eq('provider', parsed.provider)
      .eq('provider_key', parsed.providerKey)
      .maybeSingle();
    if (cacheError) dbFail('book cache read', cacheError);
    const cached = (cacheData as BookCacheRow | null) ?? null;
    if (!cached) throw AppError.validation('Search for that book again so we can add it.');
    book = cached;
  } else {
    const manual = data.manual!;
    const { data: inserted, error: insertError } = await admin
      .from('book_cache')
      .insert({
        provider: MANUAL_PROVIDER,
        provider_key: `manual-${randomUUID()}`,
        title: manual.title,
        authors: manual.authors ?? [],
        cover_url: null,
        page_count: manual.totalPages ?? null,
        isbn13: null,
        first_publish_year: null,
      })
      .select(BOOK_CACHE_COLUMNS)
      .single();
    if (insertError || !inserted) dbFail('manual book insert', insertError);
    book = inserted as BookCacheRow;
  }

  const totalPages = data.manual?.totalPages ?? book.page_count ?? null;
  const status: ReadingStatus = data.status ?? 'want';
  const nowIso = now.toISOString();
  const startedAt = status === 'want' ? null : nowIso;
  const finishedAt = status === 'finished' ? nowIso : null;

  const { data: inserted, error: insertError } = await admin
    .from('reading_entries')
    .insert({
      user_id: userId,
      skill_id: data.skillId,
      book_id: book.id,
      title: (data.manual?.title ?? book.title).slice(0, 200),
      authors: data.manual?.authors ?? book.authors ?? [],
      cover_url: book.cover_url,
      total_pages: totalPages,
      current_page: status === 'finished' && totalPages ? totalPages : 0,
      status,
      started_at: startedAt,
      finished_at: finishedAt,
    })
    .select(READING_ENTRY_COLUMNS)
    .single();
  if (insertError) {
    if (insertError.code === '23505') {
      throw AppError.conflict('conflict', 'That book is already on your shelf.');
    }
    dbFail('entry insert', insertError);
  }
  if (!inserted) dbFail('entry insert empty', null);
  return { entry: mapReadingEntry(inserted as ReadingEntryRow, data.bookId ?? null) };
}

export async function updateReadingEntry(
  userId: string,
  entryId: string,
  input: UpdateReadingEntryRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ReadingEntryResponse> {
  if (!UUID_PATTERN.test(entryId)) throw AppError.notFound("Could not find that book.");
  const data = parseInput(updateReadingEntrySchema, input, 'Reading entry update');

  const { data: existingData, error: existingError } = await admin
    .from('reading_entries')
    .select(READING_ENTRY_COLUMNS)
    .eq('id', entryId)
    .eq('user_id', userId)
    .maybeSingle();
  if (existingError) dbFail('entry read', existingError);
  const existing = (existingData as ReadingEntryRow | null) ?? null;
  if (!existing) throw AppError.notFound("Could not find that book on your shelf.");

  const nextTotal = data.totalPages !== undefined ? data.totalPages : existing.total_pages;
  let nextCurrent = data.currentPage !== undefined ? data.currentPage : Number(existing.current_page);
  if (nextTotal !== null && nextCurrent > nextTotal) {
    throw AppError.validation('Current page cannot be past the total page count.');
  }

  const nowIso = now.toISOString();
  const patch: Record<string, unknown> = {};
  if (data.totalPages !== undefined) patch.total_pages = data.totalPages;
  if (data.rating !== undefined) patch.rating = data.rating;
  if (data.reviewNote !== undefined) {
    patch.review_note = data.reviewNote === null || data.reviewNote === '' ? null : data.reviewNote;
  }

  let nextStatus: ReadingStatus = existing.status;
  if (data.status !== undefined) nextStatus = data.status;
  else if (existing.status === 'want' && data.currentPage !== undefined && data.currentPage > 0) {
    nextStatus = 'reading';
  }

  if (nextStatus !== existing.status) {
    patch.status = nextStatus;
    if (nextStatus === 'reading') {
      patch.started_at = existing.started_at ?? nowIso;
      patch.finished_at = null;
    } else if (nextStatus === 'finished') {
      patch.started_at = existing.started_at ?? nowIso;
      patch.finished_at = existing.finished_at ?? nowIso;
      if (data.currentPage === undefined && nextTotal !== null) nextCurrent = nextTotal;
    } else {
      patch.started_at = null;
      patch.finished_at = null;
    }
  }
  if (data.currentPage !== undefined || nextCurrent !== Number(existing.current_page)) {
    patch.current_page = nextCurrent;
  }

  if (Object.keys(patch).length === 0) {
    return { entry: mapReadingEntry(existing, await bookIdForEntry(admin, existing.book_id)) };
  }

  const { data: updated, error: updateError } = await admin
    .from('reading_entries')
    .update(patch)
    .eq('id', entryId)
    .eq('user_id', userId)
    .select(READING_ENTRY_COLUMNS)
    .single();
  if (updateError || !updated) dbFail('entry update', updateError);
  const row = updated as ReadingEntryRow;
  return { entry: mapReadingEntry(row, await bookIdForEntry(admin, row.book_id)) };
}

export async function logReadingSession(
  userId: string,
  entryId: string,
  input: LogReadingSessionRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ReadingSessionResponse> {
  if (!UUID_PATTERN.test(entryId)) throw AppError.notFound("Could not find that book.");
  const data = parseInput(logReadingSessionSchema, input, 'Reading session');

  const { data: entryData, error: entryError } = await admin
    .from('reading_entries')
    .select(READING_ENTRY_COLUMNS)
    .eq('id', entryId)
    .eq('user_id', userId)
    .maybeSingle();
  if (entryError) dbFail('session entry read', entryError);
  const entry = (entryData as ReadingEntryRow | null) ?? null;
  if (!entry) throw AppError.notFound("Could not find that book on your shelf.");

  const proofDate = proofDateFor(now);
  const { data: sessionData, error: sessionError } = await admin
    .from('reading_sessions')
    .insert({
      user_id: userId,
      entry_id: entry.id,
      proof_date: proofDate,
      pages: data.pages,
      minutes: data.minutes ?? null,
      note: data.note && data.note.length > 0 ? data.note : null,
    })
    .select(READING_SESSION_COLUMNS)
    .single();
  if (sessionError || !sessionData) dbFail('session insert', sessionError);
  const session = sessionData as ReadingSessionRow;

  const rawNext = Number(entry.current_page) + data.pages;
  const nextCurrent = entry.total_pages !== null ? Math.min(entry.total_pages, rawNext) : Math.min(20000, rawNext);
  const patch: Record<string, unknown> = { current_page: nextCurrent };
  let nextStatus: ReadingStatus = entry.status;
  if (entry.status === 'want') {
    nextStatus = 'reading';
    patch.status = nextStatus;
    patch.started_at = entry.started_at ?? now.toISOString();
  }
  const { data: updatedData, error: updateError } = await admin
    .from('reading_entries')
    .update(patch)
    .eq('id', entry.id)
    .eq('user_id', userId)
    .select(READING_ENTRY_COLUMNS)
    .single();
  if (updateError || !updatedData) dbFail('session entry update', updateError);
  const updated = updatedData as ReadingEntryRow;

  return {
    session: mapReadingSession(session, entry.title),
    entry: mapReadingEntry(updated, await bookIdForEntry(admin, updated.book_id)),
  };
}

/* ------------------------------------------------------------------ */
/* Overview (Reading skill)                                             */
/* ------------------------------------------------------------------ */

/** `?recommendations=0` skips the recommendation lookup/cache on hot overview reads. */
export function shouldIncludeReadingRecommendations(raw: string | null | undefined): boolean {
  return raw !== '0';
}

export async function getReadingOverview(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
  requestedSkillId?: string | null,
  includeRecommendations: boolean = true,
): Promise<ReadingOverviewResponse> {
  const skill = await resolveReadingSkill(admin, userId, requestedSkillId);
  const privacy = await getReadingPrivacyRow(admin, userId);

  const { data: entryData, error: entryError } = await admin
    .from('reading_entries')
    .select(READING_ENTRY_COLUMNS)
    .eq('user_id', userId)
    .eq('skill_id', skill.id)
    .order('updated_at', { ascending: false });
  if (entryError) dbFail('overview entries', entryError);
  const entryRows = (entryData ?? []) as ReadingEntryRow[];

  // Encode cached book ids for shelf entries (single batch read).
  const bookIds = [...new Set(entryRows.map((e) => e.book_id).filter((v): v is string => Boolean(v)))];
  const encodedByCacheId = new Map<string, string>();
  if (bookIds.length > 0) {
    const { data: cacheData } = await admin
      .from('book_cache')
      .select('id, provider, provider_key')
      .in('id', bookIds);
    for (const row of (cacheData ?? []) as Array<{ id: string; provider: string; provider_key: string }>) {
      if (row.provider === OPEN_LIBRARY_PROVIDER || row.provider === MANUAL_PROVIDER) {
        encodedByCacheId.set(row.id, encodeBookId(row.provider, row.provider_key));
      }
    }
  }
  const shelf = entryRows.map((row) =>
    mapReadingEntry(row, row.book_id ? encodedByCacheId.get(row.book_id) ?? null : null),
  );
  const titleByEntryId = new Map(entryRows.map((row) => [row.id, row.title]));
  const current = shelf.find((entry) => entry.status === 'reading') ?? null;
  const finishedCount = shelf.filter((entry) => entry.status === 'finished').length;

  const today = proofDateFor(now);
  const weekDates = lastSevenProofDays(today);
  let pagesThisWeek = 0;
  let minutesThisWeek = 0;
  const activeDays = new Set<string>();
  let recentSessions: ReadingSession[] = [];

  if (entryRows.length > 0) {
    const { data: weekData, error: weekError } = await admin
      .from('reading_sessions')
      .select(READING_SESSION_COLUMNS)
      .eq('user_id', userId)
      .in('proof_date', weekDates);
    if (weekError) dbFail('overview week sessions', weekError);
    for (const row of (weekData ?? []) as ReadingSessionRow[]) {
      pagesThisWeek += Number(row.pages);
      minutesThisWeek += Number(row.minutes ?? 0);
      activeDays.add(row.proof_date);
    }

    const { data: recentData, error: recentError } = await admin
      .from('reading_sessions')
      .select(READING_SESSION_COLUMNS)
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(10);
    if (recentError) dbFail('overview recent sessions', recentError);
    recentSessions = ((recentData ?? []) as ReadingSessionRow[])
      .filter((row) => titleByEntryId.has(row.entry_id) || entryRows.some((e) => e.id === row.entry_id))
      .map((row) => mapReadingSession(row, titleByEntryId.get(row.entry_id) ?? 'Book'));
  }

  // Recommendations: deterministic candidates from finished/shelf + Crew books with grounded
  // reasons (persistent cache; skippable for hot paths with includeRecommendations=false).
  // Never fails the overview; [] when skipped or there is no seed/candidate.
  const recommendations = includeRecommendations
    ? await getReadingRecommendations({
        userId,
        skillId: skill.id,
        entries: entryRows,
        admin,
        now,
      })
    : [];

  return {
    skillId: skill.id,
    current,
    shelf,
    finishedCount,
    pagesThisWeek,
    minutesThisWeek,
    pagesPerDay7d: computePagesPerDay7d(pagesThisWeek),
    activeDaysThisWeek: activeDays.size,
    recentSessions,
    shareReading: privacy.shareReading,
    shareReadingPublic: privacy.shareReadingPublic,
    recommendations,
  };
}

/* ------------------------------------------------------------------ */
/* Crew reads                                                           */
/* ------------------------------------------------------------------ */

export async function getCrewReading(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<CrewReadingResponse> {
  const membership = await requireActiveCrew(userId, admin);

  const { data: memberData, error: memberError } = await admin
    .from('crew_members')
    .select('user_id, joined_at')
    .eq('crew_id', membership.crewId)
    .eq('active', true)
    .order('joined_at', { ascending: true });
  if (memberError) dbFail('crew members', memberError);
  const memberIds = ((memberData ?? []) as Array<{ user_id: string }>).map((row) => row.user_id);
  if (memberIds.length === 0) return { members: [] };

  const [profilesRes, skillsRes] = await Promise.all([
    admin.from('profiles').select('id, display_name, avatar_color, share_reading').in('id', memberIds),
    admin
      .from('skills')
      .select('id, user_id, name, catalogue_id')
      .in('user_id', memberIds)
      .eq('active', true),
  ]);
  if (profilesRes.error) dbFail('crew profiles', profilesRes.error);
  if (skillsRes.error) dbFail('crew skills', skillsRes.error);

  const profiles = new Map(
    ((profilesRes.data ?? []) as Array<{
      id: string;
      display_name: string;
      avatar_color: string;
      share_reading: boolean | null;
    }>).map((row) => [row.id, row]),
  );
  const skills = (skillsRes.data ?? []) as Array<SkillRowLite & { user_id: string }>;
  const readingSkillIds = await readingSkillMap(admin, skills);
  const readingSkillByUser = new Map<string, string>();
  for (const skill of skills) {
    if (readingSkillIds.has(skill.id) && !readingSkillByUser.has(skill.user_id)) {
      readingSkillByUser.set(skill.user_id, skill.id);
    }
  }

  // Crew reads: members with a Reading skill who have not opted out of sharing (`share_reading`).
  const eligible = memberIds.filter((id) => {
    if (!readingSkillByUser.has(id)) return false;
    return profiles.get(id)?.share_reading !== false;
  });
  if (eligible.length === 0) return { members: [] };

  const { data: entryData, error: entryError } = await admin
    .from('reading_entries')
    .select(READING_ENTRY_COLUMNS)
    .in('user_id', eligible)
    .order('updated_at', { ascending: false });
  if (entryError) dbFail('crew entries', entryError);
  const entries = (entryData ?? []) as ReadingEntryRow[];

  const today = proofDateFor(now);
  const weekDates = lastSevenProofDays(today);
  const { data: sessionData, error: sessionError } = await admin
    .from('reading_sessions')
    .select('user_id, pages')
    .in('user_id', eligible)
    .in('proof_date', weekDates);
  if (sessionError) dbFail('crew sessions', sessionError);
  const pagesByUser = new Map<string, number>();
  for (const row of (sessionData ?? []) as Array<{ user_id: string; pages: number }>) {
    pagesByUser.set(row.user_id, (pagesByUser.get(row.user_id) ?? 0) + Number(row.pages));
  }

  const entriesByUser = new Map<string, ReadingEntryRow[]>();
  for (const entry of entries) {
    const list = entriesByUser.get(entry.user_id) ?? [];
    list.push(entry);
    entriesByUser.set(entry.user_id, list);
  }

  const members: CrewReadingMember[] = eligible.map((memberId) => {
    const profile = profiles.get(memberId);
    const mine = entriesByUser.get(memberId) ?? [];
    const currentRow = mine.find((row) => row.status === 'reading') ?? null;
    const finished = mine.filter((row) => row.status === 'finished').slice(0, 5);
    return {
      displayName: profile?.display_name ?? 'Member',
      avatarColor: (profile?.avatar_color ?? 'marigold') as AvatarColor,
      isMe: memberId === userId,
      current: currentRow
        ? {
            title: currentRow.title,
            authors: currentRow.authors ?? [],
            coverUrl: currentRow.cover_url,
            progressPct: computeProgressPct(Number(currentRow.current_page), currentRow.total_pages),
          }
        : null,
      pagesPerDay7d: computePagesPerDay7d(pagesByUser.get(memberId) ?? 0),
      finishedCount: mine.filter((row) => row.status === 'finished').length,
      finishedBooks: finished.map((row) => ({
        title: row.title,
        authors: row.authors ?? [],
        rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
        note: row.review_note,
      })),
    };
  });

  return { members };
}

/* ------------------------------------------------------------------ */
/* Shared context helpers (check-ins + public Proof Card)               */
/* ------------------------------------------------------------------ */

/** Load an owned reading entry for check-in book context (null when missing/not owned). */
export async function getOwnedReadingEntryRow(
  admin: SupabaseClient,
  userId: string,
  entryId: string,
): Promise<ReadingEntryRow | null> {
  if (!UUID_PATTERN.test(entryId)) return null;
  const { data, error } = await admin
    .from('reading_entries')
    .select(READING_ENTRY_COLUMNS)
    .eq('id', entryId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) dbFail('owned entry read', error);
  return (data as ReadingEntryRow | null) ?? null;
}

/** Public Proof Card reading snapshot — only ever called when `share_reading_public === true`. */
export async function getShareCardReadingContext(
  admin: SupabaseClient,
  userId: string,
  readingEntryId: string,
): Promise<SharedReadingContext | null> {
  const entry = await getOwnedReadingEntryRow(admin, userId, readingEntryId);
  if (!entry) return null;
  return sharedReadingContext(entry);
}
