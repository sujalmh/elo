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

/** Legacy global anchor (2026-12-25): kept as the default for pure scoring helpers and demo data. */
export const DEFAULT_SEASON_ANCHOR = ISSUE_ONE_DATE;

/** True when `value` is a real YYYY-MM-DD calendar date. */
export function isValidProofDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_PATTERN.test(value)) return false;
  return formatEpoch(dateEpoch(value)) === value;
}

/**
 * Resolve a per-user season anchor (Proof Date of the learner's Issue #1). Missing or malformed
 * values fall back to the legacy global anchor so scoring helpers never crash.
 */
export function resolveSeasonAnchor(anchor: string | null | undefined): string {
  return isValidProofDate(anchor) ? anchor : DEFAULT_SEASON_ANCHOR;
}

/**
 * Issue number for `proofDate`. One-argument calls keep the legacy global anchor (2026-12-25);
 * pass `(anchor, proofDate)` for a learner's own Season. Dates before the anchor clamp to Issue 1.
 */
export function issueNoFor(proofDate: string): number;
export function issueNoFor(anchor: string, proofDate: string): number;
export function issueNoFor(anchorOrProofDate: string, maybeProofDate?: string): number {
  // Only treat a string second argument as the anchored form (Array#map passes a numeric index).
  const hasAnchor = typeof maybeProofDate === 'string';
  const anchor = hasAnchor ? resolveSeasonAnchor(anchorOrProofDate) : ISSUE_ONE_DATE;
  const proofDate = hasAnchor ? (maybeProofDate as string) : anchorOrProofDate;
  return Math.max(1, daysBetween(anchor, proofDate) + 1);
}

/** Calendar date of an Issue number. One argument uses the legacy anchor; `(anchor, issueNo)` uses a learner anchor. */
export function issueDateFor(issueNo: number): string;
export function issueDateFor(anchor: string, issueNo: number): string;
export function issueDateFor(anchorOrIssueNo: string | number, maybeIssueNo?: number): string {
  if (typeof anchorOrIssueNo === 'number') return addDays(ISSUE_ONE_DATE, anchorOrIssueNo - 1);
  return addDays(resolveSeasonAnchor(anchorOrIssueNo), (maybeIssueNo ?? 1) - 1);
}

/** Season = 5 consecutive Issues; Season 1 = Issues 1–5. */
export function seasonNoFor(issueNo: number): number {
  const n = Number.isFinite(issueNo) ? Math.max(1, Math.trunc(issueNo)) : 1;
  return Math.floor((n - 1) / SEASON_LENGTH) + 1;
}

/** Day index 1–5 inside the Issue's Season. */
export function seasonDayFor(issueNo: number): 1 | 2 | 3 | 4 | 5 {
  const n = Number.isFinite(issueNo) ? Math.max(1, Math.trunc(issueNo)) : 1;
  return ((((n - 1) % SEASON_LENGTH) + 1) as 1 | 2 | 3 | 4 | 5);
}

/** Season day → event: 1 Teach It, 2 Tricky Bit, 3 From Memory, 4 Remix, 5 Before & After. */
export function eventForIssueNo(issueNo: number): EventType {
  return EVENTS[seasonDayFor(issueNo) - 1];
}

/** Event for a Proof Date. One argument uses the legacy anchor; `(anchor, proofDate)` uses a learner anchor. */
export function eventForProofDate(proofDate: string): EventType;
export function eventForProofDate(anchor: string, proofDate: string): EventType;
export function eventForProofDate(anchorOrProofDate: string, maybeProofDate?: string): EventType {
  return eventForIssueNo(
    typeof maybeProofDate === 'string'
      ? issueNoFor(anchorOrProofDate, maybeProofDate)
      : issueNoFor(anchorOrProofDate),
  );
}

export interface SeasonClock {
  anchor: string;
  issueNo: number;
  seasonNo: number;
  seasonDay: 1 | 2 | 3 | 4 | 5;
  event: EventType;
}

/** Today's Issue / Season / day / event for a learner anchored at `anchor`. */
export function seasonClockFor(anchor: string | null | undefined, proofDate: string): SeasonClock {
  const resolved = resolveSeasonAnchor(anchor);
  const issueNo = issueNoFor(resolved, proofDate);
  const seasonNo = seasonNoFor(issueNo);
  const seasonDay = seasonDayFor(issueNo);
  return { anchor: resolved, issueNo, seasonNo, seasonDay, event: eventForIssueNo(issueNo) };
}

/**
 * The five Proof Dates of the Season containing `proofDate`, in order. One argument uses the legacy
 * anchor; `(anchor, proofDate)` uses a learner's own Season (Season k starts anchor + (k-1)*5).
 */
export function seasonProofDatesFor(proofDate: string): string[];
export function seasonProofDatesFor(anchor: string, proofDate: string): string[];
export function seasonProofDatesFor(anchorOrProofDate: string, maybeProofDate?: string): string[] {
  const hasAnchor = typeof maybeProofDate === 'string';
  const anchor = hasAnchor ? resolveSeasonAnchor(anchorOrProofDate) : ISSUE_ONE_DATE;
  const proofDate = hasAnchor ? (maybeProofDate as string) : anchorOrProofDate;
  const seasonNo = seasonNoFor(issueNoFor(anchor, proofDate));
  const firstDate = addDays(anchor, (seasonNo - 1) * SEASON_LENGTH);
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
