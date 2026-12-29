// Receipt read model (product-spec §5.8, contracts ReceiptResponse).
// Server-only: loads one proof for its author and derives receipt fields on read.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CHECK_KEYS,
  PAGES,
  type CheckKey,
  type CheckResult,
  type EloCardSummary,
  type EventType,
  type NotebookStatus,
  type ProofGrid,
  type ProofMode,
  type ProofStatus,
  type ProofSummary,
  type ReceiptFeedback,
  type ReceiptResponse,
  type ShareCardPreview,
  type ShareCardResponse,
  type ShareCardWeekDay,
  type Tile,
  type UncertainFlags,
} from '@/lib/contracts';
import { buildShareCardText } from '@/lib/domain/shareCard';
import { AppError } from '@/lib/domain/errors';
import { getEnv } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { getActiveSkillAndPlan, getSkillAndPlanById } from '@/lib/services/profiles';
import { signPracticePhoto } from '@/lib/services/photos';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';
import { loadStreakSummaryForUser } from '@/lib/services/streakView';
import { loadShareWeek } from '@/lib/services/shareWeek';
import { loadEloCardSummary } from '@/lib/services/eloWeek';
import { fallbackFeedback } from '@/lib/services/feedback';
import { cutoffAt, seasonDayFor, seasonProofDatesFor } from '@/lib/scoring/calendar';
import { deriveGrowthTiles } from '@/lib/scoring/growth';
import { round1, showUpTile } from '@/lib/scoring/proofScore';
import { RESCUE_CAP as RESCUE_SCORE_CAP } from '@/lib/domain/types';

const PROOF_COLUMNS =
  'id, checkin_id, user_id, crew_id, issue_no, proof_date, event_type, is_baseline, is_bonus, is_rescue, status, error_code, audio_path, audio_seconds, transcript, transcript_lang, question_text, question_native, question_audio_path, answer_transcript, answer_audio_path, phase_a_json, quotes_json, prism_json, performance_score, checks_json, grid_json, uncertain_json, feedback_json, share_quotes_json, vouched_by, flag_count, created_at, scored_at';

const SHARE_CARD_COLUMNS =
  'id, proof_id, user_id, issue_no, proof_date, event_type, proof_score, capped, is_rescue, is_baseline, grid_json, uncertain_json, streak, card_quote, sharer_name, skill_name, beat_k, beat_of, created_at';

