import type {
  DeclaredLevel,
  EventType,
  OllieSurface,
  OnboardingProposal,
  ProofMode,
} from '../api/contracts';

/**
 * Pure helpers for Ollie conversations on mobile: onboarding proposal normalisation,
 * merging, the local fallback extractor (when /api/ollie/chat is unavailable), copy
 * constants and deterministic fallbacks (daily brief, recorder prompt).
 */

export const MAX_SKILLS = 5;
export const MIN_DAYS = 2;
export const MIN_MINUTES = 5;
export const MAX_MINUTES = 120;

export const OLLIE_ERROR_LINE = "Couldn't answer. Try again.";

export const OLLIE_GREETINGS: Record<OllieSurface, string> = {
  onboarding: "Hi, I'm Ollie. What do you want to learn?",
  coach: "Hi, I'm Ollie.",
  progress: "Hi, I'm Ollie.",
};

export const OLLIE_SUGGESTIONS: Record<OllieSurface, string[]> = {
  onboarding: ['Guitar', 'Python', 'Reading', 'Cooking'],
  coach: ['Log practice', 'Change my practice days', 'Add a skill'],
  progress: ["Hear Ollie's take", 'What should I focus on?', 'How did my week go?'],
};

export const DEFAULT_ONBOARDING_DAYS: boolean[] = [false, true, true, true, true, true, false];
export const DEFAULT_ONBOARDING_PLAN: OnboardingProposal['plan'] = {
  minutesTarget: 20,
  daysOfWeek: DEFAULT_ONBOARDING_DAYS,
  preferredTime: '19:30',
};

const TIME_RE = /^((0[6-9])|(1[0-9])|(2[0-3])):[0-5][0-9]$/;

export function isDeclaredLevel(value: unknown): value is DeclaredLevel {
  return value === 'new' || value === 'some' || value === 'comfortable';
}

export function defaultProposal(): OnboardingProposal {
  return {
    skills: [],
    plan: { ...DEFAULT_ONBOARDING_PLAN, daysOfWeek: [...DEFAULT_ONBOARDING_DAYS] },
  };
}

/** Ensure a plan honours the contract: 5–120 minutes, 7 day flags (>= 2 days), HH:MM. */
export function sanitizeProposalPlan(
  raw: unknown,
  fallback: OnboardingProposal['plan'] = DEFAULT_ONBOARDING_PLAN,
  options: { inheritCues?: boolean } = {},
): OnboardingProposal['plan'] {
  const inheritCues = options.inheritCues !== false;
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
  if (daysOfWeek.filter(Boolean).length < MIN_DAYS) daysOfWeek = [...DEFAULT_ONBOARDING_DAYS];
  const preferredTime =
    typeof data.preferredTime === 'string' && TIME_RE.test(data.preferredTime)
      ? data.preferredTime
      : fallback.preferredTime;
  const plan: OnboardingProposal['plan'] = { minutesTarget, daysOfWeek, preferredTime };
  if (typeof data.cueAfter === 'string' && data.cueAfter.trim() !== '') plan.cueAfter = data.cueAfter.slice(0, 80);
  else if (inheritCues && fallback.cueAfter) plan.cueAfter = fallback.cueAfter;
  if (typeof data.cuePlace === 'string' && data.cuePlace.trim() !== '') plan.cuePlace = data.cuePlace.slice(0, 80);
  else if (inheritCues && fallback.cuePlace) plan.cuePlace = fallback.cuePlace;
  return plan;
}

/** Validate an untrusted proposal payload from /api/ollie/chat. */
export function normalizeProposal(raw: unknown): OnboardingProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  const data = raw as Record<string, unknown>;
  const plan = sanitizeProposalPlan(data.plan);
  const skills: OnboardingProposal['skills'] = [];
  if (Array.isArray(data.skills)) {
    for (const entry of data.skills) {
      if (!entry || typeof entry !== 'object') continue;
      const item = entry as Record<string, unknown>;
      const name = typeof item.name === 'string' ? item.name.trim().slice(0, 60) : '';
      if (name.length < 2) continue;
      if (skills.some((s) => s.name.toLowerCase() === name.toLowerCase())) continue;
      const declaredLevel: DeclaredLevel = isDeclaredLevel(item.declaredLevel) ? item.declaredLevel : 'new';
      const focus =
        typeof item.focus === 'string' && item.focus.trim() !== '' ? item.focus.trim().slice(0, 300) : null;
      skills.push(
        item.plan && typeof item.plan === 'object'
          ? { name, declaredLevel, focus, plan: sanitizeProposalPlan(item.plan, plan, { inheritCues: false }) }
          : { name, declaredLevel, focus },
      );
      if (skills.length >= MAX_SKILLS) break;
    }
  }
  return { skills, plan };
}

