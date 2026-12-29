import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  MAX_SKILLS_PER_USER,
  ONBOARDING_LADDER_BUDGET_MS,
  ONBOARDING_LADDER_CONCURRENCY,
  completeOnboarding,
} from '@/lib/services/profiles';

const PLAN = {
  daysOfWeek: [false, true, true, true, true, true, false],
  minutesTarget: 20,
  preferredTime: '19:30',
  cueAfter: '',
  cuePlace: '',
};

function existingSkillRow(index: number) {
  return {
    id: `00000000-0000-4000-8000-00000000000${index}`,
    user_id: '11111111-1111-4111-8111-111111111111',
    name: `Skill ${index}`,
    declared_level: 'some',
    ladder_json: {
      source: 'template',
      starterTask: 'Start task',
      firstWeekPlan: 'Week plan',
      cheatSheet: ['One', 'Two', 'Three'],
      levels: [1, 2, 3, 4, 5].map((n) => ({
        n,
        title: `Level ${n}`,
        canDo: ['I can do this thing.', 'I can do that thing.', 'I can do another thing.'],
        exampleProof: `Show proof level ${n}.`,
      })),
    },
    focus_milestone: 'Focus',
    active: true,
    catalogue_id: null,
    created_at: '2026-12-01T00:00:00.000Z',
    habit_plans: {
      id: `plan-${index}`,
      skill_id: `00000000-0000-4000-8000-00000000000${index}`,
      days_of_week: PLAN.daysOfWeek,
      minutes_target: 20,
      preferred_time: '19:30',
      if_then_text: 'If x then y',
      cue_after: null,
      cue_place: null,
    },
  };
}

function fakeShelfAdmin(rows: Array<Record<string, unknown>>): SupabaseClient {
  return {
    from: vi.fn((table: string) => {
      if (table !== 'skills') throw new Error(`unexpected table ${table}`);
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              order: async () => ({ data: rows, error: null }),
            }),
          }),
        }),
      };
    }),
  } as unknown as SupabaseClient;
}

describe('completeOnboarding shelf cap + ladder budget limits', () => {
  it('rejects before spending AI when existing shelf + new skills would exceed the cap', async () => {
    const existing = Array.from({ length: MAX_SKILLS_PER_USER - 1 }, (_, i) => existingSkillRow(i + 1));
    const admin = fakeShelfAdmin(existing);
    await expect(
      completeOnboarding(
        '11111111-1111-4111-8111-111111111111',
        {
          skills: [
            { name: 'New Skill A', declaredLevel: 'new' },
            { name: 'New Skill B', declaredLevel: 'new' },
          ],
          plan: PLAN,
          ollieLang: 'en-IN',
        },
        admin,
      ),
    ).rejects.toMatchObject({ code: 'validation_error', status: 400 });
    expect((admin as unknown as { from: ReturnType<typeof vi.fn> }).from).toHaveBeenCalledTimes(1);
  });

  it('allows updating same-name existing skills at the cap without counting them as new', async () => {
    const existing = Array.from({ length: MAX_SKILLS_PER_USER }, (_, i) => existingSkillRow(i + 1));
    const admin = fakeShelfAdmin(existing);
    // Re-submitting just existing skill names passes the shelf-cap check (fails later in the
    // fake DB only because the write queries are not mocked, not with validation_error).
    await expect(
      completeOnboarding(
        '11111111-1111-4111-8111-111111111111',
        {
          skills: [{ name: 'Skill 1', declaredLevel: 'some' }],
          plan: PLAN,
          ollieLang: 'en-IN',
        },
        admin,
      ),
    ).rejects.not.toMatchObject({ code: 'validation_error' });
  });

  it('keeps ladder concurrency ≤2 and the shared onboarding budget at ~28 seconds', () => {
    expect(ONBOARDING_LADDER_CONCURRENCY).toBeLessThanOrEqual(2);
    expect(ONBOARDING_LADDER_BUDGET_MS).toBeGreaterThanOrEqual(28_000);
    expect(ONBOARDING_LADDER_BUDGET_MS).toBeLessThanOrEqual(30_000);
  });
});
