import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PAGES } from '@/lib/contracts';
import { getSessionUserId } from '@/lib/authz';
import { getAppGate } from '@/lib/services/bootstrap';
import { fixtureCrew, fixtureProfile } from '@/lib/fixtures';
import { OnboardingFlow } from '@/components/onboarding/OnboardingFlow';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Set up your shelf | Elo',
  description: 'Tell Ollie what you want to get better at and set your practice rhythm.',
};

/**
 * Onboarding — Crew gate (create or join) then a conversation with Ollie that
 * builds the learner's shelf (skills + practice plan). Reads real bootstrap
 * state server-side.
 *
 * Dev preview (development only):
 * - `?preview=1` renders the flow with fixture profile and simulated Crew (no auth, no APIs).
 * - `?preview=1&step=chat` jumps past the Crew gate straight to the chat.
 */
export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ join?: string | string[]; preview?: string; step?: string }>;
}) {
  const params = await searchParams;
  const rawJoin = Array.isArray(params.join) ? params.join[0] : params.join;
  const joinCode = typeof rawJoin === 'string' && rawJoin.trim() !== '' ? rawJoin.trim() : null;

  if (process.env.NODE_ENV !== 'production' && params.preview === '1') {
    const startAtChat = params.step === 'chat';
    return (
      <OnboardingFlow
        initialProfile={fixtureProfile}
        initialCrew={startAtChat ? fixtureCrew : null}
        joinCode={joinCode}
        preview
        startAtChat={startAtChat}
      />
    );
  }

  const userId = await getSessionUserId();
  if (!userId) redirect(PAGES.landing);

  const gate = await getAppGate(userId);
  if (gate.crew && !gate.needsOnboarding) redirect(PAGES.today);

  return (
    <OnboardingFlow
      initialProfile={gate.profile}
      initialCrew={gate.crew}
      joinCode={joinCode}
    />
  );
}
