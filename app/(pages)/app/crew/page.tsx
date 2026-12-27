import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUserId } from '@/lib/authz';
import { PAGES, type CrewOverviewResponse } from '@/lib/contracts';
import { getOnboardingStatus } from '@/lib/services/profiles';
import { getCrewSummary } from '@/lib/services/crews';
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

  const userId = await getSessionUserId();
  if (!userId) redirect(PAGES.landing);

  // Gate (onboarding status) and overview run together so navigation doesn't wait
  // for a full bootstrap build before starting the Crew read.
  const [onboarding, overviewResult] = await Promise.all([
    getOnboardingStatus(userId),
    getCrewOverview(userId).then(
      (overview) => ({ ok: true as const, overview }),
      (error: unknown) => ({ ok: false as const, error }),
    ),
  ]);

  if (overviewResult.ok) {
    if (onboarding.needsOnboarding) redirect(PAGES.onboarding);
  } else {
    let crew = null;
    try {
      crew = await getCrewSummary(userId);
    } catch {
      crew = null;
    }
    if (!crew || onboarding.needsOnboarding) redirect(PAGES.onboarding);
    console.error('[crew/page] crew overview failed', {
      code: (overviewResult.error as { code?: string } | null)?.code ?? 'unknown',
      userId,
    });
  }

  const overview: CrewOverviewResponse | null = overviewResult.ok ? overviewResult.overview : null;

  return (
    <CrewScreen
      initialOverview={overview}
      profileName={onboarding.profile.displayName}
      appLanguage={onboarding.profile.ollieLang}
      preview={false}
    />
  );
}
