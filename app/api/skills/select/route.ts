// POST /api/skills/select — point Today at one active skill on the shelf.

import type { SelectSkillRequest, SelectSkillResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { selectSkill, selectSkillSchema } from '@/lib/services/profiles';

export const runtime = 'nodejs';

export const POST = withRoute(
  { auth: 'user', schema: selectSkillSchema },
  async ({ user, body }) => {
    const result = await selectSkill(user.id, body as SelectSkillRequest);
    return json<SelectSkillResponse>(result);
  },
);
