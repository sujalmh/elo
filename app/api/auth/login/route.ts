// POST /api/auth/login — public, rate-limited by IP + email hash. Generic failure copy.

import { z } from 'zod';
import type { AuthResponse, LoginRequest } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit, clientIp, hashRateKey } from '@/lib/rateLimit';
import { getSignedInState } from '@/lib/services/bootstrap';

export const runtime = 'nodejs';

export const loginSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(1).max(72),
  })
  .strict() satisfies z.ZodType<LoginRequest>;

function mapLoginError(error: { message?: string; status?: number; code?: string }): AppError {
  const message = (error.message ?? '').toLowerCase();
  if (
    error.status === 429 ||
    error.code === 'over_request_rate_limit' ||
    message.includes('rate limit') ||
    message.includes('too many')
  ) {
    return AppError.rateLimited('Too many sign-in tries. Please wait a few minutes and try again.');
  }
  if (message.includes('email not confirmed') || message.includes('not confirmed')) {
    return AppError.validation('Confirm your email first, then sign in.');
  }
  return new AppError('invalid_credentials', 'Email or password is incorrect.');
}

export const POST = withRoute({ auth: 'public', schema: loginSchema }, async ({ body, request, getSupabase, getAdmin }) => {
  const email = body.email.toLowerCase();
  const ip = clientIp(request);

  const ipLimit = checkRateLimit(`auth:login:ip:${ip}`, 20, 10 * 60_000);
  if (!ipLimit.allowed) {
    throw AppError.rateLimited(`Too many sign-in tries. Please try again in ${ipLimit.retryAfterSec} seconds.`);
  }
  const emailLimit = checkRateLimit(`auth:login:email:${hashRateKey(email)}`, 10, 10 * 60_000);
  if (!emailLimit.allowed) {
    throw AppError.rateLimited(`Too many sign-in tries. Please try again in ${emailLimit.retryAfterSec} seconds.`);
  }

  const supabase = await getSupabase();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: body.password });
  if (error) {
    console.error('[auth/login] signInWithPassword failed', { code: error.code, status: error.status });
    throw mapLoginError(error);
  }
  if (!data.session || !data.user) {
    throw AppError.internal('We could not sign you in. Please try again.');
  }

  const state = await getSignedInState(data.user.id, getAdmin());
  return json<AuthResponse>({ status: 'signed_in', ...state });
});
