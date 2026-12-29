/**
 * Typed Day-0 fixtures for the UI scaffold. Owned by the manager.
 *
 * These are temporary scaffold data so every screen can be built against the
 * real contracts before Supabase/Sarvam credentials exist. Rules:
 * - Never use fixtures as a runtime fallback for a failed API call in production.
 * - Delete the fixture import for a feature as soon as its real route is wired.
 * - No fixture is evidence that scoring or AI works. The pure engine tests are.
 *
 * Sample people are placeholders (initial medallions + painted still life);
 * no AI faces. Riya's Day-2 Marked Card sample (8.3) and the Hostel Crew
 * worked-example Season League (85.3 / 78.5 / 75.3 / 69.5) come from different
 * illustrative moments and are intentionally separate screens.
 */

import {
  PAGES,
  type ActivitySummary,
  type AuthResponse,
  type ContactSettings,
  type CrewReadingResponse,
  type BootstrapResponse,
  type CheckinResponse,
  type CrewOverviewResponse,
  type FeedItem,
  type GlobalLeaderboardResponse,
  type HabitPlan,
  type InvitePreviewResponse,
  type Ladder,
  type Profile,
  type ReadingOverviewResponse,
  type ReceiptResponse,
  type SkillSummary,
  type ShareCardData,
  type ShareCardResponse,
  type SkillOverviewResponse,
  type TodayState,
} from './contracts';

/* ------------------------------------------------------------------ */
/* Stable fixture ids                                                   */
/* ------------------------------------------------------------------ */

export const FIXTURE_IDS = {
  riya: 'fx-user-riya',
  aisha: 'fx-user-aisha',
  rohan: 'fx-user-rohan',
  tanvi: 'fx-user-tanvi',
  crew: 'fx-crew-hostel',
  riyaDay2Proof: 'fx-proof-riya-day2',
  aishaDay5Proof: 'fx-proof-aisha-day5',
  rohanDay5Proof: 'fx-proof-rohan-day5',
  riyaDay5Proof: 'fx-proof-riya-day5',
  tanviDay5Proof: 'fx-proof-tanvi-day5',
  riyaDay2Card: 'fxRiyaDay2Card01',
  fourMemberCard: 'fxFourMemberCard',
  baselineCard: 'fxBaselineCard01',
} as const;

const APP_URL = 'http://localhost:3000';

/* ------------------------------------------------------------------ */
/* Profile, crew, ladder, plan                                          */
/* ------------------------------------------------------------------ */

export const fixtureProfile: Profile = {
  id: FIXTURE_IDS.riya,
  displayName: 'Riya',
  ollieLang: 'en-IN',
  avatarColor: 'marigold',
  onboardedAt: '2026-12-24T14:00:00.000Z',
  createdAt: '2026-12-24T13:55:00.000Z',
};

export const fixtureInvite = {
  code: 'K7M2QX',
  path: '/join/K7M2QX',
  url: `${APP_URL}/join/K7M2QX`,
  shareText:
    "Join my Crew on Elo. We each practise our own skill and share one short daily proof. Use code K7M2QX: http://localhost:3000/join/K7M2QX",
};

export const fixtureCrew = {
  id: FIXTURE_IDS.crew,
  name: 'Hostel Crew',
  memberCount: 4,
  maxMembers: 8,
  role: 'admin' as const,
  invite: fixtureInvite,
};

export const fixtureInvitePreview: InvitePreviewResponse = {
  code: 'K7M2QX',
  crewName: 'Hostel Crew',
  memberCount: 4,
  maxMembers: 8,
  full: false,
};

export const fixtureLadder: Ladder = {
  levels: [
    {
      n: 1,
      title: 'First clean chords',
      canDo: [
        'Hold C, G, Am and D shapes without muting a string',
        'Switch between C and G without looking at your fretting hand',
        'Strum four down-strums in steady time',
      ],
      exampleProof: 'Play C to G three times and say which string buzzes.',
    },
    {
      n: 2,
      title: 'Changes that keep time',
      canDo: [
        'Switch C to G on the beat at 60 bpm',
        'Keep your thumb behind the neck through the change',
        'Name the one finger that lands late',
      ],
      exampleProof: 'Show your C to G change slowly and explain what your pinky does.',
    },
    {
      n: 3,
      title: 'Your first full song',
      canDo: [
        'Play one four-chord song from start to finish',
        'Keep going after a wrong note without stopping',
        'Show how you recovered from a missed change',
      ],
      exampleProof: 'Play one verse and point out where the rhythm slipped.',
    },
    {
      n: 4,
      title: 'Rhythm and strumming',
      canDo: [
        'Strum a down-down-up pattern for eight bars',
        'Keep a steady pulse while singing or counting',
        'Explain how you count the pattern out loud',
      ],
      exampleProof: 'Strum eight bars and explain how you counted the pattern.',
    },
    {
      n: 5,
      title: 'Play for someone',
      canDo: [
        'Perform one song for a friend without stopping',
        'Nail the C to G change at full tempo',
        'Explain what you practised to get there',
      ],
      exampleProof: 'Play your song for a Crewmate and describe the hardest change.',
    },
  ],
  starterTask: 'Play C to G five slow times and notice where your pinky lands.',
  firstWeekPlan: 'Days 1 to 3: C and G changes at 60 bpm. Days 4 to 5: add a slow down-down-up strum.',
  cheatSheet: [
    'Keep your thumb behind the neck so your fingers can reach.',
    'Place your pinky first on the C change.',
    'Practise slowly enough that every string rings.',
  ],
  source: 'template',
};

export const fixturePlan: HabitPlan = {
  id: 'fx-plan-riya',
  // Monday to Saturday; Sunday is a planned rest day. (0 = Sunday, 6 = Saturday)
  daysOfWeek: [false, true, true, true, true, true, true],
  minutesTarget: 20,
  preferredTime: '19:30',
  ifThenText: 'If I sit at my study desk after dinner, then I will practise 20 min guitar.',
  cueAfter: 'after dinner',
  cuePlace: 'my study desk',
};

/* ------------------------------------------------------------------ */
/* Proof summaries and receipts                                         */
/* ------------------------------------------------------------------ */

const riyaDay2Transcript =
  'Today I worked on changing from C to G. Clean F chord today is not the hard part, the change is. I slowed it down and kept my thumb behind the neck so my fingers could reach. My pinky still drags on the C change, so tomorrow I will place it first and count out loud.';

const riyaDay5Transcript =
  'Before, on day one, I could hold C and G but the change stopped the rhythm. Today I played the whole verse and kept my thumb behind the neck through every change. I still rush the last C, so I will count the last bar out loud before the change.';

export const fixtureCheckinTodayFull: CheckinResponse = {
  checkinId: 'fx-checkin-riya-day2',
  proofDate: '2026-12-26',
  mode: 'full',
  isBonus: false,
  fullThreshold: 10,
  showUp: 2,
  cutoffAt: '2026-12-26T22:30:00.000Z',
  uploadsRemaining: 2,
};

export const fixtureCheckinRescue: CheckinResponse = {
  checkinId: 'fx-checkin-riya-rescue',
  proofDate: '2026-12-26',
  mode: 'rescue',
  isBonus: false,
  fullThreshold: 10,
  showUp: 1,
  cutoffAt: '2026-12-26T22:30:00.000Z',
  uploadsRemaining: 2,
};

const seasonDaysRiyaDay2Done: TodayState['streak']['seasonDays'] = [
  { day: 1, proofDate: '2026-12-25', event: 'teach_it', status: 'done', score: 6.7 },
  { day: 2, proofDate: '2026-12-26', event: 'tricky_bit', status: 'done', score: 8.3 },
  { day: 3, proofDate: '2026-12-27', event: 'from_memory', status: 'rest', score: null },
  { day: 4, proofDate: '2026-12-28', event: 'remix', status: 'upcoming', score: null },
  { day: 5, proofDate: '2026-12-29', event: 'before_after', status: 'upcoming', score: null },
];

