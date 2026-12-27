import type {
  SkillOverviewResponse,
  SkillStats,
  SkillSummary,
  SkillWeekDay,
  SkillWeeklySummary,
  TodayState,
} from '@/lib/contracts';
import { weeklyTargetForPlan, weekdayOfDate } from './synthesizeSkill';

/** Short weekday names indexed 0 = Sunday … 6 = Saturday. */
export const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
/** Single-letter weekday marks, oldest-first week strips use these under each bar. */
export const DAY_INITIAL = ['S', 'M', 'T', 'W', 'T', 'F', 'S'] as const;
/** Monday-first display order; stored plan arrays stay 0 = Sunday. */
export const DAY_ORDER_MONDAY_FIRST = [1, 2, 3, 4, 5, 6, 0] as const;

/** Weekday for an index in the 7-day strip (index 0 = six days ago, index 6 = today). */
export function weekdayForWeekIndex(todayDate: string, index: number): number {
  const todayWeekday = weekdayOfDate(todayDate);
  return (((todayWeekday - (6 - index)) % 7) + 7) % 7;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** Friendly Proof Day label, e.g. "Sat 26 Dec". */
export function formatProofDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  const weekday = DAY_SHORT[parsed.getUTCDay()] ?? '';
  const month = MONTH_SHORT[parsed.getUTCMonth()] ?? '';
  return `${weekday} ${parsed.getUTCDate()} ${month}`.trim();
}

/** 24h "HH:MM" → "7:30 pm". Returns the input unchanged if it is not a time. */
export function formatPreferredTime(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  if (!match) return hhmm ?? '';
  const hours24 = Number(match[1]);
  const minutes = match[2];
  const suffix = hours24 >= 12 ? 'pm' : 'am';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${minutes} ${suffix}`;
}

/** YYYY-MM-DD shifted by whole days, timezone-safe for IST Proof Days. */
export function shiftProofDate(date: string, deltaDays: number): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  parsed.setUTCDate(parsed.getUTCDate() + deltaDays);
  return parsed.toISOString().slice(0, 10);
}

/** Normalise a weekMinutes array to seven non-negative numbers, oldest first (index 6 = today). */
export function normalizeWeekMinutes(weekMinutes: number[] | null | undefined): number[] {
  const source = Array.isArray(weekMinutes) ? weekMinutes.slice(-7) : [];
  while (source.length < 7) source.unshift(0);
  return source.map((value) => (Number.isFinite(value) && value > 0 ? value : 0));
}

/** Seven day rows for a skill summary when the server has no `weekly` summary yet. */
export function weeklyFromSummary(summary: SkillSummary, today: TodayState): SkillWeeklySummary {
  const weekMinutes = normalizeWeekMinutes(summary.weekMinutes);
  const days: SkillWeekDay[] = [];
  let totalMinutes = 0;
  let daysLogged = 0;

  for (let index = 0; index < 7; index += 1) {
    const minutes = weekMinutes[index] ?? 0;
    const weekday = weekdayForWeekIndex(today.proofDate, index);
    const scheduled = Boolean(summary.plan?.daysOfWeek?.[weekday]);
    totalMinutes += minutes;
    if (minutes > 0) daysLogged += 1;
    days.push({
      date: shiftProofDate(today.proofDate, index - 6),
      weekday,
      minutes,
      scheduled,
      hasProof: false,
    });
  }

  return {
    days,
    totalMinutes,
    targetMinutes: summary.weeklyTargetMinutes || weeklyTargetForPlan(summary.plan),
    daysLogged,
    latestProofScore: summary.lastProofScore ?? null,
  };
}

/** Weekly summary for the bars: server `weekly` when it has seven days, else derived from the summary. */
export function resolveWeekly(
  overview: SkillOverviewResponse,
  summary: SkillSummary | undefined,
  today: TodayState,
): SkillWeeklySummary {
  const weekly = overview.weekly;
  if (weekly && Array.isArray(weekly.days) && weekly.days.length >= 7) {
    return { ...weekly, days: weekly.days.slice(-7) };
  }
  if (weekly && Array.isArray(weekly.days) && weekly.days.length > 0 && !summary) return weekly;
  if (summary) return weeklyFromSummary(summary, today);
  return {
    days: weekly?.days ?? [],
    totalMinutes: weekly?.totalMinutes ?? 0,
    targetMinutes: weekly?.targetMinutes ?? 0,
    daysLogged: weekly?.daysLogged ?? 0,
    latestProofScore: weekly?.latestProofScore ?? null,
  };
}

function statsFromSummary(summary: SkillSummary): SkillStats {
  return {
    proofQuality: summary.lastProofScore ?? null,
    growthIndex: null,
    consistency: null,
    totalMinutes: summary.totalMinutes,
    proofsFull: summary.totalProofs,
    proofsRescue: 0,
    currentStreak: 0,
  };
}

/**
 * Make an overview match the skill the learner picked. When the backend has not
 * shipped `?skillId=` yet, it may still return the active skill's overview; in
 * that case we keep the returned ladder but swap skill/plan/weekly/stats to the
 * picked summary and drop another skill's practice log and notebook rather than
 * mislabel them.
 */
export function alignOverviewToSummary(
  overview: SkillOverviewResponse,
  summary: SkillSummary | undefined,
  today: TodayState,
): SkillOverviewResponse {
  if (!summary) return overview;
  const base = overview ?? ({} as SkillOverviewResponse);
  const baseSkill = base.skill;
  const basePlan = base.plan ?? summary.plan;
  const focusForAction =
    (summary.focusMilestone || '').replace(/[\s.!?…।]+$/u, '') || 'one small step you can show';

  if (baseSkill && baseSkill.id === summary.id) {
    return {
      ...base,
      plan: basePlan,
      elo: base.elo ?? summary.elo ?? null,
      practiceLog: Array.isArray(base.practiceLog) ? base.practiceLog : [],
      notebook: Array.isArray(base.notebook) ? base.notebook : [],
      twoMinPlan: base.twoMinPlan ?? {
        minutes: 2,
        action: `Spend two minutes on ${summary.name}: ${focusForAction}.`,
        focusMilestone: summary.focusMilestone,
      },
    };
  }

  return {
    elo: summary.elo ?? null,
    skill: {
      id: summary.id,
      name: summary.name,
      declaredLevel: summary.declaredLevel,
      ladder: baseSkill?.ladder ?? { levels: [], starterTask: '', firstWeekPlan: '', cheatSheet: ['', '', ''], source: 'template' },
      focusMilestone: summary.focusMilestone,
      active: true,
    },
    plan: summary.plan,
    stats: statsFromSummary(summary),
    weekly: weeklyFromSummary(summary, today),
    practiceLog: [],
    notebook: [],
    twoMinPlan: {
      minutes: 2,
      action: `Spend two minutes on ${summary.name}: ${focusForAction}.`,
      focusMilestone: summary.focusMilestone,
    },
  };
}
