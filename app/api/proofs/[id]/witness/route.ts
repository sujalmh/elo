// POST /api/proofs/:id/witness — Vouch a Needs a Crewmate proof, or Flag it (reason required).

import { z } from 'zod';
import { json, withRoute } from '@/lib/http';
import { FLAG_REASONS, type FlagReason, type WitnessRequest, type WitnessResponse } from '@/lib/contracts';
import { flagProof, vouchProof } from '@/lib/services/witness';

export const runtime = 'nodejs';

const paramsSchema = z.object({ id: z.string().uuid() });
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('vouch') }).strict(),
  z
    .object({
      action: z.literal('flag'),
      reason: z.enum(FLAG_REASONS as unknown as [FlagReason, ...FlagReason[]]),
    })
    .strict(),
]) satisfies z.ZodType<WitnessRequest>;

export const POST = withRoute(
  { auth: 'user', params: paramsSchema, schema: bodySchema },
  async ({ params, body, user, getAdmin }) => {
    const result =
      body.action === 'vouch'
        ? await vouchProof(user.id, params.id, getAdmin())
        : await flagProof(user.id, params.id, body.reason as (typeof FLAG_REASONS)[number], getAdmin());
    return json<WitnessResponse>(result);
  },
);
