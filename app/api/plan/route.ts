// PATCH /api/plan — edit the active habit plan. Changes apply from the next Proof Day.

import type { UpdatePlanRequest, UpdatePlanResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { updatePlan, updatePlanSchema } from '@/lib/services/profiles';

export const runtime = 'nodejs';

export const PATCH = withRoute(
  { auth: 'user', schema: updatePlanSchema },
  async ({ user, body }) => {
    const result = await updatePlan(user.id, body as UpdatePlanRequest);
    return json<UpdatePlanResponse>(result);
  },
);
