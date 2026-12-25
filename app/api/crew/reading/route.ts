// GET /api/crew/reading — Crewmates who have a Reading skill and have not opted out
// (`shareReading=false` hides them completely). Current book, pace and finished books.

import type { CrewReadingResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { getCrewReading } from '@/lib/services/reading';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withRoute({ auth: 'crew' }, async ({ user, admin }) => {
  const result = await getCrewReading(user.id, admin);
  return json<CrewReadingResponse>(result);
});
