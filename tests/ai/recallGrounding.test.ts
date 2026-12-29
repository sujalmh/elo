import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resetEnvCache } from '@/lib/env';
import {
  expectedFactGrounding,
  generateRecallQuestions,
  recallContentTokens,
  validateRawRecall,
  type RecallEarlierProof,
} from '@/lib/ai/recall';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const EARLIER: RecallEarlierProof[] = [
  {
    proofId: 'proof-1',
    proofDate: '2026-12-20',
    event: 'teach_it',
    transcript: 'Binary search halves the sorted array using a midpoint comparison and repeats on one half.',
    validatedQuotes: ['Binary search halves the sorted array'],
    score: 7,
  },
  {
    proofId: 'proof-2',
    proofDate: '2026-12-21',
    event: 'remix',
    transcript: 'I traced the midpoint index and checked the sorted array bounds carefully.',
    validatedQuotes: ['checked the sorted array bounds'],
    score: 8,
  },
];

const VALID_RAW = {
  questions: [
    {
      text_en: 'What does binary search do to the sorted array?',
      text_native: 'What does binary search do to the sorted array?',
      expected_fact: 'Binary search halves the sorted array',
    },
    {
      text_en: 'What did you check about the sorted array bounds?',
      text_native: 'What did you check about the sorted array bounds?',
      expected_fact: 'Checked the sorted array bounds and midpoint index',
    },
  ],
  source_proof_ids: ['proof-1', 'proof-2'],
};

function fakeAdmin() {
  const admin = {
    rpc: vi.fn(async (name: string) => {
      if (name === 'ai_budget_reserve') {
        return { data: [{ allowed: true, hold_id: 'hold-recall', reason: null }], error: null };
      }
      return { data: true, error: null };
    }),
    from: vi.fn(() => ({
      insert: vi.fn(async () => ({ error: null })),
    })),
  };
  return admin as unknown as SupabaseClient;
}

