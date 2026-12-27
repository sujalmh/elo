/**
 * Local live E2E verification for Reading / book tracking (shelf, sessions, overview math, privacy,
 * Crew reads, edge cases and cleanup).
 *
 *   bun scripts/verify-reading-e2e.ts [--base http://localhost:3117]
 *
 * Assumes a local dev server is already running at `--base` sharing `.env.local` (Supabase + Sarvam)
 * with SARVAM_VOICE_CALLS_ENABLED=0 (the script forces calls off for its own process and never
 * places an outbound call). Creates throwaway QA users A and B (`qa-reading-track-<stamp>@example.com`
 * and `...-b@example.com`), a throwaway Crew, Reading skills via the real onboarding API, shelf
 * entries and sessions through the real HTTP API (mobile bearer auth), and a fixed-clock week
 * boundary case at the service level. Deletes everything it created in `finally` and asserts zero
 * leftovers (auth users, profiles, skills, habit_plans, reading entries/sessions, crew rows,
 * newly-created book_cache rows, check-ins, storage objects).
 *
 * Only external network calls: Open Library search via GET /api/books/search and the Ollie ladder
 * call inside POST /api/onboarding/complete (small AI cost; template fallback if AI is unavailable).
 * Never prints secrets or credentials; emails use the reserved example.com domain.
 */

import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAdminEnv } from '../lib/env';
import type {
  BookSearchResponse,
  BookSearchResult,
  CreateCrewResponse,
  CrewReadingResponse,
  JoinCrewResponse,
  ListSkillsResponse,
  MobileAuthResponse,
  MobileSignedInResponse,
  OnboardingCompleteResponse,
  ReadingEntry,
  ReadingEntryResponse,
  ReadingOverviewResponse,
  ReadingPrivacyResponse,
  ReadingSession,
  ReadingSessionResponse,
} from '../lib/contracts';
import {
  computePagesPerDay7d,
  computeProgressPct,
  lastSevenProofDays,
  parseBookId,
} from '../lib/domain/reading';
import { getReadingOverview, logReadingSession } from '../lib/services/reading';
import { proofDateFor } from '../lib/scoring/calendar';

/* ------------------------------------------------------------------ */
/* CLI + config                                                         */
/* ------------------------------------------------------------------ */

const DEFAULT_BASE = 'http://localhost:3117';
const PASSWORD = 'ReadingSmoke!2026';
const DISPLAY_A = 'QA Reading A';
const DISPLAY_B = 'QA Reading B';
const MANUAL_TITLE = 'QA Manual Book';
const MANUAL_AUTHOR = 'QA Author';

interface Options {
  base: string;
  help: boolean;
}

