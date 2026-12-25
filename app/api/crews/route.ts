// POST /api/crews — create a Crew and become its admin (one active Crew per user).
// PATCH /api/crews — rename the caller's active Crew (admin only).

import type { CreateCrewResponse, RenameCrewResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { createCrew, createCrewSchema, renameCrew, renameCrewSchema } from '@/lib/services/crews';

export const runtime = 'nodejs';

export const POST = withRoute({ auth: 'user', schema: createCrewSchema }, async ({ user, body }) => {
  const result = await createCrew(user.id, body.name);
  return json<CreateCrewResponse>(result);
});

export const PATCH = withRoute({ auth: 'admin', schema: renameCrewSchema }, async ({ user, crewId, body }) => {
  const result = await renameCrew(crewId, user.id, body.name);
  return json<RenameCrewResponse>(result);
});
