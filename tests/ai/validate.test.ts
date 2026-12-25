import { describe, expect, it } from 'vitest';
import {
  chooseFollowupLine,
  estimateMp3DurationSec,
  hasNativeScript,
  isExactSubstring,
  sanitizeKeyterms,
  validateQuote,
  validateShareQuotes,
} from '@/lib/ai/validate';
import { buildLadderWarmupQuestions } from '@/lib/ai/recall';

describe('quote validation', () => {
  const transcript =
    'Today I practised binary search. I kept getting an off-by-one error   when I moved the right pointer. Next time I will check the loop condition first.';

  it('matches case-insensitively with collapsed whitespace', () => {
    expect(isExactSubstring('I kept getting an off-by-one error when I moved the right pointer', transcript)).toBe(true);
    expect(isExactSubstring('i KEPT getting an off-by-one error   when I moved', transcript)).toBe(true);
  });

  it('rejects paraphrases and stitched sentences', () => {
    expect(validateQuote('I kept getting an off-by-one error when moving right', transcript)).toBeNull();
    expect(validateQuote('Today I practised binary search. Next time I will check', transcript)).toBeNull();
    expect(validateQuote('', transcript)).toBeNull();
    expect(validateQuote(null, transcript)).toBeNull();
  });

  it('returns the model quote trimmed as-is', () => {
    expect(validateQuote('  I kept getting an off-by-one error   when I moved the right pointer ', transcript)).toBe(
      'I kept getting an off-by-one error   when I moved the right pointer',
    );
  });

  it('share quotes: filters non-substrings, >80 chars, duplicates, and caps at 3', () => {
    const long = `${transcript} ${'x'.repeat(60)}`;
    const validA = 'Today I practised binary search.';
    const validB = 'Next time I will check the loop condition first.';
    const validC = 'I kept getting an off-by-one error';
    const result = validateShareQuotes(
      [
        validA,
        'not in the transcript',
        `${validA}`.toUpperCase(),
        'x'.repeat(81),
        long,
        validB,
        validC,
        'Today I practised binary search',
      ],
      transcript,
    );
    expect(result).toEqual([validA, validB, validC]);
  });

  it('share quotes require exact substring even at 80 chars', () => {
    const exact = 'a'.repeat(80);
    const transcript80 = `pre ${exact} post`;
    expect(validateShareQuotes([exact], transcript80)).toEqual([exact]);
    expect(validateShareQuotes([`${exact}b`], `${transcript80}b`)).toEqual([]);
  });
});

describe('native-script check', () => {
  it('accepts native scripts and rejects romanised Indic text', () => {
    expect(hasNativeScript('आज मैंने न्यूटन का तीसरा नियम सीखा', 'hi-IN')).toBe(true);
    expect(hasNativeScript('Aaj maine Newton ka third law seekha', 'hi-IN')).toBe(false);
    expect(hasNativeScript('இன்று நான் படித்தேன்', 'ta-IN')).toBe(true);
    expect(hasNativeScript('Inru naan padiththen', 'ta-IN')).toBe(false);
    expect(hasNativeScript('আজ আমি শিখেছি', 'bn-IN')).toBe(true);
    expect(hasNativeScript('ഇന്ന് ഞാൻ പഠിച്ചു', 'ml-IN')).toBe(true);
    expect(hasNativeScript('ਅੱਜ ਮੈਂ ਸਿੱਖਿਆ', 'pa-IN')).toBe(true);
    expect(hasNativeScript('ಇಂದು ನಾನು ಕಲಿತೆ', 'kn-IN')).toBe(true);
    expect(hasNativeScript('ഇന്ന്', 'ta-IN')).toBe(false);
  });

  it('allows Latin-heavy English for en-IN and rejects Indic-only text', () => {
    expect(hasNativeScript('What did you try next?', 'en-IN')).toBe(true);
    expect(hasNativeScript('आगे क्या आज़माया?', 'en-IN')).toBe(false);
    expect(hasNativeScript('', 'en-IN')).toBe(false);
  });

  it('Hinglish with more Latin than Devanagari passes en-IN', () => {
    expect(hasNativeScript('What did you try in Newton ka third law?', 'en-IN')).toBe(true);
  });
});

