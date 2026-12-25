// POST /api/proofs/:id/cheer — idempotent Cheer from a Crew-mate after the feed unlocks.

import { z } from 'zod';
import { json, withRoute } from '@/lib/http';
import type { CheerResponse } from '@/lib/contracts';
import { cheerProof } from '@/lib/services/witness';

export const runtime = 'nodejs';

const paramsSchema = z.object({ id: z.string().uuid() });

export const POST = withRoute({ auth: 'user', params: paramsSchema }, async ({ params, user, getAdmin }) => {
  const result = await cheerProof(user.id, params.id, getAdmin());
  return json<CheerResponse>(result);
});
