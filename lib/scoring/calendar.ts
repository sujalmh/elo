// IST Proof Day calendar (fixed +05:30, no DST, no date libraries).
// A Proof Day D runs 04:00:00 IST on D through 03:59:59 IST on D+1.
// Weekdays follow `habit_plans.days_of_week`: 0 = Sunday … 6 = Saturday (JS Date#getDay order).

import { EVENTS, ISSUE_ONE_DATE, SEASON_LENGTH, type DayOfWeek, type EventType } from '@/lib/domain/types';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const IST_OFFSET_MS = 330 * 60_000; // Asia/Kolkata is fixed +05:30
const PROOF_DAY_START_MS = 4 * HOUR_MS; // 04:00 IST

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** UTC-midnight epoch millis for a YYYY-MM-DD Proof Date. */
function dateEpoch(proofDate: string): number {
  const match = DATE_PATTERN.exec(proofDate);
  if (!match) throw new RangeError(`Invalid proof date: ${proofDate}`);
  const [, y, m, d] = match;
  return Date.UTC(Number(y), Number(m) - 1, Number(d));
}

function formatEpoch(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10);
}

/** Calendar-day arithmetic on a Proof Date (DST-free). */
export function addDays(proofDate: string, days: number): string {
  return formatEpoch(dateEpoch(proofDate) + days * DAY_MS);
}

/** Whole calendar days from `from` to `to` (can be negative). */
export function daysBetween(from: string, to: string): number {
  return Math.round((dateEpoch(to) - dateEpoch(from)) / DAY_MS);
}

/** 04:00:00 IST on Proof Date D as a UTC instant. */
export function proofDayStartAt(proofDate: string): Date {
  return new Date(dateEpoch(proofDate) + PROOF_DAY_START_MS - IST_OFFSET_MS);
}

/** 04:00:00 IST on D+1: the instant Proof Day D closes. */
export function cutoffAt(proofDate: string): Date {
  return proofDayStartAt(addDays(proofDate, 1));
}

/** Proof Day that `now` belongs to: the IST calendar date of (now − 4h). */
export function proofDateFor(now: Date): string {
  return formatEpoch(now.getTime() + IST_OFFSET_MS - PROOF_DAY_START_MS);
}

/** True from 04:00:00 IST on D+1 onward (so 03:59:59 IST on D+1 is still open). */
export function isProofDateClosed(proofDate: string, now: Date): boolean {
  return now.getTime() >= cutoffAt(proofDate).getTime();
}

/** Issue #1 = 2026-12-25, incrementing by one per Proof Day. */
export function issueNoFor(proofDate: string): number {
  return daysBetween(ISSUE_ONE_DATE, proofDate) + 1;
}

export function issueDateFor(issueNo: number): string {
  return addDays(ISSUE_ONE_DATE, issueNo - 1);
}

/** Season = 5 consecutive Issues; Season 1 = Issues 1–5. */
export function seasonNoFor(issueNo: number): number {
  return Math.floor((issueNo - 1) / SEASON_LENGTH) + 1;
}

/** Day index 1–5 inside the Issue's Season. */
export function seasonDayFor(issueNo: number): 1 | 2 | 3 | 4 | 5 {
  return ((((issueNo - 1) % SEASON_LENGTH) + 1) as 1 | 2 | 3 | 4 | 5);
}

/** Season day → event: 1 Teach It, 2 Tricky Bit, 3 From Memory, 4 Remix, 5 Before & After. */
export function eventForIssueNo(issueNo: number): EventType {
  return EVENTS[seasonDayFor(issueNo) - 1];
}

export function eventForProofDate(proofDate: string): EventType {
  return eventForIssueNo(issueNoFor(proofDate));
}

/** The five Proof Dates of the Season containing `proofDate`, in order. */
export function seasonProofDatesFor(proofDate: string): string[] {
  const seasonNo = seasonNoFor(issueNoFor(proofDate));
  const firstIssue = (seasonNo - 1) * SEASON_LENGTH + 1;
  const firstDate = issueDateFor(firstIssue);
  return Array.from({ length: SEASON_LENGTH }, (_, i) => addDays(firstDate, i));
}

/** 0 = Sunday … 6 = Saturday, matching `days_of_week[weekday]`. */
export function dayOfWeekFor(proofDate: string): DayOfWeek {
  return new Date(dateEpoch(proofDate)).getUTCDay() as DayOfWeek;
}

/** Whether the plan schedules practice on that Proof Date's weekday. */
export function isScheduledOn(proofDate: string, daysOfWeek: readonly boolean[]): boolean {
  return daysOfWeek[dayOfWeekFor(proofDate)] === true;
}