/**
 * Merge a server proposal into the current one. The server proposal is cumulative:
 * when it carries skills they win (so removals stick); when it is empty the local
 * skills are kept. Per-skill plans are kept cumulatively: an incoming skill plan wins,
 * otherwise the prior plan for that skill survives, and the shared plan is the fallback.
 */
export function mergeProposal(
  current: OnboardingProposal | null,
  incoming: OnboardingProposal | null,
): OnboardingProposal {
  const base = current ?? defaultProposal();
  if (!incoming) return base;
  const plan = sanitizeProposalPlan(incoming.plan, base.plan, { inheritCues: false });
  if (incoming.skills.length > 0) {
    const priorByName = new Map(base.skills.map((skill) => [skill.name.toLowerCase(), skill]));
    const skills = incoming.skills.slice(0, MAX_SKILLS).map((skill) => {
      const priorPlan = priorByName.get(skill.name.toLowerCase())?.plan;
      const incomingPlan = skill.plan ? sanitizeProposalPlan(skill.plan, plan, { inheritCues: false }) : null;
      const nextPlan = incomingPlan ?? (priorPlan ? sanitizeProposalPlan(priorPlan, plan, { inheritCues: false }) : null);
      return nextPlan ? { ...skill, plan: nextPlan } : skill;
    });
    return { skills, plan };
  }
  return {
    skills: base.skills.map((skill) => {
      const ownPlan = skill.plan ? sanitizeProposalPlan(skill.plan, plan, { inheritCues: false }) : null;
      return ownPlan ? { ...skill, plan: ownPlan } : skill;
    }),
    plan,
  };
}

/* ------------------------------------------------------------------ */
/* Local extraction fallback                                           */
/* ------------------------------------------------------------------ */

