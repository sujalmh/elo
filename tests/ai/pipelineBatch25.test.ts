import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resetEnvCache } from '@/lib/env';
import { PROMPTS_VERSION, phaseBQuestions, safetyQuestions, tierQuestions } from '@/lib/ai/prompts';
import {
  runPhaseB,
  runProofOnlyPrism,
  runStandardPhaseA,
  type StandardPhaseAInput,
} from '@/lib/ai/pipeline';

const { prismCreate } = vi.hoisted(() => ({ prismCreate: vi.fn() }));

vi.mock('sarvamai', () => ({
  SarvamAIClient: class {
    decisions = { create: prismCreate };
  },
}));

const USER_ID = '11111111-1111-4111-8111-111111111111';
const PROOF_ID = '22222222-2222-4222-8222-222222222222';

function fakeAdmin() {
  const inserted: Array<Record<string, unknown>> = [];
  const admin = {
    rpc: vi.fn(async (name: string) => {
      if (name === 'ai_budget_reserve') {
        return { data: [{ allowed: true, hold_id: 'hold-1', reason: null }], error: null };
      }
      return { data: true, error: null };
    }),
    from: vi.fn((table: string) => {
      if (table !== 'api_usage') throw new Error(`unexpected table ${table}`);
      return {
        insert: vi.fn(async (payload: Record<string, unknown>) => {
          inserted.push(payload);
          return { error: null };
        }),
      };
    }),
  };
  return { admin: admin as unknown as SupabaseClient, inserted };
}

