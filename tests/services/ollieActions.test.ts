// Service-level tests for Ollie add_skill action application (in-memory deps; no network/DB).

import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OllieAction } from '@/lib/ai/ollie';
import {
  DEFAULT_ADD_SKILL_PLAN,
  type SkillWithPlan,
} from '@/lib/services/profiles';
import { applyOllieAction } from '@/lib/services/ollie';

const ADMIN = {} as unknown as SupabaseClient;
const ALL_DAYS = [true, true, true, true, true, true, true];
const WEEKDAYS = [false, true, true, true, true, true, false];

function shelfWith(entries: Array<{ id: string; name: string; declaredLevel?: string }>): SkillWithPlan[] {
  return entries.map((entry) => ({
    skill: {
      id: entry.id,
      name: entry.name,
      declaredLevel: entry.declaredLevel ?? 'some',
    },
    plan: {
      id: `plan-${entry.id}`,
      skillId: entry.id,
      daysOfWeek: WEEKDAYS,
      minutesTarget: 20,
      preferredTime: '19:30',
      ifThenText: '',
    },
  })) as unknown as SkillWithPlan[];
}

function makeDeps(addedName = 'Workout') {
  return {
    addSkill: vi.fn(async (_userId: string, input: { name: string }) => ({
      skill: { id: 'skill-new', name: input.name || addedName },
    })),
    updatePlan: vi.fn(async () => ({ plan: {}, effectiveFrom: '2026-12-29' })),
    updateSkillDeclaredLevel: vi.fn(async () => undefined),
  };
}

async function run(action: OllieAction, shelf: SkillWithPlan[], deps = makeDeps()) {
  const target = shelf[0] ?? shelfWith([{ id: 'skill-target', name: 'Guitar' }])[0];
  const result = await applyOllieAction({
    userId: 'user-1',
    action,
    shelf,
    target,
    admin: ADMIN,
    deps: deps as never,
  });
  return { result, deps };
}

describe('Ollie add_skill action', () => {
  it('updates an existing skill (ignoring frequency words/case) and returns Updated Workout.', async () => {
    const shelf = shelfWith([{ id: 'skill-workout', name: 'Workout', declaredLevel: 'some' }]);
    const { result, deps } = await run(
      {
        type: 'add_skill',
        name: 'Daily Workout',
        declaredLevel: 'new',
        daysOfWeek: ALL_DAYS,
        minutesTarget: 30,
        preferredTime: '07:00',
      },
      shelf,
    );
    expect(result).toEqual({ type: 'add_skill', detail: 'Updated Workout.' });
    expect(deps.addSkill).not.toHaveBeenCalled();
    expect(deps.updateSkillDeclaredLevel).toHaveBeenCalledWith('user-1', 'skill-workout', 'new', ADMIN);
    expect(deps.updatePlan).toHaveBeenCalledWith(
      'user-1',
      {
        skillId: 'skill-workout',
        daysOfWeek: ALL_DAYS,
        minutesTarget: 30,
        preferredTime: '07:00',
      },
      ADMIN,
    );
  });

  it('updates only declared level when no plan fields are given for an existing skill', async () => {
    const shelf = shelfWith([{ id: 'skill-workout', name: 'Workout' }]);
    const { result, deps } = await run(
      { type: 'add_skill', name: 'everyday workout', declaredLevel: 'comfortable' },
      shelf,
    );
    expect(result).toEqual({ type: 'add_skill', detail: 'Updated Workout.' });
    expect(deps.updateSkillDeclaredLevel).toHaveBeenCalledWith('user-1', 'skill-workout', 'comfortable', ADMIN);
    expect(deps.updatePlan).not.toHaveBeenCalled();
    expect(deps.addSkill).not.toHaveBeenCalled();
  });

  it('adds a new skill with the cleaned name and inferred plan (daily all 7 days)', async () => {
    const shelf = shelfWith([{ id: 'skill-guitar', name: 'Guitar' }]);
    const { result, deps } = await run(
      {
        type: 'add_skill',
        name: 'daily workout',
        declaredLevel: 'new',
        daysOfWeek: ALL_DAYS,
        minutesTarget: 30,
        preferredTime: '07:00',
      },
      shelf,
    );
    expect(result).toEqual({ type: 'add_skill', detail: 'Added Workout.' });
    expect(deps.addSkill).toHaveBeenCalledWith(
      'user-1',
      {
        name: 'Workout',
        declaredLevel: 'new',
        plan: {
          daysOfWeek: ALL_DAYS,
          minutesTarget: 30,
          preferredTime: '07:00',
          cueAfter: '',
          cuePlace: '',
        },
      },
      ADMIN,
    );
    expect(deps.updatePlan).not.toHaveBeenCalled();
  });

  it('merges a partial plan with DEFAULT_ADD_SKILL_PLAN for missing fields', async () => {
    const shelf = shelfWith([{ id: 'skill-guitar', name: 'Guitar' }]);
    const { result, deps } = await run(
      { type: 'add_skill', name: 'workout', minutesTarget: 30 },
      shelf,
    );
    expect(result).toEqual({ type: 'add_skill', detail: 'Added Workout.' });
    expect(deps.addSkill).toHaveBeenCalledWith(
      'user-1',
      {
        name: 'Workout',
        plan: {
          daysOfWeek: [...DEFAULT_ADD_SKILL_PLAN.daysOfWeek],
          minutesTarget: 30,
          preferredTime: DEFAULT_ADD_SKILL_PLAN.preferredTime,
          cueAfter: '',
          cuePlace: '',
        },
      },
      ADMIN,
    );
  });

  it('passes no plan when nothing valid was provided so the service default applies', async () => {
    const shelf = shelfWith([{ id: 'skill-guitar', name: 'Guitar' }]);
    const { result, deps } = await run(
      {
        type: 'add_skill',
        name: 'workout',
        daysOfWeek: [true, false, false, false, false, false, false],
        minutesTarget: 999,
        preferredTime: '23:00',
      },
      shelf,
    );
    expect(result).toEqual({ type: 'add_skill', detail: 'Added Workout.' });
    expect(deps.addSkill).toHaveBeenCalledWith('user-1', { name: 'Workout' }, ADMIN);
  });

  it('returns an error detail when the name is unusable', async () => {
    const shelf = shelfWith([{ id: 'skill-guitar', name: 'Guitar' }]);
    const { result, deps } = await run({ type: 'add_skill', name: ' ' }, shelf);
    expect(result).toEqual({ type: 'error', detail: 'Add a skill name first.' });
    expect(deps.addSkill).not.toHaveBeenCalled();
  });
});
