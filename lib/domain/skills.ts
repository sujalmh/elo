// Shared (client-safe) skill personalisation: painted theme + icon + shelf helpers.
// Pure functions only — no I/O, no env.

import type { SkillIconKey, SkillThemeKey } from '@/lib/contracts';

export interface SkillVisual {
  themeKey: SkillThemeKey;
  icon: SkillIconKey;
  /** Painted tile background (matches globals.css tokens). */
  bg: string;
  /** Soft paper tint for cards on cream. */
  soft: string;
  /** Type/icon colour that passes contrast on `bg`. */
  ink: string;
  /** Highlight colour. */
  accent: string;
}

const VISUALS: Record<SkillThemeKey, Omit<SkillVisual, 'icon'>> = {
  marigold: { themeKey: 'marigold', bg: '#F6A723', soft: '#FFE9BE', ink: '#1B1A2F', accent: '#E4472B' },
  indigo: { themeKey: 'indigo', bg: '#1E2A78', soft: '#DDE2F6', ink: '#FBF1DE', accent: '#FFC64B' },
  vermilion: { themeKey: 'vermilion', bg: '#E4472B', soft: '#FBDCD3', ink: '#FBF1DE', accent: '#FFC64B' },
  leaf: { themeKey: 'leaf', bg: '#1E7A52', soft: '#D5EBDD', ink: '#FBF1DE', accent: '#FFC64B' },
  sky: { themeKey: 'sky', bg: '#2F6F9F', soft: '#D7E7F3', ink: '#FBF1DE', accent: '#FFC64B' },
  rose: { themeKey: 'rose', bg: '#B34262', soft: '#F4D8E0', ink: '#FBF1DE', accent: '#FFC64B' },
};

interface Preset {
  keywords: readonly string[];
  icon: SkillIconKey;
  themeKey: SkillThemeKey;
}

const PRESETS: readonly Preset[] = [
  { keywords: ['guitar', 'ukulele', 'bass'], icon: 'guitar', themeKey: 'marigold' },
  { keywords: ['music', 'sing', 'singing', 'vocal', 'piano', 'keyboard', 'drum', 'violin', 'flute', 'sitar', 'harmonica'], icon: 'music', themeKey: 'marigold' },
  { keywords: ['python', 'code', 'coding', 'programming', 'javascript', 'typescript', 'react', 'rust', 'java', 'web', 'dsa', 'algorithm', 'machine learning', 'ml', 'ai'], icon: 'python', themeKey: 'indigo' },
  { keywords: ['upsc', 'exam', 'study', 'studies', 'history', 'polity', 'geography', 'economics', 'maths', 'math', 'physics', 'chemistry', 'biology', 'gate', 'cat', 'neet', 'jee', 'revision'], icon: 'upsc', themeKey: 'vermilion' },
  { keywords: ['cook', 'cooking', 'baking', 'bake', 'chef', 'recipe', 'kitchen'], icon: 'cooking', themeKey: 'leaf' },
  { keywords: ['fitness', 'gym', 'run', 'running', 'yoga', 'workout', 'cycle', 'cycling', 'swim', 'swimming', 'gym', 'squat', 'stretch'], icon: 'fitness', themeKey: 'sky' },
  { keywords: ['tamil', 'hindi', 'english', 'spanish', 'french', 'german', 'japanese', 'korean', 'language', 'speaking', 'communication', 'vocab', 'grammar'], icon: 'tamil', themeKey: 'rose' },
  { keywords: ['draw', 'drawing', 'sketch', 'sketching', 'art', 'painting', 'paint', 'design', 'calligraphy', 'illustration', 'photography', 'photo'], icon: 'art', themeKey: 'rose' },
  { keywords: ['read', 'reading', 'book', 'books', 'writing', 'write', 'journal', 'essay', 'blog'], icon: 'book', themeKey: 'leaf' },
];

const THEME_ORDER: readonly SkillThemeKey[] = ['marigold', 'indigo', 'vermilion', 'leaf', 'sky', 'rose'];

function hashName(name: string): number {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return hash;
}

function keywordMatches(keyword: string, normalized: string, tokens: readonly string[]): boolean {
  if (keyword.includes(' ')) return normalized.includes(keyword);
  if (keyword.length >= 4) {
    return tokens.some((token) => token === keyword || token.startsWith(keyword) || token.endsWith(keyword));
  }
  return tokens.some((token) => token === keyword);
}

