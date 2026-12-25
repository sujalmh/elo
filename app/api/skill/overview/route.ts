// GET /api/skill/overview — Skill tab for the selected shelf skill (or ?skillId=):
// skill/plan, Season stats, last-7-day minutes, practice log (incl. photo/note and logs without
// a proof), Notebook entries for that skill, and the 2-min plan.

import { json, withRoute } from '@/lib/http';
import type { SkillOverviewResponse } from '@/lib/contracts';
import { getSkillOverview } from '@/lib/services/skillOverview';

export const runtime = 'nodejs';

export const GET = withRoute({ auth: 'user' }, async ({ user, request, getAdmin }) => {
  const skillId = request.nextUrl.searchParams.get('skillId');
  const result = await getSkillOverview(user.id, getAdmin(), new Date(), skillId);
  return json<SkillOverviewResponse>(result);
});
