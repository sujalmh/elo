// Server-only Today / bootstrap read model.
//
// One call assembles everything the app shell + Today screen need: profile, active Crew,
// onboarding gate, today's check-in/proof state, the five-day Season Trail (streak), the
// next event, upload countdown and deterministic 2-minute plan. Derived values (streak,
// rescue cap, Show Up, CTA) are recomputed from raw rows on every read — never stored.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CHECK_KEYS,
  PAGES,
  PROOF_UPLOAD_CAP,
  RESCUE_SCORE_CAP,
  type BootstrapResponse,
  type CheckinSummary,
  type CheckKey,
  type CheckResult,
  type CrewSummary,
  type EventType,
  type HabitPlan,
  type Profile,
  type ProofGrid,
  type ProofMode,
  type ProofStatus,
  type ProofSummary,
  type SeasonDayState,
  type Skill,
  type StreakSummary,
  type TodayCta,
  type TodayState,
  type TwoMinPlan,
  type UncertainFlags,
} from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCrewSummary } from '@/lib/services/crews';
import { getOnboardingStatus } from '@/lib/services/profiles';
import {
  addDays,
  cutoffAt,
  daysBetween,
  eventForProofDate,
  isScheduledOn,
  issueNoFor,
  proofDateFor,
  seasonDayFor,
  seasonNoFor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import { fullThreshold, round1, showUpTile } from '@/lib/scoring/proofScore';
import { countsForStreak, evaluateUserStreakState, type StreakDayInput } from '@/lib/scoring/streak';

/* ------------------------------------------------------------------ */
/* DB rows                                                              */
/* ------------------------------------------------------------------ */

interface CheckinRow {
  id: string;
  user_id: string;
  skill_id: string;
  proof_date: string;
  mode: string;
  is_bonus: boolean;
  logged_minutes: number;
  log_note: string | null;
  re_record_used: boolean;
  created_at: string;
}

interface ProofRow {
  id: string;
  checkin_id: string;
  user_id: string;
  crew_id: string;
  issue_no: number;
  proof_date: string;
  event_type: string;
  is_baseline: boolean;
  is_bonus: boolean;
  is_rescue: boolean;
  attempt_no: number | null;
  re_record_used: boolean;
  status: string;
  error_code: string | null;
  transcript: string | null;
  performance_score: number | string | null;
  checks_json: unknown;
  grid_json: unknown;
  uncertain_json: unknown;
  created_at: string;
  scored_at: string | null;
}

const PROOF_COLUMNS =
  'id, checkin_id, user_id, crew_id, issue_no, proof_date, event_type, is_baseline, is_bonus, is_rescue, attempt_no, re_record_used, status, error_code, transcript, performance_score, checks_json, grid_json, uncertain_json, created_at, scored_at';
const CHECKIN_COLUMNS =
  'id, user_id, skill_id, proof_date, mode, is_bonus, logged_minutes, log_note, re_record_used, created_at';
const IST_OFFSET_MS = 330 * 60_000;

/* ------------------------------------------------------------------ */
/* Small mappers                                                        */
/* ------------------------------------------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toTier(value: unknown, fallback: 0 | 1 | 2 = 0): 0 | 1 | 2 {
  return value === 0 || value === 1 || value === 2 ? value : fallback;
}

function numericScore(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function proofModeOf(row: Pick<ProofRow, 'is_bonus' | 'is_rescue'>): ProofMode {
  if (row.is_bonus === true) return 'bonus';
  if (row.is_rescue === true) return 'rescue';
  return 'full';
}

function mapCheckin(row: CheckinRow, plan: HabitPlan): CheckinSummary {
  const mode: 'full' | 'rescue' = row.mode === 'rescue' ? 'rescue' : 'full';
  const showUp: 0 | 1 | 2 = row.is_bonus
    ? 0
    : (showUpTile(mode, Number(row.logged_minutes), plan.minutesTarget) as 0 | 1 | 2);
  return {
    id: row.id,
    mode,
    isBonus: row.is_bonus === true,
    loggedMinutes: Number(row.logged_minutes),
    logNote: row.log_note ?? null,
    showUp,
    createdAt: row.created_at,
  };
}

function quoteFrom(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() ? value : null;
  const record = asRecord(value);
  if (!record) return null;
  for (const key of ['quote', 'text', 'value']) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }
  return null;
}

/** Tolerant reader for the pipeline's `checks_json` + `uncertain_json` into contract CheckResult. */
function mapChecks(checksJson: unknown, uncertainJson: unknown): Record<CheckKey, CheckResult> | null {
  const checks = asRecord(checksJson);
  if (!checks) return null;
  const uncertain = asRecord(uncertainJson);
  const mapped = {} as Record<CheckKey, CheckResult>;
  for (const key of CHECK_KEYS) {
    const raw = checks[key];
    const record = asRecord(raw);
    const value = record ? toTier(record.value) : toTier(raw);
    const quote = record ? quoteFrom(record.quote ?? record.evidenceQuote ?? record.quoteText) : null;
    const uncertainFlag =
      (record && typeof record.uncertain === 'boolean' ? record.uncertain : undefined) ??
      (uncertain && typeof uncertain[key] === 'boolean' ? (uncertain[key] as boolean) : false);
    mapped[key] = { value, uncertain: uncertainFlag, quote };
  }
  return mapped;
}

function mapGrid(gridJson: unknown, checks: Record<CheckKey, CheckResult> | null): ProofGrid | null {
  const grid = asRecord(gridJson);
  if (!grid) return null;
  return {
    showUp: toTier(grid.showUp),
    evidence: toTier(grid.evidence, checks?.evidence.value ?? 0),
    explain: toTier(grid.explain, checks?.explain.value ?? 0),
    struggle: toTier(grid.struggle, checks?.struggle.value ?? 0),
    growth: toTier(grid.growth),
  };
}

function mapUncertain(
  uncertainJson: unknown,
  checks: Record<CheckKey, CheckResult> | null,
): UncertainFlags | null {
  const record = asRecord(uncertainJson);
  const flags: UncertainFlags = {};
  if (record) {
    for (const key of CHECK_KEYS) {
      if (record[key] === true) flags[key] = true;
    }
  }
  if (checks) {
    for (const key of CHECK_KEYS) {
      if (checks[key].uncertain) flags[key] = true;
    }
  }
  return Object.keys(flags).length > 0 ? flags : null;
}

export function mapProofSummary(row: ProofRow): ProofSummary {
  const mode = proofModeOf(row);
  const isRescue = row.is_rescue === true;
  const rawScore = row.status === 'scored' ? numericScore(row.performance_score) : null;
  const checks = mapChecks(row.checks_json, row.uncertain_json);
  const grid = mapGrid(row.grid_json, checks);

  let capped = false;
  if (rawScore !== null && isRescue) {
    // Stored score is already capped for Rescue; `capped` flags that the cap actually applied.
    const uncapped = checks
      ? round1((10 * (checks.evidence.value + checks.explain.value + checks.struggle.value)) / 6)
      : null;
    capped = uncapped !== null ? uncapped > RESCUE_SCORE_CAP : rawScore === RESCUE_SCORE_CAP;
  }

  return {
    id: row.id,
    proofDate: row.proof_date,
    issueNo: row.issue_no,
    event: row.event_type as EventType,
    mode,
    status: row.status as ProofStatus,
    isBaseline: row.is_baseline === true,
    isRescue,
    isBonus: row.is_bonus === true,
    proofScore: rawScore,
    capped,
    checks,
    grid,
    uncertain: mapUncertain(row.uncertain_json, checks),
    transcript: row.transcript ?? null,
    errorCode: row.error_code ?? null,
    createdAt: row.created_at,
    scoredAt: row.scored_at ?? null,
  };
}

/* ------------------------------------------------------------------ */
/* Today state pieces                                                   */
/* ------------------------------------------------------------------ */

function byCreatedAt(a: ProofRow, b: ProofRow): number {
  return a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0;
}

/**
 * Pick the proof that represents today's attempt: the latest non-void/non-failed row
 * (scored, needs_witness, awaiting_answer, rejected, in-flight or draft), else the latest
 * technical `failed` row when no live replacement exists. Discarded takes never surface.
 */
function currentProofFor(todayProofs: ProofRow[], checkinId: string | null): ProofRow | null {
  const rows = [...todayProofs].sort(byCreatedAt);
  const relevant = checkinId ? rows.filter((row) => row.checkin_id === checkinId) : rows;

  for (let i = relevant.length - 1; i >= 0; i -= 1) {
    const row = relevant[i];
    if (row.status !== 'void' && row.status !== 'failed') return row;
  }
  for (let i = relevant.length - 1; i >= 0; i -= 1) {
    const row = relevant[i];
    if (row.status === 'failed' && row.error_code !== 'discarded_take') return row;
  }
  return null;
}

function decideCta(isScheduled: boolean, checkin: CheckinRow | null, proof: ProofRow | null): TodayCta {
  const status = proof?.status ?? null;
  const isBonusCheckin = checkin?.is_bonus === true;

  if (!isScheduled) {
    // Planned rest day: no regular proof today; only optional Bonus practice.
    if (status === 'scored' && (isBonusCheckin || proof?.is_bonus === true)) return 'see_bonus_receipt';
    if (status === 'needs_witness') return 'waiting_for_crewmate';
    if (status === 'rejected') return 'retry_rejected';
    if (status === 'failed' && proof?.error_code !== 'discarded_take') return 'technical_pending';
    if (isBonusCheckin) return 'bonus_in_progress';
    if (checkin) return 'continue_checkin';
    return 'rest';
  }

  if (status === 'scored') return isBonusCheckin || proof?.is_bonus === true ? 'see_bonus_receipt' : 'see_card';
  if (status === 'needs_witness') return 'waiting_for_crewmate';
  if (status === 'awaiting_answer') return 'awaiting_answer';
  if (status === 'rejected') return 'retry_rejected';
  if (status === 'failed' && proof?.error_code !== 'discarded_take') return 'technical_pending';
  if (checkin) return isBonusCheckin ? 'bonus_in_progress' : 'continue_checkin';
  return 'start';
}

function istMinutesOfDay(now: Date): number {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

function reminderDueFor(
  now: Date,
  plan: HabitPlan,
  isScheduled: boolean,
  todayProofs: ProofRow[],
  cutoff: Date,
): boolean {
  if (!isScheduled) return false;
  if (now.getTime() >= cutoff.getTime()) return false;
  const submitted = todayProofs.some((row) => !['draft', 'failed', 'void', 'rejected'].includes(row.status));
  if (submitted) return false;
  const [hh, mm] = plan.preferredTime.split(':').map(Number);
  const preferredMinutes = (Number.isFinite(hh) ? hh : 0) * 60 + (Number.isFinite(mm) ? mm : 0);
  return istMinutesOfDay(now) >= preferredMinutes;
}

function buildTwoMinPlan(skill: Skill, plan: HabitPlan): TwoMinPlan {
  const focusMilestone = skill.focusMilestone.trim() || skill.ladder?.levels?.[0]?.canDo?.[0] || `one small step in ${skill.name}`;
  const minutes = Math.max(2, Math.min(8, plan.minutesTarget));
  const focus = focusMilestone.replace(/[\s.!?]+$/, '');
  return {
    minutes,
    action: `Spend ${minutes} min on this: ${focus}. Then record a 20-second proof.`,
    focusMilestone,
  };
}

function dayBase(date: string): Pick<SeasonDayState, 'day' | 'proofDate' | 'event'> {
  return {
    day: seasonDayFor(issueNoFor(date)),
    proofDate: date,
    event: eventForProofDate(date),
  };
}

/**
 * Five-day Season Trail adapter over the streak module: marks each day done/rest/missed/paused/
 * today/upcoming/uturn/technical_pending/bonus. U-turns mirror streak.ts (a single missed
 * scheduled day repaired by a valid proof arriving 1–2 calendar days later, once per Season).
 */
function buildSeasonDays(
  proofDate: string,
  plan: HabitPlan,
  allProofs: ProofRow[],
  streakState: 'active' | 'paused' | 'none',
  uTurnChargedThisSeason: boolean,
): SeasonDayState[] {
  const seasonDates = seasonProofDatesFor(proofDate);
  const seasonSet = new Set(seasonDates);
  const rowsByDate = new Map<string, ProofRow[]>();
  for (const row of allProofs) {
    if (!seasonSet.has(row.proof_date)) continue;
    const list = rowsByDate.get(row.proof_date) ?? [];
    list.push(row);
    rowsByDate.set(row.proof_date, list);
  }

  const days: SeasonDayState[] = [];
  let pendingMissed: string[] = [];
  let uTurnUsed = false;
  // streak.ts only charges a U-turn when a streak was already running before the missed day.
  let streakStarted = false;

  for (const date of seasonDates) {
    const base = dayBase(date);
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
        days.push({
          ...base,
          status: 'done',
          score: validRow.status === 'scored' ? numericScore(validRow.performance_score) : null,
        });
      } else {
        // Bonus practice never counts toward streak/League; it neither resolves nor adds misses.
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

  // A still-open miss pauses the streak; mark the latest unresolved missed scheduled day.
  if (streakState === 'paused' && pendingMissed.length > 0) {
    const latest = pendingMissed[pendingMissed.length - 1];
    const index = days.findIndex((entry) => entry.proofDate === latest);
    if (index >= 0) days[index] = { ...days[index], status: 'paused', score: null };
  }

  return days;
}

function buildStreakSummary(
  allProofs: ProofRow[],
  plan: HabitPlan,
  proofDate: string,
  now: Date,
  seasonNo: number,
): StreakSummary {
  const days: StreakDayInput[] = allProofs.map((row) => ({
    proofDate: row.proof_date,
    validProof: countsForStreak(row.status as ProofStatus, proofModeOf(row)),
    technicalPending: row.status === 'failed' && row.error_code !== 'discarded_take',
  }));

  const result = evaluateUserStreakState({ now, plan: { daysOfWeek: plan.daysOfWeek }, days });
  const scheduledToday = isScheduledOn(proofDate, plan.daysOfWeek);
  const todayHasValidProof = allProofs.some(
    (row) => row.proof_date === proofDate && countsForStreak(row.status as ProofStatus, proofModeOf(row)),
  );

  let state: StreakSummary['state'];
  if (result.state === 'paused') state = 'paused';
  else if (result.currentStreak === 0) state = 'new';
  else if (!scheduledToday && !todayHasValidProof) state = 'rest';
  else state = 'active';

  const uTurnCharged = result.uTurnBySeason[seasonNo] === true;
  return {
    current: result.currentStreak,
    state,
    uTurnUsed: uTurnCharged,
    uTurnAvailable: !uTurnCharged,
    comebackEarned: result.comeback === true,
    seasonDays: buildSeasonDays(proofDate, plan, allProofs, result.state, uTurnCharged),
  };
}

/** Start of the current IST calendar day (for "today's" 402 credit check). */
function startOfIstDay(now: Date): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS);
}

/**
 * True when the most recent Sarvam usage row today (IST) is a 402 / credits-exhausted failure.
 * Best-effort: missing config/table returns false so bootstrap never breaks on telemetry.
 */
async function isCreditsExhausted(admin: SupabaseClient, now: Date): Promise<boolean> {
  try {
    const { data, error } = await admin
      .from('api_usage')
      .select('http_status, status, error_code')
      .gte('created_at', startOfIstDay(now).toISOString())
      .order('created_at', { ascending: false })
      .limit(1);
    if (error || !data || data.length === 0) return false;
    const row = data[0] as { http_status?: number | string | null; status?: string | null; error_code?: string | null };
    if (Number(row.http_status) === 402 || row.status === '402') return true;
    return row.error_code === 'credits_exhausted' || row.error_code === 'insufficient_credits';
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Today                                                                */
/* ------------------------------------------------------------------ */

async function buildToday(
  userId: string,
  skill: Skill,
  plan: HabitPlan,
  now: Date,
  admin: SupabaseClient,
): Promise<TodayState> {
  const proofDate = proofDateFor(now);
  const issueNo = issueNoFor(proofDate);
  const seasonNo = seasonNoFor(issueNo);
  const seasonDay = seasonDayFor(issueNo);
  const event = eventForProofDate(proofDate);
  const isScheduled = isScheduledOn(proofDate, plan.daysOfWeek);
  const cutoff = cutoffAt(proofDate);

  const [checkinResult, proofsResult, counterResult] = await Promise.all([
    admin
      .from('checkins')
      .select(CHECKIN_COLUMNS)
      .eq('user_id', userId)
      .eq('proof_date', proofDate)
      .maybeSingle(),
    admin
      .from('proofs')
      .select(PROOF_COLUMNS)
      .eq('user_id', userId)
      .lte('proof_date', proofDate)
      .order('proof_date', { ascending: true })
      .order('created_at', { ascending: true }),
    admin
      .from('upload_counters')
      .select('proof_audio_uploads')
      .eq('user_id', userId)
      .eq('proof_date', proofDate)
      .maybeSingle(),
  ]);

  if (checkinResult.error) {
    console.error('[bootstrap] today checkin read failed', { code: checkinResult.error.code });
    throw AppError.internal('We could not load today. Please try again.');
  }
  if (proofsResult.error) {
    console.error('[bootstrap] proofs read failed', { code: proofsResult.error.code });
    throw AppError.internal('We could not load today. Please try again.');
  }
  if (counterResult.error) {
    console.error('[bootstrap] upload counter read failed', { code: counterResult.error.code });
    throw AppError.internal('We could not load today. Please try again.');
  }

  const checkinRow = (checkinResult.data as CheckinRow | null) ?? null;
  const allProofs = (proofsResult.data as ProofRow[] | null) ?? [];
  const todayProofs = allProofs.filter((row) => row.proof_date === proofDate);
  const currentProofRow = currentProofFor(todayProofs, checkinRow?.id ?? null);
  const uploadsUsed = Number(
    (counterResult.data as { proof_audio_uploads?: number } | null)?.proof_audio_uploads ?? 0,
  );

  const streak = buildStreakSummary(allProofs, plan, proofDate, now, seasonNo);

  return {
    proofDate,
    issueNo,
    seasonNo,
    seasonDay,
    event,
    cutoffAt: cutoff.toISOString(),
    isScheduled,
    plan,
    fullThreshold: fullThreshold(plan.minutesTarget),
    checkin: checkinRow ? mapCheckin(checkinRow, plan) : null,
    proof: currentProofRow ? mapProofSummary(currentProofRow) : null,
    cta: decideCta(isScheduled, checkinRow, currentProofRow),
    reminderDue: reminderDueFor(now, plan, isScheduled, todayProofs, cutoff),
    streak,
    twoMinPlan: buildTwoMinPlan(skill, plan),
    focusMilestone: skill.focusMilestone,
    nextEvent: eventForProofDate(addDays(proofDate, 1)),
    uploadsUsed,
    uploadsRemaining: Math.max(0, PROOF_UPLOAD_CAP - uploadsUsed),
  };
}

/* ------------------------------------------------------------------ */
/* Bootstrap                                                            */
/* ------------------------------------------------------------------ */

export async function getBootstrap(
  userId: string,
  now: Date = new Date(),
  admin: SupabaseClient = createAdminClient(),
): Promise<BootstrapResponse> {
  const { profile, skill, plan, needsOnboarding } = await getOnboardingStatus(userId, admin);
  const crew = await getCrewSummary(userId, admin);

  const today =
    crew && !needsOnboarding && skill && plan ? await buildToday(userId, skill, plan, now, admin) : null;

  return {
    profile,
    crew,
    needsOnboarding,
    today,
    creditsExhausted: await isCreditsExhausted(admin, now),
  };
}

export interface SignedInState {
  profile: Profile;
  crew: CrewSummary | null;
  needsOnboarding: boolean;
  nextPath: string;
}

/** Shared signed-in payload for signup/login: next stop is onboarding until Crew + onboarding are done. */
export async function getSignedInState(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<SignedInState> {
  const { profile, needsOnboarding } = await getOnboardingStatus(userId, admin);
  const crew = await getCrewSummary(userId, admin);
  return {
    profile,
    crew,
    needsOnboarding,
    nextPath: !crew || needsOnboarding ? PAGES.onboarding : PAGES.today,
  };
}
