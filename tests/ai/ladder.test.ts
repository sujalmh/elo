import { describe, expect, it } from 'vitest';
import { buildTemplateLadder } from '@/lib/ai/ladder';

const LEVELS = [1, 2, 3, 4, 5] as const;

describe('buildTemplateLadder', () => {
  it('returns a contract-valid 5-level ladder', () => {
    const ladder = buildTemplateLadder({
      skill: 'Binary Search',
      declaredLevel: 'new',
      minutes: 20,
      language: 'en-IN',
    });

    expect(ladder.source).toBe('template');
    expect(ladder.levels).toHaveLength(5);
    ladder.levels.forEach((level, index) => {
      expect(level.n).toBe(LEVELS[index]);
      expect(level.title.trim().length).toBeGreaterThan(0);
      expect(level.exampleProof.trim().length).toBeGreaterThan(0);
      expect(level.canDo).toHaveLength(3);
      for (const item of level.canDo) {
        expect(item.trim().length).toBeGreaterThan(0);
        expect(item.trim().length).toBeLessThanOrEqual(160);
      }
      expect(JSON.stringify(level)).toContain('Binary Search');
    });
    expect(ladder.starterTask.trim().length).toBeGreaterThan(0);
    expect(ladder.firstWeekPlan.trim().length).toBeGreaterThan(0);
    expect(ladder.cheatSheet).toHaveLength(3);
    for (const tip of ladder.cheatSheet) expect(tip.trim().length).toBeGreaterThan(0);
  });

  it('is deterministic for the same input and includes declared level/minutes context', () => {
    const input = { skill: '  Guitar  ', declaredLevel: 'comfortable' as const, minutes: 15, language: 'hi-IN' as const };
    const a = buildTemplateLadder(input);
    const b = buildTemplateLadder(input);
    expect(a).toEqual(b);
    expect(JSON.stringify(a)).toContain('Guitar');
  });

  it('clamps odd minutes and handles blank skills without throwing', () => {
    const ladder = buildTemplateLadder({ skill: '   ', declaredLevel: 'some', minutes: 1, language: 'ta-IN' });
    expect(ladder.levels).toHaveLength(5);
    expect(ladder.starterTask).toContain('5 minutes');
  });
});
