// Pure unit tests for mobile bearer-session helpers (in-memory fakes, no network).

import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { API } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import {
  issueMobileTokensForUser,
  refreshMobileSession,
  revokeMobileSession,
  sessionToMobileTokens,
  type MobileSessionLike,
} from '@/lib/services/mobileAuth';

const NOW_MS = Date.UTC(2026, 11, 27, 4, 0, 0);

function session(overrides: Partial<MobileSessionLike> = {}): MobileSessionLike {
  return {
    access_token: 'access-1',
    refresh_token: 'refresh-1',
    expires_in: 3600,
    expires_at: Math.floor(NOW_MS / 1000) + 3600,
    ...overrides,
  };
}

function fakeClient(auth: {
  refreshSession?: ReturnType<typeof vi.fn>;
  signOut?: ReturnType<typeof vi.fn>;
}): SupabaseClient {
  return {
    auth: {
      refreshSession: auth.refreshSession ?? vi.fn(),
      signOut: auth.signOut ?? vi.fn(),
    },
  } as unknown as SupabaseClient;
}

async function expectAppError(promise: Promise<unknown>, code: string, status: number): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    const appError = error as AppError;
    expect(appError.code).toBe(code);
    expect(appError.status).toBe(status);
    return appError;
  }
  throw new Error(`expected AppError ${code}`);
}

describe('mobile session contract paths', () => {
  it('exposes refresh, logout and exchange routes under API.auth.mobile', () => {
    expect(API.auth.mobile.refresh).toBe('/api/auth/mobile/refresh');
    expect(API.auth.mobile.logout).toBe('/api/auth/mobile/logout');
    expect(API.auth.mobile.exchange).toBe('/api/auth/mobile/exchange');
  });
});

describe('sessionToMobileTokens', () => {
  it('maps a Supabase session to bearer tokens with epoch-millisecond expiry', () => {
    const tokens = sessionToMobileTokens(session(), NOW_MS);
    expect(tokens).toEqual({
      tokenType: 'bearer',
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresIn: 3600,
      expiresAt: NOW_MS + 3600 * 1000,
    });
  });

  it('trims padded tokens and floors fractional expires_in', () => {
    const tokens = sessionToMobileTokens(session({ access_token: ' access-2 ', refresh_token: ' refresh-2 ', expires_in: 59.9 }), NOW_MS);
    expect(tokens.accessToken).toBe('access-2');
    expect(tokens.refreshToken).toBe('refresh-2');
    expect(tokens.expiresIn).toBe(59);
    expect(tokens.expiresAt).toBe(NOW_MS + 59_000);
  });

  it('falls back to expires_at when expires_in is missing', () => {
    const tokens = sessionToMobileTokens(session({ expires_in: undefined, expires_at: Math.floor(NOW_MS / 1000) + 900 }), NOW_MS);
    expect(tokens.expiresIn).toBe(900);
    expect(tokens.expiresAt).toBe(NOW_MS + 900_000);
  });

  it('rejects missing or unusable session fields', () => {
    expect(() => sessionToMobileTokens(null, NOW_MS)).toThrow(AppError);
    expect(() => sessionToMobileTokens(session({ access_token: '   ' }), NOW_MS)).toThrow(AppError);
    expect(() => sessionToMobileTokens(session({ refresh_token: '' }), NOW_MS)).toThrow(AppError);
    expect(() => sessionToMobileTokens(session({ expires_in: 0, expires_at: Math.floor(NOW_MS / 1000) - 5 }), NOW_MS)).toThrow(
      AppError,
    );
  });
});

