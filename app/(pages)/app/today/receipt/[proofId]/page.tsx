import { notFound, redirect } from 'next/navigation';
import ReceiptScreen from '@/components/proof/ReceiptScreen';
import { getSessionUserId } from '@/lib/authz';
import { AppError } from '@/lib/domain/errors';
import { PAGES, type ReceiptResponse } from '@/lib/contracts';
import { getProfile } from '@/lib/services/profiles';
import { buildReceipt } from '@/lib/services/receipt';
import {
  fixtureReceiptNeedsCrewmate,
  fixtureReceiptRescue,
  fixtureReceiptRiyaDay2,
} from '@/lib/fixtures';

export const dynamic = 'force-dynamic';

interface ReceiptPageProps {
  params: Promise<{ proofId: string }>;
  searchParams: Promise<{ preview?: string }>;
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

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Marked Card receipt route (`/app/today/receipt/[proofId]`).
 *
 * Real flow: author-only receipt built server-side from the proof row; an
 * `awaiting_answer` proof redirects to Ollie's question screen. Dev-only
 * fixture ids (`fx-proof-…`) still render the typed preview receipts for QA.
 */
export default async function ReceiptPage({ params, searchParams }: ReceiptPageProps) {
  const { proofId } = await params;
  const sp = await searchParams;
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev && (DEV_RECEIPTS[proofId] || sp.preview === '1')) {
    const entry = DEV_RECEIPTS[proofId] ?? DEV_RECEIPTS['fx-proof-riya-day2'];
    if (entry) {
      return (
        <ReceiptScreen
          receipt={entry.receipt}
          profileName={entry.profileName}
          skillName={entry.skillName}
          preview
        />
      );
    }
  }

  const userId = await getSessionUserId();
  if (!userId) redirect(PAGES.landing);

  if (!UUID_RE.test(proofId)) notFound();

  let receipt: ReceiptResponse;
  try {
    receipt = await buildReceipt(userId, proofId);
  } catch (error) {
    if (error instanceof AppError) notFound();
    throw error;
  }

  if (receipt.proof.status === 'awaiting_answer') {
    redirect(PAGES.ollie(proofId));
  }

  let profileName = 'You';
  try {
    const profile = await getProfile(userId);
    if (profile.displayName && profile.displayName.trim().length > 0) {
      profileName = profile.displayName.trim();
    }
  } catch {
    /* fall back to a neutral name */
  }

  return (
    <ReceiptScreen
      receipt={receipt}
      profileName={profileName}
      skillName={receipt.skillName ?? null}
    />
  );
}
