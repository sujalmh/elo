import type { Metadata } from 'next';
import { EVENT_LABEL, type ShareCardData } from '@/lib/contracts';
import { getPublicShareCard } from '@/lib/services/publicCard';
import { PublicCardScreen } from '@/components/share/PublicCardScreen';
import {
  FIXTURE_IDS,
  fixtureShareCardBaseline,
  fixtureShareCardData,
  fixtureShareCardFour,
  fixtureShareCardRescue,
} from '@/lib/fixtures';

export const dynamic = 'force-dynamic';

/** Dev-only fixture preview ids → public ShareCardData (no DB read, no auth). */
const FIXTURE_CARDS: Record<string, ShareCardData> = {
  [FIXTURE_IDS.riyaDay2Card]: fixtureShareCardData,
  [FIXTURE_IDS.fourMemberCard]: fixtureShareCardFour,
  [FIXTURE_IDS.baselineCard]: fixtureShareCardBaseline,
  [fixtureShareCardRescue.cardId]: fixtureShareCardRescue,
};

/**
 * Read one public card snapshot. Never throws: unknown/invalid ids and lookup
 * failures all resolve to null so the page can render its designed missing state.
 */
async function loadPublicCard(cardId: string): Promise<ShareCardData | null> {
  if (process.env.NODE_ENV !== 'production') {
    const fixture = FIXTURE_CARDS[cardId];
    if (fixture) return fixture;
  }
  try {
    return await getPublicShareCard(cardId);
  } catch {
    return null;
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ cardId: string }>;
}): Promise<Metadata> {
  const { cardId } = await params;
  const card = await loadPublicCard(cardId);
  if (!card) {
    return { title: 'Proof Card not found — Elo' };
  }
  return {
    title: `${card.sharerName}'s Proof Card — Elo`,
    description: `${card.sharerName} scored ${card.proofScore.toFixed(1)}/10 on ${
      EVENT_LABEL[card.event]
    } in Elo. See the card.`,
  };
}

/**
 * Public Proof Card landing (`/share/[cardId]`).
 * Reads the snapshot server-side with no auth or cookies; missing cards render
 * a warm designed state (HTTP 200) instead of an error page.
 */
export default async function PublicShareCardPage({
  params,
}: {
  params: Promise<{ cardId: string }>;
}) {
  const { cardId } = await params;
  const card = await loadPublicCard(cardId);
  if (!card) {
    return <PublicCardScreen mode="missing" />;
  }
  return <PublicCardScreen card={card} />;
}
