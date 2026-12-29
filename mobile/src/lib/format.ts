import type { EventType, OnboardingPlanInput, PracticeLogStatus, ProofStatus } from '@/api/contracts';

export interface SkillPlan {
  minutesTarget: number;
  daysOfWeek: boolean[];
  preferredTime: string;
  cueAfter?: string;
  cuePlace?: string;
}

export const MIN_DAYS = 2;
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 120;
export const MINUTE_STEP = 5;
export const DEFAULT_DAYS_OF_WEEK: readonly boolean[] = [false, true, true, true, true, true, false];
export const DEFAULT_SKILL_PLAN: SkillPlan = {
  minutesTarget: 20,
  daysOfWeek: [...DEFAULT_DAYS_OF_WEEK],
  preferredTime: '19:30',
};

/** Display order Mon -> Sun; index maps to daysOfWeek[index] (0 = Sunday). */
export const DAY_TOGGLES: readonly { index: number; short: string; long: string }[] = [
  { index: 1, short: 'Mon', long: 'Monday' },
  { index: 2, short: 'Tue', long: 'Tuesday' },
  { index: 3, short: 'Wed', long: 'Wednesday' },
  { index: 4, short: 'Thu', long: 'Thursday' },
  { index: 5, short: 'Fri', long: 'Friday' },
  { index: 6, short: 'Sat', long: 'Saturday' },
  { index: 0, short: 'Sun', long: 'Sunday' },
];

export function cleanPlan(raw: Partial<SkillPlan> | null | undefined): SkillPlan {
  const data = raw ?? {};
  let minutesTarget = typeof data.minutesTarget === 'number' ? data.minutesTarget : DEFAULT_SKILL_PLAN.minutesTarget;
  if (!Number.isFinite(minutesTarget)) minutesTarget = DEFAULT_SKILL_PLAN.minutesTarget;
  minutesTarget = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(minutesTarget / MINUTE_STEP) * MINUTE_STEP));
  let daysOfWeek =
    Array.isArray(data.daysOfWeek) && data.daysOfWeek.length === 7
      ? data.daysOfWeek.map(Boolean)
      : [...DEFAULT_DAYS_OF_WEEK];
  if (daysOfWeek.filter(Boolean).length < MIN_DAYS) daysOfWeek = [...DEFAULT_DAYS_OF_WEEK];
  const preferredTime =
    typeof data.preferredTime === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(data.preferredTime)
      ? data.preferredTime
      : DEFAULT_SKILL_PLAN.preferredTime;
  return { minutesTarget, daysOfWeek, preferredTime, cueAfter: data.cueAfter, cuePlace: data.cuePlace };
}

export function defaultSkillPlan(): SkillPlan {
  return { ...DEFAULT_SKILL_PLAN, daysOfWeek: [...DEFAULT_DAYS_OF_WEEK] };
}

export function planInputFrom(plan: SkillPlan): OnboardingPlanInput {
  const clean = cleanPlan(plan);
  const out: OnboardingPlanInput = {
    daysOfWeek: clean.daysOfWeek.map(Boolean),
    minutesTarget: clean.minutesTarget,
    preferredTime: clean.preferredTime,
  };
  if (clean.cueAfter?.trim()) out.cueAfter = clean.cueAfter.trim().slice(0, 80);
  if (clean.cuePlace?.trim()) out.cuePlace = clean.cuePlace.trim().slice(0, 80);
  return out;
}

type Translate = (text: string) => string;

export function formatTimeLabel(value: string, t?: Translate): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return value;
  const hour = Number(match[1]);
  const minute = match[2];
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const period = hour < 12 ? 'am' : 'pm';
  return `${h12}:${minute} ${t ? t(period) : period}`;
}

export function formatDaysLabel(daysOfWeek: boolean[], t?: Translate): string {
  const tr = (text: string) => (t ? t(text) : text);
  const positions = DAY_TOGGLES.map((day, position) => ({
    day,
    position,
    selected: daysOfWeek[day.index] === true,
  })).filter((entry) => entry.selected);
  if (positions.length === 0) return tr('No days yet');
  if (positions.length === 7) return tr('Every day');
  const contiguous = positions.every((entry, index) => index === 0 || entry.position === positions[index - 1].position + 1);
  if (contiguous && positions.length >= 2) {
    return `${tr(positions[0].day.short)}–${tr(positions[positions.length - 1].day.short)}`;
  }
  return positions.map((entry) => tr(entry.day.short)).join(', ');
}

export function formatScheduleSummary(plan: SkillPlan, t?: Translate): string {
  const days = formatDaysLabel(plan.daysOfWeek, t);
  const time = formatTimeLabel(plan.preferredTime, t);
  const minutes = `${plan.minutesTarget} min`;
  return `${days} · ${time} · ${t ? t(minutes) : minutes}`;
}

export function buildTimeOptions(current: string, t?: Translate): { value: string; label: string }[] {
  const options: { value: string; label: string }[] = [];
  for (let minutes = 6 * 60; minutes <= 21 * 60 + 30; minutes += 30) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    const value = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    options.push({ value, label: formatTimeLabel(value, t) });
  }
  if (!options.some((option) => option.value === current)) {
    options.push({ value: current, label: formatTimeLabel(current, t) });
    options.sort((a, b) => a.value.localeCompare(b.value));
  }
  return options;
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

