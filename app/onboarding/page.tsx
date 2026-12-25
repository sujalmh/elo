import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PAGES } from '@/lib/contracts';
import { getSessionUser } from '@/lib/authz';
import { getBootstrap } from '@/lib/services/bootstrap';
import { OnboardingFlow } from '@/components/onboarding/OnboardingFlow';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Set up your Crew — Elo',
  description: 'Find your Crew, pick a skill and build your daily practice plan.',
};

/**
 * Onboarding — Crew gate + 4 steps (skill + level, ladder focus, plan + if-then,
 * language + baseline preview). Reads real bootstrap state server-side.
 */
export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ join?: string | string[] }>;
}) {
  const user = await getSessionUser();
  if (!user) redirect(PAGES.landing);

  const params = await searchParams;
  const rawJoin = Array.isArray(params.join) ? params.join[0] : params.join;
  const joinCode = typeof rawJoin === 'string' && rawJoin.trim() !== '' ? rawJoin.trim() : null;

  const boot = await getBootstrap(user.id);
  if (boot.crew && !boot.needsOnboarding) redirect(PAGES.today);

  return (
    <OnboardingFlow
      initialProfile={boot.profile}
      initialCrew={boot.crew}
      joinCode={joinCode}
    />
  );
}
