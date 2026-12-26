// Server-only Supabase bearer-token auth helpers for native/mobile clients.
// Never import from client components. Access tokens are verified with Supabase Auth on the
// server (`auth.getUser(token)`) and are never logged or echoed in errors.

import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { AppError } from '@/lib/domain/errors';
import { requireSupabaseAuthEnv } from '@/lib/env';

export type BearerHeader =
  | { kind: 'none' }
  | { kind: 'bearer'; token: string };

const BEARER_HEADER = /^bearer(?:\s+(.*))?$/i;

/**
 * Parse an `Authorization` header. Case-insensitive scheme; surrounding whitespace is trimmed.
 * Absent headers and non-Bearer schemes return `{ kind: 'none' }` (cookie auth may still apply).
 * A `Bearer` header with no token returns `{ kind: 'bearer', token: '' }` so routes reject it
 * with 401 instead of silently falling back to cookies.
 */
export function readBearerHeader(header: string | null | undefined): BearerHeader {
  if (typeof header !== 'string') return { kind: 'none' };
  const trimmed = header.trim();
  if (trimmed === '') return { kind: 'none' };

  const match = BEARER_HEADER.exec(trimmed);
  if (!match) return { kind: 'none' };

  return { kind: 'bearer', token: (match[1] ?? '').trim() };
}

/**
 * Build an anon-key Supabase client that sends the access token on every request. The client
 * never persists or refreshes a session; callers pass the token to `resolveBearerSession`.
 */
export function createBearerSupabase(token: string): SupabaseClient {
  const { url, anonKey } = requireSupabaseAuthEnv();
  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
  });
}

export interface BearerSessionDeps {
  /** Test/integration seam: build the Supabase client for a token. */
  clientFactory?: (token: string) => SupabaseClient;
}

export interface BearerSession {
  supabase: SupabaseClient;
  user: User;
}

/**
 * Verify a Supabase bearer access token server-side with `auth.getUser(token)` and return the
 * token-scoped client plus its user. Empty tokens are rejected before any client is built.
 * Any verification failure becomes 401 `unauthorized`; cookie sessions are never consulted.
 */
export async function resolveBearerSession(
  token: string,
  deps: BearerSessionDeps = {},
): Promise<BearerSession> {
  if (typeof token !== 'string' || token.trim() === '') {
    throw AppError.unauthorized();
  }

  const clientFactory = deps.clientFactory ?? createBearerSupabase;
  const supabase = clientFactory(token);

  let result: Awaited<ReturnType<SupabaseClient['auth']['getUser']>>;
  try {
    result = await supabase.auth.getUser(token);
  } catch {
    throw AppError.unauthorized();
  }

  if (result.error || !result.data.user) {
    throw AppError.unauthorized();
  }

  return { supabase, user: result.data.user };
}
