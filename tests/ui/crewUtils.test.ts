import { describe, expect, it } from 'vitest';
import type {
  CrewMemberView,
  CrewOverviewResponse,
  DailyBoard,
  FeedItem,
  PracticeFeedItem,
} from '@/lib/contracts';
import {
  canOpenCrewReceipt,
  findMemberStoryEntry,
  finePrintFor,
  firstNameOf,
  isSoloCrew,
  memberDayStatus,
  selectCrewUpdates,
  sortMembersYouFirst,
  type CrewUpdateEntry,
} from '@/components/crew/crewUtils';

function feedItem(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    proofId: 'proof-1',
    userId: 'u1',
    displayName: 'Riya Sharma',
    avatarColor: 'marigold',
    skillName: 'Guitar',
    isMe: false,
    proofDate: '2026-12-29',
    issueNo: 1,
    event: 'teach_it',
    mode: 'full',
    status: 'scored',
    proofScore: 8.2,
    capped: false,
    isBaseline: false,
    isRescue: false,
    grid: null,
    checks: null,
    transcript: null,
    quote: 'Played the whole verse',
    photoUrl: null,
    audio: { available: false, seconds: null },
    cheerCount: 0,
    cheeredByMe: false,
    canVouch: false,
    canFlag: false,
    canCheer: true,
    vouchedByDisplayName: null,
    myWitnessAction: null,
    createdAt: '2026-12-29T10:00:00.000Z',
    ...overrides,
  };
}

function practiceItem(overrides: Partial<PracticeFeedItem> = {}): PracticeFeedItem {
  return {
    checkinId: 'checkin-1',
    userId: 'u2',
    displayName: 'Aisha',
    avatarColor: 'leaf',
    skillName: 'Python',
    isMe: false,
    proofDate: '2026-12-29',
    minutes: 20,
    note: 'Loops',
    photoUrl: null,
    mode: 'full',
    isBonus: false,
    createdAt: '2026-12-29T11:00:00.000Z',
    ...overrides,
  };
}

function emptyBoard(overrides: Partial<DailyBoard> = {}): DailyBoard {
  return {
    ranked: [],
    dailyChampIds: [],
    baselineToday: [],
    pending: [],
    rest: [],
    rescues: [],
    ...overrides,
  };
}

function member(overrides: Partial<CrewMemberView> = {}): CrewMemberView {
  return {
    userId: 'u1',
    displayName: 'Riya Sharma',
    avatarColor: 'marigold',
    skillName: 'Guitar',
    role: 'member',
    joinedAt: '2026-12-24T10:00:00.000Z',
    currentStreak: 3,
    isMe: false,
    ...overrides,
  };
}

describe('crewUtils member day status', () => {
  it('maps ranked, baseline, rescue, logged practice, pending, rest and absent members', () => {
    const board = emptyBoard({
      ranked: [
        {
          userId: 'ranked',
          displayName: 'Riya',
          avatarColor: 'vermilion',
          skillName: 'Guitar',
          isMe: false,
          proofId: 'p1',
          rank: 1,
          proofScore: 8.3,
          capped: false,
          grid: { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 1 },
          checks: { evidence: 2, explain: 2, struggle: 1 },
          isDailyChamp: true,
          streak: 3,
        },
      ],
      baselineToday: [
        {
          userId: 'baseline-done',
          displayName: 'Aisha',
          avatarColor: 'leaf',
          skillName: 'Python',
          isMe: false,
          proofScore: 6,
          grid: null,
          isBaselineToday: true,
        },
        {
          userId: 'unplaced',
          displayName: 'Rohan',
          avatarColor: 'indigo',
          skillName: 'UPSC',
          isMe: false,
          proofScore: null,
          grid: null,
          isBaselineToday: false,
        },
      ],
      rescues: [
        { userId: 'rescue', displayName: 'Tanvi', avatarColor: 'sky', skillName: 'Tamil', isMe: false, proofScore: 5.5, grid: null },
      ],
      pending: [
        { userId: 'pending', displayName: 'Kabir', avatarColor: 'leaf', skillName: 'Cooking', isMe: false },
      ],
      rest: [
        { userId: 'rest', displayName: 'Meera', avatarColor: 'rose', skillName: 'Reading', isMe: false },
      ],
    });
    const practice = [practiceItem({ userId: 'unplaced', proofDate: '2026-12-29' })];

    expect(memberDayStatus('ranked', board, practice, '2026-12-29')).toMatchObject({
      badge: '8.3',
      tone: 'leaf',
      word: 'Daily champ',
    });
    expect(memberDayStatus('baseline-done', board, practice, '2026-12-29')).toMatchObject({
      badge: 'Baseline',
      tone: 'indigo',
    });
    expect(memberDayStatus('rescue', board, practice, '2026-12-29')).toMatchObject({
      badge: '5.5',
      tone: 'marigold',
    });
    /* Unplaced member who logged practice today reads Logged, not Baseline. */
    expect(memberDayStatus('unplaced', board, practice, '2026-12-29')).toMatchObject({
      badge: 'Logged',
      tone: 'indigo',
    });
    expect(memberDayStatus('pending', board, practice, '2026-12-29')).toMatchObject({
      badge: 'Pending',
      tone: 'neutral',
    });
    expect(memberDayStatus('rest', board, practice, '2026-12-29')).toMatchObject({
      badge: 'Rest',
      word: 'Rest day',
    });
    expect(memberDayStatus('nobody', board, practice, '2026-12-29')).toMatchObject({
      badge: 'Not in yet',
    });
  });

  it('ignores bonus practice and practice from another day when deciding Logged', () => {
    const board = emptyBoard({
      baselineToday: [
        { userId: 'u3', displayName: 'Tanvi', avatarColor: 'sky', skillName: 'Tamil', isMe: false, proofScore: null, grid: null, isBaselineToday: false },
      ],
    });
    const wrongDay = [practiceItem({ userId: 'u3', proofDate: '2026-12-28' })];
    const bonus = [practiceItem({ userId: 'u3', proofDate: '2026-12-29', isBonus: true })];
    expect(memberDayStatus('u3', board, wrongDay, '2026-12-29').badge).toBe('Baseline');
    expect(memberDayStatus('u3', board, bonus, '2026-12-29').badge).toBe('Baseline');
  });
});

