import { describe, expect, it } from 'vitest';
import {
  answerStoragePath,
  assertAnswerDuration,
  assertProofDuration,
  durationBoundsFor,
  errorIsUniqueViolation,
  extensionForMime,
  isAllowedAudioMime,
  isSafetyRejected,
  keytermsFor,
  mimeFromStoragePath,
  notebookTitleFor,
  normalizeMime,
  proofStoragePath,
  rejectionErrorCode,
  sha256Hex,
  wordCount,
} from '@/lib/services/proofs';

describe('wordCount', () => {
  it('counts whitespace-delimited words', () => {
    expect(wordCount('')).toBe(0);
    expect(wordCount('   \n\t ')).toBe(0);
    expect(wordCount('one')).toBe(1);
    expect(wordCount('  one   two\tthree\nfour ')).toBe(4);
    expect(wordCount('one,two three.')).toBe(2);
  });

  it('matches the 20-word typed-proof floor and 8-word answer floor', () => {
    const nineteen = Array.from({ length: 19 }, (_, i) => `word${i}`).join(' ');
    const twenty = `${nineteen} word19`;
    expect(wordCount(nineteen)).toBe(19);
    expect(wordCount(twenty)).toBe(20);
    expect(wordCount('   ' + twenty + '   ')).toBe(20);
    const seven = 'one two three four five six seven';
    expect(wordCount(seven)).toBe(7);
    expect(wordCount(`${seven} eight`)).toBe(8);
  });
});

describe('MIME normalization + extensions', () => {
  it('strips parameters, trims and lowercases', () => {
    expect(normalizeMime('Audio/WebM;codecs=opus')).toBe('audio/webm');
    expect(normalizeMime(' audio/mp4 ; codecs="mp4a.40.2" ')).toBe('audio/mp4');
    expect(normalizeMime('AUDIO/OGG')).toBe('audio/ogg');
    expect(normalizeMime('')).toBe('');
    expect(normalizeMime(null)).toBe('');
    expect(normalizeMime(undefined)).toBe('');
  });

  it('maps the five allowed MIME types to extensions', () => {
    expect(extensionForMime('audio/webm;codecs=opus')).toBe('webm');
    expect(extensionForMime('audio/mp4')).toBe('mp4');
    expect(extensionForMime('audio/x-m4a')).toBe('m4a');
    expect(extensionForMime('audio/m4a')).toBe('m4a');
    expect(extensionForMime('audio/m4a;codecs=mp4a.40.2')).toBe('m4a');
    expect(extensionForMime('audio/ogg;codecs=opus')).toBe('ogg');
    expect(extensionForMime('audio/wav')).toBe('wav');
    expect(extensionForMime('AUDIO/WAV; codecs=1')).toBe('wav');
  });

  it('rejects unsupported MIME types', () => {
    expect(extensionForMime('audio/mpeg')).toBeNull();
    expect(extensionForMime('video/webm')).toBeNull();
    expect(extensionForMime('audio/x-wav')).toBeNull();
    expect(extensionForMime('application/octet-stream')).toBeNull();
    expect(extensionForMime('')).toBeNull();
    expect(isAllowedAudioMime('audio/webm;codecs=opus')).toBe(true);
    expect(isAllowedAudioMime('audio/m4a')).toBe(true);
    expect(isAllowedAudioMime('audio/mp3')).toBe(false);
  });

  it('recovers MIME from stored paths', () => {
    expect(mimeFromStoragePath('c/u/2026-12-25/p/proof.webm')).toBe('audio/webm');
    expect(mimeFromStoragePath('c/u/2026-12-25/p/answer.m4a')).toBe('audio/x-m4a');
    expect(mimeFromStoragePath('x/proof.WAV')).toBe('audio/wav');
    expect(mimeFromStoragePath('x/proof')).toBeNull();
    expect(mimeFromStoragePath('x/proof.mp3')).toBeNull();
  });
});

describe('storage paths', () => {
  it('uses the locked bucket layout', () => {
    expect(proofStoragePath('crew1', 'user1', '2026-12-25', 'proof1', 'webm')).toBe(
      'crew1/user1/2026-12-25/proof1/proof.webm',
    );
    expect(answerStoragePath('crew1', 'user1', '2026-12-25', 'proof1', 'm4a')).toBe(
      'crew1/user1/2026-12-25/proof1/answer.m4a',
    );
  });
});

