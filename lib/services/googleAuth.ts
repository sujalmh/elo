// Server-only Google sign-in bridge: verified Firebase identity → Supabase user/profile →
// normal Supabase cookie session (via admin magic-link token + verifyOtp on the cookie client).
//
// Existing email/password users are linked by email (never duplicated, profile never overwritten).
// New users are created already-confirmed with Google display name / avatar in user metadata; the
// `handle_new_user` trigger builds the profile row (with a manual fallback if it is not visible).
// No email is ever sent: `generateLink` only mints the token we immediately exchange for a session.

import type { SupabaseClient, User } from '@supabase/supabase-js';
import { verifyFirebaseIdToken, type FirebaseIdentity } from '@/lib/auth/firebase';
import { AppError } from '@/lib/domain/errors';
import { DISPLAY_NAME_MAX, DISPLAY_NAME_MIN } from '@/lib/domain/types';

const LIST_USERS_PER_PAGE = 1000;
const LIST_USERS_MAX_PAGES = 20;

/* ------------------------------------------------------------------ */
/* Small helpers                                                        */
/* ------------------------------------------------------------------ */

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Display name for a Google-created profile: trimmed/collapsed Google name, else the cleaned email
 * local part, else "Learner"; always 2..24 chars (matches the profiles check constraint).
 */
export function safeDisplayName(name: string | null | undefined, email: string): string {
  const clamp = (value: string): string => {
    const collapsed = value.replace(/\s+/g, ' ').trim();
    return Array.from(collapsed).slice(0, DISPLAY_NAME_MAX).join('').trim();
  };
  const tooShort = (value: string): boolean => Array.from(value).length < DISPLAY_NAME_MIN;

  let candidate = clamp(typeof name === 'string' ? name : '');
  if (tooShort(candidate)) {
    const local = normalizeEmail(email).split('@')[0] ?? '';
    candidate = clamp(local.replace(/[^a-zA-Z0-9]+/g, ' '));
  }
  if (tooShort(candidate)) candidate = 'Learner';
  return candidate;
}

function internalSignInError(): AppError {
  return AppError.internal('We could not sign you in right now. Please try again.');
}

function internalProfileError(): AppError {
  return AppError.internal('We could not finish setting up your profile. Please try again.');
}

function errorInfo(error: unknown): { code?: string; status?: number; message?: string } {
  if (!error || typeof error !== 'object') return {};
  const value = error as { code?: unknown; status?: unknown; message?: unknown };
  return {
    code: typeof value.code === 'string' ? value.code : undefined,
    status: typeof value.status === 'number' ? value.status : undefined,
    message: typeof value.message === 'string' ? value.message : undefined,
  };
}

function isAlreadyRegistered(error: ReturnType<typeof errorInfo>): boolean {
  const code = (error.code ?? '').toLowerCase();
  const message = (error.message ?? '').toLowerCase();
  return (
    code.includes('email_exists') ||
    code.includes('user_already_exists') ||
    message.includes('already') ||
    message.includes('registered') ||
    message.includes('exists')
  );
}

/* ------------------------------------------------------------------ */
/* User lookup / creation                                               */
/* ------------------------------------------------------------------ */

/**
 * Find an existing Supabase auth user by email (case-insensitive) via the admin list API.
 * Paginates 1000 at a time, capped at 20 pages (20k users). Throws internal_error on API failure.
 */
export async function findUserByEmail(admin: SupabaseClient, email: string): Promise<User | null> {
  const wanted = normalizeEmail(email);
  if (!wanted) return null;

  for (let page = 1; page <= LIST_USERS_MAX_PAGES; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: LIST_USERS_PER_PAGE });
    if (error) {
      const info = errorInfo(error);
      console.error('[auth/google] listUsers failed', { code: info.code, status: info.status });
      throw internalSignInError();
    }
    const users = data?.users ?? [];
    const match = users.find((user) => normalizeEmail(user.email ?? '') === wanted);
    if (match) return match;

    // Stop on the pagination metadata GoTrue returns, or on a short page when it is absent.
    const pagination = data as { lastPage?: number; nextPage?: number | null } | null;
    const hasPaginationMeta =
      pagination !== null &&
      (typeof pagination?.lastPage === 'number' || pagination?.nextPage !== undefined);
    if (hasPaginationMeta) {
      if (typeof pagination?.lastPage === 'number' && page >= pagination.lastPage) break;
      if (pagination?.nextPage === null) break;
    } else if (users.length < LIST_USERS_PER_PAGE) {
      break;
    }
  }
  return null;
}

/**
 * Make sure the profile row exists for a Supabase user. Never overwrites an existing profile
 * (display name, avatar colour, onboarding state stay as they are); inserts a minimal row only
 * when the signup trigger's row is missing.
 */
async function ensureProfileRow(admin: SupabaseClient, userId: string, fallbackDisplayName: string): Promise<void> {
  const { data, error } = await admin.from('profiles').select('id').eq('id', userId).maybeSingle();
  if (error) {
    console.error('[auth/google] profile read failed', { code: error.code });
    throw internalProfileError();
  }
  if (data) return;

  const { error: upsertError } = await admin
    .from('profiles')
    .upsert({ id: userId, display_name: fallbackDisplayName }, { onConflict: 'id', ignoreDuplicates: true });
  if (upsertError) {
    console.error('[auth/google] profile fallback insert failed', { code: upsertError.code });
    throw internalProfileError();
  }
}

export interface EnsureUserResult {
  userId: string;
  /** True when this call created the Supabase auth user; false when an existing user was linked. */
  created: boolean;
}