describe('crewUtils update selection', () => {
  const season = { proofDate: '2026-12-29' } as CrewOverviewResponse['season'];
  const base = {
    season,
    feed: [
      feedItem({ proofId: 'old-proof', createdAt: '2026-12-28T10:00:00.000Z', proofDate: '2026-12-28' }),
      feedItem({ proofId: 'today-proof', createdAt: '2026-12-29T09:00:00.000Z' }),
      feedItem({ proofId: 'today-late', createdAt: '2026-12-29T12:00:00.000Z' }),
    ],
    practiceFeed: [
      practiceItem({ checkinId: 'p-old', createdAt: '2026-12-28T09:00:00.000Z', proofDate: '2026-12-28' }),
      practiceItem({ checkinId: 'p-today', createdAt: '2026-12-29T10:00:00.000Z' }),
    ],
  };

  it('picks today proofs and practice newest first, capping at four', () => {
    const selection = selectCrewUpdates(base);
    expect(selection.usingToday).toBe(true);
    expect(selection.items.map((entry) => entry.key)).toEqual([
      'today-late',
      'practice-p-today',
      'today-proof',
    ]);
  });

  it('falls back to the latest three combined updates when nobody posted today', () => {
    const selection = selectCrewUpdates({
      season: { proofDate: '2026-12-30' } as CrewOverviewResponse['season'],
      feed: base.feed,
      practiceFeed: base.practiceFeed,
    });
    expect(selection.usingToday).toBe(false);
    expect(selection.items.map((entry) => entry.key)).toEqual([
      'today-late',
      'practice-p-today',
      'today-proof',
    ]);
  });

  it('finds the member story entry from today first, then their latest update', () => {
    const overview = { ...base };
    const todayEntry = findMemberStoryEntry('u2', overview, true);
    expect(todayEntry?.kind).toBe('practice');
    expect(todayEntry?.key).toBe('practice-p-today');

    const older = findMemberStoryEntry('u1', { ...overview, season: { proofDate: '2026-12-30' } as CrewOverviewResponse['season'] }, false);
    expect(older?.kind).toBe('proof');
    expect(older?.key).toBe('today-late');

    expect(findMemberStoryEntry('missing', overview, true)).toBeNull();
    expect(findMemberStoryEntry('u2', null, true)).toBeNull();
  });

  it('sorts you first without changing other member order and detects solo crews', () => {
    const members = [
      member({ userId: 'a' }),
      member({ userId: 'b' }),
      member({ userId: 'me', isMe: true }),
    ];
    expect(sortMembersYouFirst(members).map((item) => item.userId)).toEqual(['me', 'a', 'b']);
    expect(isSoloCrew([member()])).toBe(true);
    expect(isSoloCrew(members)).toBe(false);
  });

  it('formats helper copy, fine print and receipt visibility', () => {
    expect(firstNameOf('  Riya Sharma ')).toBe('Riya');
    expect(firstNameOf('   ')).toBe('Friend');
    expect(finePrintFor(feedItem())).toBeNull();
    expect(finePrintFor(feedItem({ isBaseline: true, isRescue: true, capped: true }))).toBe(
      'Baseline · Rescue · Capped',
    );
    expect(canOpenCrewReceipt(feedItem({ isMe: false }), false)).toBe(false);
    expect(canOpenCrewReceipt(feedItem({ isMe: true, proofId: 'proof-1' }), false)).toBe(true);
    expect(canOpenCrewReceipt(feedItem({ isMe: true, proofId: 'proof-1' }), true)).toBe(false);
    expect(canOpenCrewReceipt(feedItem({ isMe: true, proofId: 'fx-proof-riya-day5' }), true)).toBe(
      true,
    );
  });

  it('keeps proof and practice entries typed with a stable key', () => {
    const entries: CrewUpdateEntry[] = [
      { kind: 'proof', key: 'a', createdAt: '2026-12-29T00:00:00.000Z', proof: feedItem() },
      { kind: 'practice', key: 'practice-c', createdAt: '2026-12-29T01:00:00.000Z', practice: practiceItem() },
    ];
    expect(entries.map((entry) => entry.key)).toEqual(['a', 'practice-c']);
  });
});
