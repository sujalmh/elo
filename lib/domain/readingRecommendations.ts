// Pure Reading recommendation helpers: deterministic candidate pool, ranking, grounded fallback
// reasons, AI-pick validation/merging and Open Library query building. No IO, no env.

import type { ReadingRecommendation } from '@/lib/contracts';

export const RECOMMENDATION_POOL_MAX = 12;
export const RECOMMENDATION_COUNT = 3;
export const RECOMMENDATION_REASON_MAX = 120;
export const RECOMMENDATION_QUERY_MAX = 4;

export type RecommendationSeedKind = 'finished' | 'crew_finished' | 'shelf';

export interface RecommendationSeed {
  /** Stable key, e.g. `own:<entryId>` or `crew:<entryId>`. */
  key: string;
  title: string;
  authors: string[];
  subjects: string[];
  kind: RecommendationSeedKind;
  /** Crewmate display name when the seed is a Crewmate's finished book. */
  crewmateName: string | null;
}

export interface RecommendationCandidate {
  bookId: string;
  title: string;
  authors: string[];
  coverUrl: string | null;
  pageCount: number | null;
  subjects: string[];
  /** Seed keys that produced / ground this candidate. */
  seedKeys: string[];
  /** Present when the candidate is itself a Crewmate's finished book. */
  crewSource: { crewmateName: string; title: string } | null;
  /** Internal metadata used to cache Open Library picks in `book_cache` (never returned). */
  isbn13?: string | null;
  firstPublishYear?: number | null;
}

export interface RecommendationPick {
  bookId: string;
  reason: string;
}

export interface RecommendationQuery {
  q: string;
  /** Seed key that generated this query. */
  seedKey: string;
  label: string;
}

