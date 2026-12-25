// Pure unit tests for Google sign-in: Firebase ID-token verification (local RSA keys, no network)
// and the Supabase bridge helpers (in-memory fakes). No live calls.

import { beforeAll, describe, expect, it } from 'vitest';
import {
  SignJWT,
  createLocalJWKSet,
  errors,
  exportJWK,
  generateKeyPair,
  type JWTVerifyGetKey,
} from 'jose';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  FirebaseTokenError,
  verifyFirebaseIdToken,
  type FirebaseIdentity,
  type VerifyFirebaseIdTokenOptions,
} from '@/lib/auth/firebase';
import { AppError } from '@/lib/domain/errors';
import { resetEnvCache } from '@/lib/env';
import {
  ensureSupabaseUser,
  findUserByEmail,
  issueSupabaseCookieSession,
  safeDisplayName,
  signInWithGoogleIdToken,
} from '@/lib/services/googleAuth';

/* ------------------------------------------------------------------ */
/* Token fixtures                                                       */
/* ------------------------------------------------------------------ */

const PROJECT_ID = 'elo-test-project';
const ISS = `https://securetoken.google.com/${PROJECT_ID}`;
const NOW_MS = Date.UTC(2026, 11, 26, 12, 0, 0);
const NOW_S = Math.floor(NOW_MS / 1000);
const KID = 'test-key';

let privateKey: CryptoKey;
let otherPrivateKey: CryptoKey;
let localJwks: JWTVerifyGetKey;

beforeAll(async () => {
  const pair = await generateKeyPair('RS256', { extractable: true });
  const other = await generateKeyPair('RS256', { extractable: true });
  privateKey = pair.privateKey;
  otherPrivateKey = other.privateKey;
  const publicJwk = { ...(await exportJWK(pair.publicKey)), kid: KID, alg: 'RS256', use: 'sig' };
  localJwks = createLocalJWKSet({ keys: [publicJwk] });
});

function baseClaims(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    email: 'Ada.Lovelace@Example.COM ',
    email_verified: true,
    name: 'Ada Lovelace',
    picture: 'https://lh3.googleusercontent.com/a/ada.png',
    auth_time: NOW_S - 60,
    firebase: {
      sign_in_provider: 'google.com',
      identities: { 'google.com': ['1234567890'], email: ['ada.lovelace@example.com'] },
    },
    ...overrides,
  };
}

interface TokenOptions {
  claims?: Record<string, unknown>;
  key?: CryptoKey;
  kid?: string;
  alg?: string;
  issuer?: string;
  audience?: string;
  /** null omits `sub`. */
  sub?: string | null;
  iat?: number;
  exp?: number;
  omitExp?: boolean;
}

async function signToken(options: TokenOptions = {}): Promise<string> {
  const claims = options.claims ?? baseClaims();
  const jwt = new SignJWT(claims)
    .setProtectedHeader({ alg: options.alg ?? 'RS256', kid: options.kid ?? KID, typ: 'JWT' })
    .setIssuer(options.issuer ?? ISS)
    .setAudience(options.audience ?? PROJECT_ID)
    .setIssuedAt(options.iat ?? NOW_S);
  if (options.sub !== null) jwt.setSubject(options.sub ?? 'firebase-uid-1');
  if (!options.omitExp) jwt.setExpirationTime(options.exp ?? NOW_S + 3600);
  return jwt.sign(options.key ?? privateKey);
}

function verify(token: string, options: VerifyFirebaseIdTokenOptions = {}) {
  return verifyFirebaseIdToken(token, { projectId: PROJECT_ID, jwks: localJwks, now: NOW_MS, ...options });
}

async function expectUnauthorized(promise: Promise<unknown>): Promise<FirebaseTokenError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(FirebaseTokenError);
    const appError = error as FirebaseTokenError;
    expect(appError.code).toBe('unauthorized');
    expect(appError.status).toBe(401);
    expect(appError.retryable).toBe(false);
    return appError;
  }
  throw new Error('Expected verification to reject, but it resolved.');
}

