/**
 * Manual retention run — same job as `GET /api/cron/retention` (architecture §5.6, §8):
 * expires proof audio after 30 days, purges old recall prompts / idempotency keys after 24h,
 * and analytics + api_usage after 90 days.
 *
 *   bun scripts/cleanup.ts
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY. Safe to re-run (idempotent).
 */
import { runRetention } from '../lib/services/retention';
import { createAdminClient } from '../lib/supabase/admin';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function main(): Promise<void> {
  try {
    const admin = createAdminClient();
    const result = await runRetention(admin);
    console.log(`cleanup: deletedObjects=${result.deletedObjects} purgedRows=${result.purgedRows}`);
  } catch (error) {
    console.error(`cleanup: failed — ${errorMessage(error)}`);
    process.exitCode = 1;
  }
}

await main();
