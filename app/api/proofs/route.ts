// POST /api/proofs — multipart proof upload (voice or typed) for today's check-in.
// The route only parses multipart; lib/services/proofs.ts enforces every rule.

import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import type { ProofSubmitResponse } from '@/lib/contracts';
import { submitProof } from '@/lib/services/proofs';

export const runtime = 'nodejs';
export const maxDuration = 45;

export const POST = withRoute({ auth: 'crew' }, async ({ request, user, crewId, getAdmin }) => {
  const contentType = request.headers.get('content-type')?.toLowerCase() ?? '';
  if (!contentType.includes('multipart/form-data')) {
    throw AppError.validation('Send the proof as form data.');
  }
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    throw AppError.validation('The upload could not be read. Please try again.');
  }
  const result = await submitProof({
    userId: user.id,
    crewId,
    formData,
    idempotencyKey: request.headers.get('idempotency-key'),
    admin: getAdmin(),
  });
  return json<ProofSubmitResponse>(result);
});