function chatResponse(content: unknown): Response {
  return new Response(
    JSON.stringify({
      id: 'chat-1',
      choices: [{ message: { content: JSON.stringify(content) }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 40 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function prismChoice(choice: '0' | '1' | '2', pTop = 0.9) {
  return { type: 'choice', choice, probabilities: { '0': 0.04, '1': 0.06, '2': pTop } };
}

function prismBody(options: { includeSafety?: boolean; injection?: number; nsfw?: number; onTask?: number } = {}) {
  const answers: Record<string, unknown> = {
    evidence: prismChoice('2', 0.92),
    explain: prismChoice('2', 0.9),
    struggle: prismChoice('1', 0.85),
  };
  if (options.includeSafety !== false) {
    answers.on_task = { type: 'noul', noul: options.onTask ?? 0.95 };
    answers.prompt_injection = { type: 'noul', noul: options.injection ?? 0.05 };
    answers.harassment_nsfw = { type: 'noul', noul: options.nsfw ?? 0.05 };
  }
  return { request_id: 'prism-1', usage: { input_tokens: 120 }, answers };
}

function phaseAInput(overrides: Partial<StandardPhaseAInput> = {}): StandardPhaseAInput {
  return {
    userId: USER_ID,
    proofId: PROOF_ID,
    route: 'POST /api/proofs',
    admin: fakeAdmin().admin,
    event: 'teach_it',
    isTyped: true,
    transcript: 'I practised scales slowly with a metronome today.',
    skillName: 'Guitar',
    focusMilestone: 'Play steadily',
    ladderCanDo: ['I can play scales slowly.'],
    plan: { minutesTarget: 20 },
    ollieLang: 'en-IN',
    recentScores: [7],
    referenceProof: null,
    practiceContext: 'Reading book',
    ...overrides,
  };
}

describe('batch 25 prompts + pipeline helpers', () => {
  const original = { ...process.env };

  beforeEach(() => {
    process.env.SARVAM_API_KEY = 'test-key';
    process.env.AI_DISABLED = '0';
    process.env.SARVAM_CHAT_MODEL = 'deepseekv4.1-flash-1214';
    process.env.SARVAM_FALLBACK_MODEL = 'deepseekv4.1-flash-1214';
    resetEnvCache();
    prismCreate.mockReset();
    prismCreate.mockResolvedValue(prismBody());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...original };
    resetEnvCache();
  });

  it('bumps PROMPTS_VERSION and includes safety nouls in phaseBQuestions for every mode', () => {
    expect(PROMPTS_VERSION).toBe('batch25-v1');
    for (const mode of ['answer', 'typed', undefined] as const) {
      const questions = mode ? phaseBQuestions(mode) : phaseBQuestions();
      expect(Object.keys(questions).sort()).toEqual(
        ['evidence', 'explain', 'on_task', 'prompt_injection', 'harassment_nsfw', 'struggle'].sort(),
      );
      expect(Object.keys(safetyQuestions()).every((key) => key in questions)).toBe(true);
      expect(Object.keys(tierQuestions(mode ?? 'answer')).every((key) => key in questions)).toBe(true);
    }
  });

  it('trims Phase A state to exactly event/ollie_lang/transcript/reference_proof', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      chatResponse({
        quotes: { evidence: 'I practised scales slowly', struggle: null },
        share_quotes: ['I practised scales slowly', 'with a metronome', 'today'],
        followup: { text_en: 'What did you notice?', text_native: 'What did you notice?', target_gap: 'detail' },
        comparison_note: null,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const fake = fakeAdmin();
    const result = await runStandardPhaseA(phaseAInput({ admin: fake.admin, isTyped: true }));
    expect(fetchMock).toHaveBeenCalledTimes(1); // typed → no follow-up TTS
    expect(result.jsonFailed).toBe(false);
    expect(result.followup?.audioPath).toBeNull();
    const body = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
    expect(body.reasoning_effort).toBe('none');
    const state = JSON.parse(body.messages[1].content);
    expect(Object.keys(state).sort()).toEqual(['event', 'ollie_lang', 'reference_proof', 'transcript']);
    expect(state).not.toHaveProperty('event_prompt');
    expect(state).not.toHaveProperty('rubric_excerpt');
    expect(state).not.toHaveProperty('skill');
    expect(state).not.toHaveProperty('recent_scores');
    expect(state).not.toHaveProperty('is_typed');
    expect(prismCreate).toHaveBeenCalledTimes(1);
    const prismQuestions = prismCreate.mock.calls[0]?.[0]?.questions;
    expect(Object.keys(prismQuestions)).toEqual(expect.arrayContaining(['on_task', 'prompt_injection', 'harassment_nsfw']));
  });

  it('runPhaseB asks tiers + safety nouls and returns safetySignals for answer and typed modes', async () => {
    const answerResult = await runPhaseB({
      userId: USER_ID,
      proofId: PROOF_ID,
      route: 'POST /api/proofs/x/answer',
      admin: fakeAdmin().admin,
      event: 'teach_it',
      mode: 'full',
      isTyped: false,
      transcript: 'I practised scales slowly.',
      questionText: 'Why slowly?',
      answerText: 'So each note is clean.',
      quotes: { evidence: 'I practised scales slowly.', struggle: null },
      skillName: 'Guitar',
      focusMilestone: null,
    });
    expect(answerResult.tiers?.evidence.top).toBe(2);
    expect(answerResult.safetySignals).toEqual({ onTask: 0.95, injection: 0.05, nsfw: 0.05 });
    let callBody = prismCreate.mock.calls[0]?.[0];
    expect(Object.keys(callBody.questions).sort()).toEqual(
      ['evidence', 'explain', 'on_task', 'prompt_injection', 'harassment_nsfw', 'struggle'].sort(),
    );
    expect(callBody.state.prompt).toContain("Teach today's idea");
    expect(callBody.state.answer_transcript).toBe('So each note is clean.');

    prismCreate.mockClear();
    prismCreate.mockResolvedValue(prismBody({ injection: 0.92 }));
    const typedResult = await runPhaseB({
      userId: USER_ID,
      proofId: PROOF_ID,
      route: 'POST /api/proofs',
      admin: fakeAdmin().admin,
      event: 'teach_it',
      mode: 'full',
      isTyped: true,
      transcript: 'I typed twenty words about scales and timing today.',
      questionText: '',
      answerText: '',
      quotes: { evidence: null, struggle: null },
      skillName: 'Guitar',
      focusMilestone: null,
    });
    expect(typedResult.safetySignals).toEqual({ onTask: 0.95, injection: 0.92, nsfw: 0.05 });
    callBody = prismCreate.mock.calls[0]?.[0];
    expect(Object.keys(callBody.questions)).toEqual(expect.arrayContaining(['on_task', 'prompt_injection', 'harassment_nsfw']));
    expect(callBody.state.prompt).toContain("Teach today's idea");
    expect(callBody.state.proof_transcript).toContain('twenty words');
  });

  it('runProofOnlyPrism uses rescue explain + safety and never sends an answer transcript', async () => {
    const result = await runProofOnlyPrism({
      userId: USER_ID,
      proofId: PROOF_ID,
      route: 'POST /api/proofs',
      admin: fakeAdmin().admin,
      event: 'teach_it',
      mode: 'full',
      transcript: 'I practised scales slowly with a metronome today.',
      skillName: 'Guitar',
      focusMilestone: null,
    });
    expect(result.tiers?.evidence.top).toBe(2);
    expect(result.safetySignals).toEqual({ onTask: 0.95, injection: 0.05, nsfw: 0.05 });
    const callBody = prismCreate.mock.calls[0]?.[0];
    expect(Object.keys(callBody.questions).sort()).toEqual(
      ['evidence', 'explain', 'on_task', 'prompt_injection', 'harassment_nsfw', 'struggle'].sort(),
    );
    expect(callBody.questions.explain.instructions).toContain('Rescue/Bonus has no follow-up');
    expect(callBody.state).not.toHaveProperty('answer_transcript');
    expect(callBody.state).not.toHaveProperty('ollie_question');
    expect(callBody.state.proof_transcript).toContain('metronome');
  });
});
