// POST /api/activities/:id/respond — in / out / later (+ optional snooze 10/15/30).

import type { ActivityRespondRequest } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { respondActivitySchema, respondToActivity } from '@/lib/services/activities';

export const runtime = 'nodejs';

export const POST = withRoute(
  { auth: 'user', schema: respondActivitySchema },
  async ({ user, params, body, getAdmin }) => {
    const result = await respondToActivity(user.id, params.id, body as ActivityRespondRequest, getAdmin());
    return json(result);
  },
);
