// POST /api/proofs/recall-questions — Cold Recall (From Memory) pre-step.
// Generates 2 recall questions (AI or ladder warm-up), TTS audio, and stores a 15-min prompt.

import type { RecallQuestionsRequest, RecallQuestionsResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { getRecallQuestions, recallQuestionsSchema } from '@/lib/services/recall';

export const runtime = 'nodejs';
// Structured chat up to 15s + two sequential question TTS calls (~10.5s each) ≈ 36s.
export const maxDuration = 45;

export const POST = withRoute(
  { auth: 'user', schema: recallQuestionsSchema },
  async ({ user, body, getAdmin }) => {
    await enforceRateLimit(getAdmin(), `recall:questions:${user.id}`, 10, 60_000);
    const result = await getRecallQuestions(
      user.id,
      body as RecallQuestionsRequest,
      getAdmin(),
    );
    return json<RecallQuestionsResponse>(result);
  },
);
