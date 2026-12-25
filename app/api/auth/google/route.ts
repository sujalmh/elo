// POST /api/auth/google — public, rate-limited by IP. Bridges a verified Firebase Google ID
// token into a normal Supabase cookie session (same AuthResponse as /api/auth/login).
//
// Errors: 400 validation_error (bad body), 401 unauthorized (bad/unverified token),
// 429 rate_limited, 503 not_configured (Firebase project id missing) or 503 internal_error
// (Google JWKS / Supabase unavailable). The ID token is never logged.

import { z } from 'zod';
import type { AuthResponse, GoogleAuthRequest } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit, clientIp, hashRateKey } from '@/lib/rateLimit';
import { getSignedInState } from '@/lib/services/bootstrap';
import { signInWithGoogleIdToken } from '@/lib/services/googleAuth';

export const runtime = 'nodejs';

export const googleAuthSchema = z
  .object({
    idToken: z.string().trim().min(20).max(8192),
  })
  .strict() satisfies z.ZodType<GoogleAuthRequest>;

export const POST = withRoute(
  { auth: 'public', schema: googleAuthSchema },
  async ({ body, request, getSupabase, getAdmin }) => {
    const ipLimit = checkRateLimit(`auth-google:ip:${hashRateKey(clientIp(request))}`, 20, 10 * 60_000);
    if (!ipLimit.allowed) {
      throw AppError.rateLimited('Too many Google sign-in attempts. Please wait a minute and try again.');
    }

    const admin = getAdmin();
    const supabase = await getSupabase();
    const { userId } = await signInWithGoogleIdToken(body.idToken, { admin, supabase });

    const state = await getSignedInState(userId, admin);
    return json<AuthResponse>({ status: 'signed_in', ...state });
  },
);
