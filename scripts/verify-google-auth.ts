// Live smoke for Google sign-in (run: `bun scripts/verify-google-auth.ts`; Bun loads .env.local).
//
// Checks, with live services and no secrets printed:
//   1. Google's securetoken JWKS is reachable and a structurally valid token with a bogus
//      signature is rejected with 401 (proves live JWKS fetch + signature check).
//   2. Missing Firebase project id → 503 not_configured listing the env var name.
//   3. Optional FIREBASE_TEST_ID_TOKEN (a real Firebase ID token) → full verify against the
//      configured project + ensureSupabaseUser + cookie-session issuance. A user created by this
//      run is deleted again; an existing user is linked but never modified or deleted.
//   4. Throwaway email bridge: ensureSupabaseUser creates user + profile (idempotent, does not
//      overwrite the profile), findUserByEmail finds it, magic-link token hash + verifyOtp issues
//      a session for the same user id, then the throwaway user is deleted (profile cascades).
//
// Not covered here: the actual Next route/cookie plumbing (`withRoute`, SSR cookie setAll,
// same-origin + rate-limit wrapper). Unit tests cover the pure pieces; use curl against a dev
// server for the full HTTP path.

import { randomBytes } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { FIREBASE_JWKS_URL, FirebaseTokenError, verifyFirebaseIdToken } from '@/lib/auth/firebase';
import { AppError } from '@/lib/domain/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  ensureSupabaseUser,
  findUserByEmail,
  issueSupabaseCookieSession,
} from '@/lib/services/googleAuth';

const results: Array<{ name: string; ok: boolean; detail: string }> = [];

