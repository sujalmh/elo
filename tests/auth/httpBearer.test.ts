// Integration tests for bearer-token auth in `withRoute` alongside untouched cookie auth.
// Supabase clients and membership queries are in-memory fakes; no network calls.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { resetEnvCache } from '@/lib/env';

interface TokenUser {
  id: string;
  email?: string;
}

const authState = vi.hoisted(() => {
  const validTokens = new Map<string, TokenUser>();
  const createdClients: unknown[] = [];
  const createClientCalls: Array<{ url: string; key: string; options: unknown }> = [];
  const getUserCalls: Array<{ token?: string; clientToken?: string }> = [];

  const createClient = (
    url: string,
    key: string,
    options?: { global?: { headers?: Record<string, string> } },
  ) => {
    createClientCalls.push({ url, key, options });
    const authHeader = options?.global?.headers?.Authorization;
    const clientToken =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7)
        : undefined;
    const client = {
      auth: {
        async getUser(token?: string) {
          getUserCalls.push({ token, clientToken });
          const user = token !== undefined ? validTokens.get(token) : undefined;
          if (!user) return { data: { user: null }, error: { message: 'invalid JWT' } };
          return { data: { user }, error: null };
        },
      },
    };
    createdClients.push(client);
    return client;
  };

  return { validTokens, createdClients, createClientCalls, getUserCalls, createClient };
});

const mocks = vi.hoisted(() => ({
  createServerSupabase: vi.fn(),
  createAdminClient: vi.fn(),
}));

vi.mock('@supabase/supabase-js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@supabase/supabase-js')>();
  return { ...actual, createClient: authState.createClient };
});

vi.mock('@/lib/supabase/server', () => ({
  createServerSupabase: mocks.createServerSupabase,
}));

vi.mock('@/lib/supabase/admin', () => ({
  createAdminClient: mocks.createAdminClient,
}));

import {
  json,
  withRoute,
  type PublicRouteContext,
  type UserRouteContext,
} from '@/lib/http';

/* ------------------------------------------------------------------ */
/* Env + fakes                                                          */
/* ------------------------------------------------------------------ */

const ENV_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_APP_URL',
] as const;
let savedEnv: Record<string, string | undefined> = {};

