import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/lib/domain/errors';

const {
  callChatJsonMock,
  synthesizeMock,
  getProfileMock,
  getSkillsWithPlansMock,
  getBootstrapMock,
  getSkillOverviewMock,
  createCheckinMock,
  updatePlanMock,
  updateSkillFocusMock,
  selectSkillMock,
  addSkillMock,
  updateSkillDeclaredLevelMock,
} = vi.hoisted(() => ({
  callChatJsonMock: vi.fn(),
  synthesizeMock: vi.fn(async () => ({ audioUrl: null })),
  getProfileMock: vi.fn(),
  getSkillsWithPlansMock: vi.fn(),
  getBootstrapMock: vi.fn(),
  getSkillOverviewMock: vi.fn(async () => null),
  createCheckinMock: vi.fn(),
  updatePlanMock: vi.fn(async () => ({ plan: {}, effectiveFrom: '2026-12-29' })),
  updateSkillFocusMock: vi.fn(),
  selectSkillMock: vi.fn(),
  addSkillMock: vi.fn(),
  updateSkillDeclaredLevelMock: vi.fn(),
}));

vi.mock('@/lib/env', () => ({
  requireSarvamEnv: () => ({}),
}));

vi.mock('@/lib/sarvam/client', () => ({
  isGuardAppError: () => false,
  callChatJson: callChatJsonMock,
  chatModelSpecs: () => [{ model: 'mock-model', reasoningEffort: 'none' }],
  synthesizeAndStoreCached: synthesizeMock,
  ttsSpeakerFor: () => 'speaker',
}));

vi.mock('@/lib/services/profiles', () => ({
  DEFAULT_ADD_SKILL_PLAN: {
    daysOfWeek: [false, true, true, true, true, true, false],
    minutesTarget: 20,
    preferredTime: '19:30',
    cueAfter: '',
    cuePlace: '',
  },
  MAX_SKILLS_PER_USER: 5,
  addSkill: addSkillMock,
  getProfile: getProfileMock,
  getSkillsWithPlans: getSkillsWithPlansMock,
  ladderCanDos: () => [],
  selectSkill: selectSkillMock,
  updatePlan: updatePlanMock,
  updateSkillDeclaredLevel: updateSkillDeclaredLevelMock,
  updateSkillFocus: updateSkillFocusMock,
}));

vi.mock('@/lib/services/bootstrap', () => ({
  getBootstrap: getBootstrapMock,
}));

vi.mock('@/lib/services/skillOverview', () => ({
  getSkillOverview: getSkillOverviewMock,
}));

vi.mock('@/lib/services/checkins', () => ({
  createCheckin: createCheckinMock,
}));

import { handleOllieChat, UNBACKED_ACTION_FALLBACK_REPLY } from '@/lib/services/ollie';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ADMIN = {} as unknown as SupabaseClient;
const WEEKDAYS = [false, true, true, true, true, true, false];

function shelf() {
  const make = (id: string, name: string) => ({
    skill: {
      id,
      name,
      declaredLevel: 'some',
      focusMilestone: 'Keep going',
      active: true,
      ladder: {
        source: 'template',
        starterTask: 'Try one thing',
        firstWeekPlan: 'Practise',
        cheatSheet: ['a', 'b', 'c'],
        levels: [],
      },
    },
    plan: {
      id: `plan-${id}`,
      skillId: id,
      daysOfWeek: WEEKDAYS,
      minutesTarget: 20,
      preferredTime: '19:30',
      ifThenText: '',
      cueAfter: '',
      cuePlace: '',
    },
  });
  return [make('skill-guitar', 'Guitar'), make('skill-python', 'Python')];
}

function bootstrap(checkinLogged = false) {
  return {
    profile: { displayName: 'Riya', ollieLang: 'en-IN', activeSkillId: 'skill-guitar', onboardedAt: '2026-12-01T00:00:00.000Z' },
    crew: null,
    needsOnboarding: false,
    today: {
      skillId: 'skill-guitar',
      skillName: 'Guitar',
      proofDate: '2026-12-29',
      cta: checkinLogged ? 'practice_logged' : 'start',
      checkin: checkinLogged
        ? { id: 'checkin-1', loggedMinutes: 20, mode: 'full', isBonus: false, logNote: null, skillId: 'skill-guitar', photoUrl: null, showUp: 2, createdAt: '2026-12-29T05:00:00.000Z' }
        : null,
      proof: null,
      proofAlreadySubmitted: false,
      dayProofSkillName: null,
      focusMilestone: 'Keep going',
      twoMinPlan: { action: 'Try one chord' },
      recentSessions: [],
    },
    skills: [
      {
        id: 'skill-guitar',
        name: 'Guitar',
        weekMinutes: [0, 0, 0, 0, 0, 0, checkinLogged ? 20 : 0],
        todayCheckinId: checkinLogged ? 'checkin-1' : null,
      },
      {
        id: 'skill-python',
        name: 'Python',
        weekMinutes: [0, 0, 0, 0, 0, 0, 0],
        todayCheckinId: null,
      },
    ],
    creditsExhausted: false,
  };
}