const seasonDaysUpcomingForDay5: TodayState['streak']['seasonDays'] = [
  { day: 1, proofDate: '2026-12-25', event: 'teach_it', status: 'done', score: 5.0 },
  { day: 2, proofDate: '2026-12-26', event: 'tricky_bit', status: 'done', score: 6.7 },
  { day: 3, proofDate: '2026-12-27', event: 'from_memory', status: 'done', score: 6.7 },
  { day: 4, proofDate: '2026-12-28', event: 'remix', status: 'done', score: 5.0 },
  { day: 5, proofDate: '2026-12-29', event: 'before_after', status: 'today', score: null },
];

export const fixtureReceiptRiyaDay2: ReceiptResponse = {
  proof: {
    id: FIXTURE_IDS.riyaDay2Proof,
    proofDate: '2026-12-26',
    issueNo: 2,
    event: 'tricky_bit',
    mode: 'full',
    status: 'scored',
    isBaseline: false,
    isRescue: false,
    isBonus: false,
    proofScore: 8.3,
    capped: false,
    checks: {
      evidence: { value: 2, uncertain: false, quote: 'I slowed it down and kept my thumb behind the neck' },
      explain: { value: 2, uncertain: false, quote: 'tomorrow I will place it first and count out loud' },
      struggle: { value: 1, uncertain: false, quote: 'My pinky still drags on the C change' },
    },
    grid: { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 },
    uncertain: { evidence: false, explain: false, struggle: false },
    transcript: riyaDay2Transcript,
    errorCode: null,
    createdAt: '2026-12-26T14:03:00.000Z',
    scoredAt: '2026-12-26T14:03:09.000Z',
  },
  feedback: {
    ollieLine: 'Keep that pinky slow on the C change, Riya. Prove it again tomorrow.',
    perCheck: {
      evidence: 'You named the exact change and what you did: slowed down with your thumb behind the neck.',
      explain: 'You gave a clear next attempt: place the pinky first and count out loud.',
      struggle: 'You named a real sticking point (the pinky on C). Next time, say what happened when you tried.',
    },
    beforeAfterNote: null,
  },
  quote: 'Clean F chord today. My pinky still drags on the C change.',
  tracker: {
    streak: {
      current: 2,
      state: 'active',
      uTurnUsed: false,
      uTurnAvailable: true,
      comebackEarned: false,
      seasonDays: seasonDaysRiyaDay2Done,
    },
    seasonDay: 2,
    seasonTotal: 5,
    notebook: { title: 'Slow C to G change with thumb behind the neck', status: 'learned' },
  },
  share: {
    candidates: [
      'My pinky still drags on the C change',
      'I slowed it down and kept my thumb behind the neck',
      'Clean F chord today is not the hard part, the change is',
    ],
    card: null,
  },
  next: { todayPath: PAGES.today },
};

export const fixtureReceiptRescue: ReceiptResponse = {
  proof: {
    id: 'fx-proof-riya-rescue',
    proofDate: '2026-12-28',
    issueNo: 4,
    event: 'remix',
    mode: 'rescue',
    status: 'scored',
    isBaseline: false,
    isRescue: true,
    isBonus: false,
    proofScore: 6.0,
    capped: true,
    checks: {
      evidence: { value: 2, uncertain: false, quote: 'I played C to G while counting like a drum' },
      explain: { value: 2, uncertain: false, quote: 'Counting out loud makes the change land on the beat' },
      struggle: { value: 0, uncertain: false, quote: null },
    },
    grid: { showUp: 1, evidence: 2, explain: 2, struggle: 0, growth: 1 },
    uncertain: { evidence: false, explain: false, struggle: false },
    transcript:
      'For the remix I explained the C to G change to my cousin as a drum: count one two three four and move on two. I played it slowly while counting out loud. It landed on the beat. I did not name a tricky part today.',
    errorCode: null,
    createdAt: '2026-12-28T15:10:00.000Z',
    scoredAt: '2026-12-28T15:10:06.000Z',
  },
  feedback: {
    ollieLine: 'Short and honest, Riya. The drum count worked. Name one tricky bit next time.',
    perCheck: {
      evidence: 'You gave one concrete detail: counting like a drum while playing C to G.',
      explain: 'You explained why it works: counting out loud keeps the change on the beat.',
      struggle: 'No tricky bit today. A full proof works better when you name one.',
    },
    beforeAfterNote: null,
  },
  quote: 'I played C to G while counting like a drum',
  tracker: {
    streak: {
      current: 4,
      state: 'active',
      uTurnUsed: false,
      uTurnAvailable: true,
      comebackEarned: false,
      seasonDays: [
        { day: 1, proofDate: '2026-12-25', event: 'teach_it', status: 'done', score: 5.0 },
        { day: 2, proofDate: '2026-12-26', event: 'tricky_bit', status: 'done', score: 6.7 },
        { day: 3, proofDate: '2026-12-27', event: 'from_memory', status: 'done', score: 6.7 },
        { day: 4, proofDate: '2026-12-28', event: 'remix', status: 'done', score: 6.0 },
        { day: 5, proofDate: '2026-12-29', event: 'before_after', status: 'upcoming', score: null },
      ],
    },
    seasonDay: 4,
    seasonTotal: 5,
    notebook: { title: 'Count the C to G change like a drum', status: 'learned' },
  },
  share: {
    candidates: ['Counting out loud makes the change land on the beat', 'I played C to G while counting like a drum'],
    card: null,
  },
  next: { todayPath: PAGES.today },
};

export const fixtureReceiptNeedsCrewmate: ReceiptResponse = {
  proof: {
    id: FIXTURE_IDS.tanviDay5Proof,
    proofDate: '2026-12-29',
    issueNo: 5,
    event: 'before_after',
    mode: 'full',
    status: 'needs_witness',
    isBaseline: false,
    isRescue: false,
    isBonus: false,
    proofScore: null,
    capped: false,
    checks: null,
    grid: null,
    uncertain: null,
    transcript:
      'Before, on day one, I could only read Tamil slowly and I skipped the long words. Today I read a full news headline about the morning trains without stopping, and then I explained what it meant in my own words.',
    errorCode: null,
    createdAt: '2026-12-29T13:20:00.000Z',
    scoredAt: null,
  },
  feedback: null,
  quote: null,
  tracker: {
    streak: {
      current: 5,
      state: 'active',
      uTurnUsed: false,
      uTurnAvailable: true,
      comebackEarned: false,
      seasonDays: [
        { day: 1, proofDate: '2026-12-25', event: 'teach_it', status: 'done', score: 5.0 },
        { day: 2, proofDate: '2026-12-26', event: 'tricky_bit', status: 'done', score: 5.0 },
        { day: 3, proofDate: '2026-12-27', event: 'from_memory', status: 'done', score: 5.0 },
        { day: 4, proofDate: '2026-12-28', event: 'remix', status: 'done', score: 6.7 },
        { day: 5, proofDate: '2026-12-29', event: 'before_after', status: 'done', score: null },
      ],
    },
    seasonDay: 5,
    seasonTotal: 5,
    notebook: null,
  },
  share: { candidates: [], card: null },
  next: { todayPath: PAGES.today },
};


/* ------------------------------------------------------------------ */
/* Shelf skills (multi-skill)                                           */
/* ------------------------------------------------------------------ */

