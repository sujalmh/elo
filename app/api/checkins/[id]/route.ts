// GET /api/checkins/:id — everything the recorder / Ollie ask screen needs for one check-in:
// the log (with signed photo), its own skill + plan, today's event/issue and any existing proof.

import type { CheckinContextResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { getCheckinContext } from '@/lib/services/checkins';

export const runtime = 'nodejs';

export const GET = withRoute({ auth: 'user' }, async ({ user, params, getAdmin }) => {
  const result = await getCheckinContext(user.id, params.id ?? '', getAdmin());
  return json<CheckinContextResponse>(result);
});
