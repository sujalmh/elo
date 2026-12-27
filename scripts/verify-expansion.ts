/**
 * One-command local live smoke for the web expansion (activities / contact / cron / webhook
 * + Reading inside the Reading skill).
 *
 *   bun scripts/verify-expansion.ts [--base http://localhost:3117]
 *
 * Assumes a local dev server is already running at `--base` with the same Supabase + secrets
 * from `.env.local` and SARVAM_VOICE_CALLS_ENABLED=0 (the script refuses to run when calls are
 * enabled and NEVER places an outbound call). Creates throwaway QA users/crew/skills/entries,
 * drives real HTTP routes plus fixed-clock service state-machine cases, and deletes everything
 * it created in `finally` (asserting zero leftovers). Safe to re-run.
 *
 * Only external network call: Open Library search through GET /api/books/search.
 */

import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAdminEnv } from '../lib/env';
import type {
  ActivityCallCronResponse,
  ActivityListResponse,
  ActivityMutationResponse,
  ActivitySummary,
  BookSearchResponse,
  BookSearchResult,
  ContactSettingsResponse,
  CreateActivityRequest,
  CrewReadingResponse,
  ReadingEntry,
  ReadingEntryResponse,
  ReadingOverviewResponse,
  ReadingPrivacyResponse,
  ReadingSessionResponse,
  SarvamOutboundWebhookResponse,
} from '../lib/contracts';
import type { ActiveMembership } from '../lib/authz';
import { addDays, eventForProofDate, issueNoFor, proofDateFor } from '../lib/scoring/calendar';
import { istDateString, istDateTimeToInstant } from '../lib/domain/activityCalls';
import { parseBookId } from '../lib/domain/reading';
import { createActivity, listActivities } from '../lib/services/activities';
import { processSarvamOutboundWebhook, scheduleSnoozeCallback, syncActivityCallJobs } from '../lib/services/activityCalls';
import { createShareCard } from '../lib/services/shareCards';
import { getPublicShareCard } from '../lib/services/publicCard';

/* ------------------------------------------------------------------ */
/* CLI + config                                                         */
/* ------------------------------------------------------------------ */

const DEFAULT_BASE = 'http://localhost:3117';
const PASSWORD = 'SmokeTest!2026';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const DISPLAY_A = 'QA Alpha';
const DISPLAY_B = 'QA Beta';
// Synthetic, non-dialed E.164 numbers (calls stay off for the whole run).
const QA_PHONE_A = '+919000000001';
const FIXED_NOW = new Date('2026-12-27T10:00:00+05:30'); // in-window 10:00 IST
const FIXED_QUERY = { from: '2026-12-26', to: '2026-12-28' } as const;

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
  console.log(`Usage: bun scripts/verify-expansion.ts [--base <url>] [--help]

Runs the local live expansion smoke against an already-running dev server.
  --base <url>   Server origin (default ${DEFAULT_BASE})
  --help, -h     Show this help

Requires .env.local (Bun auto-loads it) with SARVAM_VOICE_CALLS_ENABLED=0.
Never places calls; cleans up every throwaway row it creates.`);
}

/* ------------------------------------------------------------------ */
/* Result table                                                         */
/* ------------------------------------------------------------------ */

interface StepResult {
  name: string;
  ok: boolean;
  detail: string;
}

const results: StepResult[] = [];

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

function maskPhone(phone: string): string {
  return `••••${phone.slice(-4)}`;
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Postgres timestamptz may serialize as +00:00 instead of .000Z; compare instants, not strings. */
function assertSameInstant(actual: string | null | undefined, expected: string, message: string): void {
  assert.ok(actual, `${message} (missing timestamp)`);
  assert.equal(Date.parse(actual), Date.parse(expected), message);
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                         */
/* ------------------------------------------------------------------ */

interface HttpResult {
  status: number;
  body: unknown;
  text: string;
}

function getSetCookies(res: Response): string[] {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

function expectStatus(res: HttpResult, expected: number, label: string): void {
  if (res.status !== expected) {
    const code =
      (res.body as { error?: { code?: string } } | null)?.error?.code ?? 'unknown_error';
    throw new Error(`${label}: expected HTTP ${expected}, got ${res.status} (${code})`);
  }
}

async function login(base: string, email: string, password: string): Promise<string> {
  const res = await fetch(`${base}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Origin: base },
    body: JSON.stringify({ email, password }),
  });
  if (res.status !== 200) throw new Error(`login failed HTTP ${res.status}`);
  const raw = await res.text();
  const parsed = raw ? (JSON.parse(raw) as { status?: string }) : null;
  assert.equal(parsed?.status, 'signed_in', 'login response not signed_in');
  const cookies = getSetCookies(res);
  assert.ok(cookies.length > 0, 'login set no session cookies');
  const jar = new Map<string, string>();
  for (const header of cookies) {
    const pair = header.split(';')[0] ?? '';
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  assert.ok(jar.size > 0, 'empty cookie jar after login');
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

/* ------------------------------------------------------------------ */
/* State                                                                */
/* ------------------------------------------------------------------ */

const createdUserIds: string[] = [];
const createdCrewIds: string[] = [];
const createdBookCacheIds = new Set<string>();

let base = DEFAULT_BASE;
let admin: SupabaseClient;
let userA = '';
let userB = '';
let cookieA = '';
let cookieB = '';
let crewId = '';
let membershipA: ActiveMembership;
let membershipB: ActiveMembership;
let skillGuitarA = '';
let readingSkillA = '';
let readingSkillB = '';
let cronSecret = '';
let webhookToken = '';
let stamp = '';

// Cross-step handles (only used for visibility into the same script's rows).
let groupActivityId = '';
let skillActivityId = '';
let bHttpActivityId = '';
let firstBook: BookSearchResult | null = null;
let readingEntry: ReadingEntry | null = null;
let loggedPages = 0;

/* ------------------------------------------------------------------ */
/* Supabase helpers                                                     */
/* ------------------------------------------------------------------ */

interface DbJob {
  id: string;
  activity_id: string;
  user_id: string;
  kind: 'initial' | 'snooze';
  attempt_no: number;
  scheduled_for: string;
  status: string;
  provider_attempt_id: string | null;
  provider_interaction_id: string | null;
  intent: string | null;
  snooze_minutes: number | null;
  error_code: string | null;
}

interface DbParticipant {
  response: string | null;
  responded_via: string | null;
  responded_at: string | null;
  snooze_minutes: number | null;
}

function crewCode(): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

async function createUser(name: string, color: string, role: 'a' | 'b'): Promise<{ id: string; email: string }> {
  const email = `qa-expansion-${stamp}-${role}@example.com`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: name, avatar_color: color, consent_at: new Date().toISOString() },
  });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message ?? 'missing user'}`);
  createdUserIds.push(data.user.id);
  const { error: profileError } = await admin.from('profiles').upsert({
    id: data.user.id,
    display_name: name,
    avatar_color: color,
    onboarded_at: new Date().toISOString(),
  });
  if (profileError) throw new Error(`profile upsert failed: ${profileError.code}`);
  return { id: data.user.id, email };
}

function templateLadder(skillName: string) {
  return {
    levels: [1, 2, 3, 4, 5].map((n) => ({
      n,
      title: `Level ${n}`,
      canDo: [`Do ${n}a`, `Do ${n}b`, `Do ${n}c`],
      exampleProof: `A small proof for ${skillName} level ${n}.`,
    })),
    starterTask: `Try ${skillName} slowly.`,
    firstWeekPlan: 'Five short sessions.',
    cheatSheet: ['Slow down', 'Name one detail', 'Review tomorrow'],
    source: 'template' as const,
  };
}

async function seedSkill(userId: string, name: string, preferredTime = '19:30'): Promise<string> {
  const skillId = randomUUID();
  const { error: skillError } = await admin.from('skills').insert({
    id: skillId,
    user_id: userId,
    name,
    declared_level: 'some',
    ladder_json: templateLadder(name),
    focus_milestone: `Focus for ${name}`,
    active: true,
  });
  if (skillError) throw new Error(`skill insert failed: ${skillError.code}`);
  const { error: planError } = await admin.from('habit_plans').insert({
    skill_id: skillId,
    user_id: userId,
    days_of_week: [true, true, true, true, true, true, true],
    minutes_target: 20,
    preferred_time: preferredTime,
    if_then_text: `If it is ${preferredTime}, then I will practise ${name} for 20 minutes.`,
  });
  if (planError) throw new Error(`plan insert failed: ${planError.code}`);
  return skillId;
}

async function jobsFor(activityId: string): Promise<DbJob[]> {
  const { data, error } = await admin
    .from('activity_call_jobs')
    .select(
      'id, activity_id, user_id, kind, attempt_no, scheduled_for, status, provider_attempt_id, provider_interaction_id, intent, snooze_minutes, error_code',
    )
    .eq('activity_id', activityId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw new Error(`jobs read failed: ${error.code}`);
  return (data ?? []) as unknown as DbJob[];
}

async function participantFor(activityId: string, userId: string): Promise<DbParticipant | null> {
  const { data, error } = await admin
    .from('activity_participants')
    .select('response, responded_via, responded_at, snooze_minutes')
    .eq('activity_id', activityId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(`participant read failed: ${error.code}`);
  return (data as DbParticipant | null) ?? null;
}

async function stageDialing(jobId: string, attemptId: string, at: Date): Promise<void> {
  const { error } = await admin
    .from('activity_call_jobs')
    .update({ status: 'dialing', provider_attempt_id: attemptId, started_at: at.toISOString() })
    .eq('id', jobId);
  if (error) throw new Error(`stage dialing failed: ${error.code}`);
}

interface WebhookInput {
  jobId: string;
  activityId: string;
  userId: string;
  attemptId: string;
  status: 'connected' | 'no_answer' | 'busy' | 'failed';
  intent?: string;
  snoozeMinutes?: number;
  duration?: number;
  includeFinalVariables?: boolean;
}

function webhookPayload(input: WebhookInput): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    attempt_id: input.attemptId,
    status: input.status,
    duration: input.duration ?? 30,
    interaction_id: `qa-interaction-${input.attemptId}`,
    webhook_config: {
      metadata: { callJobId: input.jobId, activityId: input.activityId, userId: input.userId },
    },
  };
  if (input.status === 'connected' && input.includeFinalVariables !== false) {
    const vars: Record<string, unknown> = {};
    if (input.intent !== undefined) vars.intent = input.intent;
    if (input.snoozeMinutes !== undefined) vars.snooze_minutes = input.snoozeMinutes;
    payload.final_agent_variables = vars;
  }
  if (input.status === 'failed') payload.failure_reason = 'qa_failed';
  return payload;
}

async function api(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  opts: { cookie?: string; body?: unknown } = {},
): Promise<HttpResult> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.cookie) headers.Cookie = opts.cookie;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (method !== 'GET') headers.Origin = base;
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }
  return { status: res.status, body: parsed, text };
}

