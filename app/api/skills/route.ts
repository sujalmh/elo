// GET /api/skills — the learner's active skill shelf with weekly stats.
// POST /api/skills — add one skill to the shelf (copies the selected skill's habit plan).

import type { AddSkillRequest, AddSkillResponse, ListSkillsResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { addSkill, addSkillSchema, buildSkillSummaries } from '@/lib/services/profiles';

export const runtime = 'nodejs';
// POST builds a ladder (DeepSeek deadline 26s + writes); keep under the route budget.
export const maxDuration = 45;

export const GET = withRoute({ auth: 'user' }, async ({ user, getAdmin }) => {
  const skills = await buildSkillSummaries(user.id, getAdmin());
  return json<ListSkillsResponse>({ skills });
});

export const POST = withRoute(
  { auth: 'user', schema: addSkillSchema },
  async ({ user, body, getAdmin }) => {
    await enforceRateLimit(getAdmin(), `skills:add:${user.id}`, 10, 60_000);
    const result = await addSkill(user.id, body as AddSkillRequest);
    return json<AddSkillResponse>(result);
  },
);