export function collapseText(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

export function normalizeRecommendationKey(value: unknown): string {
  return collapseText(value).toLowerCase();
}

function uniqueStrings(values: readonly string[] | null | undefined, limit: number, maxLength = 120): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values ?? []) {
    const clean = collapseText(raw).slice(0, maxLength);
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

function authorOverlap(candidateAuthors: readonly string[], seedAuthors: readonly string[]): number {
  const wanted = new Set(seedAuthors.map(normalizeRecommendationKey).filter(Boolean));
  if (wanted.size === 0) return 0;
  let count = 0;
  for (const author of candidateAuthors) {
    if (wanted.has(normalizeRecommendationKey(author))) count += 1;
  }
  return count;
}

/** The first listed author of a book; the only author we call "same author" for. */
function primaryAuthorKey(authors: readonly string[] | null | undefined): string | null {
  for (const author of authors ?? []) {
    const key = normalizeRecommendationKey(author);
    if (key) return key;
  }
  return null;
}

/**
 * True only when the candidate's primary author matches the seed's primary author. Sharing a
 * co-author or anthology contributor (e.g. a four-author collection set) is NOT "same author".
 */
function primaryAuthorMatch(candidateAuthors: readonly string[], seedAuthors: readonly string[]): boolean {
  const candidate = primaryAuthorKey(candidateAuthors);
  const seed = primaryAuthorKey(seedAuthors);
  return Boolean(candidate && seed && candidate === seed);
}

function subjectOverlap(candidateSubjects: readonly string[], seedSubjects: readonly string[]): number {
  const wanted = new Set(seedSubjects.map(normalizeRecommendationKey).filter(Boolean));
  if (wanted.size === 0) return 0;
  let count = 0;
  for (const subject of candidateSubjects) {
    if (wanted.has(normalizeRecommendationKey(subject))) count += 1;
  }
  return count;
}

function seedPriority(kind: RecommendationSeedKind): number {
  return kind === 'finished' ? 2 : kind === 'crew_finished' ? 1 : 0;
}

function candidateScore(candidate: RecommendationCandidate, seeds: readonly RecommendationSeed[]): number {
  let score = candidate.crewSource ? 4 : 0;
  for (const seed of seeds) {
    score += 3 * authorOverlap(candidate.authors, seed.authors);
    score += subjectOverlap(candidate.subjects, seed.subjects);
  }
  return score;
}

/** Collapse whitespace and cap a reason at `max` code points on a word boundary (ellipsis when clipped). */
export function clipRecommendationReason(value: unknown, max: number = RECOMMENDATION_REASON_MAX): string {
  const clean = collapseText(value);
  if (!clean || max <= 0) return '';
  const chars = Array.from(clean);
  if (chars.length <= max) return clean;
  const budget = Math.max(1, max - 1);
  const slice = chars.slice(0, budget).join('');
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > Math.floor(budget * 0.5) ? slice.slice(0, lastSpace) : slice;
  return `${cut.trimEnd()}…`;
}

/** AI reason sanitizer: trimmed, unquoted, no em dashes/exclamations, ≤120 chars; falls back to the grounded template. */
export function sanitizeRecommendationReason(raw: unknown, fallback: string): string {
  let clean = collapseText(raw);
  clean = clean.replace(/^["'“”]+|["'“”]+$/g, '').trim();
  if (!clean) clean = collapseText(fallback);
  clean = clean
    .replace(/!+/g, '.')
    .replace(/\s*[—–]\s*/g, '. ')
    .replace(/([.!?])\s*\./g, '$1')
    .replace(/\.\s*([a-z])/g, (_match, letter: string) => `. ${letter.toUpperCase()}`)
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+/, '')
    .trim();
  return clipRecommendationReason(clean, RECOMMENDATION_REASON_MAX);
}

function bestSeedFor(candidate: RecommendationCandidate, seeds: readonly RecommendationSeed[]): RecommendationSeed | null {
  if (seeds.length === 0) return null;
  const byKey = new Map(seeds.map((seed) => [seed.key, seed]));
  const linked = candidate.seedKeys.map((key) => byKey.get(key)).filter((seed): seed is RecommendationSeed => Boolean(seed));
  const pool = linked.length > 0 ? linked : seeds;
  let best: RecommendationSeed | null = null;
  let bestScore = -1;
  for (const seed of pool) {
    /* Primary-author matches outrank co-author overlaps, so a shared contributor on a
       multi-author collection never becomes the reason when a subject match is available. */
    const authorScore = primaryAuthorMatch(candidate.authors, seed.authors)
      ? 3
      : authorOverlap(candidate.authors, seed.authors) > 0
        ? 1
        : 0;
    const score = authorScore + subjectOverlap(candidate.subjects, seed.subjects);
    if (
      score > bestScore ||
      (score === bestScore && best !== null && seedPriority(seed.kind) > seedPriority(best.kind))
    ) {
      best = seed;
      bestScore = score;
    }
  }
  return best;
}

/** Deterministic grounded reason built only from candidate metadata + the learner's/Crew's seeds. */
export function fallbackRecommendationReason(
  candidate: RecommendationCandidate,
  seeds: readonly RecommendationSeed[],
): string {
  let reason: string;
  if (candidate.crewSource) {
    const crewmate = clipRecommendationReason(candidate.crewSource.crewmateName, 28) || 'A Crewmate';
    reason = `${crewmate} in your Crew finished this.`;
  } else {
    const seed = bestSeedFor(candidate, seeds);
    if (!seed) {
      reason = 'A next read for your Reading shelf.';
    } else {
      const title = clipRecommendationReason(seed.title, 48);
      const lead =
        seed.kind === 'crew_finished' && seed.crewmateName
          ? `${clipRecommendationReason(seed.crewmateName, 28)} finished "${title}".`
          : seed.kind === 'finished'
            ? `You finished "${title}".`
            : `"${title}" is on your shelf.`;
      const sameAuthor = primaryAuthorMatch(candidate.authors, seed.authors);
      const sameSubject = subjectOverlap(candidate.subjects, seed.subjects) > 0;
      const suffix = sameAuthor ? ' Same author.' : sameSubject ? ' Similar theme.' : ' Try this next.';
      reason = `${lead}${suffix}`;
    }
  }
  return clipRecommendationReason(reason, RECOMMENDATION_REASON_MAX);
}

function normalizeCandidate(candidate: RecommendationCandidate): RecommendationCandidate | null {
  const bookId = collapseText(candidate.bookId).slice(0, 220);
  const title = collapseText(candidate.title).slice(0, 200);
  if (!bookId || !title) return null;
  const crewmateName = candidate.crewSource ? collapseText(candidate.crewSource.crewmateName).slice(0, 48) : '';
  return {
    bookId,
    title,
    authors: uniqueStrings(candidate.authors, 3, 120),
    coverUrl: candidate.coverUrl ? collapseText(candidate.coverUrl) : null,
    pageCount:
      typeof candidate.pageCount === 'number' && Number.isInteger(candidate.pageCount) && candidate.pageCount > 0
        ? candidate.pageCount
        : null,
    subjects: uniqueStrings(candidate.subjects, 8, 80),
    seedKeys: uniqueStrings(candidate.seedKeys, 6, 120),
    crewSource: crewmateName
      ? { crewmateName, title: collapseText(candidate.crewSource?.title ?? title).slice(0, 200) }
      : null,
    isbn13: candidate.isbn13 ?? null,
    firstPublishYear: candidate.firstPublishYear ?? null,
  };
}

/**
 * Deterministic candidate pool: drops books already on the learner's shelf/entries (by encoded
 * bookId or normalized title), dedupes by bookId/title, ranks by Crew/author/subject overlap and
 * caps the pool.
 */
export function buildRecommendationPool(input: {
  candidates: readonly RecommendationCandidate[];
  excludeBookIds: ReadonlySet<string>;
  excludeTitles: ReadonlySet<string>;
  seeds: readonly RecommendationSeed[];
  max?: number;
}): RecommendationCandidate[] {
  const max = Math.max(1, input.max ?? RECOMMENDATION_POOL_MAX);
  const seenIds = new Set<string>();
  const seenTitles = new Set<string>();
  const excludedTitles = new Set([...input.excludeTitles].map(normalizeRecommendationKey));
  const pool: RecommendationCandidate[] = [];
  for (const raw of input.candidates) {
    const candidate = normalizeCandidate(raw);
    if (!candidate) continue;
    const titleKey = normalizeRecommendationKey(candidate.title);
    if (input.excludeBookIds.has(candidate.bookId) || excludedTitles.has(titleKey)) continue;
    if (seenIds.has(candidate.bookId) || seenTitles.has(titleKey)) continue;
    seenIds.add(candidate.bookId);
    seenTitles.add(titleKey);
    pool.push(candidate);
  }
  pool.sort((a, b) => {
    const scoreDiff = candidateScore(b, input.seeds) - candidateScore(a, input.seeds);
    if (scoreDiff !== 0) return scoreDiff;
    const titleDiff = a.title.toLowerCase().localeCompare(b.title.toLowerCase());
    if (titleDiff !== 0) return titleDiff;
    return a.bookId.localeCompare(b.bookId);
  });
  return pool.slice(0, max);
}

/**
 * Merge validated AI picks with the deterministic pool. Picks are returned in AI order only when
 * their bookId is in `pool`; any non-candidate/invented pick is dropped; duplicate picks are
 * ignored; remaining slots are filled from the ranked pool with grounded fallback reasons.
 */
export function selectRecommendations(input: {
  pool: readonly RecommendationCandidate[];
  seeds: readonly RecommendationSeed[];
  aiPicks?: readonly RecommendationPick[] | null;
  count?: number;
}): ReadingRecommendation[] {
  const count = Math.max(0, input.count ?? RECOMMENDATION_COUNT);
  if (input.pool.length === 0 || count === 0) return [];
  const byId = new Map(input.pool.map((candidate) => [candidate.bookId, candidate]));
  const chosenIds = new Set<string>();
  const chosen: ReadingRecommendation[] = [];

  const push = (candidate: RecommendationCandidate, rawReason: unknown) => {
    const fallback = fallbackRecommendationReason(candidate, input.seeds);
    let reason = sanitizeRecommendationReason(rawReason, fallback);
    /* The model sometimes calls a multi-author collection "same author" because one
       contributor overlaps. Only keep a same-author claim when primary authors really match. */
    const claimsSameAuthor = /\bsame[-\s]author\b/i.test(reason);
    const verifiedSameAuthor = input.seeds.some((seed) =>
      primaryAuthorMatch(candidate.authors, seed.authors),
    );
    if (claimsSameAuthor && !verifiedSameAuthor) {
      reason = fallback;
    }
    chosen.push({
      bookId: candidate.bookId,
      title: candidate.title,
      authors: [...candidate.authors],
      coverUrl: candidate.coverUrl,
      pageCount: candidate.pageCount,
      reason,
    });
    chosenIds.add(candidate.bookId);
  };

  for (const pick of input.aiPicks ?? []) {
    if (chosen.length >= count) break;
    const bookId = collapseText(pick?.bookId);
    const candidate = byId.get(bookId);
    if (!candidate || chosenIds.has(bookId)) continue; // server drops non-candidates + duplicates
    push(candidate, pick.reason);
  }
  for (const candidate of input.pool) {
    if (chosen.length >= count) break;
    if (chosenIds.has(candidate.bookId)) continue;
    push(candidate, null);
  }
  return chosen;
}

/** Deterministic round-robin Open Library queries derived from seed subjects/authors (title fallback). */
export function recommendationQueries(
  seeds: readonly RecommendationSeed[],
  maxQueries: number = RECOMMENDATION_QUERY_MAX,
): RecommendationQuery[] {
  const ordered = [...seeds].sort((a, b) => seedPriority(b.kind) - seedPriority(a.kind));
  const metadataLists: RecommendationQuery[][] = [];
  const titleFallbacks: RecommendationQuery[] = [];
  for (const seed of ordered) {
    const queries: RecommendationQuery[] = [];
    const subjects = uniqueStrings(seed.subjects, 2, 80);
    const authors = uniqueStrings(seed.authors, 2, 120);
    // Interleave subject/author so the first round-robin pass mixes signals across seeds.
    const longest = Math.max(subjects.length, authors.length);
    for (let index = 0; index < longest; index += 1) {
      const subject = subjects[index];
      if (subject) queries.push({ q: `subject:"${subject}"`, seedKey: seed.key, label: `subject:${subject}` });
      const author = authors[index];
      if (author) queries.push({ q: `author:"${author}"`, seedKey: seed.key, label: `author:${author}` });
    }
    if (queries.length > 0) {
      metadataLists.push(queries);
    } else {
      const title = collapseText(seed.title).slice(0, 100);
      if (title) titleFallbacks.push({ q: `title:"${title}"`, seedKey: seed.key, label: `title:${title}` });
    }
  }

  const out: RecommendationQuery[] = [];
  const seen = new Set<string>();
  const add = (query: RecommendationQuery | undefined): boolean => {
    if (!query) return false;
    const key = query.q.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    out.push(query);
    return out.length >= maxQueries;
  };
  // Metadata-derived subject/author queries first (round-robin), then title-only fallbacks.
  const rounds = metadataLists.reduce((max, list) => Math.max(max, list.length), 0);
  for (let index = 0; index < rounds && out.length < maxQueries; index += 1) {
    for (const list of metadataLists) {
      if (add(list[index])) break;
    }
  }
  for (const query of titleFallbacks) {
    if (out.length >= maxQueries) break;
    add(query);
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Structured AI picks: schema + validator                              */
/* ------------------------------------------------------------------ */

export const RECOMMENDATIONS_SCHEMA_NAME = 'reading_recommendations';

export const RECOMMENDATIONS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    picks: {
      type: 'array',
      minItems: 0,
      maxItems: RECOMMENDATION_COUNT,
      items: {
        type: 'object',
        properties: {
          bookId: { type: 'string', minLength: 1, maxLength: 220 },
          reason: { type: 'string', minLength: 1, maxLength: RECOMMENDATION_REASON_MAX },
        },
        required: ['bookId', 'reason'],
        additionalProperties: false,
      },
    },
  },
  required: ['picks'],
  additionalProperties: false,
};

export interface RecommendationPicksOutput {
  picks: RecommendationPick[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/** Structural validation of the model's JSON before it is accepted (triggers one repair on failure). */
export function validateRecommendationPicks(parsed: unknown): {
  ok: boolean;
  value?: RecommendationPicksOutput;
  violations?: string[];
} {
  const violations: string[] = [];
  if (!isRecord(parsed)) return { ok: false, violations: ['output is not a JSON object'] };
  const keys = Object.keys(parsed);
  for (const key of keys) {
    if (key !== 'picks') violations.push(`unexpected field: ${key}`);
  }
  if (!Array.isArray(parsed.picks)) {
    violations.push('picks must be an array');
    return { ok: false, violations };
  }
  if (parsed.picks.length > RECOMMENDATION_COUNT) {
    violations.push(`picks must contain at most ${RECOMMENDATION_COUNT} items`);
  }
  const picks: RecommendationPick[] = [];
  parsed.picks.forEach((raw, index) => {
    if (!isRecord(raw)) {
      violations.push(`picks[${index}] must be an object`);
      return;
    }
    for (const key of Object.keys(raw)) {
      if (key !== 'bookId' && key !== 'reason') violations.push(`picks[${index}] has unexpected field: ${key}`);
    }
    const bookId = typeof raw.bookId === 'string' ? raw.bookId.trim() : '';
    const reason = typeof raw.reason === 'string' ? collapseText(raw.reason) : '';
    if (!bookId || bookId.length > 220) violations.push(`picks[${index}].bookId must be a non-empty string`);
    if (!reason || Array.from(reason).length > RECOMMENDATION_REASON_MAX) {
      violations.push(`picks[${index}].reason must be 1-${RECOMMENDATION_REASON_MAX} characters`);
    }
    if (bookId && reason) picks.push({ bookId, reason });
  });
  if (violations.length > 0) return { ok: false, violations };
  return { ok: true, value: { picks } };
}
