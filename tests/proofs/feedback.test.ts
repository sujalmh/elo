import { describe, expect, it } from 'vitest';
import type { CheckKey } from '@/lib/contracts';
import { buildFeedback, buildFeedbackLines, fallbackFeedback } from '@/lib/services/feedback';

const base = {
  event: 'tricky_bit' as const,
  mode: 'full' as const,
  values: [2, 1, 2] as const,
  displayName: 'Riya',
  skillName: 'Guitar',
  focusMilestone: 'Switch C to G cleanly',
  quotes: { evidence: 'I slowed it down', struggle: 'My pinky drags' },
  comparisonNote: null,
};

describe('buildFeedbackLines', () => {
  it('is deterministic and returns all three per-check lines + an Ollie line', () => {
    const first = buildFeedbackLines(base);
    const second = buildFeedbackLines(base);
    expect(first).toEqual(second);
    expect(Object.keys(first.perCheck).sort()).toEqual(['evidence', 'explain', 'struggle']);
    for (const key of ['evidence', 'explain', 'struggle'] as CheckKey[]) {
      expect(first.perCheck[key].length).toBeGreaterThan(10);
    }
    expect(first.ollieLine).toContain('Riya');
    expect(first.ollieLine).toContain('Guitar');
    expect(first.beforeAfterNote).toBeNull();
  });

  it('changes per-check lines with the check value (0 / 1 / 2)', () => {
    const lines = ([0, 1, 2] as const).map((value) =>
      buildFeedbackLines({ ...base, values: [value, value, value] as const }).perCheck.evidence,
    );
    expect(new Set(lines).size).toBe(3);
    const explainLines = ([0, 1, 2] as const).map((value) =>
      buildFeedbackLines({ ...base, values: [value, value, value] as const }).perCheck.explain,
    );
    expect(new Set(explainLines).size).toBe(3);
    const struggleLines = ([0, 1, 2] as const).map((value) =>
      buildFeedbackLines({ ...base, values: [value, value, value] as const }).perCheck.struggle,
    );
    expect(new Set(struggleLines).size).toBe(3);
  });

  it('marks uncertain checks as neutral without changing other lines', () => {
    const plain = buildFeedbackLines(base);
    const uncertain = buildFeedbackLines({ ...base, uncertainChecks: ['explain'] });
    expect(uncertain.perCheck.explain).not.toBe(plain.perCheck.explain);
    expect(uncertain.perCheck.explain.toLowerCase()).toContain('neutral');
    expect(uncertain.perCheck.evidence).toBe(plain.perCheck.evidence);
    expect(uncertain.perCheck.struggle).toBe(plain.perCheck.struggle);
  });

  it('uses Rescue / Bonus wording for those modes', () => {
    const rescue = buildFeedbackLines({ ...base, mode: 'rescue', values: [2, 2, 2] });
    expect(rescue.ollieLine.toLowerCase()).toContain('micro-proof');
    expect(rescue.ollieLine).toContain('Guitar');
    const bonus = buildFeedbackLines({ ...base, mode: 'bonus', values: [1, 1, 1] });
    expect(bonus.ollieLine.toLowerCase()).toContain('bonus');
    expect(bonus.ollieLine).toContain('Riya');
    const full = buildFeedbackLines(base);
    expect(full.ollieLine).not.toBe(rescue.ollieLine);
    expect(full.ollieLine).not.toBe(bonus.ollieLine);
  });

  it('shows beforeAfterNote only on Before & After with a non-empty note', () => {
    const note = 'Then: rushed the C change. Now: keeps time.';
    expect(
      buildFeedbackLines({ ...base, event: 'before_after', comparisonNote: note }).beforeAfterNote,
    ).toBe(note);
    expect(
      buildFeedbackLines({ ...base, event: 'before_after', comparisonNote: '   ' }).beforeAfterNote,
    ).toBeNull();
    expect(buildFeedbackLines({ ...base, event: 'teach_it', comparisonNote: note }).beforeAfterNote).toBeNull();
  });

  it('tolerates a missing display name without stray punctuation', () => {
    const feedback = buildFeedbackLines({ ...base, displayName: '' });
    expect(feedback.ollieLine.length).toBeGreaterThan(10);
    expect(feedback.ollieLine.startsWith(',')).toBe(false);
  });
});

describe('legacy fallback helpers stay deterministic', () => {
  it('fallbackFeedback and buildFeedback agree', () => {
    const checks = {
      evidence: { value: 2 as const },
      explain: { value: 2 as const },
      struggle: { value: 0 as const },
    };
    const meta = { event: 'teach_it' as const, mode: 'full' as const, skillName: 'Guitar' };
    const fallback = fallbackFeedback(checks, meta);
    expect(fallbackFeedback(checks, meta)).toEqual(fallback);
    expect(buildFeedback({ ...meta, values: [2, 2, 0] })).toEqual(fallback);
    expect(fallback.ollieLine).toContain('Guitar');
  });
});
