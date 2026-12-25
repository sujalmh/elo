import { fallbackSkillLook } from '@/components/skills/skillTheme';
import type { HabitPlan, SkillSummary, TodayState } from '@/lib/contracts';

/** Count of scheduled days in a plan (at least 1 so weekly targets never collapse to zero). */
export function plannedDaysPerWeek(plan: HabitPlan): number {
  const scheduled = Array.isArray(plan.daysOfWeek) ? plan.daysOfWeek.filter(Boolean).length : 0;
  return Math.max(scheduled, 1);
}

/** Minutes target × scheduled days for one week. */
export function weeklyTargetForPlan(plan: HabitPlan): number {
  return Math.max(plan.minutesTarget * plannedDaysPerWeek(plan), 1);
}

/** Weekday (0 = Sunday … 6 = Saturday) of a YYYY-MM-DD Proof Day, parsed without timezone drift. */
export function weekdayOfDate(date: string): number {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return new Date().getUTCDay();
  return parsed.getUTCDay();
}

/**
 * Build a one-skill shelf view from TodayState when the server has not shipped
 * `bootstrap.skills` yet (older backend) or the list came back empty. Keeps
 * Today and the Skill shelf rendering with the selected skill's real numbers.
 */
export function synthesizeSkillSummary(today: TodayState): SkillSummary {
  const name = today.skillName?.trim() || 'Your skill';
  const look = fallbackSkillLook(name);
  const plan = today.plan;
  const minutesThisWeek = Math.max(0, today.minutesToday ?? 0);
  const hasProof = Boolean(today.proof);
  const weekMinutes = [0, 0, 0, 0, 0, 0, minutesThisWeek];

  return {
    id: today.skillId ?? 'selected-skill',
    name,
    declaredLevel: 'some',
    focusMilestone: today.focusMilestone,
    themeKey: today.skillThemeKey ?? look.themeKey,
    icon: today.skillIcon ?? look.icon,
    plan,
    isSelected: true,
    scheduledToday: today.isScheduled,
    minutesThisWeek,
    weeklyTargetMinutes: weeklyTargetForPlan(plan),
    daysThisWeek: minutesThisWeek > 0 ? 1 : 0,
    weekMinutes,
    totalMinutes: minutesThisWeek,
    totalProofs: hasProof ? 1 : 0,
    lastProofScore: today.proof?.proofScore ?? null,
    todayCheckinId: today.checkin?.id ?? null,
    todayHasProof: hasProof,
  };
}

/**
 * Guarantee at least one shelf summary: the server list when present, else a
 * synthesized summary from TodayState. Never throws on a missing skill.
 */
export function ensureSkills(skills: SkillSummary[] | undefined | null, today: TodayState): SkillSummary[] {
  if (Array.isArray(skills) && skills.length > 0) return skills;
  return [synthesizeSkillSummary(today)];
}
