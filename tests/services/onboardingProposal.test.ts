import { describe, expect, it } from 'vitest';
import type { OnboardingProposal } from '@/lib/contracts';
import { sanitizeProposal } from '@/lib/ai/ollie';
import { proposalToOnboardingRequest } from '@/lib/services/ollie';

const WEEKDAYS = [false, true, true, true, true, true, false];
const EVERY_DAY = [true, true, true, true, true, true, true];

describe('proposalToOnboardingRequest per-skill plans', () => {
  it('maps each sanitized skill plan into the onboarding request and keeps the top-level plan', () => {
    const proposal = sanitizeProposal({
      skills: [
        {
          name: 'Python on LeetCode',
          declaredLevel: 'new',
          focus: 'Solve daily problems',
          plan: {
            minutesTarget: 60,
            daysOfWeek: WEEKDAYS,
            preferredTime: '18:30',
            cueAfter: 'after work',
            cuePlace: null,
          },
        },
        {
          name: 'Workout',
          declaredLevel: 'some',
          focus: null,
          plan: {
            minutesTarget: 25,
            daysOfWeek: EVERY_DAY,
            preferredTime: '19:30',
            cueAfter: null,
            cuePlace: 'at home',
          },
        },
      ],
      plan: {
        minutesTarget: 60,
        daysOfWeek: WEEKDAYS,
        preferredTime: '18:30',
        cueAfter: 'after work',
        cuePlace: null,
      },
    });
    const request = proposalToOnboardingRequest(proposal, 'en-IN');
    expect(request.skills).toEqual([
      {
        name: 'Python on LeetCode',
        declaredLevel: 'new',
        focusMilestone: 'Solve daily problems',
        plan: {
          minutesTarget: 60,
          daysOfWeek: WEEKDAYS,
          preferredTime: '18:30',
          cueAfter: 'after work',
        },
      },
      {
        name: 'Workout',
        declaredLevel: 'some',
        plan: {
          minutesTarget: 25,
          daysOfWeek: EVERY_DAY,
          preferredTime: '19:30',
          cuePlace: 'at home',
        },
      },
    ]);
    expect(request.plan).toEqual({
      minutesTarget: 60,
      daysOfWeek: WEEKDAYS,
      preferredTime: '18:30',
      cueAfter: 'after work',
    });
    expect(request.ollieLang).toBe('en-IN');
  });

  it('fills a missing per-skill plan from the shared plan for old proposals', () => {
    const oldProposal = {
      skills: [{ name: 'Guitar', declaredLevel: 'some', focus: null }],
      plan: {
        minutesTarget: 15,
        daysOfWeek: WEEKDAYS,
        preferredTime: '19:30',
        cueAfter: 'after dinner',
      },
    } as unknown as OnboardingProposal;
    const request = proposalToOnboardingRequest(oldProposal, 'hi-IN');
    expect(request.skills?.[0]?.plan).toEqual({
      minutesTarget: 15,
      daysOfWeek: WEEKDAYS,
      preferredTime: '19:30',
      cueAfter: 'after dinner',
    });
    expect(request.ollieLang).toBe('hi-IN');
  });
});