describe('refreshMobileSession', () => {
  it('exchanges the refresh token and returns the rotated pair', async () => {
    const refreshSession = vi.fn().mockResolvedValue({
      data: { session: session({ access_token: 'access-new', refresh_token: 'refresh-new', expires_in: 3600 }) },
      error: null,
    });
    const tokens = await refreshMobileSession(' refresh-old ', { client: fakeClient({ refreshSession }), nowMs: NOW_MS });
    expect(refreshSession).toHaveBeenCalledWith({ refresh_token: 'refresh-old' });
    expect(tokens).toMatchObject({
      tokenType: 'bearer',
      accessToken: 'access-new',
      refreshToken: 'refresh-new',
      expiresIn: 3600,
      expiresAt: NOW_MS + 3600 * 1000,
    });
  });

  it('rejects an invalid, expired or revoked refresh token with 401 unauthorized', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const refreshSession = vi.fn().mockResolvedValue({
        data: { session: null },
        error: { code: 'refresh_token_not_found', status: 400, message: 'Invalid Refresh Token: refresh-secret-value' },
      });
      const error = await expectAppError(
        refreshMobileSession('refresh-secret-value', { client: fakeClient({ refreshSession }) }),
        'unauthorized',
        401,
      );
      expect(error.message).toBe('Your session has expired. Please sign in again.');
      expect(JSON.stringify(log.mock.calls)).not.toContain('refresh-secret-value');
    } finally {
      log.mockRestore();
    }
  });

  it('treats a missing session as unauthorized', async () => {
    const refreshSession = vi.fn().mockResolvedValue({ data: { session: null }, error: null });
    await expectAppError(refreshMobileSession('refresh-1', { client: fakeClient({ refreshSession }) }), 'unauthorized', 401);
  });

  it('does not call Supabase for blank tokens', async () => {
    const refreshSession = vi.fn();
    await expectAppError(refreshMobileSession('   ', { client: fakeClient({ refreshSession }) }), 'unauthorized', 401);
    expect(refreshSession).not.toHaveBeenCalled();
  });
});

describe('issueMobileTokensForUser (browser cookie → mobile tokens)', () => {
  function fakeAdmin(options: { linkError?: { code: string; status: number }; calls?: Array<Record<string, unknown>> } = {}) {
    const calls = options.calls ?? [];
    const admin = {
      auth: {
        admin: {
          generateLink: vi.fn(async (payload: Record<string, unknown>) => {
            calls.push(payload);
            if (options.linkError) return { data: { properties: null, user: null }, error: options.linkError };
            return {
              data: { properties: { hashed_token: 'hash-user-1', email_otp: '123456' }, user: null },
              error: null,
            };
          }),
        },
      },
    } as unknown as SupabaseClient;
    return { admin, calls };
  }

  function fakeVerifyClient(options: {
    failMagic?: boolean;
    failEmail?: boolean;
    userId?: string;
    session?: MobileSessionLike;
  } = {}) {
    const calls: Array<{ type?: string; token_hash?: string }> = [];
    const verifyOtp = vi.fn(async (params: { type?: string; token_hash?: string }) => {
      calls.push({ ...params });
      const fails = (params.type === 'magiclink' && options.failMagic) || (params.type === 'email' && options.failEmail);
      if (fails) return { data: { user: null, session: null }, error: { code: 'otp_expired', status: 403 } };
      return {
        data: { user: { id: options.userId ?? 'user-1' }, session: options.session ?? session() },
        error: null,
      };
    });
    return { client: { auth: { verifyOtp } } as unknown as SupabaseClient, calls, verifyOtp };
  }

  it('mints fresh tokens from a magic-link token hash on a stateless client (no cookie mutations)', async () => {
    const { admin, calls } = fakeAdmin();
    const verify = fakeVerifyClient();
    const tokens = await issueMobileTokensForUser(admin, ' Ada@Example.COM ', 'user-1', {
      client: verify.client,
      nowMs: NOW_MS,
    });
    expect(calls).toEqual([{ type: 'magiclink', email: 'ada@example.com' }]);
    expect(verify.verifyOtp).toHaveBeenCalledTimes(1);
    expect(verify.calls[0]).toEqual({ type: 'magiclink', token_hash: 'hash-user-1' });
    expect(tokens).toEqual({
      tokenType: 'bearer',
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      expiresIn: 3600,
      expiresAt: NOW_MS + 3600 * 1000,
    });
  });

  it('falls back to the email token-hash type when magiclink verification fails', async () => {
    const { admin } = fakeAdmin();
    const verify = fakeVerifyClient({ failMagic: true });
    const tokens = await issueMobileTokensForUser(admin, 'ada@example.com', 'user-1', {
      client: verify.client,
      nowMs: NOW_MS,
    });
    expect(verify.verifyOtp).toHaveBeenCalledTimes(2);
    expect(verify.calls.map((c) => c.type)).toEqual(['magiclink', 'email']);
    expect(tokens.accessToken).toBe('access-1');
  });

  it('maps generateLink failures to a safe 500 without touching verifyOtp or logging secrets', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { admin } = fakeAdmin({ linkError: { code: 'unexpected_failure', status: 500 } });
      const verify = fakeVerifyClient();
      const error = await expectAppError(
        issueMobileTokensForUser(admin, 'ada@example.com', 'user-1', { client: verify.client }),
        'internal_error',
        500,
      );
      expect(error.message).not.toContain('ada@example.com');
      expect(verify.verifyOtp).not.toHaveBeenCalled();
      expect(JSON.stringify(log.mock.calls)).not.toContain('access-1');
    } finally {
      log.mockRestore();
    }
  });

  it('maps failed token verification (both types) to a safe 500', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { admin } = fakeAdmin();
      const verify = fakeVerifyClient({ failMagic: true, failEmail: true });
      await expectAppError(
        issueMobileTokensForUser(admin, 'ada@example.com', 'user-1', { client: verify.client }),
        'internal_error',
        500,
      );
      expect(verify.verifyOtp).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
    }
  });

  it('rejects a session that belongs to a different user than the signed-in caller', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { admin } = fakeAdmin();
      const verify = fakeVerifyClient({ userId: 'someone-else' });
      await expectAppError(
        issueMobileTokensForUser(admin, 'ada@example.com', 'user-1', { client: verify.client }),
        'internal_error',
        500,
      );
      expect(JSON.stringify(log.mock.calls)).not.toContain('refresh-1');
    } finally {
      log.mockRestore();
    }
  });
});

