import { describe, expect, it } from 'vitest';
import type { Ladder } from '@/lib/contracts';
import {
  DEFAULT_ADD_SKILL_PLAN,
  addSkillSchema,
  defaultFocusFor,
  onboardingCompleteSchema,
  updateSkillFocusSchema,
} from '@/lib/services/profiles';

const BASE_PLAN = {
  daysOfWeek: [false, true, true, true, true, true, false],
  minutesTarget: 20,
  preferredTime: '19:30',
  ifThenText: 'If I sit down, then I will practise 20 min.',
  cueAfter: 'after dinner',
  cuePlace: 'my desk',
};

const BASE_SKILL = {
  name: 'Guitar',
  declaredLevel: 'some' as const,
};

describe('default focus for a new skill', () => {
  it('always starts from Level 1 first can-do regardless of declared level', () => {
    const ladder: Ladder = {
      source: 'template',
      starterTask: 'Try one chord.',
      firstWeekPlan: 'Practise daily.',
      cheatSheet: ['One', 'Two', 'Three'],
      levels: ([1, 2, 3, 4, 5] as const).map((n) => ({
        n,
        title: `Level ${n}`,
        canDo: [`Level ${n} idea one.`, `Level ${n} idea two.`, `Level ${n} idea three.`] as [string, string, string],
        exampleProof: `Show level ${n}.`,
      })),
    };
    expect(defaultFocusFor(ladder, 'new')).toBe('Level 1 idea one.');
    expect(defaultFocusFor(ladder, 'some')).toBe('Level 1 idea one.');
    expect(defaultFocusFor(ladder, 'comfortable')).toBe('Level 1 idea one.');
  });
});

describe('focus freedom schema', () => {
  it('accepts a custom focus statement of 1–300 characters', () => {
    const custom = 'Play one full song without stopping, even if I miss a note';
    expect(updateSkillFocusSchema.parse({ focusMilestone: custom })).toEqual({ focusMilestone: custom });
    expect(updateSkillFocusSchema.parse({ focusMilestone: 'x'.repeat(300) }).focusMilestone).toHaveLength(300);
  });

  it('rejects empty or overlong focus text', () => {
    expect(updateSkillFocusSchema.safeParse({ focusMilestone: '' }).success).toBe(false);
    expect(updateSkillFocusSchema.safeParse({ focusMilestone: '   ' }).success).toBe(false);
    expect(updateSkillFocusSchema.safeParse({ focusMilestone: 'x'.repeat(301) }).success).toBe(false);
  });
});

describe('per-skill schedule schemas', () => {
  it('parses onboarding skills with and without their own plan', () => {
    const parsed = onboardingCompleteSchema.parse({
      skills: [
        {
          ...BASE_SKILL,
          plan: {
            daysOfWeek: [true, false, true, false, true, false, true],
            minutesTarget: 45,
            preferredTime: '06:15',
            cueAfter: 'after chai',
            cuePlace: 'by the window',
          },
        },
        { name: 'Python', declaredLevel: 'new' },
      ],
      plan: BASE_PLAN,
      ollieLang: 'en-IN',
    });
    expect(parsed.skills?.[0]?.plan?.daysOfWeek).toEqual([true, false, true, false, true, false, true]);
    expect(parsed.skills?.[0]?.plan?.minutesTarget).toBe(45);
    expect(parsed.skills?.[0]?.plan?.preferredTime).toBe('06:15');
    expect(parsed.skills?.[0]?.plan?.cueAfter).toBe('after chai');
    expect(parsed.skills?.[1]?.plan).toBeUndefined();
    expect(parsed.plan.minutesTarget).toBe(20);
  });

  it('applies default empty cues to per-skill plans and top-level plan', () => {
    const parsed = onboardingCompleteSchema.parse({
      skills: [
        {
          ...BASE_SKILL,
          plan: { daysOfWeek: [true, true, true, true, true, true, true], minutesTarget: 25, preferredTime: '20:00' },
        },
      ],
      plan: { daysOfWeek: [true, true, true, true, true, true, true], minutesTarget: 20, preferredTime: '19:30' },
      ollieLang: 'hi-IN',
    });
    expect(parsed.skills?.[0]?.plan?.cueAfter).toBe('');
    expect(parsed.skills?.[0]?.plan?.cuePlace).toBe('');
    expect(parsed.plan.cueAfter).toBe('');
    expect(parsed.plan.cuePlace).toBe('');
  });

  it('rejects invalid per-skill plans while accepting a valid top-level plan', () => {
    const cases = [
      { daysOfWeek: [true, false, false, false, false, false, false], minutesTarget: 20, preferredTime: '19:30' },
      { daysOfWeek: [false, true, true, true, true, true, false], minutesTarget: 121, preferredTime: '19:30' },
      { daysOfWeek: [false, true, true, true, true, true, false], minutesTarget: 20, preferredTime: '22:00' },
      { daysOfWeek: [false, true, true], minutesTarget: 20, preferredTime: '19:30' },
    ];
    for (const plan of cases) {
      const result = onboardingCompleteSchema.safeParse({
        skills: [{ ...BASE_SKILL, plan }],
        plan: BASE_PLAN,
        ollieLang: 'en-IN',
      });
      expect(result.success).toBe(false);
    }
  });

  it('addSkill accepts an optional supplied plan and its default is its own Mon–Fri schedule', () => {
    const withPlan = addSkillSchema.parse({
      name: 'Cooking',
      plan: {
        daysOfWeek: [true, true, false, true, true, false, true],
        minutesTarget: 35,
        preferredTime: '08:45',
        cuePlace: 'in the kitchen',
      },
    });
    expect(withPlan.plan?.minutesTarget).toBe(35);
    expect(withPlan.plan?.daysOfWeek.filter(Boolean)).toHaveLength(5);

    const plain = addSkillSchema.parse({ name: 'Cooking' });
    expect(plain.plan).toBeUndefined();
    expect(DEFAULT_ADD_SKILL_PLAN).toEqual({
      daysOfWeek: [false, true, true, true, true, true, false],
      minutesTarget: 20,
      preferredTime: '19:30',
      cueAfter: '',
      cuePlace: '',
    });
    expect(() => addSkillSchema.parse({ name: 'Cooking', plan: { ...BASE_PLAN, minutesTarget: 4 } })).toThrow();
  });
});
