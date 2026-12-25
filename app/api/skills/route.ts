// GET /api/skills — the learner's active skill shelf with weekly stats.
// POST /api/skills — add one skill to the shelf (copies the selected skill's habit plan).

import type { AddSkillRequest, AddSkillResponse, ListSkillsResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { addSkill, addSkillSchema, buildSkillSummaries } from '@/lib/services/profiles';

export const runtime = 'nodejs';

export const GET = withRoute({ auth: 'user' }, async ({ user, getAdmin }) => {
  const skills = await buildSkillSummaries(user.id, getAdmin());
  return json<ListSkillsResponse>({ skills });
});

export const POST = withRoute(
  { auth: 'user', schema: addSkillSchema },
  async ({ user, body }) => {
    const result = await addSkill(user.id, body as AddSkillRequest);
    return json<AddSkillResponse>(result);
  },
);
