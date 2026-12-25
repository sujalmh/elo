import { notFound, redirect } from 'next/navigation';
import ReceiptScreen from '@/components/proof/ReceiptScreen';
import type { ReceiptResponse } from '@/lib/contracts';
import {
  fixtureReceiptNeedsCrewmate,
  fixtureReceiptRescue,
  fixtureReceiptRiyaDay2,
} from '@/lib/fixtures';

export const dynamic = 'force-dynamic';

interface ReceiptPageProps {
  params: Promise<{ proofId: string }>;
}

interface ReceiptFixtureEntry {
  receipt: ReceiptResponse;
  profileName: string;
  skillName: string;
}

const DEV_RECEIPTS: Record<string, ReceiptFixtureEntry> = {
  'fx-proof-riya-day2': {
    receipt: fixtureReceiptRiyaDay2,
    profileName: 'Riya',
    skillName: 'Guitar',
  },
  'fx-proof-riya-rescue': {
    receipt: fixtureReceiptRescue,
    profileName: 'Riya',
    skillName: 'Guitar',
  },
  'fx-proof-tanvi-day5': {
    receipt: fixtureReceiptNeedsCrewmate,
    profileName: 'Tanvi',
    skillName: 'Tamil',
  },
};

/**
 * Marked Card receipt route (`/app/today/receipt/[proofId]`).
 *
 * Development renders the typed fixture receipts keyed by proof id; unknown
 * ids 404. Production Day 0 redirects to Today until the real receipt API is
 * wired (Day 2 handoff: swap the fixture lookup for the API call).
 */
export default async function ReceiptPage({ params }: ReceiptPageProps) {
  const { proofId } = await params;

  if (process.env.NODE_ENV === 'production') {
    redirect('/app/today');
  }

  const entry = DEV_RECEIPTS[proofId];
  if (!entry) notFound();

  return (
    <ReceiptScreen
      receipt={entry.receipt}
      profileName={entry.profileName}
      skillName={entry.skillName}
    />
  );
}
