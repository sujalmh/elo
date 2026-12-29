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
  inferPracticeLogHint,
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

  it('does not fall back to the target when a named skill is not on the shelf', async () => {
    const deps = makeLogDeps();
    const { result } = await runLog(
      { type: 'log_practice', skillName: 'Cooking', minutesTarget: 20, note: 'Cooked dinner.' },
      undefined,
      deps,
    );
    expect(result).toEqual({ type: 'error', detail: "I couldn't match that skill on your shelf." });
    expect(deps.createCheckin).not.toHaveBeenCalled();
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
      'Scheduled your plan for 7 pm.',
      'Added Workout.',
      'Updated your plan.',
      'Changed to 20 minutes.',
      'All set.',
      'Practice recorded.',
      "That's logged for today.",
      "Got it, Daily Temperatures with a stack. That's logged for today.",
    ]) {
      expect(replyClaimsCompletedAction(reply), reply).toBe(true);
      expect(guardCoachReply({ reply, action: null, summary: null }), reply).toBe(UNBACKED_ACTION_FALLBACK_REPLY);
    }
    for (const reply of [
      'Why did stack fit here? A stack fits because...',
      'Well done!',
      'Nicely done.',
      'Your plan is set for 7:30 pm on weekdays.',
      'Your plan is scheduled for 7 pm.',
      'What have you done today?',
      "You're all set for today's practice.",
    ]) {
      expect(replyClaimsCompletedAction(reply), reply).toBe(false);
      expect(guardCoachReply({ reply, action: null, summary: null }), reply).toBe(reply);
    }
  });

  it('allows grounded log-state replies when a real check-in exists for that skill', () => {
    const context = {
      targetLogged: true,
      loggedSkillNames: ['Guitar'],
      skillNames: ['Guitar', 'Python'],
    };
    expect(replyClaimsCompletedAction('Yes, your Guitar practice is logged for today.', context)).toBe(false);
    expect(replyClaimsCompletedAction('Yes, it is already logged.', context)).toBe(false);
    expect(replyClaimsCompletedAction('Your practice is logged for today.', context)).toBe(false);
    expect(replyClaimsCompletedAction('Your Python practice is logged for today.', context)).toBe(true);
    expect(replyClaimsCompletedAction("That's logged for today.", { ...context, targetLogged: false })).toBe(true);
    expect(
      replyClaimsCompletedAction('Your practice is logged for today.', {
        targetLogged: false,
        loggedSkillNames: [],
        skillNames: ['Guitar'],
      }),
    ).toBe(true);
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

  it('replaces a log_practice reply that asks whether to log instead of confirming', () => {
    expect(
      guardCoachReply({
        reply: 'Nice, that core workout counts. Want me to log it under Workout for today?',
        action: { type: 'log_practice', skillName: 'Workout', minutesTarget: 15 },
        summary: { type: 'log_practice', detail: 'Logged 15 min of Workout today.' },
      }),
    ).toBe('Logged 15 min of Workout today.');
    expect(
      guardCoachReply({
        reply: "I couldn't log that practice right now.",
        action: { type: 'log_practice', skillName: 'Workout', minutesTarget: 15 },
        summary: { type: 'log_practice', detail: 'Logged 15 min of Workout today.' },
      }),
    ).toBe('Logged 15 min of Workout today.');
  });

  it('infers a deterministic practice log for clear reports only', () => {
    const user = (content: string) => [{ role: 'user' as const, content }];
    expect(inferPracticeLogHint(user('Did the daily temperatures problem using stack.'))).toEqual({
      minutesTarget: null,
      note: 'Did the daily temperatures problem using stack.',
    });
    expect(inferPracticeLogHint(user('I practised guitar for 25 minutes today.'))).toEqual({
      minutesTarget: 25,
      note: 'I practised guitar for 25 minutes today.',
    });
    expect(
      inferPracticeLogHint([
        { role: 'user', content: 'I practised guitar for half an hour.' },
        { role: 'assistant', content: 'Nice.' },
        { role: 'user', content: 'Log it and move on' },
      ]),
    ).toEqual({ minutesTarget: 30, note: 'I practised guitar for half an hour.' });
    expect(inferPracticeLogHint(user('Did I practise today?'))).toBeNull();
    expect(inferPracticeLogHint(user("I didn't practise today."))).toBeNull();
    expect(inferPracticeLogHint(user('Should I log it?'))).toBeNull();
    expect(inferPracticeLogHint(user('Why did a stack fit here?'))).toBeNull();
    expect(inferPracticeLogHint(user('What is my plan?'))).toBeNull();
    expect(inferPracticeLogHint(user('Log it'))).toBeNull();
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
    ).toBe("Couldn't save that change.");
    expect(
      guardCoachReply({
        reply: 'Logged that practice for today.',
        action: { type: 'log_practice' },
        summary: { type: 'log_practice', detail: 'Logged 15 min of Workout today.' },
      }),
    ).toBe('Logged that practice for today.');
    expect(
      guardCoachReply({
        reply: 'Logged 25 minutes of Workout for today.',
        action: { type: 'log_practice' },
        summary: { type: 'log_practice', detail: 'Logged 15 min of Workout today.' },
      }),
    ).toBe('Logged 15 min of Workout today.');
  });
});
