// Pure + service-level tests for Reading recommendations (in-memory fakes; no network, no DB).

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChatJsonParams } from '@/lib/sarvam/client';
import {
  RECOMMENDATIONS_SCHEMA_NAME,
  RECOMMENDATION_POOL_MAX,
  RECOMMENDATION_REASON_MAX,
  buildRecommendationPool,
  fallbackRecommendationReason,
  recommendationQueries,
  selectRecommendations,
  validateRecommendationPicks,
  type RecommendationCandidate,
  type RecommendationSeed,
} from '@/lib/domain/readingRecommendations';
import {
  clearReadingRecommendationCache,
  getReadingRecommendations,
} from '@/lib/services/readingRecommendations';

const SEEDS: RecommendationSeed[] = [
  {
    key: 'own:atomic',
    title: 'Atomic Habits',
    authors: ['James Clear'],
    subjects: ['Habits', 'Self-help'],
    kind: 'finished',
    crewmateName: null,
  },
  {
    key: 'crew:deep',
    title: 'Deep Work',
    authors: ['Cal Newport'],
    subjects: ['Focus'],
    kind: 'crew_finished',
    crewmateName: 'Riya',
  },
];

function candidate(overrides: Partial<RecommendationCandidate> & { bookId: string; title: string }): RecommendationCandidate {
  return {
    authors: [],
    coverUrl: null,
    pageCount: null,
    subjects: [],
    seedKeys: [],
    crewSource: null,
    ...overrides,
  };
}

const HABITS_BOOK = candidate({
  bookId: 'openlibrary:/works/OLHABITS',
  title: 'Better Habits',
  authors: ['James Clear'],
  subjects: ['Habits'],
  seedKeys: ['own:atomic'],
});
const THEME_BOOK = candidate({
  bookId: 'openlibrary:/works/OLTHEME',
  title: 'Tiny Changes',
  authors: ['Someone Else'],
  subjects: ['Habits', 'Self-help'],
  seedKeys: ['own:atomic'],
});
const CREW_BOOK = candidate({
  bookId: 'manual:manual-deep',
  title: 'Deep Work',
  authors: ['Cal Newport'],
  subjects: [],
  seedKeys: ['crew:deep'],
  crewSource: { crewmateName: 'Riya', title: 'Deep Work' },
});
const UNRELATED_BOOK = candidate({
  bookId: 'openlibrary:/works/OLOTHER',
  title: 'Random Atlas',
  authors: ['Nobody'],
  subjects: ['Maps'],
});
const SHELF_BOOK = candidate({ bookId: 'openlibrary:/works/OLSHELF', title: 'Shelf Book', authors: ['James Clear'] });

describe('buildRecommendationPool (deterministic candidate filtering)', () => {
  it('excludes shelf bookIds and titles, dedupes by bookId/title, ranks by Crew/author/subject overlap', () => {
    const pool = buildRecommendationPool({
      candidates: [
        UNRELATED_BOOK,
        SHELF_BOOK,
        candidate({ bookId: 'openlibrary:/works/DUP-TITLE', title: '  atomic   habits ' }),
        HABITS_BOOK,
        candidate({ bookId: HABITS_BOOK.bookId, title: 'Better Habits duplicate id' }),
        THEME_BOOK,
        CREW_BOOK,
        candidate({ bookId: 'openlibrary:/works/DUP-CREW-TITLE', title: 'deep work' }),
        candidate({ bookId: '   ', title: 'Missing id' }),
        candidate({ bookId: 'openlibrary:/works/EMPTY-TITLE', title: '   ' }),
      ],
      excludeBookIds: new Set(['openlibrary:/works/OLSHELF']),
      excludeTitles: new Set(['atomic habits']),
      seeds: SEEDS,
    });
    expect(pool.map((c) => c.title)).toEqual(['Deep Work', 'Better Habits', 'Tiny Changes', 'Random Atlas']);
    expect(pool.some((c) => c.bookId === SHELF_BOOK.bookId)).toBe(false);
    expect(pool.some((c) => c.title.toLowerCase() === 'atomic habits')).toBe(false);
    expect(pool.filter((c) => c.title.toLowerCase() === 'deep work')).toHaveLength(1);
    expect(pool.filter((c) => c.bookId === HABITS_BOOK.bookId)).toHaveLength(1);
  });

  it('caps the pool at 12 candidates', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      candidate({ bookId: `openlibrary:/works/OL${i}`, title: `Book ${String(i).padStart(2, '0')}` }),
    );
    const pool = buildRecommendationPool({
      candidates: many,
      excludeBookIds: new Set(),
      excludeTitles: new Set(),
      seeds: [],
    });
    expect(pool).toHaveLength(RECOMMENDATION_POOL_MAX);
    expect(pool[0].title).toBe('Book 00');
  });
});

