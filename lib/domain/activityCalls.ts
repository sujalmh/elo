// Pure helpers for activity call reminders (Sarvam Voice Agents Instant Outbound).
// No IO, no env reads: everything is deterministic from instants and small shapes.
//
// Calling window: 08:00–21:30 IST (fixed +05:30, no DST). Outside that window no call is placed.
// Callbacks: default snooze 10 minutes, accepted 10 / 15 / 30, max 3 callbacks per activity/user.

import type {
  ActivityCallState,
  ActivityCallSummary,
  ActivityKind,
  ActivityStatus,
  OllieLang,
} from '@/lib/contracts';

const MINUTE_MS = 60_000;
const IST_OFFSET_MINUTES = 330;
const IST_OFFSET_MS = IST_OFFSET_MINUTES * MINUTE_MS;

/** 08:00 IST in minutes-of-day. */
export const CALL_WINDOW_START_MINUTES = 8 * 60;
/** 21:30 IST in minutes-of-day (inclusive). */
export const CALL_WINDOW_END_MINUTES = 21 * 60 + 30;

export const SNOOZE_DEFAULT_MINUTES = 10;
export const SNOOZE_ALLOWED_MINUTES = [10, 15, 30] as const;
export const CALLBACKS_MAX = 3;
export const SKILL_CALL_LEAD_MINUTES = 0;
export const GROUP_CALL_LEAD_MINUTES = 30;
export const MAX_CALL_LEAD_MINUTES = 120;
/** A due job older than this when the cron finally sees it is skipped (never dialed stale). */
export const STALE_CALL_GRACE_MINUTES = 15;

export type SnoozeMinutes = (typeof SNOOZE_ALLOWED_MINUTES)[number];
export type CallJobKind = 'initial' | 'snooze';
export type CallJobStatus =
  | 'scheduled'
  | 'dialing'
  | 'completed'
  | 'no_answer'
  | 'busy'
  | 'failed'
  | 'skipped'
  | 'cancelled';
export type ProviderCallStatus = 'connected' | 'no_answer' | 'busy' | 'failed';
export type ProviderIntent = 'do_now' | 'later' | 'skip' | 'unclear';

/* ------------------------------------------------------------------ */
/* IST clock helpers                                                    */
/* ------------------------------------------------------------------ */

/** YYYY-MM-DD of `instant` on the IST wall clock. */
export function istDateString(instant: Date): string {
  return new Date(instant.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Minutes since IST midnight (0..1439; fractional seconds dropped). */
export function istMinutesOfDay(instant: Date): number {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MS);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** UTC instant for a YYYY-MM-DD date + HH:MM on the IST wall clock. */
export function istDateTimeToInstant(date: string, hhmm: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm, 0, 0) - IST_OFFSET_MS);
}

/** Start-of-day (00:00 IST) UTC instant for a YYYY-MM-DD IST date. */
export function istDayStart(date: string): Date {
  return istDateTimeToInstant(date, '00:00');
}

/** End-of-day (23:59:59.999 IST) UTC instant for a YYYY-MM-DD IST date. */
export function istDayEnd(date: string): Date {
  return new Date(istDayStart(date).getTime() + 24 * 60 * MINUTE_MS - 1);
}

/** True when `instant` falls inside the 08:00–21:30 IST calling window (inclusive). */
export function isWithinCallWindow(instant: Date): boolean {
  const minutes = istMinutesOfDay(instant);
  return minutes >= CALL_WINDOW_START_MINUTES && minutes <= CALL_WINDOW_END_MINUTES;
}

