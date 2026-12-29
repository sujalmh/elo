// GET /api/ollie/brief — Ollie's short deterministic daily hello (text + Bulbul audio).
// Auth: user session cookie or Supabase bearer token (withRoute). Text always works; audioUrl is
// null when TTS fails. Rate-limited lightly per user (30/min).

import type { OllieBriefResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { getOllieBrief } from '@/lib/services/ollieBrief';

export const runtime = 'nodejs';
export const maxDuration = 20;

export const GET = withRoute({ auth: 'user' }, async ({ user, getAdmin }) => {
  await enforceRateLimit(getAdmin(), `ollie:brief:${user.id}`, 30, 60_000);
  const result = await getOllieBrief(user.id, getAdmin());
  return json<OllieBriefResponse>(result);
});
