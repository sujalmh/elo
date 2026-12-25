// POST /api/proofs/:id/share-card — create or refresh the author's Proof Card snapshot.

import { z } from 'zod';
import { json, withRoute } from '@/lib/http';
import type { ShareCardResponse } from '@/lib/contracts';
import { createShareCard, shareCardRequestSchema } from '@/lib/services/shareCards';

export const runtime = 'nodejs';

const paramsSchema = z.object({ id: z.string().uuid() });

export const POST = withRoute(
  { auth: 'user', params: paramsSchema, schema: shareCardRequestSchema },
  async ({ params, body, user, getAdmin }) => {
    const result = await createShareCard(user.id, params.id, body, getAdmin());
    return json<ShareCardResponse>(result);
  },
);
