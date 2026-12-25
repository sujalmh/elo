// GET /api/crews/invite/[code] — public invite preview (Crew name + member count, no member data).

import { z } from 'zod';
import type { InvitePreviewResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { getInvitePreview } from '@/lib/services/crews';

export const runtime = 'nodejs';

const paramsSchema = z.object({ code: z.string().trim().min(1).max(32) });

export const GET = withRoute({ auth: 'public', params: paramsSchema }, async ({ params }) => {
  const result = await getInvitePreview(params.code);
  return json<InvitePreviewResponse>(result);
});
