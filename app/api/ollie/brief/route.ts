// GET /api/ollie/brief — Ollie's short deterministic daily hello (text + Bulbul audio).
// Auth: user session cookie or Supabase bearer token (withRoute). Text always works; audioUrl is
// null when TTS fails. Rate-limited lightly per user (30/min).

import type { OllieBriefResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit } from '@/lib/rateLimit';
import { getOllieBrief } from '@/lib/services/ollieBrief';

export const runtime = 'nodejs';
export const maxDuration = 20;

export const GET = withRoute({ auth: 'user' }, async ({ user, getAdmin }) => {
  const limit = checkRateLimit(`ollie:brief:${user.id}`, 30, 60_000);
  if (!limit.allowed) {
    throw new AppError('rate_limited', 'Too many requests. Please wait a moment and try again.', {
      retryable: true,
    });
  }
  const result = await getOllieBrief(user.id, getAdmin());
  return json<OllieBriefResponse>(result);
});
