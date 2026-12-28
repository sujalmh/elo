import type { SkillSummary } from '../api/contracts';

const DAY_MS = 24 * 60 * 60 * 1000;

export type WeekDayState = 'done' | 'missed' | 'today-done' | 'today' | 'rest' | 'upcoming';

export interface WeekStatusCell {
  /** 0 = Monday ... 6 = Sunday (calendar week containing proofDate). */
  dayIndex: number;
  /** UTC midnight for this calendar day. */
  dateMs: number;
  /** 0 = Sunday ... 6 = Saturday (matches plan.daysOfWeek). */
  weekday: number;
  scheduled: boolean;
  minutes: number;
  state: WeekDayState;
}

export type WeekStatusSkill = Pick<
  SkillSummary,
  'plan' | 'weekMinutes' | 'todayCheckinId' | 'todayHasProof'
>;

/** Parses a YYYY-MM-DD proof date to UTC midnight (null when malformed). */
export function parseProofDateUtcMs(value: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(ms)) return null;
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

/**
 * Builds the Monday→Sunday week strip for the calendar week containing `proofDate`.
 * Pure UTC math on YYYY-MM-DD strings so there is no local-TZ drift.
 * weekMinutes holds 7 day totals oldest→newest where index 6 = proofDate.
 */
export function weekStatusCells(
  skill: WeekStatusSkill,
  proofDate: string | null | undefined,
): WeekStatusCell[] {
  const parsed = parseProofDateUtcMs(proofDate);
  let proofMs = parsed;
  if (proofMs == null) {
    const now = new Date();
    proofMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  }
  const proofWeekday = new Date(proofMs).getUTCDay();
  const daysSinceMonday = (proofWeekday + 6) % 7;
  const mondayMs = proofMs - daysSinceMonday * DAY_MS;
  const scheduledDays = skill.plan?.daysOfWeek ?? [];
  const weekMinutes = skill.weekMinutes ?? [];

  const cells: WeekStatusCell[] = [];
  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    const dateMs = mondayMs + dayIndex * DAY_MS;
    const weekday = new Date(dateMs).getUTCDay();
    const scheduled = scheduledDays[weekday] === true;
    const daysBack = Math.round((proofMs - dateMs) / DAY_MS);
    const rawMinutes = daysBack >= 0 && daysBack <= 6 ? Number(weekMinutes[6 - daysBack] ?? 0) : 0;
    const minutes = Number.isFinite(rawMinutes) ? Math.max(0, rawMinutes) : 0;

    let state: WeekDayState;
    if (dateMs === proofMs) {
      const doneToday = minutes > 0 || Boolean(skill.todayCheckinId) || Boolean(skill.todayHasProof);
      state = doneToday ? 'today-done' : scheduled ? 'today' : 'rest';
    } else if (dateMs < proofMs) {
      if (minutes > 0) state = 'done';
      else if (scheduled) state = 'missed';
      else state = 'rest';
    } else {
      state = scheduled ? 'upcoming' : 'rest';
    }

    cells.push({ dayIndex, dateMs, weekday, scheduled, minutes, state });
  }
  return cells;
}
