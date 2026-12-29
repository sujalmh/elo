// GET /api/cron/retention — daily retention job (architecture §5.6, §8).
// Auth: NOT a user session. Requires `Authorization: Bearer <CRON_SECRET>`; the comparison is
// constant-time over sha256 digests so neither the secret value nor its length leaks.
// Missing/invalid header → 401 `unauthorized`. If CRON_SECRET is not configured on the server,
// `requireCronSecret()` raises 503 `not_configured` naming only the env var.
// Vercel Cron (vercel.json) or `scripts/cleanup.ts` calls this job; no Vercel config lives here.

import type { RetentionResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { hasValidCronSecret } from '@/lib/auth/cron';
import { json, withRoute } from '@/lib/http';
import { runRetention } from '@/lib/services/retention';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = withRoute({ auth: 'public', sameOrigin: false }, async ({ request, getAdmin }) => {
  if (!hasValidCronSecret(request)) {
    throw AppError.unauthorized('A valid cron secret is required.');
  }

  const result: RetentionResponse = await runRetention(getAdmin());
  return json<RetentionResponse>(result);
});
