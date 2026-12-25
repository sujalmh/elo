import { redirect } from 'next/navigation';
import { TodayScreen } from '@/components/today/TodayScreen';
import { fixtureProfile, fixtureToday, fixtureTodayDone, fixtureTodayRest } from '@/lib/fixtures';

/**
 * Today — Day 0 scaffold.
 * Development renders the fixtures (?state=rest, done or due for the other states);
 * production redirects home until real bootstrap Day 1 is wired (manager).
 */
export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ state?: string }>;
}) {
  if (process.env.NODE_ENV === 'production') redirect('/');
  const { state } = await searchParams;
  const today =
    state === 'rest'
      ? fixtureTodayRest
      : state === 'done'
        ? fixtureTodayDone
        : state === 'due'
          ? { ...fixtureToday, reminderDue: true }
          : fixtureToday;
  return <TodayScreen profile={fixtureProfile} today={today} preview />;
}