/** Deterministic painted theme + icon for any skill name (presets first, then a stable hash). */
export function skillVisualFor(name: string): SkillVisual {
  const normalized = name.trim().toLowerCase();
  const tokens = normalized.split(/[^a-z0-9+#.]+/).filter(Boolean);
  for (const preset of PRESETS) {
    if (preset.keywords.some((keyword) => keywordMatches(keyword, normalized, tokens))) {
      return { ...VISUALS[preset.themeKey], icon: preset.icon };
    }
  }
  const themeKey = THEME_ORDER[hashName(normalized || 'skill') % THEME_ORDER.length];
  return { ...VISUALS[themeKey], icon: 'custom' };
}

const FREQUENCY_WORD_PATTERN = '(?:daily|everyday|every\\s+day|each\\s+day|weekly)';
const LEADING_FREQUENCY_RE = new RegExp(`^(?:${FREQUENCY_WORD_PATTERN}\\b[\\s,:-]*)+`, 'i');
const TRAILING_FREQUENCY_RE = new RegExp(`(?:[\\s,:-]*\\b${FREQUENCY_WORD_PATTERN})+\\s*$`, 'i');

const PROPER_SKILL_NAMES: Readonly<Record<string, string>> = {
  leetcode: 'LeetCode',
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  github: 'GitHub',
  youtube: 'YouTube',
  excel: 'Excel',
  figma: 'Figma',
  chatgpt: 'ChatGPT',
  upsc: 'UPSC',
  sql: 'SQL',
  html: 'HTML',
  css: 'CSS',
  ai: 'AI',
  ml: 'ML',
  dsa: 'DSA',
  'machine learning': 'Machine Learning',
};

/**
 * Clean a learner-spoken skill title for add-skill: collapse whitespace, strip leading/trailing
 * frequency words ("daily workout" -> "Workout") and keep proper nouns/casing.
 */
const SCHEDULE_SUFFIX_RE = /\s+on\s+(?:weekdays?|weekends?)\b.*$/i;

export function stripSkillFrequencyWords(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const original = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!original) return '';
  let clean = original.replace(LEADING_FREQUENCY_RE, '').trim();
  clean = clean.replace(TRAILING_FREQUENCY_RE, '').trim();
  clean = clean.replace(SCHEDULE_SUFFIX_RE, '').trim();
  return clean.replace(/^[\s,:-]+|[\s,:-]+$/g, '').trim();
}

export function cleanSkillName(raw: unknown): string {
  let clean = stripSkillFrequencyWords(raw);
  if (!clean) return '';
  clean = clean.slice(0, 60);
  const proper = PROPER_SKILL_NAMES[clean.toLowerCase()];
  if (proper) return proper;
  if (/[A-Z]/.test(clean.slice(1))) return clean;
  return clean.replace(/^[a-z]/, (letter) => letter.toUpperCase());
}

/** Case/punctuation/frequency-insensitive key for duplicate skill matching. */
export function skillNameMatchKey(raw: unknown): string {
  const clean = cleanSkillName(raw)
    .toLowerCase()
    .replace(/\b(?:daily|everyday|every\s+day|each\s+day|weekly)\b/gi, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  return clean;
}

export function skillTheme(themeKey: SkillThemeKey): Omit<SkillVisual, 'icon'> {
  return VISUALS[themeKey] ?? VISUALS.marigold;
}

/** Starter skill quick replies used across onboarding and Ollie chat. */
export const STARTER_SKILL_NAMES = ['Guitar', 'Python', 'UPSC', 'Cooking', 'Fitness', 'Tamil'] as const;

/** Union of weekday schedules from several plans (a day is scheduled if any skill is). */
export function unionDaysOfWeek(plans: ReadonlyArray<{ daysOfWeek: boolean[] }>): boolean[] {
  const out = [false, false, false, false, false, false, false];
  for (const plan of plans) {
    for (let i = 0; i < 7; i += 1) out[i] = out[i] || Boolean(plan.daysOfWeek?.[i]);
  }
  if (!out.some(Boolean)) {
    // Defensive fallback; valid plans always have at least 2 scheduled days.
    return [false, true, true, true, true, true, false];
  }
  return out;
}

/** Compose the user's if-then sentence from builder fields. */
export function composeIfThen(place: string, after: string, minutes: number | string, skill: string): string {
  const p = place.trim();
  const a = after.trim();
  const mins = String(minutes).trim() || '20';
  const where = p ? `at ${p}` : 'down';
  const when = a ? ` ${a}` : '';
  const skillText = skill.trim() || 'my skill';
  return `If I sit ${where}${when}, then I will practise ${mins} min ${skillText}.`.slice(0, 200);
}

/** Mon-first day labels matching daysOfWeek index (0 = Sunday). */
export const DAY_TOGGLES: ReadonlyArray<{ index: number; label: string; short: string }> = [
  { index: 1, label: 'Mon', short: 'M' },
  { index: 2, label: 'Tue', short: 'T' },
  { index: 3, label: 'Wed', short: 'W' },
  { index: 4, label: 'Thu', short: 'T' },
  { index: 5, label: 'Fri', short: 'F' },
  { index: 6, label: 'Sat', short: 'S' },
  { index: 0, label: 'Sun', short: 'S' },
];

export const DEFAULT_DAYS_OF_WEEK: readonly boolean[] = [false, true, true, true, true, true, false];
