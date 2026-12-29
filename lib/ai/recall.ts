// Server-only Cold Recall question generator.
//
// With ≥2 earlier scored proofs in the Season, ask the DeepSeek-only structured helper for 2
// questions + expected facts grounded in those proofs (max 2 HTTP calls, bounded deadline).
// With <2 earlier proofs (or any failure, including AI_DISABLED / budget guards), use
// deterministic ladder warm-up questions so Cold Recall never blocks the daily proof flow.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Ladder } from '@/lib/contracts';
import type { EventType, OllieLang } from '@/lib/domain/types';
import { requireSarvamEnv } from '@/lib/env';
import { callChatJson, chatModelSpecs, type ChatValidation } from '@/lib/sarvam/client';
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
export const RECALL_MIN_EXPECTED_FACT_CHARS = 8;
export const RECALL_MIN_GROUNDING_RATIO = 0.6;
export const RECALL_MIN_OVERLAP_TOKENS = 2;

const RECALL_STOPWORDS = new Set([
  'a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'for', 'and', 'or', 'but', 'is', 'are',
  'was', 'were', 'be', 'been', 'being', 'that', 'this', 'these', 'those', 'it', 'its', 'as',
  'by', 'with', 'from', 'into', 'about', 'than', 'then', 'so', 'if', 'not', 'no', 'do', 'does',
  'did', 'has', 'have', 'had', 'will', 'would', 'shall', 'should', 'can', 'could', 'may', 'might',
  'must', 'i', 'you', 'he', 'she', 'we', 'they', 'them', 'his', 'her', 'their', 'our', 'your',
  'my', 'me', 'him', 'us', 'who', 'whom', 'which', 'what', 'when', 'where', 'why', 'how',
]);

/** Meaningful tokens for grounding checks (Unicode-aware, lowercase, stopwords/short tokens dropped). */
export function recallContentTokens(text: string): Set<string> {
  const normalized = String(text ?? '').normalize('NFC').toLowerCase();
  const matches = normalized.match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  const out = new Set<string>();
  for (const token of matches) {
    if (token.length < 2) continue;
    if (RECALL_STOPWORDS.has(token)) continue;
    out.add(token);
  }
  return out;
}

export interface ExpectedFactGrounding {
  ok: boolean;
  ratio: number;
  overlap: number;
  contentTokenCount: number;
  citedCorpusTokenCount: number;
}

/**
 * Ground an expected_fact in ONLY the cited earlier proofs (transcripts + validated quotes):
 * - at least 8 characters,
 * - at least 60% of its content tokens appear in the cited corpus,
 * - at least 2 distinct overlapping content tokens.
 */
export function expectedFactGrounding(
  expectedFact: string,
  citedProofs: readonly RecallEarlierProof[],
): ExpectedFactGrounding {
  const trimmed = typeof expectedFact === 'string' ? expectedFact.trim() : '';
  const factTokens = recallContentTokens(trimmed);
  const corpusTokens = new Set<string>();
  for (const proof of citedProofs) {
    for (const token of recallContentTokens(proof.transcript)) corpusTokens.add(token);
    for (const quote of proof.validatedQuotes ?? []) {
      for (const token of recallContentTokens(quote)) corpusTokens.add(token);
    }
  }
  let overlap = 0;
  for (const token of factTokens) {
    if (corpusTokens.has(token)) overlap += 1;
  }
  const contentTokenCount = factTokens.size;
  const ratio = contentTokenCount > 0 ? overlap / contentTokenCount : 0;
  const ok =
    trimmed.length >= RECALL_MIN_EXPECTED_FACT_CHARS &&
    contentTokenCount > 0 &&
    overlap >= RECALL_MIN_OVERLAP_TOKENS &&
    ratio >= RECALL_MIN_GROUNDING_RATIO;
  return { ok, ratio, overlap, contentTokenCount, citedCorpusTokenCount: corpusTokens.size };
}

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

export function validateRawRecall(
  parsed: unknown,
  earlierProofs: readonly RecallEarlierProof[],
): ChatValidation<RawRecall> {
  const violations: string[] = [];
  if (!isRecord(parsed)) return { ok: false, violations: ['output is not a JSON object'] };

  const earlierById = new Map(earlierProofs.map((proof) => [proof.proofId, proof]));
  let citedProofs: RecallEarlierProof[] = [];
  let normalizedSourceIds: string[] = [];
  let sourceIdsValid = false;

  if (!Array.isArray(parsed.source_proof_ids) || parsed.source_proof_ids.some((id) => typeof id !== 'string')) {
    violations.push('source_proof_ids must be a non-empty array of supplied proof ids');
  } else {
    const ids = (parsed.source_proof_ids as string[]).map((id) => id.trim()).filter(Boolean);
    if (ids.length === 0) {
      violations.push('source_proof_ids must contain at least one supplied proof id');
    } else if (ids.length > 4) {
      violations.push('source_proof_ids must contain at most 4 proof ids');
    } else if (new Set(ids).size !== ids.length) {
      violations.push('source_proof_ids must not repeat proof ids');
    } else {
      const unknown = ids.filter((id) => !earlierById.has(id));
      if (unknown.length > 0) {
        violations.push('source_proof_ids must only contain proof_id values supplied in earlier_proofs');
      } else {
        sourceIdsValid = true;
        normalizedSourceIds = ids;
        citedProofs = ids.map((id) => earlierById.get(id) as RecallEarlierProof);
      }
    }
  }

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
      const expectedFact = typeof question.expected_fact === 'string' ? question.expected_fact.trim() : '';
      if (expectedFact && expectedFact.length < RECALL_MIN_EXPECTED_FACT_CHARS) {
        violations.push(
          `questions[${index}].expected_fact must be at least ${RECALL_MIN_EXPECTED_FACT_CHARS} characters`,
        );
      } else if (expectedFact && sourceIdsValid) {
        const grounding = expectedFactGrounding(expectedFact, citedProofs);
        if (!grounding.ok) {
          violations.push(
            `questions[${index}].expected_fact must be grounded in the cited earlier proofs transcripts/quotes (at least ${Math.round(RECALL_MIN_GROUNDING_RATIO * 100)}% of content tokens and ${RECALL_MIN_OVERLAP_TOKENS} overlapping content tokens)`,
          );
        }
      }
    });
  }

  if (violations.length > 0) return { ok: false, violations };
  // Return normalized/trimmed source ids so downstream subset matching stays consistent with
  // the ids that were actually validated/grounded here.
  return {
    ok: true,
    value: {
      questions: (parsed as { questions: [RawRecallQuestion, RawRecallQuestion] }).questions,
      source_proof_ids: normalizedSourceIds,
    },
  };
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
      timeoutMs: 7000,
      deadlineMs: 15_000,
      // Validator gets the supplied earlier proofs so source ids + expected_fact grounding
      // violations trigger the one repair attempt, then warm-up fallback on failure.
      validate: (parsed) => validateRawRecall(parsed, earlier),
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
      for (const rawId of raw.source_proof_ids) {
        const id = typeof rawId === 'string' ? rawId.trim() : '';
        if (earlierIdSet.has(id) && !sourceProofIds.includes(id)) sourceProofIds.push(id);
      }
      if (sourceProofIds.length === 0) {
        return {
          questions: buildLadderWarmupQuestions(input),
          sourceProofIds: [],
          modelIds: outcome.modelIds,
          requestIds: outcome.requestIds,
          usedFallback: true,
          promptVersion: PROMPTS_VERSION,
        };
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
    // Standardized guard semantics: Cold Recall degrades to the static ladder warm-up for
    // AI_DISABLED / budget / quota / credits and provider failures alike.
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
