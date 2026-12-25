import type { DeclaredLevel, OnboardingProposal } from '@/lib/contracts';

/**
 * Pure helpers for conversational onboarding: proposal normalisation, merging,
 * and the local fallback that extracts skills from plain text when
 * `/api/ollie/chat` is unavailable (or in preview mode).
 */

export const MIN_DAYS = 2;
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 120;
export const MAX_SKILLS = 5;
export const DEFAULT_ONBOARDING_DAYS: boolean[] = [false, true, true, true, true, true, false];
export const DEFAULT_ONBOARDING_PLAN: OnboardingProposal['plan'] = {
  minutesTarget: 20,
  daysOfWeek: DEFAULT_ONBOARDING_DAYS,
  preferredTime: '19:30',
};

export const QUICK_SKILLS: readonly string[] = ['Guitar', 'Python', 'Reading', 'Cooking', 'UPSC', 'Fitness', 'Tamil'];

const TIME_RE = /^((0[6-9])|(1[0-9])|(2[0-3])):[0-5][0-9]$/;

export const LEVEL_SHORT: Record<DeclaredLevel, string> = {
  new: 'New',
  some: 'Some experience',
  comfortable: 'Comfortable',
};

export function isDeclaredLevel(value: unknown): value is DeclaredLevel {
  return value === 'new' || value === 'some' || value === 'comfortable';
}

export function defaultProposal(): OnboardingProposal {
  return {
    skills: [],
    plan: { ...DEFAULT_ONBOARDING_PLAN, daysOfWeek: [...DEFAULT_ONBOARDING_DAYS] },
  };
}

/** Ensure the plan honours the contract: 5–120 minutes, 7 day flags, HH:MM. */
export function sanitizePlan(
  raw: unknown,
  fallback: OnboardingProposal['plan'] = DEFAULT_ONBOARDING_PLAN,
): OnboardingProposal['plan'] {
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawMinutes = typeof data.minutesTarget === 'number' ? data.minutesTarget : Number.NaN;
  const minutesTarget =
    Number.isFinite(rawMinutes) && rawMinutes >= MIN_MINUTES && rawMinutes <= MAX_MINUTES
      ? Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, Math.round(rawMinutes / 5) * 5))
      : fallback.minutesTarget;
  let daysOfWeek =
    Array.isArray(data.daysOfWeek) && data.daysOfWeek.length === 7
      ? data.daysOfWeek.map(Boolean)
      : [...fallback.daysOfWeek];
  // The server requires at least 2 practice days; fall back to the default Mon–Fri.
  if (daysOfWeek.filter(Boolean).length < MIN_DAYS) daysOfWeek = [...DEFAULT_ONBOARDING_DAYS];
  const preferredTime =
    typeof data.preferredTime === 'string' && TIME_RE.test(data.preferredTime)
      ? data.preferredTime
      : fallback.preferredTime;
  const plan: OnboardingProposal['plan'] = { minutesTarget, daysOfWeek, preferredTime };
  if (typeof data.cueAfter === 'string' && data.cueAfter.trim() !== '') plan.cueAfter = data.cueAfter.slice(0, 80);
  else if (fallback.cueAfter) plan.cueAfter = fallback.cueAfter;
  if (typeof data.cuePlace === 'string' && data.cuePlace.trim() !== '') plan.cuePlace = data.cuePlace.slice(0, 80);
  else if (fallback.cuePlace) plan.cuePlace = fallback.cuePlace;
  return plan;
}

/** Validate an untrusted proposal payload (API response or saved draft). */
export function normalizeProposal(raw: unknown): OnboardingProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const skills: OnboardingProposal['skills'] = [];
  if (Array.isArray(data.skills)) {
    for (const entry of data.skills) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 60) : '';
      if (name.length < 2) continue;
      if (skills.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue;
      const declaredLevel: DeclaredLevel = isDeclaredLevel(item.declaredLevel) ? item.declaredLevel : 'new';
      const focus = typeof item.focus === 'string' && item.focus.trim() !== '' ? item.focus.trim().slice(0, 300) : null;
      skills.push({ name, declaredLevel, focus });
      if (skills.length >= MAX_SKILLS) break;
    }
  }
  return { skills, plan: sanitizePlan(data.plan) };
}

