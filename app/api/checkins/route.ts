// POST /api/checkins — creates today's single check-in and returns the derived mode
// (full / Rescue / Bonus), full threshold, Show Up tile, cutoff and uploads remaining.

import type { CheckinRequest, CheckinResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { createCheckin, checkinSchema } from '@/lib/services/checkins';

export const runtime = 'nodejs';

export const POST = withRoute(
  { auth: 'user', schema: checkinSchema },
  async ({ user, body }) => {
    const result = await createCheckin(user.id, body as CheckinRequest);
    return json<CheckinResponse>(result);
  },
);
