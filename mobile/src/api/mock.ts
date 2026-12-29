/**
 * DEV-ONLY fixture adapter — only imported/called when EXPO_PUBLIC_MOCK_API === '1'.
 * This exists so screens can be built before the bearer seam lands; the default
 * build (MOCK_API false) never calls this module and always talks to the real API.
 */
import type {
  ActivityListResponse,
  ActivitySummary,
  BootstrapResponse,
  CheckinResponse,
  ContactSettingsResponse,
  CrewOverviewResponse,
  CrewSummary,
  MobileAuthResponse,
  MobileSessionTokens,
  OnboardingCompleteResponse,
  Profile,
  ProofQuestionResponse,
  ProofSubmitResponse,
  ReadingOverviewResponse,
  ReceiptResponse,
  SkillSummary,
  TodayState,
} from './contracts';
import type { RequestOptions } from './client';
import { extractProposalLocally, fallbackSuggestions, normalizeProposal } from '@/lib/ollie';

function istDate(offsetDays = 0): string {
  const now = new Date(Date.now() + offsetDays * 86_400_000);
  return now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function tokens(): MobileSessionTokens {
  return {
    tokenType: 'bearer',
    accessToken: `mock.access.${Date.now()}`,
    refreshToken: `mock.refresh.${Date.now()}`,
    expiresIn: 3600,
    expiresAt: Date.now() + 3_600_000,
  };
}

const mockProfile: Profile = {
  id: 'mock-user-1',
  displayName: 'Asha',
  ollieLang: 'en-IN',
  avatarColor: 'marigold',
  activeSkillId: 'skill-guitar',
  onboardedAt: null,
  createdAt: new Date().toISOString(),
};

let crew: CrewSummary | null = null;
let onboarded = false;
let skills: SkillSummary[] = [];
let checkins = 0;
let proofCounter = 0;
let contact = { phoneE164: null as string | null, callConsent: false, callConsentAt: null as string | null, callConsentVersion: null as string | null, callRemindersEnabled: false, callable: false };
let readingPrivacy = { shareReading: true, shareReadingPublic: false };
let activities: ActivitySummary[] = [
  {
    id: 'mock-activity-1',
    kind: 'skill',
    title: 'Guitar practice',
    note: 'Ten minutes on the chord change.',
    skillId: 'skill-guitar',
    skillName: 'Guitar',
    startsAt: new Date(Date.now() + 3_600_000).toISOString(),
    durationMinutes: 15,
    callReminder: false,
    callLeadMinutes: 0,
    myStatus: null,
    myRespondedVia: null,
    call: { enabled: false, state: 'none', scheduledAt: null, isCallback: false, snoozeMinutes: null, callbacksUsed: 0, reason: 'no_contact_consent' },
    participants: [],
    createdByMe: true,
  },
];

function plan() {
  return {
    id: 'plan-1',
    daysOfWeek: [false, true, true, true, true, true, false],
    minutesTarget: 20,
    preferredTime: '19:30',
    ifThenText: 'If it is 7:30 pm, then I will practise 20 min Guitar.',
    cueAfter: '',
    cuePlace: '',
  };
}

function makeSkill(name: string, index: number): SkillSummary {
  const id = `skill-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || index}`;
  return {
    id,
    name,
    declaredLevel: 'some',
    focusMilestone: `Play one clean barre chord`,
    themeKey: index % 2 === 0 ? 'marigold' : 'indigo',
    icon: index % 2 === 0 ? 'guitar' : 'custom',
    plan: { ...plan(), id: `plan-${id}` },
    isSelected: index === 0,
    scheduledToday: true,
    minutesThisWeek: 40,
    weeklyTargetMinutes: 100,
    daysThisWeek: 2,
    weekMinutes: [0, 20, 0, 20, 0, 0, 0],
    totalMinutes: 120,
    totalProofs: 2,
    lastProofScore: 6.7,
    todayCheckinId: null,
    todayHasProof: false,
    /* Fresh skills start at 400 Elo (par 1000) and stay unranked until a rated proof lands. */
    elo: { rating: 400, rank: null, delta: null, proofsRated: 0 },
    photoUrl: null,
  };
}

function todayState(): TodayState {
  const selected = skills.find((s) => s.isSelected) ?? skills[0];
  return {
    skillId: selected?.id ?? 'skill-guitar',
    skillName: selected?.name ?? 'Guitar',
    skillThemeKey: selected?.themeKey ?? 'marigold',
    skillIcon: selected?.icon ?? 'guitar',
    minutesToday: 0,
    proofAlreadySubmitted: false,
    dayProofId: null,
    dayProofSkillName: null,
    recentSessions: [],
    proofDate: istDate(),
    issueNo: 7,
    seasonNo: 2,
    seasonDay: 2,
    event: 'tricky_bit',
    cutoffAt: new Date(Date.now() + 6 * 3_600_000).toISOString(),
    isScheduled: true,
    plan: selected?.plan ?? plan(),
    fullThreshold: 15,
    checkin: null,
    proof: null,
    cta: 'start',
    reminderDue: false,
    streak: {
      current: 3,
      state: 'active',
      uTurnUsed: false,
      uTurnAvailable: true,
      comebackEarned: false,
      seasonDays: [
        { day: 1, proofDate: istDate(-1), event: 'teach_it', status: 'done', score: 6.7 },
        { day: 2, proofDate: istDate(), event: 'tricky_bit', status: 'today', score: null },
        { day: 3, proofDate: istDate(1), event: 'from_memory', status: 'upcoming', score: null },
        { day: 4, proofDate: istDate(2), event: 'remix', status: 'upcoming', score: null },
        { day: 5, proofDate: istDate(3), event: 'before_after', status: 'upcoming', score: null },
      ],
    },
    twoMinPlan: {
      minutes: 2,
      action: 'Play the chord change slowly three times.',
      focusMilestone: 'Play one clean barre chord',
    },
    focusMilestone: 'Play one clean barre chord',
    nextEvent: 'from_memory',
    uploadsUsed: 0,
    uploadsRemaining: 3,
  };
}

function bootstrap(): BootstrapResponse {
  return {
    profile: { ...mockProfile, onboardedAt: onboarded ? new Date().toISOString() : null },
    crew,
    needsOnboarding: !onboarded,
    today: crew && onboarded ? todayState() : null,
    skills: skills.length > 0 ? skills : undefined,
    creditsExhausted: false,
  };
}

function makeReceipt(proofId: string): ReceiptResponse {
  return {
    proof: {
      id: proofId,
      proofDate: istDate(),
      issueNo: 7,
      event: 'tricky_bit',
      mode: 'full',
      status: 'scored',
      isBaseline: false,
      isRescue: false,
      isBonus: false,
      proofScore: 6.7,
      capped: false,
      checks: {
        evidence: { value: 2, uncertain: false, quote: 'I showed the chord change slowly.' },
        explain: { value: 2, uncertain: false, quote: null },
        struggle: { value: 1, uncertain: false, quote: null },
      },
      grid: { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 },
      transcript: 'I practised the chord change and showed where my fingers still buzz.',
      createdAt: new Date().toISOString(),
      scoredAt: new Date().toISOString(),
    },
    feedback: {
      ollieLine: 'You named the tricky bit and showed it. That is a real practice update.',
      perCheck: {
        evidence: 'A concrete example was right there.',
        explain: 'You said why it works.',
        struggle: 'Naming the buzz makes it easier to fix.',
      },
      beforeAfterNote: null,
    },
    quote: 'I showed the chord change slowly.',
    tracker: { streak: todayState().streak, seasonDay: 2, seasonTotal: 5, notebook: { title: 'Chord change', status: 'learned' } },
    share: { candidates: ['I showed the chord change slowly.'], card: null },
    skillName: skills.find((s) => s.isSelected)?.name ?? 'Guitar',
    practicePhotoUrl: null,
    checkinNote: 'Chord change',
    next: { todayPath: '/app/today' },
  };
}

function crewOverview(): CrewOverviewResponse {
  const base = [
    { userId: 'mock-user-1', displayName: 'Asha', avatarColor: 'marigold' as const, skillName: 'Guitar', isMe: true },
    { userId: 'mock-user-2', displayName: 'Ravi', avatarColor: 'indigo' as const, skillName: 'Python', isMe: false },
  ];
  const summaries = crew ?? {
    id: 'mock-crew',
    name: 'The Practice Room',
    memberCount: 2,
    maxMembers: 8,
    role: 'admin' as const,
    invite: { code: 'MOCK42', path: '/join/MOCK42', url: 'https://elo-lyart-ten.vercel.app/join/MOCK42', shareText: 'Join my Crew on Elo with code MOCK42' },
  };
  return {
    crew: summaries,
    season: { seasonNo: 2, proofDate: istDate(), issueNo: 7, day: 2, totalDays: 5, event: 'tricky_bit', closed: false },
    myRole: summaries.role,
    members: [
      { userId: 'mock-user-1', displayName: 'Asha', avatarColor: 'marigold', skillName: 'Guitar', role: summaries.role, joinedAt: new Date().toISOString(), currentStreak: 3, isMe: true },
      { userId: 'mock-user-2', displayName: 'Ravi', avatarColor: 'indigo', skillName: 'Python', role: 'member', joinedAt: new Date().toISOString(), currentStreak: 2, isMe: false },
    ],
    todayBoard: {
      ranked: [
        { ...base[1], proofId: 'mock-proof-r', rank: 1, proofScore: 8.3, capped: false, grid: { showUp: 2, evidence: 2, explain: 2, struggle: 2, growth: 2 }, checks: { evidence: 2, explain: 2, struggle: 2 }, isDailyChamp: true, streak: 2 },
      ],
      dailyChampIds: ['mock-user-2'],
      baselineToday: [],
      pending: [base[0]],
      rest: [],
      rescues: [],
    },
    league: {
      seasonNo: 2,
      asOfProofDate: istDate(),
      closed: false,
      rows: [
        { userId: 'mock-user-2', displayName: 'Ravi', avatarColor: 'indigo', skillName: 'Python', isMe: false, rank: 1, eligible: true, status: 'ranked', leagueScore: 72.4, growthIndex: 0.4, quality: 0.8, consistency: 0.7, anchor: 6.7, points: { growth: 2, quality: 44, consistency: 26.4 }, proofsCounted: 3, mostImproved: true },
        { userId: 'mock-user-1', displayName: 'Asha', avatarColor: 'marigold', skillName: 'Guitar', isMe: true, rank: 2, eligible: true, status: 'ranked', leagueScore: 64.1, growthIndex: 0.3, quality: 0.67, consistency: 0.67, anchor: 6.7, points: { growth: 1.5, quality: 36.9, consistency: 25.7 }, proofsCounted: 2, mostImproved: false },
      ],
      mostImprovedUserIds: ['mock-user-2'],
      explainer: { formula: 'League Score = 5% growth + 55% quality + 40% consistency.', weights: { growth: 5, quality: 55, consistency: 40 }, anchorRule: 'Quality is anchored to your first proof.', eligibility: 'Two full proofs qualify.' },
    },
    crewStreak: { current: 3, todaySubmitted: 1, todayRequired: 1, todayScheduled: 2, todayState: 'met', explanation: 'At least one proof in today.' },
    feedLocked: false,
    feed: [
      {
        proofId: 'mock-proof-r', userId: 'mock-user-2', displayName: 'Ravi', avatarColor: 'indigo', skillName: 'Python', isMe: false, proofDate: istDate(), issueNo: 7, event: 'tricky_bit', mode: 'full', status: 'scored', proofScore: 8.3, capped: false, isBaseline: false, isRescue: false, grid: { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 }, checks: null, transcript: 'I showed how a Python generator works.', quote: 'I showed how a Python generator works.', photoUrl: null, audio: { available: false, seconds: 24 }, cheerCount: 1, cheeredByMe: false, canVouch: false, canFlag: false, canCheer: true, vouchedByDisplayName: null, myWitnessAction: null, createdAt: new Date().toISOString(),
      },
    ],
    practiceFeed: [
      {
        checkinId: 'mock-checkin-r',
        userId: 'mock-user-2',
        displayName: 'Ravi',
        avatarColor: 'indigo',
        skillName: 'Python',
        isMe: false,
        proofDate: istDate(),
        minutes: 20,
        note: 'Practised list comprehensions for 20 minutes.',
        photoUrl: null,
        mode: 'full',
        isBonus: false,
        createdAt: new Date(Date.now() - 60_000).toISOString(),
      },
    ],
  };
}

function readingOverview(skillId: string): ReadingOverviewResponse {
  return {
    skillId,
    current: null,
    shelf: [],
    finishedCount: 0,
    pagesThisWeek: 0,
    minutesThisWeek: 0,
    pagesPerDay7d: 0,
    activeDaysThisWeek: 0,
    recentSessions: [],
    shareReading: readingPrivacy.shareReading,
    shareReadingPublic: readingPrivacy.shareReadingPublic,
    recommendations: [
      {
        bookId: 'mock-rec-1',
        title: 'Atomic Habits',
        authors: ['James Clear'],
        coverUrl: null,
        pageCount: 320,
        reason: 'You log short sessions most days — tiny habits keep that streak alive.',
      },
      {
        bookId: 'mock-rec-2',
        title: 'Deep Work',
        authors: ['Cal Newport'],
        coverUrl: null,
        pageCount: 304,
        reason: 'Your reading pace rises when you protect one focused block.',
      },
      {
        bookId: 'mock-rec-3',
        title: 'The Practicing Mind',
        authors: ['Thomas M. Sterner'],
        coverUrl: null,
        pageCount: 168,
        reason: 'Pairs well with your daily proof habit.',
      },
    ],
  };
}

function delay<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), 180));
}

