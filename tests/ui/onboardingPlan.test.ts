import { describe, expect, it } from 'vitest';
import { defaultSkillPlan, resolveSkillPlan, type SkillPlan } from '@/components/onboarding/schedule';

const negotiatedPlan: SkillPlan = {
  minutesTarget: 15,
  daysOfWeek: [true, true, true, true, true, true, true],
  preferredTime: '07:00',
  cueAfter: 'after breakfast',
  cuePlace: 'at my desk',
};

describe('resolveSkillPlan', () => {
  it('uses the plan negotiated with Ollie when a skill has no manual override', () => {
    expect(resolveSkillPlan('Guitar', {}, negotiatedPlan)).toEqual(negotiatedPlan);
    expect(resolveSkillPlan('Reading', {}, negotiatedPlan)).toEqual(negotiatedPlan);
  });

  it('lets an explicit per-skill override win over the negotiated plan', () => {
    const guitarOverride: SkillPlan = {
      ...defaultSkillPlan(),
      minutesTarget: 25,
      preferredTime: '21:00',
      daysOfWeek: [false, true, true, true, true, true, true],
    };
    expect(resolveSkillPlan('Guitar', { guitar: guitarOverride }, negotiatedPlan)).toEqual(guitarOverride);
    // Other skills still inherit the shared Ollie-negotiated plan.
    expect(resolveSkillPlan('Reading', { guitar: guitarOverride }, negotiatedPlan)).toEqual(negotiatedPlan);
  });

  it('keeps manual edits of a negotiated plan when the key is case/space-insensitive', () => {
    const edited: SkillPlan = { ...negotiatedPlan, minutesTarget: 30 };
    expect(resolveSkillPlan('  Spanish ', { spanish: edited }, negotiatedPlan).minutesTarget).toBe(30);
  });

  it('falls back to defaults when there is no override and no usable proposal plan', () => {
    expect(resolveSkillPlan('Guitar', {}, null)).toEqual(defaultSkillPlan());
    expect(resolveSkillPlan('Guitar', {}, undefined)).toEqual(defaultSkillPlan());
    expect(resolveSkillPlan('Guitar', {}, { minutesTarget: 999, preferredTime: '25:99' })).toEqual(
      defaultSkillPlan(),
    );
    // Partial proposals are sanitized field by field against the defaults.
    expect(resolveSkillPlan('Guitar', {}, { minutesTarget: 25 })).toEqual({
      ...defaultSkillPlan(),
      minutesTarget: 25,
    });
  });
});
