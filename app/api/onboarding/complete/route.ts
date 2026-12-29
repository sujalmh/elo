// POST /api/onboarding/complete — saves 1–5 shelf skills (ladder + focus each), one shared
// habit plan, Ollie's language, and marks the profile onboarded. Safe to re-run (same-name
// active skills are updated). Missing ladders are built by Ollie (template fallback).

import type { OnboardingCompleteResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { enforceRateLimit } from '@/lib/rateLimit';
import { completeOnboarding, onboardingCompleteSchema } from '@/lib/services/profiles';

export const runtime = 'nodejs';
export const maxDuration = 45;

export const POST = withRoute(
  { auth: 'user', schema: onboardingCompleteSchema },
  async ({ user, body, getAdmin }) => {
    await enforceRateLimit(getAdmin(), `onboarding:complete:${user.id}`, 6, 10 * 60_000);
    const result = await completeOnboarding(user.id, body);
    return json<OnboardingCompleteResponse>(result);
  },
);