/**
 * Find the Supabase user for a verified Google identity, or create one. Existing users are
 * linked by email and keep their profile untouched. New users get a confirmed account with
 * Google profile metadata; their profile row comes from the DB trigger (or the fallback insert).
 */
export async function ensureSupabaseUser(
  admin: SupabaseClient,
  identity: FirebaseIdentity,
): Promise<EnsureUserResult> {
  const email = normalizeEmail(identity.email);
  const displayName = safeDisplayName(identity.name, email);

  const existing = await findUserByEmail(admin, email);
  if (existing) {
    await ensureProfileRow(admin, existing.id, displayName);
    return { userId: existing.id, created: false };
  }

  const { data: createdData, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: {
      display_name: displayName,
      full_name: identity.name ?? null,
      name: identity.name ?? null,
      picture: identity.picture ?? null,
      avatar_url: identity.picture ?? null,
      provider: 'google',
      email_verified: true,
    },
  });

  if (createError || !createdData?.user) {
    const info = errorInfo(createError);
    if (isAlreadyRegistered(info)) {
      // Race: the account appeared between listUsers and createUser → link it instead.
      const raced = await findUserByEmail(admin, email);
      if (raced) {
        await ensureProfileRow(admin, raced.id, displayName);
        return { userId: raced.id, created: false };
      }
    }
    console.error('[auth/google] createUser failed', { code: info.code, status: info.status });
    throw internalSignInError();
  }

  const userId = createdData.user.id;
  await ensureProfileRow(admin, userId, displayName);
  return { userId, created: true };
}

/* ------------------------------------------------------------------ */
/* Session issuance                                                     */
/* ------------------------------------------------------------------ */

type VerifyOtpResult = Awaited<ReturnType<SupabaseClient['auth']['verifyOtp']>>;
type SupabaseSession = NonNullable<NonNullable<VerifyOtpResult['data']>['session']>;

function sessionResultOf(result: VerifyOtpResult): { userId: string; session: SupabaseSession } | null {
  const data = result.data;
  if (result.error || !data || !data.session || !data.user) return null;
  return { userId: data.user.id, session: data.session };
}

/**
 * Mint a fresh Supabase session for an existing, confirmed user without sending any email.
 * `generateLink({ type: 'magiclink' })` only returns the token hash; `verifyOtp({ token_hash })`
 * on the supplied anon client exchanges it for a real access + refresh session. The caller decides
 * whether that client writes cookies (SSR cookie client) or stays stateless (mobile exchange).
 */
export async function mintSupabaseSessionFromMagicLink(
  admin: SupabaseClient,
  client: SupabaseClient,
  email: string,
  expectedUserId: string,
  scope: 'auth/google' | 'auth/mobile' = 'auth/google',
): Promise<{ userId: string; session: SupabaseSession }> {
  const normalizedEmail = normalizeEmail(email);

  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: 'magiclink',
    email: normalizedEmail,
  });
  const tokenHash = linkData?.properties?.hashed_token;
  if (linkError || !tokenHash) {
    const info = errorInfo(linkError);
    console.error(`[${scope}] generateLink failed`, { code: info.code, status: info.status });
    throw internalSignInError();
  }

  // Primary: `magiclink` token hash. Fallback: `email` token hash (same endpoint, alias type).
  const primary = await client.auth.verifyOtp({ type: 'magiclink', token_hash: tokenHash });
  let result = sessionResultOf(primary);
  if (!result) {
    const firstCode = errorInfo(primary.error).code;
    const fallback = await client.auth.verifyOtp({ type: 'email', token_hash: tokenHash });
    result = sessionResultOf(fallback);
    if (!result) {
      console.error(`[${scope}] verifyOtp failed`, {
        code: errorInfo(fallback.error).code ?? firstCode,
      });
      throw internalSignInError();
    }
  }

  if (result.userId !== expectedUserId) {
    console.error(`[${scope}] session user mismatch`);
    throw internalSignInError();
  }

  return { userId: result.userId, session: result.session };
}

/**
 * Mint a Supabase session on the cookie-scoped client (`supabase`) for an existing, confirmed
 * user, without sending any email. `generateLink` only returns the token hash; `verifyOtp`
 * exchanges it for a session and the SSR client's `setAll` writes auth cookies onto the response.
 */
export async function issueSupabaseCookieSession(
  admin: SupabaseClient,
  supabase: SupabaseClient,
  email: string,
  expectedUserId: string,
): Promise<{ userId: string }> {
  const { userId } = await mintSupabaseSessionFromMagicLink(admin, supabase, email, expectedUserId);
  return { userId };
}

/* ------------------------------------------------------------------ */
/* Orchestration                                                        */
/* ------------------------------------------------------------------ */

export interface GoogleSignInDeps {
  /** Token verifier override (tests). Defaults to `verifyFirebaseIdToken` with live env + Google JWKS. */
  verify?: (idToken: string) => Promise<FirebaseIdentity>;
  admin: SupabaseClient;
  /** Cookie-scoped client from the route (`await getSupabase()`), so verifyOtp writes auth cookies. */
  supabase: SupabaseClient;
}

export interface GoogleSignInResult {
  userId: string;
  created: boolean;
  identity: FirebaseIdentity;
}

/** Verify a Firebase ID token, find-or-create the Supabase user, and issue its cookie session. */
export async function signInWithGoogleIdToken(
  idToken: string,
  deps: GoogleSignInDeps,
): Promise<GoogleSignInResult> {
  const verify = deps.verify ?? ((token: string) => verifyFirebaseIdToken(token));
  const identity = await verify(idToken);
  const { userId, created } = await ensureSupabaseUser(deps.admin, identity);
  await issueSupabaseCookieSession(deps.admin, deps.supabase, identity.email, userId);
  return { userId, created, identity };
}