/** "7:30 pm" style label on the IST wall clock. */
export function formatIstTimeLabel(instant: Date): string {
  const shifted = new Date(instant.getTime() + IST_OFFSET_MS);
  const hours24 = shifted.getUTCHours();
  const minutes = shifted.getUTCMinutes();
  const suffix = hours24 >= 12 ? 'pm' : 'am';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

/* ------------------------------------------------------------------ */
/* Scheduling math                                                      */
/* ------------------------------------------------------------------ */

/**
 * When an activity's first reminder call should fire: `startsAt − leadMinutes`.
 * - Inside 08:00–21:30 IST → that instant.
 * - Earlier than 08:00 IST → clamped to 08:00 IST the same day, only if the activity still
 *   starts after 08:00 (never call after the activity has begun).
 * - After 21:30 IST → null (quiet hours; no late-night call).
 */
export function computeInitialCallAt(startsAt: Date, leadMinutes: number): Date | null {
  const lead = Math.max(0, Math.min(MAX_CALL_LEAD_MINUTES, Number.isFinite(leadMinutes) ? leadMinutes : 0));
  const candidate = new Date(startsAt.getTime() - lead * MINUTE_MS);
  if (isWithinCallWindow(candidate)) return candidate;
  if (istMinutesOfDay(candidate) < CALL_WINDOW_START_MINUTES) {
    const clamped = istDateTimeToInstant(istDateString(candidate), '08:00');
    return clamped.getTime() < startsAt.getTime() ? clamped : null;
  }
  return null;
}

/**
 * When a snooze callback should fire: `base + snoozeMinutes`, but only if that instant is still
 * inside 08:00–21:30 IST. A callback that would land outside the window is dropped (not shifted).
 */
export function computeSnoozeCallAt(base: Date, snoozeMinutes: number): Date | null {
  const candidate = new Date(base.getTime() + snoozeMinutes * MINUTE_MS);
  return isWithinCallWindow(candidate) ? candidate : null;
}

/** Normalize a requested/model snooze to the 10 / 15 / 30 buckets (default 10). */
export function clampSnoozeMinutes(raw: unknown): SnoozeMinutes {
  const value = typeof raw === 'string' ? Number(raw) : typeof raw === 'number' ? raw : NaN;
  if (!Number.isFinite(value)) return SNOOZE_DEFAULT_MINUTES;
  if (value <= 12) return 10;
  if (value <= 22) return 15;
  return 30;
}

/** Whether a local snooze value is one of the three accepted durations. */
export function isAllowedSnoozeMinutes(value: unknown): value is SnoozeMinutes {
  return value === 10 || value === 15 || value === 30;
}

/* ------------------------------------------------------------------ */
/* Provider webhook mapping                                             */
/* ------------------------------------------------------------------ */

export function mapProviderStatus(raw: unknown): ProviderCallStatus | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  if (value === 'connected') return 'connected';
  if (value === 'no_answer') return 'no_answer';
  if (value === 'busy') return 'busy';
  if (value === 'failed') return 'failed';
  return null;
}

export function mapProviderIntent(raw: unknown): ProviderIntent {
  if (typeof raw === 'string') {
    const value = raw.trim().toLowerCase();
    if (value === 'do_now' || value === 'now') return 'do_now';
    if (value === 'later' || value === 'snooze') return 'later';
    if (value === 'skip' || value === 'not_today' || value === 'not_coming') return 'skip';
  }
  return 'unclear';
}

/** Intent → participant response. `unclear` leaves the participant pending (null). */
export function intentToResponse(intent: ProviderIntent): ActivityStatus | null {
  if (intent === 'do_now') return 'in';
  if (intent === 'skip') return 'out';
  if (intent === 'later') return 'later';
  return null;
}

/** Read intent from `final_agent_variables` (also accepts common aliases). */
export function extractIntent(finalVariables: unknown): ProviderIntent {
  if (!finalVariables || typeof finalVariables !== 'object') return 'unclear';
  const record = finalVariables as Record<string, unknown>;
  return mapProviderIntent(record.intent);
}

/** Read snooze minutes from `final_agent_variables` (default 10, clamped to 10/15/30). */
export function extractSnoozeMinutes(finalVariables: unknown): SnoozeMinutes {
  if (!finalVariables || typeof finalVariables !== 'object') return SNOOZE_DEFAULT_MINUTES;
  const record = finalVariables as Record<string, unknown>;
  return clampSnoozeMinutes(record.snooze_minutes ?? record.snoozeMinutes);
}

/* ------------------------------------------------------------------ */
/* Call summary for ActivitySummary.call                                */
/* ------------------------------------------------------------------ */

export interface CallJobLite {
  kind: CallJobKind;
  attempt_no: number;
  scheduled_for: string;
  status: CallJobStatus;
  snooze_minutes: number | null;
  error_code?: string | null;
}

export interface ActivityCallSummaryInput {
  callReminder: boolean;
  callsEnabled: boolean;
  callable: boolean;
  startsAt: string;
  callLeadMinutes: number;
  response: ActivityStatus | null;
  /** The user's call jobs for this activity, oldest first. */
  jobs: readonly CallJobLite[];
}

const CALLBACK_EXCLUDED = new Set<CallJobStatus>(['cancelled', 'skipped']);

/**
 * Quiet call indicator for the activity card: next pending callback, in-flight dial, last
 * outcome, and why no call will happen (no consent / quiet hours / max 3 callbacks).
 */
