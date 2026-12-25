// POST /api/crews/join — join a Crew by its 6-character invite code.

import type { JoinCrewResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { joinCrew, joinCrewSchema } from '@/lib/services/crews';

export const runtime = 'nodejs';

export const POST = withRoute({ auth: 'user', schema: joinCrewSchema }, async ({ user, body }) => {
  const result = await joinCrew(user.id, body.code);
  return json<JoinCrewResponse>(result);
});
