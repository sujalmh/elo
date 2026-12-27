// Server-only Today / bootstrap read model (multi-skill shelf).
//
// One call assembles everything the app shell + Today screen need: profile, active Crew,
// onboarding gate, the learner's skill shelf with weekly stats, today's selected-skill
// practice/proof state, the five-day Season Trail (union schedule), recent practice
// sessions with optional photos, and the deterministic 2-minute plan.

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
  type SkillSummary,
  type StreakSummary,
  type TodayCta,
  type TodayRecentSession,
  type TodayState,
  type TwoMinPlan,
  type UncertainFlags,
} from '@/lib/contracts';
import { skillVisualFor, unionDaysOfWeek } from '@/lib/domain/skills';
import { AppError } from '@/lib/domain/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import { getCrewSummary } from '@/lib/services/crews';
import {
  buildSkillSummaries,
  getOnboardingStatus,
  getShelfSkillElos,
  type SkillWithPlan,
} from '@/lib/services/profiles';
import { signPracticePhotos } from '@/lib/services/photos';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';
import {
  addDays,
  cutoffAt,
  daysBetween,
  eventForProofDate,
  isScheduledOn,
  issueNoFor,
  proofDateFor,
  seasonClockFor,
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
  photo_path?: string | null;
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
  'id, user_id, skill_id, proof_date, mode, is_bonus, logged_minutes, log_note, photo_path, re_record_used, created_at';
const IST_OFFSET_MS = 330 * 60_000;
/** States that never use or occupy today's ranked proof slot. */
const RANKED_SLOT_FREE = ['void', 'rejected', 'failed', 'draft'] as const;
const IN_FLIGHT_STATUSES = ['uploaded', 'transcribing', 'phase_a', 'scoring'] as const;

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

function mapCheckin(row: CheckinRow, plan: HabitPlan, photoUrl: string | null): CheckinSummary {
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
    skillId: row.skill_id,
    photoUrl,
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

function byDateDescThenCreatedDesc(a: CheckinRow, b: CheckinRow): number {
  if (a.proof_date !== b.proof_date) return a.proof_date < b.proof_date ? 1 : -1;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? 1 : -1;
  return 0;
}

/** Today's proof for one check-in (void/failed rows never surface; discarded takes ignored). */
function currentProofForCheckin(todayProofs: ProofRow[], checkinId: string | null): ProofRow | null {
  if (!checkinId) return null;
  const rows = todayProofs.filter((row) => row.checkin_id === checkinId).sort(byCreatedAt);
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (row.status !== 'void' && row.status !== 'failed') return row;
  }
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (row.status === 'failed' && row.error_code !== 'discarded_take') return row;
  }
  return null;
}

