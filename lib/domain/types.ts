// Shared domain vocabulary for Elo. Pure types and constants only — no I/O, no env.
// Mechanics come from research/reference/product-spec.md §6; user-facing labels follow design/ui-plan.md.

export const EVENTS = ['teach_it', 'tricky_bit', 'from_memory', 'remix', 'before_after'] as const;
export type EventType = (typeof EVENTS)[number];

export const EVENT_LABELS: Record<EventType, string> = {
  teach_it: 'Practice update',
  tricky_bit: 'Tricky bit',
  from_memory: 'From memory',
  remix: 'Try it another way',
  before_after: 'Then and now',
};

export const CHECKS = ['evidence', 'explain', 'struggle'] as const;
export type CheckType = (typeof CHECKS)[number];
export type Tier = 0 | 1 | 2;

export const VALID_SCORES = [0, 1.7, 3.3, 5.0, 6.7, 8.3, 10.0] as const;
export type ValidScore = (typeof VALID_SCORES)[number];

export const RESCUE_CAP = 6.0;
export const RESCUE_SCORES = [0, 1.7, 3.3, 5.0, 6.0] as const;

export const PROOF_STATUSES = [
  'draft',
  'uploaded',
  'transcribing',
  'phase_a',
  'awaiting_answer',
  'scoring',
  'scored',
  'needs_witness',
  'rejected',
  'failed',
  'void',
] as const;
export type ProofStatus = (typeof PROOF_STATUSES)[number];

/** Derived server-side from check-in minutes and day type; never accepted from the client as a score authority. */
export type ProofMode = 'full' | 'rescue' | 'bonus';

export const WITNESS_ACTIONS = ['vouch', 'flag'] as const;
export type WitnessAction = (typeof WITNESS_ACTIONS)[number];

export const FLAG_REASONS = ['fake', 'irrelevant', 'unsafe', 'other'] as const;
export type FlagReason = (typeof FLAG_REASONS)[number];

export const OLLIE_LANGUAGES = [
  { code: 'en-IN', label: 'English', nativeName: 'English', script: 'latin' },
  { code: 'hi-IN', label: 'Hindi', nativeName: 'हिन्दी', script: 'devanagari' },
  { code: 'bn-IN', label: 'Bengali', nativeName: 'বাংলা', script: 'bengali' },
  { code: 'gu-IN', label: 'Gujarati', nativeName: 'ગુજરાતી', script: 'gujarati' },
  { code: 'kn-IN', label: 'Kannada', nativeName: 'ಕನ್ನಡ', script: 'kannada' },
  { code: 'ml-IN', label: 'Malayalam', nativeName: 'മലയാളം', script: 'malayalam' },
  { code: 'mr-IN', label: 'Marathi', nativeName: 'मराठी', script: 'devanagari' },
  { code: 'od-IN', label: 'Odia', nativeName: 'ଓଡ଼ିଆ', script: 'odia' },
  { code: 'pa-IN', label: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', script: 'gurmukhi' },
  { code: 'ta-IN', label: 'Tamil', nativeName: 'தமிழ்', script: 'tamil' },
  { code: 'te-IN', label: 'Telugu', nativeName: 'తెలుగు', script: 'telugu' },
] as const;
export type OllieLang = (typeof OLLIE_LANGUAGES)[number]['code'];
export const OLLIE_LANG_CODES: readonly OllieLang[] = OLLIE_LANGUAGES.map((l) => l.code);
export const DEFAULT_OLLIE_LANG: OllieLang = 'en-IN';
export function isOllieLang(value: unknown): value is OllieLang {
  return typeof value === 'string' && (OLLIE_LANG_CODES as readonly string[]).includes(value);
}

/** 0 = Sunday … 6 = Saturday (JS `Date#getDay()` order; matches `habit_plans.days_of_week`). */
export type DayOfWeek = 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** Default practice plan: Monday–Friday. */
export const DEFAULT_DAYS_OF_WEEK: readonly boolean[] = [false, true, true, true, true, true, false];

// Calendar: one global Issue clock in IST, Issue #1 = 25 Dec 2026, five-day Seasons.
export const TIMEZONE = 'Asia/Kolkata';
export const ISSUE_ONE_DATE = '2026-12-25';
export const SEASON_LENGTH = 5;

// Crew and plan limits.
export const MIN_CREW_MEMBERS = 2;
export const MAX_CREW_MEMBERS = 8;
export const MINUTES_TARGET_MIN = 5;
export const MINUTES_TARGET_MAX = 120;
export const CHECKIN_MINUTES_MIN = 2;
export const CHECKIN_MINUTES_MAX = 240;
export const MIN_PLAN_DAYS = 2;
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 24;
export const CREW_NAME_MIN = 2;
export const CREW_NAME_MAX = 24;
export const CUSTOM_QUOTE_MAX = 80;

// Media and proof-ritual limits.
export const TYPED_PROOF_MIN_WORDS = 20;
export const TYPED_ANSWER_MIN_WORDS = 8;
export const FULL_PROOF_MIN_MS = 10_000;
export const FULL_PROOF_MAX_MS = 28_000;
export const RESCUE_PROOF_MIN_MS = 8_000;
export const RESCUE_PROOF_MAX_MS = 15_000;
export const ANSWER_MIN_MS = 10_000;
export const ANSWER_MAX_MS = 20_000;
export const MAX_PROOF_UPLOADS_PER_DAY = 3;
export const MAX_AUDIO_BYTES = 2 * 1024 * 1024;
export const ALLOWED_AUDIO_MIME = ['audio/webm', 'audio/mp4', 'audio/x-m4a', 'audio/ogg', 'audio/wav'] as const;
export const MIN_TRANSCRIPT_WORDS = 8;
