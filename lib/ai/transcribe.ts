// Server-only speech-to-text adapter (Saaras v4 via lib/sarvam/client.ts).
//
// Retry once on network/429/5xx, never on 400/401/402/403/422. Final failure →
// AppError('ai_unavailable', 502, retryable) so the route can offer the typed fallback.
// Key terms are derived by the caller and sanitized here (≤50 items, ≤64 chars each).

import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/lib/domain/errors';
import { transcribeWithSarvam } from '@/lib/sarvam/client';
import { estimateAudioDurationSec, sanitizeKeyterms } from '@/lib/ai/validate';

export interface TranscribeAudioInput {
  userId: string;
  proofId: string;
  route: string;
  admin: SupabaseClient;
  bytes: Uint8Array | Buffer;
  mime: string;
  filename?: string;
  keyterms?: string[];
  languageHint?: string | null;
  /** Optional clip duration; when absent, estimated from container bytes for cost accounting. */
  durationSec?: number | null;
}

export interface TranscribeAudioResult {
  transcript: string;
  languageCode: string | null;
  modelId: string;
  requestId: string | null;
}

export const STT_UNAVAILABLE_MESSAGE = 'Ollie couldn’t hear that clearly. Try again.';

/** Defense-in-depth cap for cost accounting (a single proof/answer/voice clip is far shorter). */
export const MAX_STT_AUDIO_SECONDS = 600;

export async function transcribeAudio(input: TranscribeAudioInput): Promise<TranscribeAudioResult> {
  const bytes = input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array(input.bytes);
  const keyterms = sanitizeKeyterms(input.keyterms);

  let audioSeconds: number | null =
    typeof input.durationSec === 'number' && Number.isFinite(input.durationSec) && input.durationSec > 0
      ? Math.min(input.durationSec, MAX_STT_AUDIO_SECONDS)
      : null;
  if (audioSeconds === null) {
    try {
      audioSeconds = estimateAudioDurationSec(bytes, input.mime);
    } catch {
      audioSeconds = null;
    }
  }
  if (audioSeconds !== null) {
    audioSeconds = Math.round(Math.min(Math.max(audioSeconds, 0), MAX_STT_AUDIO_SECONDS) * 1000) / 1000;
  }

  const outcome = await transcribeWithSarvam({
    ctx: {
      admin: input.admin,
      userId: input.userId,
      proofId: input.proofId,
      route: input.route,
    },
    bytes,
    mime: input.mime,
    filename: input.filename,
    keyterms,
    languageHint: input.languageHint ?? null,
    audioSeconds,
    timeoutMs: 8000,
    deadlineMs: 16_500,
  });

  if (!outcome.ok || outcome.transcript === null) {
    throw new AppError('ai_unavailable', STT_UNAVAILABLE_MESSAGE, {
      status: 502,
      retryable: true,
      details: { providerStatus: outcome.status, providerCode: outcome.errorCode },
    });
  }

  return {
    transcript: outcome.transcript.trim(),
    languageCode: outcome.languageCode,
    modelId: outcome.modelId,
    requestId: outcome.requestIds[outcome.requestIds.length - 1] ?? null,
  };
}