/** Compose a warm, skill-specific if-then sentence for PATCH /api/plan. */
export function buildIfThenText(skillName: string, plan: SkillPlan): string {
  const clean = cleanPlan(plan);
  const name = skillName.trim().slice(0, 60) || 'my skill';
  const place = (clean.cuePlace ?? '').trim();
  const after = (clean.cueAfter ?? '').trim();
  let prefix: string;
  if (place || after) {
    const where = place ? `at ${place}` : 'down';
    const when = after ? ` ${after}` : '';
    prefix = `If I sit ${where}${when}, then I will practise ${clean.minutesTarget} min `;
  } else {
    prefix = `If it is ${formatTimeLabel(clean.preferredTime)}, then I will practise ${clean.minutesTarget} min `;
  }
  const suffix = '.';
  const room = Math.max(1, 200 - prefix.length - suffix.length);
  const label = name.length > room ? name.slice(0, room).trimEnd() : name;
  return `${prefix}${label}${suffix}`.slice(0, 200);
}

export function proofModeFor(minutes: number, fullThreshold: number, isBonus: boolean): 'full' | 'rescue' | 'bonus' {
  if (isBonus) return 'bonus';
  return minutes < fullThreshold ? 'rescue' : 'full';
}

export function formatMinutes(total: number, t?: Translate): string {
  const tr = (text: string) => (t ? t(text) : text);
  if (total < 60) return tr(`${total} min`);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? tr(`${h} hr`) : tr(`${h} hr ${m} min`);
}

export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined) return '—';
  return Number.isInteger(score) ? score.toFixed(1) : score.toFixed(1);
}

export function formatRelativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = Date.now() - then;
  const min = Math.round(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hrs = Math.round(min / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

/** Friendly date+time in IST for activity timestamps. */
export function formatIstDateTime(iso: string): { date: string; time: string; isToday: boolean; isPast: boolean } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { date: '', time: '', isToday: false, isPast: false };
  const now = new Date();
  const dateStr = date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
  const todayStr = now.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
  const time = date.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
  return { date: dateStr, time, isToday: dateStr === todayStr, isPast: date.getTime() < now.getTime() };
}

export function formatProofDate(proofDate: string): string {
  const date = new Date(`${proofDate}T12:00:00+05:30`);
  if (Number.isNaN(date.getTime())) return proofDate;
  return date.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
}

export function eventLabel(event: EventType): string {
  const labels: Record<EventType, string> = {
    teach_it: 'Practice update',
    tricky_bit: 'Tricky bit',
    from_memory: 'From memory',
    remix: 'Try it another way',
    before_after: 'Then and now',
  };
  return labels[event] ?? event;
}

export function chatPromptFor(event: EventType): string {
  const prompts: Record<EventType, string> = {
    teach_it: 'Tell Ollie what you worked on today and one example from it.',
    tricky_bit: "Tell Ollie what still feels tricky and the fix you'll try next.",
    from_memory: 'Let Ollie quiz you on something you practised earlier.',
    remix: "Tell Ollie how today's idea works in a new situation.",
    before_after: "Tell Ollie what you can do now that you couldn't on Day 1.",
  };
  return prompts[event] ?? '';
}

export function statusLabel(status: ProofStatus): string {
  switch (status) {
    case 'scored':
      return 'Scored';
    case 'needs_witness':
      return 'Needs a Crewmate';
    case 'awaiting_answer':
      return 'Waiting for your answer';
    case 'rejected':
      return 'Take not used';
    case 'failed':
      return 'Scoring failed';
    case 'void':
      return 'Voided';
    default:
      return 'Scoring…';
  }
}

export function practiceStatusLabel(status: PracticeLogStatus): string {
  switch (status) {
    case 'scored':
      return 'Scored';
    case 'needs_witness':
      return 'Needs a Crewmate';
    case 'technical_pending':
      return 'Technical pending';
    case 'missed':
      return 'Missed';
    case 'rest':
      return 'Rest day';
    case 'pending':
      return 'Pending';
    case 'rejected':
      return 'Take not used';
    case 'void':
      return 'Voided';
    case 'logged':
      return 'Logged';
    default:
      return status;
  }
}

export function proofFailureReason(code: string | null | undefined, status: ProofStatus): string {
  const map: Record<string, string> = {
    asr_unclear: 'Ollie could not hear enough words in this take.',
    off_topic: 'This take did not answer the practice prompt for the day.',
    on_task_failed: 'This take did not answer the practice prompt for the day.',
    irrelevant: 'This take did not answer the practice prompt for the day.',
    unsafe: 'This take did not pass the safety check.',
    injection: 'This take did not pass the safety check.',
    flagged: 'A Crew-mate flagged this proof and it was voided.',
    void: 'This proof was voided after flags.',
    timeout: 'Scoring timed out before a score was ready.',
    internal_error: 'Scoring hit a snag on our side.',
    credits_exhausted: 'Service credits are exhausted right now.',
    upload_cap_reached: 'No takes are left for today.',
    audio_too_long: 'This take ran past the time limit.',
    audio_too_short: 'This take was too short to score.',
  };
  if (code && map[code]) return map[code];
  if (status === 'void') return 'This proof was voided after flags.';
  if (status === 'rejected') return 'This take did not meet the proof rules.';
  if (status === 'failed') return 'This take could not be scored.';
  return "It didn't meet the proof rules this time. You can try again on your next practice day.";
}

export function makeIdempotencyKey(): string {
  const rand = () => Math.floor(Math.random() * 0xffffffff).toString(16).padStart(8, '0');
  const time = Date.now().toString(16);
  return `${time}-${rand()}-${rand()}-${rand()}`.slice(0, 36);
}
