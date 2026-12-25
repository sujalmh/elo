import { describe, expect, it } from 'vitest';
import {
  CALLBACKS_MAX,
  buildCallbackMotivation,
  buildOpeningLine,
  clampSnoozeMinutes,
  computeInitialCallAt,
  computeSnoozeCallAt,
  extractIntent,
  extractSnoozeMinutes,
  formatIstTimeLabel,
  istDateTimeToInstant,
  istDateString,
  istMinutesOfDay,
  isWithinCallWindow,
  intentToResponse,
  mapOllieLangToVoiceLanguage,
  mapProviderIntent,
  mapProviderStatus,
  summarizeActivityCall,
  type CallJobLite,
} from '@/lib/domain/activityCalls';

function ist(date: string, time: string): Date {
  return istDateTimeToInstant(date, time);
}

function job(overrides: Partial<CallJobLite> = {}): CallJobLite {
  return {
    kind: 'initial',
    attempt_no: 1,
    scheduled_for: ist('2026-12-26', '19:30').toISOString(),
    status: 'scheduled',
    snooze_minutes: null,
    error_code: null,
    ...overrides,
  };
}

describe('IST clock helpers', () => {
  it('converts IST wall-clock times to UTC instants and back', () => {
    const evening = ist('2026-12-26', '19:30');
    expect(evening.toISOString()).toBe('2026-12-26T14:00:00.000Z');
    expect(istDateString(evening)).toBe('2026-12-26');
    expect(istMinutesOfDay(evening)).toBe(19 * 60 + 30);
    // 00:15 IST is still the previous UTC day.
    const lateNight = ist('2026-12-27', '00:15');
    expect(lateNight.toISOString()).toBe('2026-12-26T18:45:00.000Z');
    expect(istDateString(lateNight)).toBe('2026-12-27');
    expect(istMinutesOfDay(lateNight)).toBe(15);
  });

  it('formats 12-hour IST labels', () => {
    expect(formatIstTimeLabel(ist('2026-12-26', '19:30'))).toBe('7:30 pm');
    expect(formatIstTimeLabel(ist('2026-12-26', '00:15'))).toBe('12:15 am');
    expect(formatIstTimeLabel(ist('2026-12-26', '08:00'))).toBe('8:00 am');
    expect(formatIstTimeLabel(ist('2026-12-26', '12:00'))).toBe('12:00 pm');
  });

  it('enforces the 08:00–21:30 IST calling window inclusively', () => {
    expect(isWithinCallWindow(ist('2026-12-26', '07:59'))).toBe(false);
    expect(isWithinCallWindow(ist('2026-12-26', '08:00'))).toBe(true);
    expect(isWithinCallWindow(ist('2026-12-26', '21:30'))).toBe(true);
    expect(isWithinCallWindow(ist('2026-12-26', '21:31'))).toBe(false);
  });
});

describe('computeInitialCallAt', () => {
  it('fires at startsAt minus lead inside the window', () => {
    expect(computeInitialCallAt(ist('2026-12-26', '19:30'), 0)?.toISOString()).toBe(
      ist('2026-12-26', '19:30').toISOString(),
    );
    expect(computeInitialCallAt(ist('2026-12-26', '19:30'), 30)?.toISOString()).toBe(
      ist('2026-12-26', '19:00').toISOString(),
    );
  });

  it('clamps an early candidate to 08:00 IST only when the activity still starts after 08:00', () => {
    expect(computeInitialCallAt(ist('2026-12-26', '10:00'), 120)?.toISOString()).toBe(
      ist('2026-12-26', '08:00').toISOString(),
    );
    // Activity at 07:00 (lead 30 → 06:30) would clamp to 08:00, after it started → no call.
    expect(computeInitialCallAt(ist('2026-12-26', '07:00'), 30)).toBeNull();
    // Exactly 08:00 start with 0 lead is inside the window.
    expect(computeInitialCallAt(ist('2026-12-26', '08:00'), 0)?.toISOString()).toBe(
      ist('2026-12-26', '08:00').toISOString(),
    );
  });

  it('never schedules after 21:30 IST', () => {
    expect(computeInitialCallAt(ist('2026-12-26', '22:00'), 0)).toBeNull();
    expect(computeInitialCallAt(ist('2026-12-26', '22:00'), 30)?.toISOString()).toBe(
      ist('2026-12-26', '21:30').toISOString(),
    );
    expect(computeInitialCallAt(ist('2026-12-26', '21:45'), 10)).toBeNull();
  });
});

