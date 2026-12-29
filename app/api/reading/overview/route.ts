// GET /api/reading/overview?skillId= — Reading skill shelf, current book, 7-day pace,
// recent sessions, privacy flags and (optional/P1) recommendations.

import type { ReadingOverviewResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { getReadingOverview, shouldIncludeReadingRecommendations } from '@/lib/services/reading';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export const GET = withRoute({ auth: 'user' }, async ({ user, request, getAdmin }) => {
  await enforceRateLimit(getAdmin(), `reading:overview:${user.id}`, 60, 60_000);
  const skillId = request.nextUrl.searchParams.get('skillId');
  const includeRecommendations = shouldIncludeReadingRecommendations(
    request.nextUrl.searchParams.get('recommendations'),
  );
  const result = await getReadingOverview(
    user.id,
    getAdmin(),
    new Date(),
    skillId,
    includeRecommendations,
  );
  return json<ReadingOverviewResponse>(result);
});
