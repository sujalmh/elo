// GET /api/activities?from=YYYY-MM-DD&to=YYYY-MM-DD — my individual + Crew group activities.
// POST /api/activities — create a one-off individual skill activity or a Crew group activity.

import type { ActivityListResponse, CreateActivityRequest } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { createActivity, createActivitySchema, listActivities } from '@/lib/services/activities';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = withRoute({ auth: 'user' }, async ({ user, membership, request, getAdmin }) => {
  const from = request.nextUrl.searchParams.get('from') ?? undefined;
  const to = request.nextUrl.searchParams.get('to') ?? undefined;
  const result = await listActivities(user.id, membership, { from, to }, getAdmin());
  return json<ActivityListResponse>(result);
});

export const POST = withRoute(
  { auth: 'user', schema: createActivitySchema },
  async ({ user, membership, body, getAdmin }) => {
    const result = await createActivity(user.id, body as CreateActivityRequest, membership, getAdmin());
    return json(result, { status: 201 });
  },
);
