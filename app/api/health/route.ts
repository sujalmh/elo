// GET /api/health — public liveness probe. Never requires secrets: missing Supabase admin
// config reports db 'unconfigured' with ok true; a DB error reports 'error' with ok false.
// No secret values or raw error details leave the server.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { HealthResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { getEnvPresence } from '@/lib/env';
import { json, withRoute } from '@/lib/http';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

const APP_VERSION = '0.1.0';
const DB_PING_TIMEOUT_MS = 2500;

async function checkDb(admin: SupabaseClient): Promise<'ok' | 'error'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('db ping timeout')), DB_PING_TIMEOUT_MS);
    });
    const { error } = await Promise.race([
      Promise.resolve(admin.from('profiles').select('id').limit(1)),
      timeout,
    ]);
    return error ? 'error' : 'ok';
  } catch {
    return 'error';
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export const GET = withRoute({ auth: 'public' }, async () => {
  const presence = getEnvPresence();
  const services: HealthResponse['services'] = {
    sarvamConfigured: presence.sarvam,
    supabaseConfigured: presence.supabase,
  };

  let db: HealthResponse['db'] = 'unconfigured';
  if (presence.supabaseAdmin) {
    try {
      db = await checkDb(createAdminClient());
    } catch (error) {
      console.error('[health] admin client unavailable', {
        code: error instanceof AppError ? error.code : 'unknown',
      });
      db = 'error';
    }
  }

  return json<HealthResponse>({
    ok: db !== 'error',
    db,
    version: APP_VERSION,
    time: new Date().toISOString(),
    services,
  });
});
