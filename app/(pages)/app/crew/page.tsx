import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/authz';
import { PAGES, type CrewOverviewResponse } from '@/lib/contracts';
import { getBootstrap } from '@/lib/services/bootstrap';
import { getCrewOverview } from '@/lib/services/crewOverview';
import { fixtureActivities, fixtureCrewOverview, fixtureCrewOverviewLocked } from '@/lib/fixtures';
import { CrewScreen } from '@/components/crew/CrewScreen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Crew — Elo',
  description:
    "Your Crew's board, Season League Ladder, streak and today's proof feed — all in one warm place.",
};

interface CrewPageProps {
  searchParams: Promise<{ preview?: string; state?: string }>;
}

/**
 * Crew — real overview wiring (board, Ladder, streak, feed, Crewmates, invite).
 * Signed out → landing. No Crew or unfinished onboarding → /onboarding.
 * Dev-only fixture preview for design QA: `/app/crew?preview=1&state=locked`.
 */
export default async function CrewPage({ searchParams }: CrewPageProps) {
  const params = await searchParams;

  if (process.env.NODE_ENV !== 'production' && params.preview === '1') {
    return (
      <CrewScreen
        initialOverview={params.state === 'locked' ? fixtureCrewOverviewLocked : fixtureCrewOverview}
        profileName="Riya"
        preview
        previewActivities={fixtureActivities}
      />
    );
  }

  const user = await getSessionUser();
  if (!user) redirect(PAGES.landing);

  const boot = await getBootstrap(user.id);
  if (!boot.crew || boot.needsOnboarding || !boot.today) redirect(PAGES.onboarding);

  let overview: CrewOverviewResponse | null = null;
  try {
    overview = await getCrewOverview(user.id);
  } catch (error) {
    console.error('[crew/page] crew overview failed', {
      code: (error as { code?: string } | null)?.code ?? 'unknown',
      userId: user.id,
    });
  }

  return (
    <CrewScreen
      initialOverview={overview}
      profileName={boot.profile.displayName}
      preview={false}
    />
  );
}