function parseArgs(argv: string[]): Options {
  let base = DEFAULT_BASE;
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--base') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error('--base requires a URL');
      base = value;
      i += 1;
    } else if (arg.startsWith('--base=')) {
      base = arg.slice('--base='.length);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  let parsed: URL;
  try {
    parsed = new URL(base);
  } catch {
    throw new Error(`Invalid --base URL: ${base}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('--base must be an http(s) URL');
  }
  return { base: base.replace(/\/+$/, ''), help };
}

function usage(): void {
  console.log(`Usage: bun scripts/verify-reading-e2e.ts [--base <url>] [--help]

Runs the local live Reading-tracking E2E verification against an already-running dev server.
  --base <url>   Server origin (default ${DEFAULT_BASE})
  --help, -h     Show this help

Requires .env.local (Bun auto-loads it) with SARVAM_VOICE_CALLS_ENABLED=0.
Creates throwaway QA users/crew/entries, exercises real HTTP routes + fixed-clock week boundary,
and cleans up every row it creates (asserting zero leftovers). Safe to re-run.`);
}

/* ------------------------------------------------------------------ */
/* Result table + observations                                          */
/* ------------------------------------------------------------------ */

interface StepResult {
  name: string;
  ok: boolean;
  detail: string;
}

const results: StepResult[] = [];
const observations: string[] = [];

function observe(text: string): void {
  observations.push(text);
  console.log(`OBS   ${text}`);
}

async function step(name: string, fn: () => Promise<string | void>): Promise<boolean> {
  try {
    const detail = (await fn()) ?? '';
    results.push({ name, ok: true, detail });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
    return true;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, detail });
    console.log(`FAIL  ${name} — ${detail}`);
    return false;
  }
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/* ------------------------------------------------------------------ */
/* HTTP helpers (mobile bearer auth)                                    */
/* ------------------------------------------------------------------ */

interface HttpResult {
  status: number;
  body: any;
  text: string;
}

let base = DEFAULT_BASE;

async function call(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  opts: { token?: string; authorization?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<HttpResult> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.authorization) headers.Authorization = opts.authorization;
  else if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, {
      method,
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000),
    });
  } catch (error) {
    throw new Error(`${method} ${path}: request failed (${error instanceof Error ? error.message : String(error)})`);
  }
  const text = await res.text();
  let body: any = null;
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  return { status: res.status, body, text };
}

function expectStatus(res: HttpResult, expected: number, label: string): void {
  if (res.status !== expected) {
    const code = res.body?.error?.code ?? 'unknown_error';
    const msg = res.body?.error?.message ?? res.text.slice(0, 120);
    throw new Error(`${label}: expected HTTP ${expected}, got ${res.status} (${code}: ${msg})`);
  }
}

function expectError(res: HttpResult, expectedStatus: number, expectedCode: string, label: string): void {
  if (res.status !== expectedStatus) {
    const code = res.body?.error?.code ?? 'unknown_error';
    const msg = res.body?.error?.message ?? res.text.slice(0, 120);
    throw new Error(
      `${label}: expected HTTP ${expectedStatus} (${expectedCode}), got ${res.status} (${code}: ${msg})`,
    );
  }
  const err = res.body?.error;
  if (!err || err.code !== expectedCode || typeof err.message !== 'string' || err.message.trim().length === 0) {
    throw new Error(
      `${label}: expected error envelope {code:"${expectedCode}", message}, got ${String(res.text).slice(0, 160)}`,
    );
  }
}

function assertSameInstant(actual: string | null | undefined, expected: string, message: string): void {
  assert.ok(actual, `${message} (missing timestamp)`);
  assert.equal(Date.parse(actual), Date.parse(expected), message);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

/* ------------------------------------------------------------------ */
/* State                                                                */
/* ------------------------------------------------------------------ */

const createdUserIds: string[] = [];
const createdCrewIds: string[] = [];
const createdBookCacheIds = new Set<string>();
let preExistingBookCacheIds = new Set<string>();
let authUsersBefore = new Set<string>();

let admin: SupabaseClient;
let stamp = '';
let userA = '';
let tokenA = '';
let userB = '';
let tokenB = '';
let crewId = '';
let crewCode = '';
let skillA = '';
let skillB = '';

let firstBook: BookSearchResult | null = null;
let secondBook: BookSearchResult | null = null;
let manualEntry: ReadingEntry | null = null;
let olEntry: ReadingEntry | null = null;
let bothEntry: ReadingEntry | null = null;
let dupManualEntry: ReadingEntry | null = null;

interface LoggedSession {
  id: string;
  entryId: string;
  bookTitle: string;
  pages: number;
  minutes: number;
  note: string | null;
  proofDate: string;
}
const httpSessions: LoggedSession[] = [];

/* ------------------------------------------------------------------ */
/* Supabase helpers                                                     */
/* ------------------------------------------------------------------ */

async function snapshotBookCacheIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('book_cache').select('id').range(from, from + 999);
    if (error) throw new Error(`book_cache snapshot failed: ${error.code}`);
    const rows = (data ?? []) as Array<{ id: string }>;
    for (const row of rows) ids.add(row.id);
    if (rows.length < 1000) break;
  }
  return ids;
}

async function listAllAuthUserIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let page = 1; page <= 500; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`auth listUsers failed: ${error.message}`);
    const users = data?.users ?? [];
    for (const user of users) ids.add(user.id);
    if (users.length < 1000) break;
  }
  return ids;
}

async function trackCacheIdForBookId(bookId: string): Promise<string | null> {
  const parsed = parseBookId(bookId);
  if (!parsed) return null;
  const { data, error } = await admin
    .from('book_cache')
    .select('id')
    .eq('provider', parsed.provider)
    .eq('provider_key', parsed.providerKey)
    .maybeSingle();
  if (error) throw new Error(`book_cache lookup failed: ${error.code}`);
  const id = (data as { id: string } | null)?.id ?? null;
  if (id && !preExistingBookCacheIds.has(id)) createdBookCacheIds.add(id);
  return id;
}

async function trackEntryBookCache(entryId: string): Promise<void> {
  const { data, error } = await admin.from('reading_entries').select('book_id').eq('id', entryId).maybeSingle();
  if (error) throw new Error(`reading_entries lookup failed: ${error.code}`);
  const bookId = (data as { book_id: string | null } | null)?.book_id ?? null;
  if (bookId && !preExistingBookCacheIds.has(bookId)) createdBookCacheIds.add(bookId);
}

async function dbCount(table: string, column: string, values: string[]): Promise<number> {
  if (values.length === 0) return 0;
  const { count, error } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, values);
  if (error) throw new Error(`${table} count failed: ${error.code}`);
  return count ?? 0;
}

function readingOnboardingBody() {
  const plan = {
    daysOfWeek: [true, true, true, true, true, true, true],
    minutesTarget: 20,
    preferredTime: '19:30',
    ifThenText: 'After dinner at 19:30, I will read Reading for 20 minutes.',
  };
  return {
    skills: [{ name: 'Reading', declaredLevel: 'some', plan }],
    plan,
    ollieLang: 'en-IN',
  };
}

async function mobileSignup(email: string, displayName: string): Promise<{ userId: string; token: string }> {
  const res = await call('POST', '/api/auth/signup', {
    body: { email, password: PASSWORD, displayName, consent: true, age18: true, client: 'mobile' },
  });
  expectStatus(res, 200, `signup ${displayName}`);
  const body = res.body as MobileAuthResponse;
  assert.equal(body?.status, 'signed_in', 'signup status signed_in');
  if (body?.status !== 'signed_in') throw new Error('unreachable');
  assert.ok(isNonEmptyString(body.accessToken) && body.accessToken.length > 20, 'accessToken present');
  const userId = body.profile?.id;
  assert.ok(isNonEmptyString(userId), 'profile id present');
  createdUserIds.push(userId);
  return { userId, token: body.accessToken };
}

async function searchBooks(query: string): Promise<{ results: BookSearchResult[]; attempts: number }> {
  let results: BookSearchResult[] = [];
  let attempts = 0;
  for (let attempt = 0; attempt < 3 && results.length === 0; attempt += 1) {
    attempts += 1;
    if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 500));
    const res = await call('GET', `/api/books/search?q=${encodeURIComponent(query)}`, { token: tokenA });
    expectStatus(res, 200, `GET /api/books/search?q=${query}`);
    const body = res.body as BookSearchResponse;
    assert.ok(Array.isArray(body?.results), 'search results must be an array');
    results = body.results;
  }
  return { results, attempts };
}

/* ------------------------------------------------------------------ */
/* Setup                                                                */
/* ------------------------------------------------------------------ */

async function setup(): Promise<void> {
  if (process.env.SARVAM_VOICE_CALLS_ENABLED === '1') {
    throw new Error('Refusing to run: SARVAM_VOICE_CALLS_ENABLED must be 0 (no outbound calls allowed)');
  }
  process.env.SARVAM_VOICE_CALLS_ENABLED = '0';

  const health = await call('GET', '/api/health');
  if (health.status !== 200) {
    throw new Error(`Local dev server is not healthy at ${base} (HTTP ${health.status}). Start it and retry.`);
  }

  const { url, serviceRoleKey } = requireSupabaseAdminEnv();
  admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  stamp = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

  preExistingBookCacheIds = await snapshotBookCacheIds();
  authUsersBefore = await listAllAuthUserIds();
}

/* ------------------------------------------------------------------ */
/* Steps                                                                */
/* ------------------------------------------------------------------ */

async function runSteps(): Promise<void> {
  const fakeEntryId = randomUUID();

  /* ---------- 1. Unauthenticated gates ---------- */

  await step('Unauth 401 gates (reading, crew/reading, books/search) + malformed bearer', async () => {
    const gates: Array<[string, 'GET' | 'POST' | 'PATCH', string, unknown?]> = [
      ['GET /api/reading/overview', 'GET', '/api/reading/overview'],
      [
        'POST /api/reading/entries',
        'POST',
        '/api/reading/entries',
        { skillId: randomUUID(), manual: { title: 'QA no auth' } },
      ],
      ['PATCH /api/reading/entries/:id', 'PATCH', `/api/reading/entries/${fakeEntryId}`, { rating: 4 }],
      [
        'POST /api/reading/entries/:id/sessions',
        'POST',
        `/api/reading/entries/${fakeEntryId}/sessions`,
        { pages: 5 },
      ],
      ['PATCH /api/reading/privacy', 'PATCH', '/api/reading/privacy', { shareReading: false }],
      ['GET /api/crew/reading', 'GET', '/api/crew/reading'],
      ['GET /api/books/search?q=atomic', 'GET', '/api/books/search?q=atomic'],
    ];
    for (const [label, method, path, body] of gates) {
      const res = await call(method, path, body !== undefined ? { body } : {});
      expectError(res, 401, 'unauthorized', label);
    }
    const badBearer = await call('GET', '/api/reading/overview', { authorization: 'Bearer not-a-valid-token' });
    expectError(badBearer, 401, 'unauthorized', 'GET /api/reading/overview bad bearer');
    return '7/7 unauth routes → 401 {error.code:"unauthorized"}; bad bearer → 401; /api/books/search is auth:"user" (401, not public)';
  });

  /* ---------- 2. Signup A + crew via API ---------- */

  await step('Signup A (mobile bearer) + create Crew via POST /api/crews', async () => {
    const emailA = `qa-reading-track-${stamp}@example.com`;
    const a = await mobileSignup(emailA, DISPLAY_A);
    userA = a.userId;
    tokenA = a.token;

    const crewName = `QA Read ${stamp.slice(-4).toUpperCase()}`;
    const crewRes = await call('POST', '/api/crews', { token: tokenA, body: { name: crewName } });
    expectStatus(crewRes, 200, 'POST /api/crews');
    const crewBody = crewRes.body as CreateCrewResponse;
    assert.ok(isNonEmptyString(crewBody.crew?.id), 'crew id');
    assert.equal(crewBody.crew.name, crewName);
    assert.equal(crewBody.crew.role, 'admin');
    assert.equal(crewBody.crew.memberCount, 1);
    const code = crewBody.crew.invite?.code;
    assert.ok(typeof code === 'string' && /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}$/.test(code), 'invite code present');
    crewId = crewBody.crew.id;
    crewCode = code;
    createdCrewIds.push(crewId);
    assert.ok(isNonEmptyString(crewBody.nextPath), 'nextPath');
    return `userA=${userA.slice(0, 8)}…; crew=${crewId.slice(0, 8)}… role=admin code=${crewCode} memberCount=1`;
  });

  /* ---------- 3. Invalid body shapes ---------- */

  await step('Authenticated invalid body shapes → 400 validation_error envelope (no rows created)', async () => {
    const checks: Array<[string, 'POST' | 'PATCH', string, unknown]> = [
      ['POST entries {}', 'POST', '/api/reading/entries', {}],
      ['POST entries missing bookId/manual', 'POST', '/api/reading/entries', { skillId: randomUUID() }],
      ['POST entries bad skillId', 'POST', '/api/reading/entries', { skillId: 'not-a-uuid', manual: { title: 'QA Bad' } }],
      [
        'POST entries bad status',
        'POST',
        '/api/reading/entries',
        { skillId: randomUUID(), manual: { title: 'QA Bad' }, status: 'paused' },
      ],
      [
        'POST entries unknown manual field (strict)',
        'POST',
        '/api/reading/entries',
        { skillId: randomUUID(), manual: { title: 'QA Bad', isbn: '123' } },
      ],
      [
        'POST entries blank title',
        'POST',
        '/api/reading/entries',
        { skillId: randomUUID(), manual: { title: '   ' } },
      ],
      [
        'POST entries totalPages 0',
        'POST',
        '/api/reading/entries',
        { skillId: randomUUID(), manual: { title: 'QA Bad', totalPages: 0 } },
      ],
      [
        'POST entries unknown top-level field',
        'POST',
        '/api/reading/entries',
        { skillId: randomUUID(), manual: { title: 'QA Bad' }, extra: true },
      ],
      ['PATCH entry unknown field', 'PATCH', `/api/reading/entries/${randomUUID()}`, { pagesRead: 10 }],
      ['PATCH entry invalid status', 'PATCH', `/api/reading/entries/${randomUUID()}`, { status: 'done' }],
      ['PATCH privacy unknown field', 'PATCH', '/api/reading/privacy', { share: true }],
      ['PATCH privacy empty {}', 'PATCH', '/api/reading/privacy', {}],
      ['POST session non-integer pages', 'POST', `/api/reading/entries/${randomUUID()}/sessions`, { pages: 2.5 }],
    ];
    for (const [label, method, path, body] of checks) {
      const res = await call(method, path, { token: tokenA, body });
      expectError(res, 400, 'validation_error', label);
    }
    const entries = await dbCount('reading_entries', 'user_id', [userA]);
    assert.equal(entries, 0, 'invalid bodies must not create reading_entries');
    return `${checks.length}/${checks.length} invalid shapes → 400 validation_error; reading_entries for A=0`;
  });

  /* ---------- 4. Before Reading skill ---------- */

  await step('Before Reading skill: overview → 409 conflict; crew/reading → 200 {members: []}', async () => {
    const ov = await call('GET', '/api/reading/overview', { token: tokenA });
    expectError(ov, 409, 'conflict', 'GET /api/reading/overview before Reading skill');
    assert.equal(ov.body.error.message, 'Add a Reading skill to your shelf first.');
    const ovWithSkill = await call('GET', `/api/reading/overview?skillId=${randomUUID()}`, { token: tokenA });
    expectError(ovWithSkill, 409, 'conflict', 'GET overview?skillId=<uuid> before any skill');

    const crewRead = await call('GET', '/api/crew/reading', { token: tokenA });
    expectStatus(crewRead, 200, 'GET /api/crew/reading before Reading skill');
    const crewBody = crewRead.body as CrewReadingResponse;
    assert.ok(Array.isArray(crewBody.members), 'members array');
    assert.equal(crewBody.members.length, 0, 'no eligible members before A has Reading skill');
    return `overview 409 conflict ("Add a Reading skill to your shelf first."); overview?skillId → 409; crew/reading → 200 members=${crewBody.members.length}`;
  });

  /* ---------- 5. Onboarding: add Reading skill via real API ---------- */

  await step('Onboarding POST /api/onboarding/complete adds Reading; /api/skills + empty overview 200', async () => {
    const body = readingOnboardingBody();
    const res = await call('POST', '/api/onboarding/complete', { token: tokenA, body, timeoutMs: 90_000 });
    expectStatus(res, 200, 'POST /api/onboarding/complete (A)');
    const parsed = res.body as OnboardingCompleteResponse;
    assert.equal(parsed.ok, true, 'ok:true');
    assert.ok(isNonEmptyString(parsed.nextPath) && parsed.nextPath.startsWith('/'), 'nextPath present');
    assert.ok(Array.isArray(parsed.skills) && parsed.skills.length === 1, 'skills[0] returned');
    assert.equal(parsed.skills?.[0]?.name, 'Reading');
    const id = parsed.skills?.[0]?.id;
    assert.ok(isNonEmptyString(id) && /^[0-9a-f-]{36}$/i.test(id), 'skill uuid');
    skillA = id;

    const skillsRes = await call('GET', '/api/skills', { token: tokenA });
    expectStatus(skillsRes, 200, 'GET /api/skills (A)');
    const skills = (skillsRes.body as ListSkillsResponse).skills;
    assert.ok(Array.isArray(skills) && skills.length === 1, 'one skill on shelf');
    const reading = skills[0];
    assert.equal(reading.id, skillA);
    assert.equal(reading.name, 'Reading');
    assert.equal(reading.isSelected, true, 'Reading is selected');

    const dbSkill = await admin.from('skills').select('id, name, active').eq('id', skillA).maybeSingle();
    assert.ok(!dbSkill.error && dbSkill.data, 'skill row exists');
    assert.equal((dbSkill.data as { active: boolean }).active, true, 'skill active');

    const ovRes = await call('GET', '/api/reading/overview', { token: tokenA });
    expectStatus(ovRes, 200, 'GET /api/reading/overview (A, empty)');
    const ov = ovRes.body as ReadingOverviewResponse;
    assert.equal(ov.skillId, skillA);
    assert.deepEqual(ov.shelf, []);
    assert.equal(ov.current, null);
    assert.equal(ov.finishedCount, 0);
    assert.equal(ov.pagesThisWeek, 0);
    assert.equal(ov.minutesThisWeek, 0);
    assert.equal(ov.pagesPerDay7d, 0);
    assert.equal(ov.activeDaysThisWeek, 0);
    assert.deepEqual(ov.recentSessions, []);
    assert.deepEqual(ov.recommendations, []);
    assert.equal(ov.shareReading, true);
    assert.equal(ov.shareReadingPublic, false);
    return `ok=true nextPath=${parsed.nextPath} skillA=${skillA.slice(0, 8)}…; /api/skills Reading selected; overview 200 empty (shareReading=true, shareReadingPublic=false, recommendations=[])`;
  });

  /* ---------- 6. Open Library search ---------- */

  await step('Open Library search: Atomic Habits → 200 ≥1 result; invalid q → 400', async () => {
    const search = await searchBooks('Atomic Habits');
    assert.ok(search.results.length >= 1, 'expected at least one Open Library result');
    for (const result of search.results) {
      assert.equal(result.provider, 'openlibrary');
      assert.ok(isNonEmptyString(result.bookId) && result.bookId.startsWith('openlibrary:'), 'bookId encoded');
      assert.ok(isNonEmptyString(result.title), 'title');
      assert.ok(Array.isArray(result.authors), 'authors array');
      assert.ok(result.coverUrl === null || typeof result.coverUrl === 'string', 'coverUrl string|null');
      assert.ok(
        result.pageCount === null || (Number.isInteger(result.pageCount) && result.pageCount > 0),
        'pageCount positive int|null',
      );
      assert.ok(result.isbn13 === null || typeof result.isbn13 === 'string', 'isbn13 string|null');
      assert.ok(
        result.firstPublishYear === null || (Number.isInteger(result.firstPublishYear) && result.firstPublishYear > 0),
        'firstPublishYear int|null',
      );
      await trackCacheIdForBookId(result.bookId);
    }
    firstBook = search.results[0];

    // Second distinct OL book for the "both bookId+manual" probe.
    secondBook = search.results.find((r) => r.bookId !== firstBook?.bookId) ?? null;
    if (!secondBook) {
      const alt = await searchBooks('Clean Code');
      for (const result of alt.results) await trackCacheIdForBookId(result.bookId);
      secondBook = alt.results.find((r) => r.bookId !== firstBook?.bookId) ?? null;
    }
    assert.ok(secondBook, 'need a second distinct Open Library result');

    const invalidChecks: Array<[string, string]> = [
      ['empty q', '/api/books/search?q='],
      ['missing q', '/api/books/search'],
      ['whitespace q', '/api/books/search?q=%20%20%20'],
      ['101-char q', `/api/books/search?q=${'a'.repeat(101)}`],
    ];
    for (const [label, path] of invalidChecks) {
      const res = await call('GET', path, { token: tokenA });
      expectError(res, 400, 'validation_error', `GET ${label}`);
    }
    return `${search.results.length} results (attempt ${search.attempts}); first="${firstBook.title.slice(0, 44)}" pages=${firstBook.pageCount ?? 'null'} bookId=${firstBook.bookId.slice(0, 28)}…; invalid q 4/4 → 400 validation_error`;
  });

  /* ---------- 7. Add entries + duplicates / invalid book ids ---------- */

  await step('Add manual + Open Library entries; duplicate → 409; invalid bookIds → 400', async () => {
    const first = firstBook;
    const second = secondBook;
    assert.ok(first && second, 'search results missing');

    // Manual entry (status omitted → default want, currentPage 0).
    const manualRes = await call('POST', '/api/reading/entries', {
      token: tokenA,
      body: { skillId: skillA, manual: { title: MANUAL_TITLE, authors: [MANUAL_AUTHOR], totalPages: 120 } },
    });
    expectStatus(manualRes, 201, 'POST manual entry');
    const manual = (manualRes.body as ReadingEntryResponse).entry;
    manualEntry = manual;
    assert.equal(manual.skillId, skillA);
    assert.equal(manual.title, MANUAL_TITLE);
    assert.deepEqual(manual.authors, [MANUAL_AUTHOR]);
    assert.equal(manual.totalPages, 120);
    assert.equal(manual.currentPage, 0);
    assert.equal(manual.progressPct, 0);
    assert.equal(manual.status, 'want', 'status omitted defaults to want');
    assert.equal(manual.rating, null);
    assert.equal(manual.reviewNote, null);
    assert.equal(manual.startedAt, null);
    assert.equal(manual.finishedAt, null);
    assert.equal(manual.bookId, null, 'manual create response returns bookId:null (encoded later on overview/PATCH)');
    assert.ok(isNonEmptyString(manual.id), 'manual entry id');
    await trackEntryBookCache(manual.id);
    observe(
      `manual entry create response has bookId=null (mapReadingEntry insert passes data.bookId ?? null); overview/PATCH later encode it as manual:manual-<uuid>`,
    );

    // Open Library entry.
    const olRes = await call('POST', '/api/reading/entries', {
      token: tokenA,
      body: { skillId: skillA, bookId: first.bookId },
    });
    expectStatus(olRes, 201, 'POST Open Library entry');
    const ol = (olRes.body as ReadingEntryResponse).entry;
    olEntry = ol;
    assert.equal(ol.skillId, skillA);
    assert.equal(ol.bookId, first.bookId);
    assert.equal(ol.title, first.title);
    assert.deepEqual(ol.authors, first.authors);
    assert.equal(ol.coverUrl, first.coverUrl);
    assert.equal(ol.totalPages, first.pageCount);
    assert.equal(ol.currentPage, 0);
    assert.equal(ol.progressPct, first.pageCount ? 0 : null);
    assert.equal(ol.status, 'want');
    assert.equal(ol.rating, null);
    assert.equal(ol.reviewNote, null);
    assert.equal(ol.startedAt, null);
    assert.equal(ol.finishedAt, null);
    await trackEntryBookCache(ol.id);

    // Duplicate same bookId → 409 with exact message.
    const dupRes = await call('POST', '/api/reading/entries', {
      token: tokenA,
      body: { skillId: skillA, bookId: first.bookId },
    });
    expectError(dupRes, 409, 'conflict', 'duplicate Open Library entry');
    assert.equal(dupRes.body.error.message, 'That book is already on your shelf.');

    // Invalid/unknown bookIds → 400 validation.
    const bogus = await call('POST', '/api/reading/entries', {
      token: tokenA,
      body: { skillId: skillA, bookId: 'bogus' },
    });
    expectError(bogus, 400, 'validation_error', "bookId 'bogus'");
    const unknownOl = await call('POST', '/api/reading/entries', {
      token: tokenA,
      body: { skillId: skillA, bookId: 'openlibrary:/works/NOPE' },
    });
    expectError(unknownOl, 400, 'validation_error', 'unknown openlibrary bookId');
    assert.equal(unknownOl.body.error.message, 'Search for that book again so we can add it.');
    const unknownManual = await call('POST', '/api/reading/entries', {
      token: tokenA,
      body: { skillId: skillA, bookId: `manual:manual-${randomUUID()}` },
    });
    expectError(unknownManual, 400, 'validation_error', 'unknown manual bookId');

    // Both bookId + manual sent together → record behavior (not necessarily a bug).
    const bothRes = await call('POST', '/api/reading/entries', {
      token: tokenA,
      body: {
        skillId: skillA,
        bookId: second.bookId,
        manual: { title: 'QA Both Book', authors: ['QA Both Author'], totalPages: 99 },
      },
    });
    if (bothRes.status !== 201 && bothRes.status !== 400) {
      throw new Error(`bookId+manual: unexpected HTTP ${bothRes.status} (${bothRes.text.slice(0, 120)})`);
    }
    let bothSummary = '';
    if (bothRes.status === 201) {
      bothEntry = (bothRes.body as ReadingEntryResponse).entry;
      await trackEntryBookCache(bothEntry.id);
      bothSummary =
        `bookId+manual sent together → HTTP 201: entry.bookId=${bothEntry.bookId} (OL cache row wins), ` +
        `title="${bothEntry.title}", authors=${JSON.stringify(bothEntry.authors)}, totalPages=${bothEntry.totalPages} ` +
        `(manual overrides OL metadata; accepted, not rejected)`;
    } else {
      bothSummary = `bookId+manual sent together → HTTP 400 ${bothRes.body?.error?.code}: ${bothRes.body?.error?.message}`;
    }
    observe(bothSummary);

    // Duplicate manual title → record behavior.
    const dupManualRes = await call('POST', '/api/reading/entries', {
      token: tokenA,
      body: { skillId: skillA, manual: { title: MANUAL_TITLE, authors: [MANUAL_AUTHOR], totalPages: 120 } },
    });
    if (dupManualRes.status === 201) {
      dupManualEntry = (dupManualRes.body as ReadingEntryResponse).entry;
      await trackEntryBookCache(dupManualEntry.id);
      assert.notEqual(dupManualEntry.id, manual.id, 'duplicate manual is a separate entry');
      assert.equal(dupManualEntry.status, 'want');
      assert.equal(dupManualEntry.currentPage, 0);
      observe(
        `manual duplicate title ("${MANUAL_TITLE}") → HTTP 201 allowed: new entry id=${dupManualEntry.id.slice(0, 8)}… with fresh random manual cache row (bookId=null on create)`,
      );
    } else if (dupManualRes.status === 409) {
      observe(`manual duplicate title ("${MANUAL_TITLE}") → HTTP 409 ${dupManualRes.body?.error?.code}`);
    } else {
      throw new Error(`duplicate manual title: unexpected HTTP ${dupManualRes.status}`);
    }

    return `manual 201 (want, 0/120); OL 201 (want, "${ol.title.slice(0, 30)}" ${ol.totalPages ?? 'null'}p); dup bookId 409 conflict "That book is already on your shelf."; bogus/unknown OL/unknown manual → 400 validation_error`;
  });

  /* ---------- 8. Entry lifecycle PATCH + validation ---------- */

  await step('PATCH entry: reading/currentPage/rating/note → 200 (25%); validation errors → 400; unknown → 404', async () => {
    const manual = manualEntry;
    assert.ok(manual, 'manual entry missing');

    const patchRes = await call('PATCH', `/api/reading/entries/${manual.id}`, {
      token: tokenA,
      body: { status: 'reading', currentPage: 30, rating: 4, reviewNote: 'Good so far' },
    });
    expectStatus(patchRes, 200, 'PATCH manual entry → reading');
    const updated = (patchRes.body as ReadingEntryResponse).entry;
    assert.equal(updated.id, manual.id);
    assert.equal(updated.status, 'reading');
    assert.equal(updated.currentPage, 30);
    assert.equal(updated.totalPages, 120);
    assert.equal(updated.progressPct, 25, '30/120 = 25%');
    assert.equal(updated.rating, 4);
    assert.equal(updated.reviewNote, 'Good so far');
    assert.ok(isNonEmptyString(updated.startedAt), 'startedAt set on reading');
    assert.equal(updated.finishedAt, null);
    assert.ok(isNonEmptyString(updated.bookId) && updated.bookId.startsWith('manual:manual-'), 'encoded manual bookId on PATCH');
    manualEntry = updated;

    const invalids: Array<[string, number, string, unknown]> = [
      ['currentPage 121 > total 120', 400, 'validation_error', { currentPage: 121 }],
      ['totalPages 29 < currentPage 30', 400, 'validation_error', { totalPages: 29 }],
      ['rating 0', 400, 'validation_error', { rating: 0 }],
      ['rating 6', 400, 'validation_error', { rating: 6 }],
      ['empty PATCH {}', 400, 'validation_error', {}],
      ['currentPage -1', 400, 'validation_error', { currentPage: -1 }],
      ['reviewNote 501 chars', 400, 'validation_error', { reviewNote: 'n'.repeat(501) }],
    ];
    for (const [label, status, code, body] of invalids) {
      const res = await call('PATCH', `/api/reading/entries/${manual.id}`, { token: tokenA, body });
      expectError(res, status, code, `PATCH ${label}`);
    }

    const unknownUuid = await call('PATCH', `/api/reading/entries/${randomUUID()}`, {
      token: tokenA,
      body: { rating: 4 },
    });
    expectError(unknownUuid, 404, 'not_found', 'PATCH unknown entry uuid');
    const unknownNonUuid = await call('PATCH', '/api/reading/entries/not-a-uuid', {
      token: tokenA,
      body: { rating: 4 },
    });
    expectError(unknownNonUuid, 404, 'not_found', 'PATCH non-uuid entry id');

    // State unchanged after rejected PATCHes.
    const ovRes = await call('GET', '/api/reading/overview', { token: tokenA });
    expectStatus(ovRes, 200, 'GET overview after failed PATCHes');
    const shelfManual = (ovRes.body as ReadingOverviewResponse).shelf.find((e) => e.id === manual.id);
    assert.ok(shelfManual, 'manual entry still on shelf');
    assert.equal(shelfManual.currentPage, 30);
    assert.equal(shelfManual.totalPages, 120);
    assert.equal(shelfManual.status, 'reading');
    assert.equal(shelfManual.rating, 4);
    assert.equal(shelfManual.reviewNote, 'Good so far');
    return 'PATCH reading/30/4/"Good so far" → 200 progressPct=25 startedAt set; 121→400, totalPages 29→400, rating 0/6→400, {}→400, note 501→400; unknown uuid & non-uuid → 404 not_found';
  });

  /* ---------- 9a. Session validation ---------- */

  await step('Session validation: pages/minutes/note/extra field → 400; unknown entry → 404', async () => {
    const manual = manualEntry;
    assert.ok(manual, 'manual entry missing');
    const invalids: Array<[string, unknown]> = [
      ['pages 0', { pages: 0 }],
      ['pages -1', { pages: -1 }],
      ['pages 5001', { pages: 5001 }],
      ['pages 1.5', { pages: 1.5 }],
      ['minutes 0', { pages: 5, minutes: 0 }],
      ['minutes 1441', { pages: 5, minutes: 1441 }],
      ['note 201 chars', { pages: 5, note: 'n'.repeat(201) }],
      ['extra field photo', { pages: 5, photo: 'data:image/jpeg;base64,AAAA' }],
      ['extra field photoUrl', { pages: 5, photoUrl: 'https://example.com/x.jpg' }],
      ['extra field checkinId', { pages: 5, checkinId: randomUUID() }],
    ];
    for (const [label, body] of invalids) {
      const res = await call('POST', `/api/reading/entries/${manual.id}/sessions`, { token: tokenA, body });
      expectError(res, 400, 'validation_error', `session ${label}`);
    }
    observe(
      `session extra field "photo" → 400 validation_error (strict schema: photo/photoUrl not allowed; migration 0007 states no photo in P0 reading sessions)`,
    );
    const unknownUuid = await call('POST', `/api/reading/entries/${randomUUID()}/sessions`, {
      token: tokenA,
      body: { pages: 5 },
    });
    expectError(unknownUuid, 404, 'not_found', 'session unknown entry uuid');
    const unknownNonUuid = await call('POST', '/api/reading/entries/not-a-uuid/sessions', {
      token: tokenA,
      body: { pages: 5 },
    });
    expectError(unknownNonUuid, 404, 'not_found', 'session non-uuid entry');

    const sessionRows = await dbCount('reading_sessions', 'entry_id', [manual.id]);
    assert.equal(sessionRows, 0, 'rejected session requests must not insert rows');
    return `10/10 invalid session bodies → 400 validation_error (photo/photoUrl/checkinId rejected); unknown uuid & non-uuid entry → 404; reading_sessions rows for manual=0`;
  });

  /* ---------- 9b. Valid sessions + want→reading promote ---------- */

  await step('Log sessions: manual 30→45 (15p/20m, "first sitting"); OL want→reading auto-promote with startedAt', async () => {
    const manual = manualEntry;
    const ol = olEntry;
    assert.ok(manual && ol, 'entries missing');

    const s1Res = await call('POST', `/api/reading/entries/${manual.id}/sessions`, {
      token: tokenA,
      body: { pages: 15, minutes: 20, note: 'first sitting' },
    });
    expectStatus(s1Res, 201, 'POST session on manual entry');
    const s1 = s1Res.body as ReadingSessionResponse;
    assert.equal(s1.session.entryId, manual.id);
    assert.equal(s1.session.bookTitle, MANUAL_TITLE);
    assert.equal(s1.session.pages, 15);
    assert.equal(s1.session.minutes, 20);
    assert.equal(s1.session.note, 'first sitting');
    assert.equal(s1.session.checkinId, null);
    assert.equal(s1.session.proofDate, proofDateFor(new Date()), 'proofDate is today (IST Proof Day)');
    assert.equal(s1.entry.currentPage, 45, '30 + 15 = 45');
    assert.equal(s1.entry.totalPages, 120);
    assert.equal(s1.entry.progressPct, 38, '45/120 = 37.5 → 38');
    assert.equal(s1.entry.status, 'reading');
    assert.equal(s1.entry.rating, 4);
    assert.equal(s1.entry.reviewNote, 'Good so far');
    assertSameInstant(s1.entry.startedAt, manual.startedAt ?? '', 'startedAt preserved across session');
    httpSessions.push({
      id: s1.session.id,
      entryId: manual.id,
      bookTitle: MANUAL_TITLE,
      pages: 15,
      minutes: 20,
      note: 'first sitting',
      proofDate: s1.session.proofDate,
    });
    manualEntry = s1.entry;

    const s2Res = await call('POST', `/api/reading/entries/${ol.id}/sessions`, {
      token: tokenA,
      body: { pages: 10, minutes: 15 },
    });
    expectStatus(s2Res, 201, 'POST session on OL want entry');
    const s2 = s2Res.body as ReadingSessionResponse;
    assert.equal(s2.session.bookTitle, ol.title);
    assert.equal(s2.session.pages, 10);
    assert.equal(s2.session.minutes, 15);
    assert.equal(s2.session.note, null);
    assert.equal(s2.session.checkinId, null);
    assert.equal(s2.entry.status, 'reading', 'want auto-promotes to reading on session');
    assert.ok(isNonEmptyString(s2.entry.startedAt), 'startedAt set on auto-promote');
    assert.equal(s2.entry.finishedAt, null);
    const expectedOlCurrent = ol.totalPages !== null ? Math.min(ol.totalPages, 10) : 10;
    assert.equal(s2.entry.currentPage, expectedOlCurrent);
    assert.equal(s2.entry.progressPct, computeProgressPct(expectedOlCurrent, ol.totalPages));
    httpSessions.push({
      id: s2.session.id,
      entryId: ol.id,
      bookTitle: ol.title,
      pages: 10,
      minutes: 15,
      note: null,
      proofDate: s2.session.proofDate,
    });
    olEntry = s2.entry;
    return `manual session 201: 15p/20m proofDate=${s1.session.proofDate} checkinId=null → entry 45/120 progressPct=38; OL want entry session → 201 status=reading startedAt set currentPage=${s2.entry.currentPage}/${ol.totalPages ?? 'null'}`;
  });

  /* ---------- 9c. Pages exceeding remaining ---------- */

  await step('Pages exceeding remaining: log 200 on 45/120 → entry clamps to 120, session.pages=200 (observe stats)', async () => {
    const manual = manualEntry;
    assert.ok(manual, 'manual entry missing');
    const before = manual.currentPage;
    const remaining = (manual.totalPages ?? 0) - before;
    const res = await call('POST', `/api/reading/entries/${manual.id}/sessions`, {
      token: tokenA,
      body: { pages: 200, minutes: 10 },
    });
    expectStatus(res, 201, 'POST over-remaining session');
    const body = res.body as ReadingSessionResponse;
    assert.equal(body.session.pages, 200, 'session stores logged pages verbatim');
    assert.equal(body.entry.currentPage, 120, 'entry.currentPage clamped to totalPages');
    assert.equal(body.entry.totalPages, 120);
    assert.equal(body.entry.progressPct, 100);
    assert.equal(body.entry.status, 'reading', 'does not auto-finish');
    assert.equal(body.entry.finishedAt, null);
    httpSessions.push({
      id: body.session.id,
      entryId: manual.id,
      bookTitle: MANUAL_TITLE,
      pages: 200,
      minutes: 10,
      note: null,
      proofDate: body.session.proofDate,
    });
    manualEntry = body.entry;
    observe(
      `OVER-REMAINING PAGES: entry at ${before}/120 (remaining ${remaining}) + logged {pages:200} → HTTP 201; session.pages=200 stored verbatim, entry.currentPage clamped to 120 (status stays reading, finishedAt null); full 200 pages count toward pagesThisWeek/pagesPerDay7d → stats exceed physical remaining by ${200 - remaining} pages. Flag for manager: decide whether session pages should be clamped/rejected (no explicit rule in expansion-plan §5).`,
    );
    return `201; session.pages=200 (unclamped), entry.currentPage=120/120 progressPct=100 status=reading; stats will include 200 pages (inflated by ${200 - remaining} over remaining) — see observation`;
  });

  /* ---------- 9d. Finish manual entry ---------- */

  await step('Finish manual entry: PATCH finished → currentPage=totalPages, finishedAt set, progressPct=100', async () => {
    const manual = manualEntry;
    assert.ok(manual, 'manual entry missing');
    const startedBefore = manual.startedAt;
    const res = await call('PATCH', `/api/reading/entries/${manual.id}`, {
      token: tokenA,
      body: { status: 'finished', rating: 5, reviewNote: 'Loved it' },
    });
    expectStatus(res, 200, 'PATCH entry → finished');
    const entry = (res.body as ReadingEntryResponse).entry;
    assert.equal(entry.status, 'finished');
    assert.equal(entry.currentPage, 120, 'currentPage becomes totalPages when omitted');
    assert.equal(entry.totalPages, 120);
    assert.equal(entry.progressPct, 100);
    assert.equal(entry.rating, 5);
    assert.equal(entry.reviewNote, 'Loved it');
    assert.ok(isNonEmptyString(entry.finishedAt), 'finishedAt set');
    assert.ok(isNonEmptyString(startedBefore), 'startedAt was set');
    assertSameInstant(entry.startedAt, startedBefore, 'startedAt preserved on finish');
    manualEntry = entry;
    return `200 status=finished currentPage=120/120 progressPct=100 rating=5 note="Loved it" finishedAt=${entry.finishedAt} startedAt preserved`;
  });

  /* ---------- 9e. Session on finished book ---------- */

  await step('Session on finished book → record behavior (allowed? stays finished? counted?)', async () => {
    const manual = manualEntry;
    assert.ok(manual, 'manual entry missing');
    assert.equal(manual.status, 'finished');
    const res = await call('POST', `/api/reading/entries/${manual.id}/sessions`, {
      token: tokenA,
      body: { pages: 5, minutes: 5 },
    });
    if (res.status === 201) {
      const body = res.body as ReadingSessionResponse;
      assert.equal(body.session.pages, 5);
      assert.equal(body.entry.status, 'finished', 'entry stays finished after session');
      assert.equal(body.entry.currentPage, 120, 'currentPage stays at totalPages');
      assert.equal(body.entry.progressPct, 100);
      assert.ok(isNonEmptyString(body.entry.finishedAt), 'finishedAt preserved');
      httpSessions.push({
        id: body.session.id,
        entryId: manual.id,
        bookTitle: MANUAL_TITLE,
        pages: 5,
        minutes: 5,
        note: null,
        proofDate: body.session.proofDate,
      });
      manualEntry = body.entry;
      observe(
        `SESSION ON FINISHED BOOK: HTTP 201 allowed; entry stays status=finished, currentPage=120/120, finishedAt preserved; session.pages=5 is recorded and IS counted in overview pagesThisWeek/minutesThisWeek (no rule in expansion-plan §5; observation only, not clearly wrong).`,
      );
      return '201 allowed; entry stays finished at 120/120; session 5p/5m recorded and counted in overview (see observation)';
    }
    if (res.status === 400 || res.status === 409) {
      observe(
        `SESSION ON FINISHED BOOK: HTTP ${res.status} ${res.body?.error?.code}: ${res.body?.error?.message} (rejected; not counted in stats)`,
      );
      return `HTTP ${res.status} ${res.body?.error?.code} (rejected; observation recorded)`;
    }
    throw new Error(`session on finished book: unexpected HTTP ${res.status} (${res.text.slice(0, 120)})`);
  });

  /* ---------- 10. Overview math (HTTP, real clock) ---------- */

  await step('Overview math (HTTP): current, shelf statuses, week pages/minutes/pace/activeDays, recentSessions, privacy flags', async () => {
    const ol = olEntry;
    const manual = manualEntry;
    assert.ok(ol && manual, 'entries missing');
    const res = await call('GET', '/api/reading/overview', { token: tokenA });
    expectStatus(res, 200, 'GET /api/reading/overview (A, populated)');
    const ov = res.body as ReadingOverviewResponse;

    const todayProof = proofDateFor(new Date());
    const windowDates = lastSevenProofDays(todayProof);
    const inWindow = httpSessions.filter((s) => windowDates.includes(s.proofDate));
    const expectedPages = inWindow.reduce((sum, s) => sum + s.pages, 0);
    const expectedMinutes = inWindow.reduce((sum, s) => sum + s.minutes, 0);
    const expectedActiveDays = new Set(inWindow.map((s) => s.proofDate)).size;
    const expectedPace = computePagesPerDay7d(expectedPages);
    const allToday = httpSessions.every((s) => s.proofDate === todayProof);

    assert.equal(ov.skillId, skillA);
    assert.ok(ov.current, 'current book present');
    assert.equal(ov.current?.id, ol.id, 'current is the active reading entry');
    assert.equal(ov.current?.title, ol.title);

    const expectedIds = [manual.id, ol.id, bothEntry?.id, dupManualEntry?.id].filter(
      (v): v is string => typeof v === 'string',
    );
    assert.equal(ov.shelf.length, expectedIds.length, `shelf has ${expectedIds.length} entries`);
    const byId = new Map(ov.shelf.map((e) => [e.id, e]));
    const shelfManual = byId.get(manual.id);
    const shelfOl = byId.get(ol.id);
    assert.ok(shelfManual && shelfOl, 'manual and OL entries on shelf');
    assert.equal(shelfManual?.status, 'finished');
    assert.equal(shelfManual?.rating, 5);
    assert.equal(shelfManual?.reviewNote, 'Loved it');
    assert.equal(shelfManual?.currentPage, 120);
    assert.equal(shelfManual?.progressPct, 100);
    assert.equal(shelfManual?.finishedAt, manual.finishedAt);
    assert.ok(isNonEmptyString(shelfManual?.bookId) && shelfManual.bookId.startsWith('manual:manual-'), 'overview encodes manual bookId');
    assert.equal(shelfOl?.status, 'reading');
    assert.equal(shelfOl?.bookId, firstBook?.bookId);
    assert.equal(shelfOl?.currentPage, ol.currentPage);
    assert.equal(shelfOl?.progressPct, ol.progressPct);
    if (bothEntry) {
      const b = byId.get(bothEntry.id);
      assert.equal(b?.status, 'want');
      assert.equal(b?.currentPage, 0);
      assert.equal(b?.bookId, secondBook?.bookId);
    }
    if (dupManualEntry) {
      const d = byId.get(dupManualEntry.id);
      assert.equal(d?.status, 'want');
      assert.equal(d?.title, MANUAL_TITLE);
      assert.notEqual(d?.bookId, shelfManual?.bookId, 'duplicate manual title has distinct encoded bookId');
    }
    const statuses = ov.shelf.map((e) => e.status);
    const wantCount = statuses.filter((s) => s === 'want').length;
    const readingCount = statuses.filter((s) => s === 'reading').length;
    const finishedCount = statuses.filter((s) => s === 'finished').length;
    assert.equal(readingCount, 1, 'exactly one reading entry');
    assert.equal(finishedCount, 1, 'exactly one finished entry');
    assert.equal(ov.finishedCount, 1);

    assert.equal(ov.pagesThisWeek, expectedPages, `pagesThisWeek = sum of in-window session pages (${expectedPages})`);
    assert.equal(ov.minutesThisWeek, expectedMinutes, `minutesThisWeek = sum (${expectedMinutes})`);
    assert.equal(ov.pagesPerDay7d, expectedPace, `pagesPerDay7d = round(${expectedPages}/7, 1) = ${expectedPace}`);
    assert.equal(ov.activeDaysThisWeek, expectedActiveDays, 'activeDaysThisWeek = distinct Proof Days');
    assert.equal(expectedPages, 230, 'expected total pages logged via HTTP today (10+15+200+5)');
    assert.equal(expectedMinutes, 50, 'expected total minutes logged via HTTP today (15+20+10+5)');
    assert.equal(expectedActiveDays, 1, 'all sessions logged on one Proof Day');
    assert.equal(expectedPace, 32.9, '230/7 = 32.857 → 32.9');

    assert.ok(Array.isArray(ov.recommendations), 'recommendations is an array');
    assert.ok(ov.recommendations.length <= 3, 'at most 3 recommendations');
    const recShelfIds = new Set(ov.shelf.map((entry) => entry.bookId).filter(Boolean));
    const recShelfTitles = new Set(ov.shelf.map((entry) => entry.title.trim().toLowerCase()));
    for (const rec of ov.recommendations) {
      assert.ok(rec.bookId && rec.title && rec.reason, 'recommendation has bookId/title/reason');
      assert.ok(Array.from(rec.reason).length <= 120, 'recommendation reason <=120 chars');
      assert.ok(!recShelfIds.has(rec.bookId), 'recommendation bookId is not already on the shelf');
      assert.ok(!recShelfTitles.has(rec.title.trim().toLowerCase()), 'recommendation title is not already on the shelf');
    }
    assert.equal(ov.shareReading, true);
    assert.equal(ov.shareReadingPublic, false);

    assert.equal(ov.recentSessions.length, httpSessions.length, 'recentSessions count matches logged sessions');
    const expectedSessionById = new Map(httpSessions.map((s) => [s.id, s]));
    for (const recent of ov.recentSessions) {
      const logged = expectedSessionById.get(recent.id);
      assert.ok(logged, `recent session ${recent.id.slice(0, 8)}… is one we logged`);
      assert.equal(recent.bookTitle, logged!.bookTitle, 'recentSessions includes book title');
      assert.equal(recent.pages, logged!.pages);
      assert.equal(recent.minutes, logged!.minutes);
      assert.equal(recent.note, logged!.note);
      assert.equal(recent.proofDate, logged!.proofDate);
      assert.equal(recent.checkinId, null, 'checkinId null for reading-session logs');
    }
    for (let i = 1; i < ov.recentSessions.length; i += 1) {
      const prev = Date.parse(ov.recentSessions[i - 1]!.createdAt);
      const cur = Date.parse(ov.recentSessions[i]!.createdAt);
      assert.ok(prev >= cur, 'recentSessions ordered newest first');
    }

    return `current="${ov.current?.title.slice(0, 28)}" shelf=${ov.shelf.length} (reading=${readingCount}, want=${wantCount}, finished=${finishedCount}) pagesThisWeek=${ov.pagesThisWeek} minutesThisWeek=${ov.minutesThisWeek} pagesPerDay7d=${ov.pagesPerDay7d} activeDays=${ov.activeDaysThisWeek} finishedCount=${ov.finishedCount} recent=${ov.recentSessions.length} (titles+checkinId null, newest first) recommendations=${ov.recommendations.length} (P1 implemented; valid + excludes shelf) shareReading=true shareReadingPublic=false proofDate=${todayProof}${allToday ? '' : ' (sessions span >1 proof date)'}`;
  });

  /* ---------- 11. Crew reads: B signup/join + views ---------- */

  await step('Crew reads: B signs up + joins via invite code; pre-skill & post-skill views with isMe flags', async () => {
    const ol = olEntry;
    const manual = manualEntry;
    assert.ok(ol && manual, 'entries missing');

    const b = await mobileSignup(`qa-reading-track-${stamp}-b@example.com`, DISPLAY_B);
    userB = b.userId;
    tokenB = b.token;

    const joinRes = await call('POST', '/api/crews/join', { token: tokenB, body: { code: crewCode.toLowerCase() } });
    expectStatus(joinRes, 200, 'POST /api/crews/join (B)');
    const joinBody = joinRes.body as JoinCrewResponse;
    assert.equal(joinBody.crew.id, crewId);
    assert.equal(joinBody.crew.role, 'member');
    assert.equal(joinBody.crew.memberCount, 2);
    assert.equal(joinBody.crew.invite, null, 'non-admin gets no invite');

    // Expected A values from A's live overview.
    const aOvRes = await call('GET', '/api/reading/overview', { token: tokenA });
    expectStatus(aOvRes, 200, 'GET overview (A, baseline for crew)');
    const aOv = aOvRes.body as ReadingOverviewResponse;
    assert.ok(aOv.current && aOv.current.id === ol.id, 'A current is OL entry');
    assert.equal(aOv.pagesPerDay7d, computePagesPerDay7d(aOv.pagesThisWeek));

    // B before adding Reading skill: sees A only, B absent (not eligible).
    const preRes = await call('GET', '/api/crew/reading', { token: tokenB });
    expectStatus(preRes, 200, 'GET /api/crew/reading (B before Reading skill)');
    const pre = preRes.body as CrewReadingResponse;
    assert.equal(pre.members.length, 1, 'only A visible before B adds Reading');
    const preA = pre.members[0]!;
    assert.equal(preA.displayName, DISPLAY_A);
    assert.equal(preA.isMe, false);
    assert.equal(preA.current?.title, aOv.current?.title);
    assert.deepEqual(preA.current?.authors, aOv.current?.authors);
    assert.equal(preA.current?.progressPct, aOv.current?.progressPct);
    assert.equal(preA.pagesPerDay7d, aOv.pagesPerDay7d);
    assert.equal(preA.finishedCount, 1);
    assert.equal(preA.finishedBooks.length, 1);
    assert.equal(preA.finishedBooks[0]?.title, MANUAL_TITLE);
    assert.deepEqual(preA.finishedBooks[0]?.authors, [MANUAL_AUTHOR]);
    assert.equal(preA.finishedBooks[0]?.rating, 5);
    assert.equal(preA.finishedBooks[0]?.note, 'Loved it');
    observe(
      `B joined crew before adding Reading skill: GET /api/crew/reading → 200 members=[A only] (B excluded until a Reading skill exists)`,
    );

    // B adds Reading via onboarding API.
    const onbRes = await call('POST', '/api/onboarding/complete', {
      token: tokenB,
      body: readingOnboardingBody(),
      timeoutMs: 90_000,
    });
    expectStatus(onbRes, 200, 'POST /api/onboarding/complete (B)');
    const onb = onbRes.body as OnboardingCompleteResponse;
    assert.equal(onb.ok, true);
    assert.equal(onb.skills?.[0]?.name, 'Reading');
    const idB = onb.skills?.[0]?.id;
    assert.ok(isNonEmptyString(idB), 'B skill id');
    skillB = idB;

    // B view after onboarding: A + B.
    const postRes = await call('GET', '/api/crew/reading', { token: tokenB });
    expectStatus(postRes, 200, 'GET /api/crew/reading (B after Reading skill)');
    const post = postRes.body as CrewReadingResponse;
    assert.equal(post.members.length, 2, 'A and B both visible');
    const viewA = post.members.find((m) => m.displayName === DISPLAY_A);
    const viewB = post.members.find((m) => m.displayName === DISPLAY_B);
    assert.ok(viewA && viewB, 'both members listed');
    assert.equal(viewA?.isMe, false);
    assert.equal(viewB?.isMe, true);
    assert.equal(viewA?.current?.title, aOv.current?.title);
    assert.equal(viewA?.current?.progressPct, aOv.current?.progressPct);
    assert.equal(viewA?.pagesPerDay7d, aOv.pagesPerDay7d);
    assert.equal(viewA?.finishedCount, 1);
    assert.equal(viewA?.finishedBooks[0]?.rating, 5);
    assert.equal(viewA?.finishedBooks[0]?.note, 'Loved it');
    assert.equal(viewB?.current, null);
    assert.equal(viewB?.pagesPerDay7d, 0);
    assert.equal(viewB?.finishedCount, 0);
    assert.deepEqual(viewB?.finishedBooks, []);

    // A view: self isMe=true, B isMe=false.
    const aCrewRes = await call('GET', '/api/crew/reading', { token: tokenA });
    expectStatus(aCrewRes, 200, 'GET /api/crew/reading (A)');
    const aCrew = aCrewRes.body as CrewReadingResponse;
    assert.equal(aCrew.members.length, 2);
    const aSelf = aCrew.members.find((m) => m.displayName === DISPLAY_A);
    const aOther = aCrew.members.find((m) => m.displayName === DISPLAY_B);
    assert.equal(aSelf?.isMe, true);
    assert.equal(aSelf?.current?.title, aOv.current?.title);
    assert.equal(aOther?.isMe, false);
    assert.equal(aOther?.current, null);
    assert.equal(aOther?.pagesPerDay7d, 0);

    return `B join 200 (role=member, memberCount=2); pre-skill B view: [A] only; post-skill B view: A(current="${aOv.current?.title.slice(0, 24)}" ${aOv.current?.progressPct}% pace=${aOv.pagesPerDay7d} finished=1 rating=5 note="Loved it", isMe=false) + B(empty, isMe=true); A view flags symmetric`;
  });

  /* ---------- 12. Crew privacy shareReading ---------- */

  await step('Privacy shareReading=false hides A entirely from B (no title/note leak); restore → visible', async () => {
    const ol = olEntry;
    assert.ok(ol, 'OL entry missing');
    const offRes = await call('PATCH', '/api/reading/privacy', { token: tokenA, body: { shareReading: false } });
    expectStatus(offRes, 200, 'PATCH privacy shareReading=false');
    const off = offRes.body as ReadingPrivacyResponse;
    assert.equal(off.shareReading, false);
    assert.equal(off.shareReadingPublic, false);

    const hiddenRes = await call('GET', '/api/crew/reading', { token: tokenB });
    expectStatus(hiddenRes, 200, 'GET /api/crew/reading (B, A hidden)');
    const hidden = hiddenRes.body as CrewReadingResponse;
    assert.equal(hidden.members.length, 1, 'only B visible');
    assert.equal(hidden.members[0]?.isMe, true);
    assert.equal(hidden.members[0]?.displayName, DISPLAY_B);
    for (const secret of [ol.title, MANUAL_TITLE, MANUAL_AUTHOR, 'Loved it']) {
      assert.ok(!hiddenRes.text.includes(secret), `hidden response must not leak "${secret.slice(0, 24)}"`);
    }

    const aOvRes = await call('GET', '/api/reading/overview', { token: tokenA });
    expectStatus(aOvRes, 200, 'GET overview (A, shareReading=false)');
    assert.equal((aOvRes.body as ReadingOverviewResponse).shareReading, false);
    assert.equal((aOvRes.body as ReadingOverviewResponse).shareReadingPublic, false);

    const aSelfRes = await call('GET', '/api/crew/reading', { token: tokenA });
    expectStatus(aSelfRes, 200, 'GET /api/crew/reading (A, hidden from self view)');
    const aSelf = aSelfRes.body as CrewReadingResponse;
    observe(
      `shareReading=false also removes A from A's own GET /api/crew/reading (members=${aSelf.members.length}: ${aSelf.members.map((m) => m.displayName).join(', ') || 'none'}) — consistent with getCrewReading filtering by share_reading !== false`,
    );

    const onRes = await call('PATCH', '/api/reading/privacy', { token: tokenA, body: { shareReading: true } });
    expectStatus(onRes, 200, 'PATCH privacy shareReading=true');
    const on = onRes.body as ReadingPrivacyResponse;
    assert.equal(on.shareReading, true);
    assert.equal(on.shareReadingPublic, false);
    const visibleRes = await call('GET', '/api/crew/reading', { token: tokenB });
    expectStatus(visibleRes, 200, 'GET /api/crew/reading (B, A restored)');
    const visible = visibleRes.body as CrewReadingResponse;
    assert.equal(visible.members.length, 2, 'A visible again');
    const backA = visible.members.find((m) => m.displayName === DISPLAY_A);
    assert.equal(backA?.current?.title, ol.title);
    assert.equal(backA?.finishedBooks[0]?.note, 'Loved it');

    return 'shareReading=false → B sees only self (isMe=true), response excludes book title, manual title, author and review note; A overview shareReading=false; restore → A visible again with current book + finished note';
  });

  /* ---------- 13. Privacy validation + shareReadingPublic ---------- */

  await step('Privacy PATCH validation (400) + shareReadingPublic default false → true → false', async () => {
    const beforeRes = await call('GET', '/api/reading/overview', { token: tokenA });
    expectStatus(beforeRes, 200, 'GET overview (A, before public flag)');
    assert.equal((beforeRes.body as ReadingOverviewResponse).shareReadingPublic, false, 'shareReadingPublic default false');

    const pubOn = await call('PATCH', '/api/reading/privacy', { token: tokenA, body: { shareReadingPublic: true } });
    expectStatus(pubOn, 200, 'PATCH shareReadingPublic=true');
    const pubOnBody = pubOn.body as ReadingPrivacyResponse;
    assert.equal(pubOnBody.shareReading, true);
    assert.equal(pubOnBody.shareReadingPublic, true);

    const midRes = await call('GET', '/api/reading/overview', { token: tokenA });
    expectStatus(midRes, 200, 'GET overview (A, shareReadingPublic=true)');
    assert.equal((midRes.body as ReadingOverviewResponse).shareReadingPublic, true);
    assert.equal((midRes.body as ReadingOverviewResponse).shareReading, true);

    const invalids: Array<[string, unknown]> = [
      ['empty {}', {}],
      ['shareReading:"yes"', { shareReading: 'yes' }],
      ['shareReading:1', { shareReading: 1 }],
      ['shareReadingPublic:null', { shareReadingPublic: null }],
      ['shareReadingPublic:"true"', { shareReadingPublic: 'true' }],
      ['unknown field {share:true}', { share: true }],
      ['mixed valid+unknown', { shareReading: true, extra: 1 }],
    ];
    for (const [label, body] of invalids) {
      const res = await call('PATCH', '/api/reading/privacy', { token: tokenA, body });
      expectError(res, 400, 'validation_error', `PATCH privacy ${label}`);
    }

    const pubOff = await call('PATCH', '/api/reading/privacy', { token: tokenA, body: { shareReadingPublic: false } });
    expectStatus(pubOff, 200, 'PATCH shareReadingPublic=false');
    const pubOffBody = pubOff.body as ReadingPrivacyResponse;
    assert.equal(pubOffBody.shareReading, true);
    assert.equal(pubOffBody.shareReadingPublic, false);
    return 'default false; PATCH true → overview shareReadingPublic=true; 7/7 invalid privacy bodies → 400 validation_error; restored false';
  });

  /* ---------- 14. Week boundary (fixed clock, service level) ---------- */

  await step('Week boundary (fixed clock, service): 6-days-ago included, 7-days-ago excluded, pace recalculated', async () => {
    const ol = olEntry;
    assert.ok(ol, 'OL entry missing');

    // Pure domain window sanity (today-6 .. today, oldest first).
    assert.deepEqual(lastSevenProofDays('2026-12-27'), [
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);

    const fixedToday = new Date('2027-03-15T12:00:00+05:30'); // fixed noon IST
    const insideNow = new Date('2027-03-09T12:00:00+05:30'); // 6 days before fixedToday → inside
    const outsideNow = new Date('2027-03-08T12:00:00+05:30'); // 7 days before fixedToday → outside

    const baseline = await getReadingOverview(userA, admin, fixedToday, skillA);
    assert.equal(baseline.pagesThisWeek, 0, 'baseline at fixed clock: no sessions in 2027-03-09..2027-03-15 window');
    assert.equal(baseline.minutesThisWeek, 0);
    assert.equal(baseline.pagesPerDay7d, 0);
    assert.equal(baseline.activeDaysThisWeek, 0);
    assert.equal(baseline.finishedCount, 1, 'shelf state unaffected by fixed clock');
    assert.equal(baseline.current?.id, ol.id);

    const inside = await logReadingSession(
      userA,
      ol.id,
      { pages: 35, minutes: 40, note: 'qa-window-inside' },
      admin,
      insideNow,
    );
    assert.equal(inside.session.proofDate, '2027-03-09', 'inside session Proof Day = fixedToday-6d');
    assert.equal(inside.session.pages, 35);
    assert.equal(inside.session.minutes, 40);

    const outside = await logReadingSession(
      userA,
      ol.id,
      { pages: 70, minutes: 80, note: 'qa-window-outside' },
      admin,
      outsideNow,
    );
    assert.equal(outside.session.proofDate, '2027-03-08', 'outside session Proof Day = fixedToday-7d');
    assert.equal(outside.session.pages, 70);
    assert.equal(outside.session.minutes, 80);

    const after = await getReadingOverview(userA, admin, fixedToday, skillA);
    assert.equal(after.pagesThisWeek, 35, 'only the inside-window session pages count');
    assert.equal(after.minutesThisWeek, 40, 'only the inside-window session minutes count');
    assert.equal(after.pagesPerDay7d, 5, 'pace recalculated = round(35/7, 1) = 5');
    assert.equal(after.pagesPerDay7d, computePagesPerDay7d(after.pagesThisWeek));
    assert.equal(after.activeDaysThisWeek, 1, 'one active Proof Day inside the window');
    const recentIds = after.recentSessions.map((s: ReadingSession) => s.id);
    assert.ok(recentIds.includes(inside.session.id), 'recentSessions includes inside session');
    assert.ok(recentIds.includes(outside.session.id), 'recentSessions lists outside session too (not window-filtered)');
    assert.equal(after.shelf.length, baseline.shelf.length, 'shelf unchanged');
    assert.equal(after.finishedCount, 1);

    // DB evidence for the proof_date boundary values.
    const { data: dbRows, error: dbErr } = await admin
      .from('reading_sessions')
      .select('id, proof_date, pages, minutes')
      .in('id', [inside.session.id, outside.session.id]);
    if (dbErr) throw new Error(`reading_sessions read failed: ${dbErr.code}`);
    const rows = (dbRows ?? []) as Array<{ id: string; proof_date: string; pages: number; minutes: number }>;
    assert.equal(rows.length, 2);
    const insideRow = rows.find((r) => r.id === inside.session.id);
    const outsideRow = rows.find((r) => r.id === outside.session.id);
    assert.equal(insideRow?.proof_date, '2027-03-09');
    assert.equal(outsideRow?.proof_date, '2027-03-08');

    return `fixedToday=2027-03-15T12:00+05:30; window 2027-03-09..15; baseline pages=0 pace=0 → inside(03-09, 35p/40m) + outside(03-08, 70p/80m) → pagesThisWeek=${after.pagesThisWeek} minutesThisWeek=${after.minutesThisWeek} pagesPerDay7d=${after.pagesPerDay7d} activeDays=${after.activeDaysThisWeek}; DB proof_date 2027-03-09/2027-03-08; recentSessions unfiltered by window`;
  });
}