function decideCta(isScheduled: boolean, checkin: CheckinRow | null, proof: ProofRow | null): TodayCta {
  const status = proof?.status ?? null;
  const isBonusCheckin = checkin?.is_bonus === true;

  if (!isScheduled) {
    // Planned rest day for the selected skill: no regular proof today; only optional Bonus practice.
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
  const focusMilestone =
    skill.focusMilestone.trim() || skill.ladder?.levels?.[0]?.canDo?.[0] || `one small step in ${skill.name}`;
  const minutes = Math.max(2, Math.min(8, plan.minutesTarget));
  const focus = focusMilestone.replace(/[\s.!?…।]+$/u, '') || focusMilestone;
  return {
    minutes,
    action: `Spend ${minutes} min on this: ${focus}. Then tell Ollie what you did.`,
    focusMilestone,
  };
}

function dayBase(date: string, anchor: string): Pick<SeasonDayState, 'day' | 'proofDate' | 'event'> {
  return {
    day: seasonDayFor(issueNoFor(anchor, date)),
    proofDate: date,
    event: eventForProofDate(anchor, date),
  };
}

/**
 * Five-day Season Trail over the union schedule of all shelf skills.
 * One ranked proof per day (across skills) still drives done/uturn/missed.
 */
function buildSeasonDays(
  proofDate: string,
  combinedDaysOfWeek: boolean[],
  allProofs: ProofRow[],
  streakState: 'active' | 'paused' | 'none',
  uTurnChargedThisSeason: boolean,
  anchor: string,
): SeasonDayState[] {
  const seasonDates = seasonProofDatesFor(anchor, proofDate);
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
  let streakStarted = false;

  for (const date of seasonDates) {
    const base = dayBase(date, anchor);
    const rows = rowsByDate.get(date) ?? [];
    const scored = rows.find((row) => row.is_bonus !== true && row.status === 'scored') ?? null;
    const provisional = rows.find((row) => row.is_bonus !== true && row.status === 'needs_witness') ?? null;
    const validRow = scored ?? provisional;
    const bonusRow = rows.find((row) => row.is_bonus === true && row.status === 'scored') ?? null;
    const technicalPending = rows.some((row) => row.status === 'failed' && row.error_code !== 'discarded_take');
    const scheduled = isScheduledOn(date, combinedDaysOfWeek);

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

function buildStreakSummary(
  allProofs: ProofRow[],
  combinedDaysOfWeek: boolean[],
  proofDate: string,
  now: Date,
  seasonNo: number,
  anchor: string,
): StreakSummary {
  const days: StreakDayInput[] = allProofs.map((row) => ({
    proofDate: row.proof_date,
    validProof: countsForStreak(row.status as ProofStatus, proofModeOf(row)),
    technicalPending: row.status === 'failed' && row.error_code !== 'discarded_take',
  }));

  const result = evaluateUserStreakState({ now, plan: { daysOfWeek: combinedDaysOfWeek }, days, anchor });
  const scheduledToday = isScheduledOn(proofDate, combinedDaysOfWeek);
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
    seasonDays: buildSeasonDays(proofDate, combinedDaysOfWeek, allProofs, result.state, uTurnCharged, anchor),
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

interface BuildTodayResult {
  today: TodayState;
  skills: SkillSummary[];
}

async function buildToday(
  userId: string,
  profile: Profile,
  selected: SkillWithPlan,
  shelf: SkillWithPlan[],
  now: Date,
  admin: SupabaseClient,
  anchor: string,
): Promise<BuildTodayResult> {
  const { skill, plan } = selected;
  const proofDate = proofDateFor(now);
  const { issueNo, seasonNo, seasonDay, event } = seasonClockFor(anchor, proofDate);
  const isScheduled = isScheduledOn(proofDate, plan.daysOfWeek);
  const cutoff = cutoffAt(proofDate);

  const [checkinsResult, proofsResult, counterResult, shelfElos] = await Promise.all([
    admin
      .from('checkins')
      .select(CHECKIN_COLUMNS)
      .eq('user_id', userId)
      .lte('proof_date', proofDate)
      .order('proof_date', { ascending: true })
      .order('created_at', { ascending: true }),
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
    // Start ratings lookup now so it overlaps with checkins/proofs.
    getShelfSkillElos(admin, userId, shelf),
  ]);

  if (checkinsResult.error) {
    console.error('[bootstrap] checkins read failed', { code: checkinsResult.error.code });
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

  const allCheckins = (checkinsResult.data as CheckinRow[] | null) ?? [];
  const allProofs = (proofsResult.data as ProofRow[] | null) ?? [];
  const summaries = await buildSkillSummaries(userId, admin, now, {
    profile,
    shelf,
    checkins: allCheckins,
    proofs: allProofs,
    catalogueIds: shelfElos.catalogueIds,
    eloByCatalogue: shelfElos.eloByCatalogue,
  });
  const todayProofs = allProofs.filter((row) => row.proof_date === proofDate);
  const todayCheckins = allCheckins.filter((row) => row.proof_date === proofDate);
  const checkinById = new Map(allCheckins.map((row) => [row.id, row]));
  const skillNameById = new Map(shelf.map((entry) => [entry.skill.id, entry.skill.name]));

  const selectedCheckin = todayCheckins.find((row) => row.skill_id === skill.id) ?? null;
  const currentProofRow = currentProofForCheckin(todayProofs, selectedCheckin?.id ?? null);

  // Today's ranked proof (one per day across all skills; bonus proofs never hold the slot).
  const activeRankedToday = todayProofs.filter(
    (row) => row.is_bonus !== true && !(RANKED_SLOT_FREE as readonly string[]).includes(row.status),
  );
  const rankedSorted = [...activeRankedToday].sort(byCreatedAt);
  const dayProofRow =
    [...rankedSorted]
      .reverse()
      .find((row) => ['scored', 'needs_witness', 'awaiting_answer'].includes(row.status)) ??
    rankedSorted.at(-1) ??
    null;
  const dayProofCheckin = dayProofRow ? checkinById.get(dayProofRow.checkin_id) ?? null : null;
  const dayProofSkillName = dayProofCheckin ? skillNameById.get(dayProofCheckin.skill_id) ?? null : null;

  const uploadsUsed = Number(
    (counterResult.data as { proof_audio_uploads?: number } | null)?.proof_audio_uploads ?? 0,
  );

  const combinedDays = unionDaysOfWeek(shelf.map((entry) => entry.plan));
  const streak = buildStreakSummary(allProofs, combinedDays, proofDate, now, seasonNo, anchor);

  /* ---- Recent sessions for the selected skill (newest first) ---- */

  const proofsByCheckin = new Map<string, ProofRow[]>();
  for (const row of allProofs) {
    const list = proofsByCheckin.get(row.checkin_id) ?? [];
    list.push(row);
    proofsByCheckin.set(row.checkin_id, list);
  }

  const recentCheckins = allCheckins
    .filter((row) => row.skill_id === skill.id)
    .sort(byDateDescThenCreatedDesc)
    .slice(0, 4);

  const photoPathsToSign: Array<string | null | undefined> = [selectedCheckin?.photo_path ?? null];
  for (const row of recentCheckins) photoPathsToSign.push(row.photo_path ?? null);
  const signedPhotos = await signPracticePhotos(admin, photoPathsToSign);

  const recentSessions: TodayRecentSession[] = recentCheckins.map((row) => {
    const rows = proofsByCheckin.get(row.id) ?? [];
    const visible = rows
      .filter((proof) => !['void', 'failed', 'draft'].includes(proof.status))
      .sort(byCreatedAt);
    const reversed = [...visible].reverse();
    const scored = reversed.find((proof) => proof.status === 'scored') ?? null;
    const needsWitness = reversed.find((proof) => proof.status === 'needs_witness') ?? null;
    const pending =
      reversed.find(
        (proof) =>
          proof.status === 'awaiting_answer' || (IN_FLIGHT_STATUSES as readonly string[]).includes(proof.status),
      ) ?? null;
    const rejected = reversed.find((proof) => proof.status === 'rejected') ?? null;
    const picked = scored ?? needsWitness ?? pending ?? rejected;
    let status: TodayRecentSession['status'] = 'practice';
    if (picked) {
      if (picked.status === 'scored') status = picked.is_bonus === true ? 'practice' : 'scored';
      else if (picked.status === 'needs_witness') status = 'needs_witness';
      else if (picked.status === 'rejected') status = 'rejected';
      else status = 'pending';
    }
    return {
      proofDate: row.proof_date,
      minutes: Number(row.logged_minutes),
      note: row.log_note,
      photoUrl: row.photo_path ? signedPhotos.get(row.photo_path) ?? null : null,
      proofId: picked?.id ?? null,
      proofScore: picked?.status === 'scored' ? numericScore(picked.performance_score) : null,
      event: eventForProofDate(anchor, row.proof_date),
      isBonus: row.is_bonus === true,
      isRescue: row.mode === 'rescue',
      status,
    };
  });

  /* ---- CTA ---- */

  let cta: TodayCta;
  if (currentProofRow) {
    cta = decideCta(isScheduled, selectedCheckin, currentProofRow);
  } else if (dayProofRow) {
    // Today's ranked slot is already used by another skill (or this log is extra practice only).
    cta = 'practice_logged';
  } else {
    cta = decideCta(isScheduled, selectedCheckin, null);
  }

  const visual = skillVisualFor(skill.name);
  const today: TodayState = {
    skillId: skill.id,
    skillName: skill.name,
    skillThemeKey: visual.themeKey,
    skillIcon: visual.icon,
    proofDate,
    issueNo,
    seasonNo,
    seasonDay,
    event,
    cutoffAt: cutoff.toISOString(),
    isScheduled,
    plan,
    fullThreshold: fullThreshold(plan.minutesTarget),
    checkin: selectedCheckin
      ? mapCheckin(
          selectedCheckin,
          plan,
          selectedCheckin.photo_path ? signedPhotos.get(selectedCheckin.photo_path) ?? null : null,
        )
      : null,
    proof: currentProofRow ? mapProofSummary(currentProofRow) : null,
    cta,
    reminderDue:
      !selectedCheckin && !dayProofRow && reminderDueFor(now, plan, isScheduled, todayProofs, cutoff),
    streak,
    twoMinPlan: buildTwoMinPlan(skill, plan),
    focusMilestone: skill.focusMilestone,
    nextEvent: eventForProofDate(anchor, addDays(proofDate, 1)),
    uploadsUsed,
    uploadsRemaining: Math.max(0, PROOF_UPLOAD_CAP - uploadsUsed),
    minutesToday: selectedCheckin ? Number(selectedCheckin.logged_minutes) : 0,
    proofAlreadySubmitted: Boolean(dayProofRow),
    dayProofId: dayProofRow?.id ?? null,
    dayProofSkillName,
    recentSessions,
  };

  return { today, skills: summaries };
}

/* ------------------------------------------------------------------ */
/* Bootstrap                                                            */
/* ------------------------------------------------------------------ */

export interface AppGate {
  profile: Profile;
  crew: CrewSummary | null;
  needsOnboarding: boolean;
}

/**
 * Lightweight gate for routes that only need to know who the user is and whether they can
 * enter the app (landing redirect, onboarding, join, Crew). Skips the heavy Today build.
 */
export async function getAppGate(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<AppGate> {
  const [onboarding, crew] = await Promise.all([
    getOnboardingStatus(userId, admin),
    getCrewSummary(userId, admin),
  ]);
  return {
    profile: onboarding.profile,
    crew,
    needsOnboarding: onboarding.needsOnboarding,
  };
}

export async function getBootstrap(
  userId: string,
  now: Date = new Date(),
  admin: SupabaseClient = createAdminClient(),
): Promise<BootstrapResponse> {
  const [onboarding, crew, creditsExhausted, anchor] = await Promise.all([
    getOnboardingStatus(userId, admin),
    getCrewSummary(userId, admin),
    isCreditsExhausted(admin, now),
    getSeasonAnchor(userId, admin),
  ]);
  const { profile, skill, plan, skills: shelf, needsOnboarding } = onboarding;

  let today: TodayState | null = null;
  let skills: SkillSummary[] = [];
  if (!needsOnboarding && skill && plan) {
    if (crew) {
      const selected = shelf.find((entry) => entry.skill.id === skill.id) ?? shelf[0] ?? { skill, plan };
      const built = await buildToday(userId, profile, selected, shelf, now, admin, anchor);
      today = built.today;
      skills = built.skills;
    } else {
      skills = await buildSkillSummaries(userId, admin, now, { profile, shelf });
    }
  }

  return {
    profile,
    crew,
    needsOnboarding,
    today,
    skills,
    creditsExhausted,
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