function chatResponse(content: unknown, id = 'recall-chat'): Response {
  return new Response(
    JSON.stringify({
      id,
      choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 120, completion_tokens: 80 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

describe('Cold Recall expected_fact grounding', () => {
  const original = { ...process.env };

  beforeEach(() => {
    process.env.SARVAM_API_KEY = 'test-key';
    process.env.AI_DISABLED = '0';
    process.env.SARVAM_CHAT_MODEL = 'deepseekv4.1-flash-1214';
    process.env.SARVAM_FALLBACK_MODEL = 'deepseekv4.1-flash-1214';
    resetEnvCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...original };
    resetEnvCache();
  });

  it('extracts Unicode content tokens without stopwords/short words', () => {
    expect([...recallContentTokens('The Binary search AND a sorted array!')].sort()).toEqual([
      'array',
      'binary',
      'search',
      'sorted',
    ]);
    expect([...recallContentTokens('मध्य बिंदु और सरणी')].length).toBeGreaterThanOrEqual(2);
  });

  it('requires ≥8 chars, ≥60% content-token coverage and ≥2 overlapping tokens in cited proofs', () => {
    expect(expectedFactGrounding('Binary search halves array', [EARLIER[0]])).toMatchObject({
      ok: true,
      overlap: 4,
      contentTokenCount: 4,
      ratio: 1,
    });
    // Short fact rejected even when tokens overlap.
    expect(expectedFactGrounding('binary', [EARLIER[0]]).ok).toBe(false);
    // Ungrounded invented fact rejected.
    expect(expectedFactGrounding('Quicksort partitions around a random pivot', [EARLIER[0]]).ok).toBe(false);
    // Only 1 overlapping token rejected even with few content tokens.
    expect(expectedFactGrounding('Binary quicksort pivot', [EARLIER[0]]).ok).toBe(false);
    // Quotes also count as grounded corpus.
    expect(expectedFactGrounding('Checked sorted array bounds', [EARLIER[1]])).toMatchObject({ ok: true });
  });

  it('validator rejects empty/unknown/duplicate source ids and ungrounded or too-short expected facts', () => {
    expect(validateRawRecall(VALID_RAW, EARLIER).ok).toBe(true);
    // Padded source ids are normalized/trimmed by the validator itself (and returned trimmed).
    const padded = validateRawRecall(
      { ...VALID_RAW, source_proof_ids: [' proof-1 ', ' proof-2'] },
      EARLIER,
    );
    expect(padded.ok).toBe(true);
    expect(padded.value?.source_proof_ids).toEqual(['proof-1', 'proof-2']);
    expect(validateRawRecall({ ...VALID_RAW, source_proof_ids: [] }, EARLIER).ok).toBe(false);
    expect(validateRawRecall({ ...VALID_RAW, source_proof_ids: ['proof-unknown'] }, EARLIER).ok).toBe(false);
    expect(validateRawRecall({ ...VALID_RAW, source_proof_ids: ['proof-1', 'proof-1'] }, EARLIER).ok).toBe(false);
    const ungrounded = validateRawRecall(
      {
        ...VALID_RAW,
        questions: [
          { ...VALID_RAW.questions[0], expected_fact: 'Quicksort rotates around a random pivot element' },
          VALID_RAW.questions[1],
        ],
      },
      EARLIER,
    );
    expect(ungrounded.ok).toBe(false);
    expect(ungrounded.violations?.some((v) => v.includes('grounded'))).toBe(true);
    const shortFact = validateRawRecall(
      {
        ...VALID_RAW,
        questions: [{ ...VALID_RAW.questions[0], expected_fact: 'biased' }, VALID_RAW.questions[1]],
      },
      EARLIER,
    );
    expect(shortFact.ok).toBe(false);
    // Fact must be grounded only in the *cited* proof(s), not any supplied proof.
    const citesWrongOnly = validateRawRecall(
      {
        questions: [
          {
            text_en: 'What does binary search do?',
            text_native: 'What does binary search do?',
            expected_fact: 'Binary search halves the sorted array',
          },
          VALID_RAW.questions[1],
        ],
        source_proof_ids: ['proof-2'],
      },
      EARLIER,
    );
    expect(citesWrongOnly.ok).toBe(false);
  });

  it('triggers one repair on grounding violation and accepts the repaired grounded output', async () => {
    const ungrounded = {
      ...VALID_RAW,
      questions: [
        { ...VALID_RAW.questions[0], expected_fact: 'Quicksort rotates around a random pivot element' },
        VALID_RAW.questions[1],
      ],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatResponse(ungrounded, 'bad'))
      .mockResolvedValueOnce(chatResponse(VALID_RAW, 'good'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await generateRecallQuestions({
      userId: USER_ID,
      route: 'POST /api/proofs/recall-questions',
      admin: fakeAdmin(),
      ollieLang: 'en-IN',
      skillName: 'Python',
      ladder: null,
      focusMilestone: null,
      earlierProofs: EARLIER,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.usedFallback).toBe(false);
    expect(result.sourceProofIds).toEqual(['proof-1', 'proof-2']);
    expect(result.questions[0].expectedFact).toBe('Binary search halves the sorted array');
    const secondBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body));
    expect(secondBody.messages.some((m: { content: string }) => m.content.includes('strict validator'))).toBe(true);
  });

  it('accepts padded source ids on the first try without silent fallback', async () => {
    const padded = { ...VALID_RAW, source_proof_ids: [' proof-1 ', ' proof-2 '] };
    const fetchMock = vi.fn().mockResolvedValueOnce(chatResponse(padded, 'padded-good'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await generateRecallQuestions({
      userId: USER_ID,
      route: 'POST /api/proofs/recall-questions',
      admin: fakeAdmin(),
      ollieLang: 'en-IN',
      skillName: 'Python',
      ladder: null,
      focusMilestone: null,
      earlierProofs: EARLIER,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.usedFallback).toBe(false);
    expect(result.sourceProofIds).toEqual(['proof-1', 'proof-2']);
  });

  it('falls back to deterministic ladder warm-up when repair still fails grounding', async () => {
    const bad = {
      ...VALID_RAW,
      questions: [
        { ...VALID_RAW.questions[0], expected_fact: 'Quicksort rotates around a random pivot element' },
        VAILD_PLACEHOLDER(),
      ],
      source_proof_ids: ['proof-unknown'],
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(chatResponse(bad, 'bad-1'))
      .mockResolvedValueOnce(chatResponse(bad, 'bad-2'));
    vi.stubGlobal('fetch', fetchMock);
    const result = await generateRecallQuestions({
      userId: USER_ID,
      route: 'POST /api/proofs/recall-questions',
      admin: fakeAdmin(),
      ollieLang: 'en-IN',
      skillName: 'Python',
      ladder: null,
      focusMilestone: 'Explain a loop',
      earlierProofs: EARLIER,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.usedFallback).toBe(true);
    expect(result.sourceProofIds).toEqual([]);
    expect(result.questions[0].expectedFact).toBe('Explain a loop');
  });
});

function VAILD_PLACEHOLDER() {
  return { ...VALID_RAW.questions[1], expected_fact: 'Another ungrounded invented claim entirely' };
}