/* ------------------------------------------------------------------ */
/* Cleanup + zero-leftover assertion                                    */
/* ------------------------------------------------------------------ */

async function cleanup(): Promise<string> {
  // 1. Collect book_cache rows tied to our entries before the users (and cascaded entries) disappear.
  if (createdUserIds.length > 0) {
    const { data, error } = await admin.from('reading_entries').select('book_id').in('user_id', createdUserIds);
    if (!error) {
      for (const row of (data ?? []) as Array<{ book_id: string | null }>) {
        if (row.book_id && !preExistingBookCacheIds.has(row.book_id)) createdBookCacheIds.add(row.book_id);
      }
    }
  }
  const cacheIds = [...createdBookCacheIds].filter((id) => !preExistingBookCacheIds.has(id));

  // 2. Delete auth users (cascades profiles, skills, habit_plans, reading_entries/sessions, crew_members, checkins).
  for (const id of createdUserIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) console.error(`cleanup deleteUser failed for ${id.slice(0, 8)}…: ${error.message}`);
  }
  // 3. Delete crews created by this script.
  for (const cid of createdCrewIds) {
    const { error } = await admin.from('crews').delete().eq('id', cid);
    if (error) console.error(`cleanup crew delete failed for ${cid.slice(0, 8)}…: ${error.code}`);
  }
  // 4. Delete ONLY newly created book_cache rows (never pre-existing cache/demo/owner rows).
  if (cacheIds.length > 0) {
    const { error } = await admin.from('book_cache').delete().in('id', cacheIds);
    if (error) console.error(`cleanup book_cache delete failed: ${error.code}`);
  }

  // 5. Leftover counts.
  const counts: Record<string, number> = {};
  try {
    const userTables: Array<[string, string]> = [
      ['profiles', 'id'],
      ['skills', 'user_id'],
      ['habit_plans', 'user_id'],
      ['reading_entries', 'user_id'],
      ['reading_sessions', 'user_id'],
      ['crew_members', 'user_id'],
      ['checkins', 'user_id'],
    ];
    for (const [table, column] of userTables) {
      try {
        counts[table] = await dbCount(table, column, createdUserIds);
      } catch {
        counts[table] = -1;
      }
    }
    try {
      counts.crews = await dbCount('crews', 'id', createdCrewIds);
    } catch {
      counts.crews = -1;
    }
    try {
      counts.crew_members_by_crew = await dbCount('crew_members', 'crew_id', createdCrewIds);
    } catch {
      counts.crew_members_by_crew = -1;
    }
    try {
      counts.book_cache = await dbCount('book_cache', 'id', cacheIds);
    } catch {
      counts.book_cache = -1;
    }

    let authLeft = 0;
    for (const id of createdUserIds) {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (!error && data?.user) authLeft += 1;
    }
    counts.auth_users = authLeft;

    // Auth users before/after must be identical once our throwaway users are deleted.
    try {
      const authAfter = await listAllAuthUserIds();
      const added = [...authAfter].filter((id) => !authUsersBefore.has(id));
      const removed = [...authUsersBefore].filter((id) => !authAfter.has(id));
      counts.auth_user_set_diff = added.length + removed.length;
      if (added.length > 0) console.error(`auth users added outside test set: ${added.length}`);
      if (removed.length > 0) console.error(`auth users removed outside test set: ${removed.length}`);
    } catch {
      counts.auth_user_set_diff = -1;
    }

    // Storage: this script never uploads photos; assert nothing lingers under our users' folders.
    let storageLeft = 0;
    for (const id of createdUserIds) {
      const top = await admin.storage.from('practice-photos').list(id);
      for (const entry of top.data ?? []) {
        const nested = await admin.storage.from('practice-photos').list(`${id}/${entry.name}`);
        const nestedFiles = nested.data ?? [];
        storageLeft += nestedFiles.length > 0 ? nestedFiles.length : 1;
      }
    }
    counts.storage_objects = storageLeft;
  } catch (error) {
    counts.leftover_probe_error = 1;
    console.error(`cleanup leftover probe failed: ${errorDetail(error)}`);
  }

  const summary = Object.entries(counts)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');
  const bad = Object.values(counts).some((n) => n !== 0);
  if (bad) throw new Error(`leftover/shifted rows detected: ${summary}`);
  return `users=${createdUserIds.length} deleted, crews=${createdCrewIds.length} deleted, newBookCacheRows=${cacheIds.length} deleted (pre-existing book_cache snapshot=${preExistingBookCacheIds.size} kept); all counts 0: ${summary}`;
}

