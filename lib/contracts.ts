/**
 * Elo shared seam: route paths and request/response types shared by the Next.js
 * routes (server) and the UI (client). Owned by the manager — backend and UI
 * both build against this file. Do not change shapes without telling the other
 * side; add fields compatibly when possible.
 *
 * Conventions
 * - All JSON unless noted. Errors: { error: { code, message, requestId?, retryable? } }.
 * - Timestamps are ISO-8601 UTC strings. `proofDate` is YYYY-MM-DD in IST.
 * - `daysOfWeek` is indexed 0..6 with 0 = Sunday (JS `Date#getDay()` order).
 * - `preferredTime` is 24h "HH:MM" in Asia/Kolkata.
 * - FormData field names are the camelCase field names below.
 * - The client never computes scores, cutoffs, caps, streaks or copy text.
 *   Use the values the server returns (and pure helpers in lib/domain).
 */

/* ------------------------------------------------------------------ */
/* Product constants                                                    */
/* ------------------------------------------------------------------ */

export const APP_NAME = 'Elo';
export const APP_TAGLINE = 'Your daily proof, rated.';
export const TIMEZONE = 'Asia/Kolkata';

export const MAX_CREW_MEMBERS = 8;
export const MIN_CREW_MEMBERS = 2;
export const SEASON_LENGTH_DAYS = 5;
/** Issue #1 = 25 Dec 2026 (Proof Day starts 04:00 IST). */
export const ISSUE_ONE_PROOF_DATE = '2026-12-25';
export const PROOF_DAY_START_HOUR_IST = 4;

/** Proof-audio uploads per user per Proof Day, including discarded takes. */
export const PROOF_UPLOAD_CAP = 3;
/** One post-rejection/void re-record attempt per Proof Day. */
export const RE_RECORD_LIMIT = 1;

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

export const RESCUE_SCORE_CAP = 6.0;
export const PRISM_VERIFY_THRESHOLD_DEFAULT = 0.7;
export const PRISM_SAFETY_REJECT_THRESHOLD = 0.75;
export const PRISM_ON_TASK_THRESHOLD = 0.75;

/** Proof Score values that can occur (0–10, one decimal). */
export const VALID_PROOF_SCORES = [0, 1.7, 3.3, 5, 6.7, 8.3, 10] as const;
/** Proof Score values that can occur for a Rescue (capped at 6.0). */
export const VALID_RESCUE_SCORES = [0, 1.7, 3.3, 5, 6] as const;

export const LEAGUE_WEIGHTS = { growth: 0.05, quality: 0.55, consistency: 0.4 } as const;

/* ------------------------------------------------------------------ */
/* Vocabulary                                                           */
/* ------------------------------------------------------------------ */

export type ProofMode = 'full' | 'rescue' | 'bonus';

export type EventType = 'teach_it' | 'tricky_bit' | 'from_memory' | 'remix' | 'before_after';

/** Fixed order by Season day 1..5. */
export const EVENT_ORDER: readonly EventType[] = [
  'teach_it',
  'tricky_bit',
  'from_memory',
  'remix',
  'before_after',
];

/** Canonical Elo UI wording — daily conversation prompts with Ollie (feedback pass). */
export const EVENT_LABEL: Record<EventType, string> = {
  teach_it: 'Practice update',
  tricky_bit: 'Tricky bit',
  from_memory: 'From memory',
  remix: 'Try it another way',
  before_after: 'Then and now',
};

/** Short conversation opener per day type (the tracker leads; the prompt is a nudge, not a curriculum). */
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

/** Ollie's voice languages (11). English is the default. */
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

/** Painted shelf theme for a skill (palette token in globals.css). */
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

export type Tier = 0 | 1 | 2;

/**
 * Machine status. `needs_witness` is displayed to users as "Needs a Crewmate"
 * (mechanics unchanged). `void` = voided by flags.
 */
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

export type FlagReason = 'fake' | 'irrelevant' | 'unsafe' | 'other';

export const FLAG_REASONS: readonly FlagReason[] = ['fake', 'irrelevant', 'unsafe', 'other'];

export type NotebookStatus = 'learned' | 'retained' | 'needs_relearning';

export type OllieLangCode = OllieLang;

/* ------------------------------------------------------------------ */
/* Route paths                                                          */
/* ------------------------------------------------------------------ */

