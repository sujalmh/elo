import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUserId } from '@/lib/authz';
import { PAGES, type SkillOverviewResponse } from '@/lib/contracts';
import { getBootstrap } from '@/lib/services/bootstrap';
import { SkillShelfScreen } from '@/components/skill/SkillShelfScreen';
import { getSkillOverview } from '@/lib/services/skillOverview';
import { ensureSkills } from '@/components/skill/synthesizeSkill';
import { alignOverviewToSummary } from '@/components/skill/overviewFallback';
import {
  fixtureCrewReading,
  fixtureGlobalLeaderboard,
  fixtureProfile,
  fixtureReadingOverview,
  fixtureSkillOverview,
  fixtureSkillSummaries,
  fixtureToday,
} from '@/lib/fixtures';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'My shelf | Elo',
  description:
    'Every skill on your shelf, this week’s tracker, your ladder, practice log and Ollie’s Notebook.',
};

/**
 * My shelf — the painted skill deck and tracker for the selected skill.
 * Signed out → landing. No Crew or unfinished onboarding → /onboarding.
 * Dev-only fixture preview: `/app/skill?preview=1&skill=fx-skill-riya|fx-skill-python|fx-skill-tamil|fx-skill-reading`.
 */
export default async function SkillPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string; skill?: string }>;
}) {
  const params = await searchParams;

  if (process.env.NODE_ENV !== 'production' && params.preview === '1') {
    const chosen =
      fixtureSkillSummaries.find((skill) => skill.id === params.skill) ??
      fixtureSkillSummaries.find((skill) => skill.isSelected) ??
      fixtureSkillSummaries[0];
    const previewSkills = fixtureSkillSummaries.map((skill) => ({
      ...skill,
      isSelected: skill.id === chosen.id,
    }));
    const initialOverview: SkillOverviewResponse = alignOverviewToSummary(
      fixtureSkillOverview,
      chosen,
      fixtureToday,
    );
    return (
      <SkillShelfScreen
        profile={fixtureProfile}
        today={fixtureToday}
        skills={previewSkills}
        preview
        initialOverview={initialOverview}
        previewLeaderboard={fixtureGlobalLeaderboard}
        previewReading={chosen.id === 'fx-skill-reading' ? fixtureReadingOverview : null}
        previewCrewReading={chosen.id === 'fx-skill-reading' ? fixtureCrewReading : null}
      />
    );
  }

  const userId = await getSessionUserId();
  if (!userId) redirect(PAGES.landing);

  const boot = await getBootstrap(userId);
  if (!boot.crew || boot.needsOnboarding || !boot.today) redirect(PAGES.onboarding);

  /* Older backends omit bootstrap.skills; synthesize one summary from today so the shelf still renders. */
  const skills = ensureSkills(boot.skills, boot.today);

  /* Prefetch the selected skill overview on the server so the page arrives complete
     (no second "Opening your shelf" interstitial after the route skeleton). */
  let initialOverview: SkillOverviewResponse | null = null;
  try {
    initialOverview = await getSkillOverview(userId, undefined, new Date(), params.skill ?? null);
  } catch {
    initialOverview = null;
  }

  return (
    <SkillShelfScreen
      profile={boot.profile}
      today={boot.today}
      skills={skills}
      preview={false}
      initialSkillId={params.skill ?? null}
      initialOverview={initialOverview}
    />
  );
}
