// POST /api/auth/mobile/exchange — browser-handoff Google sign-in bridge for the native app.
// Auth: the normal browser session cookie ONLY (withRoute auth:'user' + default same-origin CSRF
// check). Bearer-authenticated callers are rejected, so a mobile token can never mint new tokens
// here. Mints fresh Supabase access + refresh tokens for the signed-in account via the same
// magic-link token-hash exchange as the web Google bridge (no email is sent, no cookies written).
// No request body; rate-limited 10/min per user.

import { readBearerHeader } from '@/lib/auth/bearer';
import type { MobileExchangeResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { json, withRoute } from '@/lib/http';
import { checkRateLimit } from '@/lib/rateLimit';
import { issueMobileTokensForUser } from '@/lib/services/mobileAuth';

export const runtime = 'nodejs';
export const maxDuration = 20;

export const POST = withRoute({ auth: 'user' }, async ({ request, user, getAdmin }) => {
  if (readBearerHeader(request.headers.get('authorization')).kind === 'bearer') {
    throw AppError.unauthorized('Open the sign-in page in your browser to finish Google sign-in.');
  }

  const limit = checkRateLimit(`auth:mobile:exchange:${user.id}`, 10, 60_000);
  if (!limit.allowed) {
    throw AppError.rateLimited(
      `Too many token exchanges. Please try again in ${limit.retryAfterSec} seconds.`,
    );
  }

  const email = typeof user.email === 'string' ? user.email.trim() : '';
  if (!email) {
    throw AppError.validation('This account has no email address to exchange.');
  }

  const tokens = await issueMobileTokensForUser(getAdmin(), email, user.id);
  return json<MobileExchangeResponse>(tokens);
});