/* ------------------------------------------------------------------ */
/* Main                                                                 */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  let options: Options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(errorDetail(error));
    process.exitCode = 1;
    return;
  }
  if (options.help) {
    usage();
    return;
  }
  base = options.base;

  let setupOk = false;
  try {
    await setup();
    setupOk = true;
  } catch (error) {
    const detail = errorDetail(error);
    results.push({ name: 'Setup', ok: false, detail });
    console.log(`FAIL  Setup — ${detail}`);
  }

  if (setupOk) {
    try {
      await runSteps();
    } catch (error) {
      // A thrown error outside `step()` means a step aborted unexpectedly; record it instead of
      // skipping cleanup.
      const detail = errorDetail(error);
      results.push({ name: 'Run (unexpected abort)', ok: false, detail });
      console.log(`FAIL  Run (unexpected abort) — ${detail}`);
    }
  }

  if (admin) {
    try {
      const detail = await cleanup();
      results.push({ name: 'Cleanup: zero leftover rows', ok: true, detail });
      console.log(`PASS  Cleanup: zero leftover rows — ${detail}`);
    } catch (error) {
      const detail = errorDetail(error);
      results.push({ name: 'Cleanup: zero leftover rows', ok: false, detail });
      console.log(`FAIL  Cleanup: zero leftover rows — ${detail}`);
    }
  } else {
    results.push({ name: 'Cleanup: zero leftover rows', ok: false, detail: 'admin client was never created' });
  }

  console.log('\n=== Observed edge-case behaviours ===');
  if (observations.length === 0) console.log('(none recorded)');
  for (const [i, text] of observations.entries()) console.log(`${i + 1}. ${text}`);

  console.log('\n=== verify-reading-e2e summary ===');
  console.log('STATUS | STEP | DETAIL');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} | ${r.name} | ${r.detail}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} steps passed`);
  if (passed !== results.length) process.exitCode = 1;
}

await main().catch((error) => {
  console.error('verify-reading-e2e crashed:', errorDetail(error));
  process.exitCode = 1;
});
