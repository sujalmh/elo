// Streak summary adapter for receipts / overview reads (server-only).
// Wraps the pure lib/scoring/streak engine with DB proof rows + habit plan.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { HabitPlan, SeasonDayState, StreakSummary } from '@/lib/contracts';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSkillsWithPlans } from '@/lib/services/profiles';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';
import { unionDaysOfWeek } from '@/lib/domain/skills';
import {
  DEFAULT_SEASON_ANCHOR,
  addDays,
  cutoffAt,
  daysBetween,
  eventForProofDate,
  isProofDateClosed,
  isScheduledOn,
  issueNoFor,
  proofDateFor,
  seasonDayFor,
  seasonNoFor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import {
  countsForStreak,
  evaluateUserStreakState,
  type StreakDayInput,
} from '@/lib/scoring/streak';

export interface StreakProofLite {
  proof_date: string;
  is_bonus: boolean;
  is_rescue: boolean;
  status: string;
  error_code: string | null;
  performance_score: number | string | null;
  created_at: string;
}

const DEFAULT_PLAN: HabitPlan = {
  id: '',
  daysOfWeek: [false, true, true, true, true, true, false],
  minutesTarget: 20,
  preferredTime: '19:00',
  ifThenText: '',
  cueAfter: '',
  cuePlace: '',
};

function modeOf(row: StreakProofLite): 'full' | 'rescue' | 'bonus' {
  if (row.is_bonus === true) return 'bonus';
  if (row.is_rescue === true) return 'rescue';
  return 'full';
}

function scoreOf(row: StreakProofLite): number | null {
  if (row.status !== 'scored') return null;
  const n = Number(row.performance_score);
  return Number.isFinite(n) ? n : null;
}

function dayBase(date: string, anchor: string): Pick<SeasonDayState, 'day' | 'proofDate' | 'event'> {
  return {
    day: seasonDayFor(issueNoFor(anchor, date)),
    proofDate: date,
    event: eventForProofDate(anchor, date),
  };
}

function buildSeasonDays(
  proofDate: string,
  plan: HabitPlan,
  allProofs: StreakProofLite[],
  streakState: 'active' | 'paused' | 'none',
  uTurnChargedThisSeason: boolean,
  anchor: string,
): SeasonDayState[] {
  const seasonDates = seasonProofDatesFor(anchor, proofDate);
  const seasonSet = new Set(seasonDates);
  const rowsByDate = new Map<string, StreakProofLite[]>();
  for (const row of allProofs) {
    if (!seasonSet.has(row.proof_date)) continue;
    const list = rowsByDate.get(row.proof_date) ?? [];
    list.push(row);
    rowsByDate.set(row.proof_date, list);
  }

  const days: SeasonDayState[] = [];
  let pendingMissed: string[] = [];
  let uTurnUsed = false;
  let streakStarted = false;

  for (const date of seasonDates) {
    const base = dayBase(date, anchor);
    const rows = rowsByDate.get(date) ?? [];
    const scored = rows.find((row) => row.is_bonus !== true && row.status === 'scored') ?? null;
    const provisional = rows.find((row) => row.is_bonus !== true && row.status === 'needs_witness') ?? null;
    const validRow = scored ?? provisional;
    const bonusRow = rows.find((row) => row.is_bonus === true && row.status === 'scored') ?? null;
    const technicalPending = rows.some((row) => row.status === 'failed' && row.error_code !== 'discarded_take');
    const scheduled = isScheduledOn(date, plan.daysOfWeek);

    if (date > proofDate) {
      days.push({ ...base, status: 'upcoming', score: null });
      continue;
    }
    if (validRow || bonusRow) {
      if (validRow) {
        if (pendingMissed.length === 1) {
          const missed = pendingMissed[0];
          const gap = daysBetween(missed, date);
          if (gap >= 1 && gap <= 2 && !uTurnUsed && (streakStarted || uTurnChargedThisSeason)) {
            const index = days.findIndex((entry) => entry.proofDate === missed);
            if (index >= 0) days[index] = { ...days[index], status: 'uturn', score: null };
            uTurnUsed = true;
          }
        }
        pendingMissed = [];
        streakStarted = true;
        days.push({ ...base, status: 'done', score: scoreOf(validRow) });
      } else {
        days.push({ ...base, status: 'bonus', score: null });
      }
      continue;
    }
    if (!scheduled) {
      days.push({ ...base, status: 'rest', score: null });
      continue;
    }
    if (technicalPending) {
      pendingMissed = [];
      days.push({ ...base, status: 'technical_pending', score: null });
      continue;
    }
    if (date === proofDate) {
      days.push({ ...base, status: 'today', score: null });
      continue;
    }
    pendingMissed.push(date);
    days.push({ ...base, status: 'missed', score: null });
  }

  if (streakState === 'paused' && pendingMissed.length > 0) {
    const latest = pendingMissed[pendingMissed.length - 1];
    const index = days.findIndex((entry) => entry.proofDate === latest);
    if (index >= 0) days[index] = { ...days[index], status: 'paused', score: null };
  }
  return days;
}

/** Pure-ish summary builder from already-loaded proof rows + plan. */
export function summarizeStreak(
  allProofs: StreakProofLite[],
  plan: HabitPlan,
  now: Date = new Date(),
  anchor: string = DEFAULT_SEASON_ANCHOR,
): StreakSummary {
  const proofDate = proofDateFor(now);
  const seasonNo = seasonNoFor(issueNoFor(anchor, proofDate));
  const days: StreakDayInput[] = allProofs.map((row) => ({
    proofDate: row.proof_date,
    validProof: countsForStreak(row.status as never, modeOf(row)),
    technicalPending: row.status === 'failed' && row.error_code !== 'discarded_take',
  }));
  const result = evaluateUserStreakState({ now, plan: { daysOfWeek: plan.daysOfWeek }, days, anchor });
  const scheduledToday = isScheduledOn(proofDate, plan.daysOfWeek);
  const todayHasValid = allProofs.some(
    (row) => row.proof_date === proofDate && countsForStreak(row.status as never, modeOf(row)),
  );

  let state: StreakSummary['state'];
  if (result.state === 'paused') state = 'paused';
  else if (result.currentStreak === 0) state = 'new';
  else if (!scheduledToday && !todayHasValid) state = 'rest';
  else state = 'active';

  const uTurnCharged = result.uTurnBySeason[seasonNo] === true;
  return {
    current: result.currentStreak,
    state,
    uTurnUsed: uTurnCharged,
    uTurnAvailable: !uTurnCharged,
    comebackEarned: result.comeback === true,
    seasonDays: buildSeasonDays(proofDate, plan, allProofs, result.state, uTurnCharged, anchor),
  };
}

/** Load the user's plan + all proof rows and return the current StreakSummary. */
export async function loadStreakSummaryForUser(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<StreakSummary> {
  // Multi-skill: user streak / Season Trail follows the union schedule of every active shelf skill.
  const shelf = await getSkillsWithPlans(userId, admin);
  const plan: HabitPlan =
    shelf.length > 0
      ? { ...shelf[0].plan, daysOfWeek: unionDaysOfWeek(shelf.map((entry) => entry.plan)) }
      : DEFAULT_PLAN;
  const anchor = await getSeasonAnchor(userId, admin);
  const { data, error } = await admin
    .from('proofs')
    .select('proof_date, is_bonus, is_rescue, status, error_code, performance_score, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (error) {
    console.error('[streakView] proofs read failed', { code: error.code });
    return summarizeStreak([], plan, now, anchor);
  }
  return summarizeStreak((data ?? []) as StreakProofLite[], plan, now, anchor);
}

/** Whether the given user has a submitted proof on proofDate (feed/audio visibility helper). */
export function isClosedProofDate(proofDate: string, now: Date = new Date()): boolean {
  return isProofDateClosed(proofDate, now);
}

export function nextProofDate(proofDate: string): string {
  return addDays(proofDate, 1);
}

export function proofCutoff(proofDate: string): Date {
  return cutoffAt(proofDate);
}
