// Server-only proof pipeline service: submit (Phase A / combined), answer (Phase B),
// manual retry, plus deterministic scoring finalisation and Ollie's Notebook.
//
// All AI calls go through `lib/ai/*`; this module owns validation, upload counters,
// duplicate-audio guard, Before & After source picking, gating, scoring persistence and
// notebook transitions. The client never computes scores, thresholds or copy.

import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  ANSWER_MAX_SECONDS,
  ANSWER_MIN_SECONDS,
  ANSWER_MIN_WORDS,
  EVENT_LABEL,
  MAX_AUDIO_BYTES,
  PAGES,
  PROOF_UPLOAD_CAP,
  RESCUE_MAX_SECONDS,
  RESCUE_MIN_SECONDS,
  TYPED_PROOF_MIN_WORDS,
  type CheckKey,
  type EventType,
  type HabitPlan,
  type NotebookStatus,
  type OllieLang,
  type ProofGrid,
  type ProofMode,
  type ProofQuestion,
  type ProofQuestionResponse,
  type ProofSubmitResponse,
  type ProofSummary,
  type ReceiptResponse,
  type Skill,
  type Tile,
  type UncertainFlags,
} from '@/lib/contracts';
import {
  ANSWER_MAX_MS,
  ANSWER_MIN_MS,
  FULL_PROOF_MAX_MS,
  FULL_PROOF_MIN_MS,
  RESCUE_PROOF_MAX_MS,
  RESCUE_PROOF_MIN_MS,
  isOllieLang,
} from '@/lib/domain/types';
import { AppError } from '@/lib/domain/errors';
import { getEnv } from '@/lib/env';
import { assertCanViewProof, getActiveMembership } from '@/lib/authz';
import { getProfile, getSkillAndPlanById } from '@/lib/services/profiles';
import { signTtsAudio } from '@/lib/sarvam/client';
import { applyProofRatingSafely } from '@/lib/services/skillRatings';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';
import { mapProofSummary } from '@/lib/services/bootstrap';
import { getReceipt } from '@/lib/services/receipt';
import { buildFeedbackLines } from '@/lib/services/feedback';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  eventForProofDate,
  issueNoFor,
  proofDateFor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import {
  SAFETY_REJECT_THRESHOLD,
  applyGates,
  mergeSafetySignals,
  type GateResult,
  type SafetySignals,
  type TiersByCheck,
} from '@/lib/scoring/gates';
import { deriveGrowthTiles, type GrowthProofInput } from '@/lib/scoring/growth';
import { showUpTile } from '@/lib/scoring/proofScore';
import {
  deriveNotebookStatus,
  resolveNotebookTitle,
  type NotebookEntryInput,
  type NotebookTransitionProof,
} from '@/lib/scoring/progression';
import { transcribeAudio } from '@/lib/ai/transcribe';
import { runCombinedPass, runPhaseB, runProofOnlyPrism, runStandardPhaseA } from '@/lib/ai/pipeline';
import { PROMPTS_VERSION } from '@/lib/ai/prompts';

/* ------------------------------------------------------------------ */
/* Constants + pure helpers (exported for unit tests)                   */
/* ------------------------------------------------------------------ */

/** Guarded audio buckets + MIME allow-list from spec §6.3 / PRF-01. */
export const PROOF_AUDIO_BUCKET = 'proof-audio';
export const SIGNED_URL_TTL_SECONDS = 300;
export const MIN_TRANSCRIPT_WORDS = 8;

/** Normalized MIME → stored file extension. */
const MIME_TO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'audio/mp4': 'mp4',
  'audio/x-m4a': 'm4a',
  'audio/m4a': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
};

const EXT_TO_MIME: Record<string, string> = {
  webm: 'audio/webm',
  mp4: 'audio/mp4',
  m4a: 'audio/x-m4a',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
};

/** Header/form MIME normalization: strip parameters (`;codecs=...`), trim, lowercase. */
export function normalizeMime(raw: string | null | undefined): string {
  return String(raw ?? '').split(';')[0].trim().toLowerCase();
}

/** Extension for an allowed (raw or normalized) MIME, else null. */
export function extensionForMime(raw: string | null | undefined): string | null {
  return MIME_TO_EXT[normalizeMime(raw)] ?? null;
}

/** Canonical MIME from a stored audio path's extension. */
export function mimeFromStoragePath(path: string): string | null {
  const match = /\.([A-Za-z0-9]+)$/.exec(path.trim());
  if (!match) return null;
  return EXT_TO_MIME[match[1].toLowerCase()] ?? null;
}

export function isAllowedAudioMime(raw: string | null | undefined): boolean {
  return extensionForMime(raw) !== null;
}

/** `{crew}/{user}/{proofDate}/{proofId}/proof.{ext}` inside `proof-audio`. */
export function proofStoragePath(
  crewId: string,
  userId: string,
  proofDate: string,
  proofId: string,
  ext: string,
): string {
  return `${crewId}/${userId}/${proofDate}/${proofId}/proof.${ext}`;
}

/** `{crew}/{user}/{proofDate}/{proofId}/answer.{ext}` inside `proof-audio`. */
export function answerStoragePath(
  crewId: string,
  userId: string,
  proofDate: string,
  proofId: string,
  ext: string,
): string {
  return `${crewId}/${userId}/${proofDate}/${proofId}/answer.${ext}`;
}

