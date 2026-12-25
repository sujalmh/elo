// POST /api/onboarding/complete — saves the skill + ladder + focus, the habit plan, Ollie's
// language, and marks the profile onboarded. Safe to re-run (replaces the active skill's
// ladder/plan); the next stop is Today.

import type { OnboardingCompleteRequest, OnboardingCompleteResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { completeOnboarding, onboardingCompleteSchema } from '@/lib/services/profiles';

export const runtime = 'nodejs';

export const POST = withRoute(
  { auth: 'user', schema: onboardingCompleteSchema },
  async ({ user, body }) => {
    const result = await completeOnboarding(user.id, body as OnboardingCompleteRequest);
    return json<OnboardingCompleteResponse>(result);
  },
);
