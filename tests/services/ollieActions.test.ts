// Service-level tests for Ollie add_skill action application (in-memory deps; no network/DB).

import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OllieAction } from '@/lib/ai/ollie';
import { AppError } from '@/lib/domain/errors';
import {
  DEFAULT_ADD_SKILL_PLAN,
  type SkillWithPlan,
} from '@/lib/services/profiles';
import {
  UNBACKED_ACTION_FALLBACK_REPLY,
  applyOllieAction,
  guardCoachReply,
  replyClaimsCompletedAction,
} from '@/lib/services/ollie';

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

const NOW = new Date('2026-12-29T10:00:00+05:30');

function makeLogDeps(impl?: (...args: unknown[]) => Promise<unknown>) {
  return {
    addSkill: vi.fn(),
    updatePlan: vi.fn(),
    updateSkillDeclaredLevel: vi.fn(),
    createCheckin: vi.fn(
      impl ??
        (async () => ({
          checkinId: 'checkin-1',
          proofDate: '2026-12-29',
          mode: 'full',
          isBonus: false,
          fullThreshold: 20,
          showUp: 2,
          cutoffAt: '2026-12-29T22:30:00.000Z',
          uploadsRemaining: 3,
          skillId: 'skill-guitar',
          skillName: 'Guitar',
          isExtraPractice: false,
          photoUrl: null,
        })),
    ),
  };
}

async function runLog(
  action: OllieAction,
  shelf = shelfWith([{ id: 'skill-guitar', name: 'Guitar' }, { id: 'skill-python', name: 'Python' }]),
  deps = makeLogDeps(),
) {
  const result = await applyOllieAction({
    userId: 'user-1',
    action,
    shelf,
    target: shelf[0],
    admin: ADMIN,
    deps: deps as never,
    now: NOW,
  });
  return { result, deps };
}

describe('Ollie log_practice action', () => {
  it('logs practice on the target skill with the plan default minutes and trimmed note', async () => {
    const { result, deps } = await runLog({
      type: 'log_practice',
      note: '  Did   the daily temperatures problem using stack. ',
    });
    expect(result).toEqual({ type: 'log_practice', detail: 'Logged 20 min of Guitar today.' });
    expect(deps.createCheckin).toHaveBeenCalledTimes(1);
    expect(deps.createCheckin).toHaveBeenCalledWith(
      'user-1',
      {
        skillId: 'skill-guitar',
        minutes: 20,
        note: 'Did the daily temperatures problem using stack.',
      },
      ADMIN,
      NOW,
    );
  });

  it('logs a named skill with stated minutes and omits an empty note', async () => {
    const { result, deps } = await runLog({
      type: 'log_practice',
      skillName: 'Python',
      minutesTarget: 25,
      note: '   ',
    });
    expect(result).toEqual({ type: 'log_practice', detail: 'Logged 25 min of Python today.' });
    expect(deps.createCheckin).toHaveBeenCalledWith(
      'user-1',
      { skillId: 'skill-python', minutes: 25 },
      ADMIN,
      NOW,
    );
  });

  it('returns Already logged without creating a duplicate when already checked in', async () => {
    const deps = makeLogDeps(async () => {
      throw new AppError('already_checked_in', 'You already logged Guitar today.');
    });
    const { result } = await runLog({ type: 'log_practice', skillName: 'Guitar' }, undefined, deps);
    expect(result).toEqual({ type: 'log_practice', detail: 'Already logged Guitar today.' });
    expect(deps.createCheckin).toHaveBeenCalledTimes(1);
  });

  it('retries once as bonus practice on not_scheduled', async () => {
    const deps = makeLogDeps(async (_userId, input) => {
      if (!(input as { bonus?: boolean }).bonus) {
        throw new AppError('not_scheduled', 'Guitar is resting today.');
      }
      return { checkinId: 'checkin-bonus' };
    });
    const { result } = await runLog({ type: 'log_practice', skillName: 'Guitar', minutesTarget: 15 }, undefined, deps);
    expect(result).toEqual({ type: 'log_practice', detail: 'Logged 15 min of Guitar today.' });
    expect(deps.createCheckin).toHaveBeenCalledTimes(2);
    expect(deps.createCheckin).toHaveBeenNthCalledWith(
      2,
      'user-1',
      { skillId: 'skill-guitar', minutes: 15, bonus: true },
      ADMIN,
      NOW,
    );
  });

  it('maps other AppErrors and unexpected failures to truthful errors', async () => {
    const deps = makeLogDeps(async () => {
      throw new AppError('validation_error', 'Practice log is too long.');
    });
    expect((await runLog({ type: 'log_practice' }, undefined, deps)).result).toEqual({
      type: 'error',
      detail: 'Practice log is too long.',
    });
    const boom = makeLogDeps(async () => {
      throw new Error('network down');
    });
    expect((await runLog({ type: 'log_practice' }, undefined, boom)).result).toEqual({
      type: 'error',
      detail: "Couldn't log that practice.",
    });
  });
});

describe('Ollie truthfulness guard', () => {
  it('replaces unbacked completion claims when no action was applied', () => {
    for (const reply of [
      "I've logged that practice for you.",
      'Done.',
      'Saved!',
      'Noted.',
      'Marked as done.',
      'Your plan is scheduled for 7 pm.',
      'Added Workout.',
      'Updated your plan.',
      'Changed to 20 minutes.',
      'All set.',
      'Practice recorded.',
    ]) {
      expect(replyClaimsCompletedAction(reply)).toBe(true);
      expect(guardCoachReply({ reply, action: null, summary: null })).toBe(UNBACKED_ACTION_FALLBACK_REPLY);
    }
    expect(replyClaimsCompletedAction('Why did stack fit here? A stack fits because...')).toBe(false);
    expect(guardCoachReply({ reply: 'Why did stack fit here? A stack fits.', action: null, summary: null })).toBe(
      'Why did stack fit here? A stack fits.',
    );
  });

  it('allows replies when the action succeeded (no false positive on update_plan Done)', () => {
    const reply = 'Done, Guitar is now set for 20:00 on weekdays.';
    expect(
      guardCoachReply({
        reply,
        action: { type: 'update_plan', minutesTarget: 20 },
        summary: { type: 'update_plan', detail: "Updated Guitar's plan." },
      }),
    ).toBe(reply);
    expect(
      guardCoachReply({
        reply: 'Logged that LeetCode practice for today.',
        action: { type: 'log_practice' },
        summary: { type: 'log_practice', detail: 'Logged 20 min of LeetCode today.' },
      }),
    ).toBe('Logged that LeetCode practice for today.');
  });

  it('overrides replies for already-logged and failed actions', () => {
    expect(
      guardCoachReply({
        reply: 'Logged that practice for today.',
        action: { type: 'log_practice' },
        summary: { type: 'log_practice', detail: 'Already logged Guitar today.' },
      }),
    ).toBe('You already logged Guitar today.');
    expect(
      guardCoachReply({
        reply: 'Logged that practice for today.',
        action: { type: 'log_practice' },
        summary: { type: 'error', detail: 'Guitar is resting today.' },
      }),
    ).toBe("I couldn't log that practice. Guitar is resting today.");
    expect(
      guardCoachReply({
        reply: 'Updated your plan.',
        action: { type: 'update_plan', minutesTarget: 20 },
        summary: { type: 'error', detail: "Couldn't save that change." },
      }),
    ).toBe("I couldn't save that change. Couldn't save that change.");
  });
});
