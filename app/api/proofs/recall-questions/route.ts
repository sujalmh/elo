// POST /api/proofs/recall-questions — Cold Recall (From Memory) pre-step.
// Generates 2 recall questions (AI or ladder warm-up), TTS audio, and stores a 15-min prompt.

import type { RecallQuestionsRequest, RecallQuestionsResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { getRecallQuestions, recallQuestionsSchema } from '@/lib/services/recall';

export const runtime = 'nodejs';

export const POST = withRoute(
  { auth: 'user', schema: recallQuestionsSchema },
  async ({ user, body, getAdmin }) => {
    const result = await getRecallQuestions(
      user.id,
      body as RecallQuestionsRequest,
      getAdmin(),
    );
    return json<RecallQuestionsResponse>(result);
  },
);
