import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resetEnvCache } from '@/lib/env';
import { getRecallQuestions, RECALL_AUDIO_URL_TTL_SECONDS } from '@/lib/services/recall';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CHECKIN_ID = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-29T06:00:00.000Z'); // 11:30 IST, same Proof Day 2026-12-29
const EXPIRES_AT = '2026-12-29T06:15:00.000Z';
const PROMPT_ID = '33333333-3333-4333-8333-333333333333';

function fakeAdmin(options: { row?: Record<string, unknown> | null } = {}) {
  const signed: Array<{ path: string; ttl: number }> = [];
  const inserts: unknown[] = [];
  const rpcCalls: string[] = [];

  const chain = (terminal: () => Promise<unknown>) => {
    const object: any = {
      select: () => object,
      eq: () => object,
      is: () => object,
      gt: () => object,
      not: () => object,
      order: () => object,
      limit: () => terminal(),
      maybeSingle: terminal,
    };
    return object;
  };

  const admin = {
    rpc: vi.fn(async (name: string) => {
      rpcCalls.push(name);
      return { data: null, error: null };
    }),
    from: vi.fn((table: string) => {
      if (table === 'crew_members') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { crew_id: 'crew-1', role: 'member' }, error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'checkins') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: CHECKIN_ID,
                  user_id: USER_ID,
                  skill_id: 'skill-1',
                  proof_date: '2026-12-29',
                  mode: 'full',
                  is_bonus: false,
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'proofs') {
        return chain(async () => ({ data: [], error: null }));
      }
      if (table === 'recall_prompts') {
        if (options.row === null) {
          return chain(async () => ({ data: [], error: null }));
        }
        return chain(async () => ({
          data: [
            options.row ?? {
              id: PROMPT_ID,
              questions_json: [
                { textEn: 'What does binary search do?', textNative: 'What does binary search do?', audioPath: 'recall/old/0.mp3' },
                { textEn: 'Why midpoint?', textNative: 'Why midpoint?', audioPath: 'recall/old/1.mp3' },
              ],
              source_proof_ids: ['proof-1', 'proof-2'],
              question_audio_paths_json: ['recall/old/0.mp3', 'recall/old/1.mp3'],
              expires_at: EXPIRES_AT,
            },
          ],
          error: null,
        }));
      }
      throw new Error(`unexpected table ${table}`);
    }),
    storage: {
      from: vi.fn(() => ({
        createSignedUrl: vi.fn(async (path: string, ttl: number) => {
          signed.push({ path, ttl });
          return { data: { signedUrl: `https://signed.example/${path}` }, error: null };
        }),
        upload: vi.fn(async (path: string) => {
          inserts.push({ upload: path });
          return { error: null };
        }),
      })),
    },
  };
  return { admin: admin as unknown as SupabaseClient, signed, inserts, rpcCalls };
}

describe('Cold Recall prompt reuse', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.AI_DISABLED;
    resetEnvCache();
  });

  it('reuses the latest unexpired prompt: re-signs stored audio with no LLM/TTS/budget spend', async () => {
    // Even with AI disabled, an existing unexpired prompt must be reusable (no AI/TTS work).
    process.env.AI_DISABLED = '1';
    resetEnvCache();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const fake = fakeAdmin();
    const result = await getRecallQuestions(USER_ID, { checkinId: CHECKIN_ID }, fake.admin, NOW);
    expect(result).toEqual({
      promptId: PROMPT_ID,
      expiresAt: EXPIRES_AT,
      sourceProofIds: ['proof-1', 'proof-2'],
      questions: [
        {
          textEn: 'What does binary search do?',
          textNative: 'What does binary search do?',
          audioUrl: 'https://signed.example/recall/old/0.mp3',
        },
        {
          textEn: 'Why midpoint?',
          textNative: 'Why midpoint?',
          audioUrl: 'https://signed.example/recall/old/1.mp3',
        },
      ],
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fake.rpcCalls).toEqual([]);
    expect(fake.inserts).toEqual([]);
    expect(fake.signed).toEqual([
      { path: 'recall/old/0.mp3', ttl: RECALL_AUDIO_URL_TTL_SECONDS },
      { path: 'recall/old/1.mp3', ttl: RECALL_AUDIO_URL_TTL_SECONDS },
    ]);
  });

  it('returns null audio URLs when stored paths are missing but still reuses the prompt', async () => {
    process.env.AI_DISABLED = '0';
    resetEnvCache();
    const fake = fakeAdmin({
      row: {
        id: PROMPT_ID,
        questions_json: [
          { textEn: 'Question one?', textNative: 'Question one?' },
          { textEn: 'Question two?', textNative: 'Question two?' },
        ],
        source_proof_ids: ['proof-1'],
        question_audio_paths_json: [null, null],
        expires_at: EXPIRES_AT,
      },
    });
    const result = await getRecallQuestions(USER_ID, { checkinId: CHECKIN_ID }, fake.admin, NOW);
    expect(result.promptId).toBe(PROMPT_ID);
    expect(result.sourceProofIds).toEqual(['proof-1']);
    expect(result.questions.map((q) => q.audioUrl)).toEqual([null, null]);
    expect(fake.signed).toEqual([]);
  });
});
