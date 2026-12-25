// POST /api/webhooks/sarvam/outbound?token=<CALL_WEBHOOK_TOKEN> — Sarvam Instant Outbound outcome.
// Public route: the unguessable token in the URL authenticates the callback (constant-time).
// Correlates via metadata.callJobId / stored attempt_id; never stores transcripts or recordings.

import type { SarvamOutboundWebhookResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { requireCallWebhookToken } from '@/lib/env';
import { json, withRoute } from '@/lib/http';
import { processSarvamOutboundWebhook } from '@/lib/services/activityCalls';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const POST = withRoute({ auth: 'public', sameOrigin: false }, async ({ request, getAdmin }) => {
  const expected = requireCallWebhookToken();
  const token = new URL(request.url).searchParams.get('token') ?? '';
  const { createHash, timingSafeEqual } = await import('node:crypto');
  const given = createHash('sha256').update(token, 'utf8').digest();
  const wanted = createHash('sha256').update(expected, 'utf8').digest();
  if (!token || !timingSafeEqual(given, wanted)) {
    throw AppError.unauthorized('Invalid webhook token.');
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    throw AppError.validation('Webhook body must be valid JSON.');
  }

  const result: SarvamOutboundWebhookResponse = await processSarvamOutboundWebhook(getAdmin(), payload, new Date());
  return json<SarvamOutboundWebhookResponse>(result);
});
