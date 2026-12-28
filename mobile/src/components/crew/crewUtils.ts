import { colors } from '@/theme/tokens';
import type { CrewMemberView, CrewOverviewResponse, DailyBoard, FeedItem } from '@/api/contracts';

export type DayStatusTone = 'leaf' | 'indigo' | 'marigold' | 'neutral';

export interface MemberDayStatus {
  /** Right-side badge: score ("8.3"), "Baseline", "Pending", "Rest", "Not in yet". */
  badge: string;
  tone: DayStatusTone;
  /** Story ring colour: leaf for proof in today, butter for pending, paperDeep for rest. */
  ringColor: string;
  /** Short status word for the person-card subline. */
  word: string;
}

/** Map a member's day state from the today board groups (ranked → baseline → rescue → pending → rest). */
export function memberDayStatus(userId: string, todayBoard: DailyBoard): MemberDayStatus {
  const ranked = todayBoard.ranked.find((entry) => entry.userId === userId);
  if (ranked) {
    return {
      badge: ranked.proofScore.toFixed(1),
      tone: 'leaf',
      ringColor: colors.leaf,
      word: ranked.isDailyChamp ? 'Daily champ' : 'Proof in',
    };
  }
  const baseline = todayBoard.baselineToday.find((entry) => entry.userId === userId);
  if (baseline) {
    return { badge: 'Baseline', tone: 'indigo', ringColor: colors.leaf, word: 'Baseline' };
  }
  const rescue = todayBoard.rescues.find((entry) => entry.userId === userId);
  if (rescue) {
    return {
      badge: rescue.proofScore != null ? rescue.proofScore.toFixed(1) : 'Rescue',
      tone: 'marigold',
      ringColor: colors.leaf,
      word: 'Rescue',
    };
  }
  const pending = todayBoard.pending.find((entry) => entry.userId === userId);
  if (pending) {
    return { badge: 'Pending', tone: 'neutral', ringColor: colors.butter, word: 'Pending' };
  }
  const rest = todayBoard.rest.find((entry) => entry.userId === userId);
  if (rest) {
    return { badge: 'Rest', tone: 'neutral', ringColor: colors.paperDeep, word: 'Rest day' };
  }
  return { badge: 'Not in yet', tone: 'neutral', ringColor: colors.paperDeep, word: 'Not in yet' };
}

export function firstNameOf(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Friend';
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

/** You first in stories + cards (server order kept for everyone else). */
export function sortMembersYouFirst(members: CrewMemberView[]): CrewMemberView[] {
  return [...members.filter((member) => member.isMe), ...members.filter((member) => !member.isMe)];
}

export function isSoloCrew(members: CrewMemberView[]): boolean {
  return members.length <= 1;
}

export function finePrintFor(item: FeedItem): string | null {
  const parts = [
    item.isBaseline ? 'Baseline' : null,
    item.isRescue ? 'Rescue' : null,
    item.capped ? 'Capped' : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

export interface CrewUpdateSelection {
  items: FeedItem[];
  /** True when the deck shows today's proofs; false when it falls back to the latest updates. */
  usingToday: boolean;
}

/** Today's proofs first (up to 4); when nobody posted today, fall back to the latest updates. */
export function selectCrewUpdates(
  overview: Pick<CrewOverviewResponse, 'feed' | 'season'>,
): CrewUpdateSelection {
  const feed = overview.feed ?? [];
  const todayFeed = feed.filter((item) => item.proofDate === overview.season.proofDate);
  if (todayFeed.length > 0) return { items: todayFeed.slice(0, 4), usingToday: true };
  return { items: feed.slice(0, 3), usingToday: false };
}

/** Pick the update shown in a member's story sheet (today's proof when the deck shows today). */
export function findMemberStoryItem(
  memberId: string,
  overview: Pick<CrewOverviewResponse, 'feed' | 'season'> | null,
  usingToday: boolean,
): FeedItem | null {
  if (!overview) return null;
  const feed = overview.feed ?? [];
  if (usingToday) {
    return feed.find((item) => item.userId === memberId && item.proofDate === overview.season.proofDate) ?? null;
  }
  return feed.find((item) => item.userId === memberId) ?? null;
}