export const fixtureSkillSummaries: SkillSummary[] = [
  {
    id: 'fx-skill-riya',
    name: 'Guitar',
    declaredLevel: 'some',
    focusMilestone: 'Switch between C and G without looking at your fretting hand',
    themeKey: 'marigold',
    icon: 'guitar',
    plan: fixturePlan,
    isSelected: true,
    scheduledToday: true,
    minutesThisWeek: 95,
    weeklyTargetMinutes: 120,
    daysThisWeek: 4,
    weekMinutes: [20, 0, 20, 20, 0, 15, 20],
    totalMinutes: 330,
    totalProofs: 5,
    lastProofScore: 8.3,
    todayCheckinId: null,
    todayHasProof: false,
    elo: { rating: 1124, rank: 318, delta: 18, proofsRated: 5 },
  },
  {
    id: 'fx-skill-python',
    name: 'Python',
    declaredLevel: 'new',
    focusMilestone: 'Write a loop that sums a list without looking it up',
    themeKey: 'indigo',
    icon: 'python',
    plan: {
      ...fixturePlan,
      id: 'fx-plan-python',
      daysOfWeek: [false, true, false, true, false, true, false],
      minutesTarget: 15,
      ifThenText: 'If I open my laptop after lunch, then I will practise 15 min Python.',
    },
    isSelected: false,
    scheduledToday: false,
    minutesThisWeek: 45,
    weeklyTargetMinutes: 45,
    daysThisWeek: 3,
    weekMinutes: [15, 0, 0, 15, 0, 0, 15],
    totalMinutes: 90,
    totalProofs: 4,
    lastProofScore: 6.7,
    todayCheckinId: null,
    todayHasProof: false,
    elo: { rating: 1042, rank: 1290, delta: -6, proofsRated: 4 },
  },
  {
    id: 'fx-skill-tamil',
    name: 'Tamil reading',
    declaredLevel: 'some',
    focusMilestone: 'Read a full news headline without stopping',
    themeKey: 'rose',
    icon: 'tamil',
    plan: {
      ...fixturePlan,
      id: 'fx-plan-tamil',
      daysOfWeek: [false, false, true, false, true, false, true],
      minutesTarget: 20,
      ifThenText: 'If I finish my morning tea, then I will read 20 min Tamil.',
    },
    isSelected: false,
    scheduledToday: false,
    minutesThisWeek: 40,
    weeklyTargetMinutes: 60,
    daysThisWeek: 2,
    weekMinutes: [0, 0, 20, 0, 0, 20, 0],
    totalMinutes: 120,
    totalProofs: 3,
    lastProofScore: 7.5,
    todayCheckinId: null,
    todayHasProof: false,
    elo: { rating: 400, rank: null, delta: null, proofsRated: 0 },
  },
  {
    id: 'fx-skill-reading',
    name: 'Reading',
    declaredLevel: 'some',
    focusMilestone: 'Read twenty pages a day without losing the thread',
    themeKey: 'leaf',
    icon: 'book',
    plan: {
      ...fixturePlan,
      id: 'fx-plan-reading',
      daysOfWeek: [true, true, true, true, true, true, true],
      minutesTarget: 25,
      preferredTime: '21:00',
      ifThenText: 'If it is 9:00 pm, then I will practise 25 min Reading.',
    },
    isSelected: false,
    scheduledToday: true,
    minutesThisWeek: 110,
    weeklyTargetMinutes: 175,
    daysThisWeek: 4,
    weekMinutes: [25, 0, 25, 30, 0, 30, 25],
    totalMinutes: 240,
    totalProofs: 3,
    lastProofScore: 6.7,
    todayCheckinId: null,
    todayHasProof: false,
    elo: { rating: 400, rank: null, delta: null, proofsRated: 0 },
  },
];

/** Dev-only preview data for the global ladder sheet (real UI hides when API is absent). */
export const fixtureGlobalLeaderboard: GlobalLeaderboardResponse = {
  skillName: 'Guitar',
  totalPlayers: 2048,
  myRank: 318,
  myRating: 1124,
  myDelta: 18,
  entries: [
    { rank: 1, displayName: 'Kabir', rating: 1348, delta: 12, proofsRated: 14 },
    { rank: 2, displayName: 'Meera', rating: 1312, delta: 4, proofsRated: 11 },
    { rank: 3, displayName: 'Arjun', rating: 1286, delta: -8, proofsRated: 12 },
    { rank: 4, displayName: 'Sana', rating: 1231, delta: 16, proofsRated: 9 },
    { rank: 5, displayName: 'Dev', rating: 1180, delta: 9, proofsRated: 8 },
  ],
};

/* ------------------------------------------------------------------ */
/* Today                                                                */
/* ------------------------------------------------------------------ */

const todayBaseSkill = {
  skillId: 'fx-skill-riya',
  skillName: 'Guitar',
  skillThemeKey: 'marigold' as const,
  skillIcon: 'guitar' as const,
};

const recentGuitarDay1: NonNullable<TodayState['recentSessions']>[number] = {
  proofDate: '2026-12-25',
  minutes: 10,
  note: 'C chord and first switch to G',
  photoUrl: null,
  proofId: 'fx-proof-riya-day1',
  proofScore: 5.0,
  event: 'teach_it',
  isBonus: false,
  isRescue: false,
  status: 'scored',
};

const recentGuitarDay2: NonNullable<TodayState['recentSessions']>[number] = {
  proofDate: '2026-12-26',
  minutes: 20,
  note: 'Slow C to G change with thumb behind the neck',
  photoUrl: '/art/practice-placeholder.jpg',
  proofId: FIXTURE_IDS.riyaDay2Proof,
  proofScore: 8.3,
  event: 'tricky_bit',
  isBonus: false,
  isRescue: false,
  status: 'scored',
};

const baseToday = {
  ...todayBaseSkill,
  minutesToday: 0,
  proofAlreadySubmitted: false,
  dayProofId: null,
  dayProofSkillName: null,
  recentSessions: [recentGuitarDay1],
  proofDate: '2026-12-26',
  issueNo: 2,
  seasonNo: 1,
  seasonDay: 2 as const,
  event: 'tricky_bit' as const,
  cutoffAt: '2026-12-26T22:30:00.000Z',
  isScheduled: true,
  plan: fixturePlan,
  fullThreshold: 10,
  reminderDue: false,
  focusMilestone: 'Switch between C and G without looking at your fretting hand',
  nextEvent: 'from_memory' as const,
  twoMinPlan: {
    minutes: 2,
    action: 'Play C to G five slow times, placing your pinky first, and record one line about where it drags.',
    focusMilestone: 'Switch between C and G without looking at your fretting hand',
  },
  elo: { rating: 1124, rank: 318, delta: 18, proofsRated: 5 },
};

export const fixtureToday: TodayState = {
  ...baseToday,
  checkin: null,
  proof: null,
  cta: 'start',
  streak: {
    current: 1,
    state: 'active',
    uTurnUsed: false,
    uTurnAvailable: true,
    comebackEarned: false,
    seasonDays: [
      { day: 1, proofDate: '2026-12-25', event: 'teach_it', status: 'done', score: 6.7 },
      { day: 2, proofDate: '2026-12-26', event: 'tricky_bit', status: 'today', score: null },
      { day: 3, proofDate: '2026-12-27', event: 'from_memory', status: 'rest', score: null },
      { day: 4, proofDate: '2026-12-28', event: 'remix', status: 'upcoming', score: null },
      { day: 5, proofDate: '2026-12-29', event: 'before_after', status: 'upcoming', score: null },
    ],
  },
  uploadsUsed: 0,
  uploadsRemaining: 3,
};

export const fixtureTodayDone: TodayState = {
  ...baseToday,
  minutesToday: 20,
  proofAlreadySubmitted: true,
  dayProofId: FIXTURE_IDS.riyaDay2Proof,
  dayProofSkillName: 'Guitar',
  recentSessions: [recentGuitarDay2, recentGuitarDay1],
  checkin: {
    id: 'fx-checkin-riya-day2',
    mode: 'full',
    isBonus: false,
    loggedMinutes: 20,
    logNote: null,
    showUp: 2,
    createdAt: '2026-12-26T13:40:00.000Z',
  },
  proof: fixtureReceiptRiyaDay2.proof,
  cta: 'see_card',
  streak: {
    current: 2,
    state: 'active',
    uTurnUsed: false,
    uTurnAvailable: true,
    comebackEarned: false,
    seasonDays: seasonDaysRiyaDay2Done,
  },
  uploadsUsed: 1,
  uploadsRemaining: 2,
};