function modelOk(value: Record<string, unknown>) {
  return { ok: true, value, violations: [], modelIds: ['mock-model'], requestIds: ['req-1'] };
}

beforeEach(() => {
  vi.clearAllMocks();
  getProfileMock.mockResolvedValue({
    displayName: 'Riya',
    ollieLang: 'en-IN',
    activeSkillId: 'skill-guitar',
    onboardedAt: '2026-12-01T00:00:00.000Z',
  });
  getSkillsWithPlansMock.mockResolvedValue(shelf());
  getBootstrapMock.mockResolvedValue(bootstrap(false));
  createCheckinMock.mockResolvedValue({ checkinId: 'checkin-new' });
});

describe('Ollie chat service flows', () => {
  it('sends prompt_version ollie-v2 and returns sanitized per-skill plans in onboarding', async () => {
    callChatJsonMock.mockResolvedValue(
      modelOk({
        reply: 'Python is on Mon-Fri at 6:30 pm and Workout is every day at 7:30 pm.',
        suggestions: ['Looks good', 'Change my time'],
        ready: true,
        proposal: {
          skills: [
            {
              name: 'Python on weekdays',
              declaredLevel: 'new',
              focus: null,
              plan: {
                minutesTarget: 60,
                daysOfWeek: WEEKDAYS,
                preferredTime: '18:30',
                cueAfter: null,
                cuePlace: null,
              },
            },
            {
              name: 'Daily workout',
              declaredLevel: 'some',
              focus: null,
              plan: {
                minutesTarget: 25,
                daysOfWeek: [true, true, true, true, true, true, true],
                preferredTime: '19:30',
                cueAfter: null,
                cuePlace: null,
              },
            },
          ],
          plan: {
            minutesTarget: 60,
            daysOfWeek: WEEKDAYS,
            preferredTime: '18:30',
            cueAfter: null,
            cuePlace: null,
          },
        },
      }),
    );
    const response = await handleOllieChat(
      USER_ID,
      {
        surface: 'onboarding',
        messages: [
          {
            role: 'user',
            content: 'Python on weekdays at 6:30 for 60 min, Workout every day at 7:30 for 25 min',
          },
        ],
      },
      ADMIN,
    );
    const call = callChatJsonMock.mock.calls[0]?.[0] as { state: { prompt_version: string } };
    expect(call.state.prompt_version).toBe('ollie-v2');
    expect(response.proposal?.skills.map((skill) => skill.name)).toEqual(['Python', 'Workout']);
    expect(response.proposal?.skills[0]?.plan).toMatchObject({
      minutesTarget: 60,
      daysOfWeek: WEEKDAYS,
      preferredTime: '18:30',
    });
    expect(response.proposal?.skills[1]?.plan).toMatchObject({
      minutesTarget: 25,
      preferredTime: '19:30',
    });
    expect(response.ready).toBe(true);
  });

  it('sends prompt_version ollie-v2 and today.checkinLogged in coach state', async () => {
    getBootstrapMock.mockResolvedValue(bootstrap(true));
    callChatJsonMock.mockResolvedValue(
      modelOk({
        reply: 'Done, Guitar is now set for 20:00 on weekdays.',
        suggestions: ['Looks good', 'Change my time'],
        action: {
          type: 'update_plan',
          skillName: 'Guitar',
          preferredTime: '20:00',
          minutesTarget: null,
          name: null,
          declaredLevel: null,
          daysOfWeek: null,
          cueAfter: null,
          cuePlace: null,
          ifThenText: null,
          focusMilestone: null,
          note: null,
        },
      }),
    );
    const response = await handleOllieChat(
      USER_ID,
      { surface: 'coach', messages: [{ role: 'user', content: 'Set Guitar to 8 pm' }] },
      ADMIN,
    );
    const call = callChatJsonMock.mock.calls[0]?.[0] as {
      state: { prompt_version: string; today: { checkinLogged: boolean; checkinMinutes: number | null } };
    };
    expect(call.state.prompt_version).toBe('ollie-v2');
    expect(call.state.today.checkinLogged).toBe(true);
    expect(call.state.today.checkinMinutes).toBe(20);
    expect(response.reply).toBe('Done, Guitar is now set for 20:00 on weekdays.');
    expect(response.actions).toEqual([{ type: 'update_plan', detail: "Updated Guitar's plan." }]);
    expect(updatePlanMock).toHaveBeenCalledWith(
      USER_ID,
      { skillId: 'skill-guitar', preferredTime: '20:00' },
      ADMIN,
    );
  });

  it('replaces an unbacked model claim with the truthful fallback and voices the final reply', async () => {
    callChatJsonMock.mockResolvedValue(
      modelOk({
        reply: "I've logged that practice for you.",
        suggestions: ['Thanks', 'What next?'],
        action: null,
      }),
    );
    const response = await handleOllieChat(
      USER_ID,
      { surface: 'coach', messages: [{ role: 'user', content: 'Set my plan to 8 pm please' }] },
      ADMIN,
    );
    expect(response.reply).toBe(UNBACKED_ACTION_FALLBACK_REPLY);
    expect(response.actions).toEqual([]);
    expect(synthesizeMock).toHaveBeenCalledWith(
      expect.objectContaining({ text: UNBACKED_ACTION_FALLBACK_REPLY }),
    );
  });

  it('logs a clear practice report deterministically when the model omits the action', async () => {
    callChatJsonMock.mockResolvedValue(
      modelOk({
        reply: 'Nice, that sounds like solid practice.',
        suggestions: ['Want me to log it?', 'What next?'],
        action: null,
      }),
    );
    const response = await handleOllieChat(
      USER_ID,
      { surface: 'coach', messages: [{ role: 'user', content: 'Did the daily temperatures problem using stack.' }] },
      ADMIN,
    );
    expect(createCheckinMock).toHaveBeenCalledWith(
      USER_ID,
      { skillId: 'skill-guitar', minutes: 20, note: 'Did the daily temperatures problem using stack.' },
      ADMIN,
      expect.any(Date),
    );
    expect(response.actions).toEqual([{ type: 'log_practice', detail: 'Logged 20 min of Guitar today.' }]);
    expect(response.reply).toBe('Logged 20 min of Guitar today.');
    expect(response.suggestions).not.toContain('Want me to log it?');
    expect(synthesizeMock).toHaveBeenCalledWith(expect.objectContaining({ text: 'Logged 20 min of Guitar today.' }));
  });

  it('does not log status questions or negated practice reports', async () => {
    for (const message of ['Did I practise today?', "I didn't practise today.", 'Should I log it?']) {
      callChatJsonMock.mockResolvedValueOnce(
        modelOk({ reply: 'Nothing logged yet today.', suggestions: ['Okay', 'What next?'], action: null }),
      );
      const response = await handleOllieChat(
        USER_ID,
        { surface: 'coach', messages: [{ role: 'user', content: message }] },
        ADMIN,
      );
      expect(createCheckinMock, message).not.toHaveBeenCalled();
      expect(response.actions, message).toEqual([]);
    }
  });

  it('applies log_practice and allows the model logged reply only on success', async () => {
    callChatJsonMock.mockResolvedValue(
      modelOk({
        reply: 'Logged that practice for today.',
        suggestions: ['Thanks', 'What next?'],
        action: {
          type: 'log_practice',
          skillName: null,
          minutesTarget: null,
          note: 'Did the daily temperatures problem using stack.',
          name: null,
          declaredLevel: null,
          daysOfWeek: null,
          preferredTime: null,
          cueAfter: null,
          cuePlace: null,
          ifThenText: null,
          focusMilestone: null,
        },
      }),
    );
    const response = await handleOllieChat(
      USER_ID,
      { surface: 'coach', messages: [{ role: 'user', content: 'Did the daily temperatures problem using stack.' }] },
      ADMIN,
    );
    expect(response.reply).toBe('Logged that practice for today.');
    expect(response.actions).toEqual([{ type: 'log_practice', detail: 'Logged 20 min of Guitar today.' }]);
    expect(createCheckinMock).toHaveBeenCalledWith(
      USER_ID,
      {
        skillId: 'skill-guitar',
        minutes: 20,
        note: 'Did the daily temperatures problem using stack.',
      },
      ADMIN,
      expect.any(Date),
    );
  });

  it('overrides the reply when log_practice was already logged or failed', async () => {
    getBootstrapMock.mockResolvedValue(bootstrap(true));
    callChatJsonMock.mockResolvedValue(
      modelOk({
        reply: 'Logged that practice for today.',
        suggestions: ['Thanks', 'What next?'],
        action: {
          type: 'log_practice',
          skillName: 'Guitar',
          minutesTarget: null,
          note: null,
          name: null,
          declaredLevel: null,
          daysOfWeek: null,
          preferredTime: null,
          cueAfter: null,
          cuePlace: null,
          ifThenText: null,
          focusMilestone: null,
        },
      }),
    );
    createCheckinMock.mockRejectedValueOnce(new AppError('already_checked_in', 'Already logged.'));
    const already = await handleOllieChat(
      USER_ID,
      { surface: 'coach', messages: [{ role: 'user', content: 'Log it' }] },
      ADMIN,
    );
    expect(already.reply).toBe('You already logged Guitar today.');
    expect(already.actions).toEqual([{ type: 'log_practice', detail: 'Already logged Guitar today.' }]);

    createCheckinMock.mockRejectedValueOnce(new AppError('validation_error', 'Practice log is too long.'));
    const failed = await handleOllieChat(
      USER_ID,
      { surface: 'coach', messages: [{ role: 'user', content: 'Log it' }] },
      ADMIN,
    );
    expect(failed.reply).toBe("I couldn't log that practice. Practice log is too long.");
    expect(failed.actions).toEqual([{ type: 'error', detail: 'Practice log is too long.' }]);
  });
});
