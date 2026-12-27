import { describe, expect, it } from 'vitest';
import {
  focusForSentence,
  rebaseTwoMinPlan,
} from '../../mobile/src/lib/twoMinPlan';

const BASE = {
  minutes: 2,
  action: 'Spend 2 minutes on Hold the guitar correctly, then say one thing you noticed out loud.',
  focusMilestone: 'Hold the guitar correctly',
};

describe('focusForSentence', () => {
  it('collapses whitespace and trims trailing sentence punctuation including danda', () => {
    expect(focusForSentence('  Hold the guitar correctly.  ')).toBe('Hold the guitar correctly');
    expect(focusForSentence('Name every string!')).toBe('Name every string');
    expect(focusForSentence('Play it slowly…')).toBe('Play it slowly');
    expect(focusForSentence('रोज़ अभ्यास कीजिए।')).toBe('रोज़ अभ्यास कीजिए');
  });
});

describe('rebaseTwoMinPlan', () => {
  it('rewrites the focus inside the action and keeps the suffix, with clean punctuation', () => {
    const newFocus = 'I can play open strings with a steady downstroke. Practice it slowly every day.';
    const next = rebaseTwoMinPlan(BASE, 'Hold the guitar correctly', newFocus);
    expect(next.action).toBe(
      'Spend 2 minutes on I can play open strings with a steady downstroke. Practice it slowly every day, then say one thing you noticed out loud.',
    );
    expect(next.action).not.toContain('..');
    expect(next.action).not.toContain('Hold the guitar correctly');
    expect(next.focusMilestone).toBe(newFocus);
    expect(next.minutes).toBe(2);
  });

  it('preserves proof-derived suffixes (struggle / Ollie line / quote)', () => {
    const struggle = rebaseTwoMinPlan(
      {
        ...BASE,
        action: 'Spend 2 minutes on Hold the guitar correctly. Then try one small fix: You paused before the bridge.',
      },
      'Hold the guitar correctly.',
      'Name the parts of the guitar.',
    );
    expect(struggle.action).toBe(
      'Spend 2 minutes on Name the parts of the guitar. Then try one small fix: You paused before the bridge.',
    );

    const quote = rebaseTwoMinPlan(
      {
        ...BASE,
        action: 'Spend 2 minutes on Hold the guitar correctly, then say one line like “Slow and steady” out loud.',
      },
      'Hold the guitar correctly',
      'Play open strings slowly!',
    );
    expect(quote.action).toBe(
      'Spend 2 minutes on Play open strings slowly, then say one line like “Slow and steady” out loud.',
    );
  });

  it('cleans a legacy double-punctuation join from the old action', () => {
    const legacy = rebaseTwoMinPlan(
      {
        ...BASE,
        action: 'Spend 2 minutes on Hold the guitar correctly., then say one thing you noticed out loud.',
      },
      'Hold the guitar correctly.',
      'Hold the guitar right and name its parts.',
    );
    expect(legacy.action).toBe(
      'Spend 2 minutes on Hold the guitar right and name its parts, then say one thing you noticed out loud.',
    );
    expect(legacy.action).not.toMatch(/[.!?…][.,]/);
  });

  it('still updates the first clause when the old focus text is not found verbatim', () => {
    const mismatch = rebaseTwoMinPlan(
      {
        ...BASE,
        action: 'Spend 2 minutes on something stale, then say one thing you noticed out loud.',
      },
      'Hold the guitar correctly',
      'Tune the guitar by ear.',
    );
    expect(mismatch.action).toBe(
      'Spend 2 minutes on Tune the guitar by ear, then say one thing you noticed out loud.',
    );
  });

  it('falls back to a rebuilt sentence when the action has an unexpected shape', () => {
    const odd = rebaseTwoMinPlan(
      { ...BASE, action: 'Practise the usual thing.' },
      'Hold the guitar correctly',
      'Play one full song.',
    );
    expect(odd.action).toBe(
      'Spend 2 minutes on Play one full song, then say one thing you noticed out loud.',
    );
    expect(odd.focusMilestone).toBe('Play one full song.');
  });
});