export const fixtureTodayRest: TodayState = {
  ...todayBaseSkill,
  minutesToday: 0,
  proofAlreadySubmitted: false,
  dayProofId: null,
  dayProofSkillName: null,
  recentSessions: [recentGuitarDay2, recentGuitarDay1],
  proofDate: '2026-12-27',
  issueNo: 3,
  seasonNo: 1,
  seasonDay: 3,
  event: 'from_memory',
  cutoffAt: '2026-12-27T22:30:00.000Z',
  isScheduled: false,
  plan: fixturePlan,
  fullThreshold: 10,
  reminderDue: false,
  focusMilestone: 'Switch between C and G without looking at your fretting hand',
  nextEvent: 'remix',
  twoMinPlan: {
    minutes: 2,
    action: 'Optional bonus: play C to G five slow times and notice where your pinky lands.',
    focusMilestone: 'Switch between C and G without looking at your fretting hand',
  },
  checkin: null,
  proof: null,
  cta: 'rest',
  streak: {
    current: 2,
    state: 'rest',
    uTurnUsed: false,
    uTurnAvailable: true,
    comebackEarned: false,
    seasonDays: [
      { day: 1, proofDate: '2026-12-25', event: 'teach_it', status: 'done', score: 6.7 },
      { day: 2, proofDate: '2026-12-26', event: 'tricky_bit', status: 'done', score: 8.3 },
      { day: 3, proofDate: '2026-12-27', event: 'from_memory', status: 'rest', score: null },
      { day: 4, proofDate: '2026-12-28', event: 'remix', status: 'upcoming', score: null },
      { day: 5, proofDate: '2026-12-29', event: 'before_after', status: 'upcoming', score: null },
    ],
  },
  uploadsUsed: 0,
  uploadsRemaining: 3,
};

export const fixtureBootstrapSignedIn: BootstrapResponse = {
  profile: fixtureProfile,
  crew: fixtureCrew,
  needsOnboarding: false,
  today: fixtureToday,
  skills: fixtureSkillSummaries,
  creditsExhausted: false,
};

export const fixtureBootstrapNewUser: BootstrapResponse = {
  profile: {
    id: 'fx-user-new',
    displayName: 'New Learner',
    ollieLang: 'en-IN',
    avatarColor: 'leaf',
    onboardedAt: null,
    createdAt: '2026-12-25T15:00:00.000Z',
  },
  crew: null,
  needsOnboarding: true,
  today: null,
  creditsExhausted: false,
};

export const fixtureAuthSignedIn: AuthResponse = {
  status: 'signed_in',
  profile: fixtureProfile,
  crew: fixtureCrew,
  needsOnboarding: false,
  nextPath: PAGES.today,
};

/* ------------------------------------------------------------------ */
/* Crew overview: Hostel Crew worked example                            */
/* ------------------------------------------------------------------ */

const gridExcellent = { showUp: 2 as const, evidence: 2 as const, explain: 2 as const, struggle: 1 as const, growth: 2 as const };

function feedItem(overrides: Partial<FeedItem> & Pick<FeedItem, 'proofId' | 'userId' | 'displayName' | 'avatarColor'>): FeedItem {
  return {
    skillName: null,
    isMe: false,
    proofDate: '2026-12-29',
    issueNo: 5,
    event: 'before_after',
    mode: 'full',
    status: 'scored',
    proofScore: null,
    capped: false,
    isBaseline: false,
    isRescue: false,
    grid: null,
    checks: null,
    uncertain: null,
    transcript: null,
    quote: null,
    audio: { available: true, seconds: 22 },
    cheerCount: 0,
    cheeredByMe: false,
    canVouch: false,
    canFlag: true,
    canCheer: true,
    vouchedByDisplayName: null,
    myWitnessAction: null,
    createdAt: '2026-12-29T14:00:00.000Z',
    ...overrides,
  };
}

export const fixtureFeed: FeedItem[] = [
  feedItem({
    proofId: FIXTURE_IDS.aishaDay5Proof,
    userId: FIXTURE_IDS.aisha,
    displayName: 'Aisha',
    avatarColor: 'leaf',
    skillName: 'Python',
    proofScore: 8.3,
    grid: gridExcellent,
    checks: {
      evidence: { value: 2, uncertain: false, quote: 'I wrote a loop that reads the file line by line' },
      explain: { value: 2, uncertain: false, quote: 'A loop is easier to read than repeating the same line' },
      struggle: { value: 1, uncertain: false, quote: 'I still forget to close the file' },
    },
    transcript:
      'On day one I could only open a file. Today I wrote a loop that reads the file line by line and counts the words. A loop is easier to read than repeating the same line. I still forget to close the file, so next time I will use a with block.',
    quote: 'I wrote a loop that reads the file line by line',
    audio: { available: true, seconds: 24 },
    cheerCount: 2,
    createdAt: '2026-12-29T13:05:00.000Z',
  }),
  feedItem({
    proofId: FIXTURE_IDS.rohanDay5Proof,
    userId: FIXTURE_IDS.rohan,
    displayName: 'Rohan',
    avatarColor: 'indigo',
    skillName: 'UPSC',
    proofScore: 8.3,
    grid: gridExcellent,
    checks: {
      evidence: { value: 2, uncertain: false, quote: 'I drew the river map from memory' },
      explain: { value: 2, uncertain: false, quote: 'The tributaries join from the left bank' },
      struggle: { value: 1, uncertain: false, quote: 'I mixed up two tributaries' },
    },
    transcript:
      'Before, I could name three rivers. Today I drew the river map from memory and marked where the tributaries join from the left bank. I mixed up two tributaries near the delta, so I will redraw that corner tomorrow.',
    quote: 'Today I drew the river map from memory',
    cheerCount: 1,
    cheeredByMe: true,
    createdAt: '2026-12-29T13:30:00.000Z',
  }),
  feedItem({
    proofId: FIXTURE_IDS.tanviDay5Proof,
    userId: FIXTURE_IDS.tanvi,
    displayName: 'Tanvi',
    avatarColor: 'vermilion',
    skillName: 'Tamil',
    status: 'needs_witness',
    canVouch: true,
    transcript:
      'Before, on day one, I could only read Tamil slowly and I skipped the long words. Today I read a full news headline about the morning trains without stopping, and then I explained what it meant in my own words.',
    audio: { available: true, seconds: 21 },
    createdAt: '2026-12-29T13:20:00.000Z',
  }),
  feedItem({
    proofId: FIXTURE_IDS.riyaDay5Proof,
    userId: FIXTURE_IDS.riya,
    displayName: 'Riya',
    avatarColor: 'marigold',
    skillName: 'Guitar',
    isMe: true,
    proofScore: 8.3,
    grid: gridExcellent,
    checks: {
      evidence: { value: 2, uncertain: false, quote: 'I played the whole verse' },
      explain: { value: 2, uncertain: false, quote: 'I kept my thumb behind the neck through every change' },
      struggle: { value: 1, uncertain: false, quote: 'I still rush the last C' },
    },
    transcript: riyaDay5Transcript,
    quote: 'I played the whole verse',
    cheerCount: 1,
    canFlag: false,
    canCheer: false,
    createdAt: '2026-12-29T14:00:00.000Z',
  }),
];

export const fixtureFeedItemNeedsCrewmate: FeedItem = fixtureFeed[2];

