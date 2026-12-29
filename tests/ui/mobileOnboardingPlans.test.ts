import { describe, expect, it } from 'vitest';
import {
  extractProposalLocally,
  mergeProposal,
  normalizeProposal,
} from '../../mobile/src/lib/ollie';

const sharedPlan = {
  minutesTarget: 20,
  daysOfWeek: [false, true, true, true, true, true, false],
  preferredTime: '19:30',
};
const pythonPlan = {
  minutesTarget: 60,
  daysOfWeek: [false, true, true, true, true, true, false],
  preferredTime: '18:30',
};
const workoutPlan = {
  minutesTarget: 25,
  daysOfWeek: [true, true, true, true, true, true, true],
  preferredTime: '07:30',
};

describe('mobile onboarding per-skill plans', () => {
  it('normalizes skills[].plan and tolerates old payloads without it', () => {
    const parsed = normalizeProposal({
      plan: sharedPlan,
      skills: [
        { name: 'Python', declaredLevel: 'some', plan: pythonPlan },
        { name: 'Workout', declaredLevel: 'new' },
      ],
    });
    expect(parsed?.plan).toEqual(sharedPlan);
    expect(parsed?.skills[0]?.plan).toEqual(pythonPlan);
    expect(parsed?.skills[1]?.plan).toBeUndefined();
  });

  it('merges per-skill plans cumulatively: incoming wins, prior survives when omitted', () => {
    const current = normalizeProposal({
      plan: sharedPlan,
      skills: [
        { name: 'Python', declaredLevel: 'some', plan: pythonPlan },
        { name: 'Workout', declaredLevel: 'new', plan: workoutPlan },
      ],
    });
    const incoming = normalizeProposal({
      plan: sharedPlan,
      skills: [
        { name: 'Python', declaredLevel: 'some' },
        {
          name: 'Workout',
          declaredLevel: 'new',
          plan: { ...workoutPlan, minutesTarget: 40 },
        },
      ],
    });
    const merged = mergeProposal(current, incoming);
    expect(merged.skills.find((s) => s.name === 'Python')?.plan).toEqual(pythonPlan);
    expect(merged.skills.find((s) => s.name === 'Workout')?.plan?.minutesTarget).toBe(40);
  });

  it('does not resurrect cues cleared on a per-skill or shared plan', () => {
    const parsed = normalizeProposal({
      plan: { ...sharedPlan, cueAfter: 'after dinner', cuePlace: 'my desk' },
      skills: [
        { name: 'Python', declaredLevel: 'some', plan: pythonPlan },
        { name: 'Workout', declaredLevel: 'new', plan: { ...workoutPlan, cueAfter: 'after lunch' } },
      ],
    });
    expect(parsed?.skills[0]?.plan?.cueAfter).toBeUndefined();
    expect(parsed?.skills[0]?.plan?.cuePlace).toBeUndefined();
    expect(parsed?.skills[1]?.plan?.cueAfter).toBe('after lunch');
    const incoming = normalizeProposal({
      plan: sharedPlan,
      skills: [
        { name: 'Python', declaredLevel: 'some' },
        { name: 'Workout', declaredLevel: 'new', plan: workoutPlan },
      ],
    });
    const merged = mergeProposal(parsed, incoming);
    expect(merged.plan.cueAfter).toBeUndefined();
    expect(merged.plan.cuePlace).toBeUndefined();
    expect(merged.skills.find((s) => s.name === 'Workout')?.plan?.cueAfter).toBeUndefined();
    expect(merged.skills.find((s) => s.name === 'Python')?.plan).toEqual(pythonPlan);
  });

  it('local fallback extractor gives new skills the shared plan and keeps existing plans', () => {
    const current = normalizeProposal({
      plan: sharedPlan,
      skills: [{ name: 'Python', declaredLevel: 'some', plan: pythonPlan }],
    });
    const result = extractProposalLocally(current, 'Also add Spanish');
    expect(result.added).toContain('Spanish');
    expect(result.proposal.skills.find((s) => s.name === 'Python')?.plan).toEqual(pythonPlan);
    expect(result.proposal.skills.find((s) => s.name === 'Spanish')?.plan?.minutesTarget).toBe(
      sharedPlan.minutesTarget,
    );
  });
});
