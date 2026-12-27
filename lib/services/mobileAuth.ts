// Server-only mobile auth helpers: stateless Supabase Auth clients for native token sessions.
// Mobile signup/login/refresh return Supabase access + refresh tokens instead of cookie sessions;
// existing API routes accept those access tokens as `Authorization: Bearer <token>`.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { MobileSessionTokens } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { requireSupabaseAuthEnv } from '@/lib/env';
import { mintSupabaseSessionFromMagicLink } from '@/lib/services/googleAuth';

const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Please sign in again.';

/** Subset of a Supabase `Session` needed for the mobile token envelope (keeps tests simple). */
export interface MobileSessionLike {
  access_token?: string | null;
  refresh_token?: string | null;
  expires_in?: number | null;
  expires_at?: number | null;
}

function sessionExpired(): AppError {
  return AppError.unauthorized(SESSION_EXPIRED_MESSAGE);
}

function sessionInternal(): AppError {
  return AppError.internal('We could not start your session right now. Please try again.');
}

/**
 * Stateless anon-key Supabase client: no cookies, no persisted session, no auto refresh.
 * Safe for native token flows and for server-side token verification.
 */
export function createStatelessAuthClient(): SupabaseClient {
  const { url, anonKey } = requireSupabaseAuthEnv();
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

/**
 * Convert a Supabase session into the mobile token envelope. `expiresAt` is Unix epoch
 * milliseconds; `expiresIn` is the token lifetime in seconds (Supabase `expires_in`).
 */
export function sessionToMobileTokens(
  session: MobileSessionLike | null | undefined,
  nowMs: number = Date.now(),
): MobileSessionTokens {
  const accessToken = session?.access_token?.trim();
  const refreshToken = session?.refresh_token?.trim();
  if (!accessToken || !refreshToken) throw sessionInternal();

  const rawExpiresIn = session?.expires_in;
  let expiresIn =
    typeof rawExpiresIn === 'number' && Number.isFinite(rawExpiresIn) && rawExpiresIn > 0
      ? Math.floor(rawExpiresIn)
      : null;
  if (expiresIn === null && typeof session?.expires_at === 'number' && Number.isFinite(session.expires_at)) {
    const remaining = Math.floor(session.expires_at - nowMs / 1000);
    expiresIn = remaining > 0 ? remaining : null;
  }
  if (expiresIn === null) throw sessionInternal();

  return {
    tokenType: 'bearer',
    accessToken,
    refreshToken,
    expiresIn,
    expiresAt: nowMs + expiresIn * 1000,
  };
}

export interface MobileAuthDeps {
  /** Test seam; defaults to a stateless anon client from env. */
  client?: SupabaseClient;
  /** Test seam for `expiresAt`; defaults to `Date.now()`. */
  nowMs?: number;
}

/**
 * Mint fresh mobile bearer tokens for an already signed-in browser (cookie) user, without sending
 * any email. Reuses the same magic-link token-hash → verifyOtp exchange as the web Google bridge,
 * but on a stateless anon client so no cookies are written. Failures surface as safe 500 errors.
 */
export async function issueMobileTokensForUser(
  admin: SupabaseClient,
  email: string,
  expectedUserId: string,
  deps: MobileAuthDeps = {},
): Promise<MobileSessionTokens> {
  const client = deps.client ?? createStatelessAuthClient();
  const { session } = await mintSupabaseSessionFromMagicLink(admin, client, email, expectedUserId, 'auth/mobile');
  return sessionToMobileTokens(session, deps.nowMs);
}

/**
 * Exchange a refresh token for a fresh token pair. Always return BOTH tokens from the session:
 * Supabase may rotate the refresh token. Invalid/expired/revoked tokens → 401 `unauthorized`.
 */
export async function refreshMobileSession(
  refreshToken: string,
  deps: MobileAuthDeps = {},
): Promise<MobileSessionTokens> {
  const token = refreshToken.trim();
  if (!token) throw sessionExpired();

  const client = deps.client ?? createStatelessAuthClient();
  const { data, error } = await client.auth.refreshSession({ refresh_token: token });
  if (error || !data?.session) {
    if (error) {
      console.error('[auth/mobile] refreshSession failed', { code: error.code, status: error.status });
    }
    throw sessionExpired();
  }
  return sessionToMobileTokens(data.session, deps.nowMs);
}

/**
 * Best-effort revoke of a mobile refresh token (refresh → local sign-out so the session is
 * invalidated server-side). Never throws: logout is idempotent from the client's point of view.
 */
export async function revokeMobileSession(
  refreshToken: string,
  deps: Pick<MobileAuthDeps, 'client'> = {},
): Promise<void> {
  const token = refreshToken.trim();
  if (!token) return;

  try {
    const client = deps.client ?? createStatelessAuthClient();
    const { data, error } = await client.auth.refreshSession({ refresh_token: token });
    if (error || !data?.session) return;
    await client.auth.signOut({ scope: 'local' });
  } catch (error) {
    console.error('[auth/mobile] revoke failed', { name: error instanceof Error ? error.name : typeof error });
  }
}
