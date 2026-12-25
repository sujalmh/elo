// Reminder `.ics` feed for the user's active habit plan (architecture §6.9, product-spec §8.1).
// Server-only. `buildReminderIcs` is pure (no I/O) so RFC 5545 details are unit-tested;
// `getReminderIcs` is the thin DB loader used by `app/api/reminders/ics/route.ts`.
//
// Calendar rules:
//   - Timezone is always Asia/Kolkata (fixed +05:30, no DST), so wall-clock math is exact.
//   - One VEVENT per active skill+plan; regenerated on every request, never stored.
//   - UID is stable across re-downloads for the same user + skill + days + time, so calendar
//     apps update the existing event instead of duplicating it when the reminder is re-imported.

import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/lib/domain/errors';
import { getEnv } from '@/lib/env';

export const REMINDER_TIMEZONE = 'Asia/Kolkata';
export const REMINDER_FILENAME = 'elo-reminder.ics';

const IST_OFFSET_MS = 330 * 60_000; // +05:30
const DURATION = 'PT10M';
const SUMMARY_PREFIX = 'Elo';
/** RFC 5545 weekday tokens; index matches `daysOfWeek` (0 = Sunday … 6 = Saturday). */
export const ICS_BYDAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

export interface ReminderIcsInput {
  userId: string;
  skillId: string;
  skillName: string;
  /** 0 = Sunday … 6 = Saturday (JS `Date#getDay()` order, same as `habit_plans.days_of_week`). */
  daysOfWeek: boolean[];
  minutesTarget: number;
  /** 24h "HH:MM" in Asia/Kolkata. */
  preferredTime: string;
  appUrl: string;
  now: Date;
}

export interface ReminderIcsResult {
  ics: string;
  filename: string;
}

export interface ReminderOccurrence {
  /** The next occurrence's start as a UTC instant. */
  startUtc: Date;
  /** DTSTART local value in Asia/Kolkata: YYYYMMDDTHHMMSS (no Z). */
  startLocal: string;
  /** IST calendar date of the occurrence: YYYY-MM-DD. */
  startIstDate: string;
  /** 0 = Sunday … 6 = Saturday of the occurrence. */
  weekday: number;
}