export const fixtureCrewOverview: CrewOverviewResponse = {
  crew: fixtureCrew,
  season: {
    seasonNo: 1,
    proofDate: '2026-12-29',
    issueNo: 5,
    day: 5,
    totalDays: 5,
    event: 'before_after',
    closed: false,
  },
  myRole: 'admin',
  members: [
    {
      userId: FIXTURE_IDS.aisha,
      displayName: 'Aisha',
      avatarColor: 'leaf',
      skillName: 'Python',
      role: 'member',
      joinedAt: '2026-12-24T10:00:00.000Z',
      currentStreak: 5,
      isMe: false,
    },
    {
      userId: FIXTURE_IDS.rohan,
      displayName: 'Rohan',
      avatarColor: 'indigo',
      skillName: 'UPSC',
      role: 'member',
      joinedAt: '2026-12-24T10:05:00.000Z',
      currentStreak: 5,
      isMe: false,
    },
    {
      userId: FIXTURE_IDS.tanvi,
      displayName: 'Tanvi',
      avatarColor: 'vermilion',
      skillName: 'Tamil',
      role: 'member',
      joinedAt: '2026-12-24T10:10:00.000Z',
      currentStreak: 5,
      isMe: false,
    },
    {
      userId: FIXTURE_IDS.riya,
      displayName: 'Riya',
      avatarColor: 'marigold',
      skillName: 'Guitar',
      role: 'admin',
      joinedAt: '2026-12-24T09:55:00.000Z',
      currentStreak: 5,
      isMe: true,
    },
  ],
  todayBoard: {
    ranked: [
      {
        userId: FIXTURE_IDS.aisha,
        displayName: 'Aisha',
        avatarColor: 'leaf',
        skillName: 'Python',
        isMe: false,
        proofId: FIXTURE_IDS.aishaDay5Proof,
        rank: 1,
        proofScore: 8.3,
        capped: false,
        grid: gridExcellent,
        checks: { evidence: 2, explain: 2, struggle: 1 },
        isDailyChamp: true,
        streak: 5,
      },
      {
        userId: FIXTURE_IDS.rohan,
        displayName: 'Rohan',
        avatarColor: 'indigo',
        skillName: 'UPSC',
        isMe: false,
        proofId: FIXTURE_IDS.rohanDay5Proof,
        rank: 1,
        proofScore: 8.3,
        capped: false,
        grid: gridExcellent,
        checks: { evidence: 2, explain: 2, struggle: 1 },
        isDailyChamp: true,
        streak: 5,
      },
      {
        userId: FIXTURE_IDS.riya,
        displayName: 'Riya',
        avatarColor: 'marigold',
        skillName: 'Guitar',
        isMe: true,
        proofId: FIXTURE_IDS.riyaDay5Proof,
        rank: 1,
        proofScore: 8.3,
        capped: false,
        grid: gridExcellent,
        checks: { evidence: 2, explain: 2, struggle: 1 },
        isDailyChamp: true,
        streak: 5,
      },
      {
        userId: FIXTURE_IDS.tanvi,
        displayName: 'Tanvi',
        avatarColor: 'vermilion',
        skillName: 'Tamil',
        isMe: false,
        proofId: 'fx-proof-tanvi-day4',
        rank: 4,
        proofScore: 6.7,
        capped: false,
        grid: { showUp: 2, evidence: 2, explain: 2, struggle: 0, growth: 2 },
        checks: { evidence: 2, explain: 2, struggle: 0 },
        isDailyChamp: false,
        streak: 5,
      },
    ],
    dailyChampIds: [FIXTURE_IDS.aisha, FIXTURE_IDS.rohan, FIXTURE_IDS.riya],
    baselineToday: [],
    pending: [],
    rest: [],
    rescues: [],
  },
  league: {
    seasonNo: 1,
    asOfProofDate: '2026-12-29',
    closed: false,
    rows: [
      {
        userId: FIXTURE_IDS.aisha,
        displayName: 'Aisha',
        avatarColor: 'leaf',
        skillName: 'Python',
        isMe: false,
        rank: 1,
        eligible: true,
        status: 'ranked',
        leagueScore: 85.3,
        growthIndex: 1.0,
        quality: 0.732,
        consistency: 1.0,
        anchor: 6.1667,
        points: { growth: 5.0, quality: 40.26, consistency: 40.0 },
        proofsCounted: 5,
        mostImproved: true,
      },
      {
        userId: FIXTURE_IDS.rohan,
        displayName: 'Rohan',
        avatarColor: 'indigo',
        skillName: 'UPSC',
        isMe: false,
        rank: 2,
        eligible: true,
        status: 'ranked',
        leagueScore: 78.5,
        growthIndex: 0.5167,
        quality: 0.798,
        consistency: 0.8,
        anchor: 7.2667,
        points: { growth: 2.58, quality: 43.89, consistency: 32.0 },
        proofsCounted: 5,
        mostImproved: false,
      },
      {
        userId: FIXTURE_IDS.tanvi,
        displayName: 'Tanvi',
        avatarColor: 'vermilion',
        skillName: 'Tamil',
        isMe: false,
        rank: 3,
        eligible: true,
        status: 'ranked',
        leagueScore: 75.3,
        growthIndex: 0.8167,
        quality: 0.568,
        consistency: 1.0,
        anchor: 4.5,
        points: { growth: 4.08, quality: 31.24, consistency: 40.0 },
        proofsCounted: 5,
        mostImproved: false,
      },
      {
        userId: FIXTURE_IDS.riya,
        displayName: 'Riya',
        avatarColor: 'marigold',
        skillName: 'Guitar',
        isMe: true,
        rank: 4,
        eligible: true,
        status: 'ranked',
        leagueScore: 69.5,
        growthIndex: 0.5167,
        quality: 0.634,
        consistency: 0.8,
        anchor: 5.6333,
        points: { growth: 2.58, quality: 34.87, consistency: 32.0 },
        proofsCounted: 5,
        mostImproved: false,
      },
    ],
    mostImprovedUserIds: [FIXTURE_IDS.aisha],
    explainer: {
      formula: 'League Score = 5% Growth + 55% Proof Quality + 40% Consistency',
      weights: { growth: 5, quality: 55, consistency: 40 },
      anchorRule:
        'Anchor = average of your Baseline and your first two scored proofs after it, minus 0.5. Growth compares your latest three scored proofs with that Anchor.',
      eligibility: 'Baseline plus at least one ranked full proof. Most Improved needs Baseline plus two ranked full proofs.',
    },
  },
  crewStreak: {
    current: 5,
    todaySubmitted: 4,
    todayRequired: 3,
    todayScheduled: 4,
    todayState: 'met',
    explanation: '4 of 4 Crewmates practised today. 3 were needed to keep the Crew streak.',
  },
  feedLocked: false,
  feed: fixtureFeed,
  practiceFeed: [],
};

/** Legacy preview alias kept for callers; the feed is never locked now. */
export const fixtureCrewOverviewLocked: CrewOverviewResponse = {
  ...fixtureCrewOverview,
  season: {
    seasonNo: 1,
    proofDate: '2026-12-29',
    issueNo: 5,
    day: 5,
    totalDays: 5,
    event: 'before_after',
    closed: false,
  },
  feedLocked: false,
  feed: fixtureFeed,
};

/* ------------------------------------------------------------------ */
/* Skill tracker                                                        */
/* ------------------------------------------------------------------ */

