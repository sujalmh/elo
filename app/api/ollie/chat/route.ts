// POST /api/ollie/chat — one Ollie voice-agent turn (onboarding / coach / progress).
// Text always works (deterministic fallback when AI is off or fails); audioUrl is null on TTS failure.

import type { OllieChatRequest, OllieChatResponse } from '@/lib/contracts';
import { ollieChatRequestSchema } from '@/lib/ai/ollie';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit } from '@/lib/rateLimit';
import { handleOllieChat } from '@/lib/services/ollie';

export const runtime = 'nodejs';
export const maxDuration = 30;

export const POST = withRoute(
  { auth: 'user', schema: ollieChatRequestSchema },
  async ({ user, body, getAdmin }) => {
    const limit = checkRateLimit(`ollie:${user.id}`, 20, 60_000);
    if (!limit.allowed) {
      throw new AppError('rate_limited', 'Too many requests. Please wait a moment and try again.', { retryable: true });
    }
    const result = await handleOllieChat(user.id, body as unknown as OllieChatRequest, getAdmin());
    return json<OllieChatResponse>(result);
  },
);