/* ------------------------------------------------------------------ */
/* Verifier                                                             */
/* ------------------------------------------------------------------ */

describe('verifyFirebaseIdToken', () => {
  it('accepts a valid Firebase token and extracts the normalized identity', async () => {
    const token = await signToken();
    const identity = await verify(token);
    expect(identity).toEqual({
      uid: 'firebase-uid-1',
      email: 'ada.lovelace@example.com',
      name: 'Ada Lovelace',
      picture: 'https://lh3.googleusercontent.com/a/ada.png',
      emailVerified: true,
    });
  });

  it('rejects a wrong audience', async () => {
    const token = await signToken({ audience: 'some-other-project' });
    await expectUnauthorized(verify(token));
  });

  it('rejects a wrong issuer', async () => {
    const token = await signToken({ issuer: 'https://securetoken.google.com/other-project' });
    await expectUnauthorized(verify(token));
  });

  it('accepts a token that expired within the 5 second clock tolerance', async () => {
    const token = await signToken({ exp: NOW_S - 3 });
    await expect(verify(token)).resolves.toMatchObject({ uid: 'firebase-uid-1' });
  });

  it('rejects an expired token', async () => {
    const token = await signToken({ exp: NOW_S - 60 });
    await expectUnauthorized(verify(token));
  });

  it('rejects a token without an expiry', async () => {
    const token = await signToken({ omitExp: true });
    await expectUnauthorized(verify(token));
  });

  it('rejects a tampered payload', async () => {
    const token = await signToken();
    const [header, payload, signature] = token.split('.');
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
    decoded.email = 'someone.else@example.com';
    const forged = Buffer.from(JSON.stringify(decoded)).toString('base64url');
    await expectUnauthorized(verify(`${header}.${forged}.${signature}`));
  });

  it('rejects a tampered signature', async () => {
    const token = await signToken();
    const flipped = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
    await expectUnauthorized(verify(flipped));
  });

  it('rejects a token signed by a different key with the same kid', async () => {
    const token = await signToken({ key: otherPrivateKey });
    await expectUnauthorized(verify(token));
  });

  it('rejects a token with an unknown kid', async () => {
    const token = await signToken({ kid: 'unknown-kid' });
    await expectUnauthorized(verify(token));
  });

  it('rejects a symmetric HS256 token', async () => {
    const token = await new SignJWT(baseClaims())
      .setProtectedHeader({ alg: 'HS256', kid: KID, typ: 'JWT' })
      .setIssuer(ISS)
      .setAudience(PROJECT_ID)
      .setSubject('firebase-uid-1')
      .setIssuedAt(NOW_S)
      .setExpirationTime(NOW_S + 3600)
      .sign(new TextEncoder().encode('a-symmetric-secret-that-is-long-enough-32'));
    await expectUnauthorized(verify(token));
  });

  it('rejects malformed, empty, short-garbage and overlong tokens', async () => {
    await expectUnauthorized(verify('not-a-jwt'));
    await expectUnauthorized(verify(''));
    await expectUnauthorized(verify('a.'.repeat(40)));
    await expectUnauthorized(verify(`${await signToken()}.extra`));
    await expectUnauthorized(verify('a'.repeat(8193)));
  });

  it('rejects missing, empty, whitespace and overlong sub', async () => {
    await expectUnauthorized(verify(await signToken({ sub: null })));
    await expectUnauthorized(verify(await signToken({ sub: '' })));
    await expectUnauthorized(verify(await signToken({ sub: '   ' })));
    await expectUnauthorized(verify(await signToken({ sub: 'u'.repeat(129) })));
  });

  it('rejects email_verified false, missing, or a non-boolean value', async () => {
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ email_verified: false }) })));
    const missing = baseClaims();
    delete missing.email_verified;
    await expectUnauthorized(verify(await signToken({ claims: missing })));
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ email_verified: 'true' }) })));
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ email_verified: 1 }) })));
  });

  it('rejects missing or malformed email claims', async () => {
    const missing = baseClaims();
    delete missing.email;
    await expectUnauthorized(verify(await signToken({ claims: missing })));
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ email: 42 }) })));
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ email: 'no-at-sign.example.com' }) })));
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ email: '@example.com' }) })));
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ email: 'ada@' }) })));
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ email: 'ada lovelace@example.com' }) })));
  });

  it('rejects a non-numeric auth_time when present', async () => {
    await expectUnauthorized(verify(await signToken({ claims: baseClaims({ auth_time: 'yesterday' }) })));
  });

  it('normalizes the email to lowercase and trims it', async () => {
    const identity = await verify(
      await signToken({ claims: baseClaims({ email: '  Grace.Hopper@Example.COM  ' }) }),
    );
    expect(identity.email).toBe('grace.hopper@example.com');
  });

  it('extracts name/picture and sanitizes absent or unsafe values', async () => {
    const full = await verify(
      await signToken({
        claims: baseClaims({ name: '  Ada   Lovelace  ', picture: 'https://example.com/p.png' }),
      }),
    );
    expect(full.name).toBe('Ada Lovelace');
    expect(full.picture).toBe('https://example.com/p.png');

    const bare = baseClaims();
    delete bare.name;
    delete bare.picture;
    const minimal = await verify(await signToken({ claims: bare }));
    expect(minimal.name).toBeNull();
    expect(minimal.picture).toBeNull();

    const unsafe = await verify(
      await signToken({
        claims: baseClaims({ name: 123, picture: 'javascript:alert(1)' }),
      }),
    );
    expect(unsafe.name).toBeNull();
    expect(unsafe.picture).toBeNull();
  });

  it('never leaks JWT internals in the error message', async () => {
    const error = await expectUnauthorized(verify(await signToken({ audience: 'nope' })));
    expect(error.message).toBe("Google sign-in couldn't be verified. Please try again.");
  });

  it('throws not_configured (503) naming the env var when the project id is missing', async () => {
    const savedPublic = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    const savedServer = process.env.FIREBASE_PROJECT_ID;
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    delete process.env.FIREBASE_PROJECT_ID;
    resetEnvCache();
    try {
      const token = await signToken();
      let caught: unknown;
      try {
        await verifyFirebaseIdToken(token, { jwks: localJwks, now: NOW_MS });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(AppError);
      const appError = caught as AppError;
      expect(appError.code).toBe('not_configured');
      expect(appError.status).toBe(503);
      expect(appError.message).toContain('NEXT_PUBLIC_FIREBASE_PROJECT_ID');
      expect(appError.message).not.toContain(token.slice(0, 16));
    } finally {
      if (savedPublic !== undefined) process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = savedPublic;
      if (savedServer !== undefined) process.env.FIREBASE_PROJECT_ID = savedServer;
      resetEnvCache();
    }
  });

  it('falls back to FIREBASE_PROJECT_ID env when the public var is absent', async () => {
    const savedPublic = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    const savedServer = process.env.FIREBASE_PROJECT_ID;
    delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    process.env.FIREBASE_PROJECT_ID = PROJECT_ID;
    resetEnvCache();
    try {
      const token = await signToken();
      await expect(verifyFirebaseIdToken(token, { jwks: localJwks, now: NOW_MS })).resolves.toMatchObject({
        uid: 'firebase-uid-1',
      });
    } finally {
      if (savedPublic === undefined) delete process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
      else process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = savedPublic;
      if (savedServer === undefined) delete process.env.FIREBASE_PROJECT_ID;
      else process.env.FIREBASE_PROJECT_ID = savedServer;
      resetEnvCache();
    }
  });

  it('returns 503 (not 401) when the JWKS cannot be fetched', async () => {
    const failingJwks = (async () => {
      throw new TypeError('fetch failed');
    }) as unknown as JWTVerifyGetKey;
    const token = await signToken();
    let caught: unknown;
    try {
      await verify(token, { jwks: failingJwks });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    const appError = caught as AppError;
    expect(appError.code).toBe('internal_error');
    expect(appError.status).toBe(503);
    expect(appError.retryable).toBe(true);
    expect(appError.message).toBe('Google sign-in is unavailable right now. Please try again.');
    expect(appError.message).not.toContain(token.slice(0, 16));
  });

  it('returns 503 when the JWKS request times out', async () => {
    const slowJwks = (async () => {
      throw new errors.JWKSTimeout();
    }) as unknown as JWTVerifyGetKey;
    const token = await signToken();
    await expect(verify(token, { jwks: slowJwks })).rejects.toMatchObject({
      code: 'internal_error',
      status: 503,
    });
  });

  it('still rejects a token as 401 when the JWKS returns a non-200 style error for the key', async () => {
    const token = await signToken({ kid: 'missing' });
    await expectUnauthorized(verify(token));
  });
});