async function createServiceActivity(
  ownerId: string,
  skillId: string,
  startsAt: Date,
  now: Date,
  overrides: Partial<CreateActivityRequest> = {},
): Promise<ActivitySummary> {
  const membership = ownerId === userA ? membershipA : membershipB;
  const mutation = await createActivity(
    ownerId,
    {
      kind: 'skill',
      skillId,
      title: 'QA Call Test',
      startsAt: startsAt.toISOString(),
      callReminder: true,
      callLeadMinutes: 0,
      ...overrides,
    },
    membership,
    admin,
    now,
  );
  return mutation.activity;
}

async function serviceSummary(
  userId: string,
  membership: ActiveMembership,
  activityId: string,
  now: Date,
): Promise<ActivitySummary> {
  const list = await listActivities(userId, membership, { ...FIXED_QUERY }, admin, now);
  const found = list.activities.find((activity) => activity.id === activityId);
  assert.ok(found, 'activity summary not found in listActivities');
  return found;
}

async function existingBookCacheIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('book_cache').select('id').range(from, from + 999);
    if (error) throw new Error(`book_cache snapshot failed: ${error.code}`);
    const rows = (data ?? []) as { id: string }[];
    for (const row of rows) ids.add(row.id);
    if (rows.length < 1000) break;
  }
  return ids;
}

/* ------------------------------------------------------------------ */
/* Setup                                                                */
/* ------------------------------------------------------------------ */

