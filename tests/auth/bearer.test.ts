// Pure unit tests for bearer-header parsing, Supabase bearer client construction and
// server-side bearer verification (in-memory fakes, no network).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { AppError } from '@/lib/domain/errors';
import { resetEnvCache } from '@/lib/env';

const createClientMock = vi.hoisted(() => vi.fn());

vi.mock('@supabase/supabase-js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@supabase/supabase-js')>();
  return { ...actual, createClient: createClientMock };
});

import { createBearerSupabase, readBearerHeader, resolveBearerSession } from '@/lib/auth/bearer';

/* ------------------------------------------------------------------ */
/* Env + fakes                                                          */
/* ------------------------------------------------------------------ */

const ENV_KEYS = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY'] as const;
let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://test.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'test-anon-key';
  resetEnvCache();
  createClientMock.mockReset();
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  resetEnvCache();
  vi.restoreAllMocks();
});

function makeUser(id = 'user-1', email = 'ada@example.com'): User {
  return { id, email } as unknown as User;
}

type GetUserResult = { data: { user: User | null }; error: unknown };

function fakeBearerClient(getUser: (token?: string) => Promise<GetUserResult> | GetUserResult) {
  const calls: Array<string | undefined> = [];
  const client = {
    auth: {
      async getUser(token?: string) {
        calls.push(token);
        return getUser(token);
      },
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

async function catchAppError(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('Expected promise to reject with AppError.');
}

/* ------------------------------------------------------------------ */
/* readBearerHeader                                                     */
/* ------------------------------------------------------------------ */

describe('readBearerHeader', () => {
  it('returns none for absent, empty or non-Bearer headers', () => {
    expect(readBearerHeader(undefined)).toEqual({ kind: 'none' });
    expect(readBearerHeader(null)).toEqual({ kind: 'none' });
    expect(readBearerHeader('')).toEqual({ kind: 'none' });
    expect(readBearerHeader('   ')).toEqual({ kind: 'none' });
    expect(readBearerHeader('Basic dXNlcjpwYXNz')).toEqual({ kind: 'none' });
    expect(readBearerHeader('Token abc.def')).toEqual({ kind: 'none' });
    expect(readBearerHeader('Bearerabc')).toEqual({ kind: 'none' });
  });

  it('parses the Bearer scheme case-insensitively and trims surrounding whitespace', () => {
    expect(readBearerHeader('Bearer abc')).toEqual({ kind: 'bearer', token: 'abc' });
    expect(readBearerHeader('bearer abc')).toEqual({ kind: 'bearer', token: 'abc' });
    expect(readBearerHeader('BEARER abc')).toEqual({ kind: 'bearer', token: 'abc' });
    expect(readBearerHeader('Bearer   abc')).toEqual({ kind: 'bearer', token: 'abc' });
    expect(readBearerHeader('Bearer abc   ')).toEqual({ kind: 'bearer', token: 'abc' });
    expect(readBearerHeader('  Bearer   abc  ')).toEqual({ kind: 'bearer', token: 'abc' });
    expect(readBearerHeader('Bearer\tabc')).toEqual({ kind: 'bearer', token: 'abc' });
  });

  it('returns an empty token for Bearer with no token so auth rejects with 401', () => {
    expect(readBearerHeader('Bearer')).toEqual({ kind: 'bearer', token: '' });
    expect(readBearerHeader('Bearer ')).toEqual({ kind: 'bearer', token: '' });
    expect(readBearerHeader('bearer    ')).toEqual({ kind: 'bearer', token: '' });
    expect(readBearerHeader('  Bearer  ')).toEqual({ kind: 'bearer', token: '' });
  });

  it('passes tokens with inner whitespace and long tokens through without crashing', () => {
    expect(readBearerHeader('Bearer abc def')).toEqual({ kind: 'bearer', token: 'abc def' });
    expect(readBearerHeader('Bearer a b  c')).toEqual({ kind: 'bearer', token: 'a b  c' });

    const longToken = 'x'.repeat(4096);
    expect(readBearerHeader(`Bearer ${longToken}`)).toEqual({ kind: 'bearer', token: longToken });
  });
});

/* ------------------------------------------------------------------ */
/* createBearerSupabase                                                 */
/* ------------------------------------------------------------------ */

describe('createBearerSupabase', () => {
  it('builds an anon-key client with the Authorization header and no session persistence', () => {
    const fakeClient = { auth: {} } as unknown as SupabaseClient;
    createClientMock.mockReturnValue(fakeClient);

    const client = createBearerSupabase('token-123');

    expect(client).toBe(fakeClient);
    expect(createClientMock).toHaveBeenCalledTimes(1);
    expect(createClientMock).toHaveBeenCalledWith('https://test.supabase.co', 'test-anon-key', {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      global: {
        headers: { Authorization: 'Bearer token-123' },
      },
    });
  });
});

/* ------------------------------------------------------------------ */
/* resolveBearerSession                                                 */
/* ------------------------------------------------------------------ */

describe('resolveBearerSession', () => {
  it('verifies the token with auth.getUser(token) and returns the same client and user', async () => {
    const user = makeUser();
    const fake = fakeBearerClient(async () => ({ data: { user }, error: null }));
    const factory = vi.fn(() => fake.client);

    const result = await resolveBearerSession('access-token', { clientFactory: factory });

    expect(factory).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledWith('access-token');
    expect(fake.calls).toEqual(['access-token']);
    expect(result.supabase).toBe(fake.client);
    expect(result.user).toBe(user);
  });

  it('maps a Supabase auth error to 401 unauthorized without leaking the token', async () => {
    const token = 'super-secret-token-value';
    const fake = fakeBearerClient(async () => ({
      data: { user: null },
      error: { message: 'invalid JWT' },
    }));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    const error = await catchAppError(
      resolveBearerSession(token, { clientFactory: () => fake.client }),
    );

    expect(error.code).toBe('unauthorized');
    expect(error.status).toBe(401);
    expect(error.retryable).toBe(false);
    expect(error.message).not.toContain(token);
    expect(errorLog).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it('maps a null user even without an error to 401 unauthorized', async () => {
    const fake = fakeBearerClient(async () => ({ data: { user: null }, error: null }));
    const error = await catchAppError(
      resolveBearerSession('access-token', { clientFactory: () => fake.client }),
    );
    expect(error.code).toBe('unauthorized');
    expect(error.status).toBe(401);
  });

  it('maps a thrown getUser failure to 401 unauthorized', async () => {
    const fake = fakeBearerClient(async () => {
      throw new Error('network down');
    });
    const error = await catchAppError(
      resolveBearerSession('access-token', { clientFactory: () => fake.client }),
    );
    expect(error.code).toBe('unauthorized');
    expect(error.status).toBe(401);
  });

  it('rejects empty and whitespace-only tokens before creating a client', async () => {
    for (const token of ['', ' ', '\t\n ']) {
      const factory = vi.fn(() => fakeBearerClient(async () => ({ data: { user: null }, error: null })).client);
      const error = await catchAppError(resolveBearerSession(token, { clientFactory: factory }));
      expect(error.code).toBe('unauthorized');
      expect(error.status).toBe(401);
      expect(factory).not.toHaveBeenCalled();
    }
  });

  it('passes tokens with inner whitespace through to client and verification as-is', async () => {
    const fake = fakeBearerClient(async () => ({
      data: { user: null },
      error: { message: 'invalid JWT' },
    }));
    const factory = vi.fn(() => fake.client);

    const error = await catchAppError(
      resolveBearerSession('abc def', { clientFactory: factory }),
    );

    expect(error.code).toBe('unauthorized');
    expect(factory).toHaveBeenCalledWith('abc def');
    expect(fake.calls).toEqual(['abc def']);
  });
});