/**
 * Merge a server proposal into the current one. The server proposal is
 * cumulative: when it carries skills they win (so removals stick); when it is
 * empty the local skills are kept. Plans fall back to the current plan.
 */
export function mergeProposal(
  current: OnboardingProposal | null,
  incoming: OnboardingProposal | null,
): OnboardingProposal {
  const base = current ?? defaultProposal();
  if (!incoming) return base;
  const plan = sanitizePlan(incoming.plan, base.plan);
  if (incoming.skills.length > 0) {
    return { skills: incoming.skills.slice(0, MAX_SKILLS), plan };
  }
  return { skills: base.skills, plan };
}

/* ------------------------------------------------------------------ */
/* Local extraction fallback                                            */
/* ------------------------------------------------------------------ */

const KNOWN_SKILLS: ReadonlyArray<{ keys: string[]; name: string }> = [
  { keys: ['guitar', 'ukulele', 'bass guitar'], name: 'Guitar' },
  { keys: ['python'], name: 'Python' },
  { keys: ['reading', 'read books', 'book reading', 'books'], name: 'Reading' },
  { keys: ['cooking', 'cook', 'baking', 'bake'], name: 'Cooking' },
  { keys: ['upsc'], name: 'UPSC' },
  { keys: ['fitness', 'gym', 'workout', 'yoga', 'running'], name: 'Fitness' },
  { keys: ['tamil'], name: 'Tamil' },
  { keys: ['spanish'], name: 'Spanish' },
  { keys: ['hindi'], name: 'Hindi' },
  { keys: ['english'], name: 'English' },
  { keys: ['drawing', 'sketching', 'painting'], name: 'Drawing' },
  { keys: ['singing', 'music', 'piano'], name: 'Music' },
];

const LEADING_FILLERS: readonly string[] = [
  'i would like to',
  "i'd like to",
  'i want to get better at',
  'i want to learn',
  'i want to practise',
  'i want to practice',
  'i really want to',
  'i want to',
  'i wanna',
  "i'm learning",
  'i am learning',
  "i'm practising",
  "i'm practicing",
  'help me get better at',
  'help me learn',
  'help me practise',
  'help me practice',
  'help me with',
  'help me',
  'teach me',
  'get better at',
  'get good at',
  'improve at',
  'improve my',
  'learn how to',
  'learn to',
  'learning',
  'learn',
  'practise',
  'practice',
  'practising',
  'practicing',
  'studying',
  'study',
  'working on',
  'work on',
  'starting',
  'start',
  'adding',
  'add',
  'also',
  'please',
  'to',
  'and',
  'my',
  'some',
  'the',
  'a',
];

const TRAILING_FILLERS: readonly RegExp[] = [
  /\s+please$/,
  /\s+too$/,
  /\s+as well$/,
  /\s+for me$/,
  /\s+now$/,
];

const IGNORED_SKILLS: ReadonlySet<string> = new Set([
  'another',
  'another skill',
  'more',
  'nothing',
  'nothing else',
  'done',
  "that's all",
  'thats all',
  'that is all',
  'no',
  'none',
  'nope',
  'ok',
  'okay',
  'thanks',
  'thank you',
  'all',
  'finished',
  'start',
  'start practising',
  'start practicing',
  'it',
  'that',
  'this',
  'something',
  'anything',
  'stuff',
  'things',
  'better',
  'skill',
  'skills',
  'a lot',
]);

