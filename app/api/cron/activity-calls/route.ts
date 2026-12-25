// POST /api/cron/activity-calls — per-minute reminder scheduler (external cron trigger).
// Auth: NOT a user session. Requires `Authorization: Bearer <CRON_SECRET>`; constant-time over
// sha256 digests. Never dials while SARVAM_VOICE_CALLS_ENABLED !== '1'; returns counts only.

import { createHash, timingSafeEqual } from 'node:crypto';
import type { ActivityCallCronResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { requireCronSecret } from '@/lib/env';
import { json, withRoute } from '@/lib/http';
import { runActivityCallCron } from '@/lib/services/activityCallScheduler';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

function hasValidCronSecret(request: Request): boolean {
  const header = request.headers.get('authorization');
  if (!header) return false;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header);
  if (!match) return false;
  const expected = requireCronSecret();
  return timingSafeEqual(sha256(match[1]), sha256(expected));
}

export const POST = withRoute({ auth: 'public', sameOrigin: false }, async ({ request, getAdmin }) => {
  if (!hasValidCronSecret(request)) {
    throw AppError.unauthorized('A valid cron secret is required.');
  }
  const result: ActivityCallCronResponse = await runActivityCallCron(getAdmin(), new Date());
  return json<ActivityCallCronResponse>(result);
});
