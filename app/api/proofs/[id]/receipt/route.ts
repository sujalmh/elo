// GET /api/proofs/:id/receipt — author-only receipt (score, feedback, tracker, share candidates/card).

import { z } from 'zod';
import { json, withRoute } from '@/lib/http';
import type { ReceiptResponse } from '@/lib/contracts';
import { buildReceipt } from '@/lib/services/receipt';

export const runtime = 'nodejs';

const paramsSchema = z.object({ id: z.string().uuid() });

export const GET = withRoute({ auth: 'user', params: paramsSchema }, async ({ params, user, getAdmin }) => {
  const receipt = await buildReceipt(user.id, params.id, getAdmin());
  return json<ReceiptResponse>(receipt);
});
