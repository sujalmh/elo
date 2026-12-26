import type { OnboardingPlanInput, OnboardingProposal } from '@/lib/contracts';
import {
  DEFAULT_ONBOARDING_DAYS,
  DEFAULT_ONBOARDING_PLAN,
  MIN_DAYS,
  sanitizePlan,
} from '@/components/ollie/onboardingFallback';

/** One skill's schedule (same shape as the proposal's legacy shared plan). */
export type SkillPlan = OnboardingProposal['plan'];

export const MINUTE_STEP = 5;

/** Display order Mon → Sun; each entry maps to daysOfWeek[index] where 0 = Sunday. */
export const DAY_TOGGLES: ReadonlyArray<{ index: number; short: string; long: string }> = [
  { index: 1, short: 'Mon', long: 'Monday' },
  { index: 2, short: 'Tue', long: 'Tuesday' },
  { index: 3, short: 'Wed', long: 'Wednesday' },
  { index: 4, short: 'Thu', long: 'Thursday' },
  { index: 5, short: 'Fri', long: 'Friday' },
  { index: 6, short: 'Sat', long: 'Saturday' },
  { index: 0, short: 'Sun', long: 'Sunday' },
];

/** Stable storage key for a skill's schedule (case-insensitive name). */
export function planKey(name: string): string {
  return name.trim().toLowerCase();
}

/** URL/data-testid-safe slug for a skill name ("Public Speaking" → "public-speaking"). */
export function skillSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'skill';
}

/** Sensible starting schedule for a newly added skill: 20 min, Mon–Fri, 19:30. */
export function defaultSkillPlan(): SkillPlan {
  return {
    minutesTarget: DEFAULT_ONBOARDING_PLAN.minutesTarget,
    daysOfWeek: [...DEFAULT_ONBOARDING_DAYS],
    preferredTime: DEFAULT_ONBOARDING_PLAN.preferredTime,
  };
}

/** "19:30" → "7:30 pm", "07:00" → "7:00 am". */
export function formatTimeLabel(value: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return value;
  const hour = Number(match[1]);
  const minute = match[2];
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const ampm = hour < 12 ? 'am' : 'pm';
  return `${h12}:${minute} ${ampm}`;
}

/** "Mon–Fri", "Tue, Thu", "Every day" or "No days yet" (Mon-first display order). */
export function formatDaysLabel(daysOfWeek: boolean[]): string {
  const positions = DAY_TOGGLES.map((day, position) => ({
    day,
    position,
    selected: daysOfWeek[day.index] === true,
  })).filter((entry) => entry.selected);
  if (positions.length === 0) return 'No days yet';
  if (positions.length === 7) return 'Every day';
  const contiguous = positions.every(
    (entry, index) => index === 0 || entry.position === positions[index - 1].position + 1,
  );
  if (contiguous && positions.length >= 2) {
    return `${positions[0].day.short}–${positions[positions.length - 1].day.short}`;
  }
  return positions.map((entry) => entry.day.short).join(', ');
}

/** One calm line per skill: `Mon–Fri · 7:30 pm · 20 min`. */
export function formatScheduleSummary(plan: SkillPlan): string {
  return `${formatDaysLabel(plan.daysOfWeek)} · ${formatTimeLabel(plan.preferredTime)} · ${plan.minutesTarget} min`;
}

/** True when the plan has at least 2 practice days. */
export function hasEnoughDays(plan: SkillPlan): boolean {
  return plan.daysOfWeek.filter(Boolean).length >= MIN_DAYS;
}

/** 30-minute preferred-time options from 06:00 to 21:30, keeping an off-grid current value. */
export function buildTimeOptions(current: string): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  for (let minutes = 6 * 60; minutes <= 21 * 60 + 30; minutes += 30) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    options.push({ value, label: formatTimeLabel(value) });
  }
  if (!options.some((option) => option.value === current)) {
    options.push({ value: current, label: formatTimeLabel(current) });
    options.sort((a, b) => a.value.localeCompare(b.value));
  }
  return options;
}

/** Normalise one skill's schedule against the contract + sensible defaults. */
export function cleanSkillPlan(plan: Partial<SkillPlan> | null | undefined): SkillPlan {
  return sanitizePlan(plan, DEFAULT_ONBOARDING_PLAN);
}

/**
 * Resolve one skill's schedule: an explicit per-skill override wins; otherwise the
 * schedule negotiated with Ollie (`proposal.plan`) applies; otherwise sensible defaults.
 */
export function resolveSkillPlan(
  name: string,
  overrides: Record<string, SkillPlan>,
  proposalPlan: Partial<SkillPlan> | null | undefined,
): SkillPlan {
  return cleanSkillPlan(overrides[planKey(name)] ?? proposalPlan);
}

/** Convert a skill schedule to the onboarding complete top-level plan payload. */
export function planInputFrom(plan: SkillPlan): OnboardingPlanInput {
  const clean = cleanSkillPlan(plan);
  const input: OnboardingPlanInput = {
    daysOfWeek: clean.daysOfWeek.map(Boolean),
    minutesTarget: clean.minutesTarget,
    preferredTime: clean.preferredTime,
  };
  const cueAfter = clean.cueAfter?.trim();
  if (cueAfter) input.cueAfter = cueAfter.slice(0, 80);
  const cuePlace = clean.cuePlace?.trim();
  if (cuePlace) input.cuePlace = cuePlace.slice(0, 80);
  return input;
}

/** Compare two schedules field by field (used to skip PATCHes when nothing differs). */
export function plansEqual(a: SkillPlan, b: SkillPlan): boolean {
  if (a.minutesTarget !== b.minutesTarget) return false;
  if (a.preferredTime !== b.preferredTime) return false;
  for (let index = 0; index < 7; index += 1) {
    if (Boolean(a.daysOfWeek[index]) !== Boolean(b.daysOfWeek[index])) return false;
  }
  if ((a.cueAfter ?? '').trim() !== (b.cueAfter ?? '').trim()) return false;
  if ((a.cuePlace ?? '').trim() !== (b.cuePlace ?? '').trim()) return false;
  return true;
}

/**
 * Warm, skill-specific if-then sentence for PATCH /api/plan (≤200 chars):
 * "If it is 7:30 pm, then I will practise 15 min Python."
 * When the plan carries a place/after cue, keep the cue phrasing instead.
 */
export function buildIfThenText(skillName: string, plan: SkillPlan): string {
  const clean = cleanSkillPlan(plan);
  const name = skillName.trim().slice(0, 60) || 'my skill';
  const minutes = clean.minutesTarget;
  const place = (clean.cuePlace ?? '').trim();
  const after = (clean.cueAfter ?? '').trim();
  let prefix: string;
  if (place || after) {
    const where = place ? `at ${place}` : 'down';
    const when = after ? ` ${after}` : '';
    prefix = `If I sit ${where}${when}, then I will practise ${minutes} min `;
  } else {
    prefix = `If it is ${formatTimeLabel(clean.preferredTime)}, then I will practise ${minutes} min `;
  }
  const suffix = '.';
  const room = Math.max(1, 200 - prefix.length - suffix.length);
  const label = name.length > room ? name.slice(0, room).trimEnd() : name;
  return `${prefix}${label}${suffix}`.slice(0, 200);
}