async function setup(): Promise<void> {
  if (process.env.SARVAM_VOICE_CALLS_ENABLED === '1') {
    throw new Error('Refusing to run: SARVAM_VOICE_CALLS_ENABLED must be 0 (no outbound calls allowed)');
  }
  process.env.SARVAM_VOICE_CALLS_ENABLED = '0';

  cronSecret = process.env.CRON_SECRET?.trim() ?? '';
  webhookToken = process.env.CALL_WEBHOOK_TOKEN?.trim() ?? '';
  assert.ok(cronSecret, 'CRON_SECRET missing in env (.env.local)');
  assert.ok(webhookToken, 'CALL_WEBHOOK_TOKEN missing in env (.env.local)');

  const { url, serviceRoleKey } = requireSupabaseAdminEnv();
  admin = createClient(url, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  stamp = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;

  const a = await createUser(DISPLAY_A, 'marigold', 'a');
  const b = await createUser(DISPLAY_B, 'leaf', 'b');
  userA = a.id;
  userB = b.id;

  crewId = randomUUID();
  createdCrewIds.push(crewId);
  const { error: crewError } = await admin.from('crews').insert({
    id: crewId,
    name: `QA Exp ${stamp.slice(-4).toUpperCase()}`.slice(0, 24),
    code: crewCode(),
    created_by: userA,
  });
  if (crewError) throw new Error(`crew insert failed: ${crewError.code}`);
  const { error: memberError } = await admin.from('crew_members').insert([
    { crew_id: crewId, user_id: userA, role: 'admin', active: true },
    { crew_id: crewId, user_id: userB, role: 'member', active: true },
  ]);
  if (memberError) throw new Error(`crew_members insert failed: ${memberError.code}`);

  membershipA = { crewId, role: 'admin' };
  membershipB = { crewId, role: 'member' };

  skillGuitarA = await seedSkill(userA, 'Guitar', '19:00');
  readingSkillA = await seedSkill(userA, 'Reading', '19:30');
  readingSkillB = await seedSkill(userB, 'Reading', '19:30');

  cookieA = await login(base, a.email, PASSWORD);
  cookieB = await login(base, b.email, PASSWORD);
}

/* ------------------------------------------------------------------ */
/* Steps                                                                */
/* ------------------------------------------------------------------ */

async function runSteps(): Promise<void> {
  const tomorrow = addDays(istDateString(new Date()), 1);
  const groupStarts = istDateTimeToInstant(tomorrow, '19:00');
  const skillStarts = istDateTimeToInstant(tomorrow, '20:00');
  const expectedGroupInitial = new Date(groupStarts.getTime() - 30 * 60_000).toISOString();
  const expectedSkillInitial = new Date(skillStarts.getTime() - 5 * 60_000).toISOString();

  /* ---------- 1. Unauthenticated gates ---------- */

  await step('HTTP auth gates: unauthenticated routes return 401', async () => {
    const checks: Array<[string, 'GET' | 'POST' | 'PATCH', string, unknown?]> = [
      ['GET', 'GET', '/api/contact'],
      ['PATCH', 'PATCH', '/api/contact', { callConsent: true }],
      ['GET', 'GET', '/api/activities'],
      ['POST', 'POST', '/api/activities', { kind: 'group', title: 'QA no auth', startsAt: groupStarts.toISOString() }],
      ['GET', 'GET', '/api/reading/overview'],
      ['POST', 'POST', '/api/reading/entries', { skillId: readingSkillA, manual: { title: 'QA' } }],
      ['PATCH', 'PATCH', '/api/reading/privacy', { shareReading: false }],
      ['GET', 'GET', '/api/books/search?q=Atomic%20Habits'],
      ['GET', 'GET', '/api/crew/reading'],
    ];
    for (const [label, method, path, body] of checks) {
      const res = await api(method, path, body !== undefined ? { body } : {});
      expectStatus(res, 401, `${label} ${path}`);
    }
    return `${checks.length} routes rejected without a session`;
  });

  /* ---------- 2. Contact defaults ---------- */

  await step('Contact defaults: not callable, no phone, consent false', async () => {
    const res = await api('GET', '/api/contact', { cookie: cookieA });
    expectStatus(res, 200, 'GET /api/contact');
    const contact = (res.body as ContactSettingsResponse).contact;
    assert.equal(contact.phoneE164, null);
    assert.equal(contact.callConsent, false);
    assert.equal(contact.callConsentAt, null);
    assert.equal(contact.callRemindersEnabled, false);
    assert.equal(contact.callable, false);
    const resB = await api('GET', '/api/contact', { cookie: cookieB });
    expectStatus(resB, 200, 'GET /api/contact (B)');
    assert.equal((resB.body as ContactSettingsResponse).contact.callable, false);
    return 'A and B: callable=false';
  });

  /* ---------- 3. Group + skill activities before consent ---------- */

  await step('Activities (HTTP): group auto-adds participants; skill activity; no consent → no call job', async () => {
    const groupRes = await api('POST', '/api/activities', {
      cookie: cookieA,
      body: {
        kind: 'group',
        title: 'QA Group Sync',
        startsAt: groupStarts.toISOString(),
        durationMinutes: 30,
        callReminder: true,
      },
    });
    expectStatus(groupRes, 201, 'POST group activity');
    const group = (groupRes.body as ActivityMutationResponse).activity;
    groupActivityId = group.id;
    assert.equal(group.kind, 'group');
    assert.equal(group.callReminder, true);
    assert.equal(group.callLeadMinutes, 30);
    assert.equal(group.myStatus, null);
    assert.equal(group.participants.length, 2, 'group auto-adds both active crew members');
    assert.deepEqual(
      group.participants.map((p) => p.displayName).sort(),
      [DISPLAY_A, DISPLAY_B].sort(),
    );

    const skillRes = await api('POST', '/api/activities', {
      cookie: cookieA,
      body: {
        kind: 'skill',
        skillId: skillGuitarA,
        startsAt: skillStarts.toISOString(),
        durationMinutes: 20,
        callReminder: true,
        callLeadMinutes: 5,
      },
    });
    expectStatus(skillRes, 201, 'POST skill activity');
    const skill = (skillRes.body as ActivityMutationResponse).activity;
    skillActivityId = skill.id;
    assert.equal(skill.kind, 'skill');
    assert.equal(skill.skillId, skillGuitarA);
    assert.equal(skill.skillName, 'Guitar');
    assert.equal(skill.callReminder, true);
    assert.equal(skill.callLeadMinutes, 5);
    assert.equal(skill.participants.length, 0);
    assert.equal(skill.myStatus, null);

    // B (no consent) creates a skill activity too; used later to prove the cron scheduler creates no job.
    const bRes = await api('POST', '/api/activities', {
      cookie: cookieB,
      body: {
        kind: 'skill',
        skillId: readingSkillB,
        startsAt: skillStarts.toISOString(),
        callReminder: true,
      },
    });
    expectStatus(bRes, 201, 'POST skill activity (B)');
    const bActivity = (bRes.body as ActivityMutationResponse).activity;
    bHttpActivityId = bActivity.id;
    assert.equal(bActivity.kind, 'skill');

    assert.equal((await jobsFor(groupActivityId)).length, 0, 'no call job without consent');
    assert.equal((await jobsFor(skillActivityId)).length, 0, 'no skill call job without consent');
    assert.equal((await jobsFor(bHttpActivityId)).length, 0, 'no B call job without consent');

    const listRes = await api('GET', `/api/activities?from=${tomorrow}&to=${tomorrow}`, { cookie: cookieA });
    expectStatus(listRes, 200, 'GET /api/activities');
    const list = (listRes.body as ActivityListResponse).activities;
    const groupSeen = list.find((a) => a.id === groupActivityId);
    const skillSeen = list.find((a) => a.id === skillActivityId);
    assert.ok(groupSeen, 'group activity listed');
    assert.ok(skillSeen, 'skill activity listed');
    assert.equal(groupSeen.call.state, 'none');
    assert.equal(groupSeen.call.reason, 'no_contact_consent');
    assert.equal(skillSeen.call.state, 'none');
    assert.equal(skillSeen.call.reason, 'no_contact_consent');
    return `group participants=${group.participants.length}; callJobs=0`;
  });

  /* ---------- 4. Contact consent enables jobs + GET reflects ---------- */

  await step('Contact PATCH (phone+consent+enabled) → callable; initial jobs scheduled; GET /api/activities reflects', async () => {
    const patchRes = await api('PATCH', '/api/contact', {
      cookie: cookieA,
      body: { phoneE164: QA_PHONE_A, callConsent: true, callRemindersEnabled: true },
    });
    expectStatus(patchRes, 200, 'PATCH /api/contact');
    const contact = (patchRes.body as ContactSettingsResponse).contact;
    assert.equal(contact.phoneE164, QA_PHONE_A);
    assert.equal(contact.callConsent, true);
    assert.equal(contact.callRemindersEnabled, true);
    assert.equal(contact.callable, true);
    assert.ok(contact.callConsentAt, 'consent timestamp stored');
    assert.ok(contact.callConsentVersion, 'consent version stored');

    const groupJobs = await jobsFor(groupActivityId);
    assert.equal(groupJobs.length, 1, 'only A gets a call job (B has no consent)');
    assert.equal(groupJobs[0].user_id, userA);
    assert.equal(groupJobs[0].kind, 'initial');
    assert.equal(groupJobs[0].attempt_no, 1);
    assert.equal(groupJobs[0].status, 'scheduled');
    assertSameInstant(groupJobs[0].scheduled_for, expectedGroupInitial, 'group initial job scheduled at startsAt-30m');

    const skillJobs = await jobsFor(skillActivityId);
    assert.equal(skillJobs.length, 1);
    assert.equal(skillJobs[0].kind, 'initial');
    assert.equal(skillJobs[0].status, 'scheduled');
    assertSameInstant(skillJobs[0].scheduled_for, expectedSkillInitial, 'skill initial job scheduled at startsAt-5m');
    assert.equal((await jobsFor(bHttpActivityId)).length, 0, 'B still has no call job');

    const listRes = await api('GET', `/api/activities?from=${tomorrow}&to=${tomorrow}`, { cookie: cookieA });
    expectStatus(listRes, 200, 'GET /api/activities after consent');
    const list = (listRes.body as ActivityListResponse).activities;
    const group = list.find((a) => a.id === groupActivityId);
    const skill = list.find((a) => a.id === skillActivityId);
    assert.ok(group && skill);
    assert.equal(group.call.state, 'scheduled');
    assertSameInstant(group.call.scheduledAt, expectedGroupInitial, 'GET group call.scheduledAt');
    assert.equal(group.call.isCallback, false);
    assert.equal(group.call.enabled, false, 'local server must run with calls disabled');
    assert.equal(skill.call.state, 'scheduled');
    assertSameInstant(skill.call.scheduledAt, expectedSkillInitial, 'GET skill call.scheduledAt');

    const getRes = await api('GET', '/api/contact', { cookie: cookieA });
    expectStatus(getRes, 200, 'GET /api/contact after PATCH');
    assert.equal((getRes.body as ContactSettingsResponse).contact.callable, true);
    return `callable=true phone=${maskPhone(QA_PHONE_A)}; group job=${expectedGroupInitial}; skill job=${expectedSkillInitial}`;
  });

  /* ---------- 5. Cron route ---------- */

  await step('Cron POST /api/cron/activity-calls: 401 no/wrong secret; 200 callsEnabled=false dialed=0; no outbound', async () => {
    const noAuth = await api('POST', '/api/cron/activity-calls');
    expectStatus(noAuth, 401, 'cron no auth');
    const wrong = await api('POST', '/api/cron/activity-calls', {
      cookie: cookieA,
      body: {},
    });
    // (cookie auth alone must not authorize cron)
    expectStatus(wrong, 401, 'cron with user cookie but no bearer');
    const wrongBearer = await fetch(`${base}/api/cron/activity-calls`, {
      method: 'POST',
      headers: { Authorization: `Bearer wrong-${stamp}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    assert.equal(wrongBearer.status, 401, 'cron wrong secret → 401');

    const res = await fetch(`${base}/api/cron/activity-calls`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cronSecret}`, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const raw = await res.text();
    assert.equal(res.status, 200, `cron with secret HTTP ${res.status}`);
    const body = JSON.parse(raw) as ActivityCallCronResponse;
    assert.equal(body.callsEnabled, false, 'SARVAM_VOICE_CALLS_ENABLED must be off on the dev server');
    assert.equal(body.dialed, 0);
    assert.equal(body.failures, 0);
    assert.equal(typeof body.materialized, 'number');
    assert.equal(typeof body.scheduled, 'number');
    assert.equal(typeof body.skipped, 'number');

    const groupJobs = await jobsFor(groupActivityId);
    assert.equal(groupJobs.length, 1);
    assert.equal(groupJobs[0].status, 'scheduled', 'cron never dials while calls are disabled');
    const skillJobs = await jobsFor(skillActivityId);
    assert.equal(skillJobs.length, 1);
    assert.equal(skillJobs[0].status, 'scheduled');
    assert.equal((await jobsFor(bHttpActivityId)).length, 0, 'scheduler creates no job for no-consent B');

    return `callsEnabled=false dialed=0 scheduled=${body.scheduled} skipped=${body.skipped} materialized=${body.materialized}`;
  });

  /* ---------- 6. Webhook token + no-op ---------- */

  await step('Webhook bad token → 401; valid token + {} → 200 {ok:true, processed:false}', async () => {
    const bad = await api('POST', '/api/webhooks/sarvam/outbound?token=wrong-token', { body: {} });
    expectStatus(bad, 401, 'webhook bad token');
    const missing = await api('POST', '/api/webhooks/sarvam/outbound', { body: {} });
    expectStatus(missing, 401, 'webhook missing token');
    const ok = await api('POST', `/api/webhooks/sarvam/outbound?token=${encodeURIComponent(webhookToken)}`, {
      body: {},
    });
    expectStatus(ok, 200, 'webhook valid token {}');
    const body = ok.body as SarvamOutboundWebhookResponse;
    assert.equal(body.ok, true);
    assert.equal(body.processed, false);
    return 'token gate + empty payload no-op';
  });

  /* ---------- 7. HTTP webhook connected do_now ---------- */

  await step('Webhook route connected+do_now → participant in via call, job completed, GET reflects', async () => {
    const startsAt = istDateTimeToInstant(tomorrow, '20:30');
    const activity = await createServiceActivity(userA, skillGuitarA, startsAt, new Date());
    const jobs = await jobsFor(activity.id);
    assert.equal(jobs.length, 1);
    const job = jobs[0];
    assert.equal(job.kind, 'initial');
    assert.equal(job.status, 'scheduled');
    assertSameInstant(job.scheduled_for, startsAt.toISOString(), 'HTTP webhook activity initial job time');

    const attemptId = `qa-attempt-${stamp}-http`;
    const interactionId = `qa-interaction-${stamp}-http`;
    await stageDialing(job.id, attemptId, new Date());
    const payload = {
      attempt_id: attemptId,
      status: 'connected',
      duration: 42,
      interaction_id: interactionId,
      final_agent_variables: { intent: 'do_now' },
      webhook_config: {
        metadata: { callJobId: job.id, activityId: activity.id, userId: userA },
      },
    };
    const res = await api('POST', `/api/webhooks/sarvam/outbound?token=${encodeURIComponent(webhookToken)}`, {
      body: payload,
    });
    expectStatus(res, 200, 'webhook connected do_now');
    assert.deepEqual(res.body, { ok: true, processed: true });

    const after = await jobsFor(activity.id);
    assert.equal(after.length, 1, 'no callback scheduled for do_now');
    assert.equal(after[0].status, 'completed');
    assert.equal(after[0].intent, 'do_now');
    assert.equal(after[0].provider_interaction_id, interactionId);
    const participant = await participantFor(activity.id, userA);
    assert.equal(participant?.response, 'in');
    assert.equal(participant?.responded_via, 'call');
    assert.ok(participant?.responded_at);

    const replay = await api('POST', `/api/webhooks/sarvam/outbound?token=${encodeURIComponent(webhookToken)}`, {
      body: payload,
    });
    expectStatus(replay, 200, 'webhook replay');
    assert.deepEqual(replay.body, { ok: true, processed: false });

    const listRes = await api('GET', `/api/activities?from=${tomorrow}&to=${tomorrow}`, { cookie: cookieA });
    expectStatus(listRes, 200, 'GET /api/activities after webhook');
    const seen = (listRes.body as ActivityListResponse).activities.find((a) => a.id === activity.id);
    assert.ok(seen, 'activity listed after webhook');
    assert.equal(seen.myStatus, 'in');
    assert.equal(seen.myRespondedVia, 'call');
    assert.equal(seen.call.state, 'connected');
    assert.equal(seen.call.isCallback, false);
    return 'HTTP webhook processed; replay idempotent processed=false';
  });

  /* ---------- 8. State machine: connected + later (fixed clock) ---------- */

  await step('Webhook state: connected+later (snooze 12→clamped 10) → later + callback at fixedNow+10; GET/state snoozed', async () => {
    const act = await createServiceActivity(userA, skillGuitarA, FIXED_NOW, FIXED_NOW);
    const initialJobs = await jobsFor(act.id);
    assert.equal(initialJobs.length, 1);
    const initial = initialJobs[0];
    assert.equal(initial.kind, 'initial');
    assert.equal(initial.status, 'scheduled');
    assertSameInstant(initial.scheduled_for, FIXED_NOW.toISOString(), 'initial job at fixedNow');

    const attemptId = `qa-attempt-${stamp}-later`;
    await stageDialing(initial.id, attemptId, FIXED_NOW);
    const res = await processSarvamOutboundWebhook(
      admin,
      webhookPayload({
        jobId: initial.id,
        activityId: act.id,
        userId: userA,
        attemptId,
        status: 'connected',
        intent: 'later',
        snoozeMinutes: 12,
        duration: 34,
      }),
      FIXED_NOW,
    );
    assert.deepEqual(res, { ok: true, processed: true });

    const jobs = await jobsFor(act.id);
    const initialAfter = jobs.find((j) => j.id === initial.id);
    assert.equal(initialAfter?.status, 'completed');
    assert.equal(initialAfter?.intent, 'later');
    assert.equal(initialAfter?.snooze_minutes, 10, '12 min clamped to 10');
    const snoozeJobs = jobs.filter((j) => j.kind === 'snooze');
    assert.equal(snoozeJobs.length, 1);
    const snooze = snoozeJobs[0];
    const expectedSnoozeAt = new Date(FIXED_NOW.getTime() + 10 * 60_000).toISOString();
    assert.equal(snooze.attempt_no, 1);
    assert.equal(snooze.status, 'scheduled');
    assert.equal(snooze.snooze_minutes, 10);
    assertSameInstant(snooze.scheduled_for, expectedSnoozeAt, 'snooze callback at fixedNow+10m');

    const participant = await participantFor(act.id, userA);
    assert.equal(participant?.response, 'later');
    assert.equal(participant?.responded_via, 'call');
    assert.equal(participant?.snooze_minutes, 10);

    const summary = await serviceSummary(userA, membershipA, act.id, FIXED_NOW);
    assert.equal(summary.myStatus, 'later');
    assert.equal(summary.myRespondedVia, 'call');
    assert.equal(summary.call.state, 'snoozed');
    assert.equal(summary.call.isCallback, true);
    assertSameInstant(summary.call.scheduledAt, expectedSnoozeAt, 'summary call.scheduledAt');
    assert.equal(summary.call.snoozeMinutes, 10);
    assert.equal(summary.call.callbacksUsed, 1);
    assert.equal(summary.call.reason, null);

    // HTTP GET also reflects job state with an explicit range (summary is clock-independent).
    const listRes = await api('GET', `/api/activities?from=${FIXED_QUERY.from}&to=${FIXED_QUERY.to}`, {
      cookie: cookieA,
    });
    expectStatus(listRes, 200, 'GET /api/activities fixed later');
    const seen = (listRes.body as ActivityListResponse).activities.find((a) => a.id === act.id);
    assert.ok(seen, 'fixed activity listed');
    assert.equal(seen.myStatus, 'later');
    assert.equal(seen.myRespondedVia, 'call');
    assert.equal(seen.call.state, 'snoozed');
    assert.equal(seen.call.isCallback, true);
    assertSameInstant(seen.call.scheduledAt, expectedSnoozeAt, 'HTTP GET call.scheduledAt');
    return `snooze at ${expectedSnoozeAt} (fixedNow 10:00 IST + 10m)`;
  });

  /* ---------- 9. State machine: second call do_now ---------- */

  await step('Webhook state: second call (snooze job dialing) connected+do_now → in, completed, no pending jobs', async () => {
    const act = await createServiceActivity(userA, skillGuitarA, FIXED_NOW, FIXED_NOW);
    const initial = (await jobsFor(act.id))[0];
    const attempt1 = `qa-attempt-${stamp}-second-1`;
    await stageDialing(initial.id, attempt1, FIXED_NOW);
    const first = await processSarvamOutboundWebhook(
      admin,
      webhookPayload({
        jobId: initial.id,
        activityId: act.id,
        userId: userA,
        attemptId: attempt1,
        status: 'connected',
        intent: 'later',
        snoozeMinutes: 10,
      }),
      FIXED_NOW,
    );
    assert.deepEqual(first, { ok: true, processed: true });
    const secondNow = new Date(FIXED_NOW.getTime() + 10 * 60_000);
    const snooze = (await jobsFor(act.id)).find((j) => j.kind === 'snooze' && j.attempt_no === 1);
    assert.ok(snooze, 'first snooze callback scheduled');
    assert.equal(snooze.status, 'scheduled');
    assertSameInstant(snooze.scheduled_for, secondNow.toISOString(), 'first snooze callback at fixedNow+10m');

    const attempt2 = `qa-attempt-${stamp}-second-2`;
    await stageDialing(snooze.id, attempt2, secondNow);
    const second = await processSarvamOutboundWebhook(
      admin,
      webhookPayload({
        jobId: snooze.id,
        activityId: act.id,
        userId: userA,
        attemptId: attempt2,
        status: 'connected',
        intent: 'do_now',
      }),
      secondNow,
    );
    assert.deepEqual(second, { ok: true, processed: true });

    const jobs = await jobsFor(act.id);
    assert.equal(jobs.length, 2, 'initial + one snooze only');
    const snoozeAfter = jobs.find((j) => j.id === snooze.id);
    assert.equal(snoozeAfter?.status, 'completed');
    assert.equal(snoozeAfter?.intent, 'do_now');
    assert.equal(jobs.filter((j) => j.status === 'scheduled').length, 0, 'no pending jobs remain');
    const participant = await participantFor(act.id, userA);
    assert.equal(participant?.response, 'in');
    assert.equal(participant?.responded_via, 'call');
    assert.equal(participant?.snooze_minutes, null);

    const summary = await serviceSummary(userA, membershipA, act.id, secondNow);
    assert.equal(summary.myStatus, 'in');
    assert.equal(summary.myRespondedVia, 'call');
    assert.equal(summary.call.state, 'connected');
    assert.equal(summary.call.isCallback, true);
    assert.equal(summary.call.scheduledAt, null);
    assert.equal(summary.call.reason, null);
    return 'participant in via call; 0 scheduled jobs';
  });

  /* ---------- 10. State machine: skip / unclear / missing ---------- */

  await step('Webhook state: connected+skip → out; unclear and missing intent stay pending', async () => {
    // skip
    const skipAct = await createServiceActivity(userA, skillGuitarA, FIXED_NOW, FIXED_NOW);
    const skipInitial = (await jobsFor(skipAct.id))[0];
    const skipAttempt = `qa-attempt-${stamp}-skip`;
    await stageDialing(skipInitial.id, skipAttempt, FIXED_NOW);
    const skipRes = await processSarvamOutboundWebhook(
      admin,
      webhookPayload({
        jobId: skipInitial.id,
        activityId: skipAct.id,
        userId: userA,
        attemptId: skipAttempt,
        status: 'connected',
        intent: 'skip',
      }),
      FIXED_NOW,
    );
    assert.deepEqual(skipRes, { ok: true, processed: true });
    const skipJobs = await jobsFor(skipAct.id);
    assert.equal(skipJobs.length, 1, 'skip schedules no callback');
    assert.equal(skipJobs[0].status, 'completed');
    assert.equal(skipJobs[0].intent, 'skip');
    const skipParticipant = await participantFor(skipAct.id, userA);
    assert.equal(skipParticipant?.response, 'out');
    assert.equal(skipParticipant?.responded_via, 'call');
    const skipSummary = await serviceSummary(userA, membershipA, skipAct.id, FIXED_NOW);
    assert.equal(skipSummary.myStatus, 'out');

    // unclear
    const unclearAct = await createServiceActivity(userA, skillGuitarA, FIXED_NOW, FIXED_NOW);
    const unclearInitial = (await jobsFor(unclearAct.id))[0];
    const unclearAttempt = `qa-attempt-${stamp}-unclear`;
    await stageDialing(unclearInitial.id, unclearAttempt, FIXED_NOW);
    const unclearRes = await processSarvamOutboundWebhook(
      admin,
      webhookPayload({
        jobId: unclearInitial.id,
        activityId: unclearAct.id,
        userId: userA,
        attemptId: unclearAttempt,
        status: 'connected',
        intent: 'unclear',
      }),
      FIXED_NOW,
    );
    assert.deepEqual(unclearRes, { ok: true, processed: true });
    const unclearJobs = await jobsFor(unclearAct.id);
    assert.equal(unclearJobs.length, 1);
    assert.equal(unclearJobs[0].status, 'completed');
    assert.equal(unclearJobs[0].intent, 'unclear');
    const unclearParticipant = await participantFor(unclearAct.id, userA);
    assert.equal(unclearParticipant?.response, null, 'unclear keeps participant pending');
    assert.equal(unclearParticipant?.responded_via, null);

    // missing intent / final_agent_variables
    const missingAct = await createServiceActivity(userA, skillGuitarA, FIXED_NOW, FIXED_NOW);
    const missingInitial = (await jobsFor(missingAct.id))[0];
    const missingAttempt = `qa-attempt-${stamp}-missing`;
    await stageDialing(missingInitial.id, missingAttempt, FIXED_NOW);
    const missingRes = await processSarvamOutboundWebhook(
      admin,
      webhookPayload({
        jobId: missingInitial.id,
        activityId: missingAct.id,
        userId: userA,
        attemptId: missingAttempt,
        status: 'connected',
        includeFinalVariables: false,
      }),
      FIXED_NOW,
    );
    assert.deepEqual(missingRes, { ok: true, processed: true });
    const missingJobs = await jobsFor(missingAct.id);
    assert.equal(missingJobs[0].status, 'completed');
    assert.equal(missingJobs[0].intent, 'unclear');
    const missingParticipant = await participantFor(missingAct.id, userA);
    assert.equal(missingParticipant?.response, null, 'missing intent keeps participant pending');
    assert.equal(missingParticipant?.responded_via, null);
    const missingSummary = await serviceSummary(userA, membershipA, missingAct.id, FIXED_NOW);
    assert.equal(missingSummary.myStatus, null);
    assert.equal(missingSummary.myRespondedVia, null);
    return 'skip→out; unclear/missing→pending with no callback';
  });

  /* ---------- 11. State machine: no_answer / busy ---------- */

  await step('Webhook state: no_answer and busy recorded, participant pending, no automatic retry job', async () => {
    const outcomes: string[] = [];
    for (const status of ['no_answer', 'busy'] as const) {
      const act = await createServiceActivity(userA, skillGuitarA, FIXED_NOW, FIXED_NOW);
      const initial = (await jobsFor(act.id))[0];
      const attemptId = `qa-attempt-${stamp}-${status}`;
      await stageDialing(initial.id, attemptId, FIXED_NOW);
      const res = await processSarvamOutboundWebhook(
        admin,
        webhookPayload({
          jobId: initial.id,
          activityId: act.id,
          userId: userA,
          attemptId,
          status,
        }),
        FIXED_NOW,
      );
      assert.deepEqual(res, { ok: true, processed: true });
      const jobs = await jobsFor(act.id);
      assert.equal(jobs.length, 1);
      assert.equal(jobs[0].status, status);
      assert.equal(jobs[0].intent, null);
      assert.equal(jobs[0].error_code, null);
      assert.equal(jobs.filter((j) => j.status === 'scheduled').length, 0);
      const participant = await participantFor(act.id, userA);
      assert.equal(participant?.response, null);
      assert.equal(participant?.responded_via, null);

      // Syncing again must not re-arm a terminal (never-dialed-then-cancelled) job.
      const ensured = await syncActivityCallJobs(admin, act.id, new Date(FIXED_NOW.getTime() + 60_000));
      assert.equal(ensured, 0, 'terminal outcome is not retried');
      assert.equal((await jobsFor(act.id)).length, 1, 'no automatic retry job');

      const summary = await serviceSummary(
        userA,
        membershipA,
        act.id,
        new Date(FIXED_NOW.getTime() + 60_000),
      );
      assert.equal(summary.myStatus, null);
      assert.equal(summary.call.state, status);
      assert.equal(summary.call.reason, null);
      outcomes.push(status);
    }
    return `${outcomes.join(' + ')} recorded; participant pending; 0 retry jobs`;
  });

  /* ---------- 12. State machine: max 3 callbacks ---------- */

  await step('Webhook state: 3 callbacks max → 4th later does not schedule; callbacksUsed=3 reason=max_callbacks', async () => {
    const act = await createServiceActivity(userA, skillGuitarA, FIXED_NOW, FIXED_NOW);
    let currentNow = FIXED_NOW;
    let currentJob = (await jobsFor(act.id)).find((j) => j.kind === 'initial');
    assert.ok(currentJob, 'initial job exists');

    for (let round = 1; round <= 3; round += 1) {
      const attemptId = `qa-attempt-${stamp}-max-${round}`;
      await stageDialing(currentJob.id, attemptId, currentNow);
      const res = await processSarvamOutboundWebhook(
        admin,
        webhookPayload({
          jobId: currentJob.id,
          activityId: act.id,
          userId: userA,
          attemptId,
          status: 'connected',
          intent: 'later',
          snoozeMinutes: 10,
        }),
        currentNow,
      );
      assert.deepEqual(res, { ok: true, processed: true });
      const jobs = await jobsFor(act.id);
      const snoozes = jobs.filter((j) => j.kind === 'snooze').sort((a, b) => a.attempt_no - b.attempt_no);
      assert.equal(snoozes.length, round, `snooze #${round} scheduled`);
      const newest = snoozes[snoozes.length - 1];
      assert.equal(newest.status, 'scheduled');
      assert.equal(newest.attempt_no, round);
      currentNow = new Date(currentNow.getTime() + 10 * 60_000);
      assertSameInstant(newest.scheduled_for, currentNow.toISOString(), `snooze #${round} scheduled at now+10m`);
      currentJob = newest;
    }

    // 4th "later" answer on the third callback: max reached, no fourth job inserted.
    const attempt4 = `qa-attempt-${stamp}-max-4`;
    await stageDialing(currentJob.id, attempt4, currentNow);
    const fourth = await processSarvamOutboundWebhook(
      admin,
      webhookPayload({
        jobId: currentJob.id,
        activityId: act.id,
        userId: userA,
        attemptId: attempt4,
        status: 'connected',
        intent: 'later',
        snoozeMinutes: 10,
      }),
      currentNow,
    );
    assert.deepEqual(fourth, { ok: true, processed: true });

    const jobs = await jobsFor(act.id);
    const snoozes = jobs.filter((j) => j.kind === 'snooze');
    assert.equal(snoozes.length, 3, 'never more than 3 callback jobs');
    assert.equal(jobs.filter((j) => j.status === 'scheduled').length, 0, 'no pending callback');
    assert.equal(jobs.find((j) => j.id === currentJob.id)?.status, 'completed');
    const participant = await participantFor(act.id, userA);
    assert.equal(participant?.response, 'later', 'status remains later after dropped callback');

    const summary = await serviceSummary(userA, membershipA, act.id, currentNow);
    assert.equal(summary.myStatus, 'later');
    assert.equal(summary.call.callbacksUsed, 3);
    assert.equal(summary.call.reason, 'max_callbacks');
    assert.equal(summary.call.scheduledAt, null);
    return `snooze jobs=3; callbacksUsed=3; reason=max_callbacks`;
  });

  /* ---------- 13. Quiet window ---------- */

  await step('Quiet window 08:00–21:30 IST: initial after 21:30 → no job/outside_window; snooze crossing 21:30 → skipped', async () => {
    const lateStarts = new Date('2026-12-27T22:00:00+05:30');
    const lateAct = await createServiceActivity(userA, skillGuitarA, lateStarts, FIXED_NOW);
    assert.equal((await jobsFor(lateAct.id)).length, 0, 'no initial job after 21:30 IST');
    const lateSummary = await serviceSummary(userA, membershipA, lateAct.id, FIXED_NOW);
    assert.equal(lateSummary.call.state, 'none');
    assert.equal(lateSummary.call.reason, 'outside_window');
    assert.equal(lateSummary.call.scheduledAt, null);

    // Snooze callback scheduled at 21:25 + 10 = 21:35 → crossing 21:30.
    const edgeStarts = new Date('2026-12-27T21:20:00+05:30');
    const edgeAct = await createServiceActivity(userA, skillGuitarA, edgeStarts, FIXED_NOW);
    const edgeInitial = (await jobsFor(edgeAct.id)).find((j) => j.kind === 'initial');
    assert.ok(edgeInitial, '21:20 initial job exists');
    const edgeNow = new Date('2026-12-27T21:25:00+05:30');
    const direct = await scheduleSnoozeCallback(admin, {
      activityId: edgeAct.id,
      userId: userA,
      snoozeMinutes: 10,
      now: edgeNow,
    });
    assert.equal(direct.scheduled, false);
    assert.equal(direct.reason, 'outside_window');
    assert.equal(direct.scheduledFor, null);
    assert.equal(direct.snoozeMinutes, 10);
    let edgeJobs = await jobsFor(edgeAct.id);
    const directRow = edgeJobs.find((j) => j.kind === 'snooze' && j.attempt_no === 1);
    assert.equal(directRow?.status, 'skipped');
    assert.equal(directRow?.error_code, 'outside_window');
    assertSameInstant(
      directRow?.scheduled_for,
      new Date(edgeNow.getTime() + 10 * 60_000).toISOString(),
      'skipped callback keeps candidate time now+10m',
    );

    // Webhook path at 21:25 with intent later must also record skipped + outside_window (no new job).
    const edgeAttempt = `qa-attempt-${stamp}-edge`;
    await stageDialing(edgeInitial.id, edgeAttempt, edgeNow);
    const edgeRes = await processSarvamOutboundWebhook(
      admin,
      webhookPayload({
        jobId: edgeInitial.id,
        activityId: edgeAct.id,
        userId: userA,
        attemptId: edgeAttempt,
        status: 'connected',
        intent: 'later',
        snoozeMinutes: 10,
      }),
      edgeNow,
    );
    assert.deepEqual(edgeRes, { ok: true, processed: true });
    edgeJobs = await jobsFor(edgeAct.id);
    const edgeSnoozes = edgeJobs.filter((j) => j.kind === 'snooze');
    assert.equal(edgeSnoozes.length, 2);
    assert.ok(
      edgeSnoozes.every((j) => j.status === 'skipped' && j.error_code === 'outside_window'),
      'all crossing callbacks recorded skipped/outside_window',
    );
    const edgeSummary = await serviceSummary(userA, membershipA, edgeAct.id, FIXED_NOW);
    assert.equal(edgeSummary.myStatus, 'later');
    assert.equal(edgeSummary.call.reason, 'outside_window');
    assert.equal(edgeSummary.call.scheduledAt, null);
    return 'late initial: 0 jobs/outside_window; 21:35 callback: skipped/outside_window';
  });

  /* ---------- 14. No consent at service/scheduler level ---------- */

  await step('No consent: sync/scheduler creates no job; scheduleSnoozeCallback → no_contact_consent', async () => {
    const act = await createServiceActivity(userB, readingSkillB, FIXED_NOW, FIXED_NOW);
    assert.equal((await jobsFor(act.id)).length, 0, 'create sync creates no job for B');
    assert.equal(await syncActivityCallJobs(admin, act.id, FIXED_NOW), 0);
    assert.equal((await jobsFor(act.id)).length, 0, 'resync creates no job for B');

    const snooze = await scheduleSnoozeCallback(admin, {
      activityId: act.id,
      userId: userB,
      snoozeMinutes: 10,
      now: FIXED_NOW,
    });
    assert.equal(snooze.scheduled, false);
    assert.equal(snooze.reason, 'no_contact_consent');
    assert.equal(snooze.scheduledFor, null);
    assert.equal((await jobsFor(act.id)).length, 0, 'no callback row for no-consent user');

    const participant = await participantFor(act.id, userB);
    assert.equal(participant?.response, null);
    const summary = await serviceSummary(userB, membershipB, act.id, FIXED_NOW);
    assert.equal(summary.call.state, 'none');
    assert.equal(summary.call.reason, 'no_contact_consent');

    // The HTTP-created B activity also survived the cron scheduler with zero jobs.
    if (bHttpActivityId) assert.equal((await jobsFor(bHttpActivityId)).length, 0);
    return '0 jobs for B; snooze reason=no_contact_consent; cron left B jobless';
  });

  /* ---------- 15. Reading: Open Library search ---------- */

  await step('Reading: live Open Library search (Atomic Habits) returns ≥1 cached result', async () => {
    const preExisting = await existingBookCacheIds();
    // Open Library occasionally takes ~3s cold; the route has a 3s timeout and returns [].
    // Retry the live route a couple of times before failing (still only read-only Open Library).
    let results: BookSearchResult[] = [];
    let attempts = 0;
    for (let attempt = 0; attempt < 3 && results.length === 0; attempt += 1) {
      attempts += 1;
      if (attempt > 0) await new Promise((resolve) => setTimeout(resolve, 500));
      const res = await api('GET', '/api/books/search?q=Atomic%20Habits', { cookie: cookieA });
      expectStatus(res, 200, 'GET /api/books/search');
      const body = res.body as BookSearchResponse;
      assert.ok(Array.isArray(body.results), 'search results must be an array');
      results = body.results;
    }
    assert.ok(results.length >= 1, 'expected at least one Open Library result');
    for (const result of results) {
      assert.equal(result.provider, 'openlibrary');
      const parsed = parseBookId(result.bookId);
      if (!parsed) continue;
      const { data } = await admin
        .from('book_cache')
        .select('id')
        .eq('provider', parsed.provider)
        .eq('provider_key', parsed.providerKey)
        .maybeSingle();
      const row = data as { id: string } | null;
      if (row && !preExisting.has(row.id)) createdBookCacheIds.add(row.id);
    }
    firstBook = results[0];
    assert.ok(firstBook.title.length > 0);
    return `${results.length} results (attempt ${attempts}); first="${firstBook.title.slice(0, 48)}"`;
  });

  /* ---------- 16. Reading: add shelf entry + log session + overview ---------- */

  await step('Reading: add shelf entry → log session → overview progress/pagesThisWeek/pace', async () => {
    assert.ok(firstBook, 'no search result from previous step');
    const entryRes = await api('POST', '/api/reading/entries', {
      cookie: cookieA,
      body: { skillId: readingSkillA, bookId: firstBook.bookId, status: 'reading' },
    });
    expectStatus(entryRes, 201, 'POST /api/reading/entries');
    const entry = (entryRes.body as ReadingEntryResponse).entry;
    readingEntry = entry;
    assert.equal(entry.skillId, readingSkillA);
    assert.equal(entry.status, 'reading');
    assert.equal(entry.title, firstBook.title);
    assert.equal(entry.currentPage, 0);
    assert.equal(entry.bookId, firstBook.bookId);

    loggedPages = entry.totalPages !== null && entry.totalPages < 20 ? entry.totalPages : 20;
    const sessionRes = await api('POST', `/api/reading/entries/${entry.id}/sessions`, {
      cookie: cookieA,
      body: { pages: loggedPages, minutes: 25, note: 'QA reading session' },
    });
    expectStatus(sessionRes, 201, 'POST reading session');
    const sessionBody = sessionRes.body as ReadingSessionResponse;
    assert.equal(sessionBody.session.entryId, entry.id);
    assert.equal(sessionBody.session.bookTitle, entry.title);
    assert.equal(sessionBody.session.pages, loggedPages);
    assert.equal(sessionBody.session.minutes, 25);
    assert.equal(sessionBody.session.note, 'QA reading session');
    assert.ok(sessionBody.session.proofDate);
    assert.equal(sessionBody.entry.currentPage, loggedPages);

    const ovRes = await api('GET', '/api/reading/overview', { cookie: cookieA });
    expectStatus(ovRes, 200, 'GET /api/reading/overview');
    const overview = ovRes.body as ReadingOverviewResponse;
    assert.equal(overview.skillId, readingSkillA);
    assert.equal(overview.current?.id, entry.id);
    assert.ok(overview.shelf.some((e) => e.id === entry.id));
    assert.equal(overview.pagesThisWeek, loggedPages);
    assert.equal(overview.minutesThisWeek, 25);
    assert.equal(overview.pagesPerDay7d, Math.round((loggedPages / 7) * 10) / 10);
    assert.equal(overview.activeDaysThisWeek, 1);
    assert.equal(overview.recentSessions[0]?.id, sessionBody.session.id);
    assert.equal(overview.recentSessions[0]?.pages, loggedPages);
    assert.equal(overview.recentSessions[0]?.minutes, 25);
    assert.equal(overview.recentSessions[0]?.note, 'QA reading session');
    assert.equal(overview.shareReading, true, 'shareReading defaults true');
    assert.equal(overview.shareReadingPublic, false, 'shareReadingPublic defaults false');
    readingEntry = sessionBody.entry;
    return `pages=${loggedPages}; pagesThisWeek=${overview.pagesThisWeek}; pace=${overview.pagesPerDay7d}/day`;
  });

  /* ---------- 17. Crew reads visible by default ---------- */

  await step('Crew reads: B sees A\'s current reading by default (shareReading=true)', async () => {
    assert.ok(readingEntry && firstBook, 'reading setup missing');
    const res = await api('GET', '/api/crew/reading', { cookie: cookieB });
    expectStatus(res, 200, 'GET /api/crew/reading as B');
    const crew = res.body as CrewReadingResponse;
    const alpha = crew.members.find((m) => m.displayName === DISPLAY_A);
    assert.ok(alpha, 'A visible to crew by default');
    assert.equal(alpha.isMe, false);
    assert.equal(alpha.current?.title, firstBook.title);
    assert.equal(alpha.current?.progressPct, readingEntry.progressPct);
    assert.equal(alpha.pagesPerDay7d, Math.round((loggedPages / 7) * 10) / 10);
    const selfRes = await api('GET', '/api/crew/reading', { cookie: cookieA });
    expectStatus(selfRes, 200, 'GET /api/crew/reading as A');
    const self = (selfRes.body as CrewReadingResponse).members.find((m) => m.isMe);
    assert.equal(self?.displayName, DISPLAY_A);
    return `B sees "${alpha.current?.title.slice(0, 40)}" progress=${alpha.current?.progressPct ?? 'n/a'}%`;
  });

  /* ---------- 18. Privacy opt-out hides from Crew ---------- */

  await step('Reading privacy: PATCH shareReading=false hides A from crew reads (no leak); restore works', async () => {
    assert.ok(firstBook, 'book missing');
    const offRes = await api('PATCH', '/api/reading/privacy', {
      cookie: cookieA,
      body: { shareReading: false },
    });
    expectStatus(offRes, 200, 'PATCH privacy shareReading=false');
    const off = offRes.body as ReadingPrivacyResponse;
    assert.equal(off.shareReading, false);
    assert.equal(off.shareReadingPublic, false);

    const hiddenRes = await api('GET', '/api/crew/reading', { cookie: cookieB });
    expectStatus(hiddenRes, 200, 'GET crew reading hidden');
    const hidden = hiddenRes.body as CrewReadingResponse;
    assert.ok(!hidden.members.some((m) => m.displayName === DISPLAY_A), 'A hidden from crew');
    assert.ok(!hiddenRes.text.includes(firstBook.title), 'book title not leaked');
    assert.ok(hidden.members.some((m) => m.isMe && m.displayName === DISPLAY_B), 'B still sees self');

    const onRes = await api('PATCH', '/api/reading/privacy', {
      cookie: cookieA,
      body: { shareReading: true },
    });
    expectStatus(onRes, 200, 'PATCH privacy shareReading=true');
    const on = onRes.body as ReadingPrivacyResponse;
    assert.equal(on.shareReading, true);
    assert.equal(on.shareReadingPublic, false);
    return 'hidden when shareReading=false; book title absent; restored';
  });

  /* ---------- 19. Reading entry update + overview consistency ---------- */

  await step('Reading: PATCH entry (finished/rating/note) → overview shelf + sessions consistent', async () => {
    assert.ok(readingEntry, 'no reading entry');
    const patchRes = await api('PATCH', `/api/reading/entries/${readingEntry.id}`, {
      cookie: cookieA,
      body: { status: 'finished', rating: 5, reviewNote: 'QA review note' },
    });
    expectStatus(patchRes, 200, 'PATCH reading entry');
    const patched = (patchRes.body as ReadingEntryResponse).entry;
    assert.equal(patched.id, readingEntry.id);
    assert.equal(patched.status, 'finished');
    assert.equal(patched.rating, 5);
    assert.equal(patched.reviewNote, 'QA review note');
    assert.ok(patched.finishedAt, 'finishedAt set');
    readingEntry = patched;

    const ovRes = await api('GET', '/api/reading/overview', { cookie: cookieA });
    expectStatus(ovRes, 200, 'GET overview after PATCH');
    const overview = ovRes.body as ReadingOverviewResponse;
    assert.equal(overview.current, null, 'no in-progress book after finishing');
    assert.equal(overview.finishedCount, 1);
    const shelfEntry = overview.shelf.find((e) => e.id === patched.id);
    assert.ok(shelfEntry, 'finished entry still on shelf');
    assert.equal(shelfEntry.status, 'finished');
    assert.equal(shelfEntry.rating, 5);
    assert.equal(shelfEntry.reviewNote, 'QA review note');
    assert.equal(overview.recentSessions.length, 1);
    assert.equal(overview.recentSessions[0]?.entryId, patched.id);
    assert.equal(overview.recentSessions[0]?.pages, loggedPages);
    assert.equal(overview.pagesThisWeek, loggedPages);
    assert.equal(overview.activeDaysThisWeek, 1);

    // Crew reads reflect the finished book after shareReading was restored.
    const crewRes = await api('GET', '/api/crew/reading', { cookie: cookieB });
    expectStatus(crewRes, 200, 'GET crew reading finished');
    const alpha = (crewRes.body as CrewReadingResponse).members.find((m) => m.displayName === DISPLAY_A);
    assert.ok(alpha, 'A visible again');
    assert.equal(alpha.current, null);
    assert.equal(alpha.finishedCount, 1);
    const finished = alpha.finishedBooks.find((book) => book.title === patched.title);
    assert.ok(finished, 'finished book listed for crew');
    assert.equal(finished.rating, 5);
    assert.equal(finished.note, 'QA review note');
    return 'status=finished rating=5 note stored; shelf/sessions/crew consistent';
  });

  /* ---------- 20. Public Proof Card reading gating ---------- */

  await step('Public Proof Card reading gating: absent while shareReadingPublic=false; present only when true', async () => {
    assert.ok(readingEntry, 'no reading entry');
    const proofDate = proofDateFor(new Date());
    const nowIso = new Date().toISOString();
    const checkinId = randomUUID();
    const proofId = randomUUID();
    const proofQuote = 'QA reading proof line';

    const { error: checkinError } = await admin.from('checkins').insert({
      id: checkinId,
      user_id: userA,
      skill_id: readingSkillA,
      proof_date: proofDate,
      mode: 'full',
      is_bonus: false,
      logged_minutes: 25,
      log_note: 'QA reading proof checkin',
      reading_entry_id: readingEntry.id,
    });
    if (checkinError) throw new Error(`checkin seed failed: ${checkinError.code}`);

    const { error: proofError } = await admin.from('proofs').insert({
      id: proofId,
      checkin_id: checkinId,
      user_id: userA,
      crew_id: crewId,
      issue_no: issueNoFor(proofDate, proofDate),
      proof_date: proofDate,
      event_type: eventForProofDate(proofDate, proofDate),
      is_baseline: true,
      is_bonus: false,
      is_rescue: false,
      attempt_no: 1,
      status: 'scored',
      transcript: 'Today I read several pages of my book and noticed one concrete idea for my proof.',
      transcript_lang: 'en-IN',
      performance_score: 8.3,
      checks_json: {
        evidence: { value: 2, uncertain: false, quote: proofQuote },
        explain: { value: 2, uncertain: false, quote: null },
        struggle: { value: 1, uncertain: false, quote: null },
      },
      grid_json: { showUp: 2, evidence: 2, explain: 2, struggle: 1, growth: 2 },
      uncertain_json: { evidence: false, explain: false, struggle: false },
      feedback_json: {
        ollieLine: 'Strong reading proof. Keep the page streak going.',
        perCheck: {
          evidence: 'Concrete detail from the pages you read.',
          explain: 'Clear explanation of the idea.',
          struggle: 'Named one gap honestly.',
        },
        beforeAfterNote: null,
      },
      share_quotes_json: [proofQuote],
      quotes_json: { evidence: proofQuote, struggle: null },
      phase_a_json: {
        notebook_title: 'Reading proof note',
        followup: { text_en: 'What example would you share next?', text_native: 'What example would you share next?', target_gap: 'edge case' },
        comparison_note: null,
        prompt_version: 'v1',
      },
      prism_json: {
        safety: { on_task: 0.95, injection: 0.01, nsfw: 0.01 },
        tiers: null,
        generation: 'prism',
      },
      source_proof_ids: [],
      scored_at: nowIso,
    });
    if (proofError) throw new Error(`proof seed failed: ${proofError.code}`);

    // Default: shareReadingPublic=false → no reading snapshot on the public card.
    const cardOff = await createShareCard(
      userA,
      proofId,
      { quote: proofQuote, custom: true, skillVisible: true },
      admin,
    );
    const pubOff = await getPublicShareCard(cardOff.cardId, admin);
    assert.ok(pubOff, 'public card exists');
    assert.equal('reading' in pubOff, false, 'reading key absent while shareReadingPublic=false');
    assert.ok(!JSON.stringify(pubOff).includes(readingEntry.title), 'book title not leaked on public card');
    const { data: cardRowOff } = await admin
      .from('share_cards')
      .select('reading_json')
      .eq('id', cardOff.cardId)
      .maybeSingle();
    assert.equal((cardRowOff as { reading_json?: unknown } | null)?.reading_json ?? null, null);

    // Explicit opt-in → snapshot populated and public card shows reading context.
    const pubOnRes = await api('PATCH', '/api/reading/privacy', {
      cookie: cookieA,
      body: { shareReadingPublic: true },
    });
    expectStatus(pubOnRes, 200, 'PATCH shareReadingPublic=true');
    assert.equal((pubOnRes.body as ReadingPrivacyResponse).shareReadingPublic, true);

    const cardOn = await createShareCard(
      userA,
      proofId,
      { quote: proofQuote, custom: true, skillVisible: true },
      admin,
    );
    assert.equal(cardOn.cardId, cardOff.cardId, 'card upsert keeps the same id');
    const pubOn = await getPublicShareCard(cardOn.cardId, admin);
    assert.ok(pubOn?.reading, 'reading context present when shareReadingPublic=true');
    assert.equal(pubOn.reading?.title, readingEntry.title);
    assert.deepEqual(pubOn.reading?.authors, readingEntry.authors);
    assert.equal(pubOn.reading?.progressPct, readingEntry.progressPct);
    assert.ok(!JSON.stringify(pubOn).includes(QA_PHONE_A), 'public card never contains phone');
    assert.ok(!JSON.stringify(pubOn).includes('QA review note'), 'private review note not on public card');

    // Opt back out → public reader hides reading again even though the snapshot exists.
    const pubOffRes = await api('PATCH', '/api/reading/privacy', {
      cookie: cookieA,
      body: { shareReadingPublic: false },
    });
    expectStatus(pubOffRes, 200, 'PATCH shareReadingPublic=false');
    const pubAfter = await getPublicShareCard(cardOff.cardId, admin);
    assert.ok(pubAfter, 'card still public after opt-out');
    assert.equal('reading' in pubAfter, false, 'reading hidden again after opt-out');
    return 'false→absent; true→present (title/authors/progress); false→absent again';
  });
}

/* ------------------------------------------------------------------ */
/* Cleanup + leftover assertion                                         */
/* ------------------------------------------------------------------ */

async function cleanup(): Promise<string> {
  for (const userId of createdUserIds) {
    const { error } = await admin.auth.admin.deleteUser(userId);
    if (error) console.error(`cleanup deleteUser failed status=${(error as { status?: number }).status ?? 'unknown'}`);
  }
  for (const cid of createdCrewIds) {
    await admin.from('crews').delete().eq('id', cid);
  }
  if (createdBookCacheIds.size > 0) {
    await admin.from('book_cache').delete().in('id', [...createdBookCacheIds]);
  }

  const counts: Record<string, number> = {};
  const userColumns: Array<[string, string]> = [
    ['profiles', 'id'],
    ['skills', 'user_id'],
    ['habit_plans', 'user_id'],
    ['crew_members', 'user_id'],
    ['contact_settings', 'user_id'],
    ['activities', 'owner_user_id'],
    ['activity_participants', 'user_id'],
    ['activity_call_jobs', 'user_id'],
    ['reading_entries', 'user_id'],
    ['reading_sessions', 'user_id'],
    ['checkins', 'user_id'],
    ['proofs', 'user_id'],
    ['share_cards', 'user_id'],
    ['notebook_entries', 'user_id'],
  ];
  for (const [table, column] of userColumns) {
    if (createdUserIds.length === 0) {
      counts[table] = 0;
      continue;
    }
    const { count, error } = await admin
      .from(table)
      .select('*', { count: 'exact', head: true })
      .in(column, createdUserIds);
    counts[table] = error ? -1 : count ?? 0;
  }
  if (createdCrewIds.length > 0) {
    const { count: crewCount } = await admin
      .from('crews')
      .select('*', { count: 'exact', head: true })
      .in('id', createdCrewIds);
    counts.crews = crewCount ?? 0;
    const { count: crewActCount } = await admin
      .from('activities')
      .select('*', { count: 'exact', head: true })
      .in('crew_id', createdCrewIds);
    counts.activitiesByCrew = crewActCount ?? 0;
    const { count: crewMemberCount } = await admin
      .from('crew_members')
      .select('*', { count: 'exact', head: true })
      .in('crew_id', createdCrewIds);
    counts.crewMembersByCrew = crewMemberCount ?? 0;
  } else {
    counts.crews = 0;
    counts.activitiesByCrew = 0;
    counts.crewMembersByCrew = 0;
  }
  if (createdBookCacheIds.size > 0) {
    const { count: cacheCount } = await admin
      .from('book_cache')
      .select('*', { count: 'exact', head: true })
      .in('id', [...createdBookCacheIds]);
    counts.book_cache = cacheCount ?? 0;
  } else {
    counts.book_cache = 0;
  }

  let authLeft = 0;
  for (const userId of createdUserIds) {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (!error && data.user) authLeft += 1;
  }
  counts.auth_users = authLeft;

  const summary = Object.entries(counts)
    .map(([key, value]) => `${key}=${value}`)
    .join(' ');
  const leftover = Object.values(counts).reduce((sum, n) => sum + Math.max(0, n), 0);
  if (leftover > 0 || Object.values(counts).some((n) => n < 0)) {
    throw new Error(`leftover rows detected: ${summary}`);
  }
  return `users=${createdUserIds.length} deleted; bookCache=${createdBookCacheIds.size} cleaned; all counts 0 (${summary})`;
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
    await runSteps();
  }

  try {
    const detail = await cleanup();
    results.push({ name: 'Cleanup: zero leftover rows', ok: true, detail });
  } catch (error) {
    const detail = errorDetail(error);
    results.push({ name: 'Cleanup: zero leftover rows', ok: false, detail });
  }

  console.log('\n=== verify-expansion summary ===');
  console.log('STATUS | STEP | DETAIL');
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'} | ${r.name} | ${r.detail}`);
  }
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} steps passed`);
  if (passed !== results.length) process.exitCode = 1;
}

await main().catch((error) => {
  console.error('verify-expansion crashed:', errorDetail(error));
  process.exitCode = 1;
});
