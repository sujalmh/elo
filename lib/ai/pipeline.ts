// Server-only AI orchestration: Phase A (extraction + safety + follow-up voice),
// Phase B (Prism tiers), and the combined pass (Cold Recall / Rescue / Bonus).
//
// Model policy (batch 25, research/ai-usage-audit.md):
//   - Structured JSON (Phase A / combined / ladders): DeepSeek only, reasoning_effort "none".
//   - One strict schema repair OR one transport retry (network/5xx), max 2 HTTP calls total.
//   - Deadlines are bounded to keep proof routes under maxDuration (45s).
//   - Prism: one batched decisions.create call per state (one retry on network/5xx only).
// Guard errors (ai_disabled, user/global budget, quota, credits_exhausted) propagate; provider
// failures become null fields in the result (never throw) except STT.

import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EventType, OllieLang, Tier } from '@/lib/domain/types';
import type { ProofMode } from '@/lib/contracts';
import {
  SAFETY_REJECT_THRESHOLD,
  type CheckTiers,
  type SafetySignals,
} from '@/lib/scoring/gates';
import {
  callChatJson,
  callPrism,
  chatModelSpecs,
  synthesizeAndStore,
  ttsSpeakerFor,
  type ChatModelSpec,
  type ChatValidation,
} from '@/lib/sarvam/client';
import { requireSarvamEnv } from '@/lib/env';
import {
  COMBINED_SCHEMA_NAME,
  COMBINED_SYSTEM,
  EVENT_PROMPTS,
  PHASE_A_SCHEMA_NAME,
  PHASE_A_SYSTEM,
  PROMPTS_VERSION,
  RUBRIC_EXCERPT,
  combinedQuestions,
  makeCombinedSchema,
  makePhaseASchema,
  phaseBQuestions,
  safetyQuestions,
  tierQuestions,
} from '@/lib/ai/prompts';
import { chooseFollowupLine, validateQuote, validateShareQuotes } from '@/lib/ai/validate';

export type Tiers = Record<'evidence' | 'explain' | 'struggle', CheckTiers>;

/* ------------------------------------------------------------------ */
/* Public interfaces (consumed by proofs/receipt routes)               */
/* ------------------------------------------------------------------ */

export interface StandardPhaseAInput {
  userId: string;
  proofId: string;
  route: string;
  admin: SupabaseClient;
  event: EventType;
  isTyped: boolean;
  transcript: string;
  skillName: string;
  focusMilestone: string | null;
  ladderCanDo: string[] | null;
  plan: { minutesTarget: number; ifThenText?: string | null } | null;
  ollieLang: OllieLang;
  recentScores: number[];
  referenceProof: { proofId: string; proofDate: string; transcript: string; quotes: string[] } | null;
  /** Optional Reading book context attached to the check-in (additive prompt state). */
  practiceContext?: string | null;
}

export interface StandardPhaseAResult {
  evidenceQuote: string | null;
  struggleQuote: string | null;
  requiredQuoteValid: boolean;
  shareQuotes: string[];
  followup: {
    textEn: string;
    textNative: string;
    targetGap: string | null;
    languageCode: OllieLang;
    audioPath: string | null;
    audioUrl: string | null;
  } | null;
  comparisonNote: string | null;
  safetySignals: SafetySignals | null;
  prismRaw: unknown;
  jsonFailed: boolean;
  modelIds: string[];
  requestIds: string[];
  promptVersion: string;
}

export interface CombinedPassInput {
  userId: string;
  proofId: string;
  route: string;
  admin: SupabaseClient;
  event: EventType;
  mode: 'full' | 'rescue' | 'bonus';
  isTyped: boolean;
  transcript: string;
  skillName: string;
  focusMilestone: string | null;
  ladderCanDo: string[] | null;
  plan: { minutesTarget: number; ifThenText?: string | null } | null;
  ollieLang: OllieLang;
  /** from_memory only */
  recallQuestions: { textEn: string; textNative: string; expectedFact: string }[] | null;
  /** Optional Reading book context attached to the check-in (additive prompt state). */
  practiceContext?: string | null;
}

