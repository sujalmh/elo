// Server-only HTTP plumbing for Next.js Route Handlers. Never import from client components.
//
// `withRoute({ auth }, handler)` is the default way to write an API route:
//   - rejects cross-site cookie-authenticated mutations (Origin / Sec-Fetch-Site check; skipped
//     when the request carries an `Authorization: Bearer ...` header),
//   - resolves the session (cookie, or server-verified Supabase bearer token) and enforces the
//     auth level (`public` | `user` | `crew` | `admin`),
//   - parses JSON body and dynamic route params with zod + the shared validation error shape,
//   - exposes the service-role client only after authorization has passed,
//   - maps any thrown `AppError` / unknown error to `{ error: { code, message, requestId? } }`.
//
// Responses use `json()` so authenticated payloads carry `Cache-Control: no-store`.

import { NextResponse, type NextRequest } from 'next/server';
import type { z } from 'zod';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { ApiErrorBody, CrewRole } from '@/lib/contracts';
import { AppError, toApiErrorBody } from '@/lib/domain/errors';
import { getEnv } from '@/lib/env';
import { readBearerHeader, resolveBearerSession, type BearerSession } from '@/lib/auth/bearer';
import {
  getActiveMembership,
  requireActiveCrew,
  requireCrewAdmin,
  requireUser,
  type ActiveCrewMembership,
  type ActiveMembership,
} from '@/lib/authz';
import { createAdminClient } from '@/lib/supabase/admin';
import { createServerSupabase } from '@/lib/supabase/server';

/* ------------------------------------------------------------------ */
/* Responses + errors                                                   */
/* ------------------------------------------------------------------ */

export function newRequestId(): string {
  return crypto.randomUUID();
}

/** JSON response with `Cache-Control: no-store` unless the caller sets its own cache header. */
export function json<T>(data: T, init: ResponseInit = {}): NextResponse<T> {
  const headers = new Headers(init.headers);
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
  return NextResponse.json(data, { ...init, headers });
}

function logUnhandled(error: unknown, requestId: string, route?: string): void {
  const name = error instanceof Error ? error.name : typeof error;
  // Log the error class/message only; request bodies, transcripts and secrets never belong here.
  console.error('[api] unhandled error', {
    requestId,
    route,
    name,
    message: error instanceof Error ? error.message : String(error),
  });
}

/** Map any thrown value to the shared error envelope. Adds `Retry-After` on 429. */
export function errorJson(error: unknown, requestId: string = newRequestId()): NextResponse<ApiErrorBody> {
  const { status, body } = toApiErrorBody(error, requestId);
  if (status >= 500 && !(error instanceof AppError)) {
    logUnhandled(error, requestId);
  }
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (status === 429) headers.set('Retry-After', '60');
  return NextResponse.json(body, { status, headers });
}

/* ------------------------------------------------------------------ */
/* Input parsing                                                        */
/* ------------------------------------------------------------------ */

function formatIssues(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return 'Some of the details you sent are not valid.';
  const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : '';
  return `${path}${issue.message}`;
}

/** Validate with a zod schema or throw a `validation_error` AppError. Also handy for form fields. */
export function parseInput<S extends z.ZodType>(schema: S, value: unknown, label = 'Input'): z.infer<S> {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw AppError.validation(`${label} is not valid. ${formatIssues(result.error)}`, result.error.issues);
  }
  return result.data;
}

/** Parse and validate a JSON request body. Invalid/empty JSON becomes `validation_error`. */
export async function readJson<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw AppError.validation('Request body must be valid JSON.');
  }
  return parseInput(schema, raw, 'Request body');
}

/* ------------------------------------------------------------------ */
/* Same-origin check                                                    */
/* ------------------------------------------------------------------ */

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF defence for cookie-authenticated mutations: when an `Origin` header is present it must
 * match this deployment's origin or `APP_URL`. Without `Origin` (curl, server-to-server), a
 * `Sec-Fetch-Site` header, if present, must be same-origin/none. Cross-site browser requests
 * always carry one of the two headers, so they are rejected.
 */
