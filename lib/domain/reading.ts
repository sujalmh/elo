// Pure Reading helpers: Open Library search normalization, book-id encoding, progress and the
// transparent 7-day pace (pages logged in the last 7 Proof Days ÷ 7). No IO, no env.

import type { BookSearchResult } from '@/lib/contracts';
import { resolveSkillIdentity } from '@/lib/domain/skillCatalogue';

export const OPEN_LIBRARY_PROVIDER = 'openlibrary' as const;
export const MANUAL_PROVIDER = 'manual' as const;
export const READING_SLUG = 'reading';
export const READING_SEARCH_LIMIT = 8;
/** Transparent pace window: the last 7 completed/today Proof Days. */
export const PACE_WINDOW_DAYS = 7;

export type BookProvider = typeof OPEN_LIBRARY_PROVIDER | typeof MANUAL_PROVIDER;

export interface ParsedBookId {
  provider: BookProvider;
  providerKey: string;
}

/** Encode a cached book into an opaque `bookId` clients pass back when adding to their shelf. */
export function encodeBookId(provider: BookProvider, providerKey: string): string {
  return `${provider}:${providerKey}`;
}

export function parseBookId(bookId: string): ParsedBookId | null {
  if (typeof bookId !== 'string') return null;
  const trimmed = bookId.trim();
  if (trimmed.startsWith(`${OPEN_LIBRARY_PROVIDER}:`)) {
    const key = trimmed.slice(OPEN_LIBRARY_PROVIDER.length + 1);
    if (!key || key.length > 200) return null;
    return { provider: OPEN_LIBRARY_PROVIDER, providerKey: key };
  }
  const manualPrefix = `${MANUAL_PROVIDER}:`;
  if (trimmed.startsWith(manualPrefix)) {
    const key = trimmed.slice(manualPrefix.length);
    if (!key || key.length > 200) return null;
    return { provider: MANUAL_PROVIDER, providerKey: key };
  }
  return null;
}

/** True when a shelf skill name canonicalizes into the Reading skill (reading/books/book). */
export function isReadingSkillName(name: string | null | undefined): boolean {
  if (!name) return false;
  return resolveSkillIdentity(name).slug === READING_SLUG;
}

/** Normalize an Open Library cover id/url into an https cover URL (or null). */
export function normalizeCoverUrl(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return `https://covers.openlibrary.org/b/id/${Math.trunc(value)}-M.jpg`;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed.startsWith('https://')) return trimmed;
    if (trimmed.startsWith('http://')) return `https://${trimmed.slice('http://'.length)}`;
    if (/^\d+$/.test(trimmed)) return `https://covers.openlibrary.org/b/id/${trimmed}-M.jpg`;
  }
  return null;
}

function asStringArray(value: unknown, max: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const clean = item.replace(/\s+/g, ' ').trim();
    if (!clean || clean.length > maxLength) continue;
    if (out.includes(clean)) continue;
    out.push(clean);
    if (out.length >= max) break;
  }
  return out;
}

function pickIsbn13(value: unknown): string | null {
  if (!Array.isArray(value)) return null;
  for (const item of value) {
    const digits = typeof item === 'string' ? item.replace(/[^0-9Xx]/g, '') : '';
    if (/^97[89]\d{10}$/.test(digits)) return digits;
  }
  return null;
}

function positiveInt(value: unknown, max: number): number | null {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  if (!Number.isFinite(n)) return null;
  const rounded = Math.round(n);
  return rounded >= 1 && rounded <= max ? rounded : null;
}

/**
 * Normalize the `docs` of an Open Library search response (`/search.json`) into result cards.
 * Drops entries without a work key/title; dedupes by work key; caps at `limit`.
 */
export interface OpenLibraryDocResult extends BookSearchResult {
  /** Normalized Open Library subjects (used by Reading recommendations; not part of BookSearchResult). */
  subjects: string[];
}

/** Like mapOpenLibraryDocs, but also keeps up to 8 normalized Open Library subjects per doc. */
export function mapOpenLibraryDocsWithSubjects(
  json: unknown,
  limit: number = READING_SEARCH_LIMIT,
): OpenLibraryDocResult[] {
  const docs = (json as { docs?: unknown } | null)?.docs;
  if (!Array.isArray(docs)) return [];
  const seen = new Set<string>();
  const results: OpenLibraryDocResult[] = [];
  for (const raw of docs) {
    if (!raw || typeof raw !== 'object') continue;
    const doc = raw as Record<string, unknown>;
    const key = typeof doc.key === 'string' ? doc.key.trim() : '';
    const title = typeof doc.title === 'string' ? doc.title.replace(/\s+/g, ' ').trim() : '';
    if (!key || !title || title.length > 200) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    results.push({
      bookId: encodeBookId(OPEN_LIBRARY_PROVIDER, key),
      provider: OPEN_LIBRARY_PROVIDER,
      title: title.slice(0, 200),
      authors: asStringArray(doc.author_name, 3, 120),
      coverUrl: normalizeCoverUrl(doc.cover_i ?? doc.cover_edition_key),
      pageCount: positiveInt(doc.number_of_pages_median, 20000),
      isbn13: pickIsbn13(doc.isbn),
      firstPublishYear: positiveInt(doc.first_publish_year, 3000),
      subjects: asStringArray(doc.subject, 8, 80),
    });
    if (results.length >= limit) break;
  }
  return results;
}

/** Normalize the `docs` of an Open Library search response (`/search.json`) into result cards. */
export function mapOpenLibraryDocs(json: unknown, limit: number = READING_SEARCH_LIMIT): BookSearchResult[] {
  return mapOpenLibraryDocsWithSubjects(json, limit).map(({ subjects: _subjects, ...result }) => result);
}

/** Reading progress percentage 0–100 (rounded), or null when total pages are unknown. */
export function computeProgressPct(currentPage: number, totalPages: number | null | undefined): number | null {
  if (!totalPages || totalPages <= 0) return null;
  const clamped = Math.max(0, Math.min(totalPages, currentPage));
  return Math.round((clamped / totalPages) * 100);
}

/**
 * The last 7 Proof Days (oldest first, ending with `today`) used for reading pace/stats.
 * Pure date arithmetic on YYYY-MM-DD strings.
 */
export function lastSevenProofDays(today: string): string[] {
  const [y, m, d] = today.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d);
  return Array.from({ length: PACE_WINDOW_DAYS }, (_, i) =>
    new Date(base - (PACE_WINDOW_DAYS - 1 - i) * 86_400_000).toISOString().slice(0, 10),
  );
}

/** Transparent 7-day pace = pages in the last 7 Proof Days ÷ 7, rounded to 1 decimal. */
export function computePagesPerDay7d(pagesInLast7Days: number): number {
  if (!Number.isFinite(pagesInLast7Days) || pagesInLast7Days <= 0) return 0;
  return Math.round((pagesInLast7Days / PACE_WINDOW_DAYS) * 10) / 10;
}
