// Server-only Cold Recall (From Memory) pre-step service.
//
// Validates the check-in + proof state, loads earlier scored proofs in the same Season,
// generates 2 recall questions (AI with static ladder warm-up fallback), synthesizes Bulbul
// question audio into `tts-audio`, stores a 15-minute `recall_prompts` row, and returns
// short-lived signed audio URLs.

import crypto from 'node:crypto';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RecallQuestion, RecallQuestionsRequest, RecallQuestionsResponse } from '@/lib/contracts';
import { API } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { requireSarvamEnv } from '@/lib/env';
import { requireActiveCrew } from '@/lib/authz';
import { createAdminClient } from '@/lib/supabase/admin';
import { parseInput } from '@/lib/http';
import { proofDateFor, seasonProofDatesFor } from '@/lib/scoring/calendar';
import { getProfile, getSkillAndPlanById } from '@/lib/services/profiles';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';
import {
  removeTtsAudio,
  signTtsAudio,
  storeTtsAudio,
  synthesizeSpeech,
  ttsSpeakerFor,
} from '@/lib/sarvam/client';
import {
  generateRecallQuestions,
  type RecallEarlierProof,
  type RecallQuestionDraft,
} from '@/lib/ai/recall';
import { hasNativeScript } from '@/lib/ai/validate';
import type { EventType, OllieLang } from '@/lib/domain/types';

export const recallQuestionsSchema = z
  .object({
    checkinId: z.string().uuid(),
  })
  .strict() satisfies z.ZodType<RecallQuestionsRequest>;

export const RECALL_PROMPT_TTL_MS = 15 * 60_000;
export const RECALL_AUDIO_URL_TTL_SECONDS = 300;

interface CheckinRow {
  id: string;
  user_id: string;
  skill_id: string;
  proof_date: string;
  mode: string;
  is_bonus: boolean;
}

interface EarlierProofRow {
  id: string;
  proof_date: string;
  event_type: string;
  transcript: string | null;
  quotes_json: unknown;
  performance_score: number | string | null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function quotesFromJson(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim());
  }
  if (isRecord(value)) {
    const out: string[] = [];
    for (const key of ['evidence', 'struggle', 'evidenceQuote', 'struggleQuote']) {
      const item = value[key];
      if (typeof item === 'string' && item.trim()) out.push(item.trim());
    }
    return out;
  }
  return [];
}

function numbersOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Effective TTS language: native script in ollieLang → ollieLang, else en-IN (English line). */
function effectiveAudioLanguage(question: RecallQuestionDraft, ollieLang: OllieLang): OllieLang {
  if (ollieLang !== 'en-IN' && hasNativeScript(question.textNative, ollieLang)) return ollieLang;
  return 'en-IN';
}

async function synthesizeQuestionAudio(params: {
  admin: SupabaseClient;
  userId: string;
  route: string;
  promptId: string;
  index: number;
  question: RecallQuestionDraft;
  ollieLang: OllieLang;
  speakersJson: string | undefined;
}): Promise<string | null> {
  const language = effectiveAudioLanguage(params.question, params.ollieLang);
  const text = params.question.textNative;
  if (!text.trim()) return null;
  const path = `recall/${params.promptId}/${params.index}.mp3`;
  const speaker = ttsSpeakerFor(language, params.speakersJson ?? null);
  try {
    const outcome = await synthesizeSpeech({
      ctx: {
        admin: params.admin,
        userId: params.userId,
        proofId: null,
        route: params.route,
      },
      text,
      languageCode: language,
      speaker,
      timeoutMs: 5000,
      deadlineMs: 10_500,
    });
    if (!outcome.ok || !outcome.audio) return null;
    const stored = await storeTtsAudio(params.admin, path, outcome.audio);
    return stored ? path : null;
  } catch {
    // Standardized guard semantics: question audio is optional, so AI_DISABLED/budget/quota
    // and provider failures all degrade to text-only recall questions.
    return null;
  }
}

interface RecallPromptReuseRow {
  id: string;
  questions_json: unknown;
  source_proof_ids: unknown;
  question_audio_paths_json: unknown;
  expires_at: string;
}

/**
 * Find the latest unexpired, unconsumed recall prompt for this check-in and re-sign its stored
 * question audio. Returns null (caller generates fresh) if none exists or the stored shape is
 * unusable; read/sign errors never block generation.
 */