const KNOWN_SKILLS: readonly { keys: string[]; name: string }[] = [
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

const TRAILING_FILLERS: readonly RegExp[] = [/\s+please$/, /\s+too$/, /\s+as well$/, /\s+for me$/, /\s+now$/];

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
  if (
    /\b(intermediate|some experience|some|basics|basic|a little|a bit|beginner plus|know a bit|already know)\b/.test(
      lower,
    )
  ) {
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
export function extractProposalLocally(current: OnboardingProposal | null, text: string): LocalExtractionResult {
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
  const plan = sanitizeProposalPlan(base.plan, DEFAULT_ONBOARDING_PLAN);
  const proposal: OnboardingProposal = {
    skills: skills.map((skill) => {
      if (skill.plan) return { ...skill, plan: sanitizeProposalPlan(skill.plan, plan, { inheritCues: false }) };
      return { ...skill, plan: { ...plan, daysOfWeek: [...plan.daysOfWeek] } };
    }),
    plan,
  };

  let reply: string;
  if (added.length === 1) {
    reply = `Added ${added[0]}.`;
  } else if (added.length > 1) {
    const list =
      added.length === 2 ? `${added[0]} and ${added[1]}` : `${added.slice(0, -1).join(', ')} and ${added[added.length - 1]}`;
    reply = `Added ${list}.`;
  } else if (skills.length > 0) {
    reply = `You have ${skills.length === 1 ? skills[0].name : `${skills.length} skills`} on your shelf.`;
  } else {
    reply = "Name a skill, like Guitar or Python.";
  }
  return { proposal, added, reply };
}

/** Suggestions to show after a local fallback turn. */
export function fallbackSuggestions(added: string[], skillCount: number): string[] {
  if (added.length > 0) return [];
  return skillCount === 0 ? ['Guitar', 'Python', 'Reading', 'Cooking'] : [];
}

/* ------------------------------------------------------------------ */
/* Deterministic fallbacks (brief + recorder prompt)                   */
/* ------------------------------------------------------------------ */

export interface BriefFallbackInput {
  firstName: string;
  event: EventType;
  skillName: string;
  cta: string;
  streak: number;
}

/** Deterministic daily line used when GET /api/ollie/brief is unavailable. */
export function buildBriefFallback(input: BriefFallbackInput): string {
  const name = input.firstName.trim() || 'there';
  const skill = input.skillName.trim() || 'your skill';
  const eventLines: Record<EventType, string> = {
    teach_it: `Today is Practice Update for ${skill}.`,
    tricky_bit: `Today is Tricky Bit for ${skill}.`,
    from_memory: `Today is From Memory for ${skill}.`,
    remix: `Today is Try It Another Way for ${skill}.`,
    before_after: `Today is Then and Now for ${skill}.`,
  };
  let ctaLine = 'Log practice when you are ready.';
  switch (input.cta) {
    case 'start':
      ctaLine = 'Log practice when you are ready.';
      break;
    case 'rest':
      ctaLine = 'Rest day.';
      break;
    case 'practice_logged':
    case 'see_card':
    case 'see_bonus_receipt':
    case 'waiting_for_crewmate':
    case 'awaiting_answer':
      ctaLine = 'Your proof is in.';
      break;
    case 'continue_checkin':
      ctaLine = 'Finish your proof.';
      break;
    case 'technical_pending':
      ctaLine = "Couldn't score your proof. Try again.";
      break;
    case 'bonus_in_progress':
      ctaLine = 'Bonus practice is waiting.';
      break;
    case 'retry_rejected':
      ctaLine = 'One clean re-record left today.';
      break;
    default:
      break;
  }
  const streakLine = input.streak > 0 ? ` You're on a ${input.streak}-day streak.` : '';
  return `Hi ${name}. ${eventLines[input.event]}${streakLine} ${ctaLine}`;
}

/** Short line Ollie speaks at the top of the recorder for the day's event. */
export function recorderPromptFor(event: EventType, mode: ProofMode, skillName: string): string {
  const skill = skillName.trim() || 'this skill';
  if (mode === 'bonus') return `Bonus proof for ${skill}.`;
  if (mode === 'rescue') return `A short rescue proof for ${skill}.`;
  switch (event) {
    case 'teach_it':
      return `Practice update for ${skill}.`;
    case 'tricky_bit':
      return `Tricky bit for ${skill}.`;
    case 'from_memory':
      return `From Memory for ${skill}.`;
    case 'remix':
      return `Try It Another Way for ${skill}.`;
    case 'before_after':
      return `Then and Now for ${skill}.`;
    default:
      return `Tell me what you practised in ${skill}.`;
  }
}

/* ------------------------------------------------------------------ */
/* Focus ideas (Change-focus sheet: Ask Ollie for ideas)                */
/* ------------------------------------------------------------------ */

const FOCUS_META_PREFIX =
  /^(here are|here's|sure|absolutely|great|of course|try these|three ideas|focus ideas|ideas|some ideas|a few ideas)\b/i;
/** Phrases that echo the current focus or ladder instead of proposing a fresh idea. */
const FOCUS_META_BAN =
  /\b(current focus|just like your|like your current|your ladder|from your ladder|existing focus|as you already|same as your)\b/i;

function cleanFocusIdea(raw: string): string {
  return String(raw ?? '')
    .replace(/\r/g, '')
    .replace(/^[\s>*-]+/, '')
    .replace(/^\d+\s*[.)]\s*/, '')
    .replace(/^(?:idea|focus)\s*\d*\s*[:\-–]\s*/i, '')
    .replace(/^["“]|["”]$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function acceptFocusIdea(raw: string, maxLen: number): string {
  const idea = cleanFocusIdea(raw);
  if (!idea || idea.length < 3 || idea.length > maxLen) return '';
  if (/[:：?]$/.test(idea)) return '';
  if (FOCUS_META_PREFIX.test(idea)) return '';
  if (FOCUS_META_BAN.test(idea)) return '';
  return idea;
}

const FOCUS_STOP_WORDS = new Set([
  'a', 'an', 'the', 'to', 'and', 'or', 'of', 'on', 'in', 'for', 'my', 'your', 'with', 'at', 'by',
  'one', 'it', 'that', 'this', 'then', 'just', 'like', 'can', 'do', 'up',
]);

function focusTokens(idea: string): Set<string> {
  return new Set(
    cleanFocusIdea(idea)
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((token) => token.length > 1 && !FOCUS_STOP_WORDS.has(token)),
  );
}

/** True when two focus statements share most of their meaningful words (paraphrases). */
function focusTooSimilar(a: string, b: string): boolean {
  const ta = focusTokens(a);
  const tb = focusTokens(b);
  if (ta.size === 0 || tb.size === 0) return false;
  let shared = 0;
  for (const token of ta) {
    if (tb.has(token)) shared += 1;
  }
  return shared / Math.min(ta.size, tb.size) >= 0.6;
}

/**
 * Coach-chat prompt for "Ask Ollie for ideas": asks for three genuinely different, short,
 * personal focus statements — explicitly not the current focus and not ladder can-dos.
 */
export function focusIdeasPrompt(skillName: string): string {
  const skill = skillName.trim() || 'this skill';
  return [
    `Give me 3 genuinely different focus ideas for ${skill} that I can practise this week.`,
    'Each idea must be a fresh, specific, personal action written as a short imperative I could say out loud, 3 to 9 words, 70 characters or fewer.',
    'Vary the angle across the three: for example one small concrete skill moment, one playful or creative variation, and one share-or-perform challenge.',
    'Do not repeat, quote or paraphrase my current focus, and do not copy can-do statements from my ladder.',
    'Never write phrases like "just like your current focus".',
    'Reply with exactly 3 numbered lines (1. 2. 3.) and nothing else.',
  ].join(' ');
}

/**
 * Rotate ladder can-dos so repeated "Ask Ollie for ideas" taps surface a fresh spread.
 * Pure: returns a new array, normalises negative/fractional offsets, and leaves the input untouched.
 */
export function rotatedFocusCanDos(canDos: string[], offset: number): string[] {
  const items = Array.isArray(canDos) ? [...canDos] : [];
  if (items.length <= 1) return items;
  const step = Number.isFinite(offset) ? Math.trunc(offset) : 0;
  const shift = ((step % items.length) + items.length) % items.length;
  if (shift === 0) return items;
  return [...items.slice(shift), ...items.slice(0, shift)];
}

/**
 * Turns an Ollie chat reply + suggestions into up to 3 varied, tappable focus ideas.
 * Numbered/bulleted lines in the reply win; otherwise short suggestions; if Ollie is
 * unavailable or terse, spreads picks across the ladder. Ideas that echo `currentFocus`
 * or duplicate each other are dropped so the three choices feel genuinely different.
 */
export function extractFocusIdeas(
  reply: string | null | undefined,
  suggestions: string[] | null | undefined,
  ladderCanDos: string[],
  currentFocus?: string | null,
): string[] {
  const out: string[] = [];
  const focus = typeof currentFocus === 'string' ? currentFocus.trim() : '';
  /* Ideas shown as tappable chips must stay short: a run-on paragraph or a multi-sentence
     answer is split into sentences and each piece is only kept when it reads like one idea. */
  const MAX_IDEA_WORDS = 13;
  const MAX_IDEA_CHARS = 92;
  const push = (raw: string, opts: { maxLen?: number; short?: boolean } = {}) => {
    const idea = acceptFocusIdea(raw, opts.maxLen ?? 300);
    if (!idea) return;
    if (opts.short) {
      if (idea.length > MAX_IDEA_CHARS) return;
      if (idea.split(/\s+/).filter(Boolean).length > MAX_IDEA_WORDS) return;
      if (splitIdeaSentences(idea).length > 1) return;
    }
    if (focus && focusTooSimilar(idea, focus)) return;
    if (out.some((existing) => focusTooSimilar(idea, existing))) return;
    const key = idea.toLowerCase().replace(/[.!?]+$/, '');
    if (!key || out.some((existing) => existing.toLowerCase().replace(/[.!?]+$/, '') === key)) return;
    out.push(idea);
  };

  const text = String(reply ?? '').replace(/\r/g, '');
  const parts: string[] = [];
  for (const line of text.split(/\n+/)) {
    for (const chunk of line.split(/\s+(?=(?:\d+[.)])\s+)/)) {
      for (const sentence of splitIdeaSentences(chunk)) parts.push(sentence);
    }
  }
  const explicit = parts.filter((part) => /^\s*(?:[-*•]|\d+[.)])\s+/.test(part));
  for (const part of [...explicit, ...parts]) {
    if (out.length >= 3) break;
    push(part, { short: true });
  }
  if (out.length < 3 && Array.isArray(suggestions)) {
    for (const suggestion of suggestions) {
      if (out.length >= 3) break;
      push(suggestion, { short: true });
    }
  }
  if (out.length < 3) {
    const ladder = Array.from(
      new Set((Array.isArray(ladderCanDos) ? ladderCanDos : []).map(cleanFocusIdea).filter(Boolean)),
    );
    const fresh = focus ? ladder.filter((item) => !focusTooSimilar(item, focus)) : ladder;
    const spread =
      fresh.length <= 3
        ? fresh
        : [fresh[0], fresh[Math.floor(fresh.length / 2)], fresh[fresh.length - 1]];
    for (const item of [...spread, ...fresh, ...ladder]) {
      if (out.length >= 3) break;
      push(item);
    }
  }
  return out.slice(0, 3);
}

/** Splits a reply line into sentences (no lookbehind: Hermes-safe manual scan). */
function splitIdeaSentences(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    cur += ch;
    if (ch === '.' || ch === '!' || ch === '?') {
      const next = line[i + 1];
      if (next === undefined || /\s/.test(next)) {
        if (cur.trim()) out.push(cur.trim());
        cur = '';
      }
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Slightly warmer copy for a chat error, keeping rate-limit guidance from the server. */
export function ollieErrorReply(message?: string | null): string {
  const clean = (message ?? '').trim();
  if (/today[’']?s .*limit|daily limit|try again tomorrow/i.test(clean)) return clean;
  if (/too many|rate/i.test(clean)) return 'Too many requests. Try again shortly.';
  if (/credits|unavailable/i.test(clean)) return 'Voice unavailable. Try again or type.';
  return clean.length > 0 && clean.length <= 160 ? clean : OLLIE_ERROR_LINE;
}
