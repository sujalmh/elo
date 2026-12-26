/**
 * Local live smoke for mobile bearer auth + mobile session routes.
 *
 *   bun scripts/verify-mobile-auth.ts [--base http://localhost:3117]
 *
 * Assumes a local dev server is running at `--base` with the Supabase config from `.env.local`.
 * Creates ONE throwaway QA user/crew/skill/plan/check-in/practice photo, drives the real HTTP
 * routes, and deletes everything it created (asserting zero leftovers). Never calls Sarvam.
 * Audio MIME guards (audio/m4a, audio/mp4) are covered by unit tests.
 */

import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAdminEnv } from '../lib/env';
import type {
  AuthResponse,
  CheckinPhotoResponse,
  CheckinResponse,
  MobileAuthResponse,
  MobileRefreshResponse,
  MobileSignedInResponse,
} from '../lib/contracts';

const DEFAULT_BASE = 'http://localhost:3117';
const PASSWORD = 'MobileSmoke!2026';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const EVIL_ORIGIN = 'https://evil.example';

interface Options {
  base: string;
  help: boolean;
}

function parseArgs(argv: string[]): Options {
  let base = DEFAULT_BASE;
  let help = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--base') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) throw new Error('--base requires a URL');
      base = value.replace(/\/+$/, '');
      i += 1;
    } else if (arg.startsWith('--base=')) base = arg.slice('--base='.length).replace(/\/+$/, '');
    else throw new Error(`Unknown argument: ${arg}`);
  }
  return { base, help };
}

function usage(): void {
  console.log(`Usage: bun scripts/verify-mobile-auth.ts [--base <url>] [--help]

Runs the local live smoke for mobile bearer auth against an already-running dev server.
  --base <url>   Server origin (default ${DEFAULT_BASE})
  --help, -h     Show this help`);
}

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

interface HttpResult {
  status: number;
  body: any;
  headers: Headers;
}

