import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/authz';
import { PAGES } from '@/lib/contracts';
import { getBootstrap } from '@/lib/services/bootstrap';
import { ensureSkills } from '@/components/skill/synthesizeSkill';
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
  const user = await getSessionUser();
  if (!user) redirect(PAGES.landing);

  const boot = await getBootstrap(user.id);
  if (!boot.crew || boot.needsOnboarding || !boot.today) redirect(PAGES.onboarding);

  return (
    <SettingsScreen
      profile={boot.profile}
      crew={boot.crew}
      plan={boot.today.plan}
      skills={ensureSkills(boot.skills, boot.today)}
    />
  );
}
