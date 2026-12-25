import { redirect } from 'next/navigation';
import { LandingScreen } from '@/components/landing/LandingScreen';
import { getSessionUser } from '@/lib/authz';
import { PAGES } from '@/lib/contracts';
import { getBootstrap } from '@/lib/services/bootstrap';

export const dynamic = 'force-dynamic';

/**
 * Root entry (`/`).
 *
 * Signed-in learners never see the marketing page: they land on their real
 * tracker (`/app/today`, or `/onboarding` when they still need a Crew or
 * onboarding). If the bootstrap read fails we still send them to `/app/today`,
 * whose own guards route them safely instead of showing a dead end.
 * Signed-out visitors keep the landing page.
 */
export default async function LandingPage() {
  let user = null;
  try {
    user = await getSessionUser();
  } catch {
    user = null;
  }

  if (user) {
    let destination: string = PAGES.today;
    try {
      const boot = await getBootstrap(user.id);
      destination = !boot.crew || boot.needsOnboarding || !boot.today ? PAGES.onboarding : PAGES.today;
    } catch {
      destination = PAGES.today;
    }
    redirect(destination);
  }

  return <LandingScreen />;
}