export function summarizeActivityCall(input: ActivityCallSummaryInput): ActivityCallSummary {
  const jobs = [...input.jobs];
  const snoozeJobs = jobs.filter((job) => job.kind === 'snooze');
  const callbacksUsed = snoozeJobs.filter((job) => !CALLBACK_EXCLUDED.has(job.status)).length;
  const callbacksTotal = snoozeJobs.length;

  const pending = jobs
    .filter((job) => job.status === 'scheduled')
    .sort((a, b) => Date.parse(a.scheduled_for) - Date.parse(b.scheduled_for))[0];
  const latest = jobs[jobs.length - 1];

  let state: ActivityCallState = 'none';
  let scheduledAt: string | null = null;
  let isCallback = false;
  let snoozeMinutes: number | null = null;

  if (pending) {
    state = pending.kind === 'snooze' ? 'snoozed' : 'scheduled';
    scheduledAt = pending.scheduled_for;
    isCallback = pending.kind === 'snooze';
    snoozeMinutes = pending.snooze_minutes;
  } else if (latest) {
    isCallback = latest.kind === 'snooze';
    snoozeMinutes = latest.snooze_minutes;
    if (latest.status === 'dialing') state = 'dialing';
    else if (latest.status === 'completed') state = 'connected';
    else if (latest.status === 'no_answer') state = 'no_answer';
    else if (latest.status === 'busy') state = 'busy';
    else if (latest.status === 'failed') state = 'failed';
  }

  let reason: ActivityCallSummary['reason'] = null;
  if (input.callReminder && !pending && input.response !== 'in' && input.response !== 'out') {
    if (!input.callable) {
      reason = 'no_contact_consent';
    } else if (callbacksTotal >= CALLBACKS_MAX) {
      reason = 'max_callbacks';
    } else if (
      (latest?.status === 'skipped' || latest?.status === 'cancelled') &&
      (latest.error_code === 'outside_window' || latest.error_code === 'stale_window')
    ) {
      reason = 'outside_window';
    } else if (jobs.length === 0) {
      const initialAt = computeInitialCallAt(new Date(input.startsAt), input.callLeadMinutes);
      if (!initialAt) reason = 'outside_window';
    }
  }

  return {
    enabled: input.callReminder && input.callsEnabled,
    state,
    scheduledAt,
    isCallback,
    snoozeMinutes,
    callbacksUsed,
    reason,
  };
}

/* ------------------------------------------------------------------ */
/* Voice prompt helpers                                                 */
/* ------------------------------------------------------------------ */

const VOICE_LANGUAGE: Record<OllieLang, string> = {
  'en-IN': 'English',
  'hi-IN': 'Hindi',
  'bn-IN': 'Bengali',
  'gu-IN': 'Gujarati',
  'kn-IN': 'Kannada',
  'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi',
  'od-IN': 'Odia',
  'pa-IN': 'Punjabi',
  'ta-IN': 'Tamil',
  'te-IN': 'Telugu',
};

/** Ollie language code → Sarvam Voice Agent `initial_language_name` enum (English fallback). */
export function mapOllieLangToVoiceLanguage(lang: string | null | undefined): string {
  if (!lang) return 'English';
  return VOICE_LANGUAGE[lang as OllieLang] ?? 'English';
}

/** Deterministic opening line for the Elo Reminder agent (English fallback). */
export function buildOpeningLine(input: {
  userName: string;
  kind: ActivityKind;
  title: string;
  timeLabel: string;
  isCallback: boolean;
}): string {
  const name = input.userName.trim() || 'there';
  const title = input.title.trim() || 'your activity';
  if (input.isCallback) {
    return `Hi ${name}, this is Elo. You asked me to nudge you about ${title}. Two minutes is enough to keep the promise. Are you ready to start now, or should I check back later?`;
  }
  if (input.kind === 'group') {
    return `Hi ${name}, this is Elo. Your Crew is doing ${title} at ${input.timeLabel}. Can you show up, do it later, or are you not coming?`;
  }
  return `Hi ${name}, this is Elo. You planned ${title} at ${input.timeLabel}. Would you like to do it now, do it later, or not today?`;
}

/** Deterministic motivation line for a snooze callback on an individual skill activity. */
export function buildCallbackMotivation(kind: ActivityKind, twoMinAction: string | null): string {
  if (kind === 'group') {
    return 'Your Crew is keeping the plan. Showing up for two minutes still counts.';
  }
  const action = (twoMinAction ?? '').trim();
  if (action) return action;
  return 'Two minutes is enough to keep the promise. Start with the smallest next step.';
}
