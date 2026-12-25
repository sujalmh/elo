// GET /api/proofs/:id/question — reload-safe "Ollie asks" screen: stored follow-up question,
// short-lived signed Bulbul audio URL, proof summary and the answer path. Author only.

import type { ProofQuestionResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { getProofQuestion } from '@/lib/services/proofs';

export const runtime = 'nodejs';

export const GET = withRoute({ auth: 'user' }, async ({ user, params, getAdmin }) => {
  const result = await getProofQuestion(user.id, params.id ?? '', getAdmin());
  return json<ProofQuestionResponse>(result);
});