export const fixtureSkillOverview: SkillOverviewResponse = {
  skill: {
    id: 'fx-skill-riya',
    name: 'Guitar',
    declaredLevel: 'some',
    ladder: fixtureLadder,
    focusMilestone: 'Switch between C and G without looking at your fretting hand',
    active: true,
  },
  plan: fixturePlan,
  stats: {
    proofQuality: 6.34,
    growthIndex: 0.5167,
    consistency: 0.8,
    totalMinutes: 90,
    proofsFull: 5,
    proofsRescue: 0,
    currentStreak: 5,
  },
  weekly: {
    days: [
      { date: '2026-12-24', weekday: 4, minutes: 20, scheduled: true, hasProof: true },
      { date: '2026-12-25', weekday: 5, minutes: 10, scheduled: true, hasProof: true },
      { date: '2026-12-26', weekday: 6, minutes: 20, scheduled: true, hasProof: true },
      { date: '2026-12-27', weekday: 0, minutes: 0, scheduled: false, hasProof: false },
      { date: '2026-12-28', weekday: 1, minutes: 20, scheduled: true, hasProof: true },
      { date: '2026-12-29', weekday: 2, minutes: 20, scheduled: true, hasProof: true },
      { date: '2026-12-30', weekday: 3, minutes: 15, scheduled: true, hasProof: false },
    ],
    totalMinutes: 125,
    targetMinutes: 120,
    daysLogged: 6,
    latestProofScore: 8.3,
  },
  practiceLog: [
    {
      proofId: null,
      proofDate: '2026-12-30',
      issueNo: 6,
      event: 'teach_it',
      dayStatus: 'logged',
      loggedMinutes: 15,
      note: 'Ran the C to G change with a metronome at 60 bpm',
      photoUrl: '/art/practice-placeholder.jpg',
      isRescue: false,
      isBonus: true,
      isBaseline: false,
      proofScore: null,
      capped: false,
      grid: null,
      checks: null,
      uncertain: null,
      transcript: null,
      feedback: null,
      audio: { available: false, seconds: 0 },
      shareCard: null,
    },
    {
      proofId: FIXTURE_IDS.riyaDay5Proof,
      proofDate: '2026-12-29',
      issueNo: 5,
      event: 'before_after',
      dayStatus: 'scored',
      loggedMinutes: 20,
      note: 'Whole verse with the down-down-up strum',
      photoUrl: '/art/practice-placeholder.jpg',
      isRescue: false,
      isBonus: false,
      isBaseline: false,
      proofScore: 8.3,
      capped: false,
      grid: gridExcellent,
      checks: {
        evidence: { value: 2, uncertain: false, quote: 'I played the whole verse' },
        explain: { value: 2, uncertain: false, quote: 'I kept my thumb behind the neck through every change' },
        struggle: { value: 1, uncertain: false, quote: 'I still rush the last C' },
      },
      uncertain: { evidence: false, explain: false, struggle: false },
      transcript: riyaDay5Transcript,
      feedback: {
        perCheck: {
          evidence: 'You showed the whole verse, not just the easy part.',
          explain: 'You compared then and now clearly.',
          struggle: 'You named one honest gap: rushing the last C.',
        },
        ollieLine: 'The verse held together, Riya. Count the last bar out loud tomorrow.',
        beforeAfterNote: 'Then: you named the chord. Now: you played the verse together.',
      },
      audio: { available: true, seconds: 25 },
      shareCard: { cardId: FIXTURE_IDS.fourMemberCard, url: `${APP_URL}/share/${FIXTURE_IDS.fourMemberCard}` },
    },
    {
      proofId: 'fx-proof-riya-day4',
      proofDate: '2026-12-28',
      issueNo: 4,
      event: 'remix',
      dayStatus: 'scored',
      loggedMinutes: 20,
      isRescue: false,
      isBonus: false,
      isBaseline: false,
      proofScore: 5.0,
      capped: false,
      grid: { showUp: 2, evidence: 1, explain: 1, struggle: 1, growth: 0 },
      checks: {
        evidence: { value: 1, uncertain: false, quote: 'I played the change to my cousin' },
        explain: { value: 1, uncertain: false, quote: 'I told her it is like a drum count' },
        struggle: { value: 1, uncertain: false, quote: 'She did not follow the counting' },
      },
      uncertain: { evidence: false, explain: false, struggle: false },
      transcript: 'I tried to explain the C to G change to my cousin as a drum count. She did not follow the counting at first.',
      feedback: {
        perCheck: {
          evidence: 'One concrete detail: showing the change to your cousin.',
          explain: 'You compared it to a drum count, but did not say why that helps.',
          struggle: 'You noticed she did not follow. Name what you would change.',
        },
        ollieLine: 'Explaining to someone else is a real test. Try the drum count with a clap tomorrow.',
        beforeAfterNote: null,
      },
      audio: { available: true, seconds: 19 },
      shareCard: null,
    },
    {
      proofId: 'fx-proof-riya-day3',
      proofDate: '2026-12-27',
      issueNo: 3,
      event: 'from_memory',
      dayStatus: 'scored',
      loggedMinutes: 20,
      isRescue: false,
      isBonus: false,
      isBaseline: false,
      proofScore: 6.7,
      capped: false,
      grid: { showUp: 2, evidence: 2, explain: 2, struggle: 0, growth: 1 },
      checks: {
        evidence: { value: 2, uncertain: false, quote: 'I played C to G without looking at my hand' },
        explain: { value: 2, uncertain: false, quote: 'My thumb stayed behind the neck' },
        struggle: { value: 0, uncertain: false, quote: null },
      },
      uncertain: { evidence: false, explain: false, struggle: false },
      transcript: 'Without looking, I played C to G and my thumb stayed behind the neck. I did not name a tricky part.',
      feedback: {
        perCheck: {
          evidence: 'You recalled the C to G change and showed it.',
          explain: 'You recalled the key detail: thumb behind the neck.',
          struggle: 'No gap named today.',
        },
        ollieLine: 'You remembered the thumb cue without notes. Name one tricky bit next time.',
        beforeAfterNote: null,
      },
      audio: { available: true, seconds: 18 },
      shareCard: null,
    },
    {
      proofId: 'fx-proof-riya-day2',
      proofDate: '2026-12-26',
      issueNo: 2,
      event: 'tricky_bit',
      dayStatus: 'scored',
      loggedMinutes: 20,
      isRescue: false,
      isBonus: false,
      isBaseline: false,
      proofScore: 6.7,
      capped: false,
      grid: { showUp: 2, evidence: 1, explain: 2, struggle: 1, growth: 1 },
      checks: {
        evidence: { value: 1, uncertain: false, quote: 'I worked on C to G' },
        explain: { value: 2, uncertain: false, quote: 'I slowed down and kept my thumb behind the neck' },
        struggle: { value: 1, uncertain: false, quote: 'My pinky drags on the C change' },
      },
      uncertain: { evidence: false, explain: false, struggle: false },
      transcript: 'I worked on C to G. I slowed down and kept my thumb behind the neck. My pinky drags on the C change.',
      feedback: {
        perCheck: {
          evidence: 'One concrete detail: C to G.',
          explain: 'Clear fix: slower changes with your thumb behind the neck.',
          struggle: 'You named the pinky drag. Say what you tried next.',
        },
        ollieLine: 'Slowing down is a real fix. What did you try next?',
        beforeAfterNote: null,
      },
      audio: { available: true, seconds: 22 },
      shareCard: null,
    },
    {
      proofId: 'fx-proof-riya-day1',
      proofDate: '2026-12-25',
      issueNo: 1,
      event: 'teach_it',
      dayStatus: 'scored',
      loggedMinutes: 10,
      note: 'First C chord and one slow change to G',
      photoUrl: null,
      isRescue: false,
      isBonus: false,
      isBaseline: true,
      proofScore: 5.0,
      capped: false,
      grid: { showUp: 1, evidence: 2, explain: 1, struggle: 1, growth: 1 },
      checks: {
        evidence: { value: 2, uncertain: false, quote: 'I played the C chord four times' },
        explain: { value: 1, uncertain: false, quote: 'It is like resting your fingers on a small shelf' },
        struggle: { value: 1, uncertain: false, quote: 'One string buzzes' },
      },
      uncertain: { evidence: false, explain: false, struggle: false },
      transcript: 'I played the C chord four times. It is like resting your fingers on a small shelf. One string buzzes.',
      feedback: {
        perCheck: {
          evidence: 'You showed the C chord four times.',
          explain: 'A useful picture: fingers on a small shelf. Add why it helps.',
          struggle: 'One string buzzes. Say which string.',
        },
        ollieLine: 'That is your Baseline, Riya. The next full proof is ranked.',
        beforeAfterNote: null,
      },
      audio: { available: true, seconds: 12 },
      shareCard: null,
    },
  ],
  notebook: [
    {
      id: 'fx-nb-1',
      proofId: 'fx-proof-riya-day1',
      title: 'C chord like fingers on a small shelf',
      status: 'retained',
      event: 'teach_it',
      proofDate: '2026-12-25',
      updatedAt: '2026-12-27T14:00:00.000Z',
    },
    {
      id: 'fx-nb-2',
      proofId: 'fx-proof-riya-day2',
      title: 'Slow C to G change, thumb behind the neck',
      status: 'needs_relearning',
      event: 'tricky_bit',
      proofDate: '2026-12-26',
      updatedAt: '2026-12-28T14:00:00.000Z',
    },
    {
      id: 'fx-nb-3',
      proofId: 'fx-proof-riya-day3',
      title: 'Thumb cue recalled without notes',
      status: 'learned',
      event: 'from_memory',
      proofDate: '2026-12-27',
      updatedAt: '2026-12-27T14:00:00.000Z',
    },
    {
      id: 'fx-nb-4',
      proofId: 'fx-proof-riya-day4',
      title: 'Drum count for the C to G change',
      status: 'learned',
      event: 'remix',
      proofDate: '2026-12-28',
      updatedAt: '2026-12-28T14:00:00.000Z',
    },
    {
      id: 'fx-nb-5',
      proofId: FIXTURE_IDS.riyaDay5Proof,
      title: 'Whole verse held together at a slow tempo',
      status: 'learned',
      event: 'before_after',
      proofDate: '2026-12-29',
      updatedAt: '2026-12-29T14:00:00.000Z',
    },
  ],
  twoMinPlan: {
    minutes: 2,
    action: 'Play C to G five slow times, placing your pinky first, and record one line about where it drags.',
    focusMilestone: 'Switch between C and G without looking at your fretting hand',
  },
};