async function call(
  base: string,
  method: string,
  path: string,
  options: { token?: string; cookie?: string; body?: unknown; origin?: string } = {},
): Promise<HttpResult> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.cookie) headers.Cookie = options.cookie;
  if (options.origin) headers.Origin = options.origin;
  let body: BodyInit | undefined;
  if (options.body instanceof FormData) {
    body = options.body;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  const res = await fetch(`${base}${path}`, { method, headers, body, signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  let parsed: any = text.slice(0, 300);
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // keep text preview
  }
  return { status: res.status, body: parsed, headers: res.headers };
}

function expectStatus(res: HttpResult, expected: number, label: string): void {
  if (res.status !== expected) {
    const code = res.body?.error?.code ?? 'unknown_error';
    throw new Error(`${label}: expected HTTP ${expected}, got ${res.status} (${code})`);
  }
}

function setCookieHeaders(res: HttpResult): string[] {
  const headers = res.headers as Headers & { getSetCookie?: () => string[] };
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  const single = res.headers.get('set-cookie');
  return single ? [single] : [];
}

function cookieJarFrom(res: HttpResult): string {
  const jar = new Map<string, string>();
  for (const header of setCookieHeaders(res)) {
    const pair = header.split(';')[0] ?? '';
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1));
  }
  return [...jar.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

function assertMobileTokens(tokens: Partial<MobileSignedInResponse> | MobileRefreshResponse, now = Date.now()): void {
  assert.equal(tokens.tokenType, 'bearer', 'tokenType');
  assert.ok(typeof tokens.accessToken === 'string' && tokens.accessToken.length > 20, 'accessToken present');
  assert.ok(typeof tokens.refreshToken === 'string' && tokens.refreshToken.length > 10, 'refreshToken present');
  assert.ok(typeof tokens.expiresIn === 'number' && tokens.expiresIn > 0, 'expiresIn positive');
  assert.ok(typeof tokens.expiresAt === 'number' && tokens.expiresAt > now, 'expiresAt in the future');
}

function templateLadder(name: string) {
  return {
    levels: [1, 2, 3, 4, 5].map((n) => ({
      n,
      title: `Level ${n}`,
      canDo: [`Do ${n}a`, `Do ${n}b`, `Do ${n}c`],
      exampleProof: `A small proof for ${name} level ${n}.`,
    })),
    starterTask: `Try ${name} slowly.`,
    firstWeekPlan: 'Five short sessions.',
    cheatSheet: ['Slow down', 'Name one detail', 'Review tomorrow'],
    source: 'template' as const,
  };
}

function crewCode(): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

function errorDetail(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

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

  const base = options.base;
  const { url, serviceRoleKey } = requireSupabaseAdminEnv();
  const admin: SupabaseClient = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const stamp = `${Date.now().toString(36)}${randomBytes(2).toString('hex')}`;
  const email = `qa-mobile-${stamp}@example.com`;
  const userIds: string[] = [];
  const crewIds: string[] = [];
  let userId = '';
  let accessToken = '';
  let refreshToken = '';

  const health = await call(base, 'GET', '/api/health');
  if (health.status !== 200) {
    console.error(`Local dev server is not healthy at ${base} (HTTP ${health.status}). Start it and retry.`);
    process.exitCode = 1;
    return;
  }

  try {
    /* 1. Mobile signup */
    await step('Mobile signup (client:mobile) → tokens + state, no cookies', async () => {
      const res = await call(base, 'POST', '/api/auth/signup', {
        body: { email, password: PASSWORD, displayName: 'QA Mobile', consent: true, age18: true, client: 'mobile' },
      });
      expectStatus(res, 200, 'mobile signup');
      const body = res.body as MobileAuthResponse;
      assert.equal(body.status, 'signed_in', 'status signed_in');
      if (body.status !== 'signed_in') throw new Error('unreachable');
      assertMobileTokens(body);
      assert.equal(body.profile.id.length > 0, true, 'profile id');
      assert.ok(body.profile.displayName === 'QA Mobile', 'display name');
      assert.equal(body.needsOnboarding, true, 'new user needs onboarding');
      assert.equal(body.nextPath, '/onboarding', 'nextPath');
      assert.equal(setCookieHeaders(res).length, 0, 'mobile signup must not set cookies');
      userId = body.profile.id;
      userIds.push(userId);
      accessToken = body.accessToken;
      refreshToken = body.refreshToken;
      return `user=${userId.slice(0, 8)}… needsOnboarding=true no Set-Cookie`;
    });

    /* 2. Mobile login + validation */
    await step('Mobile login (client:mobile) → tokens; bad password 401; extra field 400', async () => {
      const ok = await call(base, 'POST', '/api/auth/login', {
        body: { email, password: PASSWORD, client: 'mobile' },
      });
      expectStatus(ok, 200, 'mobile login');
      const body = ok.body as MobileSignedInResponse;
      assert.equal(body.status, 'signed_in', 'status signed_in');
      assertMobileTokens(body);
      assert.equal(body.profile.id, userId, 'same user');
      assert.equal(setCookieHeaders(ok).length, 0, 'mobile login must not set cookies');
      accessToken = body.accessToken;
      refreshToken = body.refreshToken;

      const bad = await call(base, 'POST', '/api/auth/login', {
        body: { email, password: 'wrong-password', client: 'mobile' },
      });
      expectStatus(bad, 401, 'bad mobile login');
      assert.equal(bad.body?.error?.code, 'invalid_credentials', 'invalid_credentials envelope');

      const extra = await call(base, 'POST', '/api/auth/login', {
        body: { email, password: PASSWORD, client: 'mobile', unexpected: true },
      });
      expectStatus(extra, 400, 'mobile login extra field');
      assert.equal(extra.body?.error?.code, 'validation_error', 'validation_error envelope');
      return 'tokens + state; 401 invalid_credentials; 400 validation_error; no Set-Cookie';
    });

    /* 3. Web cookie login unchanged + bearer vs cookie CSRF */
    await step('Web cookie login unchanged; cookie CSRF still 403; bearer skips CSRF', async () => {
      const web = await call(base, 'POST', '/api/auth/login', { body: { email, password: PASSWORD } });
      expectStatus(web, 200, 'web login');
      const webBody = web.body as AuthResponse & { accessToken?: unknown };
      assert.equal(webBody.status, 'signed_in', 'web status');
      assert.equal('accessToken' in webBody, false, 'web login must not return tokens');
      const cookie = cookieJarFrom(web);
      assert.ok(cookie.length > 0, 'web login sets cookie session');

      const cookieBootstrap = await call(base, 'GET', '/api/app/bootstrap', { cookie });
      expectStatus(cookieBootstrap, 200, 'cookie bootstrap');

      const cookieEvil = await call(base, 'PATCH', '/api/contact', {
        cookie,
        origin: EVIL_ORIGIN,
        body: { callRemindersEnabled: false },
      });
      expectStatus(cookieEvil, 403, 'cookie cross-origin mutation stays blocked');

      const bearerEvil = await call(base, 'PATCH', '/api/contact', {
        token: accessToken,
        origin: EVIL_ORIGIN,
        body: { callRemindersEnabled: false },
      });
      expectStatus(bearerEvil, 200, 'bearer cross-origin mutation skips CSRF');

      const bearerBootstrap = await call(base, 'GET', '/api/app/bootstrap', { token: accessToken });
      expectStatus(bearerBootstrap, 200, 'bearer bootstrap');
      assert.ok(bearerBootstrap.body?.profile?.id === userId, 'bearer resolves same user');

      const noAuth = await call(base, 'GET', '/api/app/bootstrap');
      expectStatus(noAuth, 401, 'no auth');

      const badBearer = await call(base, 'GET', '/api/app/bootstrap', { token: 'not-a-valid-jwt' });
      expectStatus(badBearer, 401, 'malformed bearer');
      assert.equal(badBearer.body?.error?.code, 'unauthorized', 'standard 401 envelope');
      return 'web cookie + 403 CSRF preserved; bearer 200 (even cross-origin); bad bearer 401 envelope';
    });

    /* 4. Refresh */
    await step('Refresh token → new token pair; bad refresh 401; missing field 400', async () => {
      const res = await call(base, 'POST', '/api/auth/mobile/refresh', { body: { refreshToken } });
      expectStatus(res, 200, 'mobile refresh');
      const tokens = res.body as MobileRefreshResponse;
      assertMobileTokens(tokens);
      const before = refreshToken;
      accessToken = tokens.accessToken;
      refreshToken = tokens.refreshToken;

      const bootstrap = await call(base, 'GET', '/api/app/bootstrap', { token: accessToken });
      expectStatus(bootstrap, 200, 'refreshed access token works');

      const bad = await call(base, 'POST', '/api/auth/mobile/refresh', { body: { refreshToken: 'invalid-refresh-token' } });
      expectStatus(bad, 401, 'bad refresh');
      assert.equal(bad.body?.error?.code, 'unauthorized', '401 unauthorized envelope');

      const missing = await call(base, 'POST', '/api/auth/mobile/refresh', { body: {} });
      expectStatus(missing, 400, 'missing refreshToken');
      assert.equal(missing.body?.error?.code, 'validation_error', 'validation_error envelope');
      return `rotated=${before !== refreshToken ? 'yes' : 'no (same token returned)'}; new access works; bad 401; missing 400`;
    });

    /* 5. Logout */
    await step('Mobile logout revokes refresh token; repeat logout is idempotent', async () => {
      const out = await call(base, 'POST', '/api/auth/mobile/logout', { body: { refreshToken } });
      expectStatus(out, 200, 'mobile logout');
      assert.deepEqual(out.body, { ok: true }, 'logout ok');

      const after = await call(base, 'POST', '/api/auth/mobile/refresh', { body: { refreshToken } });
      expectStatus(after, 401, 'revoked refresh token');
      assert.equal(after.body?.error?.code, 'unauthorized', 'revoked refresh 401 envelope');

      const again = await call(base, 'POST', '/api/auth/mobile/logout', { body: { refreshToken: 'already-gone' } });
      expectStatus(again, 200, 'idempotent logout');
      assert.deepEqual(again.body, { ok: true }, 'logout always ok');
      return 'refresh after logout → 401 unauthorized; repeat logout → 200 {ok:true}';
    });

    /* 6. Photo multipart with bearer */
    await step('Photo multipart with bearer: check-in → POST/GET /api/checkins/:id/photo', async () => {
      // Fresh mobile login so we have a live access token after logout revoked the earlier session.
      const login = await call(base, 'POST', '/api/auth/login', {
        body: { email, password: PASSWORD, client: 'mobile' },
      });
      expectStatus(login, 200, 'mobile login for photo');
      const token = (login.body as MobileSignedInResponse).accessToken;

      // Seed a throwaway Crew, skill and plan for the QA user (same rows a finished onboarding creates).
      const crewId = randomUUID();
      crewIds.push(crewId);
      const crewErr = await admin.from('crews').insert({
        id: crewId,
        name: `QA Mobile ${stamp.slice(-4).toUpperCase()}`.slice(0, 24),
        code: crewCode(),
        created_by: userId,
      });
      if (crewErr.error) throw new Error(`crew seed failed: ${crewErr.error.code}`);
      const memberErr = await admin.from('crew_members').insert({ crew_id: crewId, user_id: userId, role: 'admin', active: true });
      if (memberErr.error) throw new Error(`crew_members seed failed: ${memberErr.error.code}`);

      const skillId = randomUUID();
      const skillErr = await admin.from('skills').insert({
        id: skillId,
        user_id: userId,
        name: 'Guitar',
        declared_level: 'some',
        ladder_json: templateLadder('Guitar'),
        focus_milestone: 'Focus for Guitar',
        active: true,
      });
      if (skillErr.error) throw new Error(`skill seed failed: ${skillErr.error.code}`);
      const planErr = await admin.from('habit_plans').insert({
        skill_id: skillId,
        user_id: userId,
        days_of_week: [true, true, true, true, true, true, true],
        minutes_target: 20,
        preferred_time: '19:30',
        if_then_text: 'If it is 19:30, then I will practise Guitar for 20 minutes.',
      });
      if (planErr.error) throw new Error(`plan seed failed: ${planErr.error.code}`);

      const checkin = await call(base, 'POST', '/api/checkins', {
        token,
        body: { minutes: 10, note: 'mobile bearer smoke', skillId },
      });
      expectStatus(checkin, 200, 'bearer check-in');
      const checkinId = (checkin.body as CheckinResponse).checkinId;
      assert.ok(checkinId, 'checkin id');

      const form = new FormData();
      form.append('photo', new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: 'image/jpeg' }), 'practice.jpg');
      const upload = await call(base, 'POST', `/api/checkins/${checkinId}/photo`, { token, body: form });
      expectStatus(upload, 200, 'bearer photo upload');
      const uploaded = upload.body as CheckinPhotoResponse;
      assert.equal(uploaded.ok, true, 'photo ok');
      assert.ok(typeof uploaded.photoUrl === 'string' && uploaded.photoUrl.length > 0, 'signed photo URL');

      const read = await call(base, 'GET', `/api/checkins/${checkinId}/photo`, { token });
      expectStatus(read, 200, 'bearer photo read');
      assert.ok((read.body as CheckinPhotoResponse).photoUrl, 'signed photo URL on GET');

      const unauth = await call(base, 'POST', `/api/checkins/${checkinId}/photo`, { body: form });
      expectStatus(unauth, 401, 'photo upload without auth');
      return `check-in=${checkinId.slice(0, 8)}… photo multipart with bearer → 200 ok + signed URL`;
    });
  } finally {
    /* Cleanup + zero-leftover assertion */
    try {
      for (const id of userIds) {
        // Remove any nested objects under the user's folder (practice-photos/<userId>/<proofDate>/<checkinId>.ext).
        for (const dateEntry of (await admin.storage.from('practice-photos').list(id)).data ?? []) {
          const nested = await admin.storage.from('practice-photos').list(`${id}/${dateEntry.name}`);
          const paths = (nested.data ?? []).map((row) => `${id}/${dateEntry.name}/${row.name}`);
          if (paths.length > 0) await admin.storage.from('practice-photos').remove(paths);
        }
        await admin.auth.admin.deleteUser(id);
      }
      for (const cid of crewIds) await admin.from('crews').delete().eq('id', cid);

      const counts: Record<string, number> = {};
      const userTables: Array<[string, string]> = [
        ['profiles', 'id'],
        ['skills', 'user_id'],
        ['habit_plans', 'user_id'],
        ['crew_members', 'user_id'],
        ['contact_settings', 'user_id'],
        ['checkins', 'user_id'],
      ];
      for (const [table, col] of userTables) {
        if (userIds.length === 0) {
          counts[table] = 0;
          continue;
        }
        const { count } = await admin.from(table).select('*', { count: 'exact', head: true }).in(col, userIds);
        counts[table] = count ?? 0;
      }
      let authLeft = 0;
      for (const id of userIds) {
        const { data: got } = await admin.auth.admin.getUserById(id);
        if (got?.user) authLeft += 1;
      }
      counts.auth_users = authLeft;
      let storageLeft = 0;
      for (const id of userIds) {
        for (const dateEntry of (await admin.storage.from('practice-photos').list(id)).data ?? []) {
          const nested = await admin.storage.from('practice-photos').list(`${id}/${dateEntry.name}`);
          storageLeft += nested.data?.length ?? 0;
        }
      }
      counts.photo_objects = storageLeft;
      const summary = Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' ');
      const leftover = Object.values(counts).reduce((sum, n) => sum + n, 0);
      results.push({
        name: 'Cleanup: zero leftover rows',
        ok: leftover === 0,
        detail: leftover === 0 ? `user deleted; ${summary}` : `leftover rows: ${summary}`,
      });
      console.log(`${leftover === 0 ? 'PASS' : 'FAIL'}  Cleanup: zero leftover rows — ${summary}`);
    } catch (error) {
      results.push({ name: 'Cleanup: zero leftover rows', ok: false, detail: errorDetail(error) });
      console.log(`FAIL  Cleanup: zero leftover rows — ${errorDetail(error)}`);
    }
  }

  console.log('\n=== verify-mobile-auth summary ===');
  console.log('STATUS | STEP | DETAIL');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} | ${r.name} | ${r.detail}`);
  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} steps passed`);
  if (passed !== results.length) process.exitCode = 1;
}

await main().catch((error) => {
  console.error('verify-mobile-auth crashed:', errorDetail(error));
  process.exitCode = 1;
});
