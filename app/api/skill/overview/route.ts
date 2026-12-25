// GET /api/skill/overview — Skill tab: active skill/plan, Season stats, practice log, Notebook, 2-min plan.

import { json, withRoute } from '@/lib/http';
import type { SkillOverviewResponse } from '@/lib/contracts';
import { getSkillOverview } from '@/lib/services/skillOverview';

export const runtime = 'nodejs';

export const GET = withRoute({ auth: 'user' }, async ({ user, getAdmin }) => {
  const result = await getSkillOverview(user.id, getAdmin());
  return json<SkillOverviewResponse>(result);
});
