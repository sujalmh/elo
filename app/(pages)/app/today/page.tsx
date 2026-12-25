import { redirect } from 'next/navigation';
import { TodayScreen } from '@/components/today/TodayScreen';
import { getSessionUser } from '@/lib/authz';
import { getBootstrap } from '@/lib/services/bootstrap';
import { PAGES } from '@/lib/contracts';
import { fixtureProfile, fixtureToday, fixtureTodayDone, fixtureTodayRest } from '@/lib/fixtures';

export const dynamic = 'force-dynamic';

/**
 * Today — real bootstrap wiring (Day 1).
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
    return <TodayScreen profile={fixtureProfile} today={today} preview />;
  }

  const user = await getSessionUser();
  if (!user) redirect(PAGES.landing);

  const boot = await getBootstrap(user.id);
  if (!boot.crew || boot.needsOnboarding || !boot.today) redirect(PAGES.onboarding);

  return <TodayScreen profile={boot.profile} today={boot.today} preview={false} />;
}