describe('sha256Hex', () => {
  it('matches known SHA-256 vectors', () => {
    expect(sha256Hex(new TextEncoder().encode('abc'))).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex(new Uint8Array())).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('is a lowercase 64-char hex digest and changes with content', () => {
    const a = sha256Hex(new Uint8Array([1, 2, 3]));
    const b = sha256Hex(new Uint8Array([1, 2, 4]));
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });
});

describe('duration bounds', () => {
  it('uses 8–15s for Rescue and 10–28s for full/bonus', () => {
    expect(durationBoundsFor('rescue')).toEqual({ minMs: 8_000, maxMs: 15_000 });
    expect(durationBoundsFor('full')).toEqual({ minMs: 10_000, maxMs: 28_000 });
    expect(durationBoundsFor('bonus')).toEqual({ minMs: 10_000, maxMs: 28_000 });
  });

  it('accepts inclusive boundaries', () => {
    expect(() => assertProofDuration('rescue', 8_000)).not.toThrow();
    expect(() => assertProofDuration('rescue', 15_000)).not.toThrow();
    expect(() => assertProofDuration('full', 10_000)).not.toThrow();
    expect(() => assertProofDuration('full', 28_000)).not.toThrow();
    expect(() => assertProofDuration('bonus', 10_000)).not.toThrow();
    expect(() => assertProofDuration('bonus', 28_000)).not.toThrow();
  });

  it('throws 422 audio_too_short / audio_too_long just outside bounds', () => {
    try {
      assertProofDuration('rescue', 7_999);
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'audio_too_short', status: 422 });
    }
    try {
      assertProofDuration('rescue', 15_001);
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'audio_too_long', status: 422 });
    }
    try {
      assertProofDuration('full', 9_999);
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'audio_too_short', status: 422 });
    }
    try {
      assertProofDuration('bonus', 28_001);
      expect.unreachable();
    } catch (error) {
      expect(error).toMatchObject({ code: 'audio_too_long', status: 422 });
    }
  });

  it('bounds answer audio at 10–20s', () => {
    expect(() => assertAnswerDuration(10_000)).not.toThrow();
    expect(() => assertAnswerDuration(20_000)).not.toThrow();
    expect(() => assertAnswerDuration(9_999)).toThrowError(
      expect.objectContaining({ code: 'audio_too_short', status: 422 }),
    );
    expect(() => assertAnswerDuration(20_001)).toThrowError(
      expect.objectContaining({ code: 'audio_too_long', status: 422 }),
    );
  });
});

describe('keytermsFor', () => {
  it('derives deduped short terms from skill, event label and focus', () => {
    const terms = keytermsFor('Python', 'Write a function with loops and lists', 'teach_it');
    expect(terms).toContain('Python');
    expect(terms).toContain('Practice');
    expect(terms).toContain('Write');
    expect(terms).toContain('function');
    expect(terms).toContain('loops');
    expect(terms).not.toContain('a');
    expect(terms).not.toContain('and');
    expect(new Set(terms.map((t) => t.toLowerCase())).size).toBe(terms.length);
    expect(terms.length).toBeLessThanOrEqual(20);
  });

  it('caps at 20 terms and tolerates blanks', () => {
    const focus = Array.from({ length: 60 }, (_, i) => `focusword${i}`).join(' ');
    expect(keytermsFor('Guitar', focus, 'remix')).toHaveLength(20);
    expect(keytermsFor('', '', 'from_memory')).toEqual(['memory']);
    expect(keytermsFor('', '', 'teach_it')).toEqual(['Practice', 'update']);
  });
});

describe('Notebook title', () => {
  const base = {
    event: 'teach_it' as const,
    proofDate: '2026-12-25',
    skillName: 'Guitar',
    focusMilestone: 'Switch C to G cleanly',
    quotes: { evidence: null, struggle: null },
    shareQuotes: [],
  };

  it('is deterministic and at most 60 chars', () => {
    const title = notebookTitleFor({ ...base, quotes: { evidence: 'I slowed the change down', struggle: null } });
    expect(title).toBe('I slowed the change down');
    expect(title).toBe(notebookTitleFor({ ...base, quotes: { evidence: 'I slowed the change down', struggle: null } }));
    expect(title.length).toBeLessThanOrEqual(60);
  });

  it('truncates long quotes and falls back to skill + focus', () => {
    const long = `"${'very long sentence '.repeat(10)}"`;
    const truncated = notebookTitleFor({ ...base, quotes: { evidence: long, struggle: null } });
    expect(truncated.length).toBeLessThanOrEqual(60);
    const fallback = notebookTitleFor(base);
    expect(fallback).toBe('Guitar: Switch C to G cleanly');
  });

  it('uses the event/date fallback when everything is blank', () => {
    expect(
      notebookTitleFor({ ...base, skillName: ' ', focusMilestone: '', quotes: { evidence: null, struggle: null } }),
    ).toBe('Practice update (2026-12-25)');
  });
});

describe('safety rejection helpers', () => {
  it('rejects only at/above 0.75 and prefers prompt_injection', () => {
    expect(isSafetyRejected(null)).toBe(false);
    expect(isSafetyRejected({ onTask: 0.1, injection: 0.74, nsfw: 0.74 })).toBe(false);
    expect(isSafetyRejected({ onTask: 0.1, injection: 0.75, nsfw: 0 })).toBe(true);
    expect(isSafetyRejected({ onTask: 0.1, injection: 0, nsfw: 0.75 })).toBe(true);
    expect(rejectionErrorCode({ onTask: 0.9, injection: 0.75, nsfw: 0.1 })).toBe('prompt_injection');
    expect(rejectionErrorCode({ onTask: 0.9, injection: 0.8, nsfw: 0.9 })).toBe('prompt_injection');
    expect(rejectionErrorCode({ onTask: 0.9, injection: 0.2, nsfw: 0.8 })).toBe('unsafe_content');
    expect(rejectionErrorCode(null)).toBe('unsafe_content');
  });

  it('detects the active-proof unique violation', () => {
    expect(errorIsUniqueViolation({ code: '23505', message: 'duplicate key' })).toBe(true);
    expect(errorIsUniqueViolation({ code: '23514', message: 'proofs_one_active' })).toBe(true);
    expect(errorIsUniqueViolation({ code: '23514', message: 'other' })).toBe(false);
    expect(errorIsUniqueViolation(null)).toBe(false);
  });
});
