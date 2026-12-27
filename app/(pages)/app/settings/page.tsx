import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUserId } from '@/lib/authz';
import { PAGES } from '@/lib/contracts';
import { getCrewSummary } from '@/lib/services/crews';
import { buildSkillSummaries, getOnboardingStatus } from '@/lib/services/profiles';
import { SettingsScreen } from '@/components/settings/SettingsScreen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Settings — Elo',
  description: 'Your name, Ollie language, practice plan, reminders, Crew and data choices in Elo.',
};

/**
 * Settings — wired to real PATCH profile / PATCH plan / DELETE crew / delete account /
 * logout routes. Requires a session, a Crew and finished onboarding.
 */
export default async function SettingsPage() {
  const userId = await getSessionUserId();
  if (!userId) redirect(PAGES.landing);

  const [onboarding, crew] = await Promise.all([
    getOnboardingStatus(userId),
    getCrewSummary(userId),
  ]);
  if (!crew || onboarding.needsOnboarding || !onboarding.plan) redirect(PAGES.onboarding);

  const skills = await buildSkillSummaries(userId, undefined, new Date(), {
    profile: onboarding.profile,
    shelf: onboarding.skills,
  });

  return (
    <SettingsScreen
      profile={onboarding.profile}
      crew={crew}
      plan={onboarding.plan}
      skills={skills}
    />
  );
}
