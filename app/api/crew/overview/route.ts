// GET /api/crew/overview — Crew header, today's board, Season League, Crew streak and gated feed.

import { json, withRoute } from '@/lib/http';
import type { CrewOverviewResponse } from '@/lib/contracts';
import { getCrewOverview } from '@/lib/services/crewOverview';

export const runtime = 'nodejs';

export const GET = withRoute({ auth: 'user' }, async ({ user, getAdmin }) => {
  const result = await getCrewOverview(user.id, getAdmin());
  return json<CrewOverviewResponse>(result);
});