export async function mockRequest<T>(path: string, options: RequestOptions): Promise<T> {
  const method = options.method ?? (options.body !== undefined || options.form ? 'POST' : 'GET');
  const body = (options.body ?? {}) as Record<string, unknown>;
  const [pathname] = path.split('?');
  const result = await route(pathname, method, body);
  return delay(result) as Promise<T>;
}

async function route(path: string, method: string, body: Record<string, unknown>): Promise<unknown> {
  const profile = { ...mockProfile };

  if (path === '/api/auth/login' || path === '/api/auth/signup') {
    if (method === 'POST') {
      const email = String(body.email ?? '');
      if (body.displayName) profile.displayName = String(body.displayName).slice(0, 40);
      const response: MobileAuthResponse = {
        status: 'signed_in',
        profile,
        crew,
        needsOnboarding: !onboarded,
        nextPath: !crew ? '/onboarding' : onboarded ? '/app/today' : '/onboarding',
        ...tokens(),
      };
      if (email.includes('confirm')) return { status: 'confirm_email', email };
      return response;
    }
  }
  if (path === '/api/auth/mobile/refresh') return tokens();
  if (path === '/api/auth/mobile/logout') return { ok: true };

  if (path === '/api/app/bootstrap' && method === 'GET') return bootstrap();

  if (path === '/api/crews' && method === 'POST') {
    const name = String(body.name ?? 'My Crew').trim() || 'My Crew';
    crew = {
      id: 'mock-crew',
      name,
      memberCount: 1,
      maxMembers: 8,
      role: 'admin',
      invite: { code: 'MOCK42', path: '/join/MOCK42', url: 'https://elo-lyart-ten.vercel.app/join/MOCK42', shareText: `Join ${name} on Elo with code MOCK42` },
    };
    return { crew, nextPath: '/onboarding' };
  }
  if (path === '/api/crews/join' && method === 'POST') {
    crew = {
      id: 'mock-crew',
      name: 'The Practice Room',
      memberCount: 2,
      maxMembers: 8,
      role: 'member',
      invite: null,
    };
    return { crew, nextPath: '/onboarding' };
  }
  if (path === '/api/crews' && method === 'PATCH') {
    if (!crew) return { crew: null };
    const name = String(body.name ?? crew.name).trim() || crew.name;
    crew = { ...crew, name };
    return { crew };
  }
  if (path === '/api/crews/invite' && method === 'POST') {
    if (!crew || !crew.invite) return { invite: null };
    const code = `MOCK${Math.floor(10 + Math.random() * 89)}`;
    const invite = { code, path: `/join/${code}`, url: `https://elo-lyart-ten.vercel.app/join/${code}`, shareText: `Join ${crew.name} on Elo with code ${code}` };
    crew = { ...crew, invite };
    return { invite };
  }
  if (path === '/api/crews/me' && method === 'DELETE') {
    crew = null;
    return { ok: true };
  }
  if (path === '/api/reminders/ics' && method === 'GET') {
    return 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Elo//Practice Reminder//EN\r\nEND:VCALENDAR\r\n';
  }

  if (path === '/api/onboarding/complete' && method === 'POST') {
    onboarded = true;
    const rawSkills = Array.isArray(body.skills) ? (body.skills as { name?: string }[]) : [];
    skills = rawSkills.map((s, i) => makeSkill(String(s.name ?? 'Skill'), i));
    if (skills.length === 0) skills = [makeSkill('Guitar', 0)];
    const response: OnboardingCompleteResponse = { ok: true, nextPath: '/app/today', skills: skills.map((s) => ({ id: s.id, name: s.name })) };
    return response;
  }

  if (path === '/api/skills' && method === 'GET') return { skills };
  if (path === '/api/skills' && method === 'POST') {
    const skill = makeSkill(String(body.name ?? 'Skill'), skills.length);
    skills = [...skills.map((s) => ({ ...s, isSelected: false })), { ...skill, isSelected: skills.length === 0 }];
    return { skill: { id: skill.id, name: skill.name, declaredLevel: skill.declaredLevel, ladder: { levels: [], starterTask: '', firstWeekPlan: '', cheatSheet: ['', '', ''], source: 'template' }, focusMilestone: skill.focusMilestone, active: true }, plan: skill.plan, skills };
  }
  if (path === '/api/skills/select' && method === 'POST') {
    const id = String(body.skillId ?? '');
    skills = skills.map((s) => ({ ...s, isSelected: s.id === id }));
    return { ok: true, skillId: id };
  }
  if (path === '/api/plan' && method === 'PATCH') {
    const id = body.skillId ? String(body.skillId) : skills.find((s) => s.isSelected)?.id;
    skills = skills.map((s) =>
      s.id === id
        ? {
            ...s,
            plan: {
              ...s.plan,
              ...(Array.isArray(body.daysOfWeek) ? { daysOfWeek: body.daysOfWeek as boolean[] } : {}),
              ...(typeof body.minutesTarget === 'number' ? { minutesTarget: body.minutesTarget } : {}),
              ...(typeof body.preferredTime === 'string' ? { preferredTime: body.preferredTime } : {}),
              ...(typeof body.ifThenText === 'string' ? { ifThenText: body.ifThenText } : {}),
            },
          }
        : s,
    );
    const updated = skills.find((s) => s.id === id) ?? skills[0];
    return { plan: updated?.plan ?? plan(), effectiveFrom: istDate(1) };
  }

  if (path === '/api/profile' && method === 'PATCH') {
    if (typeof body.displayName === 'string') profile.displayName = body.displayName;
    if (typeof body.ollieLang === 'string') profile.ollieLang = body.ollieLang as Profile['ollieLang'];
    return { profile };
  }

  if (path === '/api/checkins' && method === 'POST') {
    checkins += 1;
    const id = `mock-checkin-${checkins}`;
    const skillId = typeof body.skillId === 'string' ? body.skillId : skills.find((s) => s.isSelected)?.id ?? 'skill-guitar';
    skills = skills.map((s) => (s.id === skillId ? { ...s, todayCheckinId: id } : s));
    const response: CheckinResponse = {
      checkinId: id,
      proofDate: istDate(),
      mode: body.rescue ? 'rescue' : 'full',
      isBonus: Boolean(body.bonus),
      fullThreshold: 15,
      showUp: 2,
      cutoffAt: new Date(Date.now() + 6 * 3_600_000).toISOString(),
      uploadsRemaining: 3,
      skillId,
      skillName: skills.find((s) => s.id === skillId)?.name ?? 'Guitar',
    };
    return response;
  }
  if (/^\/api\/checkins\/[^/]+\/photo$/.test(path) && method === 'POST') {
    return { ok: true, photoUrl: null };
  }
  if (/^\/api\/checkins\/[^/]+$/.test(path) && method === 'GET') {
    const skill = skills.find((s) => s.isSelected) ?? skills[0];
    const id = decodeURIComponent(path.split('/')[3] ?? 'mock-checkin');
    return {
      checkin: { id, proofDate: istDate(), mode: 'full', isBonus: false, loggedMinutes: 20, logNote: 'Practice', photoUrl: null, skillId: skill?.id ?? 'skill-guitar' },
      skill: { id: skill?.id ?? 'skill-guitar', name: skill?.name ?? 'Guitar', declaredLevel: 'some', ladder: { levels: [], starterTask: '', firstWeekPlan: '', cheatSheet: ['', '', ''], source: 'template' }, focusMilestone: skill?.focusMilestone ?? '', active: true },
      plan: skill?.plan ?? plan(),
      event: 'tricky_bit',
      issueNo: 7,
      mode: 'full',
      existingProof: null,
    };
  }

  if (path === '/api/proofs' && method === 'POST') {
    proofCounter += 1;
    const id = `mock-proof-${proofCounter}`;
    const question = {
      text: 'What felt tricky about the chord change, and what did you try?',
      textNative: 'What felt tricky about the chord change, and what did you try?',
      audioUrl: null,
      languageCode: 'en-IN' as const,
    };
    const response: ProofSubmitResponse = {
      outcome: 'awaiting_answer',
      proof: { ...makeReceipt(id).proof, status: 'awaiting_answer', proofScore: null, checks: null, grid: null },
      question,
      skillName: skills.find((s) => s.isSelected)?.name ?? 'Guitar',
      next: { answerPath: `/app/today/ollie/${id}` },
    };
    return response;
  }
  const questionMatch = /^\/api\/proofs\/([^/]+)\/question$/.exec(path);
  if (questionMatch && method === 'GET') {
    const id = decodeURIComponent(questionMatch[1]);
    const response: ProofQuestionResponse = {
      proof: { ...makeReceipt(id).proof, status: 'awaiting_answer', proofScore: null },
      question: { text: 'What felt tricky about the chord change, and what did you try?', textNative: 'What felt tricky about the chord change, and what did you try?', audioUrl: null, languageCode: 'en-IN' },
      skillName: skills.find((s) => s.isSelected)?.name ?? 'Guitar',
      next: { answerPath: `/app/today/ollie/${id}` },
    };
    return response;
  }
  const answerMatch = /^\/api\/proofs\/([^/]+)\/answer$/.exec(path);
  if (answerMatch && method === 'POST') {
    return { receipt: makeReceipt(decodeURIComponent(answerMatch[1])) };
  }
  const receiptMatch = /^\/api\/proofs\/([^/]+)\/receipt$/.exec(path);
  if (receiptMatch && method === 'GET') {
    return makeReceipt(decodeURIComponent(receiptMatch[1]));
  }
  const shareMatch = /^\/api\/proofs\/([^/]+)\/share-card$/.exec(path);
  if (shareMatch && method === 'POST') {
    const id = decodeURIComponent(shareMatch[1]);
    const receipt = makeReceipt(id);
    return {
      cardId: `mock-card-${id}`,
      url: `https://elo-lyart-ten.vercel.app/share/mock-card-${id}`,
      text: `Elo Issue 7 · Proof 6.7/10\n${receipt.quote ?? ''}\nhttps://elo-lyart-ten.vercel.app/share/mock-card-${id}`,
      preview: {
        issueNo: 7,
        event: 'tricky_bit',
        proofScore: 6.7,
        capped: false,
        isRescue: false,
        isBaseline: false,
        grid: { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 },
        streak: 3,
        quote: receipt.quote ?? '',
        sharerName: (typeof body.skillVisible === 'boolean' ? mockProfile.displayName : mockProfile.displayName) || 'Asha',
        skillName: body.skillVisible ? 'Guitar' : null,
        beat: { k: 5, of: 8 },
        url: `https://elo-lyart-ten.vercel.app/share/mock-card-${id}`,
        text: receipt.quote ?? '',
      },
    };
  }

  if (path === '/api/crew/overview' && method === 'GET') return crewOverview();

  if (path === '/api/activities' && method === 'GET') return { activities } satisfies ActivityListResponse;
  if (path === '/api/activities' && method === 'POST') {
    const kind = body.kind === 'group' ? 'group' : 'skill';
    const skill = skills.find((s) => s.id === body.skillId) ?? skills.find((s) => s.isSelected) ?? skills[0];
    const activity: ActivitySummary = {
      id: `mock-activity-${activities.length + 1}`,
      kind,
      title: String(body.title ?? (kind === 'group' ? 'Crew practice' : `${skill?.name ?? 'Skill'} practice`)),
      note: typeof body.note === 'string' && body.note ? body.note : null,
      skillId: kind === 'skill' ? skill?.id ?? 'skill-guitar' : null,
      skillName: kind === 'skill' ? skill?.name ?? 'Guitar' : null,
      startsAt: String(body.startsAt ?? new Date(Date.now() + 3_600_000).toISOString()),
      durationMinutes: typeof body.durationMinutes === 'number' ? body.durationMinutes : 20,
      callReminder: Boolean(body.callReminder),
      callLeadMinutes: typeof body.callLeadMinutes === 'number' ? body.callLeadMinutes : 0,
      myStatus: null,
      myRespondedVia: null,
      call: { enabled: Boolean(body.callReminder), state: 'none', scheduledAt: null, isCallback: false, snoozeMinutes: null, callbacksUsed: 0, reason: 'no_contact_consent' },
      participants: kind === 'group' ? [{ displayName: 'Asha', avatarColor: 'marigold', isMe: true, response: null, respondedAt: null, respondedVia: null }, { displayName: 'Ravi', avatarColor: 'indigo', isMe: false, response: null, respondedAt: null, respondedVia: null }] : [],
      createdByMe: true,
    };
    activities = [...activities, activity];
    return { activity };
  }
  const respondMatch = /^\/api\/activities\/([^/]+)\/respond$/.exec(path);
  if (respondMatch && method === 'POST') {
    const id = decodeURIComponent(respondMatch[1]);
    activities = activities.map((a) => (a.id === id ? { ...a, myStatus: (body.response as ActivitySummary['myStatus']) ?? 'in', myRespondedVia: 'app' } : a));
    return { activity: activities.find((a) => a.id === id) };
  }
  const activityMatch = /^\/api\/activities\/([^/]+)$/.exec(path);
  if (activityMatch && method === 'PATCH') {
    const id = decodeURIComponent(activityMatch[1]);
    if (body.cancel === true) activities = activities.filter((a) => a.id !== id);
    else activities = activities.map((a) => (a.id === id ? { ...a, ...(typeof body.title === 'string' ? { title: body.title } : {}) } : a));
    return { activity: activities.find((a) => a.id === id) ?? null };
  }

  /* ---------------- Ollie (Sarvam) previews ---------------- */
  if (path === '/api/ollie/chat' && method === 'POST') {
    const surface = String(body.surface ?? 'coach');
    const chatMessages = Array.isArray(body.messages)
      ? (body.messages as { role?: string; content?: string }[])
      : [];
    const last = [...chatMessages].reverse().find((m) => m.role === 'user')?.content ?? '';
    if (surface === 'onboarding') {
      const current = normalizeProposal(body.proposal);
      const result = extractProposalLocally(current, last);
      return {
        reply: result.reply,
        audioUrl: null,
        languageCode: mockProfile.ollieLang,
        suggestions: fallbackSuggestions(result.added, result.proposal.skills.length),
        ready: result.proposal.skills.length >= 1,
        proposal: result.proposal,
      };
    }
    return {
      reply: `Here's my take: keep it small and specific. You said “${last.slice(0, 80)}”. Log what you did today and I'll ask one quick question.`,
      audioUrl: null,
      languageCode: mockProfile.ollieLang,
      suggestions:
        surface === 'progress'
          ? ["Hear Ollie's take", 'What should I focus on?', 'How did my week go?']
          : ['Log 20 minutes of practice', 'Change my practice days', 'Add a new skill'],
      actions: [],
    };
  }
  if (path === '/api/ollie/speak' && method === 'POST') {
    return { audioUrl: null, languageCode: mockProfile.ollieLang };
  }
  if (path === '/api/ollie/brief' && method === 'GET') {
    return {
      text: 'Hi! One small proof today is enough — I am listening whenever you are ready.',
      audioUrl: null,
      languageCode: mockProfile.ollieLang,
    };
  }
  if (path === '/api/voice/transcribe' && method === 'POST') {
    return { text: 'Guitar', languageCode: 'en-IN' };
  }

  if (path === '/api/contact' && method === 'GET') return { contact } satisfies ContactSettingsResponse;
  if (path === '/api/contact' && method === 'PATCH') {
    const next = { ...contact };
    if (body.phoneE164 !== undefined) next.phoneE164 = body.phoneE164 === null ? null : String(body.phoneE164);
    if (body.callConsent !== undefined) {
      next.callConsent = Boolean(body.callConsent);
      next.callConsentAt = next.callConsent ? new Date().toISOString() : null;
      next.callConsentVersion = next.callConsent ? 'v1' : null;
    }
    if (body.callRemindersEnabled !== undefined) next.callRemindersEnabled = Boolean(body.callRemindersEnabled);
    next.callable = Boolean(next.phoneE164 && next.callConsent && next.callRemindersEnabled);
    contact = next;
    return { contact };
  }

  if (path === '/api/reading/overview' && method === 'GET') {
    return readingOverview('skill-guitar');
  }
  if (path === '/api/reading/privacy' && method === 'PATCH') {
    if (typeof body.shareReading === 'boolean') readingPrivacy.shareReading = body.shareReading;
    if (typeof body.shareReadingPublic === 'boolean') readingPrivacy.shareReadingPublic = body.shareReadingPublic;
    return readingPrivacy;
  }
  if (path === '/api/books/search' && method === 'GET') return { results: [] };

  if (path === '/api/account/delete' && method === 'POST') {
    crew = null;
    onboarded = false;
    skills = [];
    activities = [];
    return { ok: true };
  }

  if (path === '/api/crew/reading' && method === 'GET') return { members: [] };
  if (path === '/api/leaderboard' && method === 'GET') {
    const skill = skills.find((s) => s.isSelected) ?? skills[0];
    return {
      skillName: skill?.name ?? 'Guitar',
      totalPlayers: 482,
      myRank: null,
      myRating: 400,
      myDelta: null,
      entries: [
        { rank: 1, displayName: 'Meera', rating: 1320, delta: 18, proofsRated: 12 },
        { rank: 2, displayName: 'Dev', rating: 1104, delta: 9, proofsRated: 7 },
      ],
    };
  }
  const overviewMatch = /^\/api\/skill\/overview/.exec(path);
  if (overviewMatch && method === 'GET') {
    const skill = skills.find((s) => s.isSelected) ?? skills[0];
    return {
      skill: { id: skill?.id ?? 'skill-guitar', name: skill?.name ?? 'Guitar', declaredLevel: 'some', ladder: { levels: [], starterTask: 'Tune up and play one chord slowly.', firstWeekPlan: 'Ten minutes a day on the chord change.', cheatSheet: ['Slow is smooth.', 'Listen for the buzz.', 'Stop before tired.'], source: 'template' }, focusMilestone: skill?.focusMilestone ?? '', active: true },
      plan: skill?.plan ?? plan(),
      stats: { proofQuality: 6.7, growthIndex: 0.3, consistency: 0.67, totalMinutes: 120, proofsFull: 2, proofsRescue: 0, currentStreak: 3 },
      practiceLog: [],
      notebook: [],
      twoMinPlan: todayState().twoMinPlan,
      elo: skill?.elo ?? null,
    };
  }

  throw Object.assign(new Error(`Mock adapter has no route for ${method} ${path}`), { name: 'ApiError' });
}
