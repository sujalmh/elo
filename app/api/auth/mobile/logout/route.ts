// POST /api/auth/mobile/logout — best-effort revoke of a mobile refresh token.
// Always answers `{ ok: true }` (even for an already-expired/unknown token) so clients can drop
// their local tokens unconditionally. Native clients do not use cookies.

import { z } from 'zod';
import type { MobileLogoutRequest, MobileLogoutResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { revokeMobileSession } from '@/lib/services/mobileAuth';

export const runtime = 'nodejs';

export const mobileLogoutSchema = z
  .object({
    refreshToken: z.string().trim().min(1).max(4096),
  })
  .strict() satisfies z.ZodType<MobileLogoutRequest>;

export const POST = withRoute(
  { auth: 'public', schema: mobileLogoutSchema, sameOrigin: false },
  async ({ body }) => {
    await revokeMobileSession(body.refreshToken);
    return json<MobileLogoutResponse>({ ok: true });
  },
);