async function findReusableRecallPrompt(
  admin: SupabaseClient,
  userId: string,
  checkinId: string,
  now: Date,
): Promise<RecallQuestionsResponse | null> {
  try {
    const { data, error } = await admin
      .from('recall_prompts')
      .select('id, questions_json, source_proof_ids, question_audio_paths_json, expires_at')
      .eq('user_id', userId)
      .eq('checkin_id', checkinId)
      .is('consumed_at', null)
      .gt('expires_at', now.toISOString())
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) {
      console.error('[recall] existing prompt read failed', { code: error.code });
      return null;
    }
    const row = (Array.isArray(data) ? data[0] : null) as RecallPromptReuseRow | null | undefined;
    if (!row || typeof row.id !== 'string' || typeof row.expires_at !== 'string') return null;
    if (!(Date.parse(row.expires_at) > now.getTime())) return null;
    const rawQuestions = Array.isArray(row.questions_json) ? row.questions_json : [];
    if (rawQuestions.length < 2) return null;
    const rawPaths = Array.isArray(row.question_audio_paths_json) ? row.question_audio_paths_json : [];
    const questions: RecallQuestion[] = [];
    for (let index = 0; index < 2; index++) {
      const record = isRecord(rawQuestions[index]) ? rawQuestions[index] : null;
      if (!record) return null;
      const textEn = typeof record.textEn === 'string' ? record.textEn.trim() : '';
      const nativeRaw = typeof record.textNative === 'string' ? record.textNative.trim() : '';
      const textNative = nativeRaw || textEn;
      if (!textEn) return null;
      const pathCandidate =
        (typeof rawPaths[index] === 'string' && rawPaths[index].trim()) ||
        (typeof record.audioPath === 'string' && record.audioPath.trim()) ||
        null;
      const audioUrl = pathCandidate
        ? await signTtsAudio(admin, pathCandidate.trim(), RECALL_AUDIO_URL_TTL_SECONDS)
        : null;
      questions.push({ textEn, textNative, audioUrl });
    }
    const sourceProofIds: string[] = [];
    if (Array.isArray(row.source_proof_ids)) {
      for (const raw of row.source_proof_ids) {
        if (typeof raw === 'string' && raw.trim() && !sourceProofIds.includes(raw.trim())) {
          sourceProofIds.push(raw.trim());
        }
      }
    }
    return {
      promptId: row.id,
      expiresAt: row.expires_at,
      questions: [questions[0], questions[1]],
      sourceProofIds,
    };
  } catch (error) {
    console.error('[recall] existing prompt reuse skipped', {
      code: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}

export async function getRecallQuestions(
  userId: string,
  rawInput: RecallQuestionsRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<RecallQuestionsResponse> {
  const input = parseInput(recallQuestionsSchema, rawInput, 'Recall request');

  // Active Crew is required to use the daily proof flow.
  await requireActiveCrew(userId, admin);

  const { data: checkinData, error: checkinError } = await admin
    .from('checkins')
    .select('id, user_id, skill_id, proof_date, mode, is_bonus')
    .eq('id', input.checkinId)
    .maybeSingle();
  if (checkinError) {
    console.error('[recall] checkin read failed', { code: checkinError.code });
    throw AppError.internal('Could not load your check-in. Try again.');
  }
  const checkin = checkinData as CheckinRow | null;
  if (!checkin || checkin.user_id !== userId) {
    throw AppError.notFound("Could not find that check-in.");
  }

  const today = proofDateFor(now);
  if (checkin.proof_date !== today) {
    throw AppError.conflict('checkin_required', 'Check in for today before starting From Memory.');
  }
  if (checkin.mode !== 'full' || checkin.is_bonus) {
    throw AppError.conflict('proof_state_invalid', 'From Memory uses one full proof today.');
  }

  // No active proof may already exist for this check-in (void/rejected/failed are history).
  const { data: activeProof, error: activeError } = await admin
    .from('proofs')
    .select('id')
    .eq('checkin_id', input.checkinId)
    .not('status', 'in', '(void,rejected,failed)')
    .limit(1);
  if (activeError) {
    console.error('[recall] active proof read failed', { code: activeError.code });
    throw AppError.internal('Could not check your proof status. Try again.');
  }
  if (Array.isArray(activeProof) && activeProof.length > 0) {
    throw AppError.conflict('proof_state_invalid', 'You already started your proof for this check-in.');
  }

  // Fairness rail (multi-skill): an extra-practice check-in can never submit today, so don't
  // spend AI/TTS on its recall questions.
  const { data: otherProofs, error: otherProofsError } = await admin
    .from('proofs')
    .select('id, checkin_id, status, is_bonus')
    .eq('user_id', userId)
    .eq('proof_date', today);
  if (otherProofsError) {
    console.error('[recall] today proofs read failed', { code: otherProofsError.code });
    throw AppError.internal('Could not check your proof status. Try again.');
  }
  const otherRanked = ((otherProofs ?? []) as Array<{
    id: string;
    checkin_id: string;
    status: string;
    is_bonus: boolean | null;
  }>).some(
    (row) =>
      row.checkin_id !== checkin.id &&
      row.is_bonus !== true &&
      !['void', 'rejected', 'failed', 'draft'].includes(row.status),
  );
  if (otherRanked) {
    throw AppError.conflict(
      'proof_state_invalid',
      "Today's ranked proof is already in. Your practice is saved in the log.",
    );
  }

  // Reuse the latest unexpired unconsumed recall prompt for this check-in: re-sign stored audio
  // and return the same promptId/expiresAt/questions/sourceProofIds with no LLM/TTS work.
  const reused = await findReusableRecallPrompt(admin, userId, input.checkinId, now);
  if (reused) return reused;

  // The check-in's own skill + ladder + plan + profile language + Season anchor.
  const [skillEntry, profile, seasonAnchor] = await Promise.all([
    getSkillAndPlanById(userId, checkin.skill_id, admin),
    getProfile(userId, admin),
    getSeasonAnchor(userId, admin),
  ]);
  if (!skillEntry) {
    throw AppError.conflict('proof_state_invalid', 'Finish onboarding before starting From Memory.');
  }
  const { skill, plan } = skillEntry;
  const ollieLang: OllieLang = profile.ollieLang;

  // Earlier scored proofs of THIS skill from the same Season window (proof_date < today), newest 6.
  const seasonDates = seasonProofDatesFor(seasonAnchor, today);
  const { data: skillCheckins, error: skillCheckinsError } = await admin
    .from('checkins')
    .select('id')
    .eq('user_id', userId)
    .eq('skill_id', checkin.skill_id)
    .in('proof_date', seasonDates)
    .lt('proof_date', today);
  if (skillCheckinsError) {
    console.error('[recall] checkins read failed', { code: skillCheckinsError.code });
    throw AppError.internal('Could not load your earlier proofs. Try again.');
  }
  const sameSkillCheckinIds = ((skillCheckins ?? []) as { id: string }[]).map((row) => row.id);
  const { data: proofRows, error: proofError } = sameSkillCheckinIds.length
    ? await admin
        .from('proofs')
        .select('id, proof_date, event_type, transcript, quotes_json, performance_score')
        .eq('user_id', userId)
        .in('checkin_id', sameSkillCheckinIds)
        .in('proof_date', seasonDates)
        .lt('proof_date', today)
        .eq('status', 'scored')
        .eq('is_bonus', false)
        .order('proof_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(6)
    : { data: [], error: null };
  if (proofError) {
    console.error('[recall] earlier proofs read failed', { code: proofError.code });
    throw AppError.internal('Could not load your earlier proofs. Try again.');
  }

  const earlierProofs: RecallEarlierProof[] = ((proofRows ?? []) as EarlierProofRow[])
    .filter((row) => typeof row.transcript === 'string' && row.transcript.trim().length > 0)
    .reverse() // chronological (oldest → newest) for the model state
    .map((row) => ({
      proofId: row.id,
      proofDate: String(row.proof_date),
      event: row.event_type as EventType,
      transcript: (row.transcript ?? '').trim(),
      validatedQuotes: quotesFromJson(row.quotes_json),
      score: numbersOrNull(row.performance_score),
    }));

  const promptId = crypto.randomUUID();
  const generated = await generateRecallQuestions({
    userId,
    route: API.proofs.recallQuestions,
    admin,
    ollieLang,
    skillName: skill.name,
    ladder: skill.ladder,
    focusMilestone: skill.focusMilestone,
    earlierProofs,
  });

  // TTS each question (sequential to stay gentle on rate limits); failure → null path.
  let speakersJson: string | undefined;
  try {
    speakersJson = requireSarvamEnv().ttsSpeakersJson;
  } catch {
    speakersJson = undefined;
  }
  const audioPaths: [string | null, string | null] = [null, null];
  for (let index = 0; index < generated.questions.length && index < 2; index++) {
    const path = await synthesizeQuestionAudio({
      admin,
      userId,
      route: API.proofs.recallQuestions,
      promptId,
      index,
      question: generated.questions[index],
      ollieLang,
      speakersJson,
    });
    audioPaths[index] = path;
  }

  const expiresAt = new Date(now.getTime() + RECALL_PROMPT_TTL_MS).toISOString();
  const questionsJson = generated.questions.map((question, index) => ({
    textEn: question.textEn,
    textNative: question.textNative,
    expectedFact: question.expectedFact,
    audioPath: audioPaths[index] ?? null,
  }));

  const { error: insertError } = await admin.from('recall_prompts').insert({
    id: promptId,
    user_id: userId,
    checkin_id: input.checkinId,
    questions_json: questionsJson,
    source_proof_ids: generated.sourceProofIds,
    question_audio_paths_json: [audioPaths[0], audioPaths[1]],
    expires_at: expiresAt,
  });
  if (insertError) {
    console.error('[recall] prompt insert failed', { code: insertError.code });
    await removeTtsAudio(
      admin,
      audioPaths.filter((path): path is string => typeof path === 'string'),
    );
    throw AppError.internal('Could not save your recall questions. Try again.');
  }

  const audioUrls: [string | null, string | null] = [null, null];
  for (let index = 0; index < 2; index++) {
    const path = audioPaths[index];
    if (path) audioUrls[index] = await signTtsAudio(admin, path, RECALL_AUDIO_URL_TTL_SECONDS);
  }

  const questions: [RecallQuestion, RecallQuestion] = [
    {
      textEn: generated.questions[0].textEn,
      textNative: generated.questions[0].textNative,
      audioUrl: audioUrls[0],
    },
    {
      textEn: generated.questions[1].textEn,
      textNative: generated.questions[1].textNative,
      audioUrl: audioUrls[1],
    },
  ];

  return {
    promptId,
    expiresAt,
    questions,
    sourceProofIds: generated.sourceProofIds,
  };
}
