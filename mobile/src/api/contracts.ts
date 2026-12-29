/**
 * Mobile copy of the Elo shared contract seam.
 *
 * Source of truth: `lib/contracts.ts` in the repo root (plus the additive mobile
 * auth seam from backend-ai `27f8f75`). Mobile keeps its own copy because it is an
 * isolated Expo project with its own `package.json`/`tsconfig.json` and must not
 * reach outside `mobile/` at runtime.
 */

export const APP_NAME = 'Elo';
export const APP_TAGLINE = 'Your daily proof, rated.';
export const TIMEZONE = 'Asia/Kolkata';

export const MAX_CREW_MEMBERS = 8;
export const MIN_CREW_MEMBERS = 2;
export const PROOF_UPLOAD_CAP = 3;

export const FULL_PROOF_MIN_SECONDS = 10;
export const FULL_PROOF_MAX_SECONDS = 28;
export const RESCUE_MIN_SECONDS = 8;
export const RESCUE_MAX_SECONDS = 15;
export const ANSWER_MIN_SECONDS = 10;
export const ANSWER_MAX_SECONDS = 20;
export const ANSWER_MIN_WORDS = 8;
export const TYPED_PROOF_MIN_WORDS = 20;
export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
export const MAX_CUSTOM_QUOTE_CHARS = 80;

/* ------------------------------------------------------------------ */
/* Vocabulary                                                           */
/* ------------------------------------------------------------------ */

export type ProofMode = 'full' | 'rescue' | 'bonus';
export type EventType = 'teach_it' | 'tricky_bit' | 'from_memory' | 'remix' | 'before_after';

export const EVENT_LABEL: Record<EventType, string> = {
  teach_it: 'Practice update',
  tricky_bit: 'Tricky bit',
  from_memory: 'From memory',
  remix: 'Try it another way',
  before_after: 'Then and now',
};

export const EVENT_CHAT_PROMPT: Record<EventType, string> = {
  teach_it: 'Tell Ollie what you worked on today and one example from it.',
  tricky_bit: "Tell Ollie what still feels tricky and the fix you'll try next.",
  from_memory: 'Let Ollie quiz you on something you practised earlier.',
  remix: "Tell Ollie how today's idea works in a new situation.",
  before_after: "Tell Ollie what you can do now that you couldn't on Day 1.",
};

export type DeclaredLevel = 'new' | 'some' | 'comfortable';

export const LEVEL_LABELS: Record<DeclaredLevel, string> = {
  new: 'New to this',
  some: 'Know a little',
  comfortable: 'Comfortable',
};

export type OllieLang =
  | 'en-IN'
  | 'hi-IN'
  | 'bn-IN'
  | 'gu-IN'
  | 'kn-IN'
  | 'ml-IN'
  | 'mr-IN'
  | 'od-IN'
  | 'pa-IN'
  | 'ta-IN'
  | 'te-IN';

export const OLLIE_LANGS: readonly OllieLang[] = [
  'en-IN',
  'hi-IN',
  'bn-IN',
  'gu-IN',
  'kn-IN',
  'ml-IN',
  'mr-IN',
  'od-IN',
  'pa-IN',
  'ta-IN',
  'te-IN',
];

export const OLLIE_LANG_LABELS: Record<OllieLang, string> = {
  'en-IN': 'English',
  'hi-IN': 'Hindi',
  'bn-IN': 'Bengali',
  'gu-IN': 'Gujarati',
  'kn-IN': 'Kannada',
  'ml-IN': 'Malayalam',
  'mr-IN': 'Marathi',
  'od-IN': 'Odia',
  'pa-IN': 'Punjabi',
  'ta-IN': 'Tamil',
  'te-IN': 'Telugu',
};

export type AvatarColor = 'marigold' | 'leaf' | 'indigo' | 'vermilion' | 'sky' | 'rose';
export type SkillThemeKey = 'marigold' | 'indigo' | 'vermilion' | 'leaf' | 'sky' | 'rose';
export type SkillIconKey =
  | 'guitar'
  | 'python'
  | 'upsc'
  | 'cooking'
  | 'fitness'
  | 'tamil'
  | 'music'
  | 'art'
  | 'book'
  | 'custom';

export type CrewRole = 'admin' | 'member';
export type CheckKey = 'evidence' | 'explain' | 'struggle';
export const CHECK_KEYS: readonly CheckKey[] = ['evidence', 'explain', 'struggle'];

export type ProofStatus =
  | 'draft'
  | 'uploaded'
  | 'transcribing'
  | 'phase_a'
  | 'awaiting_answer'
  | 'scoring'
  | 'scored'
  | 'needs_witness'
  | 'rejected'
  | 'failed'
  | 'void';

export type NotebookStatus = 'learned' | 'retained' | 'needs_relearning';
export type Tile = 0 | 1 | 2;

/* ------------------------------------------------------------------ */
/* Route paths                                                          */
/* ------------------------------------------------------------------ */