export const API = {
  health: '/api/health',
  auth: {
    signup: '/api/auth/signup',
    login: '/api/auth/login',
    logout: '/api/auth/logout',
    google: '/api/auth/google',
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
    ladder: '/api/onboarding/ladder',
    complete: '/api/onboarding/complete',
  },
  ollie: {
    chat: '/api/ollie/chat',
    speak: '/api/ollie/speak',
    /** GET /api/ollie/brief — Ollie's short deterministic daily hello (text + Bulbul audio). */
    brief: '/api/ollie/brief',
  },
  voice: {
    transcribe: '/api/voice/transcribe',
  },
  crews: {
    create: '/api/crews',
    join: '/api/crews/join',
    joinInvite: '/api/crews/join', // alias of join
    me: '/api/crews/me',
    invite: '/api/crews/invite',
    preview: (code: string) => `/api/crews/invite/${encodeURIComponent(code)}`,
  },
  checkins: '/api/checkins',
  /** GET /api/checkins/:id → CheckinContextResponse (recorder/Ollie context). */
  checkin: (checkinId: string) => `/api/checkins/${encodeURIComponent(checkinId)}`,
  /** POST /api/checkins/:id/photo (multipart field `photo`) → CheckinPhotoResponse. */
  checkinPhoto: (checkinId: string) => `/api/checkins/${encodeURIComponent(checkinId)}/photo`,
  proofs: {
    submit: '/api/proofs',
    recallQuestions: '/api/proofs/recall-questions',
    receipt: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/receipt`,
    /** GET /api/proofs/:id/question → ProofQuestionResponse (author, awaiting_answer). */
    question: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/question`,
    answer: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/answer`,
    retry: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/retry`,
    witness: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/witness`,
    cheer: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/cheer`,
    audioUrl: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/audio-url`,
    shareCard: (proofId: string) => `/api/proofs/${encodeURIComponent(proofId)}/share-card`,
  },
  crewOverview: '/api/crew/overview',
  skillOverview: '/api/skill/overview',
  /** GET /api/leaderboard?skill=<name>&limit=50 → GlobalLeaderboardResponse (auth required). */
  leaderboard: '/api/leaderboard',
  remindersIcs: '/api/reminders/ics',
  accountDelete: '/api/account/delete',
  events: '/api/events',
  cronRetention: '/api/cron/retention',
  /** Activities + call reminders (mobile-first expansion, additive). */
  activities: '/api/activities',
  activity: (id: string) => `/api/activities/${encodeURIComponent(id)}`,
  contact: '/api/contact',
  cronActivityCalls: '/api/cron/activity-calls',
  sarvamOutboundWebhook: '/api/webhooks/sarvam/outbound',
  /** Reading inside the Reading skill (mobile-first expansion, additive). */
  booksSearch: '/api/books/search',
  readingOverview: '/api/reading/overview',
  readingEntries: '/api/reading/entries',
  readingEntry: (id: string) => `/api/reading/entries/${encodeURIComponent(id)}`,
  readingSessions: (id: string) => `/api/reading/entries/${encodeURIComponent(id)}/sessions`,
  readingPrivacy: '/api/reading/privacy',
  crewReading: '/api/crew/reading',
} as const;

export const PAGES = {
  landing: '/',
  howItWorks: '/how-it-works',
  privacy: '/privacy',
  join: (code: string) => `/join/${encodeURIComponent(code)}`,
  share: (cardId: string) => `/share/${encodeURIComponent(cardId)}`,
  onboarding: '/onboarding',
  today: '/app/today',
  crew: '/app/crew',
  skill: '/app/skill',
  settings: '/app/settings',
  /** Full-screen recorder. Query: checkinId, mode ('full'|'rescue'|'bonus'), preview=1 for fixture scaffold. */
  record: '/app/today/record',
  /** Ollie asks + answer turn (Day 2). */
  ollie: (proofId: string) => `/app/today/ollie/${encodeURIComponent(proofId)}`,
  /** Marked Card receipt. */
  receipt: (proofId: string) => `/app/today/receipt/${encodeURIComponent(proofId)}`,
  /** Needs a Crewmate / vouch review full-screen. */
  vouch: (proofId: string) => `/app/today/vouch/${encodeURIComponent(proofId)}`,
} as const;

/** Public landing card path used inside share copy text. */
export function shareLandingPath(cardId: string): string {
  return `/share/${cardId}`;
}

/* ------------------------------------------------------------------ */
/* API envelope                                                         */
/* ------------------------------------------------------------------ */

export interface ApiErrorBody {
  error: {
    code: ApiErrorCode | (string & {});
    message: string;
    requestId?: string;
    retryable?: boolean;
  };
}

export type ApiErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'validation_error'
  | 'conflict'
  | 'crew_full'
  | 'already_in_crew'
  | 'invalid_code'
  | 'already_checked_in'
  | 'upload_cap_reached'
  | 'duplicate_audio'
  | 'asr_unclear'
  | 'audio_too_long'
  | 'audio_too_short'
  | 'unsupported_mime'
  | 'file_too_large'
  | 'invalid_quote'
  | 'quote_blocked'
  | 'credits_exhausted'
  | 'budget_guard'
  | 'user_budget_guard'
  | 'user_quota_guard'
  | 'ai_disabled'
  | 'ai_unavailable'
  | 'vouch_unavailable'
  | 'rate_limited'
  | 'not_scheduled'
  | 'season_closed'
  | 'internal_error';

/* ------------------------------------------------------------------ */
/* Profile, skill, plan                                                 */
/* ------------------------------------------------------------------ */

export interface Profile {
  id: string;
  displayName: string;
  ollieLang: OllieLang;
  avatarColor: AvatarColor;
  /** Shelf skill currently focused on Today; null falls back to the first skill. */
  activeSkillId?: string | null;
  /** Whether the user has completed onboarding. */
  onboardedAt: string | null;
  createdAt: string;
}

export interface LadderLevel {
  n: 1 | 2 | 3 | 4 | 5;
  title: string;
  /** Exactly 3 can-do statements. */
  canDo: [string, string, string];
  exampleProof: string;
}

export interface Ladder {
  levels: LadderLevel[]; // 5 levels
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
  /** 0 = Sunday … 6 = Saturday. At least 2 true. */
  daysOfWeek: boolean[];
  /** 5–120 minutes. */
  minutesTarget: number;
  /** "HH:MM" 24h IST, 06:00–21:59. */
  preferredTime: string;
  ifThenText: string;
  cueAfter: string;
  cuePlace: string;
}

/* ------------------------------------------------------------------ */
/* Auth                                                                 */
/* ------------------------------------------------------------------ */

/** `web` (default) uses cookies; `mobile` returns Supabase bearer tokens instead of a cookie session. */
export type AuthClient = 'web' | 'mobile';

export interface SignupRequest {
  email: string;
  password: string;
  displayName: string;
  consent: true;
  age18: true;
  /** Defaults to `web`. */
  client?: AuthClient;
}

export interface LoginRequest {
  email: string;
  password: string;
  /** Defaults to `web`. */
  client?: AuthClient;
}

export interface MobileSignupRequest extends SignupRequest {
  client: 'mobile';
}

export interface MobileLoginRequest extends LoginRequest {
  client: 'mobile';
}

/** POST /api/auth/google — bridges a verified Firebase Google ID token into a Supabase cookie session. */
export interface GoogleAuthRequest {
  idToken: string;
}

/** Same signed-in envelope as /api/auth/login. */
export type GoogleAuthResponse = AuthResponse;

export type AuthResponse =
  | {
      status: 'signed_in';
      profile: Profile;
      crew: CrewSummary | null;
      needsOnboarding: boolean;
      nextPath: string;
    }
  | {
      status: 'confirm_email';
      email: string;
    };

export interface LogoutResponse {
  ok: true;
}

/**
 * Mobile bearer session (Supabase Auth tokens). Send `Authorization: Bearer <accessToken>` on
 * every API request; on 401 refresh once, then retry.
 */
export interface MobileSessionTokens {
  tokenType: 'bearer';
  accessToken: string;
  refreshToken: string;
  /** Unix epoch milliseconds when `accessToken` expires (`Date.now() + expiresIn * 1000`). */
  expiresAt: number;
  /** Access-token lifetime in seconds (Supabase `expires_in`, typically 3600). */
  expiresIn: number;
}

/** Response when `client: 'mobile'` signs in through /api/auth/login or /api/auth/signup. */
export type MobileSignedInResponse = Extract<AuthResponse, { status: 'signed_in' }> & MobileSessionTokens;

/** Mobile signup can still answer `confirm_email` if Supabase returns no session. */
export type MobileAuthResponse = MobileSignedInResponse | Extract<AuthResponse, { status: 'confirm_email' }>;

/** POST /api/auth/mobile/refresh → new tokens (Supabase may rotate the refresh token; always store both). */
export interface MobileRefreshRequest {
  refreshToken: string;
}

export type MobileRefreshResponse = MobileSessionTokens;

/**
 * POST /api/auth/mobile/exchange — browser-handoff Google sign-in. Authenticated by the normal
 * browser session cookie (same-origin, never a bearer token); mints fresh mobile tokens for the
 * signed-in account so the native app can continue with `Authorization: Bearer <accessToken>`.
 * No request body.
 */
export type MobileExchangeResponse = MobileSessionTokens;

/** POST /api/auth/mobile/logout — best-effort revoke; always answers `{ ok: true }`. */
export interface MobileLogoutRequest {
  refreshToken: string;
}

export type MobileLogoutResponse = LogoutResponse;

/* ------------------------------------------------------------------ */
/* Crews                                                                */
/* ------------------------------------------------------------------ */

export interface CrewInvite {
  code: string;
  path: string; // /join/CODE
  url: string; // absolute
  shareText: string;
}

export interface CrewSummary {
  id: string;
  name: string;
  memberCount: number;
  maxMembers: number;
  role: CrewRole;
  /** Present only for the Crew admin; null for members. */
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

/** Public invite landing payload (no auth). */
export interface InvitePreviewResponse {
  code: string;
  crewName: string;
  memberCount: number;
  maxMembers: number;
  full: boolean;
}

/* ------------------------------------------------------------------ */
/* Onboarding                                                           */
/* ------------------------------------------------------------------ */

export interface LadderRequest {
  skill: string;
  declaredLevel: DeclaredLevel;
  minutes: number;
  language: OllieLang;
}

export interface LadderResponse {
  ladder: Ladder;
}

export interface OnboardingSkillInput {
  name: string;
  declaredLevel: DeclaredLevel;
  /** Optional pre-built ladder; when absent the server builds one (AI with template fallback). */
  ladder?: Ladder;
  focusMilestone?: string;
  /** Optional per-skill schedule; when omitted the server uses the top-level plan. */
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

/**
 * POST /api/onboarding/complete — multi-skill conversational onboarding.
 * The learner can name several skills; the server builds ladders/focus/plan where omitted
 * (sensible defaults: minutesTarget 20, Mon–Fri, 19:30, ollieLang from request).
 */
export interface OnboardingCompleteRequest {
  /** Multi-skill shelf (conversational onboarding): one or more skills. */
  skills?: OnboardingSkillInput[];
  /**
   * Legacy single-skill shape kept until the server schema moves to `skills[]`.
   * @deprecated send `skills` instead.
   */
  skill?: {
    name: string;
    declaredLevel: DeclaredLevel;
    ladder: Ladder;
    focusMilestone: string;
  };
  plan: OnboardingPlanInput;
  ollieLang: OllieLang;
}

export interface OnboardingCompleteResponse {
  ok: true;
  nextPath: string;
  skills?: Array<{ id: string; name: string }>;
}

/** Elo-style rating + global standing for one skill. Unrated starts at 400 (anchor/par 1000). */
export interface SkillElo {
  /** Current rating; unrated skills expose the 400 starting rating. */
  rating: number;
  /** Global rank for this skill; null until the skill has a rated proof. */
  rank: number | null;
  /** Rating change from the latest rated proof; null when none/first. */
  delta: number | null;
  proofsRated?: number;
}

/** One row on a skill's global leaderboard (no user IDs or emails). */
export interface GlobalLeaderboardEntry {
  rank: number;
  displayName: string;
  rating: number;
  delta: number | null;
  proofsRated?: number;
  isMe?: boolean;
}

/** GET /api/leaderboard?skill=<name>&limit=50 */
export interface GlobalLeaderboardResponse {
  skillName: string;
  totalPlayers: number;
  myRank: number | null;
  /** Caller's rating; 400 starting rating when unrated (null only for an unknown skill). */
  myRating: number | null;
  myDelta: number | null;
  entries: GlobalLeaderboardEntry[];
}

/** Lightweight shelf card for one tracked skill (used by Today and the Skill shelf). */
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
  /** Minutes logged in the last 7 Proof Days (all practice logs for this skill). */
  minutesThisWeek: number;
  /** Plan target × scheduled days in the last 7 Proof Days. */
  weeklyTargetMinutes: number;
  /** Distinct days with a practice log in the last 7 Proof Days. */
  daysThisWeek: number;
  /** Minutes per day for the last 7 Proof Days, oldest first (index 6 = today). */
  weekMinutes: number[];
  totalMinutes: number;
  totalProofs: number;
  lastProofScore: number | null;
  todayCheckinId: string | null;
  todayHasProof: boolean;
  /** Signed URL of today's practice photo on this skill's check-in; null when none. */
  photoUrl?: string | null;
  /** Elo-style rating + global rank; unrated skills expose the 400 starting rating. */
  elo?: SkillElo | null;
  /** Calendar week Mon to Sun with each rated proof's Elo delta (or day status). */
  eloWeek?: EloWeekDay[];
}

/** POST /api/skills — add another skill to the shelf. */
export interface AddSkillRequest {
  name: string;
  declaredLevel?: DeclaredLevel;
  focusMilestone?: string;
  /** Optional schedule for the new skill; when omitted the server gives it its own default plan. */
  plan?: OnboardingPlanInput;
}

export interface AddSkillResponse {
  skill: Skill;
  plan: HabitPlan;
  skills?: SkillSummary[];
}

/** GET /api/skills — every active skill on the learner's shelf (selected flagged). */
export interface ListSkillsResponse {
  skills: SkillSummary[];
}

/** POST /api/skills/select — choose the skill Today focuses on. */
export interface SelectSkillRequest {
  skillId: string;
}

export interface SelectSkillResponse {
  ok: true;
  skillId: string;
}

/* ------------------------------------------------------------------ */
/* Ollie voice agent + practice photos                                  */
/* ------------------------------------------------------------------ */

export type OllieSurface = 'onboarding' | 'coach' | 'progress';

export interface OllieChatMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface OnboardingProposalPlan {
  minutesTarget: number;
  daysOfWeek: boolean[];
  preferredTime: string;
  cueAfter?: string;
  cuePlace?: string;
}

export interface OnboardingProposal {
  skills: Array<{
    name: string;
    declaredLevel: DeclaredLevel;
    focus?: string | null;
    /** Per-skill schedule; always present from the API after server sanitization (old requests may omit). */
    plan?: OnboardingProposalPlan;
  }>;
  plan: OnboardingProposalPlan;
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
  /** Onboarding: true when a concrete proposal with ≥1 skill is ready to start. */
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
 * GET /api/ollie/brief — Ollie's short daily hello built deterministically from the learner's
 * state (no LLM call) and voiced with Bulbul when available. `text` is always English (≤220 chars);
 * `textNative` is the same brief in the learner's ollieLang native script when one exists (≤220).
 */
export interface OllieBriefResponse {
  /** English brief (≤220 characters). */
  text: string;
  /** Native-script brief (≤220 characters); omitted for English or when no native template exists. */
  textNative?: string;
  /** Bulbul MP3 signed URL; null when TTS failed (show text instead). */
  audioUrl: string | null;
  /** Language of the voiced line: the learner's ollieLang when native text exists, else en-IN. */
  languageCode: OllieLang;
  /** The Proof Day this brief is for (YYYY-MM-DD, IST). */
  date: string;
}

/** POST /api/voice/transcribe — multipart form field `audio` (+ optional `languageCode`). */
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
  /** Which shelf skill's plan to edit; omitted = currently selected skill. */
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
  /** Plan changes apply from the next Proof Day. */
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
  /** Practice logged for the selected skill today (extra practice / another skill holds today's ranked proof). */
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
  /** Proof Score for `done` days (null otherwise). */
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
  /** One concrete tiny action built from the focus milestone + last feedback. */
  action: string;
  focusMilestone: string;
}

export interface CheckinSummary {
  id: string;
  mode: 'full' | 'rescue';
  isBonus: boolean;
  loggedMinutes: number;
  logNote: string | null;
  /** Skill this practice log belongs to. */
  skillId?: string;
  /** Signed URL of the optional practice photo. */
  photoUrl?: string | null;
  /** Server-derived Show Up tile value (0–2). */
  showUp: 0 | 1 | 2;
  createdAt: string;
}

/** One recent practice session shown on Today (newest first). */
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
  /** True when Prism was low-confidence and the value was set to neutral 1. */
  uncertain: boolean;
  /** Only ever a server-validated quote; null when none/not shown. */
  quote: string | null;
}

export interface ProofGrid {
  showUp: 0 | 1 | 2;
  evidence: 0 | 1 | 2;
  explain: 0 | 1 | 2;
  struggle: 0 | 1 | 2;
  growth: 0 | 1 | 2;
}

export type Tile = 0 | 1 | 2;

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
  /** Scored value 0–10 (already capped for Rescue); null unless status === 'scored'. */
  proofScore: number | null;
  /** True when a Rescue score was capped at 6.0. */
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
  /** Selected shelf skill for Today (multi-skill). */
  skillId?: string;
  skillName?: string;
  skillThemeKey?: SkillThemeKey;
  skillIcon?: SkillIconKey;
  /** Minutes logged today for the selected skill. */
  minutesToday?: number;
  /** True when a ranked (non-bonus) proof is already in today for any skill. */
  proofAlreadySubmitted?: boolean;
  /** Today's ranked proof id (for "See today's card" when another skill holds it). */
  dayProofId?: string | null;
  /** Which skill today's ranked proof belongs to. */
  dayProofSkillName?: string | null;
  /** Recent practice sessions for the selected skill (newest first). */
  recentSessions?: TodayRecentSession[];
  proofDate: string;
  issueNo: number;
  seasonNo: number;
  seasonDay: 1 | 2 | 3 | 4 | 5;
  event: EventType;
  /** ISO UTC instant of the 04:00 IST cutoff ending this Proof Day. */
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
  /** null → the Crew gate (create or join a Crew). */
  crew: CrewSummary | null;
  needsOnboarding: boolean;
  /** Present only when the user has a Crew and has finished onboarding. */
  today: TodayState | null;
  /** Every active skill on the learner's shelf, selected skill flagged. */
  skills?: SkillSummary[];
  /** True when Sarvam credits are exhausted (402) — show the read-only banner. */
  creditsExhausted: boolean;
}

/* ------------------------------------------------------------------ */
/* Check-in                                                             */
/* ------------------------------------------------------------------ */

export interface CheckinRequest {
  minutes: number;
  note?: string;
  /** Which shelf skill this practice belongs to; omitted = selected skill. */
  skillId?: string;
  /** Bonus practice: only allowed on a planned rest day for that skill. */
  bonus?: boolean;
  /** True when started via "Short on time? Try the 2-minute version". */
  rescue?: boolean;
  /** Optional Reading entry this practice log belongs to (book context on the proof). */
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
  /** True when today's ranked proof is already in — this log counts as extra practice only. */
  isExtraPractice?: boolean;
  photoUrl?: string | null;
}

/** POST /api/checkins/:id/photo — multipart field `photo` (jpeg/png/webp, ≤4MB). */
export interface CheckinPhotoResponse {
  ok: boolean;
  photoUrl: string | null;
}

/** GET /api/checkins/:id — everything the recorder / Ollie screen needs for one check-in. */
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
  /** Book attached to this practice log when `readingEntryId` was sent. */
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

/**
 * POST /api/proofs — multipart/form-data.
 * Fields: proofCheckinId, audio (Blob) OR typedText, durationMs?, recallPromptId?, discardProofId?.
 * Header: Idempotency-Key (UUID per take).
 */
export interface ProofSubmitFields {
  proofCheckinId: string;
  typedText?: string;
  durationMs?: number;
  recallPromptId?: string;
  discardProofId?: string;
}

export interface ProofQuestion {
  /** Word-for-word follow-up question shown in Ollie's scroll. */
  text: string;
  /** Same question in the user's Ollie language native script. */
  textNative: string;
  /** Bulbul MP3 URL (private/signed); null when TTS failed → show text. */
  audioUrl: string | null;
  /** BCP-47 language of the audio line. */
  languageCode: OllieLang;
}

/** GET /api/proofs/:id/question — reload-safe question for the Ollie asks screen (author, awaiting_answer). */
export interface ProofQuestionResponse {
  proof: ProofSummary;
  question: ProofQuestion;
  /** Skill this proof's check-in belongs to (context line on Ollie's asks screen). */
  skillName?: string | null;
  next: { answerPath: string };
}

export type ProofSubmitResponse =
  | {
      outcome: 'awaiting_answer';
      proof: ProofSummary;
      question: ProofQuestion;
      /** Skill this proof's check-in belongs to. */
      skillName?: string | null;
      next: { answerPath: string };
    }
  | {
      /** Cold Recall / Rescue / Bonus / immediate Needs a Crewmate / rejected. */
      outcome: 'resolved';
      receipt: ReceiptResponse;
    };

/**
 * POST /api/proofs/:id/answer — multipart/form-data or JSON.
 * Fields: audio (Blob) OR typedText (≥8 words) OR skipped=true.
 * Header: Idempotency-Key.
 */
export interface AnswerSubmitFields {
  typedText?: string;
  skipped?: boolean;
}

export interface ReceiptFeedback {
  /** One encouraging, specific Ollie sentence. */
  ollieLine: string;
  /** One line of specific feedback per check. */
  perCheck: Record<CheckKey, string>;
  /** "Then → Now" comparison note, Before & After only. */
  beforeAfterNote: string | null;
}

/** One day of the Proof Card's Monday to Sunday week strip. */
export type ShareCardWeekState = 'practised' | 'missed' | 'rest' | 'upcoming';

export interface ShareCardWeekDay {
  /** 0 = Monday ... 6 = Sunday for the calendar week containing the Proof Day. */
  dayIndex: number;
  state: ShareCardWeekState;
}

/** One day of the daily Elo strip: signed rating change for scored proof days. */
export type EloWeekState = 'rated' | 'flat' | 'today' | 'missed' | 'rest' | 'upcoming';

export interface EloWeekDay {
  /** 0 = Monday ... 6 = Sunday for the calendar week. */
  dayIndex: number;
  state: EloWeekState;
  /** Raw Elo delta for this day (null when no rated proof landed that day). */
  delta: number | null;
  /** True for the proof/today cell highlighted in marigold. */
  today?: boolean;
}

/** Skill Elo summary on Proof Cards: rating, today's change and the Mon to Sun deltas. */
export interface EloCardSummary {
  rating: number;
  todayDelta: number | null;
  week: EloWeekDay[];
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
  /** Mon to Sun statuses for the Proof Day's week, when available. */
  week?: ShareCardWeekDay[];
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

export interface ReceiptTracker {
  streak: StreakSummary;
  seasonDay: number;
  seasonTotal: number;
  /** Notebook entry created/updated by this proof, if any. */
  notebook: { title: string; status: NotebookStatus } | null;
}

export interface ReceiptResponse {
  proof: ProofSummary;
  /** null when needs_witness or rejected (no score feedback). */
  feedback: ReceiptFeedback | null;
  /** Server-picked best verified quote for the Marked Card (null when none). */
  quote: string | null;
  tracker: ReceiptTracker;
  share: {
    /** 2–3 validated verbatim quote candidates. Empty for typed-only proofs. */
    candidates: string[];
    /** Existing card for this proof, if one was already created. */
    card: ShareCardResponse | null;
  };
  /** Skill this proof belongs to (check-in skill snapshot). */
  skillName?: string | null;
  /** Optional practice photo for this proof's card (signed URL). */
  practicePhotoUrl?: string | null;
  /** What the learner wrote they worked on at check-in. */
  checkinNote?: string | null;
  /** Mon to Sun statuses for the Proof Day's week on this skill. */
  week?: ShareCardWeekDay[];
  /** Elo rating + daily changes for the Proof Day's week. */
  elo?: EloCardSummary | null;
  next: { todayPath: string; shareCardPath?: string };
}

/* ------------------------------------------------------------------ */
/* Witness, cheer, audio, share card                                    */
/* ------------------------------------------------------------------ */

export type WitnessRequest =
  | { action: 'vouch' }
  | { action: 'flag'; reason: FlagReason };

export interface WitnessResponse {
  ok: true;
  proofId: string;
  action: 'vouch' | 'flag';
  /** Status after the action. */
  proofStatus: ProofStatus;
  /** True when a flag crossed the void threshold (or a vouch scored the proof). */
  resolved: boolean;
  flagCount: number;
  voidThreshold: number;
}

export interface CheerResponse {
  ok: true;
  proofId: string;
  cheerCount: number;
  cheeredByMe: boolean;
}

export interface AudioUrlRequest {
  kind: 'proof' | 'answer';
}

export interface AudioUrlResponse {
  url: string;
  expiresInSeconds: number;
}

export interface ShareCardRequest {
  quote: string;
  /** True when the quote is the user's own line (moderated). */
  custom?: boolean;
  skillVisible: boolean;
}

/**
 * Input for the canonical share copy text (lib/domain/shareCard.ts).
 * `skillName: null` hides the skill line; `beat: null` omits the Beat line
 * (Baseline and Rescue cards). Bonus proofs never create a card.
 */
export interface ShareCardTextInput {
  issueNo: number;
  event: EventType;
  proofScore: number;
  capped: boolean;
  isRescue: boolean;
  isBaseline: boolean;
  skillName: string | null;
  streak: number;
  grid: ProofGrid;
  /** Uncertain checks render as ❔ in the emoji grid (value still counts as 1). */
  uncertain?: UncertainFlags | null;
  quote: string;
  beat: { k: number; of: number } | null;
  url: string;
}

/** Public landing payload for /share/[cardId]. No audio, transcript, email or IDs. */
export interface ShareCardData {
  cardId: string;
  issueNo: number;
  proofDate: string;
  event: EventType;
  proofScore: number;
  capped: boolean;
  isRescue: boolean;
  grid: ProofGrid;
  uncertain?: UncertainFlags | null;
  streak: number;
  quote: string;
  sharerName: string;
  skillName: string | null;
  beat: { k: number; of: number } | null;
  /** Mon to Sun statuses for the Proof Day's week, when available. */
  week?: ShareCardWeekDay[];
  /** Elo rating + daily changes for the Proof Day's week, when available. */
  elo?: EloCardSummary | null;
  /** P0: always null (painted placeholder shown). Opt-in real photo later. */
  practicePhotoUrl: string | null;
  /** Reading context, present ONLY when the author opted in (`shareReadingPublic`). */
  reading?: SharedReadingContext | null;
  createdAt: string;
}

/** Reading context optionally shown on Proof Cards / check-in context (privacy gated). */
export interface SharedReadingContext {
  title: string;
  authors: string[];
  progressPct: number | null;
}

/* ------------------------------------------------------------------ */
/* Crew overview: boards, league, streak, feed                          */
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
  /** Today's full ranked proofs only, sorted by Proof Score (ties Explain → Evidence). */
  ranked: DailyBoardEntry[];
  dailyChampIds: string[];
  /** First full proof today or still unplaced ("Baseline today" / "Baseline pending"). */
  baselineToday: (BoardMemberBase & { proofScore: number | null; grid: ProofGrid | null; isBaselineToday: boolean })[];
  /** No proof submitted yet today. */
  pending: BoardMemberBase[];
  /** Planned rest today. */
  rest: BoardMemberBase[];
  /** Rescue proofs today (feed only, not ranked). */
  rescues: (BoardMemberBase & { proofScore: number | null; grid: ProofGrid | null })[];
}

export type LeagueMemberStatus = 'unplaced' | 'baseline_set' | 'ranked';

export interface LeagueRow {
  userId: string;
  displayName: string;
  avatarColor: AvatarColor;
  skillName: string | null;
  isMe: boolean;
  /** 1..n for eligible members (shared rank on ties); null when not eligible. */
  rank: number | null;
  eligible: boolean;
  status: LeagueMemberStatus;
  /** League Score 0–100 rounded to 1 decimal; null until eligible. */
  leagueScore: number | null;
  /** 0–1 indexes; null until they have the required proofs. */
  growthIndex: number | null;
  quality: number | null;
  consistency: number | null;
  anchor: number | null;
  /** Weighted points that sum to leagueScore: 100 × weight × index. */
  points: { growth: number; quality: number; consistency: number } | null;
  proofsCounted: number;
  mostImproved: boolean;
}

export interface SeasonLeague {
  seasonNo: number;
  asOfProofDate: string;
  closed: boolean;
  /** Eligible rows sorted by rank, then ineligible members. */
  rows: LeagueRow[];
  mostImprovedUserIds: string[];
  explainer: {
    formula: string;
    weights: { growth: 5; quality: 55; consistency: 40 };
    anchorRule: string;
    eligibility: string;
  };
}

export interface CrewStreakSummary {
  current: number;
  todaySubmitted: number;
  /** ceil(0.6 × todayScheduled), min 1; 0 when nobody is scheduled (neutral). */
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
  /** Signed URL of the optional practice photo on this proof's check-in; null when none. */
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
  /** Legacy compatibility field. Always false; Crew updates stay visible before posting. */
  feedLocked: boolean;
  /** Always present for a valid Crew (possibly empty). */
  feed: FeedItem[] | null;
  /** Today's practice logs not already represented by a feed proof (newest first). */
  practiceFeed: PracticeFeedItem[] | null;
}

/* ------------------------------------------------------------------ */
/* Skill overview (tracker)                                             */
/* ------------------------------------------------------------------ */

export interface SkillStats {
  /** Season Proof Quality (mean Proof Score incl. Baseline + Rescue at cap); null when none. */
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
  /** A practice log exists for the day but no proof was recorded (e.g. extra practice). */
  | 'logged';

export interface PracticeLogEntry {
  proofId: string | null;
  proofDate: string;
  issueNo: number;
  event: EventType;
  dayStatus: PracticeLogStatus;
  loggedMinutes: number | null;
  /** What the learner wrote they worked on at check-in. */
  note?: string | null;
  /** Optional practice photo (signed URL). */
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
  /** 0 = Sunday … 6 = Saturday */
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
  /** Last 7 Proof Days of minutes for this skill (oldest first) — mini bar chart. */
  weekly?: SkillWeeklySummary;
  practiceLog: PracticeLogEntry[];
  notebook: NotebookEntry[];
  twoMinPlan: TwoMinPlan;
  /** Elo-style rating + global rank for this skill; absent/null until the rating API is live. */
  elo?: SkillElo | null;
}

/* ------------------------------------------------------------------ */
/* Activities, call reminders + contact consent (phone-first expansion) */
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
  /** [] for an individual skill activity; every active Crew member for a group activity. */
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

/** Alias kept for callers that name the respond response explicitly. */
export type ActivityRespondResponse = ActivityMutationResponse;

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

/** POST /api/cron/activity-calls → counts only; never phone numbers or tokens. */
export interface ActivityCallCronResponse {
  /** True only when SARVAM_VOICE_CALLS_ENABLED === '1'. When false the job never dials. */
  callsEnabled: boolean;
  /** Scheduled skill activities newly materialized for today (IST). */
  materialized: number;
  /** Pending call jobs ensured (created/rescheduled). */
  scheduled: number;
  /** Calls accepted by the provider this run. */
  dialed: number;
  /** Jobs skipped (stale / not eligible / outside window). */
  skipped: number;
  /** Jobs whose provider call attempt failed. */
  failures: number;
}

/** POST /api/webhooks/sarvam/outbound → acknowledged outcome (never echoes payloads). */
export interface SarvamOutboundWebhookResponse {
  ok: true;
  processed: boolean;
}

/* ------------------------------------------------------------------ */
/* Reading inside the Reading skill (phone-first expansion)             */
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

/** GET /api/books/search?q= → normalized Open Library results (cached in book_cache). */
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
  /** Crew reads visibility (default true; opt-out). */
  shareReading: boolean;
  /** Public Proof Card reading context opt-in (default false). */
  shareReadingPublic: boolean;
  recommendations: ReadingRecommendation[];
}

export interface CrewReadingMember {
  displayName: string;
  avatarColor: AvatarColor;
  isMe: boolean;
  current: {
    title: string;
    authors: string[];
    coverUrl: string | null;
    progressPct: number | null;
  } | null;
  pagesPerDay7d: number;
  finishedCount: number;
  finishedBooks: Array<{
    title: string;
    authors: string[];
    rating: number | null;
    note: string | null;
  }>;
}

export interface CrewReadingResponse {
  members: CrewReadingMember[];
}

export interface CreateReadingEntryRequest {
  skillId: string;
  bookId?: string;
  manual?: {
    title: string;
    authors?: string[];
    totalPages?: number;
  };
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
/* Reminders, account, events, health                                   */
/* ------------------------------------------------------------------ */

export interface DeleteAccountRequest {
  confirmation: 'DELETE';
}

export interface DeleteAccountResponse {
  ok: true;
}

export type AnalyticsEventName =
  | 'auth_completed'
  | 'crew_created'
  | 'crew_joined'
  | 'onboarding_step_completed'
  | 'ladder_generated'
  | 'if_then_saved'
  | 'reminder_banner_shown'
  | 'reminder_ics_downloaded'
  | 'checkin_started'
  | 'rescue_offered'
  | 'rescue_started'
  | 'recording_submitted'
  | 'proof_uploaded'
  | 'transcript_ready'
  | 'phase_a_completed'
  | 'followup_asked'
  | 'followup_answered'
  | 'prism_gate'
  | 'proof_scored'
  | 'needs_witness'
  | 'vouched'
  | 'flag_raised'
  | 'proof_void'
  | 'card_generated'
  | 'card_shared'
  | 'share_link_opened'
  | 'feed_opened'
  | 'cheer_sent'
  | 'u_turn_used'
  | 'comeback_badge'
  | 'season_closed'
  | 'account_deleted';

export interface AnalyticsEventRequest {
  name: AnalyticsEventName;
  props?: Record<string, string | number | boolean | null>;
}

export interface AnalyticsEventResponse {
  ok: true;
}

export interface HealthResponse {
  ok: boolean;
  db: 'ok' | 'unconfigured' | 'error';
  version: string;
  time: string;
  services: {
    sarvamConfigured: boolean;
    supabaseConfigured: boolean;
  };
}

export interface RetentionResponse {
  deletedObjects: number;
  purgedRows: number;
}