beforeEach(() => {
  savedEnv = {};
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://project.supabase.co';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key';
  process.env.NEXT_PUBLIC_APP_URL = 'https://elo.test';
  resetEnvCache();

  authState.validTokens.clear();
  authState.createdClients.length = 0;
  authState.createClientCalls.length = 0;
  authState.getUserCalls.length = 0;

  mocks.createServerSupabase.mockReset();
  mocks.createAdminClient.mockReset();
  mocks.createAdminClient.mockImplementation(() => createFakeAdmin({}).client);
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

function makeUser(id: string, email: string): User {
  return { id, email } as unknown as User;
}

function createFakeCookieClient(user: User | null) {
  let getUserCalls = 0;
  const client = {
    auth: {
      async getUser() {
        getUserCalls += 1;
        if (!user) return { data: { user: null }, error: { message: 'no session' } };
        return { data: { user }, error: null };
      },
    },
  } as unknown as SupabaseClient;
  return { client, getUserCalls: () => getUserCalls };
}

function useCookieSession(user: User | null) {
  const cookie = createFakeCookieClient(user);
  mocks.createServerSupabase.mockImplementation(async () => cookie.client);
  return cookie;
}

interface MembershipRow {
  crew_id: string;
  role: string;
}

type FakeQuery = {
  select(columns: string): FakeQuery;
  eq(column: string, value: unknown): FakeQuery;
  maybeSingle(): Promise<{ data: unknown; error: null }>;
};

function createFakeAdmin(memberships: Record<string, MembershipRow>) {
  const calls: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  const client = {
    from(table: string) {
      const filters: Array<[string, unknown]> = [];
      const query: FakeQuery = {
        select(_columns: string) {
          return query;
        },
        eq(column: string, value: unknown) {
          filters.push([column, value]);
          return query;
        },
        async maybeSingle() {
          calls.push({ table, filters: [...filters] });
          if (table !== 'crew_members') return { data: null, error: null };
          const userFilter = filters.find(([column]) => column === 'user_id');
          const activeFilter = filters.find(([column]) => column === 'active');
          if (!userFilter || activeFilter?.[1] !== true) return { data: null, error: null };
          return { data: memberships[String(userFilter[1])] ?? null, error: null };
        },
      };
      return query;
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

function useAdmin(memberships: Record<string, MembershipRow> = {}) {
  const admin = createFakeAdmin(memberships);
  mocks.createAdminClient.mockImplementation(() => admin.client);
  return admin;
}

function makeRequest(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): NextRequest {
  return new NextRequest(`https://elo.test${path}`, {
    method: init.method ?? 'POST',
    headers: init.headers,
    ...(init.body !== undefined ? { body: init.body } : {}),
  });
}

/* ------------------------------------------------------------------ */
/* Bearer flow                                                          */
/* ------------------------------------------------------------------ */

describe('withRoute bearer authentication', () => {
  it('accepts a valid bearer token on a cross-origin POST, skipping the Origin check', async () => {
    const bearerUser = makeUser('bearer-1', 'bearer@example.com');
    authState.validTokens.set('good-token', bearerUser);
    useAdmin({ 'bearer-1': { crew_id: 'crew-1', role: 'member' } });
    const cookie = useCookieSession(makeUser('cookie-1', 'cookie@example.com'));

    const written: Array<Record<string, unknown>> = [];
    const handler = vi.fn(async (ctx: UserRouteContext) => {
      const viaGetter = await ctx.getSupabase();
      written.push({ userId: ctx.user.id });
      return json({
        userId: ctx.user.id,
        supabaseIsCookie: viaGetter === cookie.client,
        getterMatchesCtx: viaGetter === ctx.supabase,
        getterMemoized: ctx.getSupabase() === ctx.getSupabase(),
      });
    });
    const route = withRoute({ auth: 'user' }, handler);

    const response = await route(
      makeRequest('/api/proofs', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Authorization: 'Bearer good-token',
        },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      userId: 'bearer-1',
      supabaseIsCookie: false,
      getterMatchesCtx: true,
      getterMemoized: true,
    });
    expect(written).toEqual([{ userId: 'bearer-1' }]);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();
    expect(authState.createdClients).toHaveLength(1);
    expect(authState.createClientCalls).toHaveLength(1);
    expect(authState.createClientCalls[0]).toEqual({
      url: 'https://project.supabase.co',
      key: 'anon-key',
      options: {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
          detectSessionInUrl: false,
        },
        global: { headers: { Authorization: 'Bearer good-token' } },
      },
    });
    expect(authState.getUserCalls).toEqual([{ token: 'good-token', clientToken: 'good-token' }]);
  });

  it('still rejects a cross-origin cookie POST with 403', async () => {
    useCookieSession(makeUser('cookie-1', 'cookie@example.com'));
    const handler = vi.fn(async () => json({ ok: true }));
    const route = withRoute({ auth: 'user' }, handler);

    const response = await route(
      makeRequest('/api/proofs', {
        method: 'POST',
        headers: { Origin: 'https://evil.example', Cookie: 'sb-access-token=whatever' },
      }),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: 'forbidden', message: 'This request came from an unexpected origin.' },
    });
    expect(handler).not.toHaveBeenCalled();
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();
  });

  it('returns 401 (not 403) for an invalid bearer on a cross-origin POST without calling the handler', async () => {
    const cookie = useCookieSession(makeUser('cookie-1', 'cookie@example.com'));
    const invalidToken = 'not-a-real-token';
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const handler = vi.fn(async () => json({ ok: true }));
    const route = withRoute({ auth: 'user' }, handler);

    const response = await route(
      makeRequest('/api/proofs', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Authorization: `Bearer ${invalidToken}`,
        },
      }),
    );

    expect(response.status).toBe(401);
    const body = (await response.json()) as {
      error: { code: string; message: string; requestId?: string; retryable?: boolean };
    };
    expect(body.error.code).toBe('unauthorized');
    expect(body.error.message).toBe('Please sign in to continue.');
    expect(body.error.requestId).toBeTruthy();
    expect(body.error.retryable).toBeUndefined();
    expect(JSON.stringify(body)).not.toContain(invalidToken);
    expect(consoleError).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();
    expect(cookie.getUserCalls()).toBe(0);
    expect(authState.getUserCalls).toEqual([
      { token: invalidToken, clientToken: invalidToken },
    ]);
  });

  it('rejects an empty Bearer token with 401 before creating a Supabase client', async () => {
    useCookieSession(makeUser('cookie-1', 'cookie@example.com'));
    const handler = vi.fn(async () => json({ ok: true }));
    const route = withRoute({ auth: 'user' }, handler);

    const response = await route(
      makeRequest('/api/proofs', {
        method: 'POST',
        headers: { Origin: 'https://evil.example', Authorization: 'Bearer' },
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: 'unauthorized' } });
    expect(handler).not.toHaveBeenCalled();
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();
    expect(authState.createClientCalls).toHaveLength(0);
    expect(authState.getUserCalls).toHaveLength(0);
  });

  it('does not fall back to a valid cookie session when the bearer token is invalid', async () => {
    const cookie = useCookieSession(makeUser('cookie-1', 'cookie@example.com'));
    useAdmin({ 'cookie-1': { crew_id: 'crew-1', role: 'admin' } });
    const handler = vi.fn(async () => json({ ok: true }));
    const route = withRoute({ auth: 'user' }, handler);

    const response = await route(
      makeRequest('/api/profile', {
        method: 'POST',
        headers: {
          Origin: 'https://elo.test',
          Authorization: 'Bearer bad-token',
          Cookie: 'sb-project-auth-token=valid-cookie-session',
        },
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: 'unauthorized' } });
    expect(handler).not.toHaveBeenCalled();
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();
    expect(cookie.getUserCalls()).toBe(0);
    expect(authState.getUserCalls).toEqual([{ token: 'bad-token', clientToken: 'bad-token' }]);
  });

  it('resolves the bearer user and active membership for auth user with the same ctx as cookie auth', async () => {
    const bearerUser = makeUser('bearer-1', 'bearer@example.com');
    const cookieUser = makeUser('cookie-1', 'cookie@example.com');
    authState.validTokens.set('good-token', bearerUser);
    useAdmin({
      'bearer-1': { crew_id: 'crew-9', role: 'member' },
      'cookie-1': { crew_id: 'crew-9', role: 'member' },
    });
    const cookie = useCookieSession(cookieUser);

    const makeRoute = () =>
      withRoute({ auth: 'user' }, async (ctx) =>
        json({
          auth: ctx.auth,
          userId: ctx.user.id,
          membership: ctx.membership,
          crewId: ctx.crewId,
          supabaseIsCookie: ctx.supabase === cookie.client,
        }),
      );
    const route = makeRoute();

    const bearerResponse = await route(
      makeRequest('/api/profile', {
        method: 'GET',
        headers: { Authorization: 'Bearer good-token' },
      }),
    );
    expect(bearerResponse.status).toBe(200);
    const bearerBody = (await bearerResponse.json()) as Record<string, unknown>;
    expect(bearerBody).toEqual({
      auth: 'user',
      userId: 'bearer-1',
      membership: { crewId: 'crew-9', role: 'member' },
      crewId: 'crew-9',
      supabaseIsCookie: false,
    });

    const cookieResponse = await route(
      makeRequest('/api/profile', {
        method: 'GET',
        headers: { Cookie: 'sb-project-auth-token=valid-cookie-session' },
      }),
    );
    expect(cookieResponse.status).toBe(200);
    const cookieBody = (await cookieResponse.json()) as Record<string, unknown>;
    expect(cookieBody).toEqual({
      auth: 'user',
      userId: 'cookie-1',
      membership: { crewId: 'crew-9', role: 'member' },
      crewId: 'crew-9',
      supabaseIsCookie: true,
    });
    expect(cookieBody.auth).toBe(bearerBody.auth);
    expect(cookieBody.membership).toEqual(bearerBody.membership);
    expect(cookieBody.crewId).toBe(bearerBody.crewId);
  });

  it('resolves the bearer user and admin membership for auth crew with the same ctx as cookie auth', async () => {
    const bearerUser = makeUser('bearer-1', 'bearer@example.com');
    const cookieUser = makeUser('cookie-1', 'cookie@example.com');
    authState.validTokens.set('good-token', bearerUser);
    const admin = useAdmin({
      'bearer-1': { crew_id: 'crew-9', role: 'admin' },
      'cookie-1': { crew_id: 'crew-9', role: 'admin' },
    });
    const cookie = useCookieSession(cookieUser);

    const route = withRoute({ auth: 'crew' }, async (ctx) =>
      json({
        auth: ctx.auth,
        userId: ctx.user.id,
        membership: ctx.membership,
        crewId: ctx.crewId,
        role: ctx.role,
        adminIsServiceClient: ctx.admin === admin.client,
        getAdminIsServiceClient: ctx.getAdmin() === admin.client,
        supabaseIsCookie: ctx.supabase === cookie.client,
      }),
    );

    const bearerResponse = await route(
      makeRequest('/api/crew/overview', {
        method: 'GET',
        headers: { Authorization: 'Bearer good-token' },
      }),
    );
    expect(bearerResponse.status).toBe(200);
    const bearerBody = (await bearerResponse.json()) as Record<string, unknown>;
    expect(bearerBody).toEqual({
      auth: 'crew',
      userId: 'bearer-1',
      membership: { crewId: 'crew-9', role: 'admin' },
      crewId: 'crew-9',
      role: 'admin',
      adminIsServiceClient: true,
      getAdminIsServiceClient: true,
      supabaseIsCookie: false,
    });

    const cookieResponse = await route(
      makeRequest('/api/crew/overview', {
        method: 'GET',
        headers: { Cookie: 'sb-project-auth-token=valid-cookie-session' },
      }),
    );
    expect(cookieResponse.status).toBe(200);
    const cookieBody = (await cookieResponse.json()) as Record<string, unknown>;
    expect(cookieBody).toEqual({
      auth: 'crew',
      userId: 'cookie-1',
      membership: { crewId: 'crew-9', role: 'admin' },
      crewId: 'crew-9',
      role: 'admin',
      adminIsServiceClient: true,
      getAdminIsServiceClient: true,
      supabaseIsCookie: true,
    });
    for (const key of ['auth', 'membership', 'crewId', 'role'] as const) {
      expect(cookieBody[key]).toEqual(bearerBody[key]);
    }
  });

  it('enforces the admin auth level for bearer users with the existing membership rules', async () => {
    const bearerUser = makeUser('bearer-1', 'bearer@example.com');
    authState.validTokens.set('good-token', bearerUser);
    const memberAdmin = useAdmin({ 'bearer-1': { crew_id: 'crew-9', role: 'member' } });

    const handler = vi.fn(async () => json({ ok: true }));
    const route = withRoute({ auth: 'admin' }, handler);

    const forbidden = await route(
      makeRequest('/api/crew/admin-only', {
        method: 'POST',
        headers: { Authorization: 'Bearer good-token' },
      }),
    );
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({
      error: { code: 'forbidden', message: 'Only the Crew admin can do that.' },
    });
    expect(handler).not.toHaveBeenCalled();
    expect(memberAdmin.calls).toHaveLength(1);

    const adminAdmin = useAdmin({ 'bearer-1': { crew_id: 'crew-9', role: 'admin' } });
    const allowed = await route(
      makeRequest('/api/crew/admin-only', {
        method: 'POST',
        headers: { Authorization: 'Bearer good-token' },
      }),
    );
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({ ok: true });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(adminAdmin.calls).toHaveLength(1);
    expect(authState.createdClients).toHaveLength(2);
  });

  it('also enforces membership failures for bearer users (not in crew → 403)', async () => {
    authState.validTokens.set('good-token', makeUser('bearer-1', 'bearer@example.com'));
    useAdmin({});
    const handler = vi.fn(async () => json({ ok: true }));
    const route = withRoute({ auth: 'crew' }, handler);

    const response = await route(
      makeRequest('/api/crew/overview', {
        method: 'GET',
        headers: { Authorization: 'Bearer good-token' },
      }),
    );

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: 'not_in_crew', message: 'Join or create a Crew to continue.' },
    });
    expect(handler).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------------------ */
