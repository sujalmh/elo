import { describe, expect, it } from 'vitest';
import type { OnboardingProposal } from '@/lib/contracts';
import {
  COACH_SCHEMA,
  COACH_SYSTEM,
  OLLIE_PROMPT_VERSION,
  ONBOARDING_SCHEMA,
  ONBOARDING_SYSTEM,
  PROGRESS_SYSTEM,
  cleanSpeechText,
  defaultCoachSuggestions,
  defaultOnboardingSuggestions,
  emptyProposal,
  fallbackCoachReply,
  fallbackOnboardingReply,
  matchShelfSkill,
  normalizeDaysOfWeek,
  normalizeMinutesTarget,
  normalizeOllieAction,
  normalizePreferredTime,
  ollieChatRequestSchema,
  ollieSpeakRequestSchema,
  sanitizeMultilineReplyText,
  sanitizeProposal,
  sanitizeReplyText,
  sanitizeSuggestions,
  validateCoachOutput,
  validateOnboardingOutput,
  type OllieGroundState,
} from '@/lib/ai/ollie';

const WEEKDAYS = [false, true, true, true, true, true, false];

function proposalWith(overrides: Partial<OnboardingProposal> = {}): OnboardingProposal {
  return {
    skills: [
      {
        name: 'Guitar',
        declaredLevel: 'some',
        focus: null,
        plan: {
          minutesTarget: 15,
          daysOfWeek: [...WEEKDAYS],
          preferredTime: '19:30',
          cueAfter: 'after dinner',
          cuePlace: 'my desk',
        },
      },
    ],
    plan: {
      minutesTarget: 15,
      daysOfWeek: [...WEEKDAYS],
      preferredTime: '19:30',
      cueAfter: 'after dinner',
      cuePlace: 'my desk',
    },
    ...overrides,
  };
}

function groundState(overrides: Partial<OllieGroundState> = {}): OllieGroundState {
  const base: OllieGroundState = {
    surface: 'coach',
    language: 'en-IN',
    profile: { displayName: 'Riya Sharma' },
    selectedSkillId: 'skill-guitar',
    selectedSkillName: 'Guitar',
    targetSkillId: 'skill-guitar',
    targetSkillName: 'Guitar',
    shelf: [
      {
        id: 'skill-guitar',
        name: 'Guitar',
        declaredLevel: 'some',
        focus: 'Switch chords cleanly',
        plan: { minutesTarget: 20, daysOfWeek: [...WEEKDAYS], preferredTime: '19:30', cueAfter: 'after dinner' },
      },
      {
        id: 'skill-python',
        name: 'Python',
        declaredLevel: 'new',
        focus: null,
        plan: { minutesTarget: 20, daysOfWeek: [...WEEKDAYS], preferredTime: '19:30' },
      },
    ],
    today: null,
    overview: null,
  };
  return { ...base, ...overrides };
}

/* ------------------------------------------------------------------ */
/* sanitizeProposal                                                     */
/* ------------------------------------------------------------------ */

