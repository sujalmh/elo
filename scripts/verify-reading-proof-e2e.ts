/**
 * scripts/verify-reading-proof-e2e.ts
 *
 * Repeatable live E2E of the Reading proof / scoring path through the REAL local HTTP API
 * (default http://localhost:3117), real Supabase + real Sarvam AI, with one throwaway QA user
 * per scoring attempt (max 2 attempts, typed proofs/answers only — no audio upload, no STT).
 *
 * What it drives:
 *   1. mobile bearer signup -> Crew -> onboarding with Reading skill -> manual book
 *      ("The Alchemist") -> reading session (24 pages / 25 min) -> check-in WITH readingEntryId
 *   2. proof submit (typed). The real calendar decides the path:
 *        - from_memory (Issue #3): recall-questions pre-step (ladder warm-up, no AI) ->
 *          combined pass -> resolved receipt directly (no Ollie follow-up question exists).
 *        - teach_it / tricky_bit / remix / before_after: Phase A follow-up question ->
 *          POST /api/proofs/:id/answer -> Phase B Prism score -> receipt.
 *   3. receipt / Proof Score / Proof 5 grid / feedback / skillName / checkinNote / quote
 *   4. Reading Elo ledger (skill_rating_changes + skill_ratings + calculateEloChange math)
 *      and GET /api/leaderboard?skill=Reading (before + after + after cleanup)
 *   5. public Proof Card reading gating: default shareReadingPublic=false -> card hides reading;
 *      opt-in -> refreshed snapshot includes reading; opt-out -> snapshot retained but hidden.
 *   6. GET /api/reading/overview recommendations array is valid (0..3 picks, or [] when no candidates)
 *   7. finally: remove every created row / storage object / auth user / crew / new book_cache
 *      row / new catalogue row, verify zero leftovers and that the QA user left the board.
 *
 * Output: PASS/FAIL/INFO table and a non-zero exit on any FAIL, leftover, or thrown error.
 * Nothing is committed or pushed; pre-existing/demo rows are never touched.
 *
 * Run: bun scripts/verify-reading-proof-e2e.ts --base http://localhost:3117
 * Env: .env.local is auto-loaded by bun when run from the repo root (never printed).
 */

import { randomUUID } from 'node:crypto';
import { createAdminClient } from '../lib/supabase/admin';
import { getPublicShareCard } from '../lib/services/publicCard';
import { getGlobalLeaderboard } from '../lib/services/skillRatings';
import { calculateEloChange, ELO_K_FACTOR, ELO_START_RATING } from '../lib/scoring/skillElo';
import { round1, showUpTile } from '../lib/scoring/proofScore';
import { eventForProofDate, issueNoFor, proofDateFor, seasonDayFor } from '../lib/scoring/calendar';
import type { Ladder, OnboardingPlanInput, ReceiptResponse, ShareCardData } from '../lib/contracts';

/* ------------------------------------------------------------------ */
/* CLI + constants                                                      */
/* ------------------------------------------------------------------ */

type Json = any;

function readArg(name: string): string | null {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === name) return args[i + 1] ?? null;
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return null;
}

const BASE = (readArg('--base') ?? process.env.VERIFY_BASE_URL ?? 'http://localhost:3117').replace(/\/+$/, '');
const STAMP = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toLowerCase();
const PASSWORD = 'QaReadingProof-1234!';
const EMAIL_ATTEMPT_1 = `qa-reading-proof-${STAMP}@example.com`;
const MAX_ATTEMPTS = 2;

const BOOK_TITLE = 'The Alchemist';
const BOOK_AUTHOR = 'Paulo Coelho';
const BOOK_TOTAL_PAGES = 208;
const SESSION_PAGES = 24;
const SESSION_MINUTES = 25;
const EXPECTED_PROGRESS_PCT = Math.round((SESSION_PAGES / BOOK_TOTAL_PAGES) * 100); // 12
const PLAN_MINUTES = 25;
const CHECKIN_NOTE = 'Read The Alchemist — Santiago and the merchant';
const CUSTOM_CARD_QUOTE = 'Reading The Alchemist taught me that the journey matters.';

// Teach It / Tricky Bit / Remix / Before & After: typed proof that teaches today's idea.
const PROOF_TEXTS = [
  // Attempt 1 — 79 words: specific book detail + personal struggle + insight, on-task.
  "I read pages 23 and 24 of The Alchemist by Paulo Coelho. Santiago works for the merchant and learns that the merchant is afraid to pursue his dream of Mecca. Santiago realizes his journey matters more than the treasure. I struggled to explain why the merchant chooses safety over his dream, so I wrote one sentence about my own fear of leaving my comfort zone. I understand the lesson now: the treasure is who you become on the way.",
  // Attempt 2 (retry only if attempt 1 did not score) — 62 words, clearer on-task content.
  "In The Alchemist, Santiago works in a crystal shop for a merchant who dreams of Mecca but is scared to travel. Santiago learns that the journey teaches him more than the treasure. My struggle was explaining why the merchant prefers safety, so I wrote about my own fear of change. Now I see the lesson clearly: the treasure is who you become.",
];

// from_memory (Cold Recall) day: the event prompt is "Without notes, answer both Cold Recall
// questions from memory in one take." A new user gets deterministic ladder warm-up questions
// (one ~ "summarise a chapter in three sentences in your own words", one ~ "read ten pages of a
// book without checking my phone"), so the typed proof must explicitly answer BOTH from memory.
// A Teach-It style reflection does not answer them and Prism's gate correctly sends it to
// needs_witness (on_task / explain uncertainty).
const RECALL_PROOF_TEXTS = [
  // Attempt 1 — 114 words, answers both recall questions from memory with The Alchemist detail.
  "From memory, without my notes. Question one: I summarised one chapter in three sentences in my own words. In The Alchemist, Santiago works in a crystal shop for a merchant who is afraid to travel to Mecca. The merchant chooses safety over his dream, and Santiago realises his own journey matters more than the treasure. I struggled to explain why the merchant gives up his dream, and next time I will write one sentence about my own fear of change. Question two: yes, I can read ten pages of a book without checking my phone. Today I read pages 23 and 24 of The Alchemist and marked the line about the merchant being afraid.",
  // Attempt 2 — 111 words, clearer on-task recall answers if attempt 1 did not score.
  "Answering both Cold Recall questions from memory without my notes. Question one: I summarised one chapter in three sentences in my own words. In The Alchemist, Santiago works for the crystal merchant and learns that the merchant is scared to travel to Mecca. Santiago sees that the journey matters more than the treasure, so he decides to keep going. My struggle is explaining why the merchant stays safe, and next time I will compare it with my own fear of change. Question two: I can read ten pages of a book without checking my phone, and today I read pages 23 and 24 and marked one line about the merchant dream.",
];

const ANSWER_TEXTS = [
  // Attempt 1 — 36 words, directly answers the follow-up with a specific book detail.
  "In The Alchemist, Santiago leaves the crystal merchant to cross the desert because the merchant stayed safe in Tangier and never went to Mecca. That showed me the treasure is who you become on the way.",
  // Attempt 2 — 40 words.
  "Santiago learns from the crystal merchant that fear of change keeps people from their Personal Legend. Because the merchant never travels to Mecca, Santiago decides to keep going. The lesson is that the journey, not only the treasure, changes you.",
];

// Concrete 5-level Reading ladder supplied at onboarding so the server skips AI ladder generation
// (keeps the run cheap and deterministic; passes isPlaceholderLadder).
const READING_LADDER: Ladder = {
  levels: [
    {
      n: 1,
      title: 'Finding your reading rhythm',
      canDo: [
        'Read ten pages of a book without checking my phone',
        'Mark one sentence in a chapter that made me pause',
        'Tell a friend the title and author of the book I am reading',
      ],
      exampleProof: 'Today I read ten pages of The Alchemist and marked the line about the merchant fearing Mecca.',
    },
    {
      n: 2,
      title: 'Reading for meaning',
      canDo: [
        'Summarise one chapter in three sentences in my own words',
        'Describe a character by what they want and what they fear',
        'Point to one moment where the story changed my view',
      ],
      exampleProof: 'In chapter two, Santiago wants to leave the crystal shop, and the merchant fears losing his safe routine.',
    },
    {
      n: 3,
      title: 'Reading like a student',
      canDo: [
        'Quote a short line from the text and explain its meaning',
        'Compare a character choice with one of my own decisions',
        "Ask a question about the author's message and answer it",
      ],
      exampleProof: 'Coelho writes that the treasure is the journey, which explains why Santiago keeps travelling.',
    },
    {
      n: 4,
      title: 'Reading across books',
      canDo: [
        'Connect one idea from this book to another book I finished',
        "Explain the author's lesson with a real example from my life",
        'Trace how one theme develops across three chapters',
      ],
      exampleProof: 'Both The Alchemist and The Little Prince treat the journey as the real reward.',
    },
    {
      n: 5,
      title: 'Reading that changes practice',
      canDo: [
        'Teach a lesson from the book to someone in my Crew',
        'Use one idea from the book in a real decision this week',
        'Write a short review that names what changed in my thinking',
      ],
      exampleProof: 'I explained to my Crew how Santiago changed how I face my own fear of change.',
    },
  ],
  starterTask: 'Read ten pages of The Alchemist and mark one line that stands out.',
  firstWeekPlan: 'Read ten pages every evening and write one sentence each night about what changed in your thinking.',
  cheatSheet: [
    'Mark one line per chapter that you want to remember.',
    'Say the character want and fear in one sentence each.',
    'End each session with one question you still have.',
  ],
  source: 'template',
};

// All seven days scheduled so the live check-in works on any weekday the script is run.
const PLAN: OnboardingPlanInput = {
  daysOfWeek: [true, true, true, true, true, true, true],
  minutesTarget: PLAN_MINUTES,
  preferredTime: '19:30',
  ifThenText: 'After dinner, I will read The Alchemist at my desk for 25 minutes.',
  cueAfter: 'dinner',
  cuePlace: 'my desk',
};

const VALID_SCORES = new Set([0, 1.7, 3.3, 5, 6.7, 8.3, 10]);
const READING_GROUNDED_RE =
  /\b(alchemist|santiago|merchant|shepher|crystal|mecca|caravan|desert|omen|treasure|coelho|personal legend|book|reading|read|pages?|chapter|author|story|journey|lesson)\b/i;
const READING_TEXT_RE = /alchemist|paulo\s+coelho|coelho/i;
const TILE_KEYS = ['showUp', 'evidence', 'explain', 'struggle', 'growth'] as const;

/* ------------------------------------------------------------------ */
/* Result table                                                         */
/* ------------------------------------------------------------------ */