export const API = {
  health: '/api/health',
  auth: {
    signup: '/api/auth/signup',
    login: '/api/auth/login',
    logout: '/api/auth/logout',
    mobile: {
      refresh: '/api/auth/mobile/refresh',
      logout: '/api/auth/mobile/logout',
      /** POST /api/auth/mobile/exchange — browser cookie session → mobile bearer tokens (Google handoff). */
      exchange: '/api/auth/mobile/exchange',
    },
  },
  bootstrap: '/api/app/bootstrap',
  profile: '/api/profile',
  plan: '/api/plan',
  skillFocus: '/api/skill/focus',
  skills: '/api/skills',
  skillSelect: '/api/skills/select',
  onboarding: {
    complete: '/api/onboarding/complete',
  },
  ollie: {
    chat: '/api/ollie/chat',
    speak: '/api/ollie/speak',
    brief: '/api/ollie/brief',
  },
  voice: {
    transcribe: '/api/voice/transcribe',
  },
  checkins: '/api/checkins',
  checkin: (checkinId: string) => `/api/checkins/${encodeURIComponent(checkinId)}`,
  checkinPhoto: (checkinId: string) => `/api/checkins/${encodeURIComponent(checkinId)}/photo`,
  proofs: {
    submit: '/api/proofs',
    recallQuestions: '/api/proofs/recall-questions',
    receipt: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/receipt`,
    question: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/question`,
    answer: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/answer`,
    retry: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/retry`,
    shareCard: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/share-card`,
  },
  crews: {
    create: '/api/crews',
    join: '/api/crews/join',
    me: '/api/crews/me',
    invite: '/api/crews/invite',
  },
  remindersIcs: '/api/reminders/ics',
  crewOverview: '/api/crew/overview',
  skillOverview: '/api/skill/overview',
  leaderboard: '/api/leaderboard',
  activities: '/api/activities',
  activity: (id: string) => `/api/activities/${encodeURIComponent(id)}`,
  contact: '/api/contact',
  accountDelete: '/api/account/delete',
  booksSearch: '/api/books/search',
  readingOverview: '/api/reading/overview',
  readingEntries: '/api/reading/entries',
  readingEntry: (id: string) => `/api/reading/entries/${encodeURIComponent(id)}`,
  readingSessions: (id: string) => `/api/reading/entries/${encodeURIComponent(id)}/sessions`,
  readingPrivacy: '/api/reading/privacy',
  crewReading: '/api/crew/reading',
} as const;

/* ------------------------------------------------------------------ */
/* API envelope                                                         */
/* ------------------------------------------------------------------ */

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
    retryable?: boolean;
  };
}

/* ------------------------------------------------------------------ */
/* Profile, skill, plan                                                 */
/* ------------------------------------------------------------------ */

export interface Profile {
  id: string;
  displayName: string;
  ollieLang: OllieLang;
  avatarColor: AvatarColor;
  activeSkillId?: string | null;
  onboardedAt: string | null;
  createdAt: string;
}

export interface LadderLevel {
  n: 1 | 2 | 3 | 4 | 5;
  title: string;
  canDo: [string, string, string];
  exampleProof: string;
}

export interface Ladder {
  levels: LadderLevel[];
  starterTask: string;
  firstWeekPlan: string;
  cheatSheet: [string, string, string];
  source: 'ai' | 'template';
}

export interface Skill {
  id: string;
  name: string;
  declaredLevel: DeclaredLevel;
  ladder: Ladder;
  focusMilestone: string;
  active: boolean;
}

export interface HabitPlan {
  id: string;
  /** 0 = Sunday ... 6 = Saturday. At least 2 true. */
  daysOfWeek: boolean[];
  minutesTarget: number;
  preferredTime: string;
  ifThenText: string;
  cueAfter: string;
  cuePlace: string;
}

/* ------------------------------------------------------------------ */
/* Auth (web sessions + additive mobile bearer seam)                    */
/* ------------------------------------------------------------------ */

export interface SignupRequest {
  email: string;
  password: string;
  displayName: string;
  consent: true;
  age18: true;
  client?: 'web' | 'mobile';
}

export interface LoginRequest {
  email: string;
  password: string;
  client?: 'web' | 'mobile';
}

export interface MobileLoginRequest {
  email: string;
  password: string;
  client: 'mobile';
}

export interface MobileSignupRequest {
  email: string;
  password: string;
  displayName: string;
  consent: true;
  age18: true;
  client: 'mobile';
}

export interface MobileSessionTokens {
  tokenType: 'bearer';
  accessToken: string;
  refreshToken: string;
  /** Unix epoch MILLISECONDS (Date.now() + expiresIn * 1000). */
  expiresAt: number;
  /** Seconds. */
  expiresIn: number;
}

export interface MobileSignedInResponse extends MobileSessionTokens {
  status: 'signed_in';
  profile: Profile;
  crew: CrewSummary | null;
  needsOnboarding: boolean;
  nextPath: string;
}

export type MobileAuthResponse = MobileSignedInResponse | { status: 'confirm_email'; email: string };
export type MobileRefreshResponse = MobileSessionTokens;
/** POST /api/auth/mobile/exchange — browser cookie session → mobile bearer tokens (Google handoff). */
export type MobileExchangeResponse = MobileSessionTokens;

export interface MobileRefreshRequest {
  refreshToken: string;
}
export interface MobileLogoutRequest {
  refreshToken: string;
}
export interface MobileLogoutResponse {
  ok: true;
}

/* ------------------------------------------------------------------ */
/* Crews                                                                */
/* ------------------------------------------------------------------ */

export interface CrewInvite {
  code: string;
  path: string;
  url: string;
  shareText: string;
}

export interface CrewSummary {
  id: string;
  name: string;
  memberCount: number;
  maxMembers: number;
  role: CrewRole;
  invite: CrewInvite | null;
}

export interface CreateCrewRequest {
  name: string;
}
export interface CreateCrewResponse {
  crew: CrewSummary;
  nextPath: string;
}
export interface JoinCrewRequest {
  code: string;
}
export interface JoinCrewResponse {
  crew: CrewSummary;
  nextPath: string;
}
export interface RenameCrewRequest {
  name: string;
}
export interface RenameCrewResponse {
  crew: CrewSummary;
}
export interface RotateInviteRequest {
  rotate: true;
}
export interface RotateInviteResponse {
  invite: CrewInvite;
}
export interface LeaveCrewResponse {
  ok: true;
}

/* ------------------------------------------------------------------ */
/* Onboarding                                                           */
/* ------------------------------------------------------------------ */

export interface OnboardingSkillInput {
  name: string;
  declaredLevel: DeclaredLevel;
  ladder?: Ladder;
  focusMilestone?: string;
  plan?: OnboardingPlanInput;
}

export interface OnboardingPlanInput {
  daysOfWeek: boolean[];
  minutesTarget: number;
  preferredTime: string;
  ifThenText?: string;
  cueAfter?: string;
  cuePlace?: string;
}

export interface OnboardingCompleteRequest {
  skills?: OnboardingSkillInput[];
  plan: OnboardingPlanInput;
  ollieLang: OllieLang;
}

export interface OnboardingCompleteResponse {
  ok: true;
  nextPath: string;
  skills?: { id: string; name: string }[];
}

/* ------------------------------------------------------------------ */
/* Skill summary, ratings, plan edits                                   */
/* ------------------------------------------------------------------ */

export interface SkillElo {
  /** Current rating; unrated skills expose the 400 starting rating. */
  rating: number;
  /** Global rank for this skill; null until the skill has a rated proof. */
  rank: number | null;
  delta: number | null;
  proofsRated?: number;
}

/** One day of the daily Elo strip: signed rating change for scored proof days. */
export type EloWeekState = 'rated' | 'flat' | 'today' | 'missed' | 'rest' | 'upcoming';

export interface EloWeekDay {
  dayIndex: number;
  state: EloWeekState;
  delta: number | null;
  today?: boolean;
}

/** Skill Elo summary on Proof Cards: rating, today's change and Mon to Sun deltas. */
export interface EloCardSummary {
  rating: number;
  todayDelta: number | null;
  week: EloWeekDay[];
}

export interface GlobalLeaderboardEntry {
  rank: number;
  displayName: string;
  rating: number;
  delta: number | null;
  proofsRated?: number;
  isMe?: boolean;
}

export interface GlobalLeaderboardResponse {
  skillName: string;
  totalPlayers: number;
  myRank: number | null;
  /** Caller's rating; 400 starting rating when unrated (null only for an unknown skill). */
  myRating: number | null;
  myDelta: number | null;
  entries: GlobalLeaderboardEntry[];
}

export interface SkillSummary {
  id: string;
  name: string;
  declaredLevel: DeclaredLevel;
  focusMilestone: string;
  themeKey: SkillThemeKey;
  icon: SkillIconKey;
  plan: HabitPlan;
  isSelected: boolean;
  scheduledToday: boolean;
  minutesThisWeek: number;
  weeklyTargetMinutes: number;
  daysThisWeek: number;
  weekMinutes: number[];
  totalMinutes: number;
  totalProofs: number;
  lastProofScore: number | null;
  todayCheckinId: string | null;
  todayHasProof: boolean;
  elo?: SkillElo | null;
  /** Calendar week Mon to Sun with each rated proof's Elo delta or day status. */
  eloWeek?: EloWeekDay[];
  /** Signed URL of the latest practice photo for this skill. */
  photoUrl?: string | null;
}

export interface AddSkillRequest {
  name: string;
  declaredLevel?: DeclaredLevel;
  focusMilestone?: string;
  plan?: OnboardingPlanInput;
}
export interface AddSkillResponse {
  skill: Skill;
  plan: HabitPlan;
  skills?: SkillSummary[];
}
export interface ListSkillsResponse {
  skills: SkillSummary[];
}
export interface SelectSkillRequest {
  skillId: string;
}
export interface SelectSkillResponse {
  ok: true;
  skillId: string;
}

export interface OllieChatMessage {
  role: 'user' | 'assistant';
  content: string;
}
export type OllieSurface = 'onboarding' | 'coach' | 'progress';

export interface OnboardingSkillPlan {
  minutesTarget: number;
  daysOfWeek: boolean[];
  preferredTime: string;
  cueAfter?: string;
  cuePlace?: string;
}

/** Cumulative onboarding proposal Ollie builds with the learner (same shape as the web seam). */
export interface OnboardingProposal {
  skills: {
    name: string;
    declaredLevel: DeclaredLevel;
    focus?: string | null;
    /** Per-skill schedule negotiated with Ollie; older payloads may omit it. */
    plan?: OnboardingSkillPlan;
  }[];
  /** Shared default plan (also the fallback when a skill has no own plan). */
  plan: OnboardingSkillPlan;
}

export interface OllieChatRequest {
  surface: OllieSurface;
  messages: OllieChatMessage[];
  proposal?: OnboardingProposal;
  skillId?: string;
  /** Skip Bulbul TTS when the reply is only brainstorm text (e.g. focus ideas on mobile). */
  skipAudio?: boolean;
}
export interface OllieActionSummary {
  type: 'add_skill' | 'update_plan' | 'select_skill' | 'set_focus' | 'log_practice' | 'error';
  detail: string;
}
export interface OllieChatResponse {
  reply: string;
  /** Bulbul MP3 signed URL for Ollie's voice; null when TTS failed (show text). */
  audioUrl: string | null;
  languageCode: OllieLang;
  suggestions: string[];
  /** Onboarding: true when a concrete proposal with >= 1 skill is ready to start. */
  ready?: boolean;
  /** Onboarding: cumulative extracted proposal. */
  proposal?: OnboardingProposal;
  /** Coach/progress: actions applied on this turn (UI refreshes bootstrap when non-empty). */
  actions?: OllieActionSummary[];
}
export interface OllieSpeakRequest {
  text: string;
  languageCode?: OllieLang;
}
export interface OllieSpeakResponse {
  audioUrl: string | null;
  languageCode: OllieLang;
}
/**
 * GET /api/ollie/brief - Ollie's spoken daily line for Today (Bulbul voice, 30/min per user).
 * `text` is English (<=220 chars); `textNative` is the same brief in the user's ollieLang
 * native script (omitted for en-IN); `audioUrl` is the Bulbul MP3 in the native text when
 * present, else English (null on TTS failure - still 200, show text).
 */
export interface OllieBriefResponse {
  text: string;
  textNative?: string;
  audioUrl: string | null;
  languageCode: OllieLang;
  /** Proof Day YYYY-MM-DD (IST) the brief was built for. */
  date?: string;
}
export interface VoiceTranscribeResponse {
  text: string;
  languageCode: string | null;
}

export interface UpdateProfileRequest {
  displayName?: string;
  ollieLang?: OllieLang;
}
export interface UpdateProfileResponse {
  profile: Profile;
}
export interface UpdatePlanRequest {
  skillId?: string;
  daysOfWeek?: boolean[];
  minutesTarget?: number;
  preferredTime?: string;
  ifThenText?: string;
  cueAfter?: string;
  cuePlace?: string;
}
export interface UpdatePlanResponse {
  plan: HabitPlan;
  effectiveFrom: string;
}
export interface UpdateSkillFocusRequest {
  focusMilestone: string;
  skillId?: string;
}
export interface UpdateSkillFocusResponse {
  skill: Skill;
}

/* ------------------------------------------------------------------ */
/* Bootstrap & Today                                                    */
/* ------------------------------------------------------------------ */

export type TodayCta =
  | 'start'
  | 'continue_checkin'
  | 'awaiting_answer'
  | 'see_card'
  | 'waiting_for_crewmate'
  | 'retry_rejected'
  | 'rest'
  | 'bonus_in_progress'
  | 'see_bonus_receipt'
  | 'technical_pending'
  | 'practice_logged';

export interface SeasonDayState {
  day: 1 | 2 | 3 | 4 | 5;
  proofDate: string;
  event: EventType;
  status:
    | 'done'
    | 'rest'
    | 'missed'
    | 'paused'
    | 'today'
    | 'upcoming'
    | 'uturn'
    | 'technical_pending'
    | 'bonus';
  score: number | null;
}

export interface StreakSummary {
  current: number;
  state: 'active' | 'paused' | 'new' | 'rest';
  uTurnUsed: boolean;
  uTurnAvailable: boolean;
  comebackEarned: boolean;
  seasonDays: SeasonDayState[];
}

export interface TwoMinPlan {
  minutes: number;
  action: string;
  focusMilestone: string;
}

export interface CheckinSummary {
  id: string;
  mode: 'full' | 'rescue';
  isBonus: boolean;
  loggedMinutes: number;
  logNote: string | null;
  skillId?: string;
  photoUrl?: string | null;
  showUp: 0 | 1 | 2;
  createdAt: string;
}

export interface TodayRecentSession {
  proofDate: string;
  minutes: number;
  note: string | null;
  photoUrl: string | null;
  proofId: string | null;
  proofScore: number | null;
  event: EventType;
  isBonus: boolean;
  isRescue: boolean;
  status: 'scored' | 'needs_witness' | 'pending' | 'rejected' | 'practice';
}

export interface CheckResult {
  value: Tile;
  uncertain: boolean;
  quote: string | null;
}
export interface ProofGrid {
  showUp: 0 | 1 | 2;
  evidence: 0 | 1 | 2;
  explain: 0 | 1 | 2;
  struggle: 0 | 1 | 2;
  growth: 0 | 1 | 2;
}
export interface UncertainFlags {
  evidence?: boolean;
  explain?: boolean;
  struggle?: boolean;
}

export interface ProofSummary {
  id: string;
  proofDate: string;
  issueNo: number;
  event: EventType;
  mode: ProofMode;
  status: ProofStatus;
  isBaseline: boolean;
  isRescue: boolean;
  isBonus: boolean;
  proofScore: number | null;
  capped: boolean;
  checks: Record<CheckKey, CheckResult> | null;
  grid: ProofGrid | null;
  uncertain?: UncertainFlags | null;
  transcript?: string | null;
  errorCode?: string | null;
  createdAt: string;
  scoredAt: string | null;
}

export interface TodayState {
  skillId?: string;
  skillName?: string;
  skillThemeKey?: SkillThemeKey;
  skillIcon?: SkillIconKey;
  minutesToday?: number;
  proofAlreadySubmitted?: boolean;
  dayProofId?: string | null;
  dayProofSkillName?: string | null;
  recentSessions?: TodayRecentSession[];
  proofDate: string;
  issueNo: number;
  seasonNo: number;
  seasonDay: 1 | 2 | 3 | 4 | 5;
  event: EventType;
  cutoffAt: string;
  isScheduled: boolean;
  plan: HabitPlan;
  fullThreshold: number;
  checkin: CheckinSummary | null;
  proof: ProofSummary | null;
  cta: TodayCta;
  reminderDue: boolean;
  streak: StreakSummary;
  twoMinPlan: TwoMinPlan;
  focusMilestone: string;
  nextEvent: EventType | null;
  uploadsUsed: number;
  uploadsRemaining: number;
}

export interface BootstrapResponse {
  profile: Profile;
  crew: CrewSummary | null;
  needsOnboarding: boolean;
  today: TodayState | null;
  skills?: SkillSummary[];
  creditsExhausted: boolean;
}

/* ------------------------------------------------------------------ */
/* Check-in                                                             */
/* ------------------------------------------------------------------ */

export interface CheckinRequest {
  minutes: number;
  note?: string;
  skillId?: string;
  bonus?: boolean;
  rescue?: boolean;
  readingEntryId?: string;
}

export interface CheckinResponse {
  checkinId: string;
  proofDate: string;
  mode: 'full' | 'rescue';
  isBonus: boolean;
  fullThreshold: number;
  showUp: 0 | 1 | 2;
  cutoffAt: string;
  uploadsRemaining: number;
  skillId?: string;
  skillName?: string;
  isExtraPractice?: boolean;
  photoUrl?: string | null;
}

export interface CheckinPhotoResponse {
  ok: boolean;
  photoUrl: string | null;
}

export interface SharedReadingContext {
  title: string;
  authors: string[];
  progressPct: number | null;
}

export interface CheckinContextResponse {
  checkin: {
    id: string;
    proofDate: string;
    mode: 'full' | 'rescue';
    isBonus: boolean;
    loggedMinutes: number;
    logNote: string | null;
    photoUrl: string | null;
    skillId: string;
  };
  reading?: SharedReadingContext | null;
  skill: Skill;
  plan: HabitPlan;
  event: EventType;
  issueNo: number;
  mode: ProofMode;
  existingProof: ProofSummary | null;
}

/* ------------------------------------------------------------------ */
/* Recall questions (From Memory pre-step)                              */
/* ------------------------------------------------------------------ */

export interface RecallQuestionsRequest {
  checkinId: string;
}

export interface RecallQuestion {
  textEn: string;
  textNative: string;
  /** Signed/private audio URL from Bulbul; null when TTS failed (show text). */
  audioUrl: string | null;
}

export interface RecallQuestionsResponse {
  promptId: string;
  expiresAt: string;
  questions: [RecallQuestion, RecallQuestion];
  sourceProofIds: string[];
}

/* ------------------------------------------------------------------ */
/* Proof submit / answer / receipt                                      */
/* ------------------------------------------------------------------ */

export interface ProofQuestion {
  text: string;
  textNative: string;
  audioUrl: string | null;
  languageCode: OllieLang;
}

export interface ProofQuestionResponse {
  proof: ProofSummary;
  question: ProofQuestion;
  skillName?: string | null;
  next: { answerPath: string };
}

export type ProofSubmitResponse =
  | {
      outcome: 'awaiting_answer';
      proof: ProofSummary;
      question: ProofQuestion;
      skillName?: string | null;
      next: { answerPath: string };
    }
  | {
      outcome: 'resolved';
      receipt: ReceiptResponse;
    };

export interface ReceiptFeedback {
  ollieLine: string;
  perCheck: Record<CheckKey, string>;
  beforeAfterNote: string | null;
}

export interface ShareCardPreview {
  issueNo: number;
  event: EventType;
  proofScore: number;
  capped: boolean;
  isRescue: boolean;
  isBaseline: boolean;
  grid: ProofGrid;
  uncertain?: UncertainFlags | null;
  streak: number;
  quote: string;
  sharerName: string;
  skillName: string | null;
  beat: { k: number; of: number } | null;
  /** Elo rating + daily changes for the Proof Day's week, when available. */
  elo?: EloCardSummary | null;
  url: string;
  text: string;
}

export interface ShareCardResponse {
  cardId: string;
  url: string;
  text: string;
  preview: ShareCardPreview;
}

export interface ShareCardRequest {
  quote: string;
  custom?: boolean;
  skillVisible: boolean;
}

export interface ReceiptTracker {
  streak: StreakSummary;
  seasonDay: number;
  seasonTotal: number;
  notebook: { title: string; status: NotebookStatus } | null;
}

export interface ReceiptResponse {
  proof: ProofSummary;
  feedback: ReceiptFeedback | null;
  quote: string | null;
  tracker: ReceiptTracker;
  share: {
    candidates: string[];
    card: ShareCardResponse | null;
  };
  skillName?: string | null;
  practicePhotoUrl?: string | null;
  checkinNote?: string | null;
  /** Elo rating + daily changes for the Proof Day's week. */
  elo?: EloCardSummary | null;
  next: { todayPath: string; shareCardPath?: string };
}

/* ------------------------------------------------------------------ */
/* Crew overview                                                        */
/* ------------------------------------------------------------------ */

export interface CrewMemberView {
  userId: string;
  displayName: string;
  avatarColor: AvatarColor;
  skillName: string | null;
  role: CrewRole;
  joinedAt: string;
  currentStreak: number;
  isMe: boolean;
}

export interface BoardMemberBase {
  userId: string;
  displayName: string;
  avatarColor: AvatarColor;
  skillName: string | null;
  isMe: boolean;
}

export interface DailyBoardEntry extends BoardMemberBase {
  proofId: string;
  rank: number;
  proofScore: number;
  capped: boolean;
  grid: ProofGrid;
  checks: { evidence: Tile; explain: Tile; struggle: Tile };
  isDailyChamp: boolean;
  streak: number;
}

export interface DailyBoard {
  ranked: DailyBoardEntry[];
  dailyChampIds: string[];
  baselineToday: (BoardMemberBase & {
    proofScore: number | null;
    grid: ProofGrid | null;
    isBaselineToday: boolean;
  })[];
  pending: BoardMemberBase[];
  rest: BoardMemberBase[];
  rescues: (BoardMemberBase & { proofScore: number | null; grid: ProofGrid | null })[];
}

export type LeagueMemberStatus = 'unplaced' | 'baseline_set' | 'ranked';

export interface LeagueRow {
  userId: string;
  displayName: string;
  avatarColor: AvatarColor;
  skillName: string | null;
  isMe: boolean;
  rank: number | null;
  eligible: boolean;
  status: LeagueMemberStatus;
  leagueScore: number | null;
  growthIndex: number | null;
  quality: number | null;
  consistency: number | null;
  anchor: number | null;
  points: { growth: number; quality: number; consistency: number } | null;
  proofsCounted: number;
  mostImproved: boolean;
}

export interface SeasonLeague {
  seasonNo: number;
  asOfProofDate: string;
  closed: boolean;
  rows: LeagueRow[];
  mostImprovedUserIds: string[];
  explainer: {
    formula: string;
    weights: { growth: number; quality: number; consistency: number };
    anchorRule: string;
    eligibility: string;
  };
}

export interface CrewStreakSummary {
  current: number;
  todaySubmitted: number;
  todayRequired: number;
  todayScheduled: number;
  todayState: 'pending' | 'met' | 'neutral' | 'missed';
  explanation: string;
}

export interface FeedItem {
  proofId: string;
  userId: string;
  displayName: string;
  avatarColor: AvatarColor;
  skillName: string | null;
  isMe: boolean;
  proofDate: string;
  issueNo: number;
  event: EventType;
  mode: ProofMode;
  status: 'scored' | 'needs_witness';
  proofScore: number | null;
  capped: boolean;
  isBaseline: boolean;
  isRescue: boolean;
  grid: ProofGrid | null;
  checks: Record<CheckKey, CheckResult> | null;
  uncertain?: UncertainFlags | null;
  transcript: string | null;
  quote: string | null;
  /** Signed URL of the check-in practice photo, when one was attached. */
  photoUrl?: string | null;
  audio: { available: boolean; seconds: number | null };
  cheerCount: number;
  cheeredByMe: boolean;
  canVouch: boolean;
  canFlag: boolean;
  canCheer: boolean;
  vouchedByDisplayName: string | null;
  myWitnessAction: 'vouch' | 'flag' | null;
  createdAt: string;
}

export interface PracticeFeedItem {
  checkinId: string;
  userId: string;
  displayName: string;
  avatarColor: AvatarColor;
  skillName: string | null;
  isMe: boolean;
  proofDate: string;
  minutes: number;
  note: string | null;
  photoUrl: string | null;
  mode: 'full' | 'rescue';
  isBonus: boolean;
  createdAt: string;
}

export interface CrewOverviewResponse {
  crew: CrewSummary;
  season: {
    seasonNo: number;
    proofDate: string;
    issueNo: number;
    day: 1 | 2 | 3 | 4 | 5;
    totalDays: 5;
    event: EventType;
    closed: boolean;
  };
  myRole: CrewRole;
  members: CrewMemberView[];
  todayBoard: DailyBoard;
  league: SeasonLeague;
  crewStreak: CrewStreakSummary;
  feedLocked: boolean;
  feed: FeedItem[] | null;
  /** Recent practice logs (check-ins) for the Crew; null when unavailable. */
  practiceFeed: PracticeFeedItem[] | null;
}

/* ------------------------------------------------------------------ */
/* Skill overview                                                       */
/* ------------------------------------------------------------------ */

export interface SkillStats {
  proofQuality: number | null;
  growthIndex: number | null;
  consistency: number | null;
  totalMinutes: number;
  proofsFull: number;
  proofsRescue: number;
  currentStreak: number;
}

export type PracticeLogStatus =
  | 'scored'
  | 'needs_witness'
  | 'technical_pending'
  | 'missed'
  | 'rest'
  | 'pending'
  | 'rejected'
  | 'void'
  | 'logged';

export interface PracticeLogEntry {
  proofId: string | null;
  proofDate: string;
  issueNo: number;
  event: EventType;
  dayStatus: PracticeLogStatus;
  loggedMinutes: number | null;
  note?: string | null;
  photoUrl?: string | null;
  isRescue: boolean;
  isBonus: boolean;
  isBaseline: boolean;
  proofScore: number | null;
  capped: boolean;
  grid: ProofGrid | null;
  checks: Record<CheckKey, CheckResult> | null;
  uncertain?: UncertainFlags | null;
  transcript: string | null;
  feedback: { perCheck: Record<CheckKey, string>; ollieLine: string; beforeAfterNote: string | null } | null;
  audio: { available: boolean; seconds: number | null };
  shareCard: { cardId: string; url: string } | null;
}

export interface NotebookEntry {
  id: string;
  proofId: string;
  title: string;
  status: NotebookStatus;
  event: EventType;
  proofDate: string;
  updatedAt: string;
}

export interface SkillWeekDay {
  date: string;
  weekday: number;
  minutes: number;
  scheduled: boolean;
  hasProof: boolean;
}

export interface SkillWeeklySummary {
  days: SkillWeekDay[];
  totalMinutes: number;
  targetMinutes: number;
  daysLogged: number;
  latestProofScore: number | null;
}

export interface SkillOverviewResponse {
  skill: Skill;
  plan: HabitPlan;
  stats: SkillStats;
  weekly?: SkillWeeklySummary;
  practiceLog: PracticeLogEntry[];
  notebook: NotebookEntry[];
  twoMinPlan: TwoMinPlan;
  elo?: SkillElo | null;
}

/* ------------------------------------------------------------------ */
/* Activities, contact, calls                                           */
/* ------------------------------------------------------------------ */

export type ActivityKind = 'skill' | 'group';
export type ActivityStatus = 'in' | 'out' | 'later';
export type ActivityRespondedVia = 'app' | 'call';
export type ActivityCallState =
  | 'none'
  | 'scheduled'
  | 'dialing'
  | 'connected'
  | 'no_answer'
  | 'busy'
  | 'failed'
  | 'snoozed';

export interface ActivityCallSummary {
  enabled: boolean;
  state: ActivityCallState;
  scheduledAt: string | null;
  isCallback: boolean;
  snoozeMinutes: number | null;
  callbacksUsed: number;
  reason: 'no_contact_consent' | 'outside_window' | 'max_callbacks' | null;
}

export interface ActivityParticipantSummary {
  displayName: string;
  avatarColor: AvatarColor;
  isMe: boolean;
  response: ActivityStatus | null;
  respondedAt: string | null;
  respondedVia: ActivityRespondedVia | null;
}

export interface ActivitySummary {
  id: string;
  kind: ActivityKind;
  title: string;
  note: string | null;
  skillId: string | null;
  skillName: string | null;
  startsAt: string;
  durationMinutes: number | null;
  callReminder: boolean;
  callLeadMinutes: number;
  myStatus: ActivityStatus | null;
  myRespondedVia: ActivityRespondedVia | null;
  call: ActivityCallSummary;
  participants: ActivityParticipantSummary[];
  createdByMe: boolean;
}

export interface ActivityListResponse {
  activities: ActivitySummary[];
}

export interface CreateActivityRequest {
  kind: ActivityKind;
  title?: string;
  note?: string;
  skillId?: string;
  startsAt: string;
  durationMinutes?: number;
  callReminder?: boolean;
  callLeadMinutes?: number;
}

export interface UpdateActivityRequest {
  title?: string;
  note?: string;
  startsAt?: string;
  durationMinutes?: number;
  callReminder?: boolean;
  callLeadMinutes?: number;
  cancel?: boolean;
}

export interface ActivityRespondRequest {
  response: ActivityStatus;
  snoozeMinutes?: 10 | 15 | 30;
}

export interface ActivityMutationResponse {
  activity: ActivitySummary;
}

export interface ContactSettings {
  phoneE164: string | null;
  callConsent: boolean;
  callConsentAt: string | null;
  callConsentVersion: string | null;
  callRemindersEnabled: boolean;
  callable: boolean;
}

export interface ContactSettingsResponse {
  contact: ContactSettings;
}

export interface UpdateContactRequest {
  phoneE164?: string | null;
  callConsent?: boolean;
  callRemindersEnabled?: boolean;
}

/* ------------------------------------------------------------------ */
/* Reading                                                              */
/* ------------------------------------------------------------------ */

export type ReadingStatus = 'want' | 'reading' | 'finished';

export interface BookSearchResult {
  bookId: string;
  provider: 'openlibrary' | 'manual';
  title: string;
  authors: string[];
  coverUrl: string | null;
  pageCount: number | null;
  isbn13: string | null;
  firstPublishYear: number | null;
}

export interface BookSearchResponse {
  results: BookSearchResult[];
}

export interface ReadingEntry {
  id: string;
  skillId: string;
  bookId: string | null;
  title: string;
  authors: string[];
  coverUrl: string | null;
  totalPages: number | null;
  currentPage: number;
  progressPct: number | null;
  status: ReadingStatus;
  rating: number | null;
  reviewNote: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  updatedAt: string;
}

export interface ReadingSession {
  id: string;
  entryId: string;
  bookTitle: string;
  pages: number;
  minutes: number;
  note: string | null;
  proofDate: string;
  checkinId: string | null;
  createdAt: string;
}

export interface ReadingRecommendation {
  bookId: string;
  title: string;
  authors: string[];
  coverUrl: string | null;
  pageCount: number | null;
  reason: string;
}

export interface ReadingOverviewResponse {
  skillId: string;
  current: ReadingEntry | null;
  shelf: ReadingEntry[];
  finishedCount: number;
  pagesThisWeek: number;
  minutesThisWeek: number;
  pagesPerDay7d: number;
  activeDaysThisWeek: number;
  recentSessions: ReadingSession[];
  shareReading: boolean;
  shareReadingPublic: boolean;
  recommendations: ReadingRecommendation[];
}

export interface CreateReadingEntryRequest {
  skillId: string;
  bookId?: string;
  manual?: { title: string; authors?: string[]; totalPages?: number };
  status?: ReadingStatus;
}
export interface UpdateReadingEntryRequest {
  status?: ReadingStatus;
  currentPage?: number;
  totalPages?: number;
  rating?: number | null;
  reviewNote?: string | null;
}
export interface LogReadingSessionRequest {
  pages: number;
  minutes?: number;
  note?: string;
}
export interface ReadingEntryResponse {
  entry: ReadingEntry;
}
export interface ReadingSessionResponse {
  session: ReadingSession;
  entry: ReadingEntry;
}
export interface ReadingPrivacyRequest {
  shareReading?: boolean;
  shareReadingPublic?: boolean;
}
export interface ReadingPrivacyResponse {
  shareReading: boolean;
  shareReadingPublic: boolean;
}

/* ------------------------------------------------------------------ */
/* Account                                                              */
/* ------------------------------------------------------------------ */

export interface DeleteAccountRequest {
  confirmation: 'DELETE';
}
export interface DeleteAccountResponse {
  ok: true;
}