/* ------------------------------------------------------------------ */
/* Display name helper                                                  */
/* ------------------------------------------------------------------ */

describe('safeDisplayName', () => {
  it('keeps a normal Google name, collapsed and trimmed', () => {
    expect(safeDisplayName('  Ada   Lovelace  ', 'ada@example.com')).toBe('Ada Lovelace');
  });

  it('falls back to the cleaned email local part when the name is missing or too short', () => {
    expect(safeDisplayName(null, 'john.doe+tag@example.com')).toBe('john doe tag');
    expect(safeDisplayName('', 'john_doe@example.com')).toBe('john doe');
    expect(safeDisplayName('A', 'priya@example.com')).toBe('priya');
    expect(safeDisplayName('   ', 'x@example.com')).toBe('Learner');
  });

  it('falls back to Learner when neither name nor local part is usable', () => {
    expect(safeDisplayName('', '---@example.com')).toBe('Learner');
    expect(safeDisplayName(' ! ', 'a@example.com')).toBe('Learner');
    expect(safeDisplayName(undefined, '')).toBe('Learner');
  });

  it('truncates overlong names to 24 characters', () => {
    const name = 'A'.repeat(40);
    expect(safeDisplayName(name, 'ada@example.com')).toHaveLength(24);
    expect(safeDisplayName('  Ada   Lovelace With A Very Long Name Indeed  ', 'ada@example.com')).toBe(
      'Ada Lovelace With A Very',
    );
  });

  it('truncates an overlong email local part to 24 characters', () => {
    const local = 'a'.repeat(40);
    expect(safeDisplayName('', `${local}@example.com`)).toBe('a'.repeat(24));
  });

  it('never returns a name shorter than 2 or longer than 24 characters', () => {
    for (const [name, email] of [
      ['', 'a@example.com'],
      [' ', 'b@example.com'],
      ['Z', 'z@example.com'],
      ['x'.repeat(100), 'x@example.com'],
    ] as const) {
      const value = safeDisplayName(name, email);
      expect(value.length).toBeGreaterThanOrEqual(2);
      expect(value.length).toBeLessThanOrEqual(24);
    }
  });
});