/* ------------------------------------------------------------------ */
/* Pure helpers                                                         */
/* ------------------------------------------------------------------ */

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function parsePreferredTime(preferredTime: string): { hour: number; minute: number } {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(preferredTime);
  if (!match) throw new RangeError(`Invalid preferredTime: ${preferredTime}`);
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function assertDaysOfWeek(daysOfWeek: readonly boolean[]): void {
  if (
    !Array.isArray(daysOfWeek) ||
    daysOfWeek.length !== 7 ||
    !daysOfWeek.some((day) => day === true)
  ) {
    throw new RangeError('daysOfWeek must have 7 entries with at least one scheduled day');
  }
}

/** RFC 5545 UTC date-time: YYYYMMDDTHHMMSSZ. */
export function formatIcsUtc(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/** RFC 5545 floating/local date-time: YYYYMMDDTHHMMSS. */
function formatIcsLocal(epochAsUtc: Date, hour: number, minute: number): string {
  return (
    `${epochAsUtc.getUTCFullYear()}${pad2(epochAsUtc.getUTCMonth() + 1)}${pad2(epochAsUtc.getUTCDate())}` +
    `T${pad2(hour)}${pad2(minute)}00`
  );
}

/**
 * Next occurrence of `preferredTime` (IST wall clock) on a scheduled weekday, relative to `now`:
 *   - today, if today is scheduled and the IST wall-clock time is strictly before `preferredTime`;
 *   - otherwise the next scheduled weekday (checking tomorrow … 7 days ahead, so it wraps weeks).
 * At exactly `preferredTime` the today slot counts as passed → next scheduled occurrence.
 */
export function nextReminderOccurrence(
  daysOfWeek: readonly boolean[],
  preferredTime: string,
  now: Date,
): ReminderOccurrence {
  assertDaysOfWeek(daysOfWeek);
  const { hour, minute } = parsePreferredTime(preferredTime);

  // Shift the instant by +05:30 and read UTC fields → IST wall clock.
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const todayWeekday = istNow.getUTCDay();
  const nowMsIntoDay =
    ((istNow.getUTCHours() * 60 + istNow.getUTCMinutes()) * 60 + istNow.getUTCSeconds()) * 1000 +
    istNow.getUTCMilliseconds();
  const preferredMsIntoDay = (hour * 60 + minute) * 60 * 1000;

  let offsetDays: number | null = null;
  if (daysOfWeek[todayWeekday] === true && nowMsIntoDay < preferredMsIntoDay) {
    offsetDays = 0;
  } else {
    for (let d = 1; d <= 7; d += 1) {
      if (daysOfWeek[(todayWeekday + d) % 7] === true) {
        offsetDays = d;
        break;
      }
    }
  }
  if (offsetDays === null) throw new RangeError('daysOfWeek has no scheduled day');

  // Build the IST wall-clock start as if it were UTC, then subtract the offset to get the instant.
  const startWallClock = new Date(
    Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate() + offsetDays, hour, minute, 0, 0),
  );
  const startUtc = new Date(startWallClock.getTime() - IST_OFFSET_MS);

  return {
    startUtc,
    startLocal: formatIcsLocal(startWallClock, hour, minute),
    startIstDate:
      `${startWallClock.getUTCFullYear()}-${pad2(startWallClock.getUTCMonth() + 1)}-${pad2(startWallClock.getUTCDate())}`,
    weekday: startWallClock.getUTCDay(),
  };
}

/** Escape a TEXT value per RFC 5545 §3.3.11 (backslash, newline, semicolon, comma). */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Fold a content line at `maxOctets` (default 75) UTF-8 octets per RFC 5545 §3.1.
 * Continuation lines begin with a single space (counted inside the 75-octet limit), and
 * multi-byte characters are never split across lines. The returned string may contain CRLF.
 */
export function foldIcsLine(line: string, maxOctets = 75): string {
  if (Buffer.byteLength(line, 'utf8') <= maxOctets) return line;

  const segments: string[] = [];
  let current = '';
  let currentBytes = 0;

  // `for…of` iterates Unicode code points, so an astral character is never cut in half.
  for (const char of line) {
    const charBytes = Buffer.byteLength(char, 'utf8');
    if (currentBytes + charBytes > maxOctets && current !== '') {
      segments.push(current);
      current = ' '; // continuation prefix
      currentBytes = 1;
    }
    current += char;
    currentBytes += charBytes;
  }
  if (current !== '') segments.push(current);
  return segments.join('\r\n');
}

function sanitizeUri(uri: string): string {
  // URIs are not TEXT values; just drop control characters/newlines so nothing can inject lines.
  // eslint-disable-next-line no-control-regex
  return uri.replace(/[\u0000-\u001f\u007f]/g, '');
}

/** Stable UID for a user+skill+days+time combination: first 20 hex of sha256 + "@elo". */
export function reminderUid(
  userId: string,
  skillId: string,
  daysOfWeek: readonly boolean[],
  preferredTime: string,
): string {
  const daysKey = daysOfWeek.map((day) => (day === true ? '1' : '0')).join('');
  const digest = createHash('sha256')
    .update(`${userId}|${skillId}|${daysKey}|${preferredTime}`)
    .digest('hex');
  return `${digest.slice(0, 20)}@elo`;
}

export function rruleByDay(daysOfWeek: readonly boolean[]): string {
  return ICS_BYDAY.filter((_, index) => daysOfWeek[index] === true).join(',');
}

/* ------------------------------------------------------------------ */
/* Builder                                                              */
/* ------------------------------------------------------------------ */

export function buildReminderIcs(input: ReminderIcsInput): ReminderIcsResult {
  const { userId, skillId, skillName, daysOfWeek, minutesTarget, preferredTime, appUrl, now } = input;

  assertDaysOfWeek(daysOfWeek);
  if (!Number.isInteger(minutesTarget) || minutesTarget < 1 || minutesTarget > 600) {
    throw new RangeError(`Invalid minutesTarget: ${minutesTarget}`);
  }
  if (typeof skillName !== 'string' || skillName.trim() === '') {
    throw new RangeError('skillName is required');
  }
  if (Number.isNaN(now.getTime())) throw new RangeError('now must be a valid Date');

  const occurrence = nextReminderOccurrence(daysOfWeek, preferredTime, now);
  const uid = reminderUid(userId, skillId, daysOfWeek, preferredTime);
  const baseUrl = appUrl.replace(/\/+$/, '');

  const lines = [
    'BEGIN:VCALENDAR',
    'PRODID:-//Elo//Reminder//EN',
    'VERSION:2.0',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Elo reminders',
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${formatIcsUtc(now)}`,
    `DTSTART;TZID=${REMINDER_TIMEZONE}:${occurrence.startLocal}`,
    `DURATION:${DURATION}`,
    `RRULE:FREQ=WEEKLY;BYDAY=${rruleByDay(daysOfWeek)}`,
    `SUMMARY:${escapeIcsText(`${SUMMARY_PREFIX} - ${minutesTarget} min ${skillName}`)}`,
    `URL:${sanitizeUri(`${baseUrl}/app/today`)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  const ics = lines.map((line) => foldIcsLine(line)).join('\r\n') + '\r\n';
  return { ics, filename: REMINDER_FILENAME };
}

/* ------------------------------------------------------------------ */
/* DB loader                                                            */
/* ------------------------------------------------------------------ */

interface ActiveSkillRow {
  id: string;
  name: string;
}

interface PlanRow {
  days_of_week: unknown;
  minutes_target: unknown;
  preferred_time: unknown;
}

const NO_PLAN_MESSAGE = 'Finish onboarding with a skill and practice plan before downloading a reminder.';

/**
 * Build the reminder `.ics` for a user's active skill + plan.
 * Throws `not_found` (404) when there is no active skill/plan, `internal_error` on DB failure.
 */
export async function getReminderIcs(
  userId: string,
  admin: SupabaseClient,
  now: Date = new Date(),
): Promise<ReminderIcsResult> {
  const { data: skillData, error: skillError } = await admin
    .from('skills')
    .select('id, name')
    .eq('user_id', userId)
    .eq('active', true)
    .maybeSingle();

  if (skillError) {
    console.error('[ics] active skill lookup failed', { code: skillError.code });
    throw AppError.internal('We could not build your reminder. Please try again.');
  }
  if (!skillData) throw AppError.notFound(NO_PLAN_MESSAGE);

  const skill = skillData as ActiveSkillRow;

  const { data: planData, error: planError } = await admin
    .from('habit_plans')
    .select('days_of_week, minutes_target, preferred_time')
    .eq('skill_id', skill.id)
    .maybeSingle();

  if (planError) {
    console.error('[ics] habit plan lookup failed', { code: planError.code });
    throw AppError.internal('We could not build your reminder. Please try again.');
  }
  if (!planData) throw AppError.notFound(NO_PLAN_MESSAGE);

  const plan = planData as PlanRow;
  const days = Array.isArray(plan.days_of_week)
    ? plan.days_of_week.map((day) => day === true)
    : null;
  const minutes = typeof plan.minutes_target === 'number' ? plan.minutes_target : Number(plan.minutes_target);
  const preferredTime = typeof plan.preferred_time === 'string' ? plan.preferred_time : '';

  if (
    !days ||
    days.length !== 7 ||
    !days.some(Boolean) ||
    !Number.isInteger(minutes) ||
    minutes < 1 ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(preferredTime)
  ) {
    console.error('[ics] stored plan is not usable', { reason: 'invalid_plan' });
    throw AppError.internal('Your practice plan looks incomplete. Update it in Settings and try again.');
  }

  return buildReminderIcs({
    userId,
    skillId: skill.id,
    skillName: skill.name,
    daysOfWeek: days,
    minutesTarget: minutes,
    preferredTime,
    appUrl: getEnv().appUrl,
    now,
  });
}
