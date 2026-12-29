import { describe, expect, it } from 'vitest';
import {
  ANALYTICS_RETENTION_DAYS,
  AUDIO_BUCKET,
  AUDIO_RETENTION_DAYS,
  IDEMPOTENCY_TTL_HOURS,
  LADDER_CACHE_RETENTION_DAYS,
  LEGACY_OLLIE_TTS_RETENTION_DAYS,
  LEGACY_OLLIE_TTS_PREFIXES,
  RECALL_PROMPT_GRACE_HOURS,
  TTS_BUCKET,
  TTS_CACHE_RETENTION_DAYS,
  extractStoragePaths,
  retentionCutoffs,
} from '@/lib/services/retention';

describe('retention constants', () => {
  it('match architecture §5.6 / §9', () => {
    expect(AUDIO_RETENTION_DAYS).toBe(30);
    expect(IDEMPOTENCY_TTL_HOURS).toBe(24);
    expect(ANALYTICS_RETENTION_DAYS).toBe(90);
    expect(RECALL_PROMPT_GRACE_HOURS).toBe(24);
    expect(AUDIO_BUCKET).toBe('proof-audio');
    expect(TTS_BUCKET).toBe('tts-audio');
    expect(TTS_CACHE_RETENTION_DAYS).toBe(45);
    expect(LEGACY_OLLIE_TTS_RETENTION_DAYS).toBe(30);
    expect(LADDER_CACHE_RETENTION_DAYS).toBe(30);
    expect(LEGACY_OLLIE_TTS_PREFIXES).toEqual(['ollie/chat', 'ollie/speak', 'ollie/brief']);
  });
});

describe('retentionCutoffs', () => {
  it('computes 30d / 24h / 90d cutoffs as ISO instants relative to now', () => {
    const now = new Date('2026-12-25T12:00:00.000Z');
    expect(retentionCutoffs(now)).toEqual({
      audioIso: '2026-11-25T12:00:00.000Z',
      idempotencyIso: '2026-12-24T12:00:00.000Z',
      analyticsIso: '2026-09-26T12:00:00.000Z',
      recallExpiredIso: '2026-12-24T12:00:00.000Z',
      ttsCacheIso: '2026-11-10T12:00:00.000Z',
    });
  });

  it('handles month and year boundaries', () => {
    const cutoffs = retentionCutoffs(new Date('2026-01-15T00:00:00.000Z'));
    expect(cutoffs.audioIso).toBe('2025-12-16T00:00:00.000Z');
    expect(cutoffs.analyticsIso).toBe('2025-10-17T00:00:00.000Z');
    expect(cutoffs.idempotencyIso).toBe('2026-01-14T00:00:00.000Z');
  });

  it('keeps sub-second precision and does not mutate now', () => {
    const now = new Date('2026-03-01T05:30:45.123Z');
    const cutoffs = retentionCutoffs(now);
    expect(cutoffs.idempotencyIso).toBe('2026-02-28T05:30:45.123Z');
    expect(cutoffs.recallExpiredIso).toBe(cutoffs.idempotencyIso);
    expect(now.toISOString()).toBe('2026-03-01T05:30:45.123Z');
  });

  it('is stable for the same instant', () => {
    const now = new Date('2026-12-25T12:00:00.000Z');
    expect(retentionCutoffs(new Date(now.getTime()))).toEqual(retentionCutoffs(now));
  });
});

describe('extractStoragePaths', () => {
  it('returns [] for empty / non-string values', () => {
    expect(extractStoragePaths(null)).toEqual([]);
    expect(extractStoragePaths(undefined)).toEqual([]);
    expect(extractStoragePaths(42)).toEqual([]);
    expect(extractStoragePaths('')).toEqual([]);
    expect(extractStoragePaths('   ')).toEqual([]);
    expect(extractStoragePaths([])).toEqual([]);
    expect(extractStoragePaths({})).toEqual([]);
  });

  it('reads a plain string path', () => {
    expect(extractStoragePaths('proof-1/q-abc.mp3')).toEqual(['proof-1/q-abc.mp3']);
  });

  it('reads an array of paths, dropping blanks and duplicates, keeping order', () => {
    expect(
      extractStoragePaths(['proof-1/q-1.mp3', '  ', 'proof-1/q-2.mp3', 'proof-1/q-1.mp3', null, 7]),
    ).toEqual(['proof-1/q-1.mp3', 'proof-1/q-2.mp3']);
  });

  it('walks nested objects and arrays (mixed JSON shapes)', () => {
    expect(
      extractStoragePaths({
        q1: 'p1/q-1.mp3',
        q2: { en: 'p1/q-2-en.mp3', hi: 'p1/q-2-hi.mp3' },
        q3: ['p1/q-3.mp3', 3, false],
        empty: null,
      }),
    ).toEqual(['p1/q-1.mp3', 'p1/q-2-en.mp3', 'p1/q-2-hi.mp3', 'p1/q-3.mp3']);
  });

  it('trims whitespace around paths and de-duplicates across branches', () => {
    expect(extractStoragePaths([' a/b.mp3 ', 'a/b.mp3', { x: 'c/d.mp3' }])).toEqual(['a/b.mp3', 'c/d.mp3']);
  });
});