/* ------------------------------------------------------------------ */
/* In-memory Supabase fakes                                             */
/* ------------------------------------------------------------------ */

interface FakeUser {
  id: string;
  email: string;
}

type FakeError = { code?: string; status?: number; message?: string };

interface FakeAdminOptions {
  users?: FakeUser[];
  pageSize?: number;
  profiles?: Array<{ id: string; display_name: string }>;
  /** If false, the signup trigger does not create the profile row. Default true. */
  triggerCreatesProfile?: boolean;
  listUsersError?: FakeError;
  createUserError?: FakeError;
  /** User inserted by a competing request right when createUser fails with "already registered". */
  raceUser?: FakeUser;
  generateLinkError?: FakeError;
}

interface FakeAdmin {
  client: SupabaseClient;
  users: FakeUser[];
  profiles: Map<string, { id: string; display_name: string }>;
  calls: {
    listUsers: Array<{ page?: number; perPage?: number }>;
    createUser: Array<Record<string, unknown>>;
    generateLink: Array<Record<string, unknown>>;
    upsert: Array<{ row: Record<string, unknown>; options?: Record<string, unknown> }>;
  };
}

function createFakeAdmin(options: FakeAdminOptions = {}): FakeAdmin {
  const users: FakeUser[] = [...(options.users ?? [])];
  const profiles = new Map((options.profiles ?? []).map((row) => [row.id, { ...row }]));
  const calls: FakeAdmin['calls'] = { listUsers: [], createUser: [], generateLink: [], upsert: [] };
  let createdCount = 0;
  let createError = options.createUserError;

  const auth = {
    admin: {
      async listUsers(params: { page?: number; perPage?: number } = {}) {
        calls.listUsers.push({ ...params });
        if (options.listUsersError) return { data: { users: null }, error: options.listUsersError };
        const page = params.page ?? 1;
        const requestedSize = params.perPage ?? 50;
        // A smaller page size lets tests exercise pagination without creating 1000+ users.
        const size = options.pageSize ? Math.min(options.pageSize, requestedSize) : requestedSize;
        const start = (page - 1) * size;
        const slice = users.slice(start, start + size);
        const lastPage = Math.max(1, Math.ceil(users.length / size));
        return {
          data: {
            users: slice,
            aud: 'authenticated',
            nextPage: page < lastPage ? page + 1 : null,
            lastPage,
            total: users.length,
          },
          error: null,
        };
      },
      async createUser(payload: Record<string, unknown>) {
        calls.createUser.push(payload);
        if (createError) {
          const error = createError;
          createError = undefined;
          if (options.raceUser) users.push(options.raceUser);
          return { data: { user: null }, error };
        }
        createdCount += 1;
        const user: FakeUser = { id: `created-user-${createdCount}`, email: String(payload.email) };
        users.push(user);
        if (options.triggerCreatesProfile !== false) {
          const metadata = (payload.user_metadata ?? {}) as { display_name?: string };
          profiles.set(user.id, { id: user.id, display_name: metadata.display_name ?? 'Learner' });
        }
        return { data: { user }, error: null };
      },
      async generateLink(payload: Record<string, unknown>) {
        calls.generateLink.push(payload);
        if (options.generateLinkError) return { data: { properties: null, user: null }, error: options.generateLinkError };
        const email = String(payload.email).toLowerCase();
        const target = users.find((user) => user.email.toLowerCase() === email);
        if (!target) {
          return { data: { properties: null, user: null }, error: { code: 'user_not_found', status: 404 } };
        }
        return {
          data: {
            properties: {
              action_link: `https://example.test/verify?token=hash-${target.id}`,
              email_otp: '123456',
              hashed_token: `hash-${target.id}`,
              redirect_to: '',
              verification_type: 'magiclink',
            },
            user: target,
          },
          error: null,
        };
      },
    },
  };

  const from = (table: string) => ({
    select(_columns: string) {
      return {
        eq(_column: string, value: string) {
          return {
            async maybeSingle() {
              const row = table === 'profiles' ? profiles.get(value) ?? null : null;
              return { data: row ? { ...row } : null, error: null };
            },
          };
        },
      };
    },
    async upsert(row: Record<string, unknown>, upsertOptions?: Record<string, unknown>) {
      calls.upsert.push({ row, options: upsertOptions });
      if (table === 'profiles') {
        const id = String(row.id);
        if (!profiles.has(id)) profiles.set(id, { id, display_name: String(row.display_name) });
      }
      return { data: null, error: null };
    },
  });

  const client = { auth, from } as unknown as SupabaseClient;
  return { client, users, profiles, calls };
}

