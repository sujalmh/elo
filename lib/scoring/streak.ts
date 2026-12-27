// Lazy streak evaluation from stored proof days + a fake clock (`now`).
// No background jobs: every value is derived on read.

import type { ProofMode, ProofStatus } from '@/lib/domain/types';
import {
  addDays,
  dayOfWeekFor,
  daysBetween,
  isProofDateClosed,
  isScheduledOn,
  issueNoFor,
  proofDateFor,
  resolveSeasonAnchor,
  seasonNoFor,
} from './calendar';

/** Valid submitted proofs count for streaks: scored (full/Rescue) or provisional Needs Witness. Bonus never counts. */
export function countsForStreak(status: ProofStatus, mode: ProofMode): boolean {
  return mode !== 'bonus' && (status === 'scored' || status === 'needs_witness');
}

/* ------------------------------------------------------------------ */
/* User streak + U-turn + Comeback                                      */
/* ------------------------------------------------------------------ */

export interface UserStreakPlan {
  /** 0 = Sunday … 6 = Saturday. */
  daysOfWeek: readonly boolean[];
}

/**
 * One Proof Day row. Rows for days with anything to say (valid proof or
 * technical pending) are enough; absent/other days are days without a valid
 * proof. Duplicate dates combine: any valid proof wins over pending.
 */
export interface StreakDayInput {
  proofDate: string;
  /**
   * True when the day has a valid submitted proof: scored full/Rescue
   * (Baseline, ranked or Rescue), or needs_witness (provisional).
   * Bonus, void, rejected, failed and unscored drafts are false.
   */
  validProof: boolean;
  /** AI scoring failed after automatic retries by cutoff: neutral (never breaks, never increments). */
  technicalPending?: boolean;
}

export interface UserStreakInput {
  now: Date;
  plan: UserStreakPlan;
  days: readonly StreakDayInput[];
  /** Per-user Season anchor (Proof Date of Issue #1); defaults to the legacy anchor. */
  anchor?: string;
}

export interface UserStreakResult {
  currentStreak: number;
  /**
   * 'none'   → no completed scheduled day (streak 0)
   * 'paused' → a scheduled day since the last completion has closed without a valid proof
   * 'active' → streak intact; no closed scheduled day is missing (today may still be open)
   */
  state: 'active' | 'paused' | 'none';
  /** Whether the U-turn of the Season containing today's Proof Day has already been charged. */
  uTurnUsed: boolean;
  /** Season charged by the most recent U-turn repair, or null when no U-turn was ever used. */
  uTurnSeason: number | null;
  /** Seasons whose one U-turn has been charged. */
  uTurnBySeason: Record<number, boolean>;
  /** True when the most recent completed proof reset the streak and therefore earned Comeback. */
  comeback: boolean;
  lastCompletedDate: string | null;
}

interface UserStreakInternal {
  result: UserStreakResult;
  usedSeasons: Set<number>;
}

function seasonOf(anchor: string, proofDate: string): number {
  return seasonNoFor(issueNoFor(anchor, proofDate));
}

function evaluateUserStreak(input: UserStreakInput): UserStreakInternal {
  const today = proofDateFor(input.now);
  const anchor = resolveSeasonAnchor(input.anchor);
  const { daysOfWeek } = input.plan;

  const byDate = new Map<string, { valid: boolean; technicalPending: boolean }>();
  for (const row of input.days) {
    if (row.proofDate > today) continue; // not yet submitted as of the fake clock
    const existing = byDate.get(row.proofDate) ?? { valid: false, technicalPending: false };
    existing.valid = existing.valid || row.validProof;
    existing.technicalPending = existing.technicalPending || row.technicalPending === true;
    byDate.set(row.proofDate, existing);
  }

  // The streak begins at the first completed scheduled day; anything before it cannot matter.
  let start: string | null = null;
  for (const [date, row] of byDate) {
    if (row.valid && isScheduledOn(date, daysOfWeek) && (start === null || date < start)) start = date;
  }

  const usedSeasons = new Set<number>();
  let lastUTurnSeason: number | null = null;

  if (start === null) {
    return {
      usedSeasons,
      result: {
        currentStreak: 0,
        state: 'none',
        uTurnUsed: false,
        uTurnSeason: null,
        uTurnBySeason: {},
        comeback: false,
        lastCompletedDate: null,
      },
    };
  }

  let streak = 0;
  let comeback = false;
  let lastCompletedDate: string | null = null;
  const missedScheduledDays: string[] = [];

  for (let date = start; date <= today; date = addDays(date, 1)) {
    if (!isScheduledOn(date, daysOfWeek)) continue; // rest / unplanned weekday: neutral
    const row = byDate.get(date);

    if (row?.valid) {
      if (streak === 0) {
        // First completion ever: starts at 1, never a Comeback and never a U-turn.
        streak = 1;
        comeback = false;
      } else if (missedScheduledDays.length === 0) {
        streak += 1;
        comeback = false;
      } else if (missedScheduledDays.length === 1) {
        const missedDate = missedScheduledDays[0];
        const gap = daysBetween(missedDate, date);
        const missedSeason = seasonOf(anchor, missedDate);
        if (gap >= 1 && gap <= 2 && !usedSeasons.has(missedSeason)) {
          // U-turn: charged to the Season containing the missed day, streak continues, no Comeback.
          usedSeasons.add(missedSeason);
          lastUTurnSeason = missedSeason;
          streak += 1;
          comeback = false;
        } else {
          streak = 1;
          comeback = true;
        }
      } else {
        streak = 1;
        comeback = true;
      }
      missedScheduledDays.length = 0;
      lastCompletedDate = date;
      continue;
    }

    if (row?.technicalPending) continue; // neutral day

    if (streak > 0 && isProofDateClosed(date, input.now)) {
      missedScheduledDays.push(date);
    }
  }

  const uTurnBySeason: Record<number, boolean> = {};
  for (const season of usedSeasons) uTurnBySeason[season] = true;

  const currentSeason = seasonOf(anchor, today);
  return {
    usedSeasons,
    result: {
      currentStreak: streak,
      state: streak === 0 ? 'none' : missedScheduledDays.length > 0 ? 'paused' : 'active',
      uTurnUsed: usedSeasons.has(currentSeason),
      uTurnSeason: lastUTurnSeason,
      uTurnBySeason,
      comeback,
      lastCompletedDate,
    },
  };
}