describe('follow-up line selection', () => {
  it('uses the native line when its script matches', () => {
    const line = chooseFollowupLine({ textEn: 'What did you try next?', textNative: 'आगे आपने क्या आज़माया?' }, 'hi-IN');
    expect(line).toEqual({
      textEn: 'What did you try next?',
      textNative: 'आगे आपने क्या आज़माया?',
      languageCode: 'hi-IN',
      ttsText: 'आगे आपने क्या आज़माया?',
      ttsLanguage: 'hi-IN',
    });
  });

  it('falls back to English + en-IN when native is romanised or empty', () => {
    for (const native of ['Aage aapne kya aazmaya?', '', '   ']) {
      const line = chooseFollowupLine({ textEn: 'What did you try next?', textNative: native }, 'hi-IN');
      expect(line.textNative).toBe('What did you try next?');
      expect(line.languageCode).toBe('en-IN');
      expect(line.ttsText).toBe('What did you try next?');
      expect(line.ttsLanguage).toBe('en-IN');
    }
  });
});

describe('sanitizeKeyterms', () => {
  it('trims, collapses whitespace, dedupes case-insensitively and caps length', () => {
    expect(sanitizeKeyterms([' sliding   window ', 'Sliding window', '', 42, 'a'.repeat(100)])).toEqual([
      'sliding window',
      'a'.repeat(64),
    ]);
  });

  it('caps at 50 items', () => {
    const input = Array.from({ length: 80 }, (_, i) => `term ${i}`);
    const out = sanitizeKeyterms(input);
    expect(out).toHaveLength(50);
    expect(out[49]).toBe('term 49');
  });

  it('returns [] for non-arrays', () => {
    expect(sanitizeKeyterms(null)).toEqual([]);
    expect(sanitizeKeyterms(undefined)).toEqual([]);
    expect(sanitizeKeyterms('abc' as unknown as string[])).toEqual([]);
  });
});

describe('ladder warm-up questions', () => {
  const ladder = {
    levels: [
      {
        n: 1 as const,
        title: 'Basics',
        canDo: ['I can explain what a sliding window is', 'I can trace a fixed window', 'I can write the loop'] as [string, string, string],
        exampleProof: 'Explain the window in 20 seconds.',
      },
    ],
    starterTask: 'Trace a window of size 3.',
    firstWeekPlan: 'Day 1: trace.',
    cheatSheet: ['a', 'b', 'c'] as [string, string, string],
    source: 'template' as const,
  };

  it('returns 2 deterministic questions from focus + ladder, English in both fields', () => {
    const questions = buildLadderWarmupQuestions({
      skillName: 'DSA: sliding window',
      ladder,
      focusMilestone: 'I can explain what a sliding window is',
    });
    expect(questions).toHaveLength(2);
    expect(questions[0].textEn).toBe('Can you explain what a sliding window is without looking at your notes?');
    expect(questions[0].textNative).toBe(questions[0].textEn);
    expect(questions[0].expectedFact).toContain('sliding window');
    expect(questions[1].textEn).not.toBe(questions[0].textEn);
    expect(questions[1].textEn.endsWith('?')).toBe(true);
    expect(questions[1].textEn.length).toBeLessThanOrEqual(160);
  });

  it('falls back to skill-based questions without a ladder or focus', () => {
    const questions = buildLadderWarmupQuestions({ skillName: 'Guitar', ladder: null, focusMilestone: null });
    expect(questions).toHaveLength(2);
    expect(questions[0].textEn.endsWith('?')).toBe(true);
    expect(questions[0].textNative).toBe(questions[0].textEn);
    expect(questions[0].textEn.length).toBeLessThanOrEqual(160);
    expect(questions[1].textEn).not.toBe(questions[0].textEn);
  });
});

describe('estimateMp3DurationSec', () => {
  it('returns null for junk bytes', () => {
    expect(estimateMp3DurationSec(new Uint8Array([1, 2, 3, 4, 5]))).toBeNull();
  });

  it('sums MPEG1 Layer III frames (128 kbps, 44.1 kHz)', () => {
    // Frame header FF FB 90 00: MPEG1 Layer III, 128 kbps, 44100 Hz, no padding, mono.
    // Frame length = floor(144 * 128000 / 44100) = 417 bytes, duration = 1152 / 44100 s.
    const frames = 10;
    const frameLength = 417;
    const bytes = new Uint8Array(frames * frameLength);
    for (let i = 0; i < frames; i++) {
      bytes[i * frameLength] = 0xff;
      bytes[i * frameLength + 1] = 0xfb;
      bytes[i * frameLength + 2] = 0x90;
      bytes[i * frameLength + 3] = 0x00;
    }
    const duration = estimateMp3DurationSec(bytes);
    expect(duration).toBeCloseTo((frames * 1152) / 44100, 2);
  });
});
