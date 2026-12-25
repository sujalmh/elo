// GET /api/app/bootstrap — one call for the app shell + Today screen.

import type { BootstrapResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { getBootstrap } from '@/lib/services/bootstrap';

export const runtime = 'nodejs';

export const GET = withRoute({ auth: 'user' }, async ({ user }) => {
  const result = await getBootstrap(user.id);
  return json<BootstrapResponse>(result);
});
