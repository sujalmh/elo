import { describe, expect, it } from 'vitest';
import { buildTemplateLadder, isPlaceholderLadder } from '@/lib/ai/ladder';
import type { Ladder } from '@/lib/contracts';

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

describe('isPlaceholderLadder (rejects 105B skeleton echoes)', () => {
  const real = (): Ladder => ({
    source: 'ai' as const,
    starterTask: 'Play C to G slowly five times and note where your pinky lands.',
    firstWeekPlan: 'Days 1 to 3: slow C to G changes at 60 bpm. Days 4 to 5: add a steady down strum.',
    cheatSheet: ['Keep your thumb behind the neck.', 'Place the pinky first on C.', 'Count out loud through the change.'] as [string, string, string],
    levels: [1, 2, 3, 4, 5].map((n) => ({
      n: n as 1 | 2 | 3 | 4 | 5,
      title: `Guitar step ${n}`,
      canDo: [`Hold chord shape number ${n} cleanly.`, `Change between chords at speed ${n}.`, `Play four steady bars at level ${n}.`] as [string, string, string],
      exampleProof: `Record a short proof showing level ${n} on guitar.`,
    })),
  });

  it('accepts a real, specific ladder and the template ladder', () => {
    expect(isPlaceholderLadder(real())).toBe(false);
    const template = buildTemplateLadder({ skill: 'Guitar', declaredLevel: 'new', minutes: 20, language: 'en-IN' });
    expect(isPlaceholderLadder(template)).toBe(false);
  });

  it('rejects the 105B skeleton echo with "..." and "I can ..."', () => {
    const skeleton = {
      source: 'ai' as const,
      starterTask: '...',
      firstWeekPlan: '...',
      cheatSheet: ['...', '...', '...'] as [string, string, string],
      levels: [1, 2, 3, 4, 5].map((n) => ({
        n: n as 1 | 2 | 3 | 4 | 5,
        title: '...',
        canDo: ['I can ...', 'I can ...', 'I can ...'] as [string, string, string],
        exampleProof: '...',
      })),
    };
    expect(isPlaceholderLadder(skeleton)).toBe(true);
  });

  it('rejects literal "can_do" / schema-key echoes', () => {
    const l = real();
    l.levels[3].title = 'can_do';
    expect(isPlaceholderLadder(l)).toBe(true);
    const l2 = real();
    l2.levels[0].canDo[1] = 'Show example_proof for the starter_task';
    expect(isPlaceholderLadder(l2)).toBe(true);
    const l3 = real();
    l3.levels[2].canDo = ['can_do', 'starter_task', 'cheat_sheet'];
    expect(isPlaceholderLadder(l3)).toBe(true);
  });

  it('rejects repeated boilerplate, thin content and duplicate titles', () => {
    const repeated = real();
    for (const level of repeated.levels) {
      level.canDo = ['Practise the same thing again.', 'Practise the same thing again.', 'Practise the same thing again.'];
    }
    expect(isPlaceholderLadder(repeated)).toBe(true);

    const thin = real();
    thin.levels[0].canDo = ['Play C', 'Play G', 'Play D'];
    expect(isPlaceholderLadder(thin)).toBe(true);

    const duplicateTitles = real();
    for (const level of duplicateTitles.levels) level.title = 'Guitar basics';
    expect(isPlaceholderLadder(duplicateTitles)).toBe(true);

    const boilerplate = real();
    boilerplate.cheatSheet[0] = 'TODO';
    expect(isPlaceholderLadder(boilerplate)).toBe(true);
  });
});
