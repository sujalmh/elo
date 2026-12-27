import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUserId } from '@/lib/authz';
import { PAGES, type CrewOverviewResponse, type FeedItem, type ProofGrid } from '@/lib/contracts';
import { getOnboardingStatus } from '@/lib/services/profiles';
import { getCrewSummary } from '@/lib/services/crews';
import { getCrewOverview } from '@/lib/services/crewOverview';
import {
  FIXTURE_IDS,
  fixtureFeedItemNeedsCrewmate,
  fixtureProfile,
} from '@/lib/fixtures';
import { VouchScreen, type VouchEmptyState } from '@/components/vouch/VouchScreen';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Vouch for your Crewmate — Elo',
  description:
    "Listen to your Crewmate's proof, then vouch so Ollie can score it or flag it if something's off. One small favour keeps your Crew's League fair.",
};

interface VouchPageProps {
  params: Promise<{ proofId: string }>;
  searchParams: Promise<{ preview?: string; case?: string }>;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const PREVIEW_GRID: ProofGrid = { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 };

type PreviewCase = 'canvouch' | 'locked' | 'done' | 'flag' | 'scored' | 'mine' | 'missing';

function previewCase(value: string | undefined): PreviewCase {
  switch (value) {
    case 'locked':
    case 'done':
    case 'flag':
    case 'scored':
    case 'mine':
    case 'missing':
      return value;
    default:
      return 'canvouch';
  }
}

/**
 * Dev-only fixture renderings built from the Needs-a-Crewmate fixture item.
 * Never touches auth or the database.
 */
function buildPreview(value: string | undefined) {
  const base = fixtureFeedItemNeedsCrewmate;
  const previewProofId = FIXTURE_IDS.tanviDay5Proof;
  const kind = previewCase(value);

  if (kind === 'locked') {
    return { item: null as FeedItem | null, emptyState: 'locked' as VouchEmptyState, proofId: previewProofId };
  }
  if (kind === 'missing') {
    return { item: null as FeedItem | null, emptyState: 'missing' as VouchEmptyState, proofId: previewProofId };
  }
  if (kind === 'done') {
    return {
      item: {
        ...base,
        status: 'scored' as const,
        proofScore: 8.3,
        grid: PREVIEW_GRID,
        canVouch: false,
        myWitnessAction: 'vouch' as const,
        vouchedByDisplayName: fixtureProfile.displayName,
      },
      emptyState: undefined,
      proofId: previewProofId,
    };
  }
  if (kind === 'flag') {
    return {
      item: {
        ...base,
        status: 'needs_witness' as const,
        canVouch: false,
        myWitnessAction: 'flag' as const,
      },
      emptyState: undefined,
      proofId: previewProofId,
    };
  }
  if (kind === 'scored') {
    return {
      item: {
        ...base,
        status: 'scored' as const,
        proofScore: 8.3,
        grid: PREVIEW_GRID,
        canVouch: false,
        myWitnessAction: null,
      },
      emptyState: undefined,
      proofId: previewProofId,
    };
  }
  if (kind === 'mine') {
    return {
      item: {
        ...base,
        userId: FIXTURE_IDS.riya,
        displayName: fixtureProfile.displayName,
        avatarColor: fixtureProfile.avatarColor,
        isMe: true,
        skillName: 'Guitar',
        canVouch: false,
      },
      emptyState: undefined,
      proofId: previewProofId,
    };
  }
  return { item: { ...base } as FeedItem, emptyState: undefined, proofId: previewProofId };
}

/**
 * Vouch review (`/app/today/vouch/[proofId]`) — a Crewmate reviews a proof
 * that is waiting for a vouch. Server-side, reads the viewer's Crew overview
 * (feed is unlocked only after the viewer has given today's proof) and finds
 * the matching item. When the feed is locked, no proof data reaches the client.
 *
 * Dev preview: `/app/today/vouch/x?preview=1&case=canvouch|locked|done|flag|scored|mine|missing`.
 */
export default async function VouchPage({ params, searchParams }: VouchPageProps) {
  const { proofId } = await params;
  const sp = await searchParams;

  if (process.env.NODE_ENV !== 'production' && sp.preview === '1') {
    const preview = buildPreview(sp.case);
    return (
      <VouchScreen
        proofId={preview.proofId}
        item={preview.item}
        emptyState={preview.emptyState}
        profileName={fixtureProfile.displayName}
        preview
      />
    );
  }

  const userId = await getSessionUserId();
  if (!userId) redirect(PAGES.landing);

  const validId = UUID_RE.test(proofId);
  const overviewPromise = validId
    ? getCrewOverview(userId).then(
        (overview) => ({ ok: true as const, overview }),
        () => ({ ok: false as const, overview: null }),
      )
    : null;
  const [onboarding, crew] = await Promise.all([
    getOnboardingStatus(userId),
    getCrewSummary(userId),
  ]);
  if (!crew || onboarding.needsOnboarding) redirect(PAGES.onboarding);

  const profileName = onboarding.profile.displayName?.trim() || 'You';

  if (!validId || !overviewPromise) {
    return (
      <VouchScreen
        proofId={proofId}
        item={null}
        emptyState="unavailable"
        profileName={profileName}
      />
    );
  }

  const overviewResult = await overviewPromise;
  if (!overviewResult.ok) {
    return (
      <VouchScreen
        proofId={proofId}
        item={null}
        emptyState="unavailable"
        profileName={profileName}
      />
    );
  }
  const overview: CrewOverviewResponse = overviewResult.overview;

  /* Locked feed: never pass proof data (only the empty-state marker). */
  if (overview.feedLocked || !overview.feed) {
    return (
      <VouchScreen
        proofId={proofId}
        item={null}
        emptyState="locked"
        profileName={profileName}
      />
    );
  }

  const item = overview.feed.find((entry) => entry.proofId === proofId) ?? null;

  if (!item) {
    return (
      <VouchScreen
        proofId={proofId}
        item={null}
        emptyState="missing"
        profileName={profileName}
      />
    );
  }

  return <VouchScreen proofId={proofId} item={item} profileName={profileName} />;
}
