import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkRateLimitDb, enforceRateLimit, resetRateLimits } from '@/lib/rateLimit';

function fakeAdmin(result: { data?: unknown; error?: { code?: string } | null } | Error): SupabaseClient {
  return {
    rpc: vi.fn(async () => {
      if (result instanceof Error) throw result;
      return { data: result.data ?? null, error: result.error ?? null };
    }),
  } as unknown as SupabaseClient;
}

describe('DB-backed rate limiter wrapper', () => {
  beforeEach(() => resetRateLimits());

  it('enforces array-format RPC rows and sends named window args', async () => {
    const admin = fakeAdmin({
      data: [{ allowed: false, remaining: 0, retry_after_sec: 42.2, limit_value: 6 }],
    });
    const result = await checkRateLimitDb(admin, 'onboarding:complete:u1', 6, 600_000, Date.UTC(2026, 11, 29, 10, 0, 0));
    expect(result).toEqual({ allowed: false, retryAfterSec: 43, remaining: 0, limit: 6 });
    expect((admin as unknown as { rpc: ReturnType<typeof vi.fn> }).rpc).toHaveBeenCalledWith('check_rate_limit', {
      p_key: 'onboarding:complete:u1',
      p_limit: 6,
      p_window_seconds: 600,
      p_now: '2026-12-29T10:00:00.000Z',
    });
  });

  it('accepts a single object row from PostgREST', async () => {
    const admin = fakeAdmin({ data: { allowed: true, remaining: 4, retry_after_sec: 0, limit_value: 5 } });
    const result = await checkRateLimitDb(admin, 'key', 5, 60_000);
    expect(result).toEqual({ allowed: true, retryAfterSec: 0, remaining: 4, limit: 5 });
  });

  it('falls back to the in-memory limiter when the RPC is missing, errors, or returns empty/malformed data', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const errorAdmin = fakeAdmin({ error: { code: 'PGRST202' } });
      const first = await checkRateLimitDb(errorAdmin, 'fallback-key', 1, 60_000, 1000);
      const second = await checkRateLimitDb(errorAdmin, 'fallback-key', 1, 60_000, 1001);
      expect(first.allowed).toBe(true);
      expect(second.allowed).toBe(false);

      const missingAdmin = {} as SupabaseClient;
      const missing = await checkRateLimitDb(missingAdmin, 'missing-rpc-key', 2, 60_000, 2000);
      expect(missing.allowed).toBe(true);

      const malformed = fakeAdmin({ data: [{ allowed: 'yes' }] });
      const fallback = await checkRateLimitDb(malformed, 'malformed-key', 2, 60_000, 3000);
      expect(fallback.allowed).toBe(true);

      const throwing = fakeAdmin(new Error('boom'));
      const thrownFallback = await checkRateLimitDb(throwing, 'throw-key', 2, 60_000, 4000);
      expect(thrownFallback.allowed).toBe(true);
    } finally {
      log.mockRestore();
    }
  });

  it('enforceRateLimit throws a retryable 429 when denied and returns when allowed', async () => {
    const denied = fakeAdmin({ data: [{ allowed: false, remaining: 0, retry_after_sec: 30, limit_value: 2 }] });
    await expect(enforceRateLimit(denied, 'k', 2, 60_000)).rejects.toMatchObject({
      code: 'rate_limited',
      status: 429,
      retryable: true,
    });
    const allowed = fakeAdmin({ data: [{ allowed: true, remaining: 1, retry_after_sec: 0, limit_value: 2 }] });
    const result = await enforceRateLimit(allowed, 'k2', 2, 60_000);
    expect(result.allowed).toBe(true);
  });
});
