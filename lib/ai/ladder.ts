// Server-only onboarding ladder generator.
//
// DeepSeek-only structured JSON (reasoning_effort "none"), strict schema, max 2 HTTP calls
// (initial + one repair), bounded by the route deadline. Any failure → deterministic template
// ladder (`source:'template'`), so onboarding never breaks. Only real AI ladders are cached;
// deterministic templates are never cached (cheap to rebuild and never stale).

import type { SupabaseClient } from '@supabase/supabase-js';
import type { DeclaredLevel, Ladder, LadderLevel } from '@/lib/contracts';
import type { OllieLang } from '@/lib/domain/types';
import { requireSarvamEnv } from '@/lib/env';
import { callChatJson, ladderModelSpecs, type ChatValidation } from '@/lib/sarvam/client';
import {
  LADDER_SCHEMA,
  LADDER_SCHEMA_NAME,
  LADDER_SYSTEM,
  PROMPTS_VERSION,
} from '@/lib/ai/prompts';
import { hasNativeScript } from '@/lib/ai/validate';

export interface GenerateLadderInput {
  skill: string;
  declaredLevel: DeclaredLevel;
  minutes: number;
  language: OllieLang;
  admin: SupabaseClient;
  userId: string;
  route: string;
  /** Absolute epoch ms deadline for the AI call (shared by onboarding ladder waves). */
  deadlineAt?: number;
  /** Optional explicit per-attempt timeout override (ms). */
  timeoutMs?: number;
}

export const LADDER_TIMEOUT_MS = 12_000;
export const LADDER_DEADLINE_MS = 26_000;
export const LADDER_CACHE_TTL_MS = 30 * 24 * 60 * 60_000;
const MAX_CACHE_ENTRIES = 200;
const ladderCache = new Map<string, { ladder: Ladder; expiresAt: number }>();

function cacheKey(input: Pick<GenerateLadderInput, 'skill' | 'declaredLevel' | 'minutes' | 'language'>): string {
  // v3: invalidates pre-hardening placeholder/legacy entries and keeps DB keys stable across instances.
  return `v3|${input.skill.trim().replace(/\s+/g, ' ').toLowerCase()}|${input.declaredLevel}|${input.minutes}|${input.language}`;
}

function rememberLadder(key: string, ladder: Ladder, nowMs: number = Date.now()): void {
  if (ladderCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = ladderCache.keys().next().value;
    if (typeof oldest === 'string') ladderCache.delete(oldest);
  }
  ladderCache.set(key, { ladder, expiresAt: nowMs + LADDER_CACHE_TTL_MS });
}

function readMemoryLadder(key: string, nowMs: number = Date.now()): Ladder | null {
  const entry = ladderCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= nowMs) {
    ladderCache.delete(key);
    return null;
  }
  return entry.ladder;
}