describe('selectRecommendations (AI picks + server-side dropping + fallback)', () => {
  const pool = [CREW_BOOK, HABITS_BOOK, THEME_BOOK, UNRELATED_BOOK];

  it('drops invented / non-candidate picks and duplicates, sanitizes reasons, and fills from the pool', () => {
    const result = selectRecommendations({
      pool,
      seeds: SEEDS,
      aiPicks: [
        { bookId: 'openlibrary:/works/INVENTED', reason: 'A made up book' },
        { bookId: THEME_BOOK.bookId, reason: '  "Because you finished Atomic Habits. Similar theme."  ' },
        { bookId: THEME_BOOK.bookId, reason: 'duplicate' },
        { bookId: HABITS_BOOK.bookId, reason: 'x'.repeat(200) },
      ],
      count: 3,
    });
    expect(result).toHaveLength(3);
    expect(result.some((r) => r.bookId.includes('INVENTED'))).toBe(false);
    expect(result[0]).toMatchObject({ bookId: THEME_BOOK.bookId, reason: 'Because you finished Atomic Habits. Similar theme.' });
    expect(result[1].bookId).toBe(HABITS_BOOK.bookId);
    expect(Array.from(result[1].reason).length).toBeLessThanOrEqual(RECOMMENDATION_REASON_MAX);
    expect(result[1].reason.endsWith('…')).toBe(true);
    expect(result[2].bookId).toBe(CREW_BOOK.bookId);
    expect(result[2].reason).toBe('Riya in your Crew finished this.');
    for (const rec of result) {
      expect(Object.keys(rec).sort()).toEqual(['authors', 'bookId', 'coverUrl', 'pageCount', 'reason', 'title']);
      expect(Array.from(rec.reason).length).toBeLessThanOrEqual(RECOMMENDATION_REASON_MAX);
    }
  });

  it('uses the deterministic ranked fallback (grounded reasons) when AI is unavailable/empty', () => {
    const result = selectRecommendations({ pool, seeds: SEEDS, aiPicks: null, count: 3 });
    expect(result.map((r) => r.bookId)).toEqual([CREW_BOOK.bookId, HABITS_BOOK.bookId, THEME_BOOK.bookId]);
    expect(result[0].reason).toBe('Riya in your Crew finished this.');
    expect(result[1].reason).toBe('You finished "Atomic Habits". Same author.');
    expect(result[2].reason).toBe('You finished "Atomic Habits". Similar theme.');
    expect(fallbackRecommendationReason(UNRELATED_BOOK, SEEDS)).toBe(
      'You finished "Atomic Habits". Try this next.',
    );
  });

  it('returns [] when the candidate pool is empty', () => {
    expect(selectRecommendations({ pool: [], seeds: SEEDS, aiPicks: [{ bookId: 'x', reason: 'y' }] })).toEqual([]);
    expect(selectRecommendations({ pool: [], seeds: [] })).toEqual([]);
  });

  it('builds grounded reasons for shelf seeds and when there are no seeds', () => {
    const shelfSeeds: RecommendationSeed[] = [
      { key: 'own:shelf', title: 'Half Read', authors: ['Author One'], subjects: ['Focus'], kind: 'shelf', crewmateName: null },
    ];
    const byAuthor = candidate({ bookId: 'openlibrary:/works/OL1', title: 'Next Book', authors: ['Author One'] });
    const byTheme = candidate({ bookId: 'openlibrary:/works/OL2', title: 'Focus Book', subjects: ['Focus'] });
    expect(fallbackRecommendationReason(byAuthor, shelfSeeds)).toBe('"Half Read" is on your shelf. Same author.');
    expect(fallbackRecommendationReason(byTheme, shelfSeeds)).toBe('"Half Read" is on your shelf. Similar theme.');
    expect(fallbackRecommendationReason(byAuthor, [])).toBe('A next read for your Reading shelf.');
  });
});

