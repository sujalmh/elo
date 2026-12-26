// POST /api/auth/mobile/refresh — exchange a Supabase refresh token for a fresh token pair.
// Public, token-in-body (no cookies, no CSRF relevance): native clients send the refresh token
// they received from mobile signup/login and replace BOTH stored tokens with the response.

import { z } from 'zod';
import type { MobileRefreshRequest, MobileRefreshResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit, clientIp, hashRateKey } from '@/lib/rateLimit';
import { refreshMobileSession } from '@/lib/services/mobileAuth';

export const runtime = 'nodejs';

export const mobileRefreshSchema = z
  .object({
    refreshToken: z.string().trim().min(1).max(4096),
  })
  .strict() satisfies z.ZodType<MobileRefreshRequest>;

export const POST = withRoute(
  { auth: 'public', schema: mobileRefreshSchema, sameOrigin: false },
  async ({ body, request }) => {
    const ipLimit = checkRateLimit(`auth:mobile:refresh:ip:${hashRateKey(clientIp(request))}`, 120, 10 * 60_000);
    if (!ipLimit.allowed) {
      throw AppError.rateLimited(
        `Too many session refreshes. Please try again in ${ipLimit.retryAfterSec} seconds.`,
      );
    }
    const tokens = await refreshMobileSession(body.refreshToken);
    return json<MobileRefreshResponse>(tokens);
  },
);
