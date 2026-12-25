// POST /api/ollie/speak — Bulbul TTS for a short Ollie line (≤400 chars spoken).
// Always 200: audioUrl is null when TTS/AI is unavailable so the UI just shows text.

import type { OllieSpeakRequest, OllieSpeakResponse } from '@/lib/contracts';
import { ollieSpeakRequestSchema } from '@/lib/ai/ollie';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit } from '@/lib/rateLimit';
import { handleOllieSpeak } from '@/lib/services/ollie';

export const runtime = 'nodejs';
export const maxDuration = 30;

export const POST = withRoute(
  { auth: 'user', schema: ollieSpeakRequestSchema },
  async ({ user, body, getAdmin }) => {
    const limit = checkRateLimit(`ollie:speak:${user.id}`, 30, 60_000);
    if (!limit.allowed) {
      throw new AppError('rate_limited', 'Too many requests. Please wait a moment and try again.', { retryable: true });
    }
    const result = await handleOllieSpeak(user.id, body as OllieSpeakRequest, getAdmin());
    return json<OllieSpeakResponse>(result);
  },
);