/* Cookie flow + non-Bearer fallback + public routes                    */
/* ------------------------------------------------------------------ */

describe('withRoute cookie and public flows', () => {
  it('keeps cookie auth using the cookie-scoped client and same-origin check', async () => {
    const cookieUser = makeUser('cookie-1', 'cookie@example.com');
    const cookie = useCookieSession(cookieUser);
    useAdmin({ 'cookie-1': { crew_id: 'crew-2', role: 'member' } });

    const handler = vi.fn(async (ctx: UserRouteContext) => {
      const viaGetter = await ctx.getSupabase();
      return json({
        userId: ctx.user.id,
        supabaseIsCookie: ctx.supabase === cookie.client,
        viaGetterIsCookie: viaGetter === cookie.client,
        getterMemoized: ctx.getSupabase() === ctx.getSupabase(),
        membership: ctx.membership,
        crewId: ctx.crewId,
      });
    });
    const route = withRoute({ auth: 'user' }, handler);

    const response = await route(
      makeRequest('/api/profile', {
        method: 'POST',
        headers: {
          Origin: 'https://elo.test',
          Cookie: 'sb-project-auth-token=valid-cookie-session',
        },
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      userId: 'cookie-1',
      supabaseIsCookie: true,
      viaGetterIsCookie: true,
      getterMemoized: true,
      membership: { crewId: 'crew-2', role: 'member' },
      crewId: 'crew-2',
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mocks.createServerSupabase).toHaveBeenCalledTimes(1);
    expect(cookie.getUserCalls()).toBe(1);
    expect(authState.createClientCalls).toHaveLength(0);
    expect(authState.getUserCalls).toHaveLength(0);
  });

  it('returns 401 when a cookie route has no signed-in session', async () => {
    useCookieSession(null);
    const handler = vi.fn(async () => json({ ok: true }));
    const route = withRoute({ auth: 'user' }, handler);

    const response = await route(
      makeRequest('/api/profile', {
        method: 'GET',
        headers: { Cookie: 'sb-project-auth-token=stale' },
      }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: { code: 'unauthorized' } });
    expect(handler).not.toHaveBeenCalled();
    expect(mocks.createServerSupabase).toHaveBeenCalledTimes(1);
  });

  it('treats a non-Bearer Authorization scheme as cookie auth (same-origin check applies)', async () => {
    const cookieUser = makeUser('cookie-1', 'cookie@example.com');
    const cookie = useCookieSession(cookieUser);
    useAdmin({ 'cookie-1': { crew_id: 'crew-2', role: 'member' } });

    const handler = vi.fn(async (ctx: UserRouteContext) =>
      json({
        userId: ctx.user.id,
        supabaseIsCookie: ctx.supabase === cookie.client,
        viaGetterIsCookie: (await ctx.getSupabase()) === cookie.client,
      }),
    );
    const route = withRoute({ auth: 'user' }, handler);

    const crossOrigin = await route(
      makeRequest('/api/profile', {
        method: 'POST',
        headers: {
          Origin: 'https://evil.example',
          Authorization: 'Basic dXNlcjpwYXNz',
        },
      }),
    );
    expect(crossOrigin.status).toBe(403);
    expect(await crossOrigin.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(handler).not.toHaveBeenCalled();
    expect(mocks.createServerSupabase).not.toHaveBeenCalled();

    const sameOrigin = await route(
      makeRequest('/api/profile', {
        method: 'POST',
        headers: {
          Origin: 'https://elo.test',
          Authorization: 'Basic dXNlcjpwYXNz',
          Cookie: 'sb-project-auth-token=valid-cookie-session',
        },
      }),
    );
    expect(sameOrigin.status).toBe(200);
    expect(await sameOrigin.json()).toEqual({
      userId: 'cookie-1',
      supabaseIsCookie: true,
      viaGetterIsCookie: true,
    });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(authState.createClientCalls).toHaveLength(0);
    expect(authState.getUserCalls).toHaveLength(0);
    expect(cookie.getUserCalls()).toBe(1);
  });

  it('keeps public routes on the cookie-scoped getSupabase and same-origin check', async () => {
    const cookie = useCookieSession(makeUser('cookie-1', 'cookie@example.com'));
    authState.validTokens.set('good-token', makeUser('bearer-1', 'bearer@example.com'));
    useAdmin({});

    const handler = vi.fn(async (ctx: PublicRouteContext) =>
      json({
        user: ctx.user,
        membership: ctx.membership,
        crewId: ctx.crewId,
        gotCookie: (await ctx.getSupabase()) === cookie.client,
      }),
    );
    const route = withRoute({ auth: 'public' }, handler);

    const crossOrigin = await route(
      makeRequest('/api/auth/logout', {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
      }),
    );
    expect(crossOrigin.status).toBe(403);
    expect(await crossOrigin.json()).toMatchObject({ error: { code: 'forbidden' } });
    expect(handler).not.toHaveBeenCalled();

    const sameOrigin = await route(
      makeRequest('/api/auth/logout', {
        method: 'POST',
        headers: {
          Origin: 'https://elo.test',
          Authorization: 'Bearer good-token',
          Cookie: 'sb-project-auth-token=valid-cookie-session',
        },
      }),
    );
    expect(sameOrigin.status).toBe(200);
    const body = (await sameOrigin.json()) as Record<string, unknown>;
    expect(body.user).toBeNull();
    expect(body.membership).toBeNull();
    expect(body.crewId).toBeNull();
    expect(body.gotCookie).toBe(true);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(mocks.createServerSupabase).toHaveBeenCalledTimes(1);
    expect(authState.createClientCalls).toHaveLength(0);
    expect(authState.getUserCalls).toHaveLength(0);
  });
});
