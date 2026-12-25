// POST /api/proofs/:id/answer — Ollie's follow-up answer (audio, typed ≥8 words, or skipped).
// Accepts multipart/form-data or JSON. Idempotent when the proof already left awaiting_answer.

import { z } from 'zod';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import type { ReceiptResponse } from '@/lib/contracts';
import { submitAnswer } from '@/lib/services/proofs';

export const runtime = 'nodejs';
export const maxDuration = 45;

const paramsSchema = z.object({ id: z.string().uuid() });

export const POST = withRoute({ auth: 'user', params: paramsSchema }, async ({ request, params, user, getAdmin }) => {
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  let formData: FormData | null = null;
  let body: unknown = undefined;

  if (contentType.includes('multipart/form-data')) {
    try {
      formData = await request.formData();
    } catch {
      throw AppError.validation('The answer could not be read. Please try again.');
    }
  } else {
    try {
      body = await request.json();
    } catch {
      throw AppError.validation('Request body must be valid JSON.');
    }
  }

  const result = await submitAnswer({
    userId: user.id,
    proofId: params.id,
    formData,
    json: body,
    idempotencyKey: request.headers.get('idempotency-key'),
    admin: getAdmin(),
  });
  return json<{ receipt: ReceiptResponse }>(result);
});
