// POST /api/reading/entries/:id/sessions — log pages / minutes / note; advances current page.

import type { LogReadingSessionRequest } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { logReadingSession, logReadingSessionSchema } from '@/lib/services/reading';

export const runtime = 'nodejs';

export const POST = withRoute(
  { auth: 'user', schema: logReadingSessionSchema },
  async ({ user, params, body, getAdmin }) => {
    const result = await logReadingSession(user.id, params.id, body as LogReadingSessionRequest, getAdmin());
    return json(result, { status: 201 });
  },
);
