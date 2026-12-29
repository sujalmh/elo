import { redirect } from 'next/navigation';
import { TodayScreen } from '@/components/today/TodayScreen';
import { ensureSkills } from '@/components/skill/synthesizeSkill';
import { getSessionUserId } from '@/lib/authz';
import { getBootstrap } from '@/lib/services/bootstrap';
import { getCrewOverview } from '@/lib/services/crewOverview';
import { PAGES } from '@/lib/contracts';
import {
  fixtureActivities,
  fixtureCrewOverview,
  fixtureProfile,
  fixtureSkillSummaries,
  fixtureToday,
  fixtureTodayDone,
  fixtureTodayRest,
} from '@/lib/fixtures';

export const dynamic = 'force-dynamic';

/**
 * Today — real bootstrap wiring (multi-skill deck + Crew teaser).
 * Signed out → landing. No Crew or unfinished onboarding → /onboarding.
 * Dev-only fixture preview for design QA: `/app/today?preview=1&state=rest|done|due`.
 */
export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ preview?: string; state?: string }>;
}) {
  const params = await searchParams;

  if (process.env.NODE_ENV !== 'production' && params.preview === '1') {
    const today =
      params.state === 'rest'
        ? fixtureTodayRest
        : params.state === 'done'
          ? fixtureTodayDone
          : params.state === 'due'
            ? { ...fixtureToday, reminderDue: true }
            : fixtureToday;
    return (
      <TodayScreen
        profile={fixtureProfile}
        today={today}
        skills={fixtureSkillSummaries}
        preview
        previewActivities={fixtureActivities}
        crewOverview={fixtureCrewOverview}
      />
    );
  }

  const userId = await getSessionUserId();
  if (!userId) redirect(PAGES.landing);

  const [boot, crewOverview] = await Promise.all([
    getBootstrap(userId),
    getCrewOverview(userId).catch(() => null),
  ]);
  if (!boot.crew || boot.needsOnboarding || !boot.today) redirect(PAGES.onboarding);

  /* Older backends omit bootstrap.skills; synthesize one summary from today so the page still renders. */
  const skills = ensureSkills(boot.skills, boot.today);

  return (
    <TodayScreen
      profile={boot.profile}
      today={boot.today}
      skills={skills}
      preview={false}
      crewOverview={crewOverview}
    />
  );
}