describe('same-author reason accuracy (primary author only)', () => {
  const finishedSeed: RecommendationSeed = {
    key: 'own:habits',
    title: 'Atomic Habits',
    authors: ['James Clear'],
    subjects: ['Habits'],
    kind: 'finished',
    crewmateName: null,
  };
  const collection = candidate({
    bookId: 'openlibrary:/works/OLCOLLECTION',
    title: 'Habit Collection',
    authors: ['Editor One', 'James Clear', 'Editor Two', 'Editor Three'],
    subjects: ['Habits', 'Collections'],
    seedKeys: ['own:habits'],
  });

  it('does not call a multi-author collection "same author" when only a co-author matches', () => {
    const reason = fallbackRecommendationReason(collection, [finishedSeed]);
    expect(reason).toBe('You finished "Atomic Habits". Similar theme.');
    expect(reason).not.toMatch(/same author/i);
  });

  it('falls back to a generic reason when neither primary author nor subject matches', () => {
    const anthology = candidate({
      bookId: 'openlibrary:/works/OLANTHOLOGY',
      title: 'Mixed Anthology',
      authors: ['Editor X', 'James Clear', 'Editor Y'],
      subjects: [],
    });
    const reason = fallbackRecommendationReason(anthology, [finishedSeed]);
    expect(reason).toBe('You finished "Atomic Habits". Try this next.');
    expect(reason).not.toMatch(/same author/i);
  });

  it('keeps same-author when the primary authors genuinely match', () => {
    const coauthored = candidate({
      bookId: 'openlibrary:/works/OLCOAUTH',
      title: 'Atomic Notes',
      authors: ['James Clear', 'Someone Else'],
      subjects: [],
    });
    expect(fallbackRecommendationReason(coauthored, [finishedSeed])).toBe(
      'You finished "Atomic Habits". Same author.',
    );

    const multiSeed: RecommendationSeed = {
      key: 'own:multi',
      title: 'Multi Author Book',
      authors: ['James Clear', 'Co Author'],
      subjects: [],
      kind: 'finished',
      crewmateName: null,
    };
    const primaryMatch = candidate({
      bookId: 'openlibrary:/works/OLPRIMARY',
      title: 'Next Book',
      authors: ['James Clear'],
      subjects: [],
    });
    expect(fallbackRecommendationReason(primaryMatch, [multiSeed])).toBe(
      'You finished "Multi Author Book". Same author.',
    );

    const coAuthorOnly = candidate({
      bookId: 'openlibrary:/works/OLCOAUTHORONLY',
      title: 'Co-authored Next',
      authors: ['Co Author'],
      subjects: [],
    });
    expect(fallbackRecommendationReason(coAuthorOnly, [multiSeed])).not.toMatch(/same author/i);
  });

  it('replaces an AI same-author claim for co-author-only overlap with the grounded fallback', () => {
    const pool = [
      collection,
      candidate({
        bookId: 'openlibrary:/works/OLTHEME2',
        title: 'Habit Themes',
        authors: ['Someone Else'],
        subjects: ['Habits'],
      }),
    ];
    const result = selectRecommendations({
      pool,
      seeds: [finishedSeed],
      aiPicks: [
        {
          bookId: collection.bookId,
          reason: 'You finished "Atomic Habits". Same author.',
        },
      ],
      count: 1,
    });
    expect(result[0].reason).toBe('You finished "Atomic Habits". Similar theme.');
    expect(result[0].reason).not.toMatch(/same author/i);
  });
});

