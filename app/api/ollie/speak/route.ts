// POST /api/ollie/speak — Bulbul TTS for a short Ollie line (≤400 chars spoken).
// Always 200: audioUrl is null when TTS/AI is unavailable so the UI just shows text.

import type { OllieSpeakRequest, OllieSpeakResponse } from '@/lib/contracts';
import { ollieSpeakRequestSchema } from '@/lib/ai/ollie';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { handleOllieSpeak } from '@/lib/services/ollie';

export const runtime = 'nodejs';
export const maxDuration = 30;

export const POST = withRoute(
  { auth: 'user', schema: ollieSpeakRequestSchema },
  async ({ user, body, getAdmin }) => {
    await enforceRateLimit(getAdmin(), `ollie:speak:${user.id}`, 30, 60_000);
    const result = await handleOllieSpeak(user.id, body as OllieSpeakRequest, getAdmin());
    return json<OllieSpeakResponse>(result);
  },
);
