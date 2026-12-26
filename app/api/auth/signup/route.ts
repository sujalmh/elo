// POST /api/auth/signup — public, rate-limited by IP + email hash.
//
// Email confirmation is disabled for the hackathon beta: the user is created already-confirmed
// via the admin API, then signed in through the cookie-scoped client so the session cookie is
// written on this response. The DB trigger creates `profiles` from `user_metadata`.
// Error copy never includes raw Supabase messages.

import { z } from 'zod';
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN } from '@/lib/domain/types';
import type { AuthResponse, MobileSignedInResponse, SignupRequest } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit, clientIp, hashRateKey } from '@/lib/rateLimit';
import { getProfile } from '@/lib/services/profiles';
import { getSignedInState } from '@/lib/services/bootstrap';
import { createStatelessAuthClient, sessionToMobileTokens } from '@/lib/services/mobileAuth';

export const runtime = 'nodejs';

export const signupSchema = z
  .object({
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(72),
    displayName: z.string().trim().min(DISPLAY_NAME_MIN).max(DISPLAY_NAME_MAX),
    consent: z.literal(true),
    age18: z.literal(true),
    client: z.enum(['web', 'mobile']).optional(),
  })
  .strict() satisfies z.ZodType<SignupRequest>;

function mapCreateUserError(error: { message?: string; status?: number; code?: string }): AppError {
  const message = (error.message ?? '').toLowerCase();
  const code = (error.code ?? '').toLowerCase();
  if (
    error.status === 429 ||
    code.includes('rate_limit') ||
    message.includes('rate limit') ||
    message.includes('too many')
  ) {
    return AppError.rateLimited('Too many attempts. Please wait a few minutes and try again.');
  }
  if (
    code.includes('email_exists') ||
    code.includes('user_already_exists') ||
    message.includes('already') ||
    message.includes('registered') ||
    message.includes('exists')
  ) {
    return new AppError('conflict', 'We could not create an account with that email. Try signing in instead.');
  }
  if (message.includes('password') || code.includes('weak_password')) {
    return AppError.validation('Choose a stronger password (at least 8 characters) and try again.');
  }
  if (message.includes('email') || message.includes('invalid') || code.includes('validation')) {
    return AppError.validation('Enter a valid email address and details.');
  }
  return AppError.internal('We could not create your account right now. Please try again.');
}

export const POST = withRoute({ auth: 'public', schema: signupSchema }, async ({ body, request, getSupabase, getAdmin }) => {
  const email = body.email.toLowerCase();
  const ip = clientIp(request);

  const ipLimit = checkRateLimit(`auth:signup:ip:${ip}`, 10, 10 * 60_000);
  if (!ipLimit.allowed) {
    throw AppError.rateLimited(`Too many sign-up tries. Please try again in ${ipLimit.retryAfterSec} seconds.`);
  }
  const emailLimit = checkRateLimit(`auth:signup:email:${hashRateKey(email)}`, 20, 10 * 60_000);
  if (!emailLimit.allowed) {
    throw AppError.rateLimited(`Too many sign-up tries. Please try again in ${emailLimit.retryAfterSec} seconds.`);
  }

  const admin = getAdmin();
  const consentAt = new Date().toISOString();

  // Create an already-confirmed user (email confirmation is on for the project; beta path skips it).
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password: body.password,
    email_confirm: true,
    user_metadata: { display_name: body.displayName, consent_at: consentAt },
  });
  if (createError || !created.user) {
    console.error('[auth/signup] admin.createUser failed', {
      code: createError?.code,
      status: createError?.status,
    });
    throw mapCreateUserError(createError ?? {});
  }

  // Web: sign in through the SSR cookie client so session cookies are set on this response.
  // Mobile: stateless anon client, tokens in the body, no cookie session written.
  const mobile = body.client === 'mobile';
  const supabase = mobile ? createStatelessAuthClient() : await getSupabase();
  const { data: sessionData, error: signInError } = await supabase.auth.signInWithPassword({
    email,
    password: body.password,
  });
  if (signInError) {
    console.error('[auth/signup] post-create sign-in failed', {
      code: signInError.code,
      status: signInError.status,
    });
    throw AppError.internal('Your account was created, but we could not sign you in. Please sign in.');
  }
  if (!sessionData.session || !sessionData.user) {
    // Fallback only: should not happen with an already-confirmed user.
    const fallback: AuthResponse = { status: 'confirm_email', email };
    return json(fallback);
  }

  // The signup trigger inserts the profile row; fall back to an upsert if it is not visible yet.
  try {
    await getProfile(sessionData.user.id, admin);
  } catch (profileError) {
    if (!(profileError instanceof AppError) || profileError.code !== 'not_found') throw profileError;
    const { error: upsertError } = await admin.from('profiles').upsert(
      { id: sessionData.user.id, display_name: body.displayName, consent_at: consentAt },
      { onConflict: 'id', ignoreDuplicates: true },
    );
    if (upsertError) {
      console.error('[auth/signup] profile fallback upsert failed', { code: upsertError.code });
      throw AppError.internal('We could not finish setting up your profile. Please try again.');
    }
  }

  const state = await getSignedInState(sessionData.user.id, admin);
  if (mobile) {
    const tokens = sessionToMobileTokens(sessionData.session);
    return json<MobileSignedInResponse>({ status: 'signed_in', ...state, ...tokens });
  }
  return json<AuthResponse>({ status: 'signed_in', ...state });
});
