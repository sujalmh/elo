// Server-only Cold Recall question generator.
//
// With ≥2 earlier scored proofs in the Season, ask the fallback LLM (DeepSeek primary, 105B
// fallback) for 2 questions + expected facts grounded in those proofs (one strict repair per
// model). With <2 earlier proofs (or any failure), use deterministic ladder warm-up questions.
// Never throws on provider failure (guard errors propagate via client).

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Ladder } from '@/lib/contracts';
import type { EventType, OllieLang } from '@/lib/domain/types';
import { requireSarvamEnv } from '@/lib/env';
import { callChatJson, chatModelSpecs, isGuardAppError, type ChatValidation } from '@/lib/sarvam/client';
import {
  PROMPTS_VERSION,
  RECALL_SCHEMA,
  RECALL_SCHEMA_NAME,
  RECALL_SYSTEM,
} from '@/lib/ai/prompts';
import { hasNativeScript } from '@/lib/ai/validate';

export interface RecallEarlierProof {
  proofId: string;
  proofDate: string;
  event: EventType | string;
  transcript: string;
  validatedQuotes: string[];
  score: number | null;
}

export interface RecallQuestionDraft {
  textEn: string;
  textNative: string;
  expectedFact: string;
}

export interface GenerateRecallQuestionsInput {
  userId: string;
  route: string;
  admin: SupabaseClient;
  ollieLang: OllieLang;
  skillName: string;
  ladder: Ladder | null;
  focusMilestone: string | null;
  earlierProofs: RecallEarlierProof[];
}

export interface GenerateRecallQuestionsResult {
  questions: [RecallQuestionDraft, RecallQuestionDraft];
  sourceProofIds: string[];
  modelIds: string[];
  requestIds: string[];
  usedFallback: boolean;
  promptVersion: string;
}

const MAX_QUESTION_CHARS = 160;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function trimQuestion(text: string, maxChars = MAX_QUESTION_CHARS): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean.endsWith('?') ? clean : `${clean.replace(/[.?!]+$/, '')}?`;
  const cut = clean.slice(0, maxChars - 1);
  const lastSpace = cut.lastIndexOf(' ');
  const body = (lastSpace > maxChars * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[.?!]+$/, '').trim();
  return `${body}?`;
}

function statementToQuestion(statement: string): string {
  const clean = statement.replace(/\s+/g, ' ').trim().replace(/[.?!]+$/, '');
  const withoutCan = /^i can\s+/i.test(clean) ? clean.replace(/^i can\s+/i, '') : null;
  if (withoutCan) return trimQuestion(`Can you ${withoutCan} without looking at your notes?`);
  return trimQuestion(`Without looking at your notes, can you explain this in your own words: ${clean}?`);
}

function expectedFactFrom(statement: string): string {
  const clean = statement.replace(/\s+/g, ' ').trim();
  if (clean.length <= 160) return clean;
  const cut = clean.slice(0, 160);
  const lastSpace = cut.lastIndexOf(' ');
  return (lastSpace > 100 ? cut.slice(0, lastSpace) : cut).trim();
}

/** Deterministic ladder warm-up questions (textEn === textNative; English). */
export function buildLadderWarmupQuestions(input: {
  skillName: string;
  ladder: Ladder | null;
  focusMilestone: string | null;
}): [RecallQuestionDraft, RecallQuestionDraft] {
  const skill = input.skillName.trim() || 'your skill';
  const canDos = input.ladder ? input.ladder.levels.flatMap((level) => [...level.canDo]) : [];
  const focus =
    input.focusMilestone?.trim() ||
    canDos[0]?.trim() ||
    `I can explain one idea I practised in ${skill}`;
  const secondCandidate =
    canDos.find((item) => item.trim().toLowerCase() !== focus.toLowerCase()) ??
    (input.ladder?.levels[0]?.exampleProof?.trim() ||
      `I can give one example from my practice in ${skill}`);

  const q1 = statementToQuestion(focus);
  const q2 = statementToQuestion(secondCandidate);
  const safeQ2 = q2 === q1 ? trimQuestion(`Without notes, what is one example from your practice in ${skill}?`) : q2;

  return [
    { textEn: q1, textNative: q1, expectedFact: expectedFactFrom(focus) },
    { textEn: safeQ2, textNative: safeQ2, expectedFact: expectedFactFrom(secondCandidate) },
  ];
}

interface RawRecallQuestion {
  text_en: string;
  text_native: string;
  expected_fact: string;
}

interface RawRecall {
  questions: [RawRecallQuestion, RawRecallQuestion];
  source_proof_ids: string[];
}

