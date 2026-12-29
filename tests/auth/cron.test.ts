import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hasValidCronSecret } from '@/lib/auth/cron';
import { resetEnvCache } from '@/lib/env';

describe('shared cron Bearer auth helper', () => {
  const original = { ...process.env };

  beforeEach(() => {
    process.env.CRON_SECRET = 'super-secret-value';
    resetEnvCache();
  });

  afterEach(() => {
    process.env = { ...original };
    resetEnvCache();
  });

  function request(authorization?: string): Request {
    return new Request('https://elo.example.test/api/admin/ai-usage', {
      headers: authorization ? { authorization } : {},
    });
  }

  it('accepts only the exact Bearer CRON_SECRET (case-insensitive scheme, trimmed)', () => {
    expect(hasValidCronSecret(request('Bearer super-secret-value'))).toBe(true);
    expect(hasValidCronSecret(request('bearer   super-secret-value  '))).toBe(true);
  });

  it('rejects missing, malformed, wrong, and prefix/suffix tokens', () => {
    expect(hasValidCronSecret(request())).toBe(false);
    expect(hasValidCronSecret(request('super-secret-value'))).toBe(false);
    expect(hasValidCronSecret(request('Basic super-secret-value'))).toBe(false);
    expect(hasValidCronSecret(request('Bearer wrong'))).toBe(false);
    expect(hasValidCronSecret(request('Bearer super-secret-value-extra'))).toBe(false);
    expect(hasValidCronSecret(request('Bearer super-secret'))).toBe(false);
  });

  it('fails closed when CRON_SECRET is not configured (not_configured) for a Bearer header', () => {
    delete process.env.CRON_SECRET;
    resetEnvCache();
    expect(() => hasValidCronSecret(request('Bearer anything'))).toThrow(
      expect.objectContaining({ code: 'not_configured', status: 503 }),
    );
  });
});