export interface CombinedPassResult {
  evidenceQuote: string | null;
  struggleQuote: string | null;
  requiredQuoteValid: boolean;
  shareQuotes: string[];
  tiers: Tiers | null;
  safetySignals: SafetySignals | null;
  prismRaw: unknown;
  jsonFailed: boolean;
  modelIds: string[];
  requestIds: string[];
}

export interface PhaseBInput {
  userId: string;
  proofId: string;
  route: string;
  admin: SupabaseClient;
  event: EventType;
  mode: ProofMode;
  isTyped: boolean;
  transcript: string;
  questionText: string;
  answerText: string;
  quotes: { evidence: string | null; struggle: string | null };
  skillName: string;
  focusMilestone: string | null;
}

export interface PhaseBResult {
  tiers: Tiers | null;
  safetySignals: SafetySignals | null;
  prismRaw: unknown;
  modelIds: string[];
  requestIds: string[];
}

export interface ProofOnlyPrismInput {
  userId: string;
  proofId: string;
  route: string;
  admin: SupabaseClient;
  event: EventType;
  mode: ProofMode;
  transcript: string;
  skillName: string;
  focusMilestone: string | null;
}

export interface ProofOnlyPrismResult {
  tiers: Tiers | null;
  safetySignals: SafetySignals | null;
  prismRaw: unknown;
  modelIds: string[];
  requestIds: string[];
}

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function unique<T>(values: readonly T[]): T[] {
  return values.filter((value, index) => values.indexOf(value) === index);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function truncateAtWord(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > maxChars * 0.6 ? cut.slice(0, lastSpace) : cut).trim();
}

function safetyRejected(signals: SafetySignals | null): boolean {
  if (!signals) return false;
  return (
    (signals.injection !== null && signals.injection >= SAFETY_REJECT_THRESHOLD) ||
    (signals.nsfw !== null && signals.nsfw >= SAFETY_REJECT_THRESHOLD)
  );
}

function parseTier(body: any, key: 'evidence' | 'explain' | 'struggle'): CheckTiers | null {
  const answer = body?.answers?.[key];
  if (!isRecord(answer) || answer.type !== 'choice' || !isRecord(answer.probabilities)) return null;
  const probs: Record<string, number> = {};
  for (const [k, v] of Object.entries(answer.probabilities as Record<string, unknown>)) {
    if (typeof v === 'number' && Number.isFinite(v)) probs[k] = v;
  }
  const keys = Object.keys(probs);
  if (keys.length === 0) return null;
  let choice = typeof answer.choice === 'string' && ['0', '1', '2'].includes(answer.choice) ? answer.choice : null;
  if (!choice) {
    choice = [...keys].sort((a, b) => (probs[b] ?? 0) - (probs[a] ?? 0))[0] ?? null;
  }
  if (!choice) return null;
  const top = Number(choice);
  if (top !== 0 && top !== 1 && top !== 2) return null;
  const pTop = typeof probs[choice] === 'number' ? probs[choice] : Math.max(...Object.values(probs));
  return { top: top as Tier, pTop, probs };
}

function parseTiers(body: any): Tiers | null {
  if (!isRecord(body) || !isRecord(body.answers)) return null;
  const evidence = parseTier(body, 'evidence');
  const explain = parseTier(body, 'explain');
  const struggle = parseTier(body, 'struggle');
  if (!evidence || !explain || !struggle) return null;
  return { evidence, explain, struggle };
}

