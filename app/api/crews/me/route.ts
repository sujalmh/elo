// DELETE /api/crews/me — leave the active Crew (own data stays; admin promotion handled in RPC).

import type { LeaveCrewResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { leaveCrew } from '@/lib/services/crews';

export const runtime = 'nodejs';

export const DELETE = withRoute({ auth: 'user' }, async ({ user }) => {
  const result = await leaveCrew(user.id);
  return json<LeaveCrewResponse>(result);
});