/* ------------------------------------------------------------------ */
/* Proof Card / share landing                                           */
/* ------------------------------------------------------------------ */

const day2Quote = 'Clean F chord today. My pinky still drags on the C change.';

export const fixtureShareCard: ShareCardResponse = {
  cardId: FIXTURE_IDS.riyaDay2Card,
  url: `${APP_URL}/share/${FIXTURE_IDS.riyaDay2Card}`,
  text: [
    '🎯 ELO #02',
    'Tricky bit',
    'Guitar',
    '8.3/10',
    'Streak 2🔥',
    '🟩🟩🟩🟨🟩',
    '',
    `"${day2Quote}"`,
    '',
    'Beat 1/3 Crewmates?',
    `Start your own practice: ${APP_URL}/share/${FIXTURE_IDS.riyaDay2Card}`,
  ].join('\n'),
  preview: {
    issueNo: 2,
    event: 'tricky_bit',
    proofScore: 8.3,
    capped: false,
    isRescue: false,
    isBaseline: false,
    grid: { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 },
    uncertain: null,
    streak: 2,
    quote: day2Quote,
    sharerName: 'Riya',
    skillName: 'Guitar',
    beat: { k: 1, of: 3 },
    url: `${APP_URL}/share/${FIXTURE_IDS.riyaDay2Card}`,
    text: [
      '🎯 ELO #02',
      'Tricky bit',
      'Guitar',
      '8.3/10',
      'Streak 2🔥',
      '🟩🟩🟩🟨🟩',
      '',
      `"${day2Quote}"`,
      '',
      'Beat 1/3 Crewmates?',
      `Start your own practice: ${APP_URL}/share/${FIXTURE_IDS.riyaDay2Card}`,
    ].join('\n'),
  },
};

export const fixtureShareCardData: ShareCardData = {
  cardId: FIXTURE_IDS.riyaDay2Card,
  issueNo: 2,
  proofDate: '2026-12-26',
  event: 'tricky_bit',
  proofScore: 8.3,
  capped: false,
  isRescue: false,
  grid: { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 },
  streak: 2,
  quote: day2Quote,
  sharerName: 'Riya',
  skillName: 'Guitar',
  beat: { k: 1, of: 3 },
  practicePhotoUrl: null,
  createdAt: '2026-12-26T14:10:00.000Z',
};

/** 4-member Crew sample: Beat 2/3 Crewmates? */
export const fixtureShareCardFour: ShareCardData = {
  cardId: FIXTURE_IDS.fourMemberCard,
  issueNo: 5,
  proofDate: '2026-12-29',
  event: 'before_after',
  proofScore: 8.3,
  capped: false,
  isRescue: false,
  grid: gridExcellent,
  streak: 5,
  quote: 'I played the whole verse',
  sharerName: 'Riya',
  skillName: 'Guitar',
  beat: { k: 2, of: 3 },
  practicePhotoUrl: null,
  createdAt: '2026-12-29T14:15:00.000Z',
};

export const fixtureShareCardFourText = [
  '🎯 ELO #05',
  'Then and now',
  'Guitar',
  '8.3/10',
  'Streak 5🔥',
  '🟩🟩🟩🟨🟩',
  '',
  '"I played the whole verse"',
  '',
  'Beat 2/3 Crewmates?',
  `Start your own practice: ${APP_URL}/share/${FIXTURE_IDS.fourMemberCard}`,
].join('\n');

/** Baseline card with hidden skill and no Beat line. */
export const fixtureShareCardBaseline: ShareCardData = {
  cardId: FIXTURE_IDS.baselineCard,
  issueNo: 1,
  proofDate: '2026-12-25',
  event: 'teach_it',
  proofScore: 5.0,
  capped: false,
  isRescue: false,
  grid: { showUp: 1, evidence: 2, explain: 1, struggle: 1, growth: 1 },
  streak: 1,
  quote: 'I played the C chord four times',
  sharerName: 'Riya',
  skillName: null,
  beat: null,
  practicePhotoUrl: null,
  createdAt: '2026-12-25T14:00:00.000Z',
};

export const fixtureShareCardBaselineText = [
  '🎯 ELO #01',
  'Practice update',
  '5.0/10',
  'Streak 1🔥',
  '🟨🟩🟨🟨🟨',
  '',
  '"I played the C chord four times"',
  '',
  `Start your own practice: ${APP_URL}/share/${FIXTURE_IDS.baselineCard}`,
].join('\n');

/** Rescue card capped at 6.0 with no Beat line. */
export const fixtureShareCardRescue: ShareCardData = {
  cardId: 'fxRescueCard0001',
  issueNo: 4,
  proofDate: '2026-12-28',
  event: 'remix',
  proofScore: 6.0,
  capped: true,
  isRescue: true,
  grid: { showUp: 1, evidence: 2, explain: 2, struggle: 0, growth: 1 },
  uncertain: null,
  streak: 4,
  quote: 'I played C to G while counting like a drum',
  sharerName: 'Riya',
  skillName: 'Guitar',
  beat: null,
  practicePhotoUrl: null,
  createdAt: '2026-12-28T15:20:00.000Z',
};

export const fixtureShareCardRescueText = [
  '🎯 ELO #04',
  'Try it another way',
  'Guitar',
  '6.0/10 (Rescue, capped at 6.0)',
  'Streak 4🔥',
  '🟨🟩🟩⬜🟨',
  '',
  '"I played C to G while counting like a drum"',
  '',
  `Start your own practice: ${APP_URL}/share/fxRescueCard0001`,
].join('\n');

/* ------------------------------------------------------------------ */
/* Expansion preview fixtures: activities, contact, reading            */
/* ------------------------------------------------------------------ */

