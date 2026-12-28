import { describe, expect, it } from 'vitest';
import {
  focusForSentence,
  rebaseTwoMinPlan,
} from '../../mobile/src/lib/twoMinPlan';

const BASE = {
  minutes: 2,
  action: 'Try Hold the guitar correctly for 2 minutes.',
  focusMilestone: 'Hold the guitar correctly',
};

describe('focusForSentence', () => {
  it('collapses whitespace and trims trailing sentence punctuation including danda', () => {
    expect(focusForSentence('  Hold the guitar correctly.  ')).toBe('Hold the guitar correctly');
    expect(focusForSentence('Name every string!')).toBe('Name every string');
    expect(focusForSentence('Play it slowly\u2026')).toBe('Play it slowly');
    expect(focusForSentence('\u0930\u094b\u093c\u091c\u093c \u0905\u092d\u094d\u092f\u093e\u0938 \u0915\u0940\u091c\u093f\u090f\u0964')).toBe(
      '\u0930\u094b\u093c\u091c\u093c \u0905\u092d\u094d\u092f\u093e\u0938 \u0915\u0940\u091c\u093f\u090f',
    );
  });
});

describe('rebaseTwoMinPlan', () => {
  it('rewrites the focus inside the Try clause and keeps the tail, with clean punctuation', () => {
    const newFocus = 'I can play open strings with a steady downstroke. Practice it slowly every day.';
    const next = rebaseTwoMinPlan(BASE, 'Hold the guitar correctly', newFocus);
    expect(next.action).toBe(
      'Try I can play open strings with a steady downstroke. Practice it slowly every day for 2 minutes.',
    );
    expect(next.action).not.toContain('..');
    expect(next.action).not.toContain('Hold the guitar correctly');
    expect(next.focusMilestone).toBe(newFocus);
    expect(next.minutes).toBe(2);
  });

  it('preserves proof-derived tails (fix / Ollie line / saying line)', () => {
    const struggle = rebaseTwoMinPlan(
      {
        ...BASE,
        action: 'Try Hold the guitar correctly for 2 minutes. Then fix: You paused before the bridge.',
      },
      'Hold the guitar correctly.',
      'Name the parts of the guitar.',
    );
    expect(struggle.action).toBe(
      'Try Name the parts of the guitar for 2 minutes. Then fix: You paused before the bridge.',
    );

    const quote = rebaseTwoMinPlan(
      {
        ...BASE,
        action: 'Try Hold the guitar correctly for 2 minutes. Say it like \u201cSlow and steady\u201d.',
      },
      'Hold the guitar correctly',
      'Play open strings slowly!',
    );
    expect(quote.action).toBe(
      'Try Play open strings slowly for 2 minutes. Say it like \u201cSlow and steady\u201d.',
    );
  });

  it('migrates a legacy sentence to the Try format', () => {
    const legacy = rebaseTwoMinPlan(
      {
        ...BASE,
        action: 'Spend 2 minutes: Hold the guitar correctly, then say one thing you noticed out loud.',
      },
      'Hold the guitar correctly.',
      'Hold the guitar right and name its parts.',
    );
    expect(legacy.action).toBe(
      'Try Hold the guitar right and name its parts for 2 minutes, then say one thing you noticed out loud.',
    );
    expect(legacy.action).not.toMatch(/[.!?\u2026][.,]/);
  });

  it('still replaces the old focus when the action has a different shape', () => {
    const mismatch = rebaseTwoMinPlan(
      {
        ...BASE,
        action: 'Try something stale for 2 minutes.',
      },
      'Hold the guitar correctly',
      'Tune the guitar by ear.',
    );
    expect(mismatch.action).toBe('Try Tune the guitar by ear for 2 minutes.');
  });

  it('falls back to the clean Try sentence when the action has an unexpected shape', () => {
    const odd = rebaseTwoMinPlan(
      { ...BASE, action: 'Practise the usual thing.' },
      'Hold the guitar correctly',
      'Play one full song.',
    );
    expect(odd.action).toBe('Try Play one full song for 2 minutes.');
    expect(odd.focusMilestone).toBe('Play one full song.');
  });
});
