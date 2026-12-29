// Fixed-window rate limiter.
//
// Preferred path: the shared `rate_limits` table via `check_rate_limit` RPC (migration 0010),
// so limits hold across serverless instances. If that RPC/table is unavailable (deploy before
// migration, transient DB error) we fail open to the in-memory per-instance limiter below.

import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/lib/domain/errors';

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSec: number;
  remaining: number;
  limit: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
/** Hard cap so hostile traffic with random keys cannot grow memory without bound. */
const MAX_BUCKETS = 10_000;

function prune(now: number): void {
  // Expired buckets first.
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
  // Still too many active windows → evict the least-recently-touched keys (Map insertion order).
  for (const key of buckets.keys()) {
    if (buckets.size <= MAX_BUCKETS) break;
    buckets.delete(key);
  }
}

/** Count one hit against `key` in the current fixed window. */
export function checkRateLimit(key: string, limit: number, windowMs: number, now: number = Date.now()): RateLimitResult {
  if (buckets.size >= MAX_BUCKETS) prune(now);

  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    const resetAt = now + windowMs;
    buckets.set(key, { count: 1, resetAt });
    return {
      allowed: limit >= 1,
      retryAfterSec: limit >= 1 ? 0 : Math.max(1, Math.ceil(windowMs / 1000)),
      remaining: Math.max(0, limit - 1),
      limit,
    };
  }

  if (existing.count >= limit) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      remaining: 0,
      limit,
    };
  }

  existing.count += 1;
  // Re-insert so frequently hit keys survive eviction longer than stale ones.
  buckets.delete(key);
  buckets.set(key, existing);
  return { allowed: true, retryAfterSec: 0, remaining: Math.max(0, limit - existing.count), limit };
}

/** Test seam. */
export function resetRateLimits(): void {
  buckets.clear();
}

function asBool(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

/**
 * Shared DB-backed rate limit with an in-memory fallback.
 * The RPC call is best-effort: missing migration / DB errors fall back per instance instead of
 * failing the request. A valid `allowed: false` result is always enforced.
 */
export async function checkRateLimitDb(
  admin: SupabaseClient | null | undefined,
  key: string,
  limit: number,
  windowMs: number,
  now: number = Date.now(),
): Promise<RateLimitResult> {
  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  if (admin && typeof (admin as { rpc?: unknown }).rpc === 'function') {
    try {
      const { data, error } = await admin.rpc('check_rate_limit', {
        p_key: key,
        p_limit: limit,
        p_window_seconds: windowSeconds,
        p_now: new Date(now).toISOString(),
      });
      if (error) {
        console.error('[rateLimit] db check failed, using in-memory fallback', { code: error.code });
      } else {
        const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
        const allowed = asBool(row?.allowed);
        const remaining = asFiniteNumber(row?.remaining);
        const retryAfterSec = asFiniteNumber(row?.retry_after_sec);
        const limitValue = asFiniteNumber(row?.limit_value);
        if (allowed !== null && remaining !== null && retryAfterSec !== null && limitValue !== null) {
          return {
            allowed,
            retryAfterSec: Math.max(0, Math.ceil(retryAfterSec)),
            remaining: Math.max(0, Math.floor(remaining)),
            limit: Math.max(0, Math.floor(limitValue)),
          };
        }
        console.error('[rateLimit] db check returned an unexpected shape, using in-memory fallback');
      }
    } catch (error) {
      console.error('[rateLimit] db check threw, using in-memory fallback', {
        code: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
  return checkRateLimit(key, limit, windowMs, now);
}

/** Check a shared rate limit and throw a retryable 429 when exhausted. */
export async function enforceRateLimit(
  admin: SupabaseClient | null | undefined,
  key: string,
  limit: number,
  windowMs: number,
  message = 'Too many requests. Please wait a moment and try again.',
  now: number = Date.now(),
): Promise<RateLimitResult> {
  const result = await checkRateLimitDb(admin, key, limit, windowMs, now);
  if (!result.allowed) {
    throw new AppError('rate_limited', message, { retryable: true });
  }
  return result;
}

/** Stable short hash for using emails/identifiers as limiter keys or logs without storing them. */
export function hashRateKey(value: string): string {
  return createHash('sha256').update(value.trim().toLowerCase()).digest('hex').slice(0, 24);
}

/** Best-effort client IP from proxy headers (Vercel sets x-forwarded-for / x-real-ip). */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() || 'unknown';
}