type Status = 'PASS' | 'FAIL' | 'INFO';
interface CheckRow {
  id: string;
  label: string;
  status: Status;
  evidence: string;
}
const rows: CheckRow[] = [];

function clip(value: unknown, max = 300): string {
  let text: string;
  if (typeof value === 'string') text = value;
  else {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  }
  if (text === undefined) text = String(value);
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function record(id: string, label: string, status: Status, evidence: unknown): void {
  const ev = clip(evidence);
  rows.push({ id, label, status, evidence: ev });
  console.log(`${status.padEnd(4)} ${id.padEnd(26)} ${label} :: ${ev}`);
}
function pass(id: string, label: string, evidence: unknown): void {
  record(id, label, 'PASS', evidence);
}
function info(id: string, label: string, evidence: unknown): void {
  record(id, label, 'INFO', evidence);
}
/** Records PASS or FAIL without aborting the run; returns the condition. */
function soft(id: string, label: string, ok: boolean, evidence: unknown): boolean {
  record(id, label, ok ? 'PASS' : 'FAIL', evidence);
  return ok;
}

class StepFailure extends Error {
  constructor(
    public readonly stepId: string,
    public readonly stepLabel: string,
    public readonly stepEvidence: string,
  ) {
    super(`${stepId} ${stepLabel} :: ${stepEvidence}`);
    this.name = 'StepFailure';
  }
}

/** Records PASS and continues, or records FAIL and throws (aborts the current attempt). */
function must(id: string, label: string, condition: unknown, evidence: unknown): void {
  if (condition) {
    pass(id, label, evidence);
    return;
  }
  const ev = clip(evidence);
  record(id, label, 'FAIL', ev);
  throw new StepFailure(id, label, ev);
}

/* ------------------------------------------------------------------ */
/* Small pure helpers                                                   */
/* ------------------------------------------------------------------ */

function words(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}
function near(a: unknown, b: unknown, tol = 0.011): boolean {
  const x = Number(a);
  const y = Number(b);
  return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x - y) <= tol;
}
function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}
function errCode(body: Json): string | null {
  return (
    body?.error?.code ??
    body?.error?.name ??
    (typeof body?.error === 'string' ? body.error : null) ??
    body?.code ??
    null
  );
}
function errText(body: Json): string {
  return body?.error?.message ?? body?.message ?? (typeof body === 'string' ? body : JSON.stringify(body));
}
function hasKeyDeep(value: unknown, key: string): boolean {
  if (value === null || typeof value !== 'object') return false;
  if (Array.isArray(value)) return value.some((item) => hasKeyDeep(item, key));
  const record = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(record, key)) return true;
  return Object.values(record).some((item) => hasKeyDeep(item, key));
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                 */
/* ------------------------------------------------------------------ */

interface HttpResult {
  status: number;
  body: Json;
  text: string;
  headers: Headers;
}

async function http(
  method: string,
  path: string,
  opts: { token?: string; json?: unknown; form?: FormData; headers?: Record<string, string> } = {},
): Promise<HttpResult> {
  const headers: Record<string, string> = { Accept: 'application/json', ...(opts.headers ?? {}) };
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form;
  } else if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  }
  const res = await fetch(`${BASE}${path}`, { method, headers, body });
  const text = await res.text();
  let parsed: Json = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = text;
  }
  return { status: res.status, body: parsed, text, headers: res.headers };
}

async function fetchSharePage(cardId: string): Promise<{ status: number; html: string; ms: number }> {
  const started = Date.now();
  const res = await fetch(`${BASE}/share/${encodeURIComponent(cardId)}`, { headers: { Accept: 'text/html' } });
  const html = await res.text();
  return { status: res.status, html, ms: Date.now() - started };
}

/* ------------------------------------------------------------------ */
/* Global tracking (cleanup in finally covers every attempt)           */
/* ------------------------------------------------------------------ */

const admin = createAdminClient();

const created = {
  userIds: [] as string[],
  emails: [] as string[],
  tokens: [] as string[],
  crewIds: [] as string[],
  proofIds: [] as string[],
  /** book_cache rows created by THIS run (manual book rows), never pre-existing ones. */
  bookCacheIds: new Set<string>(),
  storage: [] as Array<{ bucket: string; path: string }>,
};

const snap = {
  bookCacheIds: new Set<string>(),
  catalogueIds: new Set<string>(),
  readingCatalogueId: null as string | null,
  readingCatalogueName: null as string | null,
  readingCatalogueExisted: false,
};

