// PATCH /api/skill/focus — pick the active focus milestone from the ladder's can-do items.

import type { UpdateSkillFocusRequest, UpdateSkillFocusResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { updateSkillFocus, updateSkillFocusSchema } from '@/lib/services/profiles';

export const runtime = 'nodejs';

export const PATCH = withRoute(
  { auth: 'user', schema: updateSkillFocusSchema },
  async ({ user, body }) => {
    const skill = await updateSkillFocus(user.id, body as UpdateSkillFocusRequest);
    return json<UpdateSkillFocusResponse>({ skill });
  },
);
