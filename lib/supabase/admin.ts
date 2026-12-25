// Server-only service-role Supabase client. Never import from client components.
// Bypasses RLS, so callers must authorize with `lib/authz.ts` first (or be `withRoute`).
// The client is created lazily on first use so module import never needs env or secrets.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAdminEnv } from '@/lib/env';

let adminClient: SupabaseClient | null = null;

/** Shared service-role client for the current server process. Throws EnvNotConfiguredError if unset. */
export function createAdminClient(): SupabaseClient {
  if (!adminClient) {
    const { url, serviceRoleKey } = requireSupabaseAdminEnv();
    adminClient = createClient(url, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
  }
  return adminClient;
}

/** Test seam: drop the memoized client (e.g. after changing env between tests). */
export function resetAdminClient(): void {
  adminClient = null;
}
