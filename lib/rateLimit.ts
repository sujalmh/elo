// Tiny in-memory fixed-window rate limiter for public abuse guards (signup, login, events).
//
// CAVEAT: serverless/edge instances are isolated and ephemeral, so these limits are per warm
// instance, not global. That is enough to blunt naive brute-force bursts on Day 1; move to the
// shared `rate_limits` table (or another central store) if global limits are needed.

import { createHash } from 'node:crypto';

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
