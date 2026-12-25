// PATCH /api/activities/:id — reschedule / edit / cancel an activity (owner, or creator/Crew admin).

import type { UpdateActivityRequest } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { updateActivity, updateActivitySchema } from '@/lib/services/activities';

export const runtime = 'nodejs';

export const PATCH = withRoute(
  { auth: 'user', schema: updateActivitySchema },
  async ({ user, params, body, getAdmin }) => {
    const result = await updateActivity(user.id, params.id, body as UpdateActivityRequest, getAdmin());
    return json(result);
  },
);