export function assertSameOrigin(request: Request): void {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) return;

  const origin = request.headers.get('origin');
  if (origin) {
    const allowed = new Set<string>();
    try {
      allowed.add(new URL(request.url).origin);
    } catch {
      // Ignore unparseable request URL; APP_URL below is still checked.
    }
    try {
      allowed.add(new URL(getEnv().appUrl).origin);
    } catch {
      // Invalid APP_URL is reported by getEnv(); fall through to the request origin check.
    }
    if (!allowed.has(origin)) {
      throw AppError.forbidden('This request came from an unexpected origin.');
    }
    return;
  }

  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw AppError.forbidden('This request came from an unexpected site.');
  }
}

/* ------------------------------------------------------------------ */
/* Route wrapper                                                        */
/* ------------------------------------------------------------------ */

export type AuthLevel = 'public' | 'user' | 'crew' | 'admin';

interface RouteFields<P, B> {
  request: NextRequest;
  requestId: string;
  params: P;
  body: B;
  /** Lazily create the request-scoped Supabase client (cookie session, or the bearer client). */
  getSupabase: () => Promise<SupabaseClient>;
  /** Lazily create the service-role client (not created until authorization needs it or you call it). */
  getAdmin: () => SupabaseClient;
}

export interface PublicRouteContext<P = Record<string, string>, B = undefined> extends RouteFields<P, B> {
  auth: 'public';
  user: null;
  membership: null;
  crewId: null;
}

export interface UserRouteContext<P = Record<string, string>, B = undefined> extends RouteFields<P, B> {
  auth: 'user';
  user: User;
  supabase: SupabaseClient;
  /** Active Crew membership, or null when the user still has to create/join a Crew. */
  membership: ActiveMembership | null;
  crewId: string | null;
}

export interface CrewRouteContext<P = Record<string, string>, B = undefined> extends RouteFields<P, B> {
  auth: 'crew' | 'admin';
  user: User;
  supabase: SupabaseClient;
  admin: SupabaseClient;
  membership: ActiveMembership;
  crewId: string;
  role: CrewRole;
}

export type RouteContext<A extends AuthLevel, P, B> = A extends 'public'
  ? PublicRouteContext<P, B>
  : A extends 'user'
    ? UserRouteContext<P, B>
    : CrewRouteContext<P, B>;

export interface RouteOptions<A extends AuthLevel, P, B> {
  /** Required. Never leave a non-public route unwrapped. */
  auth: A;
  /** zod schema for a JSON request body. Omit for GET/DELETE or multipart routes (read formData yourself). */
  schema?: z.ZodType<B>;
  /** zod schema for dynamic route params. Omit to get raw `Record<string, string>` params. */
  params?: z.ZodType<P>;
  /** Enforce the Origin/Sec-Fetch-Site check on mutating methods. Defaults to true. */
  sameOrigin?: boolean;
}

type RouteHandler = (request: NextRequest, context?: unknown) => Promise<Response>;

async function readParams(context: unknown): Promise<Record<string, string>> {
  if (!context || typeof context !== 'object' || !('params' in context)) return {};
  const raw = (context as { params?: unknown }).params;
  const resolved = raw instanceof Promise ? await raw : raw;
  if (!resolved || typeof resolved !== 'object') return {};

  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(resolved as Record<string, unknown>)) {
    if (typeof value === 'string') out[key] = value;
    else if (Array.isArray(value)) out[key] = value.map(String).join('/');
  }
  return out;
}

function routePath(request: NextRequest): string {
  try {
    return new URL(request.url).pathname;
  } catch {
    return 'unknown';
  }
}

/**
 * Wrap a route handler with auth, input parsing and error mapping.
 *
 *   export const GET = withRoute({ auth: 'crew' }, async ({ user, crewId, admin }) => {
 *     return json({ ok: true });
 *   });
 *
 *   export const PATCH = withRoute(
 *     { auth: 'user', schema: updatePlanSchema, params: idSchema },
 *     async ({ user, body, params, getAdmin }) => json(...),
 *   );
 *
 * Exported route segment config (`maxDuration`, `runtime`) stays per route file.
 */