async function readPersistentLadder(admin: SupabaseClient, key: string): Promise<Ladder | null> {
  try {
    if (typeof (admin as { from?: unknown }).from !== 'function') return null;
    const { data, error } = await admin
      .from('ladder_cache')
      .select('ladder_json, created_at')
      .eq('cache_key', key)
      .maybeSingle();
    if (error) {
      console.error('[ai/ladder] cache read skipped', { code: error.code });
      return null;
    }
    if (!data || typeof data !== 'object') return null;
    const row = data as { ladder_json?: unknown; created_at?: unknown };
    const createdMs = typeof row.created_at === 'string' ? Date.parse(row.created_at) : NaN;
    if (!Number.isFinite(createdMs) || createdMs + LADDER_CACHE_TTL_MS <= Date.now()) return null;
    const ladder = row.ladder_json as Ladder | null;
    if (!ladder || isPlaceholderLadder(ladder)) return null;
    // AI ladders only; template rows should never exist but guard against stale data.
    if (ladder.source !== 'ai') return null;
    try {
      if (typeof (admin as { rpc?: unknown }).rpc === 'function') {
        const touch = await admin.rpc('touch_ladder_cache', { p_cache_key: key, p_now: new Date().toISOString() });
        if (touch.error) console.error('[ai/ladder] cache touch skipped', { code: touch.error.code });
      }
    } catch {
      // best-effort metadata touch only
    }
    return ladder;
  } catch (error) {
    console.error('[ai/ladder] cache read skipped', {
      code: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}

async function writePersistentLadder(admin: SupabaseClient, key: string, ladder: Ladder): Promise<void> {
  try {
    if (typeof (admin as { from?: unknown }).from !== 'function') return;
    const nowIso = new Date().toISOString();
    const { error } = await admin.from('ladder_cache').upsert(
      {
        cache_key: key,
        ladder_json: ladder,
        source: 'ai',
        created_at: nowIso,
        last_used_at: nowIso,
      },
      { onConflict: 'cache_key' },
    );
    if (error) console.error('[ai/ladder] cache write skipped', { code: error.code });
  } catch (error) {
    console.error('[ai/ladder] cache write skipped', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
}

/** Test seam. */
export function clearLadderCache(): void {
  ladderCache.clear();
}

interface RawLadderLevel {
  n: number;
  title: string;
  can_do: [string, string, string];
  example_proof: string;
}

interface RawLadder {
  levels: RawLadderLevel[];
  starter_task: string;
  first_week_plan: string;
  cheat_sheet: [string, string, string];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const PLACEHOLDER_EXACT = [
  /^\.{2,}$/,
  /^…+$/,
  /^\[?\.{3}\]?$/,
  /^can[_\s-]?do$/i,
  /^i can(?:\s*(?:\.{2,}|…))?$/i,
  /^(?:todo|tbd|placeholder|example|lorem ipsum|string|text|title)$/i,
  /^(?:starter[_\s-]?task|first[_\s-]?week[_\s-]?plan|cheat[_\s-]?sheet|example[_\s-]?proof)$/i,
  /^\{\{.*\}\}$/,
  /^<.*>$/,
  /^\d+$/,
];
const SCHEMA_KEY_LEAK = /\b(?:can_do|example_proof|starter_task|first_week_plan|cheat_sheet|canDo|exampleProof|starterTask|firstWeekPlan|cheatSheet)\b/;

/** True for skeleton/echo/boilerplate strings a model may emit instead of real ladder content. */
export function isPlaceholderText(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  const normalized = trimmed.toLowerCase().replace(/\s+/g, ' ');
  if (PLACEHOLDER_EXACT.some((pattern) => pattern.test(normalized))) return true;
  if (SCHEMA_KEY_LEAK.test(trimmed)) return true;
  if (/lorem ipsum/i.test(trimmed)) return true;
  return false;
}

function levelQualityProblems(level: LadderLevel, index: number): string[] {
  const out: string[] = [];
  if (isPlaceholderText(level.title) || level.title.trim().length < 2) {
    out.push(`levels[${index}].title is placeholder-like or too short`);
  }
  if (isPlaceholderText(level.exampleProof) || level.exampleProof.trim().length < 8) {
    out.push(`levels[${index}].example_proof is placeholder-like or too short`);
  }
  const seenInLevel = new Set<string>();
  level.canDo.forEach((item, j) => {
    const text = item.trim();
    if (isPlaceholderText(text) || text.length < 8) {
      out.push(`levels[${index}].can_do[${j}] is placeholder-like or too short`);
    }
    const key = text.toLowerCase();
    if (seenInLevel.has(key)) out.push(`levels[${index}].can_do[${j}] repeats another can-do`);
    seenInLevel.add(key);
  });
  return out;
}

/**
 * Quality gate for a mapped ladder (AI output or a client-supplied ladder):
 * rejects skeleton echoes ("...", "I can ...", literal "can_do"), repeated boilerplate and
 * near-empty content. Pure; used before storing any ladder and before trusting supplied ones.
 */
export function isPlaceholderLadder(ladder: Ladder): boolean {
  if (!ladder || !Array.isArray(ladder.levels) || ladder.levels.length !== 5) return true;
  const allCanDos: string[] = [];
  const titles = new Set<string>();
  let qualityProblems = 0;
  for (let index = 0; index < ladder.levels.length; index++) {
    const level = ladder.levels[index];
    if (level.n !== index + 1) return true;
    qualityProblems += levelQualityProblems(level, index).length;
    titles.add(level.title.trim().toLowerCase());
    for (const item of level.canDo) allCanDos.push(item.trim().toLowerCase());
  }
  if (qualityProblems > 0) return true;
  if (titles.size < 4) return true;
  if (new Set(allCanDos).size < 12) return true;
  const scaffold = [ladder.starterTask, ladder.firstWeekPlan, ...ladder.cheatSheet];
  if (scaffold.some((item) => typeof item !== 'string' || isPlaceholderText(item))) return true;
  if (ladder.starterTask.trim().length < 8 || ladder.firstWeekPlan.trim().length < 10) return true;
  if (ladder.cheatSheet.some((tip) => tip.trim().length < 6)) return true;
  return false;
}

export function validateRawLadder(parsed: unknown, language: OllieLang): ChatValidation<RawLadder> {
  const violations: string[] = [];
  if (!isRecord(parsed)) return { ok: false, violations: ['output is not a JSON object'] };

  if (!Array.isArray(parsed.levels) || parsed.levels.length !== 5) {
    violations.push('levels must be an array of exactly 5 levels');
  } else {
    parsed.levels.forEach((level, index) => {
      if (!isRecord(level)) {
        violations.push(`levels[${index}] must be an object`);
        return;
      }
      if (level.n !== index + 1) violations.push(`levels[${index}].n must be ${index + 1}`);
      if (typeof level.title !== 'string' || !level.title.trim()) {
        violations.push(`levels[${index}].title must be a non-empty string`);
      }
      if (!Array.isArray(level.can_do) || level.can_do.length !== 3) {
        violations.push(`levels[${index}].can_do must contain exactly 3 strings`);
      } else {
        level.can_do.forEach((item, j) => {
          if (typeof item !== 'string' || !item.trim()) violations.push(`levels[${index}].can_do[${j}] must be non-empty`);
          else if (item.trim().length > 160) violations.push(`levels[${index}].can_do[${j}] exceeds 160 characters`);
        });
      }
      if (typeof level.example_proof !== 'string' || !level.example_proof.trim()) {
        violations.push(`levels[${index}].example_proof must be a non-empty string`);
      }
    });
  }
  if (typeof parsed.starter_task !== 'string' || !parsed.starter_task.trim()) {
    violations.push('starter_task must be a non-empty string');
  }
  if (typeof parsed.first_week_plan !== 'string' || !parsed.first_week_plan.trim()) {
    violations.push('first_week_plan must be a non-empty string');
  }
  if (!Array.isArray(parsed.cheat_sheet) || parsed.cheat_sheet.length !== 3) {
    violations.push('cheat_sheet must contain exactly 3 strings');
  } else {
    parsed.cheat_sheet.forEach((item, i) => {
      if (typeof item !== 'string' || !item.trim()) violations.push(`cheat_sheet[${i}] must be non-empty`);
    });
  }

  // Indic languages must come back in their native script (not romanised) across every level,
  // scaffold and cheat-sheet item — not only level 1's title/can-do.
  if (language !== 'en-IN') {
    const checkNative = (label: string, value: unknown) => {
      if (typeof value === 'string' && value.trim() && !hasNativeScript(value, language)) {
        violations.push(`${label} must be written in the native script for ${language}`);
      }
    };
    if (Array.isArray(parsed.levels)) {
      parsed.levels.forEach((level, index) => {
        if (!isRecord(level)) return;
        checkNative(`levels[${index}].title`, level.title);
        if (Array.isArray(level.can_do)) {
          level.can_do.forEach((item, j) => checkNative(`levels[${index}].can_do[${j}]`, item));
        }
        checkNative(`levels[${index}].example_proof`, level.example_proof);
      });
    }
    checkNative('starter_task', parsed.starter_task);
    checkNative('first_week_plan', parsed.first_week_plan);
    if (Array.isArray(parsed.cheat_sheet)) {
      parsed.cheat_sheet.forEach((item, index) => checkNative(`cheat_sheet[${index}]`, item));
    }
  }

  if (violations.length > 0) return { ok: false, violations };

  // Reject skeleton echoes / placeholder content ("...", "I can ...", literal "can_do",
  // repeated boilerplate) so a model cannot pass off a template-shaped stub as a real ladder.
  const candidate = mapLadder(parsed as unknown as RawLadder);
  if (!candidate || isPlaceholderLadder(candidate)) {
    return { ok: false, violations: ['ladder content is placeholder-like, repetitive or too thin'] };
  }
  return { ok: true, value: parsed as unknown as RawLadder };
}

function mapLadder(raw: RawLadder): Ladder | null {
  if (raw.levels.length !== 5) return null;
  const levels: LadderLevel[] = [];
  for (let index = 0; index < raw.levels.length; index++) {
    const level = raw.levels[index];
    if (level.n !== index + 1) return null;
    const title = level.title.trim();
    const exampleProof = level.example_proof.trim();
    const canDo = level.can_do.map((item) => item.trim());
    if (!title || !exampleProof || canDo.length !== 3 || canDo.some((item) => !item || item.length > 160)) {
      return null;
    }
    levels.push({
      n: (index + 1) as 1 | 2 | 3 | 4 | 5,
      title,
      canDo: [canDo[0], canDo[1], canDo[2]],
      exampleProof,
    });
  }
  const starterTask = raw.starter_task.trim();
  const firstWeekPlan = raw.first_week_plan.trim();
  const cheatSheet = raw.cheat_sheet.map((item) => item.trim());
  if (!starterTask || !firstWeekPlan || cheatSheet.length !== 3 || cheatSheet.some((item) => !item)) return null;
  const ladder: Ladder = {
    levels,
    starterTask,
    firstWeekPlan,
    cheatSheet: [cheatSheet[0], cheatSheet[1], cheatSheet[2]],
    source: 'ai',
  };
  return isPlaceholderLadder(ladder) ? null : ladder;
}

/** Deterministic fallback ladder: 5 levels × 3 can-do statements, specific to skill + level. */
export function buildTemplateLadder(input: {
  skill: string;
  declaredLevel: DeclaredLevel;
  minutes: number;
  language: OllieLang;
}): Ladder {
  const skill = input.skill.trim().replace(/\s+/g, ' ').slice(0, 60) || 'your skill';
  const levelLabel =
    input.declaredLevel === 'new' ? 'new to this' : input.declaredLevel === 'some' ? 'know a little' : 'comfortable';
  const minutes = Math.max(5, Math.min(120, Math.round(input.minutes)));

  const levels: LadderLevel[] = [
    {
      n: 1,
      title: `First steps in ${skill}`,
      canDo: [
        `I can explain in one sentence what ${skill} is and where I use it.`,
        `I can name the three core ideas of ${skill} at a ${levelLabel} level.`,
        `I can show one small example of ${skill} I worked through today.`,
      ],
      exampleProof: `A 20-second voice note naming one idea of ${skill} and a quick example of it.`,
    },
    {
      n: 2,
      title: `Core practice for ${skill}`,
      canDo: [
        `I can complete one beginner ${skill} exercise without looking at a model answer.`,
        `I can point to the exact step in ${skill} where I got stuck today.`,
        `I can fix one small mistake and say what changed in my second try.`,
      ],
      exampleProof: `A short recording walking through one ${skill} exercise, the mistake you hit and how you fixed it.`,
    },
    {
      n: 3,
      title: `Using ${skill} on a new case`,
      canDo: [
        `I can solve a fresh ${skill} problem without copying an existing solution.`,
        `I can explain the reason behind each step I took in ${skill}.`,
        `I can check my answer and spot when it is wrong.`,
      ],
      exampleProof: `A proof that teaches one ${skill} idea from scratch and answers one twist question about it.`,
    },
    {
      n: 4,
      title: `Explaining ${skill} clearly`,
      canDo: [
        `I can teach a ${skill} concept to a friend using one concrete example or analogy.`,
        `I can describe a limitation of my current understanding of ${skill}.`,
        `I can name my next specific attempt to close that gap.`,
      ],
      exampleProof: `A voice explanation of a ${skill} idea, one edge case, and the one thing you will try next.`,
    },
    {
      n: 5,
      title: `Stretch: ${skill} in real use`,
      canDo: [
        `I can use ${skill} to solve a messy, real-world problem end to end.`,
        `I can compare two approaches in ${skill} and justify the one I picked.`,
        `I can review my own work in ${skill} and improve it without being told how.`,
      ],
      exampleProof: `A recording that works through a real ${skill} problem end to end, shows the trade-off you chose, and reflects on what to improve next time.`,
    },
  ];

  return {
    levels,
    starterTask: `Try one small ${skill} task for ${minutes} minutes. Write the idea, try one example, say what felt easy or hard.`,
    firstWeekPlan: `Day 1: record one small ${skill} example (${minutes} min). Day 2: practise one core step. Day 3: try a fresh problem alone. Day 4: explain one idea out loud. Day 5: name one limit and try a new approach. Day 6: redo an earlier exercise. Day 7: pick your next milestone.`,
    cheatSheet: [
      `Name the ${skill} idea you are practising before you start.`,
      `When stuck, write the exact step that confused you. Try one concrete fix.`,
      `End by redoing one earlier exercise from memory. Note what improved.`,
    ],
    source: 'template',
  };
}

export async function generateLadder(input: GenerateLadderInput): Promise<Ladder> {
  const key = cacheKey(input);
  const memoryCached = readMemoryLadder(key);
  if (memoryCached) return memoryCached;
  const persistentCached = await readPersistentLadder(input.admin, key);
  if (persistentCached) {
    rememberLadder(key, persistentCached);
    return persistentCached;
  }

  const templateInput = {
    skill: input.skill,
    declaredLevel: input.declaredLevel,
    minutes: input.minutes,
    language: input.language,
  };
  const deadlineAt = input.deadlineAt ?? Date.now() + LADDER_DEADLINE_MS;

  try {
    if (deadlineAt - Date.now() < 1000) {
      return buildTemplateLadder(templateInput);
    }
    const env = requireSarvamEnv();
    const remaining = deadlineAt - Date.now();
    const outcome = await callChatJson<RawLadder>({
      ctx: {
        admin: input.admin,
        userId: input.userId,
        proofId: null,
        route: input.route,
      },
      models: ladderModelSpecs(env),
      system: LADDER_SYSTEM,
      state: {
        skill: input.skill,
        declared_level: input.declaredLevel,
        minutes_per_day: input.minutes,
        language_code: input.language,
        prompt_version: PROMPTS_VERSION,
      },
      schemaName: LADDER_SCHEMA_NAME,
      schema: LADDER_SCHEMA,
      maxTokens: 1600,
      temperature: 0.4,
      timeoutMs: input.timeoutMs ?? LADDER_TIMEOUT_MS,
      deadlineMs: Math.max(1000, Math.min(remaining, LADDER_DEADLINE_MS)),
      validate: (parsed) => validateRawLadder(parsed, input.language),
    });

    if (outcome.ok && outcome.value) {
      const mapped = mapLadder(outcome.value);
      if (mapped) {
        rememberLadder(key, mapped);
        await writePersistentLadder(input.admin, key, mapped);
        return mapped;
      }
    }
  } catch (error) {
    // Guard errors (ai_disabled / budget / quota / credits) still degrade to the template:
    // onboarding must never fail because AI did. Log only the code.
    console.error('[ai/ladder] fallback to template', {
      code: error instanceof Error && 'code' in error ? String((error as { code?: unknown }).code) : 'error',
    });
  }

  // Deterministic template fallbacks are intentionally NOT cached (no stale placeholders).
  return buildTemplateLadder(templateInput);
}
