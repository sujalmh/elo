import { describe, expect, it } from 'vitest';
import { buildKaraokeTimings } from '@/components/ollie/karaokeTimings';

describe('buildKaraokeTimings', () => {
  it('weights words by letters plus a small base and keeps trailing whitespace', () => {
    const { words, total } = buildKaraokeTimings('Hi Ollie ');
    expect(words).toHaveLength(2);
    expect(words[0].text).toBe('Hi ');
    expect(words[1].text).toBe('Ollie ');
    expect(words[0].start).toBe(0);
    expect(words[0].end).toBeCloseTo(2.6, 5);
    expect(words[1].start).toBeCloseTo(2.6, 5);
    expect(words[1].end).toBeCloseTo(8.2, 5);
    expect(total).toBeCloseTo(8.2, 5);
  });

  it('adds longer pauses for sentence ends and shorter pauses for commas', () => {
    const comma = buildKaraokeTimings('one, two');
    expect(comma.words[0].end - comma.words[0].start).toBeCloseTo(3.6 + 2.4, 5);
    const sentence = buildKaraokeTimings('one. two');
    expect(sentence.words[0].end - sentence.words[0].start).toBeCloseTo(3.6 + 4.2, 5);
  });

  it('adds paragraph pauses for newlines and returns a safe total for empty text', () => {
    const para = buildKaraokeTimings('one\n\ntwo');
    expect(para.words[0].end - para.words[0].start).toBeCloseTo(3.6 + 6, 5);
    expect(buildKaraokeTimings('')).toEqual({ words: [], total: 1 });
    expect(buildKaraokeTimings('   ')).toEqual({ words: [], total: 1 });
  });

  it('keeps timings contiguous across words', () => {
    const { words } = buildKaraokeTimings('Name a skill, from Guitar to Python.');
    for (let i = 1; i < words.length; i += 1) {
      expect(words[i].start).toBeCloseTo(words[i - 1].end, 5);
    }
    expect(words[words.length - 1].end).toBeGreaterThan(words[0].end);
  });
});