describe('revokeMobileSession', () => {
  it('refreshes then signs out locally', async () => {
    const refreshSession = vi.fn().mockResolvedValue({ data: { session: session() }, error: null });
    const signOut = vi.fn().mockResolvedValue({ error: null });
    await revokeMobileSession('refresh-1', { client: fakeClient({ refreshSession, signOut }) });
    expect(refreshSession).toHaveBeenCalledWith({ refresh_token: 'refresh-1' });
    expect(signOut).toHaveBeenCalledWith({ scope: 'local' });
  });

  it('is a silent no-op for an already-invalid token or a failing sign-out', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const invalidRefresh = vi.fn().mockResolvedValue({ data: { session: null }, error: { code: 'refresh_token_not_found' } });
      const invalidSignOut = vi.fn();
      await expect(
        revokeMobileSession('refresh-1', { client: fakeClient({ refreshSession: invalidRefresh, signOut: invalidSignOut }) }),
      ).resolves.toBeUndefined();
      expect(invalidSignOut).not.toHaveBeenCalled();

      const okRefresh = vi.fn().mockResolvedValue({ data: { session: session() }, error: null });
      const failingSignOut = vi.fn().mockRejectedValue(new Error('network down'));
      await expect(
        revokeMobileSession('refresh-1', { client: fakeClient({ refreshSession: okRefresh, signOut: failingSignOut }) }),
      ).resolves.toBeUndefined();
    } finally {
      log.mockRestore();
    }
  });

  it('does not call Supabase for blank tokens', async () => {
    const refreshSession = vi.fn();
    await revokeMobileSession('  ', { client: fakeClient({ refreshSession }) });
    expect(refreshSession).not.toHaveBeenCalled();
  });
});
