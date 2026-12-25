// POST /api/proofs/:id/retry — one manual retry of a technical-failed proof take.
// Reuses the stored audio in the private bucket; never reserves or refunds an upload.

import { z } from 'zod';
import { json, withRoute } from '@/lib/http';
import type { ProofSubmitResponse } from '@/lib/contracts';
import { retryProof } from '@/lib/services/proofs';

export const runtime = 'nodejs';
export const maxDuration = 45;

const paramsSchema = z.object({ id: z.string().uuid() });

export const POST = withRoute({ auth: 'user', params: paramsSchema }, async ({ params, user, getAdmin }) => {
  const result = await retryProof({ userId: user.id, proofId: params.id, admin: getAdmin() });
  return json<ProofSubmitResponse>(result);
});
