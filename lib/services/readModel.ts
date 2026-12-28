// Shared DB-row → contract read helpers for the overview/social services (server-only).
// Pure mapping + tiny derivations; no writes.

import {
  CHECK_KEYS,
  RESCUE_SCORE_CAP,
  type CheckKey,
  type CheckResult,
  type EventType,
  type HabitPlan,
  type ProofGrid,
  type ProofMode,
  type ProofStatus,
  type ProofSummary,
  type ReceiptFeedback,
  type SeasonDayState,
  type StreakSummary,
  type Tile,
  type UncertainFlags,
} from '@/lib/contracts';
import { round1, showUpTile } from '@/lib/scoring/proofScore';
import { deriveGrowthTiles, type GrowthTileResult } from '@/lib/scoring/growth';
import {
  DEFAULT_SEASON_ANCHOR,
  addDays,
  daysBetween,
  eventForProofDate,
  isScheduledOn,
  issueNoFor,
  proofDateFor,
  seasonDayFor,
  seasonNoFor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import { countsForStreak, evaluateUserStreakState, type StreakDayInput } from '@/lib/scoring/streak';

export interface ProofRow {
  id: string;
  checkin_id: string;
  user_id: string;
  crew_id: string;
  issue_no: number;
  proof_date: string;
  event_type: EventType;
  is_baseline: boolean;
  is_bonus: boolean;
  is_rescue: boolean;
  status: ProofStatus;
  error_code: string | null;
  audio_path: string | null;
  audio_seconds: number | string | null;
  transcript: string | null;
  source_proof_ids: string[] | null;
  question_audio_path: string | null;
  question_text: string | null;
  answer_audio_path: string | null;
  answer_transcript: string | null;
  phase_a_json: unknown;
  quotes_json: unknown;
  prism_json: unknown;
  performance_score: number | string | null;
  checks_json: unknown;
  grid_json: unknown;
  uncertain_json: unknown;
  feedback_json: unknown;
  share_quotes_json: unknown;
  vouched_by: string | null;
  flag_count: number;
  created_at: string;
  scored_at: string | null;
}

export interface CheckinRow {
  id: string;
  user_id: string;
  skill_id: string;
  proof_date: string;
  mode: 'full' | 'rescue';
  is_bonus: boolean;
  logged_minutes: number;
  log_note: string | null;
  photo_path: string | null;
  created_at: string;
}

export const PROOF_COLUMNS =
  'id, checkin_id, user_id, crew_id, issue_no, proof_date, event_type, is_baseline, is_bonus, is_rescue, status, error_code, audio_path, audio_seconds, transcript, question_audio_path, question_text, answer_audio_path, answer_transcript, phase_a_json, quotes_json, prism_json, performance_score, checks_json, grid_json, uncertain_json, feedback_json, share_quotes_json, vouched_by, flag_count, created_at, scored_at, source_proof_ids';

export const CHECKIN_COLUMNS =
  'id, user_id, skill_id, proof_date, mode, is_bonus, logged_minutes, log_note, photo_path, created_at';

export const SUBMITTED_EXCLUDED: readonly ProofStatus[] = ['draft', 'failed', 'void', 'rejected'];

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function toTier(value: unknown, fallback: Tile = 0): Tile {
  return value === 0 || value === 1 || value === 2 ? value : fallback;
}

export function toTierOrNull(value: unknown): Tile | null {
  return value === 0 || value === 1 || value === 2 ? value : null;
}

export function numeric(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function proofModeOf(row: Pick<ProofRow, 'is_bonus' | 'is_rescue'>, checkin?: Pick<CheckinRow, 'is_bonus' | 'mode'> | null): ProofMode {
  if (row.is_bonus === true || checkin?.is_bonus === true) return 'bonus';
  if (row.is_rescue === true || checkin?.mode === 'rescue') return 'rescue';
  return 'full';
}

export function quoteFrom(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() ? value : null;
  const record = asRecord(value);
  if (!record) return null;
  for (const key of ['quote', 'text', 'value']) {
    const candidate = record[key];
    if (typeof candidate === 'string' && candidate.trim()) return candidate;
  }
  return null;
}

export function mapChecksFromRow(row: Pick<ProofRow, 'checks_json' | 'uncertain_json'>): Record<CheckKey, CheckResult> | null {
  const checks = asRecord(row.checks_json);
  if (!checks) return null;
  const uncertain = asRecord(row.uncertain_json);
  const mapped = {} as Record<CheckKey, CheckResult>;
  for (const key of CHECK_KEYS) {
    const raw = checks[key];
    const record = asRecord(raw);
    const value = record ? toTier(record.value) : toTier(raw);
    const quote = record ? quoteFrom(record.quote) : null;
    const uncertainFlag =
      (record && typeof record.uncertain === 'boolean' ? record.uncertain : undefined) ??
      (uncertain && typeof uncertain[key] === 'boolean' ? (uncertain[key] as boolean) : false);
    mapped[key] = { value, uncertain: uncertainFlag, quote };
  }
  return mapped;
}

export function mapUncertainFromRow(
  row: Pick<ProofRow, 'checks_json' | 'uncertain_json'>,
  checks: Record<CheckKey, CheckResult> | null,
): UncertainFlags | null {
  const record = asRecord(row.uncertain_json);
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

/** Derived Growth tiles for a member's Season proofs, keyed by proof id (never stored). */
export function growthTilesForProofs(proofs: readonly ProofRow[]): Map<string, GrowthTileResult> {
  const ordered = [...proofs].sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
  const results = deriveGrowthTiles(
    ordered.map((row) => ({
      id: row.id,
      proofDate: row.proof_date,
      sequence: Date.parse(row.created_at) || 0,
      status: row.status,
      mode: proofModeOf(row),
      score: numeric(row.performance_score) ?? 0,
    })),
  );
  return new Map(results.map((entry) => [entry.proofId, entry]));
}

export function checksTuple(checks: Record<CheckKey, CheckResult> | null): [Tile, Tile, Tile] {
  return [checks?.evidence.value ?? 0, checks?.explain.value ?? 0, checks?.struggle.value ?? 0];
}

/**
 * Full five-tile ProofGrid: Show Up derived from checkin/plan when absent, check
 * values from resolved checks, Growth ALWAYS from the derived Growth tile overlay.
 */
export function buildProofGrid(
  row: Pick<ProofRow, 'grid_json' | 'is_bonus' | 'is_rescue' | 'performance_score'>,
  checkin: Pick<CheckinRow, 'mode' | 'is_bonus' | 'logged_minutes'> | null,
  plan: Pick<HabitPlan, 'minutesTarget'> | null,
  checks: Record<CheckKey, CheckResult> | null,
  growth: GrowthTileResult | undefined,
): ProofGrid | null {
  const stored = asRecord(row.grid_json);
  const mode = proofModeOf(row, checkin);
  if (!stored && !checks && !checkin) return null;

  let showUp: Tile;
  const storedShowUp = stored ? toTierOrNull(stored.showUp) : null;
  if (storedShowUp !== null) {
    showUp = storedShowUp;
  } else if (mode === 'bonus') {
    showUp = 0;
  } else if (checkin && plan) {
    showUp = showUpTile(mode === 'rescue' ? 'rescue' : 'full', Number(checkin.logged_minutes), plan.minutesTarget);
  } else {
    showUp = 0;
  }

  const storedTier = (key: string): Tile | null => (stored ? toTierOrNull(stored[key]) : null);
  return {
    showUp,
    evidence: storedTier('evidence') ?? checks?.evidence.value ?? 0,
    explain: storedTier('explain') ?? checks?.explain.value ?? 0,
    struggle: storedTier('struggle') ?? checks?.struggle.value ?? 0,
    growth: growth ? growth.growthTile : (storedTier('growth') ?? 0),
  };
}

export function isRescueCapped(
  mode: ProofMode,
  checks: Record<CheckKey, CheckResult> | null,
  proofScore: number | null,
): boolean {
  if (mode !== 'rescue') return false;
  if (checks) {
    const raw = round1((10 * (checks.evidence.value + checks.explain.value + checks.struggle.value)) / 6);
    return raw > RESCUE_SCORE_CAP;
  }
  return proofScore === RESCUE_SCORE_CAP;
}

export function mapProofSummary(
  row: ProofRow,
  checkin: Pick<CheckinRow, 'mode' | 'is_bonus' | 'logged_minutes'> | null,
  plan: Pick<HabitPlan, 'minutesTarget'> | null,
  growth: GrowthTileResult | undefined,
): ProofSummary {
  const mode = proofModeOf(row, checkin);
  const isRescue = mode === 'rescue';
  const isBonus = mode === 'bonus';
  const scored = row.status === 'scored';
  const proofScore = scored ? numeric(row.performance_score) : null;
  const checks = mapChecksFromRow(row);
  const storedGrid = asRecord(row.grid_json);
  const grid = scored || storedGrid ? buildProofGrid(row, checkin, plan, checks, growth) : null;
  return {
    id: row.id,
    proofDate: row.proof_date,
    issueNo: row.issue_no,
    event: row.event_type,
    mode,
    status: row.status,
    isBaseline: row.is_baseline === true,
    isRescue,
    isBonus,
    proofScore,
    capped: isRescueCapped(mode, checks, proofScore),
    checks: scored || checks ? checks : null,
    grid,
    uncertain: mapUncertainFromRow(row, checks),
    transcript: row.transcript ?? null,
    errorCode: row.error_code ?? null,
    createdAt: row.created_at,
    scoredAt: row.scored_at ?? null,
  };
}

export function mapFeedbackFromRow(row: Pick<ProofRow, 'feedback_json'>): ReceiptFeedback | null {
  const record = asRecord(row.feedback_json);
  if (!record) return null;
  const perCheckRaw = asRecord(record.perCheck);
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  return {
    ollieLine: text(record.ollieLine),
    perCheck: {
      evidence: text(perCheckRaw?.evidence),
      explain: text(perCheckRaw?.explain),
      struggle: text(perCheckRaw?.struggle),
    },
    beforeAfterNote:
      typeof record.beforeAfterNote === 'string' && record.beforeAfterNote.trim()
        ? record.beforeAfterNote
        : null,
  };
}

/** Deterministic fallback feedback when a scored proof has no stored feedback_json. */
export function fallbackFeedback(checks: Record<CheckKey, CheckResult> | null): ReceiptFeedback {
  const value = (key: CheckKey): Tile => checks?.[key].value ?? 0;
  const line = (key: CheckKey): string => {
    const v = value(key);
    if (key === 'evidence') {
      return v === 2
        ? 'Concrete example from today’s practice.'
        : v === 1
          ? 'One concrete detail from today’s practice.'
          : 'Name one concrete detail from today’s practice next time.';
    }
    if (key === 'explain') {
      return v === 2
        ? 'Clear reasoning in your own words.'
        : v === 1
          ? 'Partial reasoning. Add the why next time.'
          : 'Answer the question with a reason next time.';
    }
    return v === 2
      ? 'Specific limit named with what to try.'
      : v === 1
        ? 'Difficulty named. Add what you tried next.'
        : 'Name one current limit and a fix to try next time.';
  };
  return {
    ollieLine: 'Small and honest practice counts. Come back tomorrow for the next Proof.',
    perCheck: { evidence: line('evidence'), explain: line('explain'), struggle: line('struggle') },
    beforeAfterNote: null,
  };
}

export function shareQuoteCandidates(row: Pick<ProofRow, 'share_quotes_json' | 'quotes_json'>, checks?: Record<CheckKey, CheckResult> | null): string[] {
  const out: string[] = [];
  const add = (value: unknown): void => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (!trimmed || out.includes(trimmed) || out.length >= 3) return;
    out.push(trimmed);
  };
  if (Array.isArray(row.share_quotes_json)) {
    for (const value of row.share_quotes_json) add(value);
  }
  const quotes = asRecord(row.quotes_json);
  if (quotes) {
    add(quotes.evidence);
    add(quotes.struggle);
    if (Array.isArray(quotes.share_quotes)) for (const value of quotes.share_quotes) add(value);
  }
  if (checks) {
    add(checks.evidence.quote);
    add(checks.struggle.quote);
  }
  return out.slice(0, 3);
}

export function bestQuote(
  row: Pick<ProofRow, 'share_quotes_json' | 'quotes_json'>,
  checks?: Record<CheckKey, CheckResult> | null,
): string | null {
  return shareQuoteCandidates(row, checks)[0] ?? null;
}

/* ------------------------------------------------------------------ */
/* Streak summary adapter (same rules as lib/services/bootstrap.ts)     */
/* ------------------------------------------------------------------ */

const IST_OFFSET_MS = 330 * 60_000;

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
        days.push({ ...base, status: 'done', score: validRow.status === 'scored' ? numeric(validRow.performance_score) : null });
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

/** Full StreakSummary as of `now` for the Season containing today's Proof Day. */
export function buildStreakSummary(
  allProofs: ProofRow[],
  plan: HabitPlan,
  now: Date = new Date(),
  anchor: string = DEFAULT_SEASON_ANCHOR,
): StreakSummary {
  const proofDate = proofDateFor(now);
  const seasonNo = seasonNoFor(issueNoFor(anchor, proofDate));
  const days: StreakDayInput[] = allProofs.map((row) => ({
    proofDate: row.proof_date,
    validProof: countsForStreak(row.status, proofModeOf(row)),
    technicalPending: row.status === 'failed' && row.error_code !== 'discarded_take',
  }));
  const result = evaluateUserStreakState({ now, plan: { daysOfWeek: plan.daysOfWeek }, days, anchor });
  const scheduledToday = isScheduledOn(proofDate, plan.daysOfWeek);
  const todayHasValid = allProofs.some(
    (row) => row.proof_date === proofDate && countsForStreak(row.status, proofModeOf(row)),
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

/** Previous calendar day (kept local so callers do not import scoring calendar directly). */
export function previousDate(date: string): string {
  return addDays(date, -1);
}