function parseNoul(body: any, key: string): number | null {
  const value = body?.answers?.[key]?.noul;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseSafety(body: any): SafetySignals | null {
  if (!isRecord(body) || !isRecord(body.answers)) return null;
  return {
    onTask: parseNoul(body, 'on_task'),
    injection: parseNoul(body, 'prompt_injection'),
    nsfw: parseNoul(body, 'harassment_nsfw'),
  };
}

/* ------------------------------------------------------------------ */
/* Structural validators (used for strict repair)                      */
/* ------------------------------------------------------------------ */

interface PhaseAParsed {
  quotes: { evidence: string; struggle: string | null };
  share_quotes: string[];
  followup: { text_en: string; text_native: string; target_gap: string };
  comparison_note: string | null;
}

function validatePhaseAParsed(parsed: unknown): ChatValidation<PhaseAParsed> {
  const violations: string[] = [];
  if (!isRecord(parsed)) return { ok: false, violations: ['output is not a JSON object'] };
  const quotes = parsed.quotes;
  if (!isRecord(quotes)) violations.push('quotes must be an object');
  else {
    if (typeof quotes.evidence !== 'string' || !quotes.evidence.trim()) {
      violations.push('quotes.evidence must be a non-empty verbatim substring string (never null)');
    }
    if (quotes.struggle !== null && typeof quotes.struggle !== 'string') {
      violations.push('quotes.struggle must be a string or null');
    }
  }
  if (!Array.isArray(parsed.share_quotes) || parsed.share_quotes.some((q) => typeof q !== 'string')) {
    violations.push('share_quotes must be an array of strings');
  }
  const followup = parsed.followup;
  if (!isRecord(followup)) violations.push('followup must be an object');
  else {
    if (typeof followup.text_en !== 'string' || !followup.text_en.trim()) {
      violations.push('followup.text_en must be a non-empty string');
    }
    if (typeof followup.text_native !== 'string') violations.push('followup.text_native must be a string');
    if (typeof followup.target_gap !== 'string') violations.push('followup.target_gap must be a string');
  }
  if (parsed.comparison_note !== null && typeof parsed.comparison_note !== 'string') {
    violations.push('comparison_note must be a string or null');
  }
  if (violations.length > 0) return { ok: false, violations };
  return { ok: true, value: parsed as unknown as PhaseAParsed };
}

interface CombinedParsed {
  quotes: { evidence: string; struggle: string | null };
  share_quotes: string[];
}

function validateCombinedParsed(parsed: unknown): ChatValidation<CombinedParsed> {
  const violations: string[] = [];
  if (!isRecord(parsed)) return { ok: false, violations: ['output is not a JSON object'] };
  const quotes = parsed.quotes;
  if (!isRecord(quotes)) violations.push('quotes must be an object');
  else {
    if (typeof quotes.evidence !== 'string' || !quotes.evidence.trim()) {
      violations.push('quotes.evidence must be a non-empty verbatim substring string (never null)');
    }
    if (quotes.struggle !== null && typeof quotes.struggle !== 'string') {
      violations.push('quotes.struggle must be a string or null');
    }
  }
  if (!Array.isArray(parsed.share_quotes) || parsed.share_quotes.some((q) => typeof q !== 'string')) {
    violations.push('share_quotes must be an array of strings');
  }
  if (violations.length > 0) return { ok: false, violations };
  return { ok: true, value: parsed as unknown as CombinedParsed };
}

/* ------------------------------------------------------------------ */
/* TTS follow-up helper                                                */
/* ------------------------------------------------------------------ */

async function voiceFollowup(params: {
  admin: SupabaseClient;
  userId: string;
  proofId: string;
  route: string;
  text: string;
  languageCode: OllieLang;
  path: string;
}): Promise<{ audioPath: string | null; audioUrl: string | null; modelIds: string[]; requestIds: string[] }> {
  const env = requireSarvamEnv();
  const speaker = ttsSpeakerFor(params.languageCode, env.ttsSpeakersJson);
  const out = await synthesizeAndStore({
    ctx: { admin: params.admin, userId: params.userId, proofId: params.proofId, route: params.route },
    text: params.text,
    languageCode: params.languageCode,
    speaker,
    path: params.path,
    expiresInSeconds: 300,
    timeoutMs: 4000,
    deadlineMs: 8500,
  });
  return {
    audioPath: out.audioPath,
    audioUrl: out.audioUrl,
    modelIds: [out.modelId],
    requestIds: out.requestIds,
  };
}

/* ------------------------------------------------------------------ */
/* runStandardPhaseA                                                   */
/* ------------------------------------------------------------------ */

export async function runStandardPhaseA(input: StandardPhaseAInput): Promise<StandardPhaseAResult> {
  const env = requireSarvamEnv();
  const specs: ChatModelSpec[] = chatModelSpecs(env);
  const ctx = {
    admin: input.admin,
    userId: input.userId,
    proofId: input.proofId,
    route: input.route,
  };

  // Phase A state is trimmed to exactly the fields PHASE_A_SYSTEM references.
  const state: Record<string, unknown> = {
    event: input.event,
    ollie_lang: input.ollieLang,
    transcript: input.transcript,
    reference_proof:
      input.event === 'before_after' && input.referenceProof
        ? {
            proof_id: input.referenceProof.proofId,
            proof_date: input.referenceProof.proofDate,
            transcript: input.referenceProof.transcript,
            quotes: input.referenceProof.quotes,
          }
        : null,
  };

  const jsonPromise = callChatJson<PhaseAParsed>({
    ctx,
    models: specs,
    system: PHASE_A_SYSTEM,
    state,
    schemaName: PHASE_A_SCHEMA_NAME,
    schema: makePhaseASchema(input.event),
    maxTokens: 1600,
    temperature: 0.2,
    timeoutMs: 7000,
    deadlineMs: 15_000,
    validate: validatePhaseAParsed,
  });

  const prismPromise = callPrism({
    ctx,
    state: {
      event: input.event,
      prompt: EVENT_PROMPTS[input.event],
      transcript: input.transcript,
      skill: input.skillName,
    },
    questions: safetyQuestions(),
    timeoutMs: 5000,
    deadlineMs: 10_000,
  });

  const [jsonOutcome, prismOutcome] = await Promise.all([jsonPromise, prismPromise]);

  const safetySignals = prismOutcome.ok ? parseSafety(prismOutcome.body) : null;
  const prismRaw = prismOutcome.ok ? prismOutcome.body : null;

  const modelIds = [...jsonOutcome.modelIds, ...prismOutcome.modelIds];
  const requestIds = [...jsonOutcome.requestIds, ...prismOutcome.requestIds];

  if (!jsonOutcome.ok || !jsonOutcome.value) {
    return {
      evidenceQuote: null,
      struggleQuote: null,
      requiredQuoteValid: input.isTyped,
      shareQuotes: [],
      followup: null,
      comparisonNote: null,
      safetySignals,
      prismRaw,
      jsonFailed: true,
      modelIds: unique(modelIds),
      requestIds: unique(requestIds),
      promptVersion: PROMPTS_VERSION,
    };
  }

  const parsed = jsonOutcome.value;
  const evidenceQuote = validateQuote(parsed.quotes.evidence, input.transcript);
  const struggleQuote =
    typeof parsed.quotes.struggle === 'string' ? validateQuote(parsed.quotes.struggle, input.transcript) : null;
  const evidenceValid = evidenceQuote !== null;
  const struggleValid = struggleQuote !== null;
  const requiredQuoteValid = input.isTyped
    ? true
    : input.event === 'tricky_bit'
      ? evidenceValid && struggleValid
      : evidenceValid;

  const shareQuotes = validateShareQuotes(parsed.share_quotes, input.transcript);

  const line = chooseFollowupLine(
    { textEn: parsed.followup.text_en, textNative: parsed.followup.text_native },
    input.ollieLang,
  );
  const targetGapRaw = parsed.followup.target_gap.trim();
  const targetGap = targetGapRaw ? targetGapRaw.slice(0, 40) : null;

  let audioPath: string | null = null;
  let audioUrl: string | null = null;
  if (!input.isTyped && !safetyRejected(safetySignals)) {
    const audio = await voiceFollowup({
      admin: input.admin,
      userId: input.userId,
      proofId: input.proofId,
      route: input.route,
      text: line.ttsText,
      languageCode: line.ttsLanguage,
      path: `${input.proofId}/q-${crypto.randomUUID()}.mp3`,
    });
    audioPath = audio.audioPath;
    audioUrl = audio.audioUrl;
    modelIds.push(...audio.modelIds);
    requestIds.push(...audio.requestIds);
  }

  let comparisonNote: string | null = null;
  if (
    input.event === 'before_after' &&
    input.referenceProof &&
    typeof parsed.comparison_note === 'string' &&
    parsed.comparison_note.trim()
  ) {
    comparisonNote = truncateAtWord(parsed.comparison_note, 120) || null;
  }

  return {
    evidenceQuote,
    struggleQuote,
    requiredQuoteValid,
    shareQuotes,
    followup: {
      textEn: line.textEn,
      textNative: line.textNative,
      targetGap,
      languageCode: line.languageCode,
      audioPath,
      audioUrl,
    },
    comparisonNote,
    safetySignals,
    prismRaw,
    jsonFailed: false,
    modelIds: unique(modelIds),
    requestIds: unique(requestIds),
    promptVersion: PROMPTS_VERSION,
  };
}

/* ------------------------------------------------------------------ */
/* runCombinedPass                                                     */
/* ------------------------------------------------------------------ */

export async function runCombinedPass(input: CombinedPassInput): Promise<CombinedPassResult> {
  const env = requireSarvamEnv();
  const specs: ChatModelSpec[] = chatModelSpecs(env);
  const ctx = {
    admin: input.admin,
    userId: input.userId,
    proofId: input.proofId,
    route: input.route,
  };
  const isRecall = input.event === 'from_memory';

  const jsonState: Record<string, unknown> = {
    event: input.event,
    event_prompt: EVENT_PROMPTS[input.event],
    rubric_excerpt: RUBRIC_EXCERPT,
    skill: input.skillName,
    focus_milestone: input.focusMilestone,
    ladder_can_do: input.ladderCanDo,
    ollie_lang: input.ollieLang,
    plan: input.plan
      ? { minutes_target: input.plan.minutesTarget, if_then: input.plan.ifThenText ?? null }
      : null,
    transcript: input.transcript,
    practice_context: input.practiceContext ?? null,
    is_typed: input.isTyped,
    recall_questions:
      isRecall && input.recallQuestions
        ? input.recallQuestions.map((q) => ({ text_en: q.textEn, expected_fact: q.expectedFact }))
        : null,
  };

  const jsonPromise = callChatJson<CombinedParsed>({
    ctx,
    models: specs,
    system: COMBINED_SYSTEM,
    state: jsonState,
    schemaName: COMBINED_SCHEMA_NAME,
    schema: makeCombinedSchema(),
    maxTokens: 1200,
    temperature: 0.2,
    timeoutMs: 7000,
    deadlineMs: 15_000,
    validate: validateCombinedParsed,
  });

  // Prism batch: 3 choice tiers + 3 safety nouls in one call.
  const prismEvent = isRecall
    ? 'from_memory'
    : input.mode === 'rescue'
      ? 'rescue'
      : input.mode === 'bonus'
        ? 'bonus'
        : input.event;
  const prismState: Record<string, unknown> = {
    event: prismEvent,
    prompt: EVENT_PROMPTS[input.event],
    rubric_anchors: RUBRIC_EXCERPT,
    proof_transcript: input.transcript,
    skill: input.skillName,
    is_typed: input.isTyped,
  };
  if (isRecall) {
    prismState.recall_questions = (input.recallQuestions ?? []).map((q) => ({
      text_en: q.textEn,
      expected_fact: q.expectedFact,
    }));
  }

  const prismPromise = callPrism({
    ctx,
    state: prismState,
    questions: combinedQuestions(isRecall ? 'recall' : 'rescue'),
    timeoutMs: 5000,
    deadlineMs: 10_000,
  });

  const [jsonOutcome, prismOutcome] = await Promise.all([jsonPromise, prismPromise]);

  const tiers = prismOutcome.ok ? parseTiers(prismOutcome.body) : null;
  const safetySignals = prismOutcome.ok ? parseSafety(prismOutcome.body) : null;
  const prismRaw = prismOutcome.ok ? prismOutcome.body : null;

  const modelIds = [...jsonOutcome.modelIds, ...prismOutcome.modelIds];
  const requestIds = [...jsonOutcome.requestIds, ...prismOutcome.requestIds];

  if (!jsonOutcome.ok || !jsonOutcome.value) {
    return {
      evidenceQuote: null,
      struggleQuote: null,
      requiredQuoteValid: input.isTyped,
      shareQuotes: [],
      tiers,
      safetySignals,
      prismRaw,
      jsonFailed: true,
      modelIds: unique(modelIds),
      requestIds: unique(requestIds),
    };
  }

  const parsed = jsonOutcome.value;
  const evidenceQuote = validateQuote(parsed.quotes.evidence, input.transcript);
  const struggleQuote =
    typeof parsed.quotes.struggle === 'string' ? validateQuote(parsed.quotes.struggle, input.transcript) : null;
  const requiredQuoteValid = input.isTyped ? true : evidenceQuote !== null;
  const shareQuotes = validateShareQuotes(parsed.share_quotes, input.transcript);

  return {
    evidenceQuote,
    struggleQuote,
    requiredQuoteValid,
    shareQuotes,
    tiers,
    safetySignals,
    prismRaw,
    jsonFailed: false,
    modelIds: unique(modelIds),
    requestIds: unique(requestIds),
  };
}

/* ------------------------------------------------------------------ */
/* runPhaseB                                                           */
/* ------------------------------------------------------------------ */

export async function runPhaseB(input: PhaseBInput): Promise<PhaseBResult> {
  const ctx = {
    admin: input.admin,
    userId: input.userId,
    proofId: input.proofId,
    route: input.route,
  };

  const state = input.isTyped
    ? {
        event: input.event,
        prompt: EVENT_PROMPTS[input.event],
        rubric_anchors: RUBRIC_EXCERPT,
        proof_text: input.transcript,
        proof_transcript: input.transcript,
        is_typed: true,
        note: 'Typed proof: no Ollie follow-up and no quote requirement; tiers are scored directly from the typed text.',
      }
    : {
        event: input.event,
        prompt: EVENT_PROMPTS[input.event],
        rubric_anchors: RUBRIC_EXCERPT,
        proof_transcript: input.transcript,
        ollie_question: input.questionText,
        answer_transcript: input.answerText,
        is_typed: false,
        quotes: { evidence: input.quotes.evidence, struggle: input.quotes.struggle },
      };

  const outcome = await callPrism({
    ctx,
    state,
    // Phase B always includes the 3 safety nouls alongside the 3 tiers.
    questions: phaseBQuestions(input.isTyped ? 'typed' : 'answer'),
    timeoutMs: 5000,
    deadlineMs: 10_000,
  });

  return {
    tiers: outcome.ok ? parseTiers(outcome.body) : null,
    safetySignals: outcome.ok ? parseSafety(outcome.body) : null,
    prismRaw: outcome.ok ? outcome.body : null,
    modelIds: unique(outcome.modelIds),
    requestIds: unique(outcome.requestIds),
  };
}

/* ------------------------------------------------------------------ */
/* runProofOnlyPrism (Phase A JSON failure / missing follow-up)        */
/* ------------------------------------------------------------------ */

/**
 * Proof-only Prism batch when a voice proof has no usable follow-up/question: grade the proof
 * with the Rescue explain instructions (no answer assumed) plus safety nouls, so Vouch never
 * locks unfair empty-answer tiers. Callers still force needs_witness for the missing follow-up.
 */
export async function runProofOnlyPrism(input: ProofOnlyPrismInput): Promise<ProofOnlyPrismResult> {
  const ctx = {
    admin: input.admin,
    userId: input.userId,
    proofId: input.proofId,
    route: input.route,
  };
  const outcome = await callPrism({
    ctx,
    state: {
      event: input.event,
      prompt: EVENT_PROMPTS[input.event],
      rubric_anchors: RUBRIC_EXCERPT,
      proof_transcript: input.transcript,
      skill: input.skillName,
      focus_milestone: input.focusMilestone,
      is_typed: false,
      mode: input.mode,
    },
    questions: { ...tierQuestions('rescue'), ...safetyQuestions() },
    timeoutMs: 5000,
    deadlineMs: 10_000,
  });
  return {
    tiers: outcome.ok ? parseTiers(outcome.body) : null,
    safetySignals: outcome.ok ? parseSafety(outcome.body) : null,
    prismRaw: outcome.ok ? outcome.body : null,
    modelIds: unique(outcome.modelIds),
    requestIds: unique(outcome.requestIds),
  };
}
