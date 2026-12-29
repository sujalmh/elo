import type {
  CrewMemberView,
  CrewOverviewResponse,
  DailyBoard,
  FeedItem,
  PracticeFeedItem,
} from '@/lib/contracts';

export type DayStatusTone = 'leaf' | 'indigo' | 'marigold' | 'neutral';

export interface MemberDayStatus {
  /** Right-side badge: score ("8.3"), "Baseline", "Pending", "Rest", "Logged", "Not in yet". */
  badge: string;
  tone: DayStatusTone;
  /** Story ring colour: leaf for proof in today, butter for pending/logged, paper for rest. */
  ringColor: string;
  /** Short status word for the person-card subline. */
  word: string;
}

/** One card in the Crew updates deck: a proof update or a practice-log update. */
export type CrewUpdateEntry =
  | { kind: 'proof'; key: string; createdAt: string; proof: FeedItem }
  | { kind: 'practice'; key: string; createdAt: string; practice: PracticeFeedItem };

const RING_LEAF = '#1E7A52';
const RING_BUTTER = '#FFC64B';
const RING_PAPER = '#D9C7AA';

function createdAtMs(value: string): number {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function crewUpdateUserId(entry: CrewUpdateEntry): string {
  return entry.kind === 'proof' ? entry.proof.userId : entry.practice.userId;
}

export function crewUpdateProofDate(entry: CrewUpdateEntry): string {
  return entry.kind === 'proof' ? entry.proof.proofDate : entry.practice.proofDate;
}

/**
 * Map a member's day state from the today board groups (ranked, baseline, rescue, practice
 * log, pending, rest). A member who logged practice but has no proof yet reads "Logged".
 */
export function memberDayStatus(
  userId: string,
  todayBoard: DailyBoard,
  practiceFeed?: PracticeFeedItem[] | null,
  proofDate?: string | null,
): MemberDayStatus {
  const ranked = todayBoard.ranked.find((entry) => entry.userId === userId);
  if (ranked) {
    return {
      badge: ranked.proofScore.toFixed(1),
      tone: 'leaf',
      ringColor: RING_LEAF,
      word: ranked.isDailyChamp ? 'Daily champ' : 'Proof in',
    };
  }
  const baseline = todayBoard.baselineToday.find((entry) => entry.userId === userId);
  /* baselineToday also carries unplaced members (no proof yet); only a real baseline proof
     counts here, so a member who logged practice today reads "Logged" instead. */
  if (baseline?.isBaselineToday) {
    return { badge: 'Baseline', tone: 'indigo', ringColor: RING_LEAF, word: 'Baseline' };
  }
  const rescue = todayBoard.rescues.find((entry) => entry.userId === userId);
  if (rescue) {
    return {
      badge: rescue.proofScore != null ? rescue.proofScore.toFixed(1) : 'Rescue',
      tone: 'marigold',
      ringColor: RING_LEAF,
      word: 'Rescue',
    };
  }
  /* Bonus practice on a rest day is still a rest day here (matches "Resting today"). */
  const loggedPractice = (practiceFeed ?? []).some(
    (item) =>
      item.userId === userId && !item.isBonus && (!proofDate || item.proofDate === proofDate),
  );
  if (loggedPractice) {
    return { badge: 'Logged', tone: 'indigo', ringColor: RING_BUTTER, word: 'Logged' };
  }
  if (baseline) {
    return { badge: 'Baseline', tone: 'indigo', ringColor: RING_BUTTER, word: 'Baseline' };
  }
  const pending = todayBoard.pending.find((entry) => entry.userId === userId);
  if (pending) {
    return { badge: 'Pending', tone: 'neutral', ringColor: RING_BUTTER, word: 'Pending' };
  }
  const rest = todayBoard.rest.find((entry) => entry.userId === userId);
  if (rest) {
    return { badge: 'Rest', tone: 'neutral', ringColor: RING_PAPER, word: 'Rest day' };
  }
  return { badge: 'Not in yet', tone: 'neutral', ringColor: RING_PAPER, word: 'Not in yet' };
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
  items: CrewUpdateEntry[];
  /** True when the deck shows today's updates; false when it falls back to the latest updates. */
  usingToday: boolean;
}

function combinedCrewUpdates(
  overview: Pick<CrewOverviewResponse, 'feed' | 'practiceFeed' | 'season'>,
): CrewUpdateEntry[] {
  const feed = overview.feed ?? [];
  const practiceFeed = overview.practiceFeed ?? [];
  return [
    ...feed.map(
      (proof): CrewUpdateEntry => ({
        kind: 'proof',
        key: proof.proofId,
        createdAt: proof.createdAt,
        proof,
      }),
    ),
    ...practiceFeed.map(
      (practice): CrewUpdateEntry => ({
        kind: 'practice',
        key: `practice-${practice.checkinId}`,
        createdAt: practice.createdAt,
        practice,
      }),
    ),
  ].sort((a, b) => createdAtMs(b.createdAt) - createdAtMs(a.createdAt));
}

/**
 * Today's proof + practice updates first (up to 4); when nobody posted today, fall back to
 * the latest combined updates.
 */
export function selectCrewUpdates(
  overview: Pick<CrewOverviewResponse, 'feed' | 'practiceFeed' | 'season'>,
): CrewUpdateSelection {
  const entries = combinedCrewUpdates(overview);
  const todayEntries = entries.filter(
    (entry) => crewUpdateProofDate(entry) === overview.season.proofDate,
  );
  if (todayEntries.length > 0) return { items: todayEntries.slice(0, 4), usingToday: true };
  return { items: entries.slice(0, 3), usingToday: false };
}

/** Pick the update shown in a member's story sheet (today's proof/practice, else latest). */
export function findMemberStoryEntry(
  memberId: string,
  overview: Pick<CrewOverviewResponse, 'feed' | 'practiceFeed' | 'season'> | null,
  usingToday: boolean,
): CrewUpdateEntry | null {
  if (!overview) return null;
  const mine = combinedCrewUpdates(overview).filter(
    (entry) => crewUpdateUserId(entry) === memberId,
  );
  if (mine.length === 0) return null;
  if (usingToday) {
    const todayProof = mine.find(
      (entry) =>
        entry.kind === 'proof' && entry.proof.proofDate === overview.season.proofDate,
    );
    if (todayProof) return todayProof;
    const todayPractice = mine.find(
      (entry) =>
        entry.kind === 'practice' && entry.practice.proofDate === overview.season.proofDate,
    );
    if (todayPractice) return todayPractice;
  }
  return mine[0] ?? null;
}

/** Fixture proofs that already have a typed receipt preview route. */
export const CREW_PREVIEW_RECEIPT_IDS = new Set([
  'fx-proof-riya-day5',
  'fx-proof-tanvi-day5',
]);

/** Whether a proof update can link to a readable receipt (own proof, and preview gate). */
export function canOpenCrewReceipt(
  proof: Pick<FeedItem, 'isMe' | 'proofId'>,
  preview: boolean,
): boolean {
  if (!proof.isMe) return false;
  if (!preview) return true;
  return CREW_PREVIEW_RECEIPT_IDS.has(proof.proofId);
}