describe('snooze rules', () => {
  it('defaults to 10 and buckets model/user values into 10 / 15 / 30', () => {
    expect(clampSnoozeMinutes(undefined)).toBe(10);
    expect(clampSnoozeMinutes(null)).toBe(10);
    expect(clampSnoozeMinutes('nonsense')).toBe(10);
    expect(clampSnoozeMinutes(5)).toBe(10);
    expect(clampSnoozeMinutes(12)).toBe(10);
    expect(clampSnoozeMinutes(13)).toBe(15);
    expect(clampSnoozeMinutes(20)).toBe(15);
    expect(clampSnoozeMinutes(22)).toBe(15);
    expect(clampSnoozeMinutes(23)).toBe(30);
    expect(clampSnoozeMinutes(45)).toBe(30);
    expect(clampSnoozeMinutes('30')).toBe(30);
  });

  it('schedules snooze callbacks only when the callback stays inside the window', () => {
    const base = ist('2026-12-26', '21:15');
    expect(computeSnoozeCallAt(base, 10)?.toISOString()).toBe(ist('2026-12-26', '21:25').toISOString());
    expect(computeSnoozeCallAt(base, 15)?.toISOString()).toBe(ist('2026-12-26', '21:30').toISOString());
    expect(computeSnoozeCallAt(base, 30)).toBeNull();
    expect(computeSnoozeCallAt(ist('2026-12-26', '21:25'), 10)).toBeNull();
    expect(computeSnoozeCallAt(ist('2026-12-26', '08:05'), 10)?.toISOString()).toBe(
      ist('2026-12-26', '08:15').toISOString(),
    );
  });

  it('caps callbacks at 3', () => {
    expect(CALLBACKS_MAX).toBe(3);
  });
});

describe('provider webhook mapping', () => {
  it('maps provider statuses and ignores unknown values', () => {
    expect(mapProviderStatus('connected')).toBe('connected');
    expect(mapProviderStatus(' NO_ANSWER ')).toBe('no_answer');
    expect(mapProviderStatus('busy')).toBe('busy');
    expect(mapProviderStatus('failed')).toBe('failed');
    expect(mapProviderStatus('weird')).toBeNull();
    expect(mapProviderStatus(42)).toBeNull();
  });

  it('maps intents onto participant responses', () => {
    expect(intentToResponse('do_now')).toBe('in');
    expect(intentToResponse('skip')).toBe('out');
    expect(intentToResponse('later')).toBe('later');
    expect(intentToResponse('unclear')).toBeNull();
  });

  it('extracts intent and snooze minutes from final_agent_variables defensively', () => {
    expect(extractIntent({ intent: 'do_now' })).toBe('do_now');
    expect(extractIntent({ intent: 'now' })).toBe('do_now');
    expect(extractIntent({ intent: 'snooze' })).toBe('later');
    expect(extractIntent({ intent: 'not_today' })).toBe('skip');
    expect(extractIntent({ intent: 'huh' })).toBe('unclear');
    expect(extractIntent(null)).toBe('unclear');
    expect(extractSnoozeMinutes({ snooze_minutes: 20 })).toBe(15);
    expect(extractSnoozeMinutes({ snooze_minutes: '30' })).toBe(30);
    expect(extractSnoozeMinutes({})).toBe(10);
    expect(extractSnoozeMinutes(undefined)).toBe(10);
  });
});