/** Whitespace-delimited word count (0 for blank text). */
export function wordCount(text: string | null | undefined): number {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

export function durationBoundsFor(mode: ProofMode): { minMs: number; maxMs: number } {
  if (mode === 'rescue') return { minMs: RESCUE_PROOF_MIN_MS, maxMs: RESCUE_PROOF_MAX_MS };
  return { minMs: FULL_PROOF_MIN_MS, maxMs: FULL_PROOF_MAX_MS };
}

/** 422 `audio_too_short` / `audio_too_long` when a supplied duration is outside bounds. */
export function assertProofDuration(mode: ProofMode, durationMs: number): void {
  const { minMs, maxMs } = durationBoundsFor(mode);
  if (durationMs < minMs) {
    throw new AppError(
      'audio_too_short',
      mode === 'rescue'
        ? `Rescue proofs need at least ${RESCUE_MIN_SECONDS} seconds.`
        : `Proofs need at least ${FULL_PROOF_MIN_MS / 1000} seconds.`,
      { status: 422 },
    );
  }
  if (durationMs > maxMs) {
    throw new AppError(
      'audio_too_long',
      mode === 'rescue'
        ? `Rescue proofs can be at most ${RESCUE_MAX_SECONDS} seconds.`
        : `Proofs can be at most ${FULL_PROOF_MAX_MS / 1000} seconds.`,
      { status: 422 },
    );
  }
}

export function assertAnswerDuration(durationMs: number): void {
  if (durationMs < ANSWER_MIN_MS) {
    throw new AppError('audio_too_short', `Answers need at least ${ANSWER_MIN_SECONDS} seconds.`, { status: 422 });
  }
  if (durationMs > ANSWER_MAX_MS) {
    throw new AppError('audio_too_long', `Answers can be at most ${ANSWER_MAX_SECONDS} seconds.`, { status: 422 });
  }
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

const KEYTERM_STOPWORDS = new Set([
  'and', 'the', 'for', 'with', 'that', 'this', 'from', 'into', 'your', 'you', 'are', 'was',
  'how', 'what', 'why', 'when', 'then', 'but', 'not', 'can', 'all', 'one', 'two', 'its',
]);

/** Key terms from skill + event + focus milestone (≤20 short terms, deduped). */
export function keytermsFor(skillName: string, focusMilestone: string, event: EventType): string[] {
  const terms: string[] = [];
  const seen = new Set<string>();
  for (const part of [skillName, EVENT_LABEL[event], focusMilestone]) {
    for (const raw of String(part ?? '').split(/[^A-Za-z0-9]+/)) {
      const term = raw.trim();
      if (term.length < 3 || term.length > 32) continue;
      const key = term.toLowerCase();
      if (KEYTERM_STOPWORDS.has(key)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      terms.push(term);
      if (terms.length >= 20) return terms;
    }
  }
  return terms;
}

/** Deterministic Notebook title fallback (Quote → skill/focus, ≤60 chars). */
export function notebookTitleFor(input: {
  event: EventType;
  proofDate: string;
  skillName: string;
  focusMilestone: string;
  quotes: { evidence: string | null; struggle: string | null };
  shareQuotes: readonly string[];
}): string {
  const skill = input.skillName.trim();
  const focus = input.focusMilestone.trim();
  const fallback = skill || focus ? `${skill}: ${focus}` : '';
  const raw = input.quotes.evidence ?? input.quotes.struggle ?? input.shareQuotes[0] ?? fallback;
  const cleaned = raw
    .replace(/\s+/g, ' ')
    .replace(/^[\s"'“”‘’]+|[\s"'“”‘’]+$/g, '')
    .trim()
    .slice(0, 60)
    .trim();
  return resolveNotebookTitle(input.event, input.proofDate, cleaned);
}

export function isSafetyRejected(safety: SafetySignals | null): boolean {
  if (!safety) return false;
  return (
    (typeof safety.injection === 'number' && safety.injection >= SAFETY_REJECT_THRESHOLD) ||
    (typeof safety.nsfw === 'number' && safety.nsfw >= SAFETY_REJECT_THRESHOLD)
  );
}

export function rejectionErrorCode(safety: SafetySignals | null): 'prompt_injection' | 'unsafe_content' {
  if (
    safety &&
    typeof safety.injection === 'number' &&
    safety.injection >= SAFETY_REJECT_THRESHOLD
  ) {
    return 'prompt_injection';
  }
  return 'unsafe_content';
}

/** Server-side re-record claim: atomically flips `checkins.re_record_used` false → true. */
export function errorIsUniqueViolation(error: { code?: string | null; message?: string | null } | null): boolean {
  if (!error) return false;
  return error.code === '23505' || (error.message ?? '').includes('proofs_one_active');
}

/* ------------------------------------------------------------------ */
/* Internal DB row shapes                                               */
/* ------------------------------------------------------------------ */

const PROOF_SELECT =
  'id, checkin_id, user_id, crew_id, issue_no, proof_date, event_type, is_baseline, is_bonus, is_rescue, attempt_no, re_record_used, status, error_code, audio_path, audio_seconds, audio_sha256, transcript, transcript_lang, recall_questions_json, source_proof_ids, question_text, question_native, question_audio_path, answer_transcript, answer_audio_path, phase_a_json, quotes_json, prism_json, performance_score, checks_json, grid_json, uncertain_json, feedback_json, share_quotes_json, model_ids, request_ids, created_at, scored_at';

const SUMMARY_COLUMNS =
  'id, checkin_id, user_id, crew_id, issue_no, proof_date, event_type, is_baseline, is_bonus, is_rescue, attempt_no, re_record_used, status, error_code, transcript, performance_score, checks_json, grid_json, uncertain_json, created_at, scored_at';

interface ProofRow {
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
  attempt_no: number | null;
  re_record_used: boolean;
  status: string;
  error_code: string | null;
  audio_path: string | null;
  audio_seconds: number | string | null;
  audio_sha256: string | null;
  transcript: string | null;
  transcript_lang: string | null;
  recall_questions_json: unknown;
  source_proof_ids: string[] | null;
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
  model_ids: unknown;
  request_ids: unknown;
  created_at: string;
  scored_at: string | null;
}

interface CheckinDbRow {
  id: string;
  user_id: string;
  skill_id: string;
  proof_date: string;
  mode: 'full' | 'rescue';
  is_bonus: boolean;
  logged_minutes: number;
  log_note: string | null;
  reading_entry_id?: string | null;
  re_record_used: boolean;
  created_at: string;
}

const CHECKIN_SELECT =
  'id, user_id, skill_id, proof_date, mode, is_bonus, logged_minutes, log_note, reading_entry_id, re_record_used, created_at';

interface TodayProofLite {
  id: string;
  checkin_id: string;
  status: string;
  error_code: string | null;
  is_bonus?: boolean | null;
  created_at: string;
}

const ACTIVE_EXCLUDED = ['void', 'rejected', 'failed'] as const;
/** Proof states that never occupy today's single ranked slot. */
const RANKED_SLOT_FREE = ['void', 'rejected', 'failed', 'draft'] as const;
const RANKED_SLOT_TAKEN_MESSAGE =
  "Today's ranked proof is already in. Your practice is saved in the log.";
const DISCARDABLE_STATUSES = ['uploaded', 'transcribing', 'phase_a', 'awaiting_answer'] as const;
const GLOBAL_AI_CODES = [
  'ai_disabled',
  'credits_exhausted',
  'budget_guard',
  'user_budget_guard',
  'user_quota_guard',
] as const;
const MANUAL_RETRY_CODES = ['stt_unavailable', 'ai_unavailable', 'timeout', 'scoring_failed'] as const;

/* ------------------------------------------------------------------ */
/* Small normalizers                                                    */
/* ------------------------------------------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function nonEmpty(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || out.includes(trimmed)) continue;
    out.push(trimmed);
  }
  return out;
}

function mergeIds(existing: unknown, added: unknown): string[] {
  return stringList([...stringList(existing), ...stringList(added)]);
}

function quotePair(value: unknown): { evidence: string | null; struggle: string | null } {
  const record = asRecord(value);
  return {
    evidence: nonEmpty(record?.evidence),
    struggle: nonEmpty(record?.struggle),
  };
}

function normalizeSafety(value: unknown): SafetySignals | null {
  const record = asRecord(value);
  if (!record) return null;
  const numberOrNull = (raw: unknown): number | null =>
    typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
  const onTask = numberOrNull(record.onTask);
  const injection = numberOrNull(record.injection);
  const nsfw = numberOrNull(record.nsfw);
  return { onTask, injection, nsfw };
}

function bell(value: unknown): boolean {
  return value === true;
}

/** Persist Phase A, Phase B and merged safety/raw fields in `prism_json` (top-level kept compatible). */
export function buildStandardPrismJson(args: {
  promptVersion: string | null;
  phaseASafety: SafetySignals | null;
  phaseARaw: unknown;
  phaseB?: {
    tiers: unknown;
    safety: SafetySignals | null;
    raw: unknown;
    extra?: Record<string, unknown>;
  } | null;
  mergedSafety: SafetySignals | null;
}): Record<string, unknown> {
  const phaseBRaw = args.phaseB?.raw ?? null;
  const topRaw = args.phaseB ? phaseBRaw : args.phaseARaw ?? null;
  return {
    prompt_version: args.promptVersion,
    safety: {
      signals: args.mergedSafety,
      raw: topRaw,
      available: args.mergedSafety !== null,
    },
    tiers: args.phaseB?.tiers ?? null,
    raw: topRaw,
    phaseA: {
      safety: args.phaseASafety,
      raw: args.phaseARaw ?? null,
      available: args.phaseASafety !== null,
    },
    phaseB: args.phaseB
      ? {
          tiers: args.phaseB.tiers ?? null,
          safety: args.phaseB.safety,
          raw: phaseBRaw,
          available: args.phaseB.safety !== null,
          ...(args.phaseB.extra ?? {}),
        }
      : null,
    merged_safety: args.mergedSafety,
  };
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function uuidOrNull(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return isUuid(trimmed) ? trimmed : null;
}

function isFileLike(value: unknown): value is File {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof (value as { arrayBuffer?: unknown }).arrayBuffer === 'function' &&
    typeof (value as { size?: unknown }).size === 'number' &&
    typeof (value as { type?: unknown }).type === 'string'
  );
}

function idempotencyKeyOf(raw: string | null | undefined): string | null {
  const key = String(raw ?? '').trim();
  if (!key || key.length > 128) return null;
  return key;
}

async function readIdempotent<T>(
  admin: SupabaseClient,
  userId: string,
  key: string,
  route: string,
): Promise<T | null> {
  const { data, error } = await admin
    .from('idempotency_keys')
    .select('response_json')
    .eq('user_id', userId)
    .eq('key', key)
    .eq('route', route)
    .maybeSingle();
  if (error) {
    console.error('[proofs] idempotency read failed', { code: error.code });
    return null;
  }
  const record = data as { response_json?: unknown } | null;
  if (record && record.response_json !== null && record.response_json !== undefined) {
    return record.response_json as T;
  }
  return null;
}

async function storeIdempotent(
  admin: SupabaseClient,
  userId: string,
  key: string,
  route: string,
  response: unknown,
): Promise<void> {
  const { error } = await admin
    .from('idempotency_keys')
    .upsert({ user_id: userId, key, route, response_json: response }, { onConflict: 'user_id,key,route' });
  if (error) console.error('[proofs] idempotency store failed', { code: error.code });
}

/* ------------------------------------------------------------------ */
/* Storage + counter helpers                                            */
/* ------------------------------------------------------------------ */

async function refundReservation(
  admin: SupabaseClient,
  reservation: { reserved: boolean },
  userId: string,
  proofDate: string,
): Promise<void> {
  if (!reservation.reserved) return;
  reservation.reserved = false;
  try {
    const { error } = await admin.rpc('refund_proof_upload', {
      p_user_id: userId,
      p_proof_date: proofDate,
    });
    if (error) console.error('[proofs] refund upload counter failed', { code: error.code });
  } catch (error) {
    console.error('[proofs] refund upload counter threw', {
      name: error instanceof Error ? error.name : typeof error,
    });
  }
}

async function removeStorageObject(admin: SupabaseClient, path: string | null): Promise<void> {
  if (!path) return;
  try {
    const { error } = await admin.storage.from(PROOF_AUDIO_BUCKET).remove([path]);
    if (error) console.error('[proofs] storage cleanup failed', { name: error.name });
  } catch {
    // Best-effort cleanup only.
  }
}

async function loadProof(admin: SupabaseClient, proofId: string): Promise<ProofRow | null> {
  const { data, error } = await admin.from('proofs').select(PROOF_SELECT).eq('id', proofId).maybeSingle();
  if (error) {
    console.error('[proofs] proof read failed', { code: error.code });
    throw AppError.internal('Could not load that proof. Try again.');
  }
  return (data as ProofRow | null) ?? null;
}

async function loadCheckin(admin: SupabaseClient, checkinId: string): Promise<CheckinDbRow | null> {
  const { data, error } = await admin.from('checkins').select(CHECKIN_SELECT).eq('id', checkinId).maybeSingle();
  if (error) {
    console.error('[proofs] checkin read failed', { code: error.code });
    throw AppError.internal('Could not load your check-in. Try again.');
  }
  return (data as CheckinDbRow | null) ?? null;
}

async function updateProofOrThrow(
  admin: SupabaseClient,
  proofId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin.from('proofs').update(patch).eq('id', proofId);
  if (error) {
    console.error('[proofs] proof update failed', { code: error.code });
    throw AppError.internal('Could not save your proof. Try again.');
  }
}

async function markFailed(admin: SupabaseClient, proofId: string, errorCode: string): Promise<void> {
  const { error } = await admin
    .from('proofs')
    .update({ status: 'failed', error_code: errorCode })
    .eq('id', proofId);
  if (error) console.error('[proofs] mark failed errored', { code: error.code });
}

/* ------------------------------------------------------------------ */
/* Reference proof (Before & After) + recent scores                     */
/* ------------------------------------------------------------------ */

interface ReferenceProof {
  proofId: string;
  proofDate: string;
  transcript: string;
  quotes: string[];
}

async function findEarliestSeasonProof(
  admin: SupabaseClient,
  userId: string,
  proofDate: string,
  anchor: string,
): Promise<ReferenceProof | null> {
  const earlierDates = seasonProofDatesFor(anchor, proofDate).filter((date) => date < proofDate);
  if (earlierDates.length === 0) return null;
  const { data, error } = await admin
    .from('proofs')
    .select('id, proof_date, transcript, quotes_json, created_at')
    .eq('user_id', userId)
    .eq('status', 'scored')
    .eq('is_bonus', false)
    .eq('is_rescue', false)
    .in('proof_date', earlierDates)
    .order('proof_date', { ascending: true })
    .order('created_at', { ascending: true })
    .limit(1);
  if (error) {
    console.error('[proofs] reference proof lookup failed', { code: error.code });
    throw AppError.internal('Could not load your earlier proof. Try again.');
  }
  const row = Array.isArray(data) ? (data[0] as {
    id: string;
    proof_date: string;
    transcript: string | null;
    quotes_json: unknown;
  } | undefined) : undefined;
  if (!row) return null;
  const quotes = quotePair(row.quotes_json);
  return {
    proofId: row.id,
    proofDate: row.proof_date,
    transcript: row.transcript ?? '',
    quotes: [quotes.evidence, quotes.struggle].filter((q): q is string => q !== null),
  };
}

async function loadReferenceProof(admin: SupabaseClient, proof: ProofRow): Promise<ReferenceProof | null> {
  if (proof.event_type !== 'before_after') return null;
  const sourceIds = stringList(proof.source_proof_ids);
  if (sourceIds.length === 0) return null;
  const { data, error } = await admin
    .from('proofs')
    .select('id, proof_date, transcript, quotes_json')
    .eq('user_id', proof.user_id)
    .eq('id', sourceIds[0])
    .maybeSingle();
  if (error) {
    console.error('[proofs] reference proof read failed', { code: error.code });
    return null;
  }
  const row = data as { id: string; proof_date: string; transcript: string | null; quotes_json: unknown } | null;
  if (!row) return null;
  const quotes = quotePair(row.quotes_json);
  return {
    proofId: row.id,
    proofDate: row.proof_date,
    transcript: row.transcript ?? '',
    quotes: [quotes.evidence, quotes.struggle].filter((q): q is string => q !== null),
  };
}

async function loadRecentScores(admin: SupabaseClient, userId: string): Promise<number[]> {
  const { data, error } = await admin
    .from('proofs')
    .select('performance_score, proof_date, created_at')
    .eq('user_id', userId)
    .eq('status', 'scored')
    .not('performance_score', 'is', null)
    .order('proof_date', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(5);
  if (error) {
    console.error('[proofs] recent scores read failed', { code: error.code });
    return [];
  }
  const rows = (data ?? []) as { performance_score: number | string | null }[];
  const scores = rows
    .map((row) => Number(row.performance_score))
    .filter((score) => Number.isFinite(score));
  return scores.reverse();
}

function ladderFor(skill: Skill): string[] {
  const levels = Array.isArray(skill.ladder?.levels) ? skill.ladder.levels : [];
  const out: string[] = [];
  for (const level of levels) {
    if (Array.isArray(level.canDo)) {
      for (const item of level.canDo) {
        if (typeof item === 'string' && item.trim()) out.push(item);
      }
    }
  }
  return out.slice(0, 15);
}

function recallQuestionsOf(proof: ProofRow): Array<{ textEn: string; textNative: string; expectedFact: string }> | null {
  if (!Array.isArray(proof.recall_questions_json)) return null;
  const out: Array<{ textEn: string; textNative: string; expectedFact: string }> = [];
  for (const item of proof.recall_questions_json) {
    const record = asRecord(item);
    if (!record) continue;
    out.push({
      textEn: typeof record.textEn === 'string' ? record.textEn : '',
      textNative: typeof record.textNative === 'string' ? record.textNative : '',
      expectedFact: typeof record.expectedFact === 'string' ? record.expectedFact : '',
    });
  }
  return out;
}

function modeOfProof(proof: ProofRow): ProofMode {
  if (proof.is_bonus === true) return 'bonus';
  if (proof.is_rescue === true) return 'rescue';
  return 'full';
}

/* ------------------------------------------------------------------ */
/* Notebook sync (deterministic transitions)                            */
/* ------------------------------------------------------------------ */

function explainValueOf(checksJson: unknown): Tile {
  const checks = asRecord(checksJson);
  const explain = checks ? asRecord(checks.explain) : null;
  const value = explain?.value;
  return value === 0 || value === 1 || value === 2 ? value : 0;
}

interface NotebookRow {
  id: string;
  proof_id: string;
  title: string;
  status: NotebookStatus;
}

interface NotebookProofRow {
  id: string;
  proof_date: string;
  created_at: string;
  event_type: EventType;
  source_proof_ids: string[] | null;
  checks_json: unknown;
}

async function syncNotebook(
  admin: SupabaseClient,
  userId: string,
  proof: ProofRow,
  title: string,
): Promise<void> {
  const { error: upsertError } = await admin
    .from('notebook_entries')
    .upsert({ user_id: userId, proof_id: proof.id, title, status: 'learned' }, { onConflict: 'proof_id' });
  if (upsertError) {
    console.error('[proofs] notebook upsert failed', { code: upsertError.code });
    return;
  }

  const [entriesResult, scoredResult] = await Promise.all([
    admin.from('notebook_entries').select('id, proof_id, title, status').eq('user_id', userId),
    admin
      .from('proofs')
      .select('id, proof_date, created_at, event_type, source_proof_ids, checks_json')
      .eq('user_id', userId)
      .eq('status', 'scored'),
  ]);
  if (entriesResult.error || scoredResult.error) {
    console.error('[proofs] notebook recompute read failed', {
      code: entriesResult.error?.code ?? scoredResult.error?.code,
    });
    return;
  }

  const entries = (entriesResult.data ?? []) as NotebookRow[];
  const scoredProofs = (scoredResult.data ?? []) as NotebookProofRow[];
  const proofById = new Map(scoredProofs.map((row) => [row.id, row]));

  const entryInputs: NotebookEntryInput[] = [];
  for (const entry of entries) {
    const entryProof = proofById.get(entry.proof_id);
    if (!entryProof) continue;
    entryInputs.push({
      proofId: entry.proof_id,
      proofDate: entryProof.proof_date,
      sequence: Date.parse(entryProof.created_at) || 0,
      event: entryProof.event_type,
      title: entry.title,
    });
  }
  const transitionProofs: NotebookTransitionProof[] = scoredProofs.map((row) => ({
    id: row.id,
    proofDate: row.proof_date,
    sequence: Date.parse(row.created_at) || 0,
    event: row.event_type,
    explain: explainValueOf(row.checks_json),
    sourceProofIds: stringList(row.source_proof_ids),
  }));

  for (const entry of entries) {
    if (!proofById.has(entry.proof_id)) continue;
    let nextStatus: NotebookStatus;
    try {
      nextStatus = deriveNotebookStatus(entry.proof_id, entryInputs, transitionProofs);
    } catch {
      continue;
    }
    if (nextStatus === entry.status) continue;
    const { error } = await admin.from('notebook_entries').update({ status: nextStatus }).eq('id', entry.id);
    if (error) console.error('[proofs] notebook status update failed', { code: error.code });
  }
}

/* ------------------------------------------------------------------ */
/* Scoring finalisation                                                 */
/* ------------------------------------------------------------------ */

export interface FinalizeProofArgs {
  admin: SupabaseClient;
  proof: ProofRow;
  checkin: CheckinDbRow;
  skill: Skill;
  plan: HabitPlan;
  profile: { displayName: string };
  mode: ProofMode;
  gate: GateResult;
  safety: SafetySignals | null;
  quotes: { evidence: string | null; struggle: string | null };
  shareQuotes: string[];
  prismJson: Record<string, unknown>;
  updates: Record<string, unknown>;
  comparisonNote: string | null;
  now: Date;
}

/**
 * Persist the terminal status of a proof attempt: rejected, needs_witness or scored
 * (including grid growth overlay, feedback and the Notebook entry + transitions).
 */
export async function finalizeProof(args: FinalizeProofArgs): Promise<void> {
  const { admin, proof, checkin, skill, plan, profile, mode, gate, updates, now } = args;
  const proofId = proof.id;
  const userId = proof.user_id;
  const proofDate = proof.proof_date;
  const event = proof.event_type;
  const seasonAnchor = await getSeasonAnchor(userId, admin);

  const baseUpdates: Record<string, unknown> = {
    ...updates,
    prism_json: args.prismJson,
    quotes_json: { evidence: args.quotes.evidence, struggle: args.quotes.struggle },
    share_quotes_json: args.shareQuotes,
  };

  if (gate.status === 'rejected') {
    await updateProofOrThrow(admin, proofId, {
      ...baseUpdates,
      status: 'rejected',
      error_code: rejectionErrorCode(args.safety),
      is_baseline: false,
      performance_score: null,
      checks_json: null,
      grid_json: null,
      uncertain_json: null,
      feedback_json: null,
      scored_at: null,
    });
    return;
  }

  if (gate.status === 'needs_witness') {
    await updateProofOrThrow(admin, proofId, {
      ...baseUpdates,
      status: 'needs_witness',
      error_code: null,
      is_baseline: false,
      performance_score: null,
      checks_json: null,
      grid_json: null,
      uncertain_json: null,
      feedback_json: null,
      scored_at: null,
    });
    return;
  }

  const values = gate.values as [Tile, Tile, Tile];
  const score = gate.score as number;
  const uncertainChecks: CheckKey[] = gate.uncertainChecks ?? [];
  const isRescue = mode === 'rescue';
  const isBonus = mode === 'bonus';

  // Baseline = first valid full (non-Rescue, non-Bonus) scored proof in the Season.
  let isBaseline = false;
  if (!isRescue && !isBonus) {
    const earlierDates = seasonProofDatesFor(seasonAnchor, proofDate).filter((date) => date < proofDate);
    if (earlierDates.length === 0) {
      isBaseline = true;
    } else {
      const { data: earlier, error: earlierError } = await admin
        .from('proofs')
        .select('id')
        .eq('user_id', userId)
        .eq('status', 'scored')
        .eq('is_bonus', false)
        .eq('is_rescue', false)
        .in('proof_date', earlierDates)
        .neq('id', proofId)
        .limit(1);
      if (earlierError) {
        console.error('[proofs] baseline lookup failed', { code: earlierError.code });
        throw AppError.internal('Could not save your proof. Try again.');
      }
      isBaseline = !earlier || earlier.length === 0;
    }
  }

  // Growth tile overlay from the user's chronological Season scored proofs (incl. current).
  const seasonDates = seasonProofDatesFor(seasonAnchor, proofDate);
  const { data: seasonProofs, error: seasonError } = await admin
    .from('proofs')
    .select('id, proof_date, created_at, is_bonus, is_rescue, performance_score')
    .eq('user_id', userId)
    .eq('status', 'scored')
    .in('proof_date', seasonDates)
    .neq('id', proofId);
  if (seasonError) {
    console.error('[proofs] growth lookup failed', { code: seasonError.code });
    throw AppError.internal('Could not save your proof. Try again.');
  }
  const seasonRows = (seasonProofs ?? []) as {
    id: string;
    proof_date: string;
    created_at: string;
    is_bonus: boolean;
    is_rescue: boolean;
    performance_score: number | string | null;
  }[];
  const growthInputs: GrowthProofInput[] = [
    ...seasonRows.map((row) => ({
      id: row.id,
      proofDate: row.proof_date,
      sequence: Date.parse(row.created_at) || 0,
      status: 'scored' as const,
      mode: (row.is_bonus ? 'bonus' : row.is_rescue ? 'rescue' : 'full') as ProofMode,
      score: Number(row.performance_score) || 0,
    })),
    {
      id: proofId,
      proofDate,
      sequence: Date.parse(proof.created_at) || 0,
      status: 'scored' as const,
      mode,
      score,
    },
  ];
  const growthTile: Tile = deriveGrowthTiles(growthInputs).find((entry) => entry.proofId === proofId)?.growthTile ?? 1;

  const checks = {
    evidence: {
      value: values[0],
      uncertain: uncertainChecks.includes('evidence'),
      quote: args.quotes.evidence,
    },
    explain: {
      value: values[1],
      uncertain: uncertainChecks.includes('explain'),
      quote: null as string | null,
    },
    struggle: {
      value: values[2],
      uncertain: uncertainChecks.includes('struggle'),
      quote: args.quotes.struggle,
    },
  };
  const uncertain: UncertainFlags = {
    evidence: uncertainChecks.includes('evidence'),
    explain: uncertainChecks.includes('explain'),
    struggle: uncertainChecks.includes('struggle'),
  };
  const showUp = showUpTile(mode, Number(checkin.logged_minutes), Number(plan.minutesTarget));
  const grid: ProofGrid = {
    showUp,
    evidence: values[0],
    explain: values[1],
    struggle: values[2],
    growth: growthTile,
  };
  const feedback = buildFeedbackLines({
    event,
    mode,
    values,
    uncertainChecks,
    displayName: profile.displayName,
    skillName: skill.name,
    focusMilestone: skill.focusMilestone,
    quotes: args.quotes,
    comparisonNote: args.comparisonNote,
  });

  await updateProofOrThrow(admin, proofId, {
    ...baseUpdates,
    status: 'scored',
    error_code: null,
    is_baseline: isBaseline,
    performance_score: score,
    checks_json: checks,
    uncertain_json: uncertain,
    grid_json: grid,
    feedback_json: feedback,
    scored_at: now.toISOString(),
  });

  const title = notebookTitleFor({
    event,
    proofDate,
    skillName: skill.name,
    focusMilestone: skill.focusMilestone,
    quotes: args.quotes,
    shareQuotes: args.shareQuotes,
  });
  await syncNotebook(admin, userId, proof, title);
  // Elo rating ledger: idempotent per proof; failure never breaks the scored receipt write.
  await applyProofRatingSafely(admin, proofId, 'proofs');
}

/* ------------------------------------------------------------------ */
/* Pipeline (Phase A / combined)                                        */
/* ------------------------------------------------------------------ */

interface PipelineRun {
  admin: SupabaseClient;
  proof: ProofRow;
  checkin: CheckinDbRow;
  skill: Skill;
  plan: HabitPlan;
  profile: { displayName: string; ollieLang: OllieLang };
  mode: ProofMode;
  isTyped: boolean;
  transcript: string;
  reservation: { reserved: boolean };
  route: string;
  now: Date;
}

interface PipelineFailure {
  admin: SupabaseClient;
  proofId: string;
  userId: string;
  proofDate: string;
  reservation: { reserved: boolean };
  error: unknown;
}

/** Mark the proof failed, refund a reserved upload (server-side failure), and throw a mapped error. */
async function failPipelineAttempt(failure: PipelineFailure): Promise<never> {
  const { admin, proofId, userId, proofDate, reservation, error } = failure;
  if (error instanceof AppError && (GLOBAL_AI_CODES as readonly string[]).includes(error.code)) {
    await markFailed(admin, proofId, error.code);
    await refundReservation(admin, reservation, userId, proofDate);
    throw error;
  }
  await markFailed(admin, proofId, 'ai_unavailable');
  await refundReservation(admin, reservation, userId, proofDate);
  if (error instanceof AppError) {
    if (error.code === 'ai_unavailable') throw error;
    throw new AppError('ai_unavailable', "Ollie couldn't finish checking that proof. Your recording is safe. Try again.", {
      status: 502,
      retryable: true,
      cause: error,
    });
  }
  throw new AppError('ai_unavailable', "Ollie couldn't finish checking that proof. Your recording is safe. Try again.", {
    status: 502,
    retryable: true,
  });
}

async function runPipeline(run: PipelineRun): Promise<ProofSubmitResponse> {
  const { admin, proof, checkin, skill, plan, profile, mode, isTyped, transcript, reservation, route, now } = run;
  const proofId = proof.id;
  const userId = proof.user_id;
  const event = proof.event_type;
  const proofDate = proof.proof_date;
  const existingPhaseA = asRecord(proof.phase_a_json) ?? {};
  const retryFlag: Record<string, unknown> = bell(existingPhaseA.manual_retry_used)
    ? { manual_retry_used: true }
    : {};
  const ladderCanDo = ladderFor(skill);
  const planInput = { minutesTarget: Number(plan.minutesTarget), ifThenText: plan.ifThenText };
  const combined = event === 'from_memory' || mode === 'rescue' || mode === 'bonus';

  // Optional book context attached to a Reading practice log (never required; additive prompt state).
  let practiceContext: string | null = null;
  if (checkin.reading_entry_id) {
    try {
      const { data: readingData } = await admin
        .from('reading_entries')
        .select('title, authors, current_page, total_pages')
        .eq('id', checkin.reading_entry_id)
        .eq('user_id', userId)
        .maybeSingle();
      const reading = readingData as {
        title: string;
        authors: string[] | null;
        current_page: number;
        total_pages: number | null;
      } | null;
      if (reading) {
        const authors = (reading.authors ?? []).join(', ');
        const progress =
          reading.total_pages !== null
            ? `page ${Number(reading.current_page)} of ${Number(reading.total_pages)}`
            : `page ${Number(reading.current_page)}`;
        practiceContext = `Reading "${reading.title}"${authors ? ` by ${authors}` : ''}. ${progress}`;
      }
    } catch {
      practiceContext = null;
    }
  }

  if (combined) {
    let result: Awaited<ReturnType<typeof runCombinedPass>>;
    try {
      result = await runCombinedPass({
        userId,
        proofId,
        route,
        admin,
        event,
        mode,
        isTyped,
        transcript,
        skillName: skill.name,
        focusMilestone: skill.focusMilestone,
        ladderCanDo,
        plan: planInput,
        ollieLang: profile.ollieLang,
        recallQuestions: recallQuestionsOf(proof),
        practiceContext,
      });
    } catch (error) {
      return failPipelineAttempt({ admin, proofId, userId, proofDate, reservation, error });
    }

    const evidenceQuote = nonEmpty(result.evidenceQuote);
    const struggleQuote = nonEmpty(result.struggleQuote);
    const safety = normalizeSafety(result.safetySignals);
    const shareQuotes = stringList(result.shareQuotes).slice(0, 3);
    const modelIds = mergeIds(proof.model_ids, result.modelIds);
    const requestIds = mergeIds(proof.request_ids, result.requestIds);
    const prismRaw = result.prismRaw ?? null;
    const combinedPromptVersion =
      (result as { promptVersion?: string | null }).promptVersion ?? PROMPTS_VERSION;
    const prismJson: Record<string, unknown> = {
      prompt_version: combinedPromptVersion,
      safety: { signals: safety, raw: prismRaw, available: safety !== null },
      tiers: result.tiers ?? null,
      raw: prismRaw,
      phaseA: null,
      phaseB: { tiers: result.tiers ?? null, safety, raw: prismRaw, available: safety !== null, combined: true },
      merged_safety: safety,
    };
    const phaseAJson: Record<string, unknown> = {
      prompt_version: combinedPromptVersion,
      followup: null,
      target_gap: null,
      comparison_note: null,
      json_failed: result.jsonFailed === true,
      model_ids: modelIds,
      request_ids: requestIds,
      ...retryFlag,
    };
    const gate = applyGates({
      event,
      mode,
      isTyped,
      requiredQuoteValid: result.requiredQuoteValid === true,
      safety,
      tiers: (result.tiers ?? null) as TiersByCheck | null,
      verifyThreshold: getEnv().prismVerifyThreshold,
    });
    await finalizeProof({
      admin,
      proof,
      checkin,
      skill,
      plan,
      profile,
      mode,
      gate,
      safety,
      quotes: { evidence: evidenceQuote, struggle: struggleQuote },
      shareQuotes,
      prismJson,
      updates: {
        transcript,
        phase_a_json: phaseAJson,
        model_ids: modelIds,
        request_ids: requestIds,
      },
      comparisonNote: null,
      now,
    });
    return { outcome: 'resolved', receipt: await getReceipt(userId, proofId, admin, now) };
  }

  // Standard two-phase proof (Teach It / Tricky Bit / Remix / Before & After).
  let phaseA: Awaited<ReturnType<typeof runStandardPhaseA>>;
  try {
    const [recentScores, referenceProof] = await Promise.all([
      loadRecentScores(admin, userId),
      loadReferenceProof(admin, proof),
    ]);
    phaseA = await runStandardPhaseA({
      userId,
      proofId,
      route,
      admin,
      event,
      isTyped,
      transcript,
      skillName: skill.name,
      focusMilestone: skill.focusMilestone,
      ladderCanDo,
      plan: planInput,
      ollieLang: profile.ollieLang,
      recentScores,
      referenceProof,
      practiceContext,
    });
  } catch (error) {
    return failPipelineAttempt({ admin, proofId, userId, proofDate, reservation, error });
  }

  const evidenceQuote = nonEmpty(phaseA.evidenceQuote);
  const struggleQuote = nonEmpty(phaseA.struggleQuote);
  const safety = normalizeSafety(phaseA.safetySignals);
  const shareQuotes = stringList(phaseA.shareQuotes).slice(0, 3);
  const followup = phaseA.followup ?? null;
  const followupTextEn = typeof followup?.textEn === 'string' ? followup.textEn.trim() : '';
  const followupTextNative = typeof followup?.textNative === 'string' ? followup.textNative : '';
  const followupLang: OllieLang =
    followup && isOllieLang(followup.languageCode) ? followup.languageCode : profile.ollieLang;
  const hasFollowup = followup !== null && followupTextEn.length > 0;
  const comparisonNote = event === 'before_after' ? nonEmpty(phaseA.comparisonNote) : null;
  const prismRaw = phaseA.prismRaw ?? null;
  const phaseAModelIds = mergeIds(proof.model_ids, phaseA.modelIds);
  const phaseARequestIds = mergeIds(proof.request_ids, phaseA.requestIds);
  const prismJson: Record<string, unknown> = buildStandardPrismJson({
    promptVersion: phaseA.promptVersion ?? null,
    phaseASafety: safety,
    phaseARaw: prismRaw,
    phaseB: null,
    mergedSafety: safety,
  });
  // Typed standard proofs never persist or await a follow-up question.
  const persistedFollowup = !isTyped && hasFollowup;
  const phaseAJson: Record<string, unknown> = {
    prompt_version: phaseA.promptVersion ?? null,
    followup: persistedFollowup
      ? {
          text_en: followupTextEn,
          text_native: followupTextNative,
          target_gap: followup?.targetGap ?? null,
          language_code: followupLang,
        }
      : null,
    target_gap: persistedFollowup ? (followup?.targetGap ?? null) : null,
    comparison_note: comparisonNote,
    json_failed: phaseA.jsonFailed === true,
    model_ids: phaseAModelIds,
    request_ids: phaseARequestIds,
    ...retryFlag,
  };
  const baseUpdates: Record<string, unknown> = {
    transcript,
    quotes_json: { evidence: evidenceQuote, struggle: struggleQuote },
    share_quotes_json: shareQuotes,
    phase_a_json: phaseAJson,
    prism_json: prismJson,
    model_ids: phaseAModelIds,
    request_ids: phaseARequestIds,
  };

  // Typed standard proofs: no follow-up/awaiting_answer — run typed Phase B immediately,
  // merge safety and finalize to a resolved receipt in one request.
  if (isTyped) {
    let phaseB: Awaited<ReturnType<typeof runPhaseB>>;
    try {
      phaseB = await runPhaseB({
        userId,
        proofId,
        route,
        admin,
        event,
        mode,
        isTyped: true,
        transcript,
        questionText: '',
        answerText: '',
        quotes: { evidence: evidenceQuote, struggle: struggleQuote },
        skillName: skill.name,
        focusMilestone: skill.focusMilestone,
      });
    } catch (error) {
      return failPipelineAttempt({ admin, proofId, userId, proofDate, reservation, error });
    }
    const phaseBSafety = normalizeSafety(phaseB.safetySignals);
    const mergedSafety = mergeSafetySignals(safety, phaseBSafety);
    const modelIds = mergeIds(phaseAModelIds, phaseB.modelIds);
    const requestIds = mergeIds(phaseARequestIds, phaseB.requestIds);
    const typedPrism = buildStandardPrismJson({
      promptVersion: phaseA.promptVersion ?? null,
      phaseASafety: safety,
      phaseARaw: prismRaw,
      phaseB: {
        tiers: phaseB.tiers ?? null,
        safety: phaseBSafety,
        raw: phaseB.prismRaw ?? null,
      },
      mergedSafety,
    });
    const typedPhaseA: Record<string, unknown> = {
      ...phaseAJson,
      model_ids: modelIds,
      request_ids: requestIds,
    };
    const gate = applyGates({
      event,
      mode,
      isTyped: true,
      requiredQuoteValid: true,
      safety: mergedSafety,
      tiers: (phaseB.tiers ?? null) as TiersByCheck | null,
      verifyThreshold: getEnv().prismVerifyThreshold,
    });
    await finalizeProof({
      admin,
      proof,
      checkin,
      skill,
      plan,
      profile,
      mode,
      gate,
      safety: mergedSafety,
      quotes: { evidence: evidenceQuote, struggle: struggleQuote },
      shareQuotes,
      prismJson: typedPrism,
      updates: {
        ...baseUpdates,
        phase_a_json: typedPhaseA,
        prism_json: typedPrism,
        model_ids: modelIds,
        request_ids: requestIds,
      },
      comparisonNote,
      now,
    });
    return { outcome: 'resolved', receipt: await getReceipt(userId, proofId, admin, now) };
  }

  // Safety first: reject only with a signal.
  if (isSafetyRejected(safety)) {
    await finalizeProof({
      admin,
      proof,
      checkin,
      skill,
      plan,
      profile,
      mode,
      gate: { status: 'rejected', uncertainChecks: [] },
      safety,
      quotes: { evidence: evidenceQuote, struggle: struggleQuote },
      shareQuotes,
      prismJson,
      updates: baseUpdates,
      comparisonNote,
      now,
    });
    return { outcome: 'resolved', receipt: await getReceipt(userId, proofId, admin, now) };
  }

  // Voice Phase A failed JSON / no follow-up → no answer turn; run a proof-only Prism batch
  // (Rescue explain instructions + safety, no empty answer) for fair stored tiers, then force
  // Needs a Crewmate (never scored without the required quote / question).
  if (phaseA.jsonFailed === true || !hasFollowup) {
    let proofOnly: Awaited<ReturnType<typeof runProofOnlyPrism>>;
    try {
      proofOnly = await runProofOnlyPrism({
        userId,
        proofId,
        route,
        admin,
        event,
        mode,
        transcript,
        skillName: skill.name,
        focusMilestone: skill.focusMilestone,
      });
    } catch (error) {
      return failPipelineAttempt({ admin, proofId, userId, proofDate, reservation, error });
    }
    const proofOnlySafety = normalizeSafety(proofOnly.safetySignals);
    const mergedSafety = mergeSafetySignals(safety, proofOnlySafety);
    const modelIds = mergeIds(phaseAModelIds, proofOnly.modelIds);
    const requestIds = mergeIds(phaseARequestIds, proofOnly.requestIds);
    const mergedPrism = buildStandardPrismJson({
      promptVersion: phaseA.promptVersion ?? null,
      phaseASafety: safety,
      phaseARaw: prismRaw,
      phaseB: {
        tiers: proofOnly.tiers ?? null,
        safety: proofOnlySafety,
        raw: proofOnly.prismRaw ?? null,
        extra: { proof_only: true },
      },
      mergedSafety,
    });
    const mergedPhaseA: Record<string, unknown> = {
      ...phaseAJson,
      model_ids: modelIds,
      request_ids: requestIds,
    };
    const gate: GateResult = isSafetyRejected(mergedSafety)
      ? { status: 'rejected', uncertainChecks: [] }
      : { status: 'needs_witness', uncertainChecks: [] };
    await finalizeProof({
      admin,
      proof,
      checkin,
      skill,
      plan,
      profile,
      mode,
      gate,
      safety: mergedSafety,
      quotes: { evidence: evidenceQuote, struggle: struggleQuote },
      shareQuotes,
      prismJson: mergedPrism,
      updates: {
        ...baseUpdates,
        phase_a_json: mergedPhaseA,
        prism_json: mergedPrism,
        model_ids: modelIds,
        request_ids: requestIds,
      },
      comparisonNote,
      now,
    });
    return { outcome: 'resolved', receipt: await getReceipt(userId, proofId, admin, now) };
  }

  // Normal standard path: Ollie has a follow-up question → await the answer turn.
  const questionAudioPath = textOrNull(followup?.audioPath);
  const { data: updated, error: updateError } = await admin
    .from('proofs')
    .update({
      ...baseUpdates,
      status: 'awaiting_answer',
      error_code: null,
      question_text: followupTextEn,
      question_native: followupTextNative,
      question_audio_path: questionAudioPath,
    })
    .eq('id', proofId)
    .select(SUMMARY_COLUMNS)
    .single();
  if (updateError || !updated) {
    console.error('[proofs] awaiting_answer update failed', { code: updateError?.code });
    throw AppError.internal('Could not save your proof. Try again.');
  }
  const summary = mapProofSummary(updated as Parameters<typeof mapProofSummary>[0]) as ProofSummary;
  const question: ProofQuestion = {
    text: followupTextEn,
    textNative: followupTextNative,
    audioUrl: textOrNull(followup?.audioUrl),
    languageCode: followupLang,
  };
  return {
    outcome: 'awaiting_answer',
    proof: summary,
    question,
    skillName: skill.name ?? null,
    next: { answerPath: PAGES.ollie(proofId) },
  };
}

/* ------------------------------------------------------------------ */
/* POST /api/proofs — submit a proof                                    */
/* ------------------------------------------------------------------ */

/** Route-level audio payload (already read into memory by the route). */
export interface ProofAudioPayload {
  bytes: Uint8Array;
  mime: string;
  durationMs?: number | null;
}

/** Input shape accepted by the route-facing `submitProof(userId, input, admin)` signature. */
export interface SubmitProofInput {
  proofCheckinId?: string;
  typedText?: string;
  audio?: ProofAudioPayload | null;
  durationMs?: number;
  recallPromptId?: string;
  discardProofId?: string;
  idempotencyKey?: string | null;
}

export interface SubmitProofServiceInput {
  userId: string;
  crewId: string;
  formData: FormData;
  idempotencyKey?: string | null;
  admin?: SupabaseClient;
  now?: Date;
}

function audioFileFromPayload(bytes: Uint8Array, mime: string, name: string): File {
  const copy = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  return new File([copy as unknown as BlobPart], name, { type: mime || '' });
}

export async function submitProof(input: SubmitProofServiceInput): Promise<ProofSubmitResponse>;
export async function submitProof(
  userId: string,
  input: SubmitProofInput,
  admin?: SupabaseClient,
): Promise<ProofSubmitResponse>;
export async function submitProof(
  first: SubmitProofServiceInput | string,
  second?: SubmitProofInput,
  third?: SupabaseClient,
): Promise<ProofSubmitResponse> {
  let serviceInput: SubmitProofServiceInput;
  if (typeof first === 'string') {
    const userId = first;
    const input = second ?? {};
    const admin = third ?? createAdminClient();
    const membership = await getActiveMembership(userId, admin);
    if (!membership) throw new AppError('not_in_crew', 'Join or create a Crew to continue.');
    const formData = new FormData();
    formData.set('proofCheckinId', input.proofCheckinId ?? '');
    if (typeof input.typedText === 'string') formData.set('typedText', input.typedText);
    if (input.recallPromptId) formData.set('recallPromptId', input.recallPromptId);
    if (input.discardProofId) formData.set('discardProofId', input.discardProofId);
    const duration = input.durationMs ?? input.audio?.durationMs ?? undefined;
    if (typeof duration === 'number' && Number.isFinite(duration)) formData.set('durationMs', String(duration));
    if (input.audio) {
      formData.set('audio', audioFileFromPayload(input.audio.bytes, input.audio.mime, 'proof'));
    }
    serviceInput = {
      userId,
      crewId: membership.crewId,
      formData,
      idempotencyKey: input.idempotencyKey ?? null,
      admin,
    };
  } else {
    serviceInput = first;
  }
  const admin = serviceInput.admin ?? createAdminClient();
  const now = serviceInput.now ?? new Date();
  const { userId, crewId, formData } = serviceInput;
  const route = 'POST /api/proofs';
  const idemKey = idempotencyKeyOf(serviceInput.idempotencyKey);

  if (idemKey) {
    const cached = await readIdempotent<ProofSubmitResponse>(admin, userId, idemKey, route);
    if (cached) return cached;
  }

  /* ---- 1. Input shape + check-in / skill / plan ------------------- */

  const checkinId = typeof formData.get('proofCheckinId') === 'string'
    ? String(formData.get('proofCheckinId')).trim()
    : '';
  if (!isUuid(checkinId)) throw AppError.validation("Send today's check-in with your proof.");

  const audioRaw = formData.get('audio');
  const audioFile = isFileLike(audioRaw) ? audioRaw : null;
  const typedRaw = formData.get('typedText');
  const typedText = typeof typedRaw === 'string' ? typedRaw.trim() : '';
  const typedProvided = typedText.length > 0;
  const audioProvided = audioFile !== null;

  if (audioProvided && typedProvided) {
    throw AppError.validation('Send either a recording or typed text, not both.');
  }
  if (!audioProvided && !typedProvided) {
    throw AppError.validation('Record a proof or type at least 20 words.');
  }
  const isTyped = !audioProvided;
  if (isTyped && wordCount(typedText) < TYPED_PROOF_MIN_WORDS) {
    throw AppError.validation('Type at least 20 words for your proof.');
  }

  const checkin = await loadCheckin(admin, checkinId);
  if (!checkin || checkin.user_id !== userId) {
    throw new AppError('checkin_required', 'Check in first before recording your proof.');
  }
  const proofDate = proofDateFor(now);
  if (checkin.proof_date !== proofDate) {
    throw new AppError('proof_state_invalid', 'That check-in is from another day. Check in again today.');
  }
  const mode: ProofMode = checkin.is_bonus ? 'bonus' : checkin.mode === 'rescue' ? 'rescue' : 'full';
  // Multi-skill: prompts, plan threshold and feedback always come from the check-in's own skill.
  const skillEntry = await getSkillAndPlanById(userId, checkin.skill_id, admin);
  if (!skillEntry) {
    throw new AppError('proof_state_invalid', 'Finish onboarding before recording your proof.');
  }
  const { skill, plan } = skillEntry;
  const [profile, seasonAnchor] = await Promise.all([
    getProfile(userId, admin),
    getSeasonAnchor(userId, admin),
  ]);
  const event = eventForProofDate(seasonAnchor, proofDate);
  const issueNo = issueNoFor(seasonAnchor, proofDate);

  let audioMime: string | null = null;
  let audioExt: string | null = null;
  let durationMs: number | null = null;
  if (audioFile) {
    if (audioFile.size <= 0) throw AppError.validation('That recording was empty. Try again.');
    if (audioFile.size > MAX_AUDIO_BYTES) {
      throw new AppError('file_too_large', 'That recording is over the 2 MB limit. Try a shorter take.');
    }
    audioMime = normalizeMime(audioFile.type);
    audioExt = extensionForMime(audioMime);
    if (!audioExt) {
      throw new AppError('unsupported_mime', "That audio format isn't supported. Try recording again.");
    }
    const durationRaw = formData.get('durationMs');
    if (durationRaw !== null && durationRaw !== undefined && String(durationRaw).trim() !== '') {
      const parsed = Number(durationRaw);
      if (!Number.isFinite(parsed)) throw AppError.validation('The recording length was not valid.');
      durationMs = parsed;
      assertProofDuration(mode, parsed);
    }
  }

  const recallPromptId = uuidOrNull(formData.get('recallPromptId'));
  const discardProofId = uuidOrNull(formData.get('discardProofId'));

  /* ---- 2. Existing proofs for today / the check-in ---------------- */

  const { data: todayProofsData, error: todayError } = await admin
    .from('proofs')
    .select('id, checkin_id, status, error_code, is_bonus, created_at')
    .eq('user_id', userId)
    .eq('proof_date', proofDate)
    .order('created_at', { ascending: true });
  if (todayError) {
    console.error('[proofs] today proofs read failed', { code: todayError.code });
    throw AppError.internal('Could not check your proof for today. Try again.');
  }
  const todayProofs = (todayProofsData ?? []) as TodayProofLite[];

  // Fairness rail (multi-skill): one ranked proof per day across all skills. If another check-in
  // already holds today's ranked slot, this check-in is extra practice only and cannot submit.
  const otherRankedToday = todayProofs.find(
    (row) =>
      row.checkin_id !== checkin.id &&
      row.is_bonus !== true &&
      !(RANKED_SLOT_FREE as readonly string[]).includes(row.status),
  );
  if (otherRankedToday) {
    throw new AppError('proof_state_invalid', RANKED_SLOT_TAKEN_MESSAGE);
  }

  const checkinProofs = todayProofs.filter((row) => row.checkin_id === checkin.id);
  const active =
    checkinProofs.find((row) => !(ACTIVE_EXCLUDED as readonly string[]).includes(row.status)) ?? null;
  let reRecordUsed = checkin.re_record_used === true;

  if (active) {
    const discardable =
      discardProofId !== null &&
      discardProofId === active.id &&
      (DISCARDABLE_STATUSES as readonly string[]).includes(active.status) &&
      checkin.re_record_used === false;
    if (!discardable) {
      throw new AppError('proof_state_invalid', "Today's proof is already recorded.");
    }
    const { data: claimed, error: claimError } = await admin
      .from('checkins')
      .update({ re_record_used: true })
      .eq('id', checkin.id)
      .eq('user_id', userId)
      .eq('re_record_used', false)
      .select('id');
    if (claimError) {
      console.error('[proofs] re-record claim failed', { code: claimError.code });
      throw AppError.internal('Could not save your proof. Try again.');
    }
    if (!claimed || claimed.length === 0) {
      throw new AppError('proof_state_invalid', "You've already used your re-record for today.");
    }
    reRecordUsed = true;
    const { data: discarded, error: discardError } = await admin
      .from('proofs')
      .update({ status: 'failed', error_code: 'discarded_take' })
      .eq('id', active.id)
      .eq('checkin_id', checkin.id)
      .in('status', DISCARDABLE_STATUSES as unknown as string[])
      .select('id');
    if (discardError) {
      console.error('[proofs] discard take failed', { code: discardError.code });
      throw AppError.internal('Could not save your proof. Try again.');
    }
    if (!discarded || discarded.length === 0) {
      throw new AppError('proof_state_invalid', "Today's proof is already recorded.");
    }
  } else {
    const priorRejectedOrVoid = checkinProofs.some(
      (row) => row.status === 'rejected' || row.status === 'void',
    );
    if (priorRejectedOrVoid) {
      if (checkin.re_record_used === true) {
        throw new AppError('proof_state_invalid', "You've already used your re-record for today.");
      }
      const { data: claimed, error: claimError } = await admin
        .from('checkins')
        .update({ re_record_used: true })
        .eq('id', checkin.id)
        .eq('user_id', userId)
        .eq('re_record_used', false)
        .select('id');
      if (claimError) {
        console.error('[proofs] re-record claim failed', { code: claimError.code });
        throw AppError.internal('Could not save your proof. Try again.');
      }
      if (!claimed || claimed.length === 0) {
        throw new AppError('proof_state_invalid', "You've already used your re-record for today.");
      }
      reRecordUsed = true;
    }
  }

  /* ---- 3. Cold Recall prompt (From Memory, full, not Bonus) -------- */

  let recallQuestionsRaw: unknown[] | null = null;
  let recallQuestionsForAi: Array<{ textEn: string; textNative: string; expectedFact: string }> | null = null;
  let sourceProofIds: string[] = [];
  const recallRequired = event === 'from_memory' && mode === 'full' && !checkin.is_bonus;
  if (recallRequired) {
    const expired = new AppError('proof_state_invalid', 'Those From Memory questions expired. Start again.');
    if (!recallPromptId) throw expired;
    const { data: promptData, error: promptError } = await admin
      .from('recall_prompts')
      .select('id, user_id, checkin_id, questions_json, source_proof_ids, expires_at, consumed_at')
      .eq('id', recallPromptId)
      .eq('user_id', userId)
      .maybeSingle();
    if (promptError) {
      console.error('[proofs] recall prompt read failed', { code: promptError.code });
      throw AppError.internal('Could not load your recall questions. Try again.');
    }
    const prompt = promptData as {
      id: string;
      user_id: string;
      checkin_id: string;
      questions_json: unknown;
      source_proof_ids: string[] | null;
      expires_at: string;
      consumed_at: string | null;
    } | null;
    if (
      !prompt ||
      prompt.checkin_id !== checkin.id ||
      prompt.consumed_at !== null ||
      !(Date.parse(prompt.expires_at) > now.getTime())
    ) {
      throw expired;
    }
    const { data: consumed, error: consumeError } = await admin
      .from('recall_prompts')
      .update({ consumed_at: now.toISOString() })
      .eq('id', prompt.id)
      .eq('user_id', userId)
      .is('consumed_at', null)
      .select('id');
    if (consumeError) {
      console.error('[proofs] recall prompt consume failed', { code: consumeError.code });
      throw AppError.internal('Could not load your recall questions. Try again.');
    }
    if (!consumed || consumed.length === 0) throw expired;

    recallQuestionsRaw = Array.isArray(prompt.questions_json) ? prompt.questions_json : [];
    const mapped: Array<{ textEn: string; textNative: string; expectedFact: string }> = [];
    for (const item of recallQuestionsRaw) {
      const record = asRecord(item);
      if (!record) continue;
      mapped.push({
        textEn: typeof record.textEn === 'string' ? record.textEn : '',
        textNative: typeof record.textNative === 'string' ? record.textNative : '',
        expectedFact: typeof record.expectedFact === 'string' ? record.expectedFact : '',
      });
    }
    recallQuestionsForAi = mapped;
    sourceProofIds = stringList(prompt.source_proof_ids);
  }

  /* ---- 4. Reserve upload counter (audio only) ---------------------- */

  const reservation = { reserved: false };
  let attemptNo: number | null = null;
  if (audioProvided) {
    const { data: reserveData, error: reserveError } = await admin.rpc('reserve_proof_upload', {
      p_user_id: userId,
      p_proof_date: proofDate,
      p_max: PROOF_UPLOAD_CAP,
    });
    if (reserveError) {
      console.error('[proofs] upload reserve failed', { code: reserveError.code });
      throw AppError.internal('Could not start your upload. Try again.');
    }
    const reserveRow = (Array.isArray(reserveData) ? reserveData[0] : reserveData) as
      | { allowed?: boolean; used?: number }
      | undefined;
    if (!reserveRow || reserveRow.allowed !== true) {
      throw new AppError('upload_cap_reached', "You've used today's 3 recordings. Try again tomorrow.", {
        retryable: false,
      });
    }
    reservation.reserved = true;
    attemptNo = Math.min(3, Math.max(1, Number(reserveRow.used) || 1));
  } else {
    attemptNo = Math.min(3, Math.max(1, todayProofs.length + 1));
  }

  /* ---- 5. Bytes, duplicate sha256 guard, upload -------------------- */

  const proofId = randomUUID();
  let bytes: Uint8Array | null = null;
  let audioHash: string | null = null;
  let audioPath: string | null = null;
  if (audioFile && audioMime && audioExt) {
    bytes = new Uint8Array(await audioFile.arrayBuffer());
    audioHash = sha256Hex(bytes);
    const { data: duplicates, error: dupError } = await admin
      .from('proofs')
      .select('id')
      .eq('user_id', userId)
      .eq('audio_sha256', audioHash)
      .not('status', 'in', '(draft,failed,void,rejected)')
      .limit(1);
    if (dupError) {
      console.error('[proofs] duplicate lookup failed', { code: dupError.code });
      await refundReservation(admin, reservation, userId, proofDate);
      throw AppError.internal('Could not check that recording. Try again.');
    }
    if (duplicates && duplicates.length > 0) {
      // Duplicate audio keeps the upload consumed (spec §6.7 rule 7).
      throw new AppError('duplicate_audio', "We've heard that exact recording before. Try a fresh take.");
    }
    audioPath = proofStoragePath(crewId, userId, proofDate, proofId, audioExt);
    const { error: uploadError } = await admin.storage
      .from(PROOF_AUDIO_BUCKET)
      .upload(audioPath, bytes, { contentType: audioMime, upsert: false });
    if (uploadError) {
      console.error('[proofs] storage upload failed', { code: uploadError.name });
      await refundReservation(admin, reservation, userId, proofDate);
      throw new AppError('ai_unavailable', "Could not save that recording. Try again.", {
        status: 502,
        retryable: true,
      });
    }
  }

  /* ---- 6. Before & After reference + insert the proof row ---------- */

  if (!recallRequired && event === 'before_after' && mode === 'full' && !checkin.is_bonus) {
    const reference = await findEarliestSeasonProof(admin, userId, proofDate, seasonAnchor);
    sourceProofIds = reference ? [reference.proofId] : [];
  }

  const { data: insertedData, error: insertError } = await admin
    .from('proofs')
    .insert({
      id: proofId,
      checkin_id: checkin.id,
      user_id: userId,
      crew_id: crewId,
      issue_no: issueNo,
      proof_date: proofDate,
      event_type: event,
      is_baseline: false,
      is_bonus: checkin.is_bonus === true,
      is_rescue: mode === 'rescue',
      attempt_no: attemptNo,
      re_record_used: reRecordUsed,
      status: 'uploaded',
      error_code: null,
      audio_path: audioPath,
      audio_sha256: audioHash,
      audio_seconds: durationMs !== null ? durationMs / 1000 : null,
      transcript: isTyped ? typedText : null,
      recall_questions_json: recallQuestionsRaw,
      source_proof_ids: sourceProofIds,
      phase_a_json: null,
      quotes_json: null,
      prism_json: null,
      share_quotes_json: null,
      model_ids: [],
      request_ids: [],
      checks_json: null,
      grid_json: null,
      uncertain_json: null,
      feedback_json: null,
      performance_score: null,
      question_text: null,
      question_native: null,
      question_audio_path: null,
      answer_transcript: null,
      answer_audio_path: null,
      scored_at: null,
    })
    .select(PROOF_SELECT)
    .single();
  if (insertError || !insertedData) {
    await removeStorageObject(admin, audioPath);
    await refundReservation(admin, reservation, userId, proofDate);
    if (errorIsUniqueViolation(insertError)) {
      const rankedIndex = (insertError?.message ?? '').includes('proofs_one_ranked_per_day');
      throw new AppError(
        'proof_state_invalid',
        rankedIndex ? RANKED_SLOT_TAKEN_MESSAGE : "Today's proof is already recorded.",
      );
    }
    console.error('[proofs] insert failed', { code: insertError?.code });
    throw AppError.internal('Could not save your proof. Try again.');
  }
  let proof = insertedData as ProofRow;

  /* ---- 7. Transcript (typed passthrough / Saaras) ------------------ */

  let transcript = typedText;
  let modelIds = stringList(proof.model_ids);
  let requestIds = stringList(proof.request_ids);
  if (audioFile && bytes && audioMime) {
    let stt: Awaited<ReturnType<typeof transcribeAudio>>;
    try {
      stt = await transcribeAudio({
        userId,
        proofId,
        route,
        admin,
        bytes,
        mime: audioMime,
        keyterms: keytermsFor(skill.name, skill.focusMilestone, event),
        languageHint: profile.ollieLang,
        durationSec: durationMs !== null ? durationMs / 1000 : null,
      });
    } catch (error) {
      if (error instanceof AppError && (GLOBAL_AI_CODES as readonly string[]).includes(error.code)) {
        await markFailed(admin, proofId, error.code);
        await refundReservation(admin, reservation, userId, proofDate);
        throw error;
      }
      await markFailed(admin, proofId, 'stt_unavailable');
      await refundReservation(admin, reservation, userId, proofDate);
      throw new AppError('ai_unavailable', "Could not transcribe that recording. Try recording again.", {
        status: 502,
        retryable: true,
      });
    }
    transcript = typeof stt.transcript === 'string' ? stt.transcript.trim() : '';
    const transcriptLang =
      typeof stt.languageCode === 'string' && stt.languageCode ? stt.languageCode : null;
    modelIds = mergeIds(modelIds, [stt.modelId]);
    requestIds = mergeIds(requestIds, [stt.requestId]);
    const { data: transcriptRow, error: transcriptError } = await admin
      .from('proofs')
      .update({ transcript, transcript_lang: transcriptLang, model_ids: modelIds, request_ids: requestIds })
      .eq('id', proofId)
      .select(PROOF_SELECT)
      .single();
    if (transcriptError || !transcriptRow) {
      console.error('[proofs] transcript update failed', { code: transcriptError?.code });
      await markFailed(admin, proofId, 'ai_unavailable');
      await refundReservation(admin, reservation, userId, proofDate);
      throw AppError.internal('Could not save your transcript. Try again.');
    }
    proof = transcriptRow as ProofRow;
    if (wordCount(transcript) < MIN_TRANSCRIPT_WORDS) {
      await markFailed(admin, proofId, 'asr_unclear');
      throw new AppError('asr_unclear', "Could not make out enough of that take. Try recording again.", {
        status: 422,
        retryable: true,
      });
    }
  } else {
    proof = { ...proof, transcript };
  }

  /* ---- 8. Phase A / combined scoring ------------------------------- */

  const response = await runPipeline({
    admin,
    proof,
    checkin,
    skill,
    plan,
    profile: { displayName: profile.displayName, ollieLang: profile.ollieLang },
    mode,
    isTyped,
    transcript,
    reservation,
    route,
    now,
  });

  if (idemKey) await storeIdempotent(admin, userId, idemKey, route, response);
  return response;
}

/* ------------------------------------------------------------------ */
/* POST /api/proofs/:id/answer — answer Ollie's follow-up               */
/* ------------------------------------------------------------------ */

export interface AnswerSubmitResponse {
  receipt: ReceiptResponse;
}

export interface SubmitAnswerInput {
  typedText?: string;
  skipped?: boolean;
  audio?: ProofAudioPayload | null;
  durationMs?: number;
  idempotencyKey?: string | null;
}

export interface SubmitAnswerServiceInput {
  userId: string;
  proofId: string;
  formData?: FormData | null;
  json?: unknown;
  idempotencyKey?: string | null;
  admin?: SupabaseClient;
  now?: Date;
}

export async function submitAnswer(input: SubmitAnswerServiceInput): Promise<AnswerSubmitResponse>;
export async function submitAnswer(
  userId: string,
  proofId: string,
  input: SubmitAnswerInput,
  admin?: SupabaseClient,
): Promise<AnswerSubmitResponse>;
export async function submitAnswer(
  first: SubmitAnswerServiceInput | string,
  second?: string,
  third?: SubmitAnswerInput,
  fourth?: SupabaseClient,
): Promise<AnswerSubmitResponse> {
  let request: SubmitAnswerServiceInput;
  if (typeof first === 'string') {
    const userId = first;
    const proofId = second ?? '';
    const input = third ?? {};
    const admin = fourth ?? createAdminClient();
    if (input.audio) {
      const formData = new FormData();
      formData.set('audio', audioFileFromPayload(input.audio.bytes, input.audio.mime, 'answer'));
      const duration = input.durationMs ?? input.audio.durationMs ?? undefined;
      if (typeof duration === 'number' && Number.isFinite(duration)) {
        formData.set('durationMs', String(duration));
      }
      if (typeof input.typedText === 'string') formData.set('typedText', input.typedText);
      if (input.skipped !== undefined) formData.set('skipped', input.skipped ? 'true' : 'false');
      request = {
        userId,
        proofId,
        formData,
        idempotencyKey: input.idempotencyKey ?? null,
        admin,
      };
    } else {
      request = {
        userId,
        proofId,
        json: {
          ...(input.typedText !== undefined ? { typedText: input.typedText } : {}),
          ...(input.skipped !== undefined ? { skipped: input.skipped } : {}),
        },
        idempotencyKey: input.idempotencyKey ?? null,
        admin,
      };
    }
  } else {
    request = first;
  }
  const admin = request.admin ?? createAdminClient();
  const now = request.now ?? new Date();
  const { userId, proofId } = request;
  if (!isUuid(proofId)) throw AppError.notFound("Could not find that proof.");
  const answerRoute = `POST /api/proofs/${proofId}/answer`;
  const idemKey = idempotencyKeyOf(request.idempotencyKey);
  if (idemKey) {
    const cached = await readIdempotent<AnswerSubmitResponse>(admin, userId, idemKey, answerRoute);
    if (cached) return cached;
  }

  let proof = await loadProof(admin, proofId);
  if (!proof || proof.user_id !== userId) throw AppError.notFound("Could not find that proof.");
  if (proof.status === 'scored' || proof.status === 'needs_witness' || proof.status === 'rejected') {
    return { receipt: await getReceipt(userId, proofId, admin, now) };
  }
  if (proof.status !== 'awaiting_answer') {
    throw new AppError('proof_state_invalid', "This proof isn't waiting for an answer.");
  }

  /* ---- Parse the answer shape (JSON or multipart) ------------------ */

  let skipped = false;
  let typedRaw: string | null = null;
  let audioFile: File | null = null;
  let durationRaw: unknown = null;

  if (request.formData) {
    const form = request.formData;
    skipped = String(form.get('skipped') ?? '').trim().toLowerCase() === 'true';
    const typedField = form.get('typedText');
    typedRaw = typeof typedField === 'string' ? typedField : null;
    const audioField = form.get('audio');
    audioFile = isFileLike(audioField) ? audioField : null;
    durationRaw = form.get('durationMs');
  } else if (request.json !== undefined && request.json !== null) {
    if (typeof request.json !== 'object' || Array.isArray(request.json)) {
      throw AppError.validation('Answer must be valid JSON.');
    }
    const record = request.json as Record<string, unknown>;
    if (record.skipped !== undefined) {
      if (typeof record.skipped !== 'boolean') throw AppError.validation('Answer is not valid.');
      skipped = record.skipped;
    }
    if (record.typedText !== undefined) {
      if (typeof record.typedText !== 'string') throw AppError.validation('Answer is not valid.');
      typedRaw = record.typedText;
    }
  } else {
    throw AppError.validation('Answer Ollie’s question or tap “I don’t know”.');
  }

  const typedText = (typedRaw ?? '').trim();
  const typedProvided = typedText.length > 0;
  const audioProvided = audioFile !== null;

  if (skipped && (typedProvided || audioProvided)) {
    throw AppError.validation('Choose one answer: record, type, or skip.');
  }
  if (!skipped && !typedProvided && !audioProvided) {
    throw AppError.validation('Record your answer, type at least 8 words, or tap “I don’t know”.');
  }
  if (typedProvided && audioProvided) {
    throw AppError.validation('Send either a recording or typed text, not both.');
  }
  if (typedProvided && wordCount(typedText) < ANSWER_MIN_WORDS) {
    throw AppError.validation('Type at least 8 words for your answer.');
  }

  const checkin = await loadCheckin(admin, proof.checkin_id);
  if (!checkin || checkin.user_id !== userId) {
    throw AppError.internal('Could not load your proof. Try again.');
  }
  const skillEntry = await getSkillAndPlanById(userId, checkin.skill_id, admin);
  if (!skillEntry) {
    throw AppError.internal('Could not load your skill. Try again.');
  }
  const { skill, plan } = skillEntry;
  const profile = await getProfile(userId, admin);
  const event = proof.event_type;
  const mode = modeOfProof(proof);

  /* ---- Answer audio validation + upload ---------------------------- */

  let audioMime: string | null = null;
  let audioExt: string | null = null;
  let audioBytes: Uint8Array | null = null;
  let answerPath: string | null = null;
  let durationMs: number | null = null;
  if (audioFile) {
    if (audioFile.size <= 0) throw AppError.validation('That answer recording was empty. Try again.');
    if (audioFile.size > MAX_AUDIO_BYTES) {
      throw new AppError('file_too_large', 'That answer recording is over the 2 MB limit. Try a shorter take.');
    }
    audioMime = normalizeMime(audioFile.type);
    audioExt = extensionForMime(audioMime);
    if (!audioExt) {
      throw new AppError('unsupported_mime', "That audio format isn't supported. Try recording again.");
    }
    if (durationRaw !== null && durationRaw !== undefined && String(durationRaw).trim() !== '') {
      const parsed = Number(durationRaw);
      if (!Number.isFinite(parsed)) throw AppError.validation('The answer length was not valid.');
      durationMs = parsed;
      assertAnswerDuration(parsed);
    }
    audioBytes = new Uint8Array(await audioFile.arrayBuffer());
    answerPath = answerStoragePath(proof.crew_id, userId, proof.proof_date, proof.id, audioExt);
    const { error: uploadError } = await admin.storage
      .from(PROOF_AUDIO_BUCKET)
      .upload(answerPath, audioBytes, { contentType: audioMime, upsert: true });
    if (uploadError) {
      console.error('[proofs] answer upload failed', { code: uploadError.name });
      throw new AppError('ai_unavailable', "Could not save that answer. Try again.", {
        status: 502,
        retryable: true,
      });
    }
  }

  /* ---- Answer transcript (skip / typed / Saaras) ------------------- */

  let answerText = '';
  let answerAudioPath: string | null = null;
  let modelIds = stringList(proof.model_ids);
  let requestIds = stringList(proof.request_ids);
  const answerRouteLabel = 'POST /api/proofs/[id]/answer';

  if (skipped) {
    answerText = '';
    answerAudioPath = null;
  } else if (typedProvided) {
    answerText = typedText;
    answerAudioPath = null;
  } else if (audioFile && audioBytes && audioMime) {
    const retryMessage = "Could not hear that answer. Try recording again or type it.";
    let stt: Awaited<ReturnType<typeof transcribeAudio>>;
    try {
      stt = await transcribeAudio({
        userId,
        proofId: proof.id,
        route: answerRouteLabel,
        admin,
        bytes: audioBytes,
        mime: audioMime,
        keyterms: keytermsFor(skill.name, skill.focusMilestone, event),
        languageHint: profile.ollieLang,
        durationSec: durationMs !== null ? durationMs / 1000 : null,
      });
    } catch (error) {
      await removeStorageObject(admin, answerPath);
      if (error instanceof AppError && (GLOBAL_AI_CODES as readonly string[]).includes(error.code)) {
        throw error;
      }
      throw new AppError('ai_unavailable', retryMessage, { status: 502, retryable: true });
    }
    answerText = typeof stt.transcript === 'string' ? stt.transcript.trim() : '';
    if (wordCount(answerText) < 1) {
      await removeStorageObject(admin, answerPath);
      throw new AppError('asr_unclear', "Could not make out that answer. Try recording again or type it.", {
        status: 422,
        retryable: true,
      });
    }
    answerAudioPath = answerPath;
    modelIds = mergeIds(modelIds, [stt.modelId]);
    requestIds = mergeIds(requestIds, [stt.requestId]);
  }

  /* ---- Phase B: Prism scoring batch + gate ------------------------- */

  const quotes = quotePair(proof.quotes_json);
  const proofIsTyped = proof.audio_path === null;
  const requiredQuoteValid = proofIsTyped
    ? true
    : quotes.evidence !== null && (event === 'tricky_bit' ? quotes.struggle !== null : true);

  let phaseB: Awaited<ReturnType<typeof runPhaseB>>;
  try {
    phaseB = await runPhaseB({
      userId,
      proofId: proof.id,
      route: answerRouteLabel,
      admin,
      event,
      mode,
      isTyped: proofIsTyped,
      transcript: proof.transcript ?? '',
      questionText: proof.question_text ?? proof.question_native ?? '',
      answerText,
      quotes: { evidence: quotes.evidence, struggle: quotes.struggle },
      skillName: skill.name,
      focusMilestone: skill.focusMilestone,
    });
  } catch (error) {
    // Leave the proof in awaiting_answer so the answer can be retried.
    if (error instanceof AppError) {
      if ((GLOBAL_AI_CODES as readonly string[]).includes(error.code) || error.code === 'ai_unavailable') {
        throw error;
      }
      throw new AppError('ai_unavailable', "Ollie couldn't check that answer. Try again.", {
        status: 502,
        retryable: true,
        cause: error,
      });
    }
    throw new AppError('ai_unavailable', "Ollie couldn't check that answer. Try again.", {
      status: 502,
      retryable: true,
    });
  }

  const existingPrism = asRecord(proof.prism_json) ?? {};
  const existingSafetyRecord = asRecord(existingPrism.safety);
  const existingPhaseA = asRecord(existingPrism.phaseA);
  const existingMergedSafety = normalizeSafety(existingPrism.merged_safety);
  const phaseASafety =
    normalizeSafety(existingPhaseA?.safety) ??
    normalizeSafety(existingSafetyRecord?.signals) ??
    existingMergedSafety;
  const phaseARaw = existingPhaseA?.raw ?? existingSafetyRecord?.raw ?? existingPrism.raw ?? null;
  const phaseBSafety = normalizeSafety(phaseB.safetySignals);
  const mergedSafety = mergeSafetySignals(phaseASafety, phaseBSafety);
  const finalModelIds = mergeIds(modelIds, phaseB.modelIds);
  const finalRequestIds = mergeIds(requestIds, phaseB.requestIds);
  const prismJson: Record<string, unknown> = {
    ...existingPrism,
    ...buildStandardPrismJson({
      promptVersion:
        typeof existingPrism.prompt_version === 'string' ? existingPrism.prompt_version : null,
      phaseASafety,
      phaseARaw,
      phaseB: {
        tiers: phaseB.tiers ?? null,
        safety: phaseBSafety,
        raw: phaseB.prismRaw ?? null,
      },
      mergedSafety,
    }),
  };
  const gate = applyGates({
    event,
    mode,
    isTyped: proofIsTyped,
    requiredQuoteValid,
    safety: mergedSafety,
    tiers: (phaseB.tiers ?? null) as TiersByCheck | null,
    verifyThreshold: getEnv().prismVerifyThreshold,
  });
  const comparisonNote = nonEmpty(asRecord(proof.phase_a_json)?.comparison_note);

  await finalizeProof({
    admin,
    proof,
    checkin,
    skill,
    plan,
    profile,
    mode,
    gate,
    safety: mergedSafety,
    quotes,
    shareQuotes: stringList(proof.share_quotes_json),
    prismJson,
    updates: {
      answer_transcript: answerText,
      answer_audio_path: answerAudioPath,
      model_ids: finalModelIds,
      request_ids: finalRequestIds,
    },
    comparisonNote,
    now,
  });

  const response = { receipt: await getReceipt(userId, proofId, admin, now) };
  if (idemKey) await storeIdempotent(admin, userId, idemKey, answerRoute, response);
  return response;
}

/* ------------------------------------------------------------------ */
/* POST /api/proofs/:id/retry — one manual retry of a failed proof      */
/* ------------------------------------------------------------------ */

export interface RetryProofInput {
  userId: string;
  proofId: string;
  admin?: SupabaseClient;
  now?: Date;
}

export async function retryProof(input: RetryProofInput): Promise<ProofSubmitResponse>;
export async function retryProof(
  userId: string,
  proofId: string,
  admin?: SupabaseClient,
): Promise<ProofSubmitResponse>;
export async function retryProof(
  first: RetryProofInput | string,
  second?: string,
  third?: SupabaseClient,
): Promise<ProofSubmitResponse> {
  const input: RetryProofInput =
    typeof first === 'string' ? { userId: first, proofId: second ?? '', admin: third } : first;
  const admin = input.admin ?? createAdminClient();
  const now = input.now ?? new Date();
  const { userId, proofId } = input;
  if (!isUuid(proofId)) throw AppError.notFound("Could not find that proof.");

  let proof = await loadProof(admin, proofId);
  if (!proof || proof.user_id !== userId) throw AppError.notFound("Could not find that proof.");

  const errorCode = proof.error_code ?? '';
  if (
    proof.status !== 'failed' ||
    !proof.audio_path ||
    !(MANUAL_RETRY_CODES as readonly string[]).includes(errorCode)
  ) {
    throw new AppError('proof_state_invalid', "This proof can't be retried.");
  }
  const existingPhaseA = asRecord(proof.phase_a_json);
  if (existingPhaseA?.manual_retry_used === true) {
    throw new AppError('proof_state_invalid', "You've already used the manual retry for this proof.");
  }

  // Atomic-ish claim: only one retry can flip the failed row back to uploaded.
  const { data: resetRows, error: resetError } = await admin
    .from('proofs')
    .update({
      status: 'uploaded',
      error_code: null,
      phase_a_json: { ...(existingPhaseA ?? {}), manual_retry_used: true },
      checks_json: null,
      grid_json: null,
      uncertain_json: null,
      feedback_json: null,
      performance_score: null,
      scored_at: null,
    })
    .eq('id', proof.id)
    .eq('status', 'failed')
    .eq('error_code', errorCode)
    .select('id');
  if (resetError) {
    console.error('[proofs] retry reset failed', { code: resetError.code });
    throw AppError.internal('Could not retry that proof. Try again.');
  }
  if (!resetRows || resetRows.length === 0) {
    throw new AppError('proof_state_invalid', "This proof can't be retried.");
  }
  const reloaded = await loadProof(admin, proof.id);
  if (!reloaded) throw AppError.notFound("Could not find that proof.");
  proof = reloaded;

  const checkin = await loadCheckin(admin, proof.checkin_id);
  if (!checkin || checkin.user_id !== userId) {
    throw AppError.internal('Could not load your proof. Try again.');
  }
  const skillEntry = await getSkillAndPlanById(userId, checkin.skill_id, admin);
  if (!skillEntry) {
    throw AppError.internal('Could not load your skill. Try again.');
  }
  const { skill, plan } = skillEntry;
  const profile = await getProfile(userId, admin);
  const mode = modeOfProof(proof);
  const event = proof.event_type;
  const route = 'POST /api/proofs/[id]/retry';
  const reservation = { reserved: false };

  const { data: blob, error: downloadError } = await admin.storage
    .from(PROOF_AUDIO_BUCKET)
    .download(proof.audio_path as string);
  if (downloadError || !blob) {
    await markFailed(admin, proof.id, 'ai_unavailable');
    throw new AppError('ai_unavailable', "Could not load that recording. Try again.", {
      status: 502,
      retryable: true,
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const mime = mimeFromStoragePath(proof.audio_path as string) ?? normalizeMime(blob.type) ?? 'audio/webm';
  const storedSecondsRaw = proof.audio_seconds;
  const storedSeconds =
    typeof storedSecondsRaw === 'number'
      ? storedSecondsRaw
      : typeof storedSecondsRaw === 'string' && storedSecondsRaw.trim()
        ? Number(storedSecondsRaw)
        : null;
  const durationSec = storedSeconds !== null && Number.isFinite(storedSeconds) && storedSeconds > 0 ? storedSeconds : null;

  let transcript = (proof.transcript ?? '').trim();
  let modelIds = stringList(proof.model_ids);
  let requestIds = stringList(proof.request_ids);
  if (wordCount(transcript) < MIN_TRANSCRIPT_WORDS) {
    let stt: Awaited<ReturnType<typeof transcribeAudio>>;
    try {
      stt = await transcribeAudio({
        userId,
        proofId: proof.id,
        route,
        admin,
        bytes,
        mime,
        keyterms: keytermsFor(skill.name, skill.focusMilestone, event),
        languageHint: profile.ollieLang,
        durationSec,
      });
    } catch (error) {
      if (error instanceof AppError && (GLOBAL_AI_CODES as readonly string[]).includes(error.code)) {
        await markFailed(admin, proof.id, error.code);
        throw error;
      }
      await markFailed(admin, proof.id, 'stt_unavailable');
      throw new AppError('ai_unavailable', "Could not transcribe that recording. Try again.", {
        status: 502,
        retryable: true,
      });
    }
    transcript = typeof stt.transcript === 'string' ? stt.transcript.trim() : '';
    modelIds = mergeIds(modelIds, [stt.modelId]);
    requestIds = mergeIds(requestIds, [stt.requestId]);
    if (wordCount(transcript) < MIN_TRANSCRIPT_WORDS) {
      await markFailed(admin, proof.id, 'asr_unclear');
      throw new AppError('asr_unclear', "Could not make out enough of that take. Try recording again.", {
        status: 422,
        retryable: true,
      });
    }
    const transcriptLang =
      typeof stt.languageCode === 'string' && stt.languageCode
        ? stt.languageCode
        : (proof.transcript_lang ?? null);
    const { data: transcriptRow, error: transcriptError } = await admin
      .from('proofs')
      .update({ transcript, transcript_lang: transcriptLang, model_ids: modelIds, request_ids: requestIds })
      .eq('id', proof.id)
      .select(PROOF_SELECT)
      .single();
    if (transcriptError || !transcriptRow) {
      console.error('[proofs] retry transcript update failed', { code: transcriptError?.code });
      throw AppError.internal('Could not save your transcript. Try again.');
    }
    proof = transcriptRow as ProofRow;
  }

  return runPipeline({
    admin,
    proof,
    checkin,
    skill,
    plan,
    profile: { displayName: profile.displayName, ollieLang: profile.ollieLang },
    mode,
    isTyped: false,
    transcript,
    reservation,
    route,
    now,
  });
}

/* ------------------------------------------------------------------ */
/* POST /api/proofs/:id/audio-url — short-lived signed audio URL        */
/* ------------------------------------------------------------------ */

export interface AudioUrlResult {
  url: string;
  expiresInSeconds: number;
}

/**
 * Author can always fetch their own recording. A Crew-mate can fetch it only after
 * submitting their own proof for that Proof Day (`assertCanViewProof` also hides
 * draft/failed/void/rejected proofs and other Crews).
 */
export async function getAudioUrl(
  userId: string,
  proofId: string,
  kind: 'proof' | 'answer',
  admin: SupabaseClient = createAdminClient(),
): Promise<AudioUrlResult> {
  if (!isUuid(proofId)) throw AppError.notFound("Could not find that proof.");
  const { data, error } = await admin
    .from('proofs')
    .select('id, user_id, crew_id, proof_date, status, audio_path, answer_audio_path')
    .eq('id', proofId)
    .maybeSingle();
  if (error) {
    console.error('[proofs] audio-url proof read failed', { code: error.code });
    throw AppError.internal('Could not load that recording. Try again.');
  }
  const proof = data as {
    id: string;
    user_id: string;
    crew_id: string;
    proof_date: string;
    status: string;
    audio_path: string | null;
    answer_audio_path: string | null;
  } | null;
  if (!proof) throw AppError.notFound("Could not find that proof.");

  if (proof.user_id !== userId) {
    await assertCanViewProof(
      userId,
      {
        id: proof.id,
        user_id: proof.user_id,
        crew_id: proof.crew_id,
        proof_date: proof.proof_date,
        status: proof.status as ProofSummary['status'],
      },
      admin,
    );
  }

  const path = kind === 'proof' ? proof.audio_path : proof.answer_audio_path;
  if (!path) throw AppError.notFound("That recording isn't available.");

  const { data: signed, error: signError } = await admin.storage
    .from(PROOF_AUDIO_BUCKET)
    .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
  if (signError || !signed?.signedUrl) {
    console.error('[proofs] audio-url sign failed', { name: signError?.name });
    throw AppError.notFound("That recording isn't available.");
  }
  return { url: signed.signedUrl, expiresInSeconds: SIGNED_URL_TTL_SECONDS };
}

/* ------------------------------------------------------------------ */
/* GET /api/proofs/:id/question — reload-safe Ollie ask screen          */
/* ------------------------------------------------------------------ */

export async function getProofQuestion(
  userId: string,
  proofId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ProofQuestionResponse> {
  if (!isUuid(proofId)) throw AppError.notFound("Could not find that proof.");
  const proof = await loadProof(admin, proofId);
  if (!proof || proof.user_id !== userId) throw AppError.notFound("Could not find that proof.");
  if (proof.status !== 'awaiting_answer') {
    throw new AppError('proof_state_invalid', "Ollie isn't waiting on an answer for this proof.");
  }
  const profile = await getProfile(userId, admin);
  const followup = asRecord(asRecord(proof.phase_a_json)?.followup);
  const storedLang = followup?.language_code;
  const languageCode: OllieLang = isOllieLang(storedLang) ? storedLang : profile.ollieLang;
  const audioUrl = proof.question_audio_path
    ? await signTtsAudio(admin, proof.question_audio_path, 300)
    : null;
  const text = (proof.question_text ?? '').trim();
  const textNative = (proof.question_native ?? '').trim();
  const { data: checkinSkill } = await admin
    .from('checkins')
    .select('skill_id, skills(name)')
    .eq('id', proof.checkin_id)
    .maybeSingle();
  const joinedSkill = (checkinSkill as { skills?: { name?: unknown } | Array<{ name?: unknown }> | null } | null)?.skills;
  const skillRecord = Array.isArray(joinedSkill) ? joinedSkill[0] : joinedSkill;
  const skillName = typeof skillRecord?.name === 'string' && skillRecord.name.trim() ? skillRecord.name.trim() : null;
  return {
    proof: mapProofSummary(proof as unknown as Parameters<typeof mapProofSummary>[0]),
    question: {
      text,
      textNative: textNative || text,
      audioUrl,
      languageCode,
    },
    skillName,
    next: { answerPath: PAGES.ollie(proof.id) },
  };
}
