// POST /api/ollie/chat — one Ollie voice-agent turn (onboarding / coach / progress).
// Text always works (deterministic fallback when AI is off or fails); audioUrl is null on TTS failure.
// Rate-limited per user via the shared DB-backed limiter (in-memory fallback before migration).

import type { OllieChatRequest, OllieChatResponse } from '@/lib/contracts';
import { ollieChatRequestSchema } from '@/lib/ai/ollie';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { handleOllieChat } from '@/lib/services/ollie';

export const runtime = 'nodejs';
export const maxDuration = 30;

export const POST = withRoute(
  { auth: 'user', schema: ollieChatRequestSchema },
  async ({ user, body, getAdmin }) => {
    await enforceRateLimit(getAdmin(), `ollie:${user.id}`, 20, 60_000);
    const result = await handleOllieChat(user.id, body as unknown as OllieChatRequest, getAdmin());
    return json<OllieChatResponse>(result);
  },
);