describe('summarizeActivityCall', () => {
  const base = {
    callReminder: true,
    callsEnabled: true,
    callable: true,
    startsAt: ist('2026-12-26', '19:30').toISOString(),
    callLeadMinutes: 0,
    response: null as 'in' | 'out' | 'later' | null,
    jobs: [] as CallJobLite[],
  };

  it('reports none when reminder is off or no job exists yet', () => {
    const off = summarizeActivityCall({ ...base, callReminder: false });
    expect(off.enabled).toBe(false);
    expect(off.state).toBe('none');
    expect(off.reason).toBeNull();

    const pending = summarizeActivityCall(base);
    expect(pending.enabled).toBe(true);
    expect(pending.state).toBe('none');
    expect(pending.scheduledAt).toBeNull();
    expect(pending.reason).toBeNull();
  });

  it('disables calls when the safety switch is off', () => {
    const off = summarizeActivityCall({ ...base, callsEnabled: false });
    expect(off.enabled).toBe(false);
  });

  it('explains why no call will happen (consent / quiet hours)', () => {
    expect(summarizeActivityCall({ ...base, callable: false }).reason).toBe('no_contact_consent');
    const late = summarizeActivityCall({
      ...base,
      startsAt: ist('2026-12-26', '23:00').toISOString(),
    });
    expect(late.reason).toBe('outside_window');
    // A response already recorded in/out suppresses the reason.
    expect(summarizeActivityCall({ ...base, callable: false, response: 'in' }).reason).toBeNull();
  });

  it('shows pending initial and snooze callbacks', () => {
    const scheduled = summarizeActivityCall({
      ...base,
      jobs: [job({ scheduled_for: ist('2026-12-26', '19:30').toISOString() })],
    });
    expect(scheduled.state).toBe('scheduled');
    expect(scheduled.scheduledAt).toBe(ist('2026-12-26', '19:30').toISOString());
    expect(scheduled.isCallback).toBe(false);
    expect(scheduled.callbacksUsed).toBe(0);

    const snoozed = summarizeActivityCall({
      ...base,
      response: 'later',
      jobs: [
        job({ status: 'completed', scheduled_for: ist('2026-12-26', '19:30').toISOString() }),
        job({
          kind: 'snooze',
          attempt_no: 1,
          snooze_minutes: 15,
          scheduled_for: ist('2026-12-26', '19:45').toISOString(),
        }),
      ],
    });
    expect(snoozed.state).toBe('snoozed');
    expect(snoozed.isCallback).toBe(true);
    expect(snoozed.snoozeMinutes).toBe(15);
    expect(snoozed.callbacksUsed).toBe(1);
    expect(snoozed.scheduledAt).toBe(ist('2026-12-26', '19:45').toISOString());
  });

  it('reports in-flight and terminal outcomes', () => {
    expect(summarizeActivityCall({ ...base, jobs: [job({ status: 'dialing' })] }).state).toBe('dialing');
    expect(summarizeActivityCall({ ...base, jobs: [job({ status: 'completed' })] }).state).toBe('connected');
    expect(summarizeActivityCall({ ...base, jobs: [job({ status: 'no_answer' })] }).state).toBe('no_answer');
    expect(summarizeActivityCall({ ...base, jobs: [job({ status: 'busy' })] }).state).toBe('busy');
    expect(summarizeActivityCall({ ...base, jobs: [job({ status: 'failed' })] }).state).toBe('failed');
  });

  it('counts callbacks and flags max_callbacks after three attempts', () => {
    const jobs = [1, 2, 3].map((n) =>
      job({
        kind: 'snooze',
        attempt_no: n,
        status: 'completed',
        snooze_minutes: 10,
        scheduled_for: ist('2026-12-26', `19:${30 + n * 5}`).toISOString(),
      }),
    );
    const maxed = summarizeActivityCall({ ...base, response: 'later', jobs });
    expect(maxed.state).toBe('connected');
    expect(maxed.callbacksUsed).toBe(3);
    expect(maxed.reason).toBe('max_callbacks');
  });

  it('surfaces outside_window when a callback was dropped', () => {
    const dropped = summarizeActivityCall({
      ...base,
      response: 'later',
      jobs: [
        job({
          kind: 'snooze',
          attempt_no: 1,
          status: 'skipped',
          error_code: 'outside_window',
          snooze_minutes: 10,
          scheduled_for: ist('2026-12-26', '21:40').toISOString(),
        }),
      ],
    });
    expect(dropped.state).toBe('none');
    expect(dropped.callbacksUsed).toBe(0);
    expect(dropped.reason).toBe('outside_window');
  });
});

describe('voice prompt helpers', () => {
  it('maps Ollie languages to Voice Agent language names', () => {
    expect(mapOllieLangToVoiceLanguage('en-IN')).toBe('English');
    expect(mapOllieLangToVoiceLanguage('hi-IN')).toBe('Hindi');
    expect(mapOllieLangToVoiceLanguage('od-IN')).toBe('Odia');
    expect(mapOllieLangToVoiceLanguage('ta-IN')).toBe('Tamil');
    expect(mapOllieLangToVoiceLanguage('unknown')).toBe('English');
    expect(mapOllieLangToVoiceLanguage(null)).toBe('English');
  });

  it('builds deterministic opening lines', () => {
    const initial = buildOpeningLine({
      userName: 'Riya',
      kind: 'skill',
      title: 'Reading',
      timeLabel: '7:30 pm',
      isCallback: false,
    });
    expect(initial).toContain('Riya');
    expect(initial).toContain('Reading');
    expect(initial).toContain('7:30 pm');
    const group = buildOpeningLine({
      userName: 'Riya',
      kind: 'group',
      title: 'Crew standup',
      timeLabel: '8:00 am',
      isCallback: false,
    });
    expect(group).toContain('Crew');
    const callback = buildOpeningLine({
      userName: 'Riya',
      kind: 'skill',
      title: 'Reading',
      timeLabel: '7:30 pm',
      isCallback: true,
    });
    expect(callback).toContain('nudge');
    expect(callback).toContain('Two minutes');
  });

  it('builds callback motivation lines', () => {
    expect(buildCallbackMotivation('group', null)).toContain('Crew');
    expect(buildCallbackMotivation('skill', 'Open your book for two minutes.')).toBe(
      'Open your book for two minutes.',
    );
    expect(buildCallbackMotivation('skill', null)).toContain('Two minutes');
  });
});
