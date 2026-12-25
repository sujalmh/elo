import type {
  BookSearchResult,
  ReadingEntry,
  ReadingOverviewResponse,
  ReadingStatus,
  ReadingSession,
} from '@/lib/contracts';

/**
 * Local widening for the public-proof privacy flag the backend is adding.
 * Response/request bodies are cast at the fetch seam until contracts land.
 */
export type ReadingOverviewWithPrivacy = ReadingOverviewResponse & {
  shareReadingPublic?: boolean;
};

export interface ReadingPrivacyState {
  shareReading: boolean;
  shareReadingPublic: boolean;
}

export type ReadingPrivacyResponseWithPublic = ReadingPrivacyState;

export const READING_SKILL_NAME_RE = /reading|books?/i;

export const READING_STATUS_LABEL: Record<ReadingStatus, string> = {
  want: 'Want',
  reading: 'Reading',
  finished: 'Finished',
};

export const READING_TABS: readonly ReadingStatus[] = ['want', 'reading', 'finished'];

/** Only the Reading skill (or a book-named skill) shows book tools. */
export function isReadingSkillName(name: string | null | undefined): boolean {
  return READING_SKILL_NAME_RE.test(name ?? '');
}

export function clampInt(value: string | number | null | undefined, min: number, max: number): number | null {
  if (value == null || String(value).trim() === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num)) return null;
  const rounded = Math.round(num);
  return Math.min(max, Math.max(min, rounded));
}

export function progressPercent(currentPage: number, totalPages: number | null): number | null {
  if (!totalPages || totalPages <= 0) return null;
  return Math.min(100, Math.max(0, Math.round((Math.max(0, currentPage) / totalPages) * 100)));
}

export function authorsLine(authors: readonly string[] | undefined | null): string {
  return (authors ?? []).filter(Boolean).join(', ');
}

/** Stable painted tile tone for a book without a cover image. */
export function bookTileTone(seed: string): string {
  const tones = ['leaf', 'marigold', 'indigo', 'vermilion', 'sky'] as const;
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return tones[Math.abs(hash) % tones.length];
}

/** Sample search results for dev preview; never calls the search API. */
export function previewSearchResults(query: string): BookSearchResult[] {
  const q = query.trim().toLowerCase();
  const samples: BookSearchResult[] = [
    {
      bookId: 'ol-Fellowship',
      provider: 'openlibrary',
      title: 'The Fellowship of the Ring',
      authors: ['J.R.R. Tolkien'],
      coverUrl: null,
      pageCount: 423,
      isbn13: null,
      firstPublishYear: 1954,
    },
    {
      bookId: 'ol-Sapiens',
      provider: 'openlibrary',
      title: 'Sapiens',
      authors: ['Yuval Noah Harari'],
      coverUrl: null,
      pageCount: 498,
      isbn13: null,
      firstPublishYear: 2011,
    },
  ];
  if (!q) return samples;
  const matches = samples.filter(
    (book) =>
      book.title.toLowerCase().includes(q) ||
      book.authors.some((author) => author.toLowerCase().includes(q)),
  );
  return matches.length > 0 ? matches : samples;
}

/** Merge a server/local entry into the current book and shelf by id. */
export function mergeReadingEntry(
  overview: ReadingOverviewWithPrivacy,
  entry: ReadingEntry,
): ReadingOverviewWithPrivacy {
  const shelfExists = overview.shelf.some((item) => item.id === entry.id);
  const shelf = shelfExists
    ? overview.shelf.map((item) => (item.id === entry.id ? entry : item))
    : [entry, ...overview.shelf];
  const current = overview.current
    ? overview.current.id === entry.id
      ? entry
      : overview.current
    : entry.status === 'reading'
      ? entry
      : null;
  const finishedIds = new Set<string>();
  for (const item of shelf) {
    if (item.status === 'finished') finishedIds.add(item.id);
  }
  if (current?.status === 'finished') finishedIds.add(current.id);
  return { ...overview, current, shelf, finishedCount: finishedIds.size };
}

/** Add a session to local stats while the server refresh catches up. */
export function applySessionLocally(
  overview: ReadingOverviewWithPrivacy,
  session: ReadingSession,
  entry: ReadingEntry,
  minutes: number | null,
): ReadingOverviewWithPrivacy {
  const merged = mergeReadingEntry(overview, entry);
  return {
    ...merged,
    pagesThisWeek: merged.pagesThisWeek + Math.max(0, session.pages),
    minutesThisWeek: merged.minutesThisWeek + Math.max(0, minutes ?? 0),
    recentSessions: [session, ...merged.recentSessions].slice(0, 20),
  };
}