function cleanChunk(raw: string): string {
  let value = raw
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[.!?;:"()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!value) return '';
  let changed = true;
  let guard = 0;
  while (changed && guard < 10 && value) {
    changed = false;
    guard += 1;
    for (const filler of LEADING_FILLERS) {
      if (value === filler) {
        value = '';
        changed = true;
        break;
      }
      if (value.startsWith(`${filler} `)) {
        value = value.slice(filler.length + 1).trim();
        changed = true;
        break;
      }
    }
  }
  for (const pattern of TRAILING_FILLERS) {
    value = value.replace(pattern, '').trim();
  }
  return value.trim();
}

function matchKnown(chunk: string): string | null {
  for (const known of KNOWN_SKILLS) {
    for (const key of known.keys) {
      const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|\\s)${escaped}(\\s|$)`, 'i').test(chunk)) return known.name;
    }
  }
  return null;
}

function prettifySkill(chunk: string): string {
  const trimmed = chunk.trim();
  if (!trimmed) return '';
  return (trimmed.charAt(0).toUpperCase() + trimmed.slice(1)).slice(0, 60);
}

/** Detect a declared level from free text; defaults to 'new'. */
export function detectLevelFromText(text: string): DeclaredLevel {
  const lower = text.toLowerCase();
  if (/\b(advanced|experienced|comfortable|expert|fluent|proficient|professional)\b/.test(lower)) {
    return 'comfortable';
  }
  if (/\b(intermediate|some experience|some|basics|basic|a little|a bit|beginner plus|know a bit|already know)\b/.test(lower)) {
    return 'some';
  }
  return 'new';
}

/** Extract up to 5 skill names from free text (known names get canonical spelling). */
export function extractSkillsFromText(text: string): OnboardingProposal['skills'] {
  const declaredLevel = detectLevelFromText(text);
  const parts = text
    .split(/\s*(?:,|;|\n|\/|\band\b|&|\+|\balso\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);

  const found: OnboardingProposal['skills'] = [];
  const consider = (candidate: string) => {
    const name = candidate.trim();
    if (name.length < 2 || name.length > 60) return;
    if (IGNORED_SKILLS.has(name.toLowerCase())) return;
    if (found.some((s) => s.name.toLowerCase() === name.toLowerCase())) return;
    if (found.length >= MAX_SKILLS) return;
    found.push({ name, declaredLevel, focus: null });
  };

  for (const part of parts) {
    const cleaned = cleanChunk(part);
    if (!cleaned) continue;
    const known = matchKnown(cleaned);
    if (known) {
      consider(known);
      continue;
    }
    // Unknown skill: keep short, sensible phrases only.
    if (cleaned.split(' ').length > 5) continue;
    consider(prettifySkill(cleaned));
    if (found.length >= MAX_SKILLS) break;
  }
  return found;
}

export interface LocalExtractionResult {
  proposal: OnboardingProposal;
  added: string[];
  reply: string;
}

/** Merge locally extracted skills into the proposal and craft Ollie's fallback reply. */
export function extractProposalLocally(
  current: OnboardingProposal | null,
  text: string,
): LocalExtractionResult {
  const base = current ?? defaultProposal();
  const extracted = extractSkillsFromText(text);
  const existing = new Set(base.skills.map((s) => s.name.toLowerCase()));
  const added: string[] = [];
  const skills = [...base.skills];
  for (const skill of extracted) {
    if (existing.has(skill.name.toLowerCase())) continue;
    if (skills.length >= MAX_SKILLS) break;
    existing.add(skill.name.toLowerCase());
    skills.push(skill);
    added.push(skill.name);
  }
  const proposal: OnboardingProposal = {
    skills,
    plan: sanitizePlan(base.plan, DEFAULT_ONBOARDING_PLAN),
  };

  let reply: string;
  if (added.length === 1) {
    reply = `${added[0]} is on your shelf. Add another if you like, or set your days and time below.`;
  } else if (added.length > 1) {
    const list =
      added.length === 2 ? `${added[0]} and ${added[1]}` : `${added.slice(0, -1).join(', ')} and ${added[added.length - 1]}`;
    reply = `Added ${list} to your shelf. Add another if you like, or set your days and time below.`;
  } else if (skills.length > 0) {
    reply = `Your shelf has ${skills.length === 1 ? skills[0].name : `${skills.length} skills`}. Tell me another skill to add, or press Start practising below.`;
  } else {
    reply = "I didn't catch a skill there. Name one or a few, like Guitar, Python or Cooking.";
  }
  return { proposal, added, reply };
}

/** Suggestions to show after a local fallback turn. */
export function fallbackSuggestions(added: string[], skillCount: number): string[] {
  if (added.length > 0) return [];
  return skillCount === 0 ? [...QUICK_SKILLS] : [];
}
