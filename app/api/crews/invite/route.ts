// POST /api/crews/invite — rotate the active Crew's invite code (admin only). The old code
// stops working immediately.

import type { RotateInviteResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { rotateInvite, rotateInviteSchema } from '@/lib/services/crews';

export const runtime = 'nodejs';

export const POST = withRoute({ auth: 'admin', schema: rotateInviteSchema }, async ({ user, crewId }) => {
  const result = await rotateInvite(crewId, user.id);
  return json<RotateInviteResponse>(result);
});