export function withRoute<A extends AuthLevel, P = Record<string, string>, B = undefined>(
  options: RouteOptions<A, P, B>,
  handler: (ctx: RouteContext<A, P, B>) => Promise<Response>,
): RouteHandler {
  return async (request: NextRequest, context?: unknown): Promise<Response> => {
    const requestId = newRequestId();
    try {
      const bearer = readBearerHeader(request.headers.get('authorization'));
      const hasBearerHeader = bearer.kind === 'bearer';
      const useBearerAuth = hasBearerHeader && options.auth !== 'public';
      const bearerToken = hasBearerHeader ? bearer.token : '';

      // Cookies are the only ambient credential: a request presenting a Bearer header (even an
      // invalid one) is not a CSRF target, so the same-origin check does not apply to it.
      if (!hasBearerHeader && options.sameOrigin !== false) assertSameOrigin(request);

      let supabasePromise: Promise<SupabaseClient> | null = null;
      let bearerSessionPromise: Promise<BearerSession> | null = null;
      let adminClient: SupabaseClient | null = null;
      const getBearerSession = () => (bearerSessionPromise ??= resolveBearerSession(bearerToken));
      const getSupabase = (): Promise<SupabaseClient> => {
        if (supabasePromise) return supabasePromise;
        supabasePromise = useBearerAuth
          ? getBearerSession().then((session) => session.supabase)
          : createServerSupabase();
        return supabasePromise;
      };
      const getAdmin = () => (adminClient ??= createAdminClient());

      const rawParams = await readParams(context);
      const parseParams = (): P => (options.params ? parseInput(options.params, rawParams, 'Route parameters') : rawParams) as P;

      if (options.auth === 'public') {
        const params = parseParams();
        const body = (options.schema ? await readJson(request, options.schema) : undefined) as B;
        const ctx: PublicRouteContext<P, B> = {
          auth: 'public',
          request,
          requestId,
          params,
          body,
          user: null,
          membership: null,
          crewId: null,
          getSupabase,
          getAdmin,
        };
        return await handler(ctx as RouteContext<A, P, B>);
      }

      const supabase = await getSupabase();
      const user = useBearerAuth ? (await getBearerSession()).user : await requireUser(supabase);

      if (options.auth === 'user') {
        const membership = await getActiveMembership(user.id, getAdmin());
        const params = parseParams();
        const body = (options.schema ? await readJson(request, options.schema) : undefined) as B;
        const ctx: UserRouteContext<P, B> = {
          auth: 'user',
          request,
          requestId,
          params,
          body,
          user,
          supabase,
          membership,
          crewId: membership?.crewId ?? null,
          getSupabase,
          getAdmin,
        };
        return await handler(ctx as RouteContext<A, P, B>);
      }

      const admin = getAdmin();
      const membership =
        options.auth === 'admin' ? await requireCrewAdmin(user.id, admin) : await requireActiveCrew(user.id, admin);
      const params = parseParams();
      const body = (options.schema ? await readJson(request, options.schema) : undefined) as B;
      const ctx: CrewRouteContext<P, B> = {
        auth: options.auth,
        request,
        requestId,
        params,
        body,
        user,
        supabase,
        admin,
        membership: { crewId: membership.crewId, role: membership.role },
        crewId: membership.crewId,
        role: membership.role,
        getSupabase,
        getAdmin,
      };
      return await handler(ctx as RouteContext<A, P, B>);
    } catch (error) {
      const { status, body } = toApiErrorBody(error, requestId);
      if (status >= 500 && !(error instanceof AppError)) {
        logUnhandled(error, requestId, `${request.method} ${routePath(request)}`);
      }
      const headers = new Headers({ 'Cache-Control': 'no-store' });
      if (status === 429) headers.set('Retry-After', '60');
      return NextResponse.json(body, { status, headers });
    }
  };
}

/** Alias for `withRoute` (architecture §5.4 names the wrapper `withRoute`). */
export const route = withRoute;
