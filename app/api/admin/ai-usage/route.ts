// GET /api/admin/ai-usage?days=7 — AI cost/telemetry summary from `api_usage`.
// Auth: Authorization: Bearer <CRON_SECRET> (constant-time, shared helper with cron routes).
// Runtime-safe before migration 0010: selects `*` so a missing `meta` column never breaks it.

import { AppError } from '@/lib/domain/errors';
import { hasValidCronSecret } from '@/lib/auth/cron';
import { json, withRoute } from '@/lib/http';
import { summarizeAiUsage, type AiUsageRow, type AiUsageSummary } from '@/lib/services/aiUsage';
import { AiUsageReadError, fetchAiUsageRows } from '@/lib/services/aiUsageQuery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export const GET = withRoute({ auth: 'public', sameOrigin: false }, async ({ request, getAdmin }) => {
  if (!hasValidCronSecret(request)) {
    throw AppError.unauthorized('A valid cron secret is required.');
  }

  const rawDays = request.nextUrl.searchParams.get('days');
  let days = 7;
  if (rawDays !== null && rawDays.trim() !== '') {
    const parsed = Number(rawDays);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 90) {
      throw AppError.validation('days must be an integer between 1 and 90.');
    }
    days = parsed;
  }

  const now = new Date();
  const since = new Date(now.getTime() - days * 86_400_000).toISOString();
  let rows: AiUsageRow[];
  try {
    rows = await fetchAiUsageRows(getAdmin(), since);
  } catch (error) {
    console.error('[admin/ai-usage] api_usage read failed', {
      code: error instanceof AiUsageReadError ? error.code : error instanceof Error ? error.name : 'unknown',
    });
    throw AppError.internal('Could not load AI usage. Try again.');
  }

  const summary: AiUsageSummary = summarizeAiUsage(rows, { days, now });
  return json<AiUsageSummary>(summary);
});
