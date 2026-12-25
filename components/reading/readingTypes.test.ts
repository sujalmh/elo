import { describe, expect, it } from 'vitest';
import type { ReadingEntry, ReadingOverviewResponse, ReadingSession } from '@/lib/contracts';
import {
  applySessionLocally,
  authorsLine,
  clampInt,
  isReadingSkillName,
  mergeReadingEntry,
  previewSearchResults,
  progressPercent,
  type ReadingOverviewWithPrivacy,
} from './readingTypes';

const entry: ReadingEntry = {
  id: 'e1',
  skillId: 's1',
  bookId: 'ol-1',
  title: 'The Hobbit',
  authors: ['J.R.R. Tolkien'],
  coverUrl: null,
  totalPages: 310,
  currentPage: 120,
  progressPct: 39,
  status: 'reading',
  rating: null,
  reviewNote: null,
  startedAt: null,
  finishedAt: null,
  updatedAt: '2026-12-26T00:00:00.000Z',
};

const overview: ReadingOverviewWithPrivacy = {
  skillId: 's1',
  current: entry,
  shelf: [entry],
  finishedCount: 0,
  pagesThisWeek: 84,
  minutesThisWeek: 110,
  pagesPerDay7d: 12,
  activeDaysThisWeek: 4,
  recentSessions: [],
  shareReading: true,
  shareReadingPublic: false,
  recommendations: [],
} satisfies ReadingOverviewResponse & { shareReadingPublic: boolean };

describe('reading helpers', () => {
  it('matches only reading-ish skill names', () => {
    expect(isReadingSkillName('Reading')).toBe(true);
    expect(isReadingSkillName('Tamil reading circle')).toBe(true);
    expect(isReadingSkillName('Books')).toBe(true);
    expect(isReadingSkillName('Book club')).toBe(true);
    expect(isReadingSkillName('Python')).toBe(false);
    expect(isReadingSkillName(null)).toBe(false);
  });

  it('clamps integers and computes progress', () => {
    expect(clampInt('18', 1, 2000)).toBe(18);
    expect(clampInt('0', 1, 2000)).toBe(1);
    expect(clampInt('', 1, 2000)).toBeNull();
    expect(clampInt('abc', 1, 2000)).toBeNull();
    expect(progressPercent(120, 310)).toBe(39);
    expect(progressPercent(10, null)).toBeNull();
    expect(progressPercent(500, 310)).toBe(100);
  });

  it('formats authors and builds preview search results', () => {
    expect(authorsLine(['A', 'B'])).toBe('A, B');
    expect(authorsLine([])).toBe('');
    expect(previewSearchResults('Sapiens').map((book) => book.bookId)).toEqual(['ol-Sapiens']);
    expect(previewSearchResults('anything else')).toHaveLength(2);
  });

  it('merges entries into current and shelf once by id', () => {
    const updated = { ...entry, currentPage: 310, status: 'finished' as const, progressPct: 100 };
    const next = mergeReadingEntry(overview, updated);
    expect(next.shelf).toHaveLength(1);
    expect(next.current?.currentPage).toBe(310);
    expect(next.finishedCount).toBe(1);
  });

  it('does not make a Want book the current book', () => {
    const want = { ...entry, id: 'e2', title: 'Dune', status: 'want' as const, progressPct: 0 };
    const next = mergeReadingEntry({ ...overview, current: null }, want);
    expect(next.current).toBeNull();
    expect(next.shelf).toHaveLength(2);
  });

  it('applies a session to stats and recent sessions', () => {
    const session: ReadingSession = {
      id: 'rs1',
      entryId: 'e1',
      bookTitle: 'The Hobbit',
      pages: 18,
      minutes: 25,
      note: null,
      proofDate: '2026-12-26',
      checkinId: null,
      createdAt: '2026-12-26T00:00:00.000Z',
    };
    const updated = { ...entry, currentPage: 138, progressPct: 45 };
    const next = applySessionLocally(overview, session, updated, 25);
    expect(next.pagesThisWeek).toBe(102);
    expect(next.minutesThisWeek).toBe(135);
    expect(next.current?.currentPage).toBe(138);
    expect(next.recentSessions[0].id).toBe('rs1');
  });
});
