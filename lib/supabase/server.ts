// Server-only Supabase cookie clients for Next.js App Router (`@supabase/ssr` 0.7).
// Never import from client components: `next/headers` is server-only.
//
// - Route handlers / Server Actions / Server Components: `await createServerSupabase()`.
// - Middleware (optional): `createMiddlewareSupabase(request)` and return `getResponse()`.
// Browser code never talks to Supabase directly; it goes through `/api/*` routes.

import { createServerClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { cookies } from 'next/headers';
import { requireSupabaseAuthEnv } from '@/lib/env';

/**
 * Cookie-scoped Supabase client (anon key, user session). Safe to call per request.
 * `setAll` is wrapped in try/catch because Server Components cannot write cookies; middleware
 * or route handlers should be the place sessions get refreshed.
 */
export async function createServerSupabase(): Promise<SupabaseClient> {
  const { url, anonKey } = requireSupabaseAuthEnv();
  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component, where cookies are read-only. Ignore when session
          // refresh is handled by route handlers or middleware.
        }
      },
    },
  });
}

export interface MiddlewareSupabase {
  supabase: SupabaseClient;
  /** Returns the latest response (a refresh may have replaced it while setting cookies). */
  getResponse: () => NextResponse;
}

/**
 * Middleware helper: creates a client that can read the request cookies and write refreshed
 * session cookies onto the outgoing response. Call `await supabase.auth.getUser()` first, then
 * return `getResponse()`.
 */
export function createMiddlewareSupabase(request: NextRequest): MiddlewareSupabase {
  const { url, anonKey } = requireSupabaseAuthEnv();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
      },
    },
  });

  return { supabase, getResponse: () => response };
}