async function check(name: string, fn: () => Promise<string>): Promise<void> {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    results.push({ name, ok: false, detail });
    console.log(`FAIL  ${name} — ${detail}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  const head = (local ?? '').slice(0, 2);
  return `${head}${'*'.repeat(Math.max(1, (local ?? '').length - 2))}@${domain ?? ''}`;
}

function b64url(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

async function fetchGoogleJwks(): Promise<{ status: number; kids: string[] }> {
  const response = await fetch(FIREBASE_JWKS_URL, { headers: { accept: 'application/json' } });
  const body = (await response.json()) as { keys?: Array<{ kid?: string; alg?: string }> };
  const kids = (body.keys ?? []).filter((key) => key.kid && (!key.alg || key.alg === 'RS256')).map((key) => key.kid as string);
  return { status: response.status, kids };
}

function forgeToken(projectId: string, kid: string): string {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: 'RS256', kid, typ: 'JWT' });
  const payload = b64url({
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId,
    sub: 'forged-smoke-subject',
    email: 'forged.smoke@example.com',
    email_verified: true,
    name: 'Forged Smoke',
    iat: now,
    exp: now + 3600,
    auth_time: now,
  });
  const signature = randomBytes(256).toString('base64url');
  return `${header}.${payload}.${signature}`;
}

async function expectAppError(
  promise: Promise<unknown>,
  expected: { code: string; status: number },
): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    assert(error instanceof AppError, `expected AppError, got ${error instanceof Error ? error.name : typeof error}`);
    assert(
      error.code === expected.code && error.status === expected.status,
      `expected ${expected.code}/${expected.status}, got ${error.code}/${error.status}`,
    );
    return error;
  }
  throw new Error(`expected rejection with ${expected.code}/${expected.status}, but it resolved`);
}

function makeAnonClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  assert(url && anonKey, 'NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_ANON_KEY missing');
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

async function main(): Promise<void> {
  console.log('Google auth live smoke');
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || process.env.FIREBASE_PROJECT_ID?.trim() || '';
  console.log(
    `config: firebaseProjectId=${projectId ? `set (${projectId})` : 'MISSING'}, ` +
      `apiKey=${process.env.NEXT_PUBLIC_FIREBASE_API_KEY ? 'set' : 'missing'}, ` +
      `authDomain=${process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ? 'set' : 'missing'}, ` +
      `appId=${process.env.NEXT_PUBLIC_FIREBASE_APP_ID ? 'set' : 'missing'}, ` +
      `testIdToken=${process.env.FIREBASE_TEST_ID_TOKEN ? 'set' : 'missing'}`,
  );

  /* ---------- 1. Live Google JWKS + forged signature ---------- */

  let jwksKid = '';
  await check('Google securetoken JWKS reachable (live HTTPS)', async () => {
    const jwks = await fetchGoogleJwks();
    assert(jwks.status === 200, `JWKS HTTP ${jwks.status}`);
    assert(jwks.kids.length > 0, 'JWKS has no RS256 keys');
    jwksKid = jwks.kids[0] as string;
    return `${jwks.kids.length} RS256 keys`;
  });

  await check('Forged RS256 token with real kid rejected 401 via live remote JWKS', async () => {
    assert(jwksKid, 'no JWKS kid from previous step');
    const token = forgeToken(projectId || 'elo-live-smoke', jwksKid);
    const error = await expectAppError(verifyFirebaseIdToken(token, { projectId: projectId || 'elo-live-smoke' }), {
      code: 'unauthorized',
      status: 401,
    });
    assert(error instanceof FirebaseTokenError, 'expected FirebaseTokenError');
    assert(!error.message.includes(token.slice(0, 16)), 'error leaked token material');
    return 'remote JWKS fetched, signature rejected, generic message';
  });

  await check('Malformed token rejected 401', async () => {
    await expectAppError(verifyFirebaseIdToken('not-a-real-token-at-all', { projectId: 'elo-live-smoke' }), {
      code: 'unauthorized',
      status: 401,
    });
    return 'no network needed';
  });

  /* ---------- 2. Missing config ---------- */

  if (!projectId) {
    await check('Missing NEXT_PUBLIC_FIREBASE_PROJECT_ID → 503 not_configured naming the var', async () => {
      const error = await expectAppError(verifyFirebaseIdToken('a'.repeat(40)), {
        code: 'not_configured',
        status: 503,
      });
      assert(error.message.includes('NEXT_PUBLIC_FIREBASE_PROJECT_ID'), 'message does not name the env var');
      return error.message;
    });
  } else {
    console.log('SKIP  missing-project-id check (project id is configured)');
  }

  /* ---------- 3. Real Firebase ID token (optional) ---------- */

  const testIdToken = process.env.FIREBASE_TEST_ID_TOKEN?.trim();
  if (testIdToken) {
    const admin = createAdminClient();
    let createdUserId: string | null = null;
    await check('FIREBASE_TEST_ID_TOKEN verifies against configured Firebase project', async () => {
      const identity = await verifyFirebaseIdToken(testIdToken);
      assert(identity.emailVerified === true, 'email not verified');
      const result = await ensureSupabaseUser(admin, identity);
      if (result.created) createdUserId = result.userId;
      return `${maskEmail(identity.email)} → ${result.created ? 'created' : 'linked existing'} user`;
    });

    if (createdUserId) {
      const id = createdUserId as string;
      await check('Real-token bridge session issued for created user (magiclink token_hash)', async () => {
        const anon = makeAnonClient();
        const linked = await findUserByEmail(admin, testIdTokenEmail(testIdToken));
        assert(linked && linked.id === id, 'findUserByEmail did not locate created user');
        const session = await issueSupabaseCookieSession(admin, anon, linked.email ?? '', id);
        assert(session.userId === id, 'session user id mismatch');
        return 'verifyOtp session user id matches';
      });
      await check('Cleanup: throwaway real-token user deleted', async () => {
        const { error } = await admin.auth.admin.deleteUser(id);
        assert(!error, `deleteUser failed: ${error?.code ?? error?.status}`);
        const { data } = await admin.from('profiles').select('id').eq('id', id).maybeSingle();
        assert(data === null, 'profile row survived deleteUser');
        return 'auth user + profile removed';
      });
    }
  } else {
    console.log('SKIP  real Firebase ID token check (FIREBASE_TEST_ID_TOKEN not set)');
  }

  /* ---------- 4. Throwaway email bridge (Supabase live) ---------- */

  const admin = createAdminClient();
  const anon = makeAnonClient();
  const stamp = `${Date.now()}-${randomBytes(3).toString('hex')}`;
  const smokeEmail = `google-auth-smoke+${stamp}@example.com`;
  let smokeUserId: string | null = null;

  try {
    await check('ensureSupabaseUser creates confirmed user + profile (live Supabase)', async () => {
      const identity = {
        uid: `smoke-uid-${stamp}`,
        email: smokeEmail.toUpperCase(), // also proves normalization
        name: '  Google   Smoke  ',
        picture: 'https://example.com/smoke.png',
        emailVerified: true as const,
      };
      const first = await ensureSupabaseUser(admin, identity);
      assert(first.created === true, 'expected created=true');
      smokeUserId = first.userId;

      const { data: profile, error } = await admin
        .from('profiles')
        .select('id, display_name, avatar_color, onboarded_at')
        .eq('id', first.userId)
        .maybeSingle();
      assert(!error, `profile read failed: ${error?.code}`);
      assert(profile !== null, 'profile row missing');
      assert(profile.display_name === 'Google Smoke', `display_name=${String(profile.display_name)}`);
      assert(profile.onboarded_at === null, 'new user should need onboarding');

      const { data: authUser } = await admin.auth.admin.getUserById(first.userId);
      const metadata = authUser.user?.user_metadata as Record<string, unknown> | undefined;
      assert(metadata?.provider === 'google', 'user_metadata.provider missing');
      assert(metadata?.picture === 'https://example.com/smoke.png', 'user_metadata.picture missing');
      assert(metadata?.email_verified === true, 'user_metadata.email_verified missing');
      return `created user ${first.userId} with profile + Google metadata`;
    });

    await check('ensureSupabaseUser is idempotent and links by email without overwriting profile', async () => {
      assert(smokeUserId, 'no user from previous step');
      const again = await ensureSupabaseUser(admin, {
        uid: 'other-firebase-uid',
        email: `  ${smokeEmail.toUpperCase()}  `,
        name: 'Renamed By Google',
        picture: 'https://example.com/other.png',
        emailVerified: true,
      });
      assert(again.created === false, 'expected created=false on second call');
      assert(again.userId === smokeUserId, 'second call returned a different user id');

      const { data: profile } = await admin
        .from('profiles')
        .select('display_name')
        .eq('id', smokeUserId)
        .maybeSingle();
      assert(profile?.display_name === 'Google Smoke', 'existing profile display_name was overwritten');

      const found = await findUserByEmail(admin, `  ${smokeEmail.toUpperCase()} `);
      assert(found?.id === smokeUserId, 'findUserByEmail did not find the user');
      return 'same user id, profile untouched, listUsers lookup works';
    });

    await check('Magic-link token hash + verifyOtp issues a session for the same user id', async () => {
      assert(smokeUserId, 'no user from previous step');
      const session = await issueSupabaseCookieSession(admin, anon, smokeEmail, smokeUserId);
      assert(session.userId === smokeUserId, 'session user id mismatch');
      const { data: current } = await anon.auth.getUser();
      assert(current.user?.id === smokeUserId, 'anon client session not established');
      return 'verifyOtp(magiclink, token_hash) returned session for expected user';
    });
  } finally {
    if (smokeUserId) {
      const id = smokeUserId as string;
      await check('Cleanup: throwaway email user deleted (profile cascades)', async () => {
        const { error } = await admin.auth.admin.deleteUser(id);
        assert(!error, `deleteUser failed: ${error?.code ?? error?.status}`);
        const { data: profile } = await admin.from('profiles').select('id').eq('id', id).maybeSingle();
        assert(profile === null, 'profile row survived deleteUser');
        const { data: list } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
        assert(!(list?.users ?? []).some((user) => user.id === id), 'auth user still listed');
        return 'auth user + profile removed';
      });
    }
  }

  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) {
    console.log('Failed checks:');
    for (const item of failed) console.log(`  - ${item.name}: ${item.detail}`);
    process.exitCode = 1;
  }
}

/** Decode the email claim only (for the optional real-token cleanup path). */
function testIdTokenEmail(token: string): string {
  const payload = token.split('.')[1] ?? '';
  const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { email?: string };
  if (!decoded.email) throw new Error('FIREBASE_TEST_ID_TOKEN has no email claim');
  return decoded.email.trim().toLowerCase();
}

await main();
