import { describe, expect, it } from 'vitest';
import {
  buildGoogleHandoffUrlFor,
  isGoogleAuthCallbackUrl,
  parseCallbackParams,
  tokensFromGoogleCallback,
} from '../../mobile/src/lib/googleAuthCallback';

describe('mobile Google callback URL helpers', () => {
  it('parses query and hash params with hash winning and values decoded', () => {
    const url =
      'elo://auth-callback?access_token=query&state=query-state&name=a+b#access_token=hash%2Btoken&state=hash-state&name=hash+value';
    const params = parseCallbackParams(url);
    expect(params.access_token).toBe('hash+token');
    expect(params.state).toBe('hash-state');
    expect(params.name).toBe('hash value');
  });

  it('reads query params from an Android intent callback URL despite the intent hash suffix', () => {
    const url =
      'intent://auth-callback?access_token=abc&refresh_token=def&state=nonce#Intent;scheme=elo;package=app.elo.mobile;end';
    const params = parseCallbackParams(url);
    expect(params.access_token).toBe('abc');
    expect(params.refresh_token).toBe('def');
    expect(params.state).toBe('nonce');
    expect(isGoogleAuthCallbackUrl(url)).toBe(true);
  });

  it('validates the state nonce and extracts bearer tokens from query or fragment', () => {
    const queryUrl =
      'elo://auth-callback?access_token=a%2Bb&refresh_token=r%261&expires_at=1798400000000&expires_in=3600&token_type=bearer&state=nonce123';
    expect(tokensFromGoogleCallback(queryUrl, 'nonce123')).toEqual({
      tokenType: 'bearer',
      accessToken: 'a+b',
      refreshToken: 'r&1',
      expiresAt: 1798400000000,
      expiresIn: 3600,
    });

    const hashUrl =
      'elo://auth-callback#access_token=hash-access&refresh_token=hash-refresh&token_type=bearer&state=nonce123';
    const fromHash = tokensFromGoogleCallback(hashUrl, 'nonce123');
    expect(fromHash).toMatchObject({
      tokenType: 'bearer',
      accessToken: 'hash-access',
      refreshToken: 'hash-refresh',
      expiresIn: 3600,
    });
    expect(fromHash?.expiresAt).toBeGreaterThan(Date.now());

    expect(tokensFromGoogleCallback(queryUrl, 'other-state')).toBeNull();
    expect(tokensFromGoogleCallback('elo://auth-callback?state=nonce123', 'nonce123')).toBeNull();
    expect(
      tokensFromGoogleCallback(
        'elo://auth-callback?access_token=a&refresh_token=r&token_type=mac&state=nonce123',
        'nonce123',
      ),
    ).toBeNull();
    expect(tokensFromGoogleCallback('', 'nonce123')).toBeNull();
  });

  it('detects elo and exp callback deep links only', () => {
    expect(isGoogleAuthCallbackUrl('elo://auth-callback?access_token=x&state=n')).toBe(true);
    expect(
      isGoogleAuthCallbackUrl('exp://192.168.0.114:8081/--/auth-callback?access_token=x&state=n'),
    ).toBe(true);
    expect(isGoogleAuthCallbackUrl('elo://auth-callback#state=n')).toBe(true);
    expect(isGoogleAuthCallbackUrl('elo://profile?state=n')).toBe(false);
    expect(isGoogleAuthCallbackUrl('elo://auth-callback')).toBe(false);
    expect(isGoogleAuthCallbackUrl('https://example.test/other?state=n')).toBe(false);
    expect(isGoogleAuthCallbackUrl(null)).toBe(false);
  });

  it('builds the web handoff URL with encoded redirect/state and auto=1', () => {
    expect(
      buildGoogleHandoffUrlFor('elo://auth-callback', 'nonce+1', 'https://elo.example/'),
    ).toBe(
      'https://elo.example/auth/mobile?redirect=elo%3A%2F%2Fauth-callback&state=nonce%2B1&auto=1',
    );
  });
});