describe('sanitizeProposal', () => {
  it('returns sensible defaults when raw/prior are missing', () => {
    expect(sanitizeProposal(undefined)).toEqual({
      skills: [],
      plan: { minutesTarget: 20, daysOfWeek: WEEKDAYS, preferredTime: '19:30' },
    });
    expect(emptyProposal().skills).toEqual([]);
  });

  it('parses skills, trims focus, drops empty/short names and dedupes case-insensitively', () => {
    const result = sanitizeProposal({
      skills: [
        { name: '  Guitar ', declaredLevel: 'comfortable', focus: '  Play a full song  ' },
        { name: 'guitar', declaredLevel: 'new', focus: null },
        { name: 'x', declaredLevel: 'some', focus: null },
        { name: '', declaredLevel: 'some', focus: null },
        { name: 'Python', declaredLevel: 'bogus', focus: '' },
      ],
      plan: {},
    });
    expect(result.skills.map((skill) => skill.name)).toEqual(['Guitar', 'Python']);
    expect(result.skills[0]).toEqual({
      name: 'Guitar',
      declaredLevel: 'comfortable',
      focus: 'Play a full song',
      plan: { minutesTarget: 20, daysOfWeek: WEEKDAYS, preferredTime: '19:30' },
    });
    // invalid level falls back to 'some' for a new skill; empty focus becomes null
    expect(result.skills[1]).toEqual({
      name: 'Python',
      declaredLevel: 'some',
      focus: null,
      plan: { minutesTarget: 20, daysOfWeek: WEEKDAYS, preferredTime: '19:30' },
    });
  });

  it('merges cumulatively onto the prior proposal without dropping untouched fields', () => {
    const prior = proposalWith();
    const merged = sanitizeProposal(
      {
        skills: [{ name: 'Python', declaredLevel: 'new', focus: null }],
        plan: { minutesTarget: 30, preferredTime: '20:00' },
      },
      prior,
    );
    expect(merged.skills.map((skill) => skill.name)).toEqual(['Guitar', 'Python']);
    expect(merged.plan).toEqual({
      minutesTarget: 30,
      daysOfWeek: WEEKDAYS,
      preferredTime: '20:00',
      cueAfter: 'after dinner',
      cuePlace: 'my desk',
    });
  });

  it('cleans skill names and matches a new spelling of the same skill', () => {
    const merged = sanitizeProposal({ skills: [{ name: 'python', declaredLevel: 'some' }] }, proposalWith());
    expect(merged.skills.map((skill) => skill.name)).toEqual(['Guitar', 'Python']);
    const again = sanitizeProposal({ skills: [{ name: 'Python', declaredLevel: 'new' }] }, merged);
    expect(again.skills.map((skill) => skill.name)).toEqual(['Guitar', 'Python']);
    expect(again.skills[1].declaredLevel).toBe('new');
    const cleaned = sanitizeProposal({
      skills: [
        { name: 'daily workout', declaredLevel: 'new' },
        { name: 'everyday guitar', declaredLevel: 'some' },
        { name: 'Python on weekdays', declaredLevel: 'some' },
      ],
    });
    expect(cleaned.skills.map((skill) => skill.name)).toEqual(['Workout', 'Guitar', 'Python']);
  });

  it('caps skills at 5', () => {
    const result = sanitizeProposal({
      skills: ['Guitar', 'Python', 'UPSC', 'Cooking', 'Fitness', 'Tamil', 'Chess'].map((name) => ({
        name,
        declaredLevel: 'some',
        focus: null,
      })),
    });
    expect(result.skills).toHaveLength(5);
    expect(result.skills.map((skill) => skill.name)).toEqual(['Guitar', 'Python', 'UPSC', 'Cooking', 'Fitness']);
  });

  it('clamps and rounds minutesTarget, keeping prior when invalid', () => {
    expect(normalizeMinutesTarget(2)).toBe(5);
    expect(normalizeMinutesTarget(500)).toBe(120);
    expect(normalizeMinutesTarget(22.6)).toBe(23);
    expect(normalizeMinutesTarget('45')).toBe(45);
    expect(normalizeMinutesTarget('abc')).toBeNull();
    const prior = proposalWith();
    expect(sanitizeProposal({ plan: { minutesTarget: 999 } }, prior).plan.minutesTarget).toBe(120);
    expect(sanitizeProposal({ plan: { minutesTarget: 'lots' } }, prior).plan.minutesTarget).toBe(15);
  });

  it('validates daysOfWeek: exactly 7 booleans and at least 2 true, else keeps prior', () => {
    expect(normalizeDaysOfWeek([true, true, true, true, true, true, true])).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(normalizeDaysOfWeek([false, true, false, false, false, false, false])).toBeNull();
    expect(normalizeDaysOfWeek([true, true, true])).toBeNull();
    expect(normalizeDaysOfWeek(['true', true, true, true, true, true, true])).toBeNull();
    const prior = proposalWith();
    const weekends = sanitizeProposal(
      { plan: { daysOfWeek: [true, false, false, false, false, false, true] } },
      prior,
    );
    expect(weekends.plan.daysOfWeek.filter(Boolean)).toHaveLength(2);
    const invalid = sanitizeProposal({ plan: { daysOfWeek: [true, false, false, false, false, false, false] } }, prior);
    expect(invalid.plan.daysOfWeek).toEqual(WEEKDAYS);
  });

  it('validates preferredTime (06:00–21:59) and accepts 12h / padded forms', () => {
    expect(normalizePreferredTime('19:30')).toBe('19:30');
    expect(normalizePreferredTime('7:30 pm')).toBe('19:30');
    expect(normalizePreferredTime('6:05 am')).toBe('06:05');
    expect(normalizePreferredTime('21:59')).toBe('21:59');
    expect(normalizePreferredTime('22:00')).toBeNull();
    expect(normalizePreferredTime('05:59')).toBeNull();
    expect(normalizePreferredTime('noon')).toBeNull();
    const prior = proposalWith();
    expect(sanitizeProposal({ plan: { preferredTime: '22:00' } }, prior).plan.preferredTime).toBe('19:30');
    expect(sanitizeProposal({ plan: { preferredTime: '7:30 pm' } }, prior).plan.preferredTime).toBe('19:30');
    expect(sanitizeProposal({ plan: { preferredTime: '06:15' } }, prior).plan.preferredTime).toBe('06:15');
  });

  it('trims cues to 80 chars, clears on null and keeps prior when absent', () => {
    const longCue = `after ${'x'.repeat(100)}`;
    const trimmed = sanitizeProposal({ plan: { cueAfter: longCue } });
    expect(trimmed.plan.cueAfter).toHaveLength(80);
    const cleared = sanitizeProposal({ plan: { cueAfter: null, cuePlace: '' } }, proposalWith());
    expect(cleared.plan.cueAfter).toBeUndefined();
    expect(cleared.plan.cuePlace).toBeUndefined();
    const kept = sanitizeProposal({ plan: { minutesTarget: 25 } }, proposalWith());
    expect(kept.plan.cueAfter).toBe('after dinner');
  });

  it('always outputs a complete per-skill plan and merges raw skill plans onto prior/shared plans', () => {
    const first = sanitizeProposal({
      skills: [
        {
          name: 'Python on LeetCode',
          declaredLevel: 'new',
          focus: null,
          plan: {
            minutesTarget: 60,
            daysOfWeek: [false, true, true, true, true, true, false],
            preferredTime: '18:30',
            cueAfter: null,
            cuePlace: null,
          },
        },
        {
          name: 'daily workout',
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
        daysOfWeek: [false, true, true, true, true, true, false],
        preferredTime: '18:30',
        cueAfter: null,
        cuePlace: null,
      },
    });
    expect(first.skills.map((skill) => skill.name)).toEqual(['Python on LeetCode', 'Workout']);
    expect(first.skills[0]?.plan).toEqual({
      minutesTarget: 60,
      daysOfWeek: [false, true, true, true, true, true, false],
      preferredTime: '18:30',
    });
    expect(first.skills[1]?.plan).toEqual({
      minutesTarget: 25,
      daysOfWeek: [true, true, true, true, true, true, true],
      preferredTime: '19:30',
    });
    expect(first.plan.minutesTarget).toBe(60);

    // Updating one skill keeps the other skill's own plan untouched.
    const second = sanitizeProposal(
      {
        skills: [
          {
            name: 'Python on LeetCode',
            declaredLevel: 'new',
            focus: null,
            plan: { minutesTarget: 45, preferredTime: '07:00' },
          },
        ],
        plan: { minutesTarget: 45, preferredTime: '07:00' },
      },
      first,
    );
    expect(second.skills[0]?.plan).toEqual({
      minutesTarget: 45,
      daysOfWeek: [false, true, true, true, true, true, false],
      preferredTime: '07:00',
    });
    expect(second.skills[1]?.plan).toEqual(first.skills[1]?.plan);
    expect(second.plan.minutesTarget).toBe(45);

    // New skill with no plan inherits the shared top-level plan.
    const added = sanitizeProposal(
      {
        skills: [{ name: 'Guitar', declaredLevel: 'some', focus: null }],
        plan: { minutesTarget: 30, preferredTime: '20:00' },
      },
      first,
    );
    expect(added.skills.find((skill) => skill.name === 'Guitar')?.plan).toEqual({
      minutesTarget: 30,
      daysOfWeek: [false, true, true, true, true, true, false],
      preferredTime: '20:00',
    });
  });

  it('sanitizes old request proposals whose skills omit plan fields', () => {
    const oldPrior = {
      skills: [{ name: 'python', declaredLevel: 'some', focus: null }],
      plan: {
        minutesTarget: 35,
        daysOfWeek: [true, false, false, false, false, false, true],
        preferredTime: '08:15',
        cueAfter: 'after chai',
        cuePlace: 'my desk',
      },
    } as unknown as OnboardingProposal;
    const result = sanitizeProposal(undefined, oldPrior);
    expect(result.skills[0]).toEqual({
      name: 'Python',
      declaredLevel: 'some',
      focus: null,
      plan: {
        minutesTarget: 35,
        daysOfWeek: [true, false, false, false, false, false, true],
        preferredTime: '08:15',
        cueAfter: 'after chai',
        cuePlace: 'my desk',
      },
    });
    const updated = sanitizeProposal(
      { skills: [{ name: 'daily workout', declaredLevel: 'new', focus: null }], plan: {} },
      result,
    );
    expect(updated.skills.map((skill) => skill.name)).toEqual(['Python', 'Workout']);
    expect(updated.skills[1]?.plan).toEqual(result.plan);
  });

  it('matches existing skills by cleaned name / skillNameMatchKey when refining', () => {
    const prior = sanitizeProposal({
      skills: [{ name: 'Python on LeetCode', declaredLevel: 'new', focus: null }],
    });
    const refined = sanitizeProposal(
      {
        skills: [
          {
            name: 'python on leetcode',
            declaredLevel: 'comfortable',
            focus: 'Solve daily problems',
            plan: { minutesTarget: 45 },
          },
        ],
      },
      prior,
    );
    expect(refined.skills).toHaveLength(1);
    expect(refined.skills[0]).toMatchObject({
      name: 'Python on LeetCode',
      declaredLevel: 'comfortable',
      focus: 'Solve daily problems',
    });
    expect(refined.skills[0]?.plan?.minutesTarget).toBe(45);
  });
});

/* ------------------------------------------------------------------ */
/* Fallbacks: onboarding                                                */
/* ------------------------------------------------------------------ */

describe('fallbackOnboardingReply', () => {
  it('extracts known skills, minutes and cues from the first turn', () => {
    const result = fallbackOnboardingReply({
      messages: [
        { role: 'user', content: "I'm learning guitar and a bit of Python. I can practise about 15 minutes after dinner at my desk." },
      ],
    });
    expect(result.ready).toBe(true);
    expect(result.proposal.skills.map((skill) => skill.name)).toEqual(['Guitar', 'Python']);
    expect(result.proposal.plan.minutesTarget).toBe(15);
    expect(result.proposal.plan.cueAfter).toBe('after dinner');
    expect(result.proposal.plan.cuePlace).toBe('my desk');
    expect(result.suggestions.length).toBeGreaterThanOrEqual(2);
    expect(result.suggestions.length).toBeLessThanOrEqual(4);
    expect(result.reply).toContain('Guitar');
    expect(result.reply.length).toBeLessThanOrEqual(400);
  });

  it('extracts weekdays, 12h time and done intent on the second turn while keeping prior skills', () => {
    const prior = fallbackOnboardingReply({
      messages: [{ role: 'user', content: "I'm learning guitar and Python. 15 minutes after dinner." }],
    }).proposal;
    const result = fallbackOnboardingReply({
      messages: [
        { role: 'user', content: "I'm learning guitar and Python. 15 minutes after dinner." },
        { role: 'assistant', content: 'Love it — Guitar and Python on your shelf.' },
        { role: 'user', content: "Make it 20 minutes on weekdays at 7:30 pm, that's it." },
      ],
      proposal: prior,
    });
    expect(result.proposal.skills.map((skill) => skill.name)).toEqual(['Guitar', 'Python']);
    expect(result.proposal.plan.minutesTarget).toBe(20);
    expect(result.proposal.plan.preferredTime).toBe('19:30');
    expect(result.proposal.plan.daysOfWeek).toEqual(WEEKDAYS);
    expect(result.ready).toBe(true);
    expect(result.reply.toLowerCase()).toContain('perfect');
  });

  it('extracts an unknown skill via the learning pattern and infers level', () => {
    const result = fallbackOnboardingReply({
      messages: [{ role: 'user', content: "I want to start learning chess, I'm a complete beginner." }],
    });
    expect(result.proposal.skills[0]?.name.toLowerCase()).toBe('chess');
    expect(result.proposal.skills[0]?.declaredLevel).toBe('new');
    expect(result.ready).toBe(true);
  });

  it('extracts weekends, morning cue, and add-skill phrasing cumulatively', () => {
    const prior = proposalWith();
    const result = fallbackOnboardingReply({
      messages: [{ role: 'user', content: 'Add another skill Chess on weekends in the morning.' }],
      proposal: prior,
    });
    expect(result.proposal.skills.map((skill) => skill.name)).toEqual(['Guitar', 'Chess']);
    expect(result.proposal.plan.daysOfWeek.filter(Boolean)).toHaveLength(2);
    expect(result.proposal.plan.cueAfter).toBe('in the morning');
    // untouched plan fields survive
    expect(result.proposal.plan.minutesTarget).toBe(15);
  });

  it('extracts daily schedule + 24h time without inventing a skill from "study every day"', () => {
    const result = fallbackOnboardingReply({
      messages: [{ role: 'user', content: 'I practise every day at 20:00 for 30 minutes.' }],
    });
    expect(result.proposal.skills).toEqual([]);
    expect(result.proposal.plan.daysOfWeek).toEqual([true, true, true, true, true, true, true]);
    expect(result.proposal.plan.preferredTime).toBe('20:00');
    expect(result.proposal.plan.minutesTarget).toBe(30);
    expect(result.ready).toBe(false);
  });

  it('asks what to learn with starter suggestions when there is no skill yet', () => {
    const result = fallbackOnboardingReply({ messages: [{ role: 'user', content: 'hi ollie' }] });
    expect(result.ready).toBe(false);
    expect(result.proposal.skills).toEqual([]);
    expect(result.suggestions).toEqual(['Guitar', 'Python', 'UPSC', 'Cooking']);
    expect(result.reply).toContain('learn');
  });

  it('asks for minutes/days after a skill-only turn, then confirms when done', () => {
    const first = fallbackOnboardingReply({ messages: [{ role: 'user', content: 'I want to learn guitar' }] });
    expect(first.ready).toBe(true);
    expect(first.reply).toContain('minutes');
    const done = fallbackOnboardingReply({
      messages: [
        { role: 'user', content: 'I want to learn guitar' },
        { role: 'user', content: "That's it, let's go" },
      ],
      proposal: first.proposal,
    });
    expect(done.ready).toBe(true);
    expect(done.reply.toLowerCase()).toContain('perfect');
  });

  it('cleans "daily workout" to Workout and infers daily plan details in fallback', () => {
    const result = fallbackOnboardingReply({
      messages: [{ role: 'user', content: "Add daily workout for 30 min at 7 am, I'm a beginner." }],
    });
    expect(result.ready).toBe(true);
    expect(result.proposal.skills).toEqual([
      {
        name: 'Workout',
        declaredLevel: 'new',
        focus: null,
        plan: {
          minutesTarget: 30,
          daysOfWeek: [true, true, true, true, true, true, true],
          preferredTime: '07:00',
        },
      },
    ]);
    expect(result.proposal.plan.daysOfWeek).toEqual([true, true, true, true, true, true, true]);
    expect(result.proposal.plan.minutesTarget).toBe(30);
    expect(result.proposal.plan.preferredTime).toBe('07:00');
  });

  it('cleans "everyday guitar" to Guitar in fallback', () => {
    const result = fallbackOnboardingReply({
      messages: [{ role: 'user', content: 'Add everyday guitar on weekdays.' }],
    });
    expect(result.proposal.skills[0]?.name).toBe('Guitar');
  });
});

/* ------------------------------------------------------------------ */
/* Fallbacks: coach / progress                                          */
/* ------------------------------------------------------------------ */

describe('fallbackCoachReply', () => {
  it('coach: mentions today’s submitted proof and real score', () => {
    const state = groundState({
      today: {
        proofDate: '2026-12-25',
        cta: 'see_card',
        checkinLogged: true,
        checkinMinutes: 20,
        checkinMode: 'full',
        proofStatus: 'scored',
        proofScore: 8.3,
        proofAlreadySubmitted: true,
        dayProofSkillName: 'Guitar',
        focusMilestone: 'Switch chords cleanly',
        twoMinAction: 'Slow the C to G change',
        recentSessions: [],
      },
    });
    const result = fallbackCoachReply(state);
    expect(result.action).toBeNull();
    expect(result.reply).toContain('Guitar');
    expect(result.reply).toContain('8.3');
    expect(result.reply).toContain('Riya');
    expect(result.suggestions.length).toBeGreaterThanOrEqual(2);
    expect(result.suggestions.length).toBeLessThanOrEqual(4);
    for (const suggestion of result.suggestions) expect(suggestion.length).toBeLessThanOrEqual(48);
  });

  it('coach: uses last session minutes/score when nothing is logged today', () => {
    const state = groundState({
      today: {
        proofDate: '2026-12-25',
        cta: 'start',
        checkinLogged: false,
        checkinMinutes: null,
        checkinMode: null,
        proofStatus: null,
        proofScore: null,
        proofAlreadySubmitted: false,
        dayProofSkillName: null,
        focusMilestone: null,
        twoMinAction: 'Practise the C to G change for two minutes',
        recentSessions: [{ proofDate: '2026-12-24', minutes: 25, note: null, proofScore: 6.7, status: 'scored' }],
      },
    });
    const result = fallbackCoachReply(state);
    expect(result.reply).toContain('25 min');
    expect(result.reply).toContain('6.7/10');
    expect(result.reply).toContain('Practise the C to G change');
  });

  it('coach: mentions real shelf names in fallback suggestions', () => {
    const state = groundState();
    const result = fallbackCoachReply(state);
    expect(result.reply).toContain('Guitar');
    expect(result.reply).toContain('Your plan is 20 minutes');
    expect(result.suggestions).toContain('Switch to Python');
    expect(defaultCoachSuggestions(state)[0]).toBe('What should I practise next?');
  });

  it('progress: summarises real stats and gives one practical suggestion', () => {
    const state = groundState({
      surface: 'progress',
      overview: {
        skillName: 'Guitar',
        stats: {
          proofQuality: 7.5,
          growthIndex: 0.4,
          consistency: 0.8,
          totalMinutes: 90,
          proofsFull: 2,
          proofsRescue: 1,
          currentStreak: 2,
        },
        weekly: { totalMinutes: 45, targetMinutes: 60, daysLogged: 3, latestProofScore: 8.3 },
        practiceLog: [{ proofDate: '2026-12-25', dayStatus: 'logged', loggedMinutes: 15, note: null, proofScore: null }],
        notebookTitles: ['C to G switch'],
      },
    });
    const result = fallbackCoachReply(state);
    expect(result.action).toBeNull();
    expect(result.reply).toContain('3 proofs');
    expect(result.reply).toContain('7.5/10');
    expect(result.reply).toContain('90 min');
    expect(result.reply).toContain('2-day streak');
    expect(result.reply).toContain('Do 20 minutes today');
    expect(result.reply.length).toBeLessThanOrEqual(400);
    expect(result.suggestions[0]).toBe('What should I focus on?');
  });

  it('progress: welcomes a learner with no data yet and suggests a first step', () => {
    const state = groundState({
      surface: 'progress',
      overview: {
        skillName: 'Guitar',
        stats: {
          proofQuality: null,
          growthIndex: null,
          consistency: null,
          totalMinutes: 0,
          proofsFull: 0,
          proofsRescue: 0,
          currentStreak: 0,
        },
        weekly: { totalMinutes: 0, targetMinutes: 60, daysLogged: 0, latestProofScore: null },
        practiceLog: [],
        notebookTitles: [],
      },
    });
    const result = fallbackCoachReply(state);
    expect(result.reply).toContain('getting started');
    expect(result.reply).toContain('Guitar');
    expect(result.reply).toContain('Try one short session');
    expect(result.reply).not.toContain('undefined');
    expect(result.reply).not.toContain('null');
  });
});

/* ------------------------------------------------------------------ */
/* Action normalizing + validation                                      */
/* ------------------------------------------------------------------ */

describe('normalizeOllieAction + matchShelfSkill', () => {
  it('normalizes select_skill / add_skill / set_focus', () => {
    expect(normalizeOllieAction({ type: 'select_skill', skillName: ' Python ' })).toEqual({
      type: 'select_skill',
      skillName: 'Python',
    });
    expect(normalizeOllieAction({ type: 'select_skill', skillName: '' })).toBeNull();
    expect(normalizeOllieAction({ type: 'add_skill', name: 'Chess', declaredLevel: 'new' })).toEqual({
      type: 'add_skill',
      name: 'Chess',
      declaredLevel: 'new',
    });
    expect(normalizeOllieAction({ type: 'add_skill', name: 'Chess', declaredLevel: 'guru' })).toEqual({
      type: 'add_skill',
      name: 'Chess',
    });
    expect(normalizeOllieAction({ type: 'add_skill', name: 'x' })).toBeNull();
    expect(
      normalizeOllieAction({
        type: 'add_skill',
        name: 'daily workout',
        declaredLevel: 'new',
        daysOfWeek: [true, true, true, true, true, true, true],
        minutesTarget: 30,
        preferredTime: '7 am',
        skillName: 'ignored',
      }),
    ).toEqual({
      type: 'add_skill',
      name: 'Workout',
      declaredLevel: 'new',
      daysOfWeek: [true, true, true, true, true, true, true],
      minutesTarget: 30,
      preferredTime: '07:00',
    });
    expect(
      normalizeOllieAction({
        type: 'add_skill',
        name: 'Workout',
        daysOfWeek: [true, false, false, false, false, false, false],
        minutesTarget: 999,
        preferredTime: '25:00',
      }),
    ).toEqual({ type: 'add_skill', name: 'Workout' });
    expect(
      normalizeOllieAction({ type: 'set_focus', skillName: 'Guitar', focusMilestone: 'I can switch from C to G slowly.' }),
    ).toEqual({ type: 'set_focus', skillName: 'Guitar', focusMilestone: 'I can switch from C to G slowly.' });
    expect(normalizeOllieAction({ type: 'set_focus', focusMilestone: '' })).toBeNull();
    expect(normalizeOllieAction({ type: 'unknown' })).toBeNull();
    expect(normalizeOllieAction(null)).toBeNull();
  });

  it('normalizes update_plan with only provided valid fields and rejects empty/invalid plans', () => {
    const action = normalizeOllieAction({
      type: 'update_plan',
      skillName: null,
      minutesTarget: 30,
      daysOfWeek: null,
      preferredTime: '7:30 pm',
      cueAfter: null,
      cuePlace: '  ',
      ifThenText: null,
    });
    expect(action).toEqual({ type: 'update_plan', minutesTarget: 30, preferredTime: '19:30' });
    expect(normalizeOllieAction({ type: 'update_plan', minutesTarget: null, preferredTime: '25:00' })).toBeNull();
    expect(
      normalizeOllieAction({ type: 'update_plan', skillName: 'Guitar', daysOfWeek: WEEKDAYS, cueAfter: 'after lunch' }),
    ).toEqual({ type: 'update_plan', skillName: 'Guitar', daysOfWeek: WEEKDAYS, cueAfter: 'after lunch' });
    expect(normalizeOllieAction({ type: 'update_plan', minutesTarget: 999 })).toEqual({
      type: 'update_plan',
      minutesTarget: 120,
    });
  });

  it('normalizes log_practice with whitespace collapsing, clamping and a capped note', () => {
    expect(
      normalizeOllieAction({
        type: 'log_practice',
        skillName: '  Python  ',
        minutesTarget: ' 25 ',
        note: '  Did   the  daily temperatures problem using stack.  ',
      }),
    ).toEqual({
      type: 'log_practice',
      skillName: 'Python',
      minutesTarget: 25,
      note: 'Did the daily temperatures problem using stack.',
    });
    expect(
      normalizeOllieAction({
        type: 'log_practice',
        skillName: null,
        minutesTarget: null,
        note: '   ',
        name: null,
        declaredLevel: null,
        daysOfWeek: null,
        preferredTime: null,
        cueAfter: null,
        cuePlace: null,
        ifThenText: null,
        focusMilestone: null,
      }),
    ).toEqual({ type: 'log_practice' });
    expect(normalizeOllieAction({ type: 'log_practice', minutesTarget: 2, note: null })).toEqual({
      type: 'log_practice',
      minutesTarget: 5,
    });
    expect(normalizeOllieAction({ type: 'log_practice', minutesTarget: 999 })).toEqual({
      type: 'log_practice',
      minutesTarget: 180,
    });
    const capped = normalizeOllieAction({ type: 'log_practice', note: 'x'.repeat(300) });
    expect(capped).toEqual({ type: 'log_practice', note: 'x'.repeat(280) });
  });

  it('declares log_practice + flat nullable note in the coach action schema', () => {
    expect(OLLIE_PROMPT_VERSION).toBe('ollie-v2');
    const action = COACH_SCHEMA.properties as Record<string, Record<string, unknown>>;
    const actionSchema = action.action as Record<string, unknown>;
    const properties = actionSchema.properties as Record<string, Record<string, unknown>>;
    expect(properties.type?.enum).toContain('log_practice');
    expect(properties.note).toMatchObject({ maxLength: 280 });
    expect(actionSchema.required).toContain('note');
  });

  it('requires a complete per-skill plan in the onboarding schema and prompt rules', () => {
    const proposalSchema = (ONBOARDING_SCHEMA.properties as Record<string, Record<string, unknown>>).proposal;
    const proposalProperties = proposalSchema.properties as Record<string, Record<string, unknown>>;
    const skillItem = proposalProperties.skills!.items as Record<string, unknown>;
    expect(skillItem.required).toEqual(['name', 'declaredLevel', 'focus', 'plan']);
    const skillProperties = skillItem.properties as Record<string, Record<string, unknown>>;
    expect(skillProperties.plan?.required).toEqual([
      'minutesTarget',
      'daysOfWeek',
      'preferredTime',
      'cueAfter',
      'cuePlace',
    ]);
    expect(proposalProperties.plan?.required).toEqual([
      'minutesTarget',
      'daysOfWeek',
      'preferredTime',
      'cueAfter',
      'cuePlace',
    ]);
    expect(ONBOARDING_SYSTEM).toContain('FULL CUMULATIVE state');
    expect(ONBOARDING_SYSTEM).toContain('Every skill ALWAYS carries its own complete plan');
    expect(ONBOARDING_SYSTEM).toContain('"Python at 6:30 on weekdays"');
    expect(ONBOARDING_SYSTEM).toContain('"60 minutes for Python"');
    expect(ONBOARDING_SYSTEM).toContain('"workout from 7:30 every day"');
    expect(ONBOARDING_SYSTEM).toContain('"20 to 30 minutes for workout"');
    expect(ONBOARDING_SYSTEM).toContain('"Python on weekdays" -> "Python"');
    expect(ONBOARDING_SYSTEM).toContain('"Python on LeetCode" stays "Python on LeetCode"');
    expect(ONBOARDING_SYSTEM).toContain('"20 to 30 minutes" -> 25');
    expect(ONBOARDING_SYSTEM).toContain('"7:30 pm" -> "19:30"');
    expect(ONBOARDING_SYSTEM).toContain('"6:30"');
    expect(ONBOARDING_SYSTEM).toContain('"18:30"');
    expect(ONBOARDING_SYSTEM).toContain('"3 days a week"');
    expect(ONBOARDING_SYSTEM).toContain('top-level');
    expect(ONBOARDING_SYSTEM).toContain('Ask at most ONE follow-up question');
    expect(ONBOARDING_SYSTEM).toContain('distinct per-skill schedules');
    expect(ONBOARDING_SYSTEM).toContain('ready: true when proposal.skills has at least one skill');
    expect(ONBOARDING_SYSTEM).toContain('same reply language');
  });

  it('tells coach and progress to log real practice truthfully and never claim unbacked actions', () => {
    for (const prompt of [COACH_SYSTEM, PROGRESS_SYSTEM]) {
      expect(prompt).toContain('log_practice');
      expect(prompt).toContain('Did the daily temperatures problem using stack.');
      expect(prompt).toContain('Logged that LeetCode practice for today.');
      expect(prompt).toContain('Why did stack fit here?');
      expect(prompt).toContain('log it and move on');
      expect(prompt).toContain('follow-up');
      expect(prompt).toContain('Never claim a proof was submitted');
      expect(prompt).toContain(
        'logged, saved, recorded, noted, marked, done, added, updated, changed, set or scheduled',
      );
      expect(prompt).toContain('Log practice');
    }
  });

  it('tells coach and progress to ask before add_skill and carry plan/name rules', () => {
    for (const prompt of [COACH_SYSTEM, PROGRESS_SYSTEM]) {
      expect(prompt).toContain('Do not create it immediately when key details are missing');
      expect(prompt).toContain('Ask 1-2 short questions first');
      expect(prompt).toContain('Only emit add_skill when the learner has answered');
      expect(prompt).toContain('daysOfWeek all true');
      expect(prompt).toContain('"daily workout" -> "Workout"');
      expect(prompt).toContain('"leetcode" -> "LeetCode"');
      expect(prompt).toContain('already on the shelf');
      expect(prompt).toContain('Updated Workout.');
    }
    expect(COACH_SYSTEM).toContain('"daysOfWeek":<7 booleans or null>');
    expect(COACH_SYSTEM).toContain('"minutesTarget":<int 5-120 or null>');
    expect(COACH_SYSTEM).toContain('"preferredTime":"HH:MM" or null');
  });

  it('matches shelf skills case-insensitively and loosely', () => {
    const shelf = [{ name: 'Guitar' }, { name: 'Python' }, { name: 'UPSC' }];
    expect(matchShelfSkill('python', shelf)).toEqual({ name: 'Python' });
    expect(matchShelfSkill('  my GUITAR skill ', shelf)).toEqual({ name: 'Guitar' });
    expect(matchShelfSkill('Cooking', shelf)).toBeNull();
    expect(matchShelfSkill(null, shelf)).toBeNull();
  });

  it('validates model outputs leniently', () => {
    expect(validateOnboardingOutput(null).ok).toBe(false);
    expect(validateOnboardingOutput({ reply: '', suggestions: [], ready: true, proposal: {} }).ok).toBe(false);
    expect(
      validateOnboardingOutput({
        reply: 'Hi!',
        suggestions: ['A', 'B'],
        ready: false,
        proposal: { skills: [], plan: {} },
      }).ok,
    ).toBe(true);
    expect(validateCoachOutput({ reply: 'Done', suggestions: ['A', 'B'], action: null }).ok).toBe(true);
    expect(validateCoachOutput({ reply: 'Done', suggestions: [], action: 'nope' }).ok).toBe(false);
  });
});

/* ------------------------------------------------------------------ */
/* Speech / suggestion cleanup + request schemas                        */
/* ------------------------------------------------------------------ */

describe('speech cleanup + suggestions', () => {
  it('strips control chars, collapses whitespace and caps at a word boundary', () => {
    expect(cleanSpeechText('  Hello\u0000 there,\n\nfriend!  ')).toBe('Hello there, friend!');
    expect(cleanSpeechText(null)).toBe('');
    const long = 'word '.repeat(200).trim();
    const capped = cleanSpeechText(long, 400);
    expect(capped.length).toBeLessThanOrEqual(400);
    expect(capped.endsWith('word')).toBe(true);
    expect(cleanSpeechText('hello', 0)).toBe('');
  });

  it('sanitizes replies and suggestions with fallbacks, dedupe and caps', () => {
    expect(sanitizeReplyText('   ', 'Fallback line')).toBe('Fallback line');
    expect(sanitizeReplyText('Line one\n\nline two')).toBe('Line one line two');
    const suggestions = sanitizeSuggestions(['Yes', 'yes', '', 42, 'Maybe', 'Later', 'Extra'], ['A', 'B']);
    expect(suggestions).toEqual(['Yes', 'Maybe', 'Later', 'Extra']);
    const toppedUp = sanitizeSuggestions(['Only one'], ['Fallback one', 'Fallback two', 'Fallback three']);
    expect(toppedUp).toEqual(['Only one', 'Fallback one']);
    const long = sanitizeSuggestions(['x'.repeat(100), 'second'], ['a', 'b']);
    expect(long[0].length).toBeLessThanOrEqual(48);
    expect(sanitizeMultilineReplyText('  Count to four slowly\nPlay one chord cleanly\nRecord the last bar\n')).toBe(
      'Count to four slowly\nPlay one chord cleanly\nRecord the last bar',
    );
    expect(sanitizeMultilineReplyText('', 'Fallback line')).toBe('Fallback line');
    expect(defaultOnboardingSuggestions(emptyProposal())).toEqual(['Guitar', 'Python', 'UPSC', 'Cooking']);
    expect(defaultOnboardingSuggestions(proposalWith())).toEqual([
      'Looks good',
      'Add another skill',
      'Change my time',
    ]);
  });
});

describe('request schemas', () => {
  it('accepts a valid onboarding chat request with a loose proposal', () => {
    const parsed = ollieChatRequestSchema.safeParse({
      surface: 'onboarding',
      messages: [{ role: 'user', content: 'I am learning guitar' }],
      proposal: { skills: [{ name: 'Guitar' }], plan: { minutesTarget: 15 }, extra: true },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.surface).toBe('onboarding');
      expect(parsed.data.proposal?.extra).toBe(true);
    }
  });

  it('rejects bad surfaces, empty/oversized message lists and bad roles', () => {
    expect(ollieChatRequestSchema.safeParse({ surface: 'nope', messages: [{ role: 'user', content: 'hi' }] }).success).toBe(false);
    expect(ollieChatRequestSchema.safeParse({ surface: 'coach', messages: [] }).success).toBe(false);
    expect(ollieChatRequestSchema.safeParse({ surface: 'coach', messages: [{ role: 'system', content: 'hi' }] }).success).toBe(false);
    expect(
      ollieChatRequestSchema.safeParse({ surface: 'coach', messages: [{ role: 'user', content: 'x'.repeat(1201) }] }).success,
    ).toBe(false);
    const many = Array.from({ length: 21 }, () => ({ role: 'user', content: 'hi' }));
    expect(ollieChatRequestSchema.safeParse({ surface: 'coach', messages: many }).success).toBe(false);
    expect(ollieChatRequestSchema.safeParse({ surface: 'coach', messages: [{ role: 'user', content: '   ' }] }).success).toBe(
      false,
    );
  });

  it('validates speak requests (text 1..600, optional Ollie language)', () => {
    expect(ollieSpeakRequestSchema.safeParse({ text: '  Nice work today!  ' }).success).toBe(true);
    expect(ollieSpeakRequestSchema.safeParse({ text: 'hi', languageCode: 'ta-IN' }).success).toBe(true);
    expect(ollieSpeakRequestSchema.safeParse({ text: 'hi', languageCode: 'fr-FR' }).success).toBe(false);
    expect(ollieSpeakRequestSchema.safeParse({ text: '   ' }).success).toBe(false);
    expect(ollieSpeakRequestSchema.safeParse({ text: 'x'.repeat(601) }).success).toBe(false);
    expect(ollieSpeakRequestSchema.safeParse({}).success).toBe(false);
  });
});
