// POST /api/proofs/:id/audio-url — short-lived signed URL for private proof/answer audio.
// Author always; a Crew-mate only after submitting their own proof for that Proof Day.

import { z } from 'zod';
import { json, withRoute } from '@/lib/http';
import { AppError } from '@/lib/domain/errors';
import type { AudioUrlRequest, AudioUrlResponse } from '@/lib/contracts';
import { assertCanViewProof } from '@/lib/authz';

export const runtime = 'nodejs';

const paramsSchema = z.object({ id: z.string().uuid() });
const bodySchema = z.object({ kind: z.enum(['proof', 'answer']) }).strict() satisfies z.ZodType<AudioUrlRequest>;
const AUDIO_BUCKET = 'proof-audio';
const SIGNED_URL_TTL_SECONDS = 300;

export const POST = withRoute(
  { auth: 'user', params: paramsSchema, schema: bodySchema },
  async ({ params, body, user, getAdmin }) => {
    const admin = getAdmin();
    const { data, error } = await admin
      .from('proofs')
      .select('id, user_id, crew_id, proof_date, status, is_bonus, audio_path, answer_audio_path')
      .eq('id', params.id)
      .maybeSingle();
    if (error) {
      console.error('[audio-url] proof read failed', { code: error.code });
      throw AppError.internal('We could not open that recording right now. Please try again.');
    }
    if (!data) throw AppError.notFound("We couldn't find that proof.");
    const proof = data as {
      id: string;
      user_id: string;
      crew_id: string;
      proof_date: string;
      status: 'draft' | 'uploaded' | 'transcribing' | 'phase_a' | 'awaiting_answer' | 'scoring' | 'scored' | 'needs_witness' | 'rejected' | 'failed' | 'void';
      is_bonus: boolean;
      audio_path: string | null;
      answer_audio_path: string | null;
    };
    await assertCanViewProof(
      user.id,
      {
        id: proof.id,
        user_id: proof.user_id,
        crew_id: proof.crew_id,
        proof_date: proof.proof_date,
        status: proof.status,
        is_bonus: proof.is_bonus,
      },
      admin,
    );
    const path = body.kind === 'answer' ? proof.answer_audio_path : proof.audio_path;
    if (!path) throw AppError.notFound("We couldn't find that recording.");
    const { data: signed, error: signError } = await admin.storage
      .from(AUDIO_BUCKET)
      .createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
    if (signError || !signed?.signedUrl) {
      console.error('[audio-url] signed URL failed', { code: (signError as { statusCode?: string } | null)?.statusCode });
      throw new AppError('ai_unavailable', 'We could not open that recording right now. Please try again.', {
        retryable: true,
      });
    }
    return json<AudioUrlResponse>({ url: signed.signedUrl, expiresInSeconds: SIGNED_URL_TTL_SECONDS });
  },
);