function validateRawRecall(parsed: unknown): ChatValidation<RawRecall> {
  const violations: string[] = [];
  if (!isRecord(parsed)) return { ok: false, violations: ['output is not a JSON object'] };

  if (!Array.isArray(parsed.questions) || parsed.questions.length !== 2) {
    violations.push('questions must be an array of exactly 2 questions');
  } else {
    parsed.questions.forEach((question, index) => {
      if (!isRecord(question)) {
        violations.push(`questions[${index}] must be an object`);
        return;
      }
      for (const key of ['text_en', 'text_native', 'expected_fact'] as const) {
        const value = question[key];
        if (typeof value !== 'string' || !value.trim()) {
          violations.push(`questions[${index}].${key} must be a non-empty string`);
          continue;
        }
        if (key !== 'expected_fact' && value.trim().length > MAX_QUESTION_CHARS) {
          violations.push(`questions[${index}].${key} exceeds ${MAX_QUESTION_CHARS} characters`);
        }
        if (key !== 'expected_fact' && !value.includes('?')) {
          violations.push(`questions[${index}].${key} must be a question ending with ?`);
        }
      }
    });
  }
  if (!Array.isArray(parsed.source_proof_ids) || parsed.source_proof_ids.some((id) => typeof id !== 'string')) {
    violations.push('source_proof_ids must be an array of strings');
  }

  if (violations.length > 0) return { ok: false, violations };
  return { ok: true, value: parsed as unknown as RawRecall };
}

function ladderSummary(ladder: Ladder | null, skillName: string, focusMilestone: string | null): string {
  const parts: string[] = [];
  if (ladder) {
    for (const level of ladder.levels) {
      parts.push(`Level ${level.n}: ${level.title}`);
    }
  }
  if (focusMilestone) parts.push(`Focus: ${focusMilestone}`);
  if (parts.length === 0) parts.push(skillName);
  return parts.join('; ');
}

export async function generateRecallQuestions(
  input: GenerateRecallQuestionsInput,
): Promise<GenerateRecallQuestionsResult> {
  const earlier = input.earlierProofs.filter((proof) => proof.transcript.trim().length > 0);

  if (earlier.length < 2) {
    return {
      questions: buildLadderWarmupQuestions(input),
      sourceProofIds: [],
      modelIds: [],
      requestIds: [],
      usedFallback: true,
      promptVersion: PROMPTS_VERSION,
    };
  }

  const earlierIds = earlier.map((proof) => proof.proofId);
  const earlierIdSet = new Set(earlierIds);

  try {
    const env = requireSarvamEnv();
    const outcome = await callChatJson<RawRecall>({
      ctx: {
        admin: input.admin,
        userId: input.userId,
        proofId: null,
        route: input.route,
      },
      models: chatModelSpecs(env),
      system: RECALL_SYSTEM,
      state: {
        skill: input.skillName,
        ladder_summary: ladderSummary(input.ladder, input.skillName, input.focusMilestone),
        ollie_lang: input.ollieLang,
        count: 2,
        earlier_proofs: earlier.map((proof) => ({
          proof_id: proof.proofId,
          event: proof.event,
          transcript: proof.transcript,
          validated_quotes: proof.validatedQuotes,
          score: proof.score,
        })),
      },
      schemaName: RECALL_SCHEMA_NAME,
      schema: RECALL_SCHEMA,
      maxTokens: 900,
      temperature: 0.2,
      timeoutMs: 8000,
      validate: validateRawRecall,
    });

    if (outcome.ok && outcome.value) {
      const raw = outcome.value;
      const questions = raw.questions.map((question) => {
        const textEn = trimQuestion(question.text_en);
        const nativeTrimmed = question.text_native.trim();
        const textNative =
          nativeTrimmed && hasNativeScript(nativeTrimmed, input.ollieLang)
            ? trimQuestion(nativeTrimmed)
            : textEn;
        // en-IN: if the model wrote an Indic line as "native", fall back to text_en.
        const finalNative = input.ollieLang === 'en-IN' && !hasNativeScript(textNative, 'en-IN') ? textEn : textNative;
        return {
          textEn,
          textNative: finalNative,
          expectedFact: expectedFactFrom(question.expected_fact),
        };
      }) as [RecallQuestionDraft, RecallQuestionDraft];

      const sourceProofIds: string[] = [];
      for (const id of raw.source_proof_ids) {
        if (earlierIdSet.has(id) && !sourceProofIds.includes(id)) sourceProofIds.push(id);
      }

      return {
        questions,
        sourceProofIds,
        modelIds: outcome.modelIds,
        requestIds: outcome.requestIds,
        usedFallback: false,
        promptVersion: PROMPTS_VERSION,
      };
    }

    return {
      questions: buildLadderWarmupQuestions(input),
      sourceProofIds: [],
      modelIds: outcome.modelIds,
      requestIds: outcome.requestIds,
      usedFallback: true,
      promptVersion: PROMPTS_VERSION,
    };
  } catch (error) {
    // Guard errors (ai_disabled / budget_guard / credits_exhausted) must reach the caller.
    if (isGuardAppError(error)) throw error;
    // Other failures (env missing, provider errors): serve the static ladder warm-up.
    console.error('[ai/recall] fallback to ladder warm-up', {
      code: error instanceof Error && 'code' in error ? String((error as { code?: unknown }).code) : 'error',
    });
    return {
      questions: buildLadderWarmupQuestions(input),
      sourceProofIds: [],
      modelIds: [],
      requestIds: [],
      usedFallback: true,
      promptVersion: PROMPTS_VERSION,
    };
  }
}