describe('recommendationQueries + AI pick validation', () => {
  it('builds at most 4 deduped subject/author queries, prioritising finished/Crew seeds and falling back to title', () => {
    const seeds: RecommendationSeed[] = [
      { key: 'own:shelf', title: 'Shelf Book', authors: ['Shelf Author'], subjects: ['Shelf Subject'], kind: 'shelf', crewmateName: null },
      ...SEEDS,
      { key: 'own:no-meta', title: 'Title Only Book', authors: [], subjects: [], kind: 'finished', crewmateName: null },
    ];
    const queries = recommendationQueries(seeds, 4);
    expect(queries).toHaveLength(4);
    // Round-robin across metadata seeds (finished/Crew before shelf), then the first author query.
    expect(queries.map((q) => q.q)).toEqual([
      'subject:"Habits"',
      'subject:"Focus"',
      'subject:"Shelf Subject"',
      'author:"James Clear"',
    ]);
    expect(new Set(queries.map((q) => q.q.toLowerCase())).size).toBe(queries.length);
    const titleOnly = recommendationQueries([{ key: 'own:x', title: 'My Manual Book', authors: [], subjects: [], kind: 'finished', crewmateName: null }], 4);
    expect(titleOnly).toEqual([{ q: 'title:"My Manual Book"', seedKey: 'own:x', label: 'title:My Manual Book' }]);
  });

  it('validates strict AI picks JSON and rejects malformed/non-candidate-shaped output', () => {
    expect(validateRecommendationPicks({ picks: [{ bookId: 'openlibrary:/works/OL1', reason: 'Because you finished Atomic Habits.' }] }).ok).toBe(true);
    expect(validateRecommendationPicks({ picks: [] }).ok).toBe(true);
    expect(validateRecommendationPicks(null).ok).toBe(false);
    expect(validateRecommendationPicks({ picks: 'nope' }).ok).toBe(false);
    expect(validateRecommendationPicks({ picks: [], extra: true }).ok).toBe(false);
    expect(validateRecommendationPicks({ picks: [{ bookId: '', reason: 'x' }] }).ok).toBe(false);
    expect(validateRecommendationPicks({ picks: [{ bookId: 'a', reason: '' }] }).ok).toBe(false);
    expect(validateRecommendationPicks({ picks: [{ bookId: 'a', reason: 'x'.repeat(121) }] }).ok).toBe(false);
    expect(validateRecommendationPicks({ picks: [{ bookId: 'a', reason: 'ok', extra: 1 }] }).ok).toBe(false);
    expect(validateRecommendationPicks({ picks: Array.from({ length: 4 }, () => ({ bookId: 'a', reason: 'ok' })) }).ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Service orchestration with in-memory fakes                           */
/* ------------------------------------------------------------------ */

interface FakeAdminOptions {
  bookCache?: Array<Record<string, unknown>>;
  upserts?: Array<Record<string, unknown>>;
  cacheRows?: Array<Record<string, unknown>>;
  cacheReads?: Array<Record<string, unknown>>;
  cacheWrites?: Array<Record<string, unknown>>;
  cacheReadError?: { code?: string } | null;
  cacheWriteError?: { code?: string } | null;
}

function fakeAdmin(options: FakeAdminOptions = {}): SupabaseClient {
  const from = (table: string) => {
    if (table === 'book_cache') {
      return {
        select: () => ({
          in: async () => ({ data: options.bookCache ?? [], error: null }),
        }),
        upsert: async (rows: Array<Record<string, unknown>>) => {
          for (const row of rows) options.upserts?.push(row);
          return { error: null };
        },
      };
    }
    if (table === 'crew_members') {
      // getActiveMembership: no Crew for this user in these tests.
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        }),
      };
    }
    if (table === 'reading_recommendation_cache') {
      return {
        select: () => ({
          eq: (_column: string, userId: string) => ({
            eq: (_column2: string, fingerprint: string) => ({
              maybeSingle: async () => {
                options.cacheReads?.push({ userId, fingerprint });
                if (options.cacheReadError) return { data: null, error: options.cacheReadError };
                const row =
                  options.cacheRows?.find(
                    (candidate) => candidate.user_id === userId && candidate.fingerprint === fingerprint,
                  ) ?? null;
                return { data: row ?? null, error: null };
              },
            }),
          }),
        }),
        upsert: async (row: Record<string, unknown>) => {
          options.cacheWrites?.push(row);
          if (options.cacheWriteError) return { error: options.cacheWriteError };
          return { error: null };
        },
      };
    }
    throw new Error(`unexpected table ${table}`);
  };
  return { from } as unknown as SupabaseClient;
}

function openLibraryJson(docs: Array<Record<string, unknown>>) {
  return { ok: true, json: async () => ({ docs }) };
}

const OWN_ATOMIC_CACHE = {
  id: 'cache-atomic',
  provider: 'openlibrary',
  provider_key: '/works/OLATOMIC',
  title: 'Atomic Habits',
  authors: ['James Clear'],
  cover_url: null,
  page_count: 320,
  subjects: ['Habits', 'Self-help'],
  isbn13: null,
  first_publish_year: 2018,
};

const OWN_ATOMIC_ENTRY = {
  id: 'entry-atomic',
  book_id: 'cache-atomic',
  title: 'Atomic Habits',
  authors: ['James Clear'],
  cover_url: null,
  total_pages: 320,
  status: 'finished' as const,
};

describe('getReadingRecommendations service (deterministic + persistent cache)', () => {
  beforeEach(() => clearReadingRecommendationCache());

  it('returns [] and skips Open Library when there are no finished/shelf books and no Crew books', async () => {
    const cacheWrites: Array<Record<string, unknown>> = [];
    const fetcher = vi.fn();
    const result = await getReadingRecommendations({
      userId: 'u-empty',
      skillId: 's1',
      entries: [],
      admin: fakeAdmin({ cacheWrites }),
      deps: { fetcher: fetcher as unknown as typeof fetch },
    });
    expect(result).toEqual([]);
    expect(fetcher).not.toHaveBeenCalled();
    expect(cacheWrites).toHaveLength(1);
    expect(cacheWrites[0]?.recommendations_json).toEqual([]);
  });

  it('builds candidates deterministically from Open Library, excludes shelf books, persists a per-user fingerprint cache, and reuses L1 + L2', async () => {
    const upserts: Array<Record<string, unknown>> = [];
    const cacheReads: Array<Record<string, unknown>> = [];
    const cacheWrites: Array<Record<string, unknown>> = [];
    const admin = fakeAdmin({ bookCache: [OWN_ATOMIC_CACHE], upserts, cacheReads, cacheWrites });
    const fetcher = vi.fn(async () =>
      openLibraryJson([
        // Same book already on the learner's shelf — must be excluded.
        { key: '/works/OLATOMIC', title: 'Atomic Habits', author_name: ['James Clear'], subject: ['Habits'] },
        { key: '/works/OLHABITS', title: 'Better Habits', author_name: ['James Clear'], subject: ['Habits'] },
        { key: '/works/OLTHEME', title: 'Tiny Changes', author_name: ['Someone Else'], subject: ['Habits', 'Self-help'] },
        { key: '/works/OLOTHER', title: 'Random Atlas', author_name: ['Nobody'], subject: ['Maps'] },
      ]),
    );
    const deps = { fetcher: fetcher as unknown as typeof fetch };
    const result = await getReadingRecommendations({
      userId: 'u-own',
      skillId: 's-reading',
      entries: [OWN_ATOMIC_ENTRY],
      admin,
      now: new Date('2026-12-27T12:00:00+05:30'),
      deps,
    });

    expect(fetcher).toHaveBeenCalledTimes(3); // 2 subjects + 1 author from Atomic Habits
    expect(String((fetcher.mock.calls as unknown[][])[0]?.[0])).toContain('subject%3A%22Habits%22');
    expect(result).toHaveLength(3);
    // Deterministic ranking: same-author match first, then subject match, then fallback.
    expect(result.map((r) => r.title)).toEqual(['Better Habits', 'Tiny Changes', 'Random Atlas']);
    expect(result.some((r) => r.title === 'Atomic Habits')).toBe(false);
    expect(result[0].reason).toBe('You finished "Atomic Habits". Same author.');
    expect(result[1].reason).toBe('You finished "Atomic Habits". Similar theme.');
    expect(result[2].reason).toBe('You finished "Atomic Habits". Try this next.');

    // Open Library candidates are cached in book_cache so "Add to shelf" by bookId works.
    expect(upserts.map((row) => row.provider_key).sort()).toEqual(['/works/OLHABITS', '/works/OLOTHER', '/works/OLTHEME']);
    expect(upserts.every((row) => row.provider === 'openlibrary' && Array.isArray(row.subjects))).toBe(true);

    // Persistent cache row is keyed by user + fingerprint hex with a future expiry.
    expect(cacheReads).toHaveLength(1);
    expect(cacheReads[0]?.userId).toBe('u-own');
    expect(String(cacheReads[0]?.fingerprint)).toMatch(/^[0-9a-f]{64}$/);
    expect(cacheWrites).toHaveLength(1);
    expect(cacheWrites[0]).toMatchObject({ user_id: 'u-own', recommendations_json: result });
    expect(Date.parse(String(cacheWrites[0]?.expires_at))).toBeGreaterThan(Date.now());

    // Second call on the same day + same shelf hits the in-memory L1 cache (no extra OL/cache reads).
    const again = await getReadingRecommendations({
      userId: 'u-own',
      skillId: 's-reading',
      entries: [OWN_ATOMIC_ENTRY],
      admin,
      now: new Date('2026-12-27T12:05:00+05:30'),
      deps,
    });
    expect(again).toEqual(result);
    expect(fetcher).toHaveBeenCalledTimes(3);
    expect(cacheReads).toHaveLength(1);

    // Clear L1 (new serverless instance): persistent L2 cache serves the same result without OL calls.
    clearReadingRecommendationCache();
    const fromL2 = await getReadingRecommendations({
      userId: 'u-own',
      skillId: 's-reading',
      entries: [OWN_ATOMIC_ENTRY],
      admin: fakeAdmin({
        bookCache: [OWN_ATOMIC_CACHE],
        cacheRows: [
          {
            user_id: 'u-own',
            fingerprint: cacheWrites[0]?.fingerprint,
            recommendations_json: result,
            expires_at: new Date(Date.now() + 60_000).toISOString(),
          },
        ],
      }),
      now: new Date('2026-12-27T12:10:00+05:30'),
      deps,
    });
    expect(fromL2).toEqual(result);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('ignores expired/corrupt persistent cache rows and gracefully continues on cache DB failures', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fetcher = vi.fn(async () =>
        openLibraryJson([
          { key: '/works/OLHABITS', title: 'Better Habits', author_name: ['James Clear'], subject: ['Habits'] },
          { key: '/works/OLTHEME', title: 'Tiny Changes', author_name: ['Someone Else'], subject: ['Habits'] },
        ]),
      );
      const result = await getReadingRecommendations({
        userId: 'u-expired',
        skillId: 's-reading',
        entries: [OWN_ATOMIC_ENTRY],
        admin: fakeAdmin({
          bookCache: [OWN_ATOMIC_CACHE],
          cacheRows: [
            {
              user_id: 'u-expired',
              fingerprint: 'expired-fingerprint',
              recommendations_json: 'not-an-array',
              expires_at: new Date(Date.now() - 60_000).toISOString(),
            },
          ],
        }),
        now: new Date('2026-12-27T12:00:00+05:30'),
        deps: { fetcher: fetcher as unknown as typeof fetch },
      });
      expect(result.map((r) => r.title)).toEqual(['Better Habits', 'Tiny Changes']);
      expect(result[0].reason).toBe('You finished "Atomic Habits". Same author.');
      expect(result[1].reason).toBe('You finished "Atomic Habits". Similar theme.');

      // Cache table missing/erroring never breaks recommendations (read + write failures).
      clearReadingRecommendationCache();
      const failureResult = await getReadingRecommendations({
        userId: 'u-cache-error',
        skillId: 's-reading',
        entries: [OWN_ATOMIC_ENTRY],
        admin: fakeAdmin({
          bookCache: [OWN_ATOMIC_CACHE],
          cacheReadError: { code: '42P01' },
          cacheWriteError: { code: '42P01' },
        }),
        now: new Date('2026-12-27T12:00:00+05:30'),
        deps: { fetcher: fetcher as unknown as typeof fetch },
      });
      expect(failureResult.map((r) => r.title)).toEqual(['Better Habits', 'Tiny Changes']);
      expect(JSON.stringify(log.mock.calls)).not.toContain('Atomic Habits');
    } finally {
      log.mockRestore();
    }
  });
});