interface FakeSupabaseOptions {
  /** Session user id returned by verifyOtp; a function maps token_hash → user id. Default `user-1`. */
  sessionUserId?: string | ((tokenHash: string) => string | null);
  /** OTP types that should fail with an error. */
  failTypes?: string[];
}

function createFakeSupabase(options: FakeSupabaseOptions = {}) {
  const calls: Array<{ type?: string; token_hash?: string }> = [];
  const auth = {
    async verifyOtp(params: { type?: string; token_hash?: string }) {
      calls.push({ ...params });
      const type = params.type ?? '';
      if (options.failTypes?.includes(type)) {
        return { data: { user: null, session: null }, error: { code: 'otp_expired', status: 403 } };
      }
      const tokenHash = params.token_hash ?? '';
      const userId =
        typeof options.sessionUserId === 'function'
          ? options.sessionUserId(tokenHash)
          : options.sessionUserId ?? 'user-1';
      if (!userId) return { data: { user: null, session: null }, error: { code: 'otp_expired', status: 403 } };
      return { data: { user: { id: userId }, session: { access_token: 'fake-access-token' } }, error: null };
    },
  };
  return { client: { auth } as unknown as SupabaseClient, calls };
}

function makeIdentity(overrides: Partial<FirebaseIdentity> = {}): FirebaseIdentity {
  return {
    uid: 'firebase-uid-1',
    email: 'ada@example.com',
    name: 'Ada Lovelace',
    picture: 'https://example.com/ada.png',
    emailVerified: true,
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* findUserByEmail / ensureSupabaseUser                                 */
/* ------------------------------------------------------------------ */

describe('findUserByEmail', () => {
  it('matches case-insensitively across pages', async () => {
    const fake = createFakeAdmin({
      pageSize: 2,
      users: [
        { id: 'u1', email: 'one@example.com' },
        { id: 'u2', email: 'two@example.com' },
        { id: 'u3', email: 'three@example.com' },
        { id: 'u4', email: 'Ada@Example.com' },
      ],
    });
    const found = await findUserByEmail(fake.client, '  ada@example.com ');
    expect(found?.id).toBe('u4');
    expect(fake.calls.listUsers.map((call) => call.page)).toEqual([1, 2]);
  });

  it('returns null when no user matches', async () => {
    const fake = createFakeAdmin({ users: [{ id: 'u1', email: 'one@example.com' }] });
    await expect(findUserByEmail(fake.client, 'missing@example.com')).resolves.toBeNull();
  });

  it('maps listUsers failures to internal_error', async () => {
    const fake = createFakeAdmin({ listUsersError: { code: 'unexpected_failure', status: 500 } });
    await expect(findUserByEmail(fake.client, 'ada@example.com')).rejects.toMatchObject({
      code: 'internal_error',
      status: 500,
    });
  });
});

describe('ensureSupabaseUser', () => {
  it('creates a confirmed Google user with metadata and writes the fallback profile row', async () => {
    const fake = createFakeAdmin({ triggerCreatesProfile: false });
    const result = await ensureSupabaseUser(fake.client, makeIdentity({ email: 'Ada@Example.com' }));

    expect(result).toEqual({ userId: 'created-user-1', created: true });
    expect(fake.calls.createUser).toHaveLength(1);
    expect(fake.calls.createUser[0]).toMatchObject({
      email: 'ada@example.com',
      email_confirm: true,
      user_metadata: {
        display_name: 'Ada Lovelace',
        full_name: 'Ada Lovelace',
        name: 'Ada Lovelace',
        picture: 'https://example.com/ada.png',
        avatar_url: 'https://example.com/ada.png',
        provider: 'google',
        email_verified: true,
      },
    });
    expect(fake.profiles.get('created-user-1')).toEqual({ id: 'created-user-1', display_name: 'Ada Lovelace' });
    expect(fake.calls.upsert).toHaveLength(1);
    expect(fake.calls.upsert[0]?.options).toMatchObject({ onConflict: 'id', ignoreDuplicates: true });
  });

  it('uses the trigger-created profile without an extra upsert when it is present', async () => {
    const fake = createFakeAdmin({ triggerCreatesProfile: true });
    const result = await ensureSupabaseUser(fake.client, makeIdentity());
    expect(result).toEqual({ userId: 'created-user-1', created: true });
    expect(fake.calls.upsert).toHaveLength(0);
    expect(fake.profiles.get('created-user-1')?.display_name).toBe('Ada Lovelace');
  });

  it('uses the email-local-part fallback name when Google sends no name', async () => {
    const fake = createFakeAdmin({ triggerCreatesProfile: true });
    await ensureSupabaseUser(fake.client, makeIdentity({ name: null, email: 'john.doe+tag@example.com' }));
    expect(fake.calls.createUser[0]).toMatchObject({
      user_metadata: { display_name: 'john doe tag', full_name: null, name: null },
    });
  });

  it('links an existing email/password user by email and never overwrites their profile', async () => {
    const fake = createFakeAdmin({
      users: [{ id: 'existing-1', email: 'Ada@Example.com' }],
      profiles: [{ id: 'existing-1', display_name: 'Ada From Signup' }],
    });
    const result = await ensureSupabaseUser(fake.client, makeIdentity({ email: 'ada@example.com' }));
    expect(result).toEqual({ userId: 'existing-1', created: false });
    expect(fake.calls.createUser).toHaveLength(0);
    expect(fake.calls.upsert).toHaveLength(0);
    expect(fake.profiles.get('existing-1')?.display_name).toBe('Ada From Signup');
  });

  it('creates the missing profile for an existing user without touching auth metadata', async () => {
    const fake = createFakeAdmin({ users: [{ id: 'existing-1', email: 'ada@example.com' }] });
    const result = await ensureSupabaseUser(fake.client, makeIdentity({ name: 'Google Ada' }));
    expect(result).toEqual({ userId: 'existing-1', created: false });
    expect(fake.calls.createUser).toHaveLength(0);
    expect(fake.calls.upsert).toHaveLength(1);
    expect(fake.profiles.get('existing-1')).toEqual({ id: 'existing-1', display_name: 'Google Ada' });
  });

  it('links the existing user when createUser races with an already-registered account', async () => {
    const fake = createFakeAdmin({
      createUserError: { code: 'email_exists', status: 422, message: 'A user with this email address has already been registered' },
      raceUser: { id: 'raced-1', email: 'ada@example.com' },
      profiles: [{ id: 'raced-1', display_name: 'Raced Ada' }],
    });
    const result = await ensureSupabaseUser(fake.client, makeIdentity());
    expect(result).toEqual({ userId: 'raced-1', created: false });
    expect(fake.calls.createUser).toHaveLength(1);
    expect(fake.profiles.get('raced-1')?.display_name).toBe('Raced Ada');
  });

  it('maps other createUser failures to internal_error', async () => {
    const fake = createFakeAdmin({ createUserError: { code: 'unexpected_failure', status: 500 } });
    await expect(ensureSupabaseUser(fake.client, makeIdentity())).rejects.toMatchObject({
      code: 'internal_error',
      status: 500,
    });
  });
});

/* ------------------------------------------------------------------ */
/* issueSupabaseCookieSession                                          */
/* ------------------------------------------------------------------ */

describe('issueSupabaseCookieSession', () => {
  it('mints a magic-link token hash and exchanges it for a cookie session without email', async () => {
    const admin = createFakeAdmin({
      users: [{ id: 'user-1', email: 'ada@example.com' }],
      profiles: [{ id: 'user-1', display_name: 'Ada' }],
    });
    const supabase = createFakeSupabase({ sessionUserId: 'user-1' });

    const result = await issueSupabaseCookieSession(admin.client, supabase.client, 'Ada@Example.com ', 'user-1');

    expect(result).toEqual({ userId: 'user-1' });
    expect(admin.calls.generateLink).toEqual([{ type: 'magiclink', email: 'ada@example.com' }]);
    expect(supabase.calls).toEqual([{ type: 'magiclink', token_hash: 'hash-user-1' }]);
  });

  it('falls back to the email token-hash type when the magiclink type is rejected', async () => {
    const admin = createFakeAdmin({ users: [{ id: 'user-1', email: 'ada@example.com' }] });
    const supabase = createFakeSupabase({ sessionUserId: 'user-1', failTypes: ['magiclink'] });

    await expect(
      issueSupabaseCookieSession(admin.client, supabase.client, 'ada@example.com', 'user-1'),
    ).resolves.toEqual({ userId: 'user-1' });
    expect(supabase.calls).toEqual([
      { type: 'magiclink', token_hash: 'hash-user-1' },
      { type: 'email', token_hash: 'hash-user-1' },
    ]);
  });

  it('fails with internal_error when the session belongs to another user', async () => {
    const admin = createFakeAdmin({ users: [{ id: 'user-1', email: 'ada@example.com' }] });
    const supabase = createFakeSupabase({ sessionUserId: 'someone-else' });
    await expect(
      issueSupabaseCookieSession(admin.client, supabase.client, 'ada@example.com', 'user-1'),
    ).rejects.toMatchObject({ code: 'internal_error', status: 500 });
  });

  it('fails with internal_error when verifyOtp never returns a session', async () => {
    const admin = createFakeAdmin({ users: [{ id: 'user-1', email: 'ada@example.com' }] });
    const supabase = createFakeSupabase({ failTypes: ['magiclink', 'email'] });
    await expect(
      issueSupabaseCookieSession(admin.client, supabase.client, 'ada@example.com', 'user-1'),
    ).rejects.toMatchObject({ code: 'internal_error', status: 500 });
  });

  it('fails with internal_error when generateLink fails', async () => {
    const admin = createFakeAdmin({
      users: [{ id: 'user-1', email: 'ada@example.com' }],
      generateLinkError: { code: 'user_not_found', status: 404 },
    });
    const supabase = createFakeSupabase({ sessionUserId: 'user-1' });
    await expect(
      issueSupabaseCookieSession(admin.client, supabase.client, 'ada@example.com', 'user-1'),
    ).rejects.toMatchObject({ code: 'internal_error', status: 500 });
    expect(supabase.calls).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ */
/* signInWithGoogleIdToken orchestration                                */
/* ------------------------------------------------------------------ */

describe('signInWithGoogleIdToken', () => {
  it('verifies, creates the user and issues a session for the same user', async () => {
    const admin = createFakeAdmin({ profiles: [] });
    const supabase = createFakeSupabase({ sessionUserId: (hash) => hash.replace('hash-', '') });
    const seen: string[] = [];

    const result = await signInWithGoogleIdToken('fake-id-token-value', {
      verify: async (token) => {
        seen.push(token);
        return makeIdentity();
      },
      admin: admin.client,
      supabase: supabase.client,
    });

    expect(seen).toEqual(['fake-id-token-value']);
    expect(result).toMatchObject({ userId: 'created-user-1', created: true });
    expect(result.identity.email).toBe('ada@example.com');
    expect(admin.calls.generateLink).toEqual([{ type: 'magiclink', email: 'ada@example.com' }]);
    expect(supabase.calls).toEqual([{ type: 'magiclink', token_hash: 'hash-created-user-1' }]);
  });

  it('issues a session for an existing linked user without creating anything', async () => {
    const admin = createFakeAdmin({
      users: [{ id: 'existing-1', email: 'ada@example.com' }],
      profiles: [{ id: 'existing-1', display_name: 'Existing Ada' }],
    });
    const supabase = createFakeSupabase({ sessionUserId: (hash) => hash.replace('hash-', '') });

    const result = await signInWithGoogleIdToken('fake-id-token-value', {
      verify: async () => makeIdentity(),
      admin: admin.client,
      supabase: supabase.client,
    });

    expect(result).toMatchObject({ userId: 'existing-1', created: false });
    expect(admin.calls.createUser).toHaveLength(0);
    expect(admin.calls.upsert).toHaveLength(0);
    expect(supabase.calls).toEqual([{ type: 'magiclink', token_hash: 'hash-existing-1' }]);
  });

  it('propagates an unverified-token error without touching Supabase', async () => {
    const admin = createFakeAdmin();
    const supabase = createFakeSupabase();
    await expect(
      signInWithGoogleIdToken('bad-token', {
        verify: async () => {
          throw new FirebaseTokenError();
        },
        admin: admin.client,
        supabase: supabase.client,
      }),
    ).rejects.toBeInstanceOf(FirebaseTokenError);
    expect(admin.calls.listUsers).toHaveLength(0);
    expect(admin.calls.createUser).toHaveLength(0);
    expect(admin.calls.generateLink).toHaveLength(0);
    expect(supabase.calls).toHaveLength(0);
  });
});
