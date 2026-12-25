// POST /api/auth/logout — clears the local Supabase session cookies. Public on purpose so a
// stale/expired session can still sign out; failures to reach Auth never block clearing.

import type { LogoutResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';

export const runtime = 'nodejs';

export const POST = withRoute({ auth: 'public' }, async ({ getSupabase }) => {
  try {
    const supabase = await getSupabase();
    await supabase.auth.signOut({ scope: 'local' });
  } catch (error) {
    console.error('[auth/logout] signOut failed', {
      name: error instanceof Error ? error.name : typeof error,
    });
  }
  return json<LogoutResponse>({ ok: true });
});