/** Current user streak state as of `now`. */
export function evaluateUserStreakState(input: UserStreakInput): UserStreakResult {
  return evaluateUserStreak(input).result;
}

/** Whether the one U-turn of `seasonNo` has already been charged. */
export function uTurnUsedForSeason(input: UserStreakInput, seasonNo: number): boolean {
  return evaluateUserStreak(input).usedSeasons.has(seasonNo);
}

/* ------------------------------------------------------------------ */
/* Crew streak                                                          */
/* ------------------------------------------------------------------ */

export interface CrewStreakMemberInput {
  id: string;
  /** 0 = Sunday … 6 = Saturday. */
  daysOfWeek: readonly boolean[];
  /**
   * Proof Dates on which this member has a valid submitted proof that counts:
   * scored full / Rescue, or needs_witness (provisional). Bonus, void,
   * rejected and failed proofs must not be included.
   */
  validProofDates: readonly string[];
}

export interface CrewStreakInput {
  now: Date;
  members: readonly CrewStreakMemberInput[];
  /** First Proof Day to evaluate; defaults to the earliest valid proof date (else today). */
  since?: string;
}

export type CrewDayState = 'met' | 'missed' | 'neutral' | 'pending';

export interface CrewStreakDay {
  proofDate: string;
  scheduledMemberIds: string[];
  submittedMemberIds: string[];
  submittedCount: number;
  scheduledCount: number;
  /** ceil(0.6 × scheduledCount), minimum 1; 0 on an all-rest neutral day. */
  threshold: number;
  state: CrewDayState;
  /** Running Crew streak after this day. */
  streakAfter: number;
}

export interface CrewStreakResult {
  currentStreak: number;
  days: CrewStreakDay[];
}

/** Thresholds: 2→2, 3→2, 4→3, 5→3, 6→4, 7→5, 8→5; 0 scheduled → neutral (0). */
export function crewStreakThreshold(scheduledCount: number): number {
  if (scheduledCount <= 0) return 0;
  return Math.max(1, Math.ceil((6 * scheduledCount) / 10));
}

/**
 * Crew streak: consecutive Proof Days where submissions from members scheduled
 * that day reach ceil(0.6 × scheduled) (min 1). An all-rest day (scheduled = 0)
 * is neutral: streak carries, no increment or break. Any non-neutral miss
 * resets the streak to 0. Today is 'pending' until its threshold is met (it
 * cannot break the streak before its cutoff). Needs Witness counts
 * provisionally when included in `validProofDates`; Bonus never counts.
 */
export function evaluateCrewStreak(input: CrewStreakInput): CrewStreakResult {
  const today = proofDateFor(input.now);
  const validByMember = input.members.map((member) => new Set(member.validProofDates));

  let start = input.since ?? null;
  if (start === null) {
    for (const member of input.members) {
      for (const date of member.validProofDates) {
        if (date <= today && (start === null || date < start)) start = date;
      }
    }
  }
  if (start === null || start > today) return { currentStreak: 0, days: [] };

  let streak = 0;
  const days: CrewStreakDay[] = [];

  for (let date = start; date <= today; date = addDays(date, 1)) {
    const scheduledMemberIds: string[] = [];
    const submittedMemberIds: string[] = [];
    input.members.forEach((member, index) => {
      if (isScheduledOn(date, member.daysOfWeek)) {
        scheduledMemberIds.push(member.id);
        if (validByMember[index].has(date)) submittedMemberIds.push(member.id);
      }
    });

    const scheduledCount = scheduledMemberIds.length;
    const threshold = crewStreakThreshold(scheduledCount);
    let state: CrewDayState;

    if (scheduledCount === 0) {
      state = 'neutral';
    } else if (submittedMemberIds.length >= threshold) {
      state = 'met';
      streak += 1;
    } else if (date < today) {
      state = 'missed';
      streak = 0;
    } else {
      state = 'pending';
    }

    days.push({
      proofDate: date,
      scheduledMemberIds,
      submittedMemberIds,
      submittedCount: submittedMemberIds.length,
      scheduledCount,
      threshold,
      state,
      streakAfter: streak,
    });
  }

  return { currentStreak: streak, days };
}