export interface ReceiptProofRow {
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
  transcript_lang: string | null;
  question_text: string | null;
  question_native: string | null;
  question_audio_path: string | null;
  answer_transcript: string | null;
  answer_audio_path: string | null;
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

interface CheckinLite {
  id: string;
  skill_id?: string | null;
  mode: 'full' | 'rescue';
  is_bonus: boolean;
  logged_minutes: number;
  log_note?: string | null;
  photo_path?: string | null;
}

interface ShareCardLite {
  id: string;
  proof_id: string;
  issue_no: number;
  proof_date: string;
  event_type: EventType;
  proof_score: number | string;
  capped: boolean;
  is_rescue: boolean;
  is_baseline: boolean;
  grid_json: unknown;
  uncertain_json: unknown;
  streak: number;
  card_quote: string;
  sharer_name: string;
  skill_name: string | null;
  beat_k: number | null;
  beat_of: number | null;
  created_at: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function toTier(value: unknown): Tile {
  return value === 0 || value === 1 || value === 2 ? value : 0;
}

function numeric(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function modeOf(row: Pick<ReceiptProofRow, 'is_bonus' | 'is_rescue'>, checkin: CheckinLite | null): ProofMode {
  if (row.is_bonus === true || checkin?.is_bonus === true) return 'bonus';
  if (row.is_rescue === true || checkin?.mode === 'rescue') return 'rescue';
  return 'full';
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

export function mapChecksForReceipt(
  checksJson: unknown,
  uncertainJson: unknown,
): Record<CheckKey, CheckResult> | null {
  const checks = asRecord(checksJson);
  if (!checks) return null;
  const uncertain = asRecord(uncertainJson);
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

function mapUncertain(uncertainJson: unknown, checks: Record<CheckKey, CheckResult> | null): UncertainFlags | null {
  const record = asRecord(uncertainJson);
  const flags: UncertainFlags = {};
  if (record) for (const key of CHECK_KEYS) if (record[key] === true) flags[key] = true;
  if (checks) for (const key of CHECK_KEYS) if (checks[key].uncertain) flags[key] = true;
  return Object.keys(flags).length > 0 ? flags : null;
}

function buildGrid(
  row: ReceiptProofRow,
  checkin: CheckinLite | null,
  targetMinutes: number,
  checks: Record<CheckKey, CheckResult> | null,
  growthTile: Tile,
): ProofGrid | null {
  const stored = asRecord(row.grid_json);
  if (!stored && !checks && !checkin) return null;
  const mode = modeOf(row, checkin);
  const storedTier = (key: string): Tile | null => {
    if (!stored) return null;
    const value = stored[key];
    return value === 0 || value === 1 || value === 2 ? value : null;
  };
  let showUp: Tile;
  const storedShowUp = storedTier('showUp');
  if (storedShowUp !== null) showUp = storedShowUp;
  else if (mode === 'bonus') showUp = 0;
  else if (checkin) showUp = showUpTile(mode === 'rescue' ? 'rescue' : 'full', Number(checkin.logged_minutes), targetMinutes);
  else showUp = 0;
  return {
    showUp,
    evidence: storedTier('evidence') ?? checks?.evidence.value ?? 0,
    explain: storedTier('explain') ?? checks?.explain.value ?? 0,
    struggle: storedTier('struggle') ?? checks?.struggle.value ?? 0,
    growth: growthTile,
  };
}

function isCapped(mode: ProofMode, checks: Record<CheckKey, CheckResult> | null, score: number | null): boolean {
  if (mode !== 'rescue') return false;
  if (checks) {
    const raw = round1((10 * (checks.evidence.value + checks.explain.value + checks.struggle.value)) / 6);
    return raw > RESCUE_SCORE_CAP;
  }
  return score === RESCUE_SCORE_CAP;
}

function mapFeedback(feedbackJson: unknown): ReceiptFeedback | null {
  const record = asRecord(feedbackJson);
  if (!record) return null;
  const perCheck = asRecord(record.perCheck);
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  return {
    ollieLine: text(record.ollieLine),
    perCheck: {
      evidence: text(perCheck?.evidence),
      explain: text(perCheck?.explain),
      struggle: text(perCheck?.struggle),
    },
    beforeAfterNote:
      typeof record.beforeAfterNote === 'string' && record.beforeAfterNote.trim()
        ? record.beforeAfterNote
        : null,
  };
}

function validatedCandidates(row: ReceiptProofRow, checks: Record<CheckKey, CheckResult> | null): string[] {
  const out: string[] = [];
  const add = (value: unknown): void => {
    if (typeof value !== 'string') return;
    const trimmed = value.trim();
    if (!trimmed || out.includes(trimmed) || out.length >= 3) return;
    out.push(trimmed);
  };
  if (Array.isArray(row.share_quotes_json)) for (const q of row.share_quotes_json) add(q);
  if (out.length === 0) {
    const quotes = asRecord(row.quotes_json);
    if (quotes) {
      add(quotes.evidence);
      add(quotes.struggle);
      if (Array.isArray(quotes.share_quotes)) for (const q of quotes.share_quotes) add(q);
    }
    if (checks) {
      add(checks.evidence.quote);
      add(checks.struggle.quote);
    }
  }
  return out;
}

function shareCardFromRow(
  row: ShareCardLite,
  appUrl: string,
  week?: ShareCardWeekDay[] | null,
  elo?: EloCardSummary | null,
): ShareCardResponse {
  const gridRaw = asRecord(row.grid_json);
  const grid: ProofGrid = {
    showUp: toTier(gridRaw?.showUp),
    evidence: toTier(gridRaw?.evidence),
    explain: toTier(gridRaw?.explain),
    struggle: toTier(gridRaw?.struggle),
    growth: toTier(gridRaw?.growth),
  };
  const uncertainRaw = asRecord(row.uncertain_json);
  const uncertain: UncertainFlags | null = uncertainRaw
    ? (Object.fromEntries(CHECK_KEYS.filter((k) => uncertainRaw[k] === true).map((k) => [k, true])) as UncertainFlags)
    : null;
  const beat =
    row.beat_k !== null && row.beat_of !== null ? { k: Number(row.beat_k), of: Number(row.beat_of) } : null;
  const url = `${appUrl}${PAGES.share(row.id)}`;
  const proofScore = numeric(row.proof_score) ?? 0;
  const input = {
    issueNo: Number(row.issue_no),
    event: row.event_type,
    proofScore,
    capped: row.capped === true,
    isRescue: row.is_rescue === true,
    isBaseline: row.is_baseline === true,
    skillName: row.skill_name ?? null,
    streak: Number(row.streak),
    grid,
    uncertain,
    quote: row.card_quote,
    beat,
    url,
  };
  const text = buildShareCardText(input);
  const preview: ShareCardPreview = {
    ...input,
    uncertain,
    sharerName: row.sharer_name,
    url,
    text,
    ...(week && week.length === 7 ? { week } : {}),
    ...(elo && elo.week.length === 7 ? { elo } : {}),
  };
  return { cardId: row.id, url, text, preview };
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[receipt] ${scope} failed`, { code: error?.code });
  throw AppError.internal('Could not load that receipt. Try again.');
}

/**
 * Build the ReceiptResponse for a proof owned by `userId`.
 * Growth tile and grid are derived on read from the user's ordered Season scored proofs.
 */
export async function buildReceipt(
  userId: string,
  proofId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ReceiptResponse> {
  const { data: proofData, error: proofError } = await admin
    .from('proofs')
    .select(PROOF_COLUMNS)
    .eq('id', proofId)
    .maybeSingle();
  if (proofError) dbFail('proof read', proofError);
  if (!proofData) throw AppError.notFound("Could not find that proof.");
  const row = proofData as ReceiptProofRow;
  if (row.user_id !== userId) throw AppError.notFound("Could not find that proof.");

  const { data: checkinData } = await admin
    .from('checkins')
    .select('id, skill_id, mode, is_bonus, logged_minutes, log_note, photo_path')
    .eq('id', row.checkin_id)
    .maybeSingle();
  const checkin = (checkinData as CheckinLite | null) ?? null;

  // Receipt thresholds + skill label always come from the proof's own check-in skill.
  const checkinSkill = checkin?.skill_id ? await getSkillAndPlanById(userId, checkin.skill_id, admin) : null;
  const fallback = checkinSkill ? null : await getActiveSkillAndPlan(userId, admin);
  const skill = checkinSkill?.skill ?? fallback?.skill ?? null;
  const plan = checkinSkill?.plan ?? fallback?.plan ?? null;
  const targetMinutes = plan?.minutesTarget ?? 20;
  const practicePhotoUrl = await signPracticePhoto(admin, checkin?.photo_path ?? null);

  // Season peers for derived Growth (the learner's own Season window).
  const seasonDates = seasonProofDatesFor(await getSeasonAnchor(userId, admin), row.proof_date);
  const { data: seasonProofsData } = await admin
    .from('proofs')
    .select('id, proof_date, is_bonus, is_rescue, status, performance_score, created_at')
    .eq('user_id', userId)
    .gte('proof_date', seasonDates[0])
    .lte('proof_date', seasonDates[seasonDates.length - 1]);
  const growth = deriveGrowthTiles(
    ((seasonProofsData ?? []) as {
      id: string;
      proof_date: string;
      is_bonus: boolean;
      is_rescue: boolean;
      status: ProofStatus;
      performance_score: number | string | null;
      created_at: string;
    }[])
      .slice()
      .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0))
      .map((p) => ({
        id: p.id,
        proofDate: p.proof_date,
        sequence: Date.parse(p.created_at) || 0,
        status: p.status,
        mode: p.is_bonus ? ('bonus' as const) : p.is_rescue ? ('rescue' as const) : ('full' as const),
        score: numeric(p.performance_score) ?? 0,
      })),
  );
  const myGrowth = growth.find((g) => g.proofId === row.id);
  const growthTile: Tile = myGrowth?.growthTile ?? 1;

  const mode = modeOf(row, checkin);
  const isRescue = mode === 'rescue';
  const isBonus = mode === 'bonus';
  const scored = row.status === 'scored';
  const proofScore = scored ? numeric(row.performance_score) : null;
  const checks = mapChecksForReceipt(row.checks_json, row.uncertain_json);
  const storedGrid = asRecord(row.grid_json);
  const grid = scored || storedGrid ? buildGrid(row, checkin, targetMinutes, checks, growthTile) : null;
  const proof: ProofSummary = {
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
    capped: isCapped(mode, checks, proofScore),
    checks,
    grid,
    uncertain: mapUncertain(row.uncertain_json, checks),
    transcript: row.transcript ?? null,
    errorCode: row.error_code ?? null,
    createdAt: row.created_at,
    scoredAt: row.scored_at ?? null,
  };

  const feedback: ReceiptFeedback | null = scored
    ? (mapFeedback(row.feedback_json) ??
      fallbackFeedback(checks, {
        event: row.event_type,
        mode,
        skillName: skill?.name ?? 'your skill',
        beforeAfterNote: null,
      }))
    : null;

  const candidates = scored ? validatedCandidates(row, checks) : [];
  const quote = scored
    ? (candidates[0] ?? checks?.evidence.quote ?? checks?.struggle.quote ?? null)
    : null;

  const { data: notebookData } = await admin
    .from('notebook_entries')
    .select('title, status')
    .eq('proof_id', row.id)
    .maybeSingle();
  const notebook = notebookData
    ? {
        title: (notebookData as { title: string }).title,
        status: (notebookData as { status: NotebookStatus }).status,
      }
    : null;

  const streak = await loadStreakSummaryForUser(userId, admin, now);
  const week = await loadShareWeek(admin, {
    userId,
    skillId: checkin?.skill_id ?? skill?.id ?? null,
    proofDate: row.proof_date,
    daysOfWeek: plan?.daysOfWeek ?? null,
  });
  const elo = await loadEloCardSummary(admin, {
    userId,
    proofId: row.id,
    proofDate: row.proof_date,
  });

  const { data: cardData } = await admin
    .from('share_cards')
    .select(SHARE_CARD_COLUMNS)
    .eq('proof_id', row.id)
    .maybeSingle();
  const card = cardData
    ? shareCardFromRow(cardData as ShareCardLite, getEnv().appUrl, week, elo)
    : null;

  return {
    proof,
    feedback,
    quote,
    tracker: {
      streak,
      seasonDay: seasonDayFor(row.issue_no),
      seasonTotal: 5,
      notebook,
    },
    share: { candidates, card },
    skillName: skill?.name ?? null,
    practicePhotoUrl,
    checkinNote: checkin?.log_note ?? null,
    ...(week && week.length === 7 ? { week } : {}),
    ...(elo && elo.week.length === 7 ? { elo } : {}),
    next: {
      todayPath: PAGES.today,
      ...(card ? { shareCardPath: PAGES.share(card.cardId) } : {}),
    },
  };
}

// Keep cutoffAt referenced for callers that need the proof-day boundary in tests.
export const receiptProofCutoff = cutoffAt;

/** Contract name used by the proof routes/services (same author-only receipt builder). */
export const getReceipt = buildReceipt;
