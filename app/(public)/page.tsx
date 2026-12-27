import { redirect } from 'next/navigation';
import { LandingScreen } from '@/components/landing/LandingScreen';
import { getSessionUserId } from '@/lib/authz';
import { PAGES } from '@/lib/contracts';
import { getAppGate } from '@/lib/services/bootstrap';

export const dynamic = 'force-dynamic';

/**
 * Root entry (`/`).
 *
 * Signed-in learners never see the marketing page: they land on their real
 * tracker (`/app/today`, or `/onboarding` when they still need a Crew or
 * onboarding). If the gate read fails we still send them to `/app/today`,
 * whose own guards route them safely instead of showing a dead end.
 * Signed-out visitors keep the landing page.
 */
export default async function LandingPage() {
  let userId: string | null = null;
  try {
    userId = await getSessionUserId();
  } catch {
    userId = null;
  }

  if (userId) {
    let destination: string = PAGES.today;
    try {
      const gate = await getAppGate(userId);
      destination = !gate.crew || gate.needsOnboarding ? PAGES.onboarding : PAGES.today;
    } catch {
      destination = PAGES.today;
    }
    redirect(destination);
  }

  return <LandingScreen />;
}
