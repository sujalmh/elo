// PATCH /api/skill/focus — set the active focus statement (any 1–300 chars; ladder can-dos are quick picks).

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
