// POST /api/cron/activity-calls — per-minute reminder scheduler (external cron trigger).
// Auth: NOT a user session. Requires `Authorization: Bearer <CRON_SECRET>`; constant-time over
// sha256 digests. Never dials while SARVAM_VOICE_CALLS_ENABLED !== '1'; returns counts only.

import type { ActivityCallCronResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { hasValidCronSecret } from '@/lib/auth/cron';
import { json, withRoute } from '@/lib/http';
import { runActivityCallCron } from '@/lib/services/activityCallScheduler';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const POST = withRoute({ auth: 'public', sameOrigin: false }, async ({ request, getAdmin }) => {
  if (!hasValidCronSecret(request)) {
    throw AppError.unauthorized('A valid cron secret is required.');
  }
  const result: ActivityCallCronResponse = await runActivityCallCron(getAdmin(), new Date());
  return json<ActivityCallCronResponse>(result);
});