/** Helper: ISO timestamp for today (IST Proof Day) at HH:MM local time. */
function todayAt(proofDate: string, hhmm: string): string {
  return new Date(`${proofDate}T${hhmm}:00+05:30`).toISOString();
}

export const fixtureActivities: ActivitySummary[] = [
  {
    id: 'fx-act-guitar',
    kind: 'skill',
    title: 'Guitar practice',
    note: 'Slow C to G changes, pinky first',
    skillId: 'fx-skill-riya',
    skillName: 'Guitar',
    startsAt: todayAt('2026-12-26', '19:30'),
    durationMinutes: 20,
    callReminder: true,
    callLeadMinutes: 0,
    myStatus: null,
    myRespondedVia: null,
    call: {
      enabled: true,
      state: 'scheduled',
      scheduledAt: todayAt('2026-12-26', '19:30'),
      isCallback: false,
      snoozeMinutes: null,
      callbacksUsed: 0,
      reason: null,
    },
    participants: [],
    createdByMe: true,
  },
  {
    id: 'fx-act-group-mock',
    kind: 'group',
    title: 'Crew mock test',
    note: 'Twenty minutes of UPSC prelims together, then compare notes.',
    skillId: null,
    skillName: null,
    startsAt: todayAt('2026-12-26', '20:15'),
    durationMinutes: 30,
    callReminder: true,
    callLeadMinutes: 30,
    myStatus: null,
    myRespondedVia: null,
    call: {
      enabled: true,
      state: 'snoozed',
      scheduledAt: todayAt('2026-12-26', '20:25'),
      isCallback: true,
      snoozeMinutes: 10,
      callbacksUsed: 1,
      reason: null,
    },
    participants: [
      { displayName: 'Riya', avatarColor: 'marigold', isMe: true, response: null, respondedAt: null, respondedVia: null },
      { displayName: 'Aisha', avatarColor: 'leaf', isMe: false, response: 'in', respondedAt: '2026-12-26T09:10:00.000Z', respondedVia: 'app' },
      { displayName: 'Rohan', avatarColor: 'indigo', isMe: false, response: null, respondedAt: null, respondedVia: null },
    ],
    createdByMe: false,
  },
  {
    id: 'fx-act-group-review',
    kind: 'group',
    title: 'Tamil reading circle',
    note: 'Bring one headline you read this week.',
    skillId: null,
    skillName: null,
    startsAt: todayAt('2026-12-26', '18:00'),
    durationMinutes: 25,
    callReminder: false,
    callLeadMinutes: 30,
    myStatus: 'out',
    myRespondedVia: 'app',
    call: {
      enabled: false,
      state: 'none',
      scheduledAt: null,
      isCallback: false,
      snoozeMinutes: null,
      callbacksUsed: 0,
      reason: null,
    },
    participants: [
      { displayName: 'Riya', avatarColor: 'marigold', isMe: true, response: 'out', respondedAt: '2026-12-26T08:30:00.000Z', respondedVia: 'app' },
      { displayName: 'Tanvi', avatarColor: 'vermilion', isMe: false, response: 'in', respondedAt: '2026-12-26T08:05:00.000Z', respondedVia: 'call' },
    ],
    createdByMe: true,
  },
];

export const fixtureContact: ContactSettings = {
  phoneE164: '+919876543210',
  callConsent: true,
  callConsentAt: '2026-12-26T07:00:00.000Z',
  callConsentVersion: '2026-12-26',
  callRemindersEnabled: true,
  callable: true,
};

const fixtureReadingCurrent = {
  id: 'fx-read-1',
  skillId: 'fx-skill-reading',
  bookId: 'ol-TheHobbit',
  title: 'The Hobbit',
  authors: ['J.R.R. Tolkien'],
  coverUrl: null,
  totalPages: 310,
  currentPage: 120,
  progressPct: 39,
  status: 'reading' as const,
  rating: null,
  reviewNote: null,
  startedAt: '2026-12-20T14:00:00.000Z',
  finishedAt: null,
  updatedAt: '2026-12-26T13:00:00.000Z',
};

export const fixtureReadingOverview: ReadingOverviewResponse & { shareReadingPublic: boolean } = {
  skillId: 'fx-skill-reading',
  current: fixtureReadingCurrent,
  shelf: [
    fixtureReadingCurrent,
    {
      id: 'fx-read-2',
      skillId: 'fx-skill-reading',
      bookId: 'ol-AtomicHabits',
      title: 'Atomic Habits',
      authors: ['James Clear'],
      coverUrl: null,
      totalPages: 320,
      currentPage: 320,
      progressPct: 100,
      status: 'finished',
      rating: 5,
      reviewNote: 'Tiny cues beat big resolutions.',
      startedAt: '2026-11-20T14:00:00.000Z',
      finishedAt: '2026-12-10T14:00:00.000Z',
      updatedAt: '2026-12-10T14:00:00.000Z',
    },
    {
      id: 'fx-read-3',
      skillId: 'fx-skill-reading',
      bookId: 'ol-Dune',
      title: 'Dune',
      authors: ['Frank Herbert'],
      coverUrl: null,
      totalPages: 412,
      currentPage: 0,
      progressPct: 0,
      status: 'want',
      rating: null,
      reviewNote: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: '2026-12-22T14:00:00.000Z',
    },
  ],
  finishedCount: 1,
  pagesThisWeek: 84,
  minutesThisWeek: 110,
  pagesPerDay7d: 12,
  activeDaysThisWeek: 4,
  recentSessions: [
    {
      id: 'fx-rs-1',
      entryId: 'fx-read-1',
      bookTitle: 'The Hobbit',
      pages: 18,
      minutes: 25,
      note: 'Riddles in the dark chapter.',
      proofDate: '2026-12-26',
      checkinId: null,
      createdAt: '2026-12-26T13:05:00.000Z',
    },
    {
      id: 'fx-rs-2',
      entryId: 'fx-read-1',
      bookTitle: 'The Hobbit',
      pages: 22,
      minutes: 30,
      note: null,
      proofDate: '2026-12-24',
      checkinId: null,
      createdAt: '2026-12-24T13:30:00.000Z',
    },
  ],
  shareReading: true,
  shareReadingPublic: false,
  recommendations: [
    {
      bookId: 'ol-Fellowship',
      title: 'The Fellowship of the Ring',
      authors: ['J.R.R. Tolkien'],
      coverUrl: null,
      pageCount: 423,
      reason: 'Because you are reading The Hobbit.',
    },
    {
      bookId: 'ol-Sapiens',
      title: 'Sapiens',
      authors: ['Yuval Noah Harari'],
      coverUrl: null,
      pageCount: 498,
      reason: 'A Crewmate finished it and recommended it.',
    },
  ],
};

export const fixtureCrewReading: CrewReadingResponse = {
  members: [
    {
      displayName: 'Riya',
      avatarColor: 'marigold',
      isMe: true,
      current: { title: 'The Hobbit', authors: ['J.R.R. Tolkien'], coverUrl: null, progressPct: 39 },
      pagesPerDay7d: 12,
      finishedCount: 1,
      finishedBooks: [{ title: 'Atomic Habits', authors: ['James Clear'], rating: 5, note: 'Tiny cues beat big resolutions.' }],
    },
    {
      displayName: 'Aisha',
      avatarColor: 'leaf',
      isMe: false,
      current: { title: 'Deep Work', authors: ['Cal Newport'], coverUrl: null, progressPct: 62 },
      pagesPerDay7d: 21,
      finishedCount: 2,
      finishedBooks: [{ title: 'The Pragmatic Programmer', authors: ['Andrew Hunt'], rating: 5, note: 'Read it slowly.' }],
    },
    {
      displayName: 'Tanvi',
      avatarColor: 'vermilion',
      isMe: false,
      current: null,
      pagesPerDay7d: 0,
      finishedCount: 0,
      finishedBooks: [],
    },
  ],
};
