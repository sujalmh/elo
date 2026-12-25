import { describe, expect, it } from 'vitest';
import {
  computePagesPerDay7d,
  computeProgressPct,
  encodeBookId,
  isReadingSkillName,
  lastSevenProofDays,
  mapOpenLibraryDocs,
  normalizeCoverUrl,
  parseBookId,
} from '@/lib/domain/reading';

describe('book id encoding', () => {
  it('round-trips openlibrary and manual book ids', () => {
    const ol = encodeBookId('openlibrary', '/works/OL123W');
    expect(ol).toBe('openlibrary:/works/OL123W');
    expect(parseBookId(ol)).toEqual({ provider: 'openlibrary', providerKey: '/works/OL123W' });

    const manual = encodeBookId('manual', 'manual-abc');
    expect(parseBookId(manual)).toEqual({ provider: 'manual', providerKey: 'manual-abc' });
  });

  it('rejects unknown or empty book ids', () => {
    expect(parseBookId('')).toBeNull();
    expect(parseBookId('openlibrary:')).toBeNull();
    expect(parseBookId('manual:')).toBeNull();
    expect(parseBookId('other:abc')).toBeNull();
  });
});

describe('Open Library normalization', () => {
  const json = {
    docs: [
      {
        key: '/works/OL1W',
        title: '  The   Hobbit  ',
        author_name: ['J.R.R. Tolkien', 'J.R.R. Tolkien', '   ', 'Other Writer', 'Third', 'Fourth'],
        cover_i: 12345,
        number_of_pages_median: 310,
        isbn: ['9780547928227', '054792822X'],
        first_publish_year: 1937,
      },
      { key: '/works/OL1W', title: 'Duplicate work' },
      { title: 'Missing key' },
      { key: '/works/OL2W', title: '' },
      {
        key: '/works/OL3W',
        title: 'No cover or pages',
        cover_i: 0,
        number_of_pages_median: 0,
      },
    ],
  };

  it('normalizes fields, drops invalid rows and dedupes by work key', () => {
    const results = mapOpenLibraryDocs(json);
    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({
      bookId: 'openlibrary:/works/OL1W',
      provider: 'openlibrary',
      title: 'The Hobbit',
      authors: ['J.R.R. Tolkien', 'Other Writer', 'Third'],
      coverUrl: 'https://covers.openlibrary.org/b/id/12345-M.jpg',
      pageCount: 310,
      isbn13: '9780547928227',
      firstPublishYear: 1937,
    });
    expect(results[1]).toEqual({
      bookId: 'openlibrary:/works/OL3W',
      provider: 'openlibrary',
      title: 'No cover or pages',
      authors: [],
      coverUrl: null,
      pageCount: null,
      isbn13: null,
      firstPublishYear: null,
    });
  });

  it('respects the result limit and tolerates malformed payloads', () => {
    const many = {
      docs: Array.from({ length: 12 }, (_, i) => ({ key: `/works/OL${i}W`, title: `Book ${i}` })),
    };
    expect(mapOpenLibraryDocs(many)).toHaveLength(8);
    expect(mapOpenLibraryDocs(many, 3)).toHaveLength(3);
    expect(mapOpenLibraryDocs(null)).toEqual([]);
    expect(mapOpenLibraryDocs({ docs: 'nope' })).toEqual([]);
    expect(mapOpenLibraryDocs({ docs: [{ key: '', title: 'Missing key' }] })).toEqual([]);
  });

  it('normalizes cover URLs to https', () => {
    expect(normalizeCoverUrl(42)).toBe('https://covers.openlibrary.org/b/id/42-M.jpg');
    expect(normalizeCoverUrl('42')).toBe('https://covers.openlibrary.org/b/id/42-M.jpg');
    expect(normalizeCoverUrl('http://example.com/c.jpg')).toBe('https://example.com/c.jpg');
    expect(normalizeCoverUrl('https://example.com/c.jpg')).toBe('https://example.com/c.jpg');
    expect(normalizeCoverUrl('')).toBeNull();
    expect(normalizeCoverUrl(0)).toBeNull();
  });
});

describe('progress + pace', () => {
  it('computes progress percentages only when total pages are known', () => {
    expect(computeProgressPct(50, 100)).toBe(50);
    expect(computeProgressPct(0, 100)).toBe(0);
    expect(computeProgressPct(120, 100)).toBe(100);
    expect(computeProgressPct(33, 300)).toBe(11);
    expect(computeProgressPct(10, null)).toBeNull();
    expect(computeProgressPct(10, 0)).toBeNull();
  });

  it('builds the last 7 Proof Days oldest-first, crossing boundaries', () => {
    const days = lastSevenProofDays('2026-12-26');
    expect(days).toHaveLength(7);
    expect(days[0]).toBe('2026-12-20');
    expect(days[6]).toBe('2026-12-26');
    expect(lastSevenProofDays('2026-03-02')[0]).toBe('2026-02-24');
    expect(lastSevenProofDays('2026-12-31')[6]).toBe('2026-12-31');
  });

  it('computes pace as pages over the last 7 Proof Days ÷ 7', () => {
    expect(computePagesPerDay7d(0)).toBe(0);
    expect(computePagesPerDay7d(-5)).toBe(0);
    expect(computePagesPerDay7d(14)).toBe(2);
    expect(computePagesPerDay7d(10)).toBe(1.4);
    expect(computePagesPerDay7d(1)).toBe(0.1);
    expect(computePagesPerDay7d(25)).toBe(3.6);
  });

  it('detects Reading-capable skill names (reading/books aliases)', () => {
    expect(isReadingSkillName('Reading')).toBe(true);
    expect(isReadingSkillName('reading')).toBe(true);
    expect(isReadingSkillName('Books')).toBe(true);
    expect(isReadingSkillName('book')).toBe(true);
    expect(isReadingSkillName('Python')).toBe(false);
    expect(isReadingSkillName('')).toBe(false);
    expect(isReadingSkillName(null)).toBe(false);
  });
});