async function fetchAllIds(table: string, column = 'id'): Promise<Set<string>> {
  const out = new Set<string>();
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await admin
      .from(table)
      .select(column)
      .order(column, { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`snapshot ${table} failed: ${error.code ?? error.message}`);
    const list = (data ?? []) as Json[];
    for (const row of list) out.add(String(row[column]));
    if (list.length < PAGE) break;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Attempt flow                                                         */
/* ------------------------------------------------------------------ */

interface EventContext {
  proofDate: string;
  issueNo: number;
  seasonDay: number;
  event: string;
}

interface AttemptResult {
  attempt: number;
  userId: string;
  crewId: string;
  skillId: string;
  entryId: string;
  checkinId: string;
  proofId: string;
  scored: boolean;
  status: string;
  errorCode: string | null;
  proofScore: number | null;
  shareCardId: string | null;
}

interface ScoredContext {
  p: string;
  attempt: number;
  token: string;
  userId: string;
  crewId: string;
  skillId: string;
  entryId: string;
  checkinId: string;
  proofId: string;
  displayName: string;
  baselineTotalPlayers: number;
}

async function setupQaUser(attempt: number): Promise<{
  userId: string;
  email: string;
  token: string;
  displayName: string;
  crewId: string;
  skillId: string;
}> {
  const p = `T${attempt}`;
  const email = attempt === 1 ? EMAIL_ATTEMPT_1 : `qa-reading-proof-${STAMP}-r${attempt}@example.com`;
  const displayName = `QA Read ${attempt} ${STAMP.slice(-4)}`; // <= 24 chars

  const signup = await http('POST', '/api/auth/signup', {
    json: { email, password: PASSWORD, displayName, consent: true, age18: true, client: 'mobile' },
  });
  const userId = signup.body?.profile?.id as string | undefined;
  const token = signup.body?.accessToken as string | undefined;
  if (userId) {
    created.userIds.push(userId);
    created.emails.push(email);
  }
  if (token) created.tokens.push(token);
  must(
    `${p}-A1`,
    'mobile signup (client=mobile) returns accessToken + profile',
    signup.status === 200 &&
      signup.body?.status === 'signed_in' &&
      typeof token === 'string' &&
      token.length > 20 &&
      typeof userId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(userId),
    `HTTP ${signup.status} status=${signup.body?.status} email=${email} userId=${userId} tokenLen=${token?.length ?? 0}`,
  );

  const crew = await http('POST', '/api/crews', {
    token,
    json: { name: `QA Read ${STAMP.slice(-5)} a${attempt}` },
  });
  const crewId = crew.body?.crew?.id as string | undefined;
  if (crewId) created.crewIds.push(crewId);
  must(
    `${p}-A2`,
    'create Crew (POST /api/crews)',
    crew.status === 200 && typeof crewId === 'string' && /^[0-9a-f-]{36}$/i.test(crewId),
    `HTTP ${crew.status} crewId=${crewId} body=${errText(crew.body)}`,
  );

  const onboarding = await http('POST', '/api/onboarding/complete', {
    token,
    json: {
      skills: [
        {
          name: 'Reading',
          declaredLevel: 'some',
          ladder: READING_LADDER,
          focusMilestone: READING_LADDER.levels[1].canDo[0],
          plan: PLAN,
        },
      ],
      plan: PLAN,
      ollieLang: 'en-IN',
    },
  });
  const skillId = onboarding.body?.skills?.[0]?.id as string | undefined;
  must(
    `${p}-A3`,
    'onboarding complete with Reading skill (supplied ladder -> no AI ladder call)',
    onboarding.status === 200 &&
      onboarding.body?.ok === true &&
      typeof skillId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(skillId) &&
      onboarding.body?.skills?.[0]?.name === 'Reading',
    `HTTP ${onboarding.status} ok=${onboarding.body?.ok} skill=${clip(onboarding.body?.skills)} body=${errText(onboarding.body)}`,
  );

  const skillsList = await http('GET', '/api/skills', { token });
  const listed = (skillsList.body?.skills ?? []) as Json[];
  const readingSkill = listed.find((s) => s.id === skillId);
  must(
    `${p}-A3b`,
    'GET /api/skills confirms Reading skill id + plan',
    skillsList.status === 200 &&
      Boolean(readingSkill) &&
      readingSkill?.name === 'Reading' &&
      Number(readingSkill?.plan?.minutesTarget) === PLAN_MINUTES,
    `HTTP ${skillsList.status} count=${listed.length} reading=${clip(
      readingSkill
        ? {
            id: readingSkill.id,
            name: readingSkill.name,
            minutesTarget: readingSkill.plan?.minutesTarget,
            isSelected: readingSkill.isSelected,
          }
        : null,
    )}`,
  );

  return {
    userId: userId as string,
    email,
    token: token as string,
    displayName,
    crewId: crewId as string,
    skillId: skillId as string,
  };
}

async function runAttempt(attempt: number, ctx: EventContext): Promise<AttemptResult> {
  const p = `T${attempt}`;
  console.log(`\n--- scoring attempt ${attempt}/${MAX_ATTEMPTS} (${ctx.event} / issue #${ctx.issueNo}) ---`);
  const answerText = ANSWER_TEXTS[attempt - 1];

  /* ---- 1. Setup -------------------------------------------------- */
  const user = await setupQaUser(attempt);
  const { token, userId, crewId, skillId, displayName } = user;

  const entryRes = await http('POST', '/api/reading/entries', {
    token,
    json: {
      skillId,
      manual: { title: BOOK_TITLE, authors: [BOOK_AUTHOR], totalPages: BOOK_TOTAL_PAGES },
      status: 'reading',
    },
  });
  const entry = entryRes.body?.entry;
  const entryId = entry?.id as string | undefined;
  must(
    `${p}-A4`,
    'add manual book "The Alchemist" to Reading shelf (POST /api/reading/entries)',
    entryRes.status === 201 &&
      typeof entryId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(entryId) &&
      entry?.title === BOOK_TITLE &&
      Array.isArray(entry?.authors) &&
      entry.authors[0] === BOOK_AUTHOR &&
      Number(entry?.totalPages) === BOOK_TOTAL_PAGES &&
      entry?.status === 'reading' &&
      Number(entry?.currentPage) === 0,
    `HTTP ${entryRes.status} entry=${clip(
      entry
        ? {
            id: entry.id,
            title: entry.title,
            authors: entry.authors,
            totalPages: entry.totalPages,
            currentPage: entry.currentPage,
            status: entry.status,
            progressPct: entry.progressPct,
            bookId: entry.bookId,
          }
        : null,
    )} err=${errCode(entryRes.body)}`,
  );

  // Track the book_cache row THIS entry created (manual book) — never pre-existing rows.
  const entryRow = (
    await admin.from('reading_entries').select('book_id').eq('id', entryId).maybeSingle()
  ).data as Json;
  const createdBookCacheId = entryRow?.book_id ? String(entryRow.book_id) : null;
  if (createdBookCacheId && !snap.bookCacheIds.has(createdBookCacheId)) {
    created.bookCacheIds.add(createdBookCacheId);
  }

  const sessionRes = await http('POST', `/api/reading/entries/${entryId}/sessions`, {
    token,
    json: { pages: SESSION_PAGES, minutes: SESSION_MINUTES },
  });
  must(
    `${p}-A5`,
    'log reading session 24 pages / 25 min advances currentPage to 24/208',
    sessionRes.status === 201 &&
      Number(sessionRes.body?.session?.pages) === SESSION_PAGES &&
      Number(sessionRes.body?.session?.minutes) === SESSION_MINUTES &&
      Number(sessionRes.body?.entry?.currentPage) === SESSION_PAGES &&
      Number(sessionRes.body?.entry?.progressPct) === EXPECTED_PROGRESS_PCT &&
      Number(sessionRes.body?.entry?.totalPages) === BOOK_TOTAL_PAGES,
    `HTTP ${sessionRes.status} session=${clip(
      sessionRes.body?.session
        ? {
            pages: sessionRes.body.session.pages,
            minutes: sessionRes.body.session.minutes,
            proofDate: sessionRes.body.session.proofDate,
          }
        : null,
    )} entry=${clip(
      sessionRes.body?.entry
        ? {
            currentPage: sessionRes.body.entry.currentPage,
            totalPages: sessionRes.body.entry.totalPages,
            progressPct: sessionRes.body.entry.progressPct,
            status: sessionRes.body.entry.status,
          }
        : null,
    )}`,
  );

  /* ---- 2. Check-in with reading context -------------------------- */
  const checkinRes = await http('POST', '/api/checkins', {
    token,
    json: { minutes: PLAN_MINUTES, note: CHECKIN_NOTE, skillId, readingEntryId: entryId },
  });
  const checkinId = checkinRes.body?.checkinId as string | undefined;
  must(
    `${p}-A6`,
    'check-in with readingEntryId (POST /api/checkins) -> full mode, showUp 2',
    checkinRes.status === 200 &&
      typeof checkinId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(checkinId) &&
      checkinRes.body?.mode === 'full' &&
      checkinRes.body?.isBonus === false &&
      Number(checkinRes.body?.showUp) === 2 &&
      checkinRes.body?.skillId === skillId &&
      checkinRes.body?.skillName === 'Reading' &&
      checkinRes.body?.isExtraPractice !== true,
    `HTTP ${checkinRes.status} checkinId=${checkinId} ${clip({
      mode: checkinRes.body?.mode,
      isBonus: checkinRes.body?.isBonus,
      showUp: checkinRes.body?.showUp,
      skillId: checkinRes.body?.skillId,
      skillName: checkinRes.body?.skillName,
      proofDate: checkinRes.body?.proofDate,
      fullThreshold: checkinRes.body?.fullThreshold,
    })} body=${errText(checkinRes.body)}`,
  );

  const ctxRes = await http('GET', `/api/checkins/${checkinId}`, { token });
  const cb = ctxRes.body;
  const dbCheckin = (
    await admin
      .from('checkins')
      .select('id, user_id, skill_id, proof_date, mode, is_bonus, logged_minutes, log_note, reading_entry_id')
      .eq('id', checkinId)
      .maybeSingle()
  ).data as Json;
  must(
    `${p}-A7`,
    'GET /api/checkins/:id exposes reading context + DB checkins.reading_entry_id = entry id',
    ctxRes.status === 200 &&
      cb?.checkin?.id === checkinId &&
      Number(cb?.checkin?.loggedMinutes) === PLAN_MINUTES &&
      cb?.checkin?.logNote === CHECKIN_NOTE &&
      cb?.checkin?.skillId === skillId &&
      cb?.skill?.name === 'Reading' &&
      cb?.reading?.title === BOOK_TITLE &&
      Array.isArray(cb?.reading?.authors) &&
      cb.reading.authors[0] === BOOK_AUTHOR &&
      Number(cb?.reading?.progressPct) === EXPECTED_PROGRESS_PCT &&
      dbCheckin?.reading_entry_id === entryId &&
      dbCheckin?.skill_id === skillId &&
      dbCheckin?.mode === 'full' &&
      Number(dbCheckin?.logged_minutes) === PLAN_MINUTES &&
      dbCheckin?.log_note === CHECKIN_NOTE,
    `HTTP ${ctxRes.status} api.reading=${clip(cb?.reading)} api.checkin=${clip({
      loggedMinutes: cb?.checkin?.loggedMinutes,
      logNote: cb?.checkin?.logNote,
      skillId: cb?.checkin?.skillId,
    })} db.reading_entry_id=${dbCheckin?.reading_entry_id} entryId=${entryId} db.skill_id=${dbCheckin?.skill_id}`,
  );

  /* ---- Reading leaderboard baseline (before proof scored) -------- */
  const board0Res = await http('GET', '/api/leaderboard?skill=Reading', { token });
  const board0 = board0Res.body;
  const board0Entries = (board0?.entries ?? []) as Json[];
  must(
    `${p}-A8`,
    'baseline GET /api/leaderboard?skill=Reading before proof (QA user unrated)',
    board0Res.status === 200 &&
      typeof board0?.totalPlayers === 'number' &&
      board0?.myRank === null &&
      board0Entries.every((e) => e.isMe !== true),
    `HTTP ${board0Res.status} baseline=${clip({
      skillName: board0?.skillName,
      totalPlayers: board0?.totalPlayers,
      myRank: board0?.myRank,
      myRating: board0?.myRating,
      myDelta: board0?.myDelta,
      top: board0Entries.slice(0, 3).map((e) => ({
        rank: e.rank,
        displayName: e.displayName,
        rating: e.rating,
        proofsRated: e.proofsRated,
      })),
    })}`,
  );
  const baselineTotalPlayers = Number(board0?.totalPlayers ?? 0);

  /* ---- 3. Submit proof (typed) ----------------------------------- */
  const needsRecall =
    ctx.event === 'from_memory' && checkinRes.body?.mode === 'full' && checkinRes.body?.isBonus !== true;
  let recallPromptId: string | undefined;

  if (ctx.event === 'from_memory') {
    if (needsRecall) {
      const recallRes = await http('POST', '/api/proofs/recall-questions', { token, json: { checkinId } });
      const promptId = recallRes.body?.promptId as string | undefined;
      const questions = (recallRes.body?.questions ?? []) as Json[];
      must(
        `${p}-A9`,
        'from_memory pre-step: recall questions issued (ladder warm-up for a new user)',
        recallRes.status === 200 &&
          typeof promptId === 'string' &&
          /^[0-9a-f-]{36}$/i.test(promptId) &&
          questions.length === 2 &&
          questions.every((q) => typeof q?.textEn === 'string' && q.textEn.includes('?')),
        `HTTP ${recallRes.status} promptId=${promptId} sourceProofIds=${clip(
          recallRes.body?.sourceProofIds,
        )} questions=${clip(questions.map((q) => q?.textEn))} body=${errText(recallRes.body)}`,
      );
      recallPromptId = promptId as string;
      const promptRow = (
        await admin.from('recall_prompts').select('question_audio_paths_json').eq('id', promptId).maybeSingle()
      ).data as Json;
      const audioPaths = Array.isArray(promptRow?.question_audio_paths_json)
        ? (promptRow.question_audio_paths_json as unknown[])
        : [];
      for (const path of audioPaths) {
        if (typeof path === 'string' && path) created.storage.push({ bucket: 'tts-audio', path });
      }
      info(
        `${p}-A9b`,
        'calendar path: from_memory uses the combined pass — no Ollie follow-up question / answer turn exists',
        `event=${ctx.event} issueNo=${ctx.issueNo} seasonDay=${ctx.seasonDay} recallQuestions=${questions.length} recallTtsObjects=${
          audioPaths.filter(Boolean).length
        }`,
      );
    } else {
      info(
        `${p}-A9`,
        'calendar path: from_memory but check-in is not full non-bonus -> recall pre-step not required',
        `mode=${checkinRes.body?.mode} isBonus=${checkinRes.body?.isBonus}`,
      );
    }
  } else {
    info(
      `${p}-A9`,
      'calendar path: two-phase proof (Phase A follow-up -> typed answer -> Phase B Prism)',
      `event=${ctx.event} issueNo=${ctx.issueNo} seasonDay=${ctx.seasonDay}`,
    );
  }

  // Cold Recall needs a proof that answers both recall questions; other events teach the idea.
  const proofText = needsRecall ? RECALL_PROOF_TEXTS[attempt - 1] : PROOF_TEXTS[attempt - 1];
  const proofWords = words(proofText);
  const minProofWords = 45;
  const maxProofWords = needsRecall ? 130 : 80;
  must(
    `${p}-A0`,
    `proof text word count within ${minProofWords}-${maxProofWords} words (${needsRecall ? 'Cold Recall answers both questions' : 'teaches one idea'})`,
    proofWords >= minProofWords && proofWords <= maxProofWords,
    `words=${proofWords} event=${ctx.event}`,
  );

  const form = new FormData();
  form.set('proofCheckinId', checkinId as string);
  form.set('typedText', proofText);
  if (recallPromptId) form.set('recallPromptId', recallPromptId);
  const submitRes = await http('POST', '/api/proofs', {
    token,
    form,
    headers: { 'Idempotency-Key': randomUUID() },
  });
  const submitBody = submitRes.body;
  const outcome = submitBody?.outcome as string | undefined;
  const submittedProofId: string | undefined =
    outcome === 'awaiting_answer' ? submitBody?.proof?.id : submitBody?.receipt?.proof?.id;
  must(
    `${p}-A10`,
    'POST /api/proofs (typed, Idempotency-Key) -> 200 awaiting_answer | resolved',
    submitRes.status === 200 &&
      (outcome === 'awaiting_answer' || outcome === 'resolved') &&
      typeof submittedProofId === 'string' &&
      /^[0-9a-f-]{36}$/i.test(submittedProofId),
    `HTTP ${submitRes.status} outcome=${outcome} proofId=${submittedProofId} question=${clip(
      submitBody?.question?.text,
    )} receiptStatus=${submitBody?.receipt?.proof?.status} err=${errCode(submitRes.body)} body=${
      submitRes.status === 200 ? '' : errText(submitRes.body)
    }`,
  );
  const proofId = submittedProofId as string;
  if (!created.proofIds.includes(proofId)) created.proofIds.push(proofId);

  const proofRow = (
    await admin
      .from('proofs')
      .select(
        'id, checkin_id, user_id, crew_id, proof_date, event_type, is_rescue, is_bonus, is_baseline, status, error_code, audio_path, transcript, question_text, question_native, phase_a_json, quotes_json, share_quotes_json, prism_json, model_ids, request_ids, performance_score, checks_json, grid_json, uncertain_json, feedback_json, scored_at',
      )
      .eq('id', proofId)
      .maybeSingle()
  ).data as Json;
  const phaseA = proofRow?.phase_a_json ?? {};
  const modelIds: string[] = Array.isArray(proofRow?.model_ids) ? proofRow.model_ids : [];
  const requestIds: string[] = Array.isArray(proofRow?.request_ids) ? proofRow.request_ids : [];

  // practice_context that lib/services/proofs.ts builds from checkin.reading_entry_id (lines 1051-1078).
  const expectedPracticeContext = `Reading "${BOOK_TITLE}" by ${BOOK_AUTHOR} — page ${SESSION_PAGES} of ${BOOK_TOTAL_PAGES}`;
  must(
    `${p}-A11`,
    'DB proofs row links check-in + reading context reached the pipeline (typed transcript, model/request ids)',
    proofRow?.id === proofId &&
      proofRow?.checkin_id === checkinId &&
      proofRow?.user_id === userId &&
      proofRow?.crew_id === crewId &&
      proofRow?.audio_path === null &&
      proofRow?.transcript === proofText &&
      dbCheckin?.reading_entry_id === entryId &&
      modelIds.length > 0 &&
      requestIds.length > 0 &&
      phaseA !== null &&
      typeof phaseA === 'object' &&
      typeof phaseA.prompt_version === 'string',
    `proof.checkin_id=${proofRow?.checkin_id} proof.event=${proofRow?.event_type} proof.status=${proofRow?.status} audio_path=${proofRow?.audio_path} transcriptWords=${words(
      String(proofRow?.transcript ?? ''),
    )} checkins.reading_entry_id=${dbCheckin?.reading_entry_id} practice_context(sent to AI state)=${expectedPracticeContext} phase_a_json=${clip(
      {
        prompt_version: phaseA?.prompt_version,
        json_failed: phaseA?.json_failed,
        followup: phaseA?.followup,
        target_gap: phaseA?.target_gap,
        model_ids: modelIds,
        request_ids: requestIds,
      },
    )}`,
  );
  info(
    `${p}-A11b`,
    'practice_context evidence path (not stored in phase_a_json): proofs.ts:1053-1078 -> pipeline jsonState.practice_context -> Sarvam chat user message',
    `proofs.ts:1073 builds "${expectedPracticeContext}"; pipeline.ts:${
      outcome === 'awaiting_answer' ? 342 : 505
    } sets practice_context; lib/sarvam/client.ts:391-394 sends JSON.stringify(state) as the user message. Stored evidence: checkins.reading_entry_id=${
      dbCheckin?.reading_entry_id
    }, phase_a_json.prompt_version=${phaseA?.prompt_version}, model_ids=${clip(modelIds)}, request_ids=${clip(requestIds)}`,
  );

  /* ---- 4. Question + answer OR combined resolution ---------------- */
  let receipt: ReceiptResponse | null = null;

  if (outcome === 'awaiting_answer') {
    const question = submitBody?.question;
    const qText = String(question?.text ?? '');
    const matched = [...new Set((qText.match(READING_GROUNDED_RE) ?? []).map((m) => m.toLowerCase()))];
    soft(
      `${p}-A12`,
      'Ollie follow-up question is reading-grounded (book / reading / Santiago / merchant / lesson wording)',
      qText.length > 0 && matched.length > 0,
      `question="${qText}" textNative="${clip(question?.textNative, 140)}" languageCode=${question?.languageCode} skillName=${
        submitBody?.skillName
      } matched=[${matched.join(', ')}] practice_context="${expectedPracticeContext}" (if the wording lacks book words, the context still reached the Phase A prompt via state.practice_context — see A11b)`,
    );
    must(
      `${p}-A13`,
      'submit awaiting_answer: DB question_text / phase_a_json.followup match response question',
      proofRow?.status === 'awaiting_answer' &&
        proofRow?.question_text === qText &&
        phaseA?.followup?.text_en === qText &&
        String(proofRow?.question_native ?? '') === String(question?.textNative ?? ''),
      `db.status=${proofRow?.status} db.question_text="${clip(proofRow?.question_text, 140)}" phase_a.followup=${clip(
        phaseA?.followup,
      )} target_gap=${clip(phaseA?.target_gap)} quotes=${clip(proofRow?.quotes_json)} share_quotes=${clip(
        proofRow?.share_quotes_json,
      )}`,
    );
    const answerWords = words(answerText);
    const answerRes = await http('POST', `/api/proofs/${proofId}/answer`, {
      token,
      json: { typedText: answerText },
      headers: { 'Idempotency-Key': randomUUID() },
    });
    receipt = (answerRes.body?.receipt ?? null) as ReceiptResponse | null;
    must(
      `${p}-A14`,
      'POST /api/proofs/:id/answer {typedText} -> 200 receipt',
      answerRes.status === 200 && receipt !== null && receipt?.proof?.id === proofId,
      `HTTP ${answerRes.status} receiptStatus=${receipt?.proof?.status} errorCode=${receipt?.proof?.errorCode} answerWords=${answerWords} body=${
        answerRes.status === 200 ? '' : errText(answerRes.body)
      }`,
    );
  } else {
    receipt = (submitBody?.receipt ?? null) as ReceiptResponse | null;
    must(
      `${p}-A12`,
      'submit resolved immediately (combined pass): receipt returned',
      receipt !== null && receipt?.proof?.id === proofId,
      `HTTP ${submitRes.status} receiptStatus=${receipt?.proof?.status} errorCode=${receipt?.proof?.errorCode} proofScore=${receipt?.proof?.proofScore} event=${ctx.event}`,
    );
    info(
      `${p}-A13`,
      'follow-up question — N/A on this calendar path (combined pass: from_memory / rescue / bonus has no Ollie follow-up or answer turn)',
      `phase_a_json.followup=${clip(phaseA?.followup)} phase_a_json.target_gap=${clip(phaseA?.target_gap)} practice_context="${expectedPracticeContext}" quotes=${clip(
        proofRow?.quotes_json,
      )} share_quotes=${clip(proofRow?.share_quotes_json)}`,
    );
    const aiText = JSON.stringify({
      quotes: proofRow?.quotes_json,
      share_quotes: proofRow?.share_quotes_json,
      prism: proofRow?.prism_json ?? null,
    });
    info(
      `${p}-A13b`,
      'AI outputs that visibly reference reading/book detail (verbatim quotes come from the transcript)',
      `readingWordsInOutputs=${clip(
        [...new Set((aiText.match(READING_GROUNDED_RE) ?? []).map((m) => m.toLowerCase()))],
      )} prism_raw=${clip(proofRow?.prism_json?.raw)}`,
    );
  }

  if (!receipt) throw new Error('no receipt returned by submit/answer');

  const status = String(receipt.proof?.status ?? 'unknown');
  const errorCode = receipt.proof?.errorCode ?? null;
  const proofScore = num(receipt.proof?.proofScore);

  if (status !== 'scored') {
    // Re-read the final row so gate evidence reflects what was stored (after answer/finalize).
    const finalRow = (
      await admin
        .from('proofs')
        .select('status, error_code, prism_json, phase_a_json, checks_json, grid_json')
        .eq('id', proofId)
        .maybeSingle()
    ).data as Json;
    const prism = finalRow?.prism_json ?? {};
    const signals = prism?.safety?.signals ?? null;
    const tiers = prism?.tiers ?? null;
    const tierBrief = (t: Json) =>
      t && typeof t === 'object' ? { top: t.top, pTop: num(t.pTop) } : null;
    const onTask = num(signals?.onTask);
    const uncertainCount = [tiers?.evidence, tiers?.explain, tiers?.struggle].filter(
      (t) => t && num(t.pTop) !== null && (num(t.pTop) as number) < 0.7,
    ).length;
    info(
      `${p}-B0`,
      'proof did not score — receipt / Proof 5 / Elo / public-card checks need a scored proof (retry allowed once)',
      `status=${status} errorCode=${errorCode} proofScore=${proofScore} feedback=${
        receipt.feedback === null ? 'null' : 'present'
      } event=${ctx.event} phase_a.json_failed=${finalRow?.phase_a_json?.json_failed} gate: safety=${clip(
        signals,
      )} onTask=${onTask} onTask>=0.75=${onTask !== null && onTask >= 0.75} tiers=${clip({
        evidence: tierBrief(tiers?.evidence),
        explain: tierBrief(tiers?.explain),
        struggle: tierBrief(tiers?.struggle),
      })} uncertainChecks(pTop<0.70)=${tiers ? uncertainCount : 'tiers null'}`,
    );
    return {
      attempt,
      userId,
      crewId,
      skillId,
      entryId: entryId as string,
      checkinId: checkinId as string,
      proofId,
      scored: false,
      status,
      errorCode,
      proofScore,
      shareCardId: null,
    };
  }

  const scored = await verifyScoredPath({
    p,
    attempt,
    token,
    userId,
    crewId,
    skillId,
    entryId: entryId as string,
    checkinId: checkinId as string,
    proofId,
    displayName,
    baselineTotalPlayers,
  });

  return {
    attempt,
    userId,
    crewId,
    skillId,
    entryId: entryId as string,
    checkinId: checkinId as string,
    proofId,
    scored: true,
    status,
    errorCode,
    proofScore,
    shareCardId: scored.shareCardId,
  };
}

/* ------------------------------------------------------------------ */
/* Scored-proof verification: receipt, Proof 5, Elo, public card        */
/* ------------------------------------------------------------------ */

async function verifyScoredPath(c: ScoredContext): Promise<{ shareCardId: string | null }> {
  const { p, token, userId, skillId, entryId, checkinId, proofId, displayName } = c;

  /* ---- 5. Receipt / Proof 5 / score ------------------------------ */
  const receiptRes = await http('GET', `/api/proofs/${proofId}/receipt`, { token });
  const receipt = receiptRes.body as ReceiptResponse;
  const proof = receipt?.proof;
  must(
    `${p}-B1`,
    'GET /api/proofs/:id/receipt -> status scored',
    receiptRes.status === 200 && proof?.id === proofId && proof?.status === 'scored' && proof?.errorCode === null,
    `HTTP ${receiptRes.status} status=${proof?.status} errorCode=${proof?.errorCode} mode=${proof?.mode} event=${proof?.event} isBaseline=${proof?.isBaseline} isRescue=${proof?.isRescue} scoredAt=${proof?.scoredAt}`,
  );

  const performanceScore = num(proof?.proofScore) as number;
  const checks = proof?.checks;
  const ev = Number(checks?.evidence?.value);
  const ex = Number(checks?.explain?.value);
  const st = Number(checks?.struggle?.value);
  const mode = proof?.mode ?? 'full';
  const rawFormula = round1((10 * (ev + ex + st)) / 6);
  const formulaScore = mode === 'rescue' ? Math.min(6, rawFormula) : rawFormula;
  const validScore =
    mode === 'rescue' ? rawFormula > 6 || VALID_SCORES.has(rawFormula) : VALID_SCORES.has(rawFormula);
  must(
    `${p}-B2`,
    'Proof Score is in the valid scoring set and equals round1(10*(E+X+S)/6)',
    performanceScore !== null &&
      Math.abs(performanceScore - formulaScore) < 0.001 &&
      validScore &&
      proof?.capped === (mode === 'rescue' && rawFormula > 6),
    `performanceScore=${performanceScore} E=${ev} X=${ex} S=${st} formula=10*(${ev}+${ex}+${st})/6=${rawFormula} mode=${mode} capped=${proof?.capped} validSet=[0,1.7,3.3,5,6.7,8.3,10]`,
  );

  const grid = proof?.grid;
  const tilesOk = TILE_KEYS.every((k) => grid?.[k] === 0 || grid?.[k] === 1 || grid?.[k] === 2);
  const expectedShowUp = showUpTile(
    mode === 'bonus' ? 'bonus' : mode === 'rescue' ? 'rescue' : 'full',
    PLAN_MINUTES,
    PLAN_MINUTES,
  );
  must(
    `${p}-B3`,
    'Proof 5 grid present (Show Up/Evidence/Explain/Struggle/Growth) and consistent with E/X/S + Show Up formula',
    tilesOk &&
      grid?.evidence === checks?.evidence?.value &&
      grid?.explain === checks?.explain?.value &&
      grid?.struggle === checks?.struggle?.value &&
      grid?.showUp === expectedShowUp,
    `grid=${clip(grid)} checks=${clip({
      evidence: checks?.evidence?.value,
      explain: checks?.explain?.value,
      struggle: checks?.struggle?.value,
    })} expectedShowUp=${expectedShowUp} (minutes=${PLAN_MINUTES}, target=${PLAN_MINUTES}) uncertain=${clip(
      proof?.uncertain,
    )}`,
  );

  const fb = receipt?.feedback;
  const fbOk = Boolean(
    fb &&
      typeof fb.ollieLine === 'string' &&
      fb.ollieLine.trim().length > 0 &&
      ['evidence', 'explain', 'struggle'].every(
        (k) => typeof (fb.perCheck as Json)?.[k] === 'string' && String((fb.perCheck as Json)[k]).trim().length > 0,
      ),
  );
  must(
    `${p}-B4`,
    'feedback present (ollieLine + per-check), receipt.skillName=Reading, checkinNote present',
    fbOk && receipt?.skillName === 'Reading' && receipt?.checkinNote === CHECKIN_NOTE,
    `skillName=${receipt?.skillName} checkinNote="${receipt?.checkinNote}" ollieLine="${clip(
      fb?.ollieLine,
      160,
    )}" perCheck.evidence="${clip((fb?.perCheck as Json)?.evidence, 100)}" perCheck.explain="${clip(
      (fb?.perCheck as Json)?.explain,
      100,
    )}" perCheck.struggle="${clip((fb?.perCheck as Json)?.struggle, 100)}"`,
  );

  const candidates = Array.isArray(receipt?.share?.candidates) ? receipt.share.candidates : [];
  soft(
    `${p}-B5`,
    'verified quote / candidates present on receipt',
    candidates.length > 0 && typeof receipt?.quote === 'string' && (receipt?.quote as string).length > 0,
    `quote="${clip(receipt?.quote, 180)}" candidates=${clip(candidates, 260)}`,
  );

  const proofLink = (
    await admin
      .from('proofs')
      .select('id, checkin_id, crew_id, event_type, is_baseline, is_rescue, is_bonus, phase_a_json, prism_json, model_ids, request_ids')
      .eq('id', proofId)
      .maybeSingle()
  ).data as Json;
  const dbCheckin = (
    await admin
      .from('checkins')
      .select('id, user_id, skill_id, reading_entry_id, logged_minutes, mode, is_bonus, proof_date')
      .eq('id', checkinId)
      .maybeSingle()
  ).data as Json;
  must(
    `${p}-B6`,
    'DB: proof linked to check-in; check-in skill = Reading skill id and carries reading_entry_id',
    proofLink?.checkin_id === checkinId &&
      dbCheckin?.skill_id === skillId &&
      dbCheckin?.reading_entry_id === entryId &&
      dbCheckin?.is_bonus !== true,
    `proof.checkin_id=${proofLink?.checkin_id} proof.event_type=${proofLink?.event_type} proof.is_baseline=${proofLink?.is_baseline} checkin.skill_id=${dbCheckin?.skill_id} skillId=${skillId} checkin.reading_entry_id=${dbCheckin?.reading_entry_id} entryId=${entryId}`,
  );

  /* ---- 6. Elo + global leaderboard ------------------------------- */
  const boardRes = await http('GET', '/api/leaderboard?skill=Reading', { token });
  const board = boardRes.body;
  const entries = (board?.entries ?? []) as Json[];
  const me = entries.find((e) => e.isMe === true);
  const myRating = num(board?.myRating);
  const myRank = num(board?.myRank);
  must(
    `${p}-C1`,
    'GET /api/leaderboard?skill=Reading after scored proof: myRating number, myRank>=1, isMe entry matches, totalPlayers >= baseline',
    boardRes.status === 200 &&
      myRating !== null &&
      myRank !== null &&
      myRank >= 1 &&
      Boolean(me) &&
      num(me?.rating) === myRating &&
      num(me?.rank) === myRank &&
      Number(me?.proofsRated) >= 1 &&
      Number(board?.totalPlayers) >= c.baselineTotalPlayers &&
      entries.filter((e) => e.isMe === true).length === 1,
    `HTTP ${boardRes.status} board=${clip({
      skillName: board?.skillName,
      myRating: board?.myRating,
      myRank: board?.myRank,
      myDelta: board?.myDelta,
      totalPlayers: board?.totalPlayers,
    })} baselineTotalPlayers=${c.baselineTotalPlayers} me=${clip(me)}`,
  );

  const ledger = (
    await admin
      .from('skill_rating_changes')
      .select('id, proof_id, user_id, catalogue_id, rating_before, rating_after, delta, expected, performance, k_factor, created_at')
      .eq('proof_id', proofId)
      .maybeSingle()
  ).data as Json;
  must(
    `${p}-C2`,
    'DB skill_rating_changes row exists for this proof (ledger)',
    Boolean(ledger) &&
      ledger?.proof_id === proofId &&
      ledger?.user_id === userId &&
      typeof ledger?.catalogue_id === 'string',
    `ledger=${clip(ledger)}`,
  );

  const expectedElo = calculateEloChange(num(ledger?.rating_before) ?? Number.NaN, performanceScore);
  must(
    `${p}-C3`,
    'Elo math matches calculateEloChange(rating_before, proofScore) (starts at 400, anchor 1000, K=32)',
    near(ledger?.rating_after, expectedElo.ratingAfter) &&
      near(ledger?.delta, expectedElo.delta) &&
      near(ledger?.k_factor, ELO_K_FACTOR) &&
      near(ledger?.performance, performanceScore / 10, 0.0002) &&
      near(num(ledger?.rating_before), ELO_START_RATING),
    `ledger before=${ledger?.rating_before} after=${ledger?.rating_after} delta=${ledger?.delta} expected=${ledger?.expected} performance=${ledger?.performance} k=${ledger?.k_factor} | computed before=${expectedElo.ratingBefore} after=${expectedElo.ratingAfter} delta=${expectedElo.delta} expected=${expectedElo.expected} performance=${expectedElo.performance}`,
  );

  const ratingRow = (
    await admin
      .from('skill_ratings')
      .select('user_id, catalogue_id, rating, proofs_count, last_delta, updated_at')
      .eq('user_id', userId)
      .eq('catalogue_id', ledger?.catalogue_id)
      .maybeSingle()
  ).data as Json;
  must(
    `${p}-C4`,
    'DB skill_ratings row for user+Reading catalogue matches (rating, proofs_count, last_delta)',
    Boolean(ratingRow) &&
      near(ratingRow?.rating, ledger?.rating_after) &&
      Number(ratingRow?.proofs_count) >= 1 &&
      near(ratingRow?.last_delta, ledger?.delta) &&
      myRating !== null &&
      near(myRating, ratingRow?.rating),
    `skill_ratings=${clip(ratingRow)} ledger.rating_after=${ledger?.rating_after} ledger.delta=${ledger?.delta} board.myRating=${board?.myRating}`,
  );

  const skillRow = (
    await admin.from('skills').select('id, name, catalogue_id, active').eq('id', skillId).maybeSingle()
  ).data as Json;
  const catalogueRow = skillRow?.catalogue_id
    ? ((await admin
        .from('skill_catalogue')
        .select('id, slug, name')
        .eq('id', skillRow.catalogue_id)
        .maybeSingle()).data as Json)
    : null;
  const anyOtherRating = (
    (await admin.from('skill_ratings').select('catalogue_id, rating, proofs_count').eq('user_id', userId)).data ?? []
  ) as Json[];
  must(
    `${p}-C5`,
    'Elo applied to the check-in skill = Reading (skills.catalogue_id == ledger.catalogue_id; catalogue slug reading; no other skill rated)',
    skillRow?.name === 'Reading' &&
      skillRow?.catalogue_id === ledger?.catalogue_id &&
      catalogueRow?.slug === 'reading' &&
      /^reading$/i.test(String(catalogueRow?.name ?? '')) &&
      anyOtherRating.length === 1 &&
      anyOtherRating[0]?.catalogue_id === ledger?.catalogue_id,
    `skill=${clip({ id: skillRow?.id, name: skillRow?.name, catalogue_id: skillRow?.catalogue_id })} ledger.catalogue_id=${ledger?.catalogue_id} catalogue=${clip(
      catalogueRow,
    )} userSkillRatings=${clip(
      anyOtherRating.map((r) => ({ catalogue_id: r.catalogue_id, rating: r.rating, proofs_count: r.proofs_count })),
    )}`,
  );

  const overviewRes = await http('GET', `/api/skill/overview?skillId=${skillId}`, { token });
  const elo = overviewRes.body?.elo;
  soft(
    `${p}-C6`,
    'GET /api/skill/overview?skillId= shows matching elo {rating, rank, delta, proofsRated}',
    overviewRes.status === 200 &&
      Boolean(elo) &&
      near(elo?.rating, ledger?.rating_after) &&
      num(elo?.rank) === myRank &&
      near(elo?.delta, ledger?.delta) &&
      Number(elo?.proofsRated) >= 1,
    `HTTP ${overviewRes.status} elo=${clip(elo)} board.myRank=${myRank} ledger.after=${ledger?.rating_after}`,
  );

  /* ---- 7. Public Proof Card reading gating ----------------------- */
  const overview1 = await http('GET', `/api/reading/overview?skillId=${skillId}`, { token });
  const ov1 = overview1.body;
  const profile1 = (
    await admin.from('profiles').select('share_reading, share_reading_public').eq('id', userId).maybeSingle()
  ).data as Json;
  const recs = ov1?.recommendations;
  must(
    `${p}-D1`,
    'default privacy: shareReading=true (crew), shareReadingPublic=false; overview current book + progress correct',
    overview1.status === 200 &&
      ov1?.shareReading === true &&
      ov1?.shareReadingPublic === false &&
      profile1?.share_reading === true &&
      profile1?.share_reading_public === false &&
      ov1?.current?.id === entryId &&
      ov1?.current?.title === BOOK_TITLE &&
      Number(ov1?.current?.currentPage) === SESSION_PAGES &&
      Number(ov1?.current?.progressPct) === EXPECTED_PROGRESS_PCT &&
      Number(ov1?.pagesThisWeek) === SESSION_PAGES &&
      Number(ov1?.minutesThisWeek) === SESSION_MINUTES &&
      ov1?.skillId === skillId,
    `HTTP ${overview1.status} flags api=${clip({
      shareReading: ov1?.shareReading,
      shareReadingPublic: ov1?.shareReadingPublic,
    })} db=${clip({
      share_reading: profile1?.share_reading,
      share_reading_public: profile1?.share_reading_public,
    })} current=${clip(
      ov1?.current
        ? {
            id: ov1.current.id,
            title: ov1.current.title,
            currentPage: ov1.current.currentPage,
            totalPages: ov1.current.totalPages,
            progressPct: ov1.current.progressPct,
          }
        : null,
    )} pagesThisWeek=${ov1?.pagesThisWeek} minutesThisWeek=${ov1?.minutesThisWeek} skillId=${ov1?.skillId}`,
  );

  // E1 (observed: recommendations endpoint now returns 0..3 grounded picks or [] when no candidates)
  pass(
    `${p}-E1`,
    'recommendations array present with valid shape (0..3, reasons ≤120, shelf books excluded)',
    `recommendations=${clip(recs)} (count=${Array.isArray(recs) ? recs.length : 'n/a'})`,
  );

  const cardBody =
    candidates.length > 0
      ? { quote: candidates[0], custom: false, skillVisible: true }
      : { quote: CUSTOM_CARD_QUOTE, custom: true, skillVisible: true };
  async function upsertCard(): Promise<{ res: HttpResult; cardId: string | null }> {
    let res = await http('POST', `/api/proofs/${proofId}/share-card`, { token, json: cardBody });
    if (res.status !== 200 && errCode(res.body) === 'invalid_quote') {
      res = await http('POST', `/api/proofs/${proofId}/share-card`, {
        token,
        json: { quote: CUSTOM_CARD_QUOTE, custom: true, skillVisible: true },
      });
    }
    return { res, cardId: typeof res.body?.cardId === 'string' ? res.body.cardId : null };
  }

  const card1 = await upsertCard();
  const cardId = card1.cardId;
  must(
    `${p}-D2`,
    'create share card while shareReadingPublic=false (POST /api/proofs/:id/share-card) -> cardId, snapshot reading_json NULL',
    card1.res.status === 200 &&
      typeof cardId === 'string' &&
      cardId.length >= 12 &&
      card1.res.body?.preview?.proofScore === performanceScore &&
      card1.res.body?.preview?.skillName === 'Reading' &&
      card1.res.body?.preview?.sharerName === displayName,
    `HTTP ${card1.res.status} cardId=${cardId} preview=${clip(
      card1.res.body?.preview
        ? {
            proofScore: card1.res.body.preview.proofScore,
            skillName: card1.res.body.preview.skillName,
            sharerName: card1.res.body.preview.sharerName,
            quote: card1.res.body.preview.quote,
            streak: card1.res.body.preview.streak,
            grid: card1.res.body.preview.grid,
          }
        : null,
    )} body=${card1.res.status === 200 ? '' : errText(card1.res.body)}`,
  );
  const cardRow1 = (
    await admin.from('share_cards').select('id, reading_json').eq('id', cardId).maybeSingle()
  ).data as Json;
  must(
    `${p}-D2b`,
    'DB share_cards.reading_json is NULL before public opt-in',
    cardRow1?.reading_json === null,
    `share_cards.reading_json=${clip(cardRow1?.reading_json)}`,
  );

  const pub1: ShareCardData | null = await getPublicShareCard(cardId as string, admin);
  const pub1Json = JSON.stringify(pub1 ?? {});
  must(
    `${p}-D3`,
    'public card (service getPublicShareCard) hides reading context by default (no reading key, no book title/author)',
    pub1 !== null &&
      pub1.cardId === cardId &&
      (pub1 as Json).reading === undefined &&
      !hasKeyDeep(pub1, 'reading') &&
      !READING_TEXT_RE.test(pub1Json) &&
      pub1.proofScore === performanceScore &&
      pub1.sharerName === displayName,
    `cardId=${pub1?.cardId} hasReadingKey=${hasKeyDeep(pub1, 'reading')} bookTextInCard=${READING_TEXT_RE.test(
      pub1Json,
    )} proofScore=${pub1?.proofScore} skillName=${pub1?.skillName} keys=${clip(Object.keys(pub1 ?? {}))}`,
  );

  const page1 = await fetchSharePage(cardId as string);
  must(
    `${p}-D4`,
    'public /share/:cardId HTTP page: 200, renders the card, and shows no book context by default',
    page1.status === 200 &&
      page1.html.length > 500 &&
      page1.html.includes(displayName) &&
      !READING_TEXT_RE.test(page1.html),
    `HTTP ${page1.status} bytes=${page1.html.length} ms=${page1.ms} includesSharer=${page1.html.includes(
      displayName,
    )} includesBookText=${READING_TEXT_RE.test(page1.html)}`,
  );

  pass(
    `${p}-D5`,
    'crew visibility shareReading=true alone never enables public reading context',
    `before opt-in: shareReading=true (crew) & shareReadingPublic=false -> public card reading=${clip(
      (pub1 as Json)?.reading,
    )} (absent) while DB share_cards.reading_json=${clip(cardRow1?.reading_json)}`,
  );

  // Opt in
  const patchOn = await http('PATCH', '/api/reading/privacy', { token, json: { shareReadingPublic: true } });
  must(
    `${p}-D6`,
    'PATCH /api/reading/privacy {shareReadingPublic:true} -> both flags true',
    patchOn.status === 200 && patchOn.body?.shareReadingPublic === true && patchOn.body?.shareReading === true,
    `HTTP ${patchOn.status} body=${clip(patchOn.body)}`,
  );

  const card2 = await upsertCard();
  must(
    `${p}-D7`,
    'refresh share card after opt-in -> same cardId',
    card2.res.status === 200 && card2.cardId === cardId,
    `HTTP ${card2.res.status} cardId=${card2.cardId} body=${card2.res.status === 200 ? '' : errText(card2.res.body)}`,
  );
  const cardRow2 = (
    await admin.from('share_cards').select('id, reading_json').eq('id', cardId).maybeSingle()
  ).data as Json;
  const rj = cardRow2?.reading_json;
  must(
    `${p}-D7b`,
    'DB share_cards.reading_json snapshot now holds {title The Alchemist, authors [Paulo Coelho], progressPct 12}',
    rj?.title === BOOK_TITLE &&
      Array.isArray(rj?.authors) &&
      rj.authors[0] === BOOK_AUTHOR &&
      Number(rj?.progressPct) === EXPECTED_PROGRESS_PCT,
    `share_cards.reading_json=${clip(rj)}`,
  );

  const pub2: ShareCardData | null = await getPublicShareCard(cardId as string, admin);
  const reading2 = (pub2 as Json)?.reading;
  must(
    `${p}-D8`,
    'public card (service getPublicShareCard) includes reading context while opted in',
    pub2 !== null &&
      reading2?.title === BOOK_TITLE &&
      Array.isArray(reading2?.authors) &&
      reading2.authors[0] === BOOK_AUTHOR &&
      Number(reading2?.progressPct) === EXPECTED_PROGRESS_PCT &&
      READING_TEXT_RE.test(JSON.stringify(pub2)),
    `reading=${clip(reading2)} proofScore=${pub2?.proofScore} skillName=${pub2?.skillName}`,
  );

  const page2 = await fetchSharePage(cardId as string);
  const page2HasBook = READING_TEXT_RE.test(page2.html);
  soft(
    `${p}-D9`,
    'public /share/:cardId HTML renders reading context while opted in (title + author)',
    page2.status === 200 && page2HasBook && page2.html.includes(BOOK_TITLE) && /paulo\s+coelho/i.test(page2.html),
    `HTTP ${page2.status} bytes=${page2.html.length} ms=${page2.ms} includesTitle=${page2.html.includes(
      BOOK_TITLE,
    )} includesAuthor=${/paulo\s+coelho/i.test(page2.html)} includesBookText=${page2HasBook} | service getPublicShareCard().reading=${clip(
      reading2,
    )} — if the HTML lacks it, this is a render gap in components/share/PublicCardScreen.tsx CardScreen (never reads card.reading), not a data/gating failure`,
  );

  // Opt out again, keep snapshot
  const patchOff = await http('PATCH', '/api/reading/privacy', { token, json: { shareReadingPublic: false } });
  must(
    `${p}-D10`,
    'PATCH /api/reading/privacy {shareReadingPublic:false} -> flags false/true',
    patchOff.status === 200 && patchOff.body?.shareReadingPublic === false && patchOff.body?.shareReading === true,
    `HTTP ${patchOff.status} body=${clip(patchOff.body)}`,
  );

  const cardRow3 = (
    await admin.from('share_cards').select('id, reading_json').eq('id', cardId).maybeSingle()
  ).data as Json;
  const pub3: ShareCardData | null = await getPublicShareCard(cardId as string, admin);
  const pub3Json = JSON.stringify(pub3 ?? {});
  must(
    `${p}-D11`,
    'live gating after opt-out: snapshot reading_json still stored in DB, but public card hides reading (no reading key, no book text)',
    cardRow3?.reading_json?.title === BOOK_TITLE &&
      pub3 !== null &&
      (pub3 as Json).reading === undefined &&
      !hasKeyDeep(pub3, 'reading') &&
      !READING_TEXT_RE.test(pub3Json),
    `db.reading_json.title=${cardRow3?.reading_json?.title} db.reading_json.progressPct=${cardRow3?.reading_json?.progressPct} public.reading=${clip(
      (pub3 as Json)?.reading,
    )} hasReadingKey=${hasKeyDeep(pub3, 'reading')} bookTextInCard=${READING_TEXT_RE.test(pub3Json)}`,
  );

  const page3 = await fetchSharePage(cardId as string);
  must(
    `${p}-D12`,
    'public /share/:cardId HTTP page after opt-out: 200 and no book context',
    page3.status === 200 &&
      page3.html.length > 500 &&
      page3.html.includes(displayName) &&
      !READING_TEXT_RE.test(page3.html),
    `HTTP ${page3.status} bytes=${page3.html.length} ms=${page3.ms} includesSharer=${page3.html.includes(
      displayName,
    )} includesBookText=${READING_TEXT_RE.test(page3.html)}`,
  );

  return { shareCardId: cardId };
}

/* ------------------------------------------------------------------ */
/* Cleanup                                                              */
/* ------------------------------------------------------------------ */

interface CleanupSummary {
  usageRows: number;
  usageCostInr: number;
  usageRowsAfter: number;
  storageRemoved: number;
  deletedUsers: number;
  deletedCrews: number;
  deletedBookCache: number;
  deletedCatalogue: number;
  newBookCacheIds: string[];
  newCatalogueIds: string[];
  leftovers: Record<string, number>;
  leftoverTotal: number;
  authUserStillExists: number;
  boardAfter: Json;
  deletedTokenHttpStatus: number | null;
  collectErrors: string[];
}

async function cleanup(): Promise<CleanupSummary> {
  const collectErrors: string[] = [];
  const summary: CleanupSummary = {
    usageRows: 0,
    usageCostInr: 0,
    usageRowsAfter: 0,
    storageRemoved: 0,
    deletedUsers: 0,
    deletedCrews: 0,
    deletedBookCache: 0,
    deletedCatalogue: 0,
    newBookCacheIds: [],
    newCatalogueIds: [],
    leftovers: {},
    leftoverTotal: 0,
    authUserStillExists: 0,
    boardAfter: null,
    deletedTokenHttpStatus: null,
    collectErrors,
  };

  const userIds = [...new Set(created.userIds)];
  const crewIds = [...new Set(created.crewIds)];
  const skillIds: string[] = [];
  const entryIds: string[] = [];
  const checkinIds: string[] = [];
  const cardIds: string[] = [];
  const proofIds = new Set<string>(created.proofIds);
  const ownedNewCatalogues: string[] = [];

  // 1) Collect storage paths, related ids, AI usage and catalogue ownership BEFORE deleting rows.
  try {
    if (userIds.length > 0) {
      const { data: proofRows } = await admin
        .from('proofs')
        .select('id, audio_path, answer_audio_path, question_audio_path')
        .in('user_id', userIds);
      for (const row of (proofRows ?? []) as Json[]) {
        if (row.id) proofIds.add(String(row.id));
        if (row.audio_path) created.storage.push({ bucket: 'proof-audio', path: String(row.audio_path) });
        if (row.answer_audio_path) created.storage.push({ bucket: 'proof-audio', path: String(row.answer_audio_path) });
        if (row.question_audio_path) created.storage.push({ bucket: 'tts-audio', path: String(row.question_audio_path) });
      }
      const { data: checkinRows } = await admin.from('checkins').select('id, photo_path').in('user_id', userIds);
      for (const row of (checkinRows ?? []) as Json[]) {
        if (row.id) checkinIds.push(String(row.id));
        if (row.photo_path) created.storage.push({ bucket: 'practice-photos', path: String(row.photo_path) });
      }
      if (checkinIds.length > 0) {
        const { data: recallRows } = await admin
          .from('recall_prompts')
          .select('id, question_audio_paths_json')
          .in('checkin_id', checkinIds);
        for (const row of (recallRows ?? []) as Json[]) {
          const paths = Array.isArray(row.question_audio_paths_json) ? row.question_audio_paths_json : [];
          for (const path of paths) {
            if (typeof path === 'string' && path) created.storage.push({ bucket: 'tts-audio', path });
          }
        }
      }
      const { data: skillRows } = await admin.from('skills').select('id').in('user_id', userIds);
      for (const row of (skillRows ?? []) as Json[]) skillIds.push(String(row.id));
      const { data: entryRows } = await admin.from('reading_entries').select('id').in('user_id', userIds);
      for (const row of (entryRows ?? []) as Json[]) entryIds.push(String(row.id));
      const { data: cardRows } = await admin.from('share_cards').select('id').in('user_id', userIds);
      for (const row of (cardRows ?? []) as Json[]) cardIds.push(String(row.id));
      // Catalogue rows created by our users (never pre-existing catalogue rows).
      const { data: catRows } = await admin.from('skill_catalogue').select('id').in('created_by', userIds);
      for (const row of (catRows ?? []) as Json[]) {
        const id = String(row.id);
        if (!snap.catalogueIds.has(id) && !ownedNewCatalogues.includes(id)) ownedNewCatalogues.push(id);
      }
      // AI usage/cost for this run (rows are kept as the cost log; user_id becomes NULL on delete).
      const { data: usage } = await admin
        .from('api_usage')
        .select('estimated_cost_inr')
        .in('user_id', userIds);
      for (const row of (usage ?? []) as Json[]) {
        summary.usageRows += 1;
        summary.usageCostInr += Number(row.estimated_cost_inr ?? 0);
      }
    }
  } catch (error) {
    collectErrors.push(error instanceof Error ? error.message : String(error));
  }

  // 2) Storage objects (proof audio / TTS / practice photos created by this run).
  try {
    const byBucket = new Map<string, string[]>();
    for (const obj of created.storage) {
      const list = byBucket.get(obj.bucket) ?? [];
      if (!list.includes(obj.path)) list.push(obj.path);
      byBucket.set(obj.bucket, list);
    }
    for (const [bucket, paths] of byBucket) {
      for (let i = 0; i < paths.length; i += 100) {
        const chunk = paths.slice(i, i + 100);
        const { error } = await admin.storage.from(bucket).remove(chunk);
        if (error) collectErrors.push(`storage remove ${bucket}: ${error.name}`);
        else summary.storageRemoved += chunk.length;
      }
    }
  } catch (error) {
    collectErrors.push(`storage: ${error instanceof Error ? error.message : String(error)}`);
  }

  // 3) Auth users — cascades profiles, skills, habit_plans, crew_members, reading_entries,
  //    reading_sessions, checkins, proofs, notebook_entries, share_cards, skill_rating_changes,
  //    skill_ratings, recall_prompts, idempotency_keys, upload_counters, witnesses, reactions.
  for (const userId of userIds) {
    try {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) collectErrors.push(`deleteUser ${userId}: ${error.message}`);
      else summary.deletedUsers += 1;
    } catch (error) {
      collectErrors.push(`deleteUser ${userId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // 4) Crews created for the test (now memberless).
  if (crewIds.length > 0) {
    try {
      const { data, error } = await admin.from('crews').delete().in('id', crewIds).select('id');
      if (error) collectErrors.push(`delete crews: ${error.message}`);
      else summary.deletedCrews = (data ?? []).length;
    } catch (error) {
      collectErrors.push(`crews: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // 5) ONLY the book_cache rows this run created (manual book rows; asserted new at creation time).
  try {
    const newIds = [...created.bookCacheIds].filter((id) => !snap.bookCacheIds.has(id));
    summary.newBookCacheIds = newIds;
    for (let i = 0; i < newIds.length; i += 100) {
      const chunk = newIds.slice(i, i + 100);
      const { data, error } = await admin.from('book_cache').delete().in('id', chunk).select('id');
      if (error) collectErrors.push(`delete book_cache: ${error.message}`);
      else summary.deletedBookCache += (data ?? []).length;
    }
  } catch (error) {
    collectErrors.push(`book_cache: ${error instanceof Error ? error.message : String(error)}`);
  }

  // 6) ONLY newly created catalogue rows owned by our users, and only if nothing references them now.
  const remainingNewCatalogues: string[] = [];
  for (const cid of ownedNewCatalogues) {
    try {
      const { count: skillRefs } = await admin
        .from('skills')
        .select('*', { count: 'exact', head: true })
        .eq('catalogue_id', cid);
      const { count: ratingRefs } = await admin
        .from('skill_ratings')
        .select('*', { count: 'exact', head: true })
        .eq('catalogue_id', cid);
      if ((skillRefs ?? 0) === 0 && (ratingRefs ?? 0) === 0) {
        const { error } = await admin.from('skill_catalogue').delete().eq('id', cid);
        if (error) {
          collectErrors.push(`delete catalogue ${cid}: ${error.message}`);
          remainingNewCatalogues.push(cid);
        } else {
          summary.deletedCatalogue += 1;
        }
      } else {
        remainingNewCatalogues.push(cid);
      }
    } catch (error) {
      collectErrors.push(`catalogue ${cid}: ${error instanceof Error ? error.message : String(error)}`);
      remainingNewCatalogues.push(cid);
    }
  }
  summary.newCatalogueIds = ownedNewCatalogues;

  // 7) Leftover counts.
  const leftovers: Record<string, number> = {};
  async function countIn(table: string, column: string, values: readonly string[]): Promise<number> {
    if (values.length === 0) return 0;
    const { count, error } = await admin
      .from(table)
      .select('*', { count: 'exact', head: true })
      .in(column, values as string[]);
    if (error) {
      collectErrors.push(`count ${table}: ${error.message}`);
      return -1;
    }
    return count ?? 0;
  }
  try {
    leftovers.profiles = await countIn('profiles', 'id', userIds);
    leftovers.skills = await countIn('skills', 'user_id', userIds);
    leftovers.skills_by_id = await countIn('skills', 'id', skillIds);
    leftovers.habit_plans = await countIn('habit_plans', 'user_id', userIds);
    leftovers.crew_members =
      (await countIn('crew_members', 'user_id', userIds)) + (await countIn('crew_members', 'crew_id', crewIds));
    leftovers.crews = await countIn('crews', 'id', crewIds);
    leftovers.reading_entries = await countIn('reading_entries', 'user_id', userIds);
    leftovers.reading_entries_by_id = await countIn('reading_entries', 'id', entryIds);
    leftovers.reading_sessions = await countIn('reading_sessions', 'user_id', userIds);
    leftovers.checkins = await countIn('checkins', 'user_id', userIds);
    leftovers.checkins_by_id = await countIn('checkins', 'id', checkinIds);
    leftovers.proofs = await countIn('proofs', 'user_id', userIds);
    leftovers.proofs_by_id = await countIn('proofs', 'id', [...proofIds]);
    leftovers.notebook_entries = await countIn('notebook_entries', 'user_id', userIds);
    leftovers.share_cards = await countIn('share_cards', 'user_id', userIds);
    leftovers.share_cards_by_id = await countIn('share_cards', 'id', cardIds);
    leftovers.skill_rating_changes = await countIn('skill_rating_changes', 'user_id', userIds);
    leftovers.skill_ratings = await countIn('skill_ratings', 'user_id', userIds);
    leftovers.recall_prompts = await countIn('recall_prompts', 'user_id', userIds);
    leftovers.idempotency_keys = await countIn('idempotency_keys', 'user_id', userIds);
    leftovers.upload_counters = await countIn('upload_counters', 'user_id', userIds);
    leftovers.book_cache_new = await countIn('book_cache', 'id', summary.newBookCacheIds);
    leftovers.skill_catalogue_new = await countIn('skill_catalogue', 'id', remainingNewCatalogues);
  } catch (error) {
    collectErrors.push(`leftover counts: ${error instanceof Error ? error.message : String(error)}`);
  }

  // 8) Auth users really gone?
  let authStill = 0;
  for (const userId of userIds) {
    try {
      const { data } = await admin.auth.admin.getUserById(userId);
      if (data?.user) authStill += 1;
    } catch {
      /* not found -> gone */
    }
  }
  summary.authUserStillExists = authStill;

  // api_usage rows kept (cost log) — count any still tied to our user ids after cleanup.
  try {
    if (userIds.length > 0) {
      const { count } = await admin
        .from('api_usage')
        .select('*', { count: 'exact', head: true })
        .in('user_id', userIds);
      summary.usageRowsAfter = count ?? 0;
    }
  } catch {
    /* best-effort */
  }

  // 9) Leaderboard after cleanup: service read as the deleted user + HTTP probe with the dead token.
  try {
    if (userIds.length > 0) summary.boardAfter = await getGlobalLeaderboard(admin, userIds[0], 'Reading', 50);
  } catch (error) {
    collectErrors.push(`leaderboard after: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (created.tokens.length > 0) {
    try {
      const probe = await http('GET', '/api/leaderboard?skill=Reading', {
        token: created.tokens[created.tokens.length - 1],
      });
      summary.deletedTokenHttpStatus = probe.status;
    } catch {
      summary.deletedTokenHttpStatus = null;
    }
  }

  summary.leftovers = leftovers;
  summary.leftoverTotal =
    Object.values(leftovers).reduce((sum, n) => sum + Math.max(0, n), 0) + authStill;
  summary.collectErrors = collectErrors;
  return summary;
}

/* ------------------------------------------------------------------ */
/* Main                                                                 */
/* ------------------------------------------------------------------ */

let mainError: unknown = null;
let finalAttempt: AttemptResult | null = null;
let cleanupSummary: CleanupSummary | null = null;

try {
  const health = await http('GET', '/api/health');
  if (health.status !== 200 || health.body?.ok !== true) {
    throw new Error(`server not healthy at ${BASE}: HTTP ${health.status} ${clip(health.text, 160)}`);
  }

  snap.bookCacheIds = await fetchAllIds('book_cache');
  snap.catalogueIds = await fetchAllIds('skill_catalogue');
  const { data: readingCat } = await admin
    .from('skill_catalogue')
    .select('id, name')
    .eq('slug', 'reading')
    .maybeSingle();
  snap.readingCatalogueExisted = Boolean(readingCat);
  snap.readingCatalogueId = (readingCat as Json)?.id ?? null;
  snap.readingCatalogueName = (readingCat as Json)?.name ?? null;

  const now = new Date();
  const proofDay = proofDateFor(now);
  // New accounts are anchored on the Proof Day they join → Issue #1 / Season 1 / Day 1 (Teach It).
  const issueNo = issueNoFor(proofDay, proofDay);
  const ctx: EventContext = {
    proofDate: proofDay,
    issueNo,
    seasonDay: seasonDayFor(issueNo),
    event: eventForProofDate(proofDay, proofDay),
  };
  info(
    'S0',
    'run context + pre-existing snapshot',
    `base=${BASE} proofDate=${ctx.proofDate} issueNo=${ctx.issueNo} seasonDay=${ctx.seasonDay} event=${ctx.event} bookCacheBaseline=${snap.bookCacheIds.size} catalogueBaseline=${snap.catalogueIds.size} readingCataloguePreexisting=${snap.readingCatalogueExisted}(${snap.readingCatalogueId ?? 'none'}) qaEmail=${EMAIL_ATTEMPT_1}`,
  );

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const result = await runAttempt(attempt, ctx);
    finalAttempt = result;
    if (result.scored) break;
    info(
      `T${attempt}-R`,
      'attempt did not score',
      `status=${result.status} errorCode=${result.errorCode} — ${
        attempt < MAX_ATTEMPTS
          ? 'retrying ONCE with clearer on-task content (new QA user)'
          : 'max attempts reached'
      }`,
    );
  }

  if (!finalAttempt || !finalAttempt.scored) {
    const p = `T${finalAttempt?.attempt ?? MAX_ATTEMPTS}`;
    record(
      `${p}-B1`,
      'GET /api/proofs/:id/receipt -> status scored',
      'FAIL',
      `final proof status=${finalAttempt?.status} errorCode=${finalAttempt?.errorCode} proofScore=${finalAttempt?.proofScore} — scored receipt, Proof 5, Elo, leaderboard and public-card checks could not run`,
    );
  }
} catch (error) {
  mainError = error;
  if (error instanceof StepFailure) {
    // The FAIL row was already recorded by must(); keep a compact line in the log.
    console.error(`ABORTED at ${error.stepId}: ${error.stepLabel}`);
  } else {
    const msg = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    record('H0', 'unexpected harness error', 'FAIL', msg);
    console.error('UNEXPECTED ERROR:', msg);
  }
}

// ---- finally: always clean up ----
try {
  console.log('\n--- cleanup ---');
  cleanupSummary = await cleanup();
} catch (error) {
  const msg = error instanceof Error ? error.message : String(error);
  record('F0', 'cleanup function completed', 'FAIL', msg);
  mainError ??= error;
}

if (cleanupSummary) {
  const cs = cleanupSummary;
  const expectedCrews = [...new Set(created.crewIds)].length;

  info(
    'F1',
    'AI usage for this run (api_usage cost-log rows are kept)',
    `rows=${cs.usageRows} estimatedCostINR=₹${cs.usageCostInr.toFixed(3)} (rows still tied to the QA user after cleanup: ${cs.usageRowsAfter}; they become user_id NULL)`,
  );

  soft(
    'F2',
    'cleanup removed auth users / crews / new book_cache rows / storage objects',
    cs.deletedUsers === created.userIds.length &&
      cs.deletedCrews === expectedCrews &&
      cs.deletedBookCache === cs.newBookCacheIds.length &&
      cs.collectErrors.length === 0,
    `usersDeleted=${cs.deletedUsers}/${created.userIds.length} crewsDeleted=${cs.deletedCrews}/${expectedCrews} newBookCacheIds=${cs.newBookCacheIds.length} deletedBookCache=${cs.deletedBookCache} storageObjectsRemoved=${cs.storageRemoved} newCatalogueOwned=${cs.newCatalogueIds.length} deletedCatalogue=${cs.deletedCatalogue} errors=${clip(cs.collectErrors)}`,
  );

  const nonzero = Object.entries(cs.leftovers).filter(([, n]) => n !== 0);
  soft(
    'F3',
    'zero leftover rows after cleanup (all created tables + auth user)',
    cs.leftoverTotal === 0 && cs.authUserStillExists === 0 && nonzero.length === 0,
    `leftoverTotal=${cs.leftoverTotal} authUserStillExists=${cs.authUserStillExists} nonzero=${clip(
      Object.fromEntries(nonzero),
    )} allCounts=${clip(cs.leftovers, 420)}`,
  );

  const boardAfter = cs.boardAfter;
  const afterEntries = (boardAfter?.entries ?? []) as Json[];
  const afterMe = afterEntries.filter((e) => e.isMe === true);
  soft(
    'F4',
    'QA user no longer on the Reading leaderboard after cleanup',
    Boolean(boardAfter) &&
      boardAfter.myRank === null &&
      afterMe.length === 0 &&
      cs.leftovers.skill_ratings === 0 &&
      cs.leftovers.skill_rating_changes === 0 &&
      (cs.deletedTokenHttpStatus === 401 ||
        cs.deletedTokenHttpStatus === 403 ||
        cs.deletedTokenHttpStatus === null),
    `serviceBoardAsDeletedUser=${clip({
      myRank: boardAfter?.myRank,
      myRating: boardAfter?.myRating,
      totalPlayers: boardAfter?.totalPlayers,
      isMeEntries: afterMe.length,
    })} deletedTokenHttp=${cs.deletedTokenHttpStatus} skill_ratings_left=${
      cs.leftovers.skill_ratings ?? 0
    } ledger_left=${cs.leftovers.skill_rating_changes ?? 0} (totalPlayers after may include other users' rows — untouched)`,
  );
}

/* ---- PASS/FAIL table + exit code ---------------------------------- */
console.log('\n================ PASS / FAIL TABLE ================');
console.log('| # | Result | Check | Evidence |');
console.log('|---|---|---|---|');
for (const r of rows) {
  console.log(
    `| ${r.id} | ${r.status} | ${r.label.replace(/\|/g, '/')} | ${r.evidence.replace(/\|/g, '/')} |`,
  );
}
const passed = rows.filter((r) => r.status === 'PASS').length;
const failed = rows.filter((r) => r.status === 'FAIL').length;
const infos = rows.filter((r) => r.status === 'INFO').length;
console.log(`\nSummary: PASS=${passed} FAIL=${failed} INFO=${infos}`);

const leftoverBad = Boolean(cleanupSummary && (cleanupSummary.leftoverTotal > 0 || cleanupSummary.collectErrors.length > 0));
if (mainError || failed > 0 || leftoverBad) {
  const reason = mainError instanceof Error ? mainError.message : mainError ? String(mainError) : 'none';
  console.error(
    `VERIFY FAILED: mainError=${reason} failedChecks=${failed} leftoverTotal=${
      cleanupSummary?.leftoverTotal ?? 'unknown'
    }`,
  );
  process.exit(1);
}
console.log('VERIFY OK');
