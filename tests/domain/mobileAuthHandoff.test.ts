import { describe, expect, it } from 'vitest';
import {
  ANDROID_APP_PACKAGE,
  buildAndroidIntentUrl,
  buildMobileAuthCallbackUrl,
  buildMobileAuthReturnUrl,
  isAllowedMobileRedirect,
  isValidMobileAuthState,
} from '@/lib/domain/mobileAuthHandoff';

describe('mobile auth handoff redirect allowlist', () => {
  it('accepts the Elo scheme, Expo Go links, localhost and the production origin', () => {
    for (const value of [
      'elo://auth-callback',
      'elo://auth-callback?from=google',
      'exp://192.168.0.114:8081/--/auth-callback',
      'http://localhost:3117/auth-callback',
      'http://localhost:8081/auth-callback',
      'https://elo-lyart-ten.vercel.app/auth-callback',
    ]) {
      expect(isAllowedMobileRedirect(value), value).toBe(true);
    }
  });

  it('rejects look-alike hosts, other origins and non-http schemes', () => {
    for (const value of [
      '',
      '   ',
      'elo://',
      'exp://',
      'https://evil.example/auth-callback',
      'https://elo-lyart-ten.vercel.app.evil.example/auth-callback',
      'https://elo-lyart-ten.vercel.app@evil.example/auth-callback',
      'http://localhost.evil.example/auth-callback',
      'http://localhost@evil.example/auth-callback',
      'http://127.0.0.1:3117/auth-callback',
      'javascript:alert(1)',
      'elo://auth-callback\nhttps://evil.example',
      '//evil.example/auth-callback',
    ]) {
      expect(isAllowedMobileRedirect(value), value).toBe(false);
    }
  });

  it('validates the opaque state nonce', () => {
    expect(isValidMobileAuthState('abc123DEF_-~.=')).toBe(true);
    expect(isValidMobileAuthState('')).toBe(false);
    expect(isValidMobileAuthState('has space')).toBe(false);
    expect(isValidMobileAuthState('a'.repeat(201))).toBe(false);
    expect(isValidMobileAuthState(undefined)).toBe(false);
  });
});

describe('mobile auth callback URL', () => {
  const tokens = {
    accessToken: 'access-token-value',
    refreshToken: 'refresh-token-value',
    expiresAt: 1798400000000,
    expiresIn: 3600,
    tokenType: 'bearer',
  };

  it('appends tokens + state to a custom-scheme redirect', () => {
    const url = buildMobileAuthCallbackUrl('elo://auth-callback', 'nonce123', tokens);
    expect(url.startsWith('elo://auth-callback?')).toBe(true);
    const params = new URL(url).searchParams;
    expect(params.get('access_token')).toBe('access-token-value');
    expect(params.get('refresh_token')).toBe('refresh-token-value');
    expect(params.get('expires_at')).toBe('1798400000000');
    expect(params.get('expires_in')).toBe('3600');
    expect(params.get('token_type')).toBe('bearer');
    expect(params.get('state')).toBe('nonce123');
  });

  it('keeps existing query params and encodes values safely', () => {
    const url = buildMobileAuthCallbackUrl(
      'exp://192.168.0.114:8081/--/auth-callback?from=google',
      'state-xyz',
      { ...tokens, accessToken: 'a+b/c=', refreshToken: 'r&1' },
    );
    expect(url.startsWith('exp://192.168.0.114:8081/--/auth-callback?')).toBe(true);
    const params = new URL(url).searchParams;
    expect(params.get('from')).toBe('google');
    expect(params.get('access_token')).toBe('a+b/c=');
    expect(params.get('refresh_token')).toBe('r&1');
    expect(params.get('state')).toBe('state-xyz');
  });
});

describe('mobile auth return URL (Android intent / iOS scheme / Expo)', () => {
  const tokens = {
    accessToken: 'access-token-value',
    refreshToken: 'refresh-token-value',
    expiresAt: 1798400000000,
    expiresIn: 3600,
    tokenType: 'bearer',
  };
  const ANDROID_UA =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const IOS_UA =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

  it('builds an Android intent URL for elo:// redirects with all params preserved', () => {
    const special = { ...tokens, accessToken: 'a+b/c=', refreshToken: 'r&1' };
    const callback = buildMobileAuthCallbackUrl('elo://auth-callback', 'nonce123', special);
    const directIntent = buildAndroidIntentUrl(callback);
    expect(directIntent).toMatch(/^intent:\/\/auth-callback\?/);
    expect(directIntent).toContain(`#Intent;scheme=elo;package=${ANDROID_APP_PACKAGE};end`);
    const query = directIntent.slice(
      directIntent.indexOf('?') + 1,
      directIntent.indexOf('#Intent;'),
    );
    const params = new URLSearchParams(query);
    expect(params.get('access_token')).toBe('a+b/c=');
    expect(params.get('refresh_token')).toBe('r&1');
    expect(params.get('expires_at')).toBe('1798400000000');
    expect(params.get('expires_in')).toBe('3600');
    expect(params.get('token_type')).toBe('bearer');
    expect(params.get('state')).toBe('nonce123');

    const target = buildMobileAuthReturnUrl({
      redirectUri: 'elo://auth-callback',
      state: 'nonce123',
      tokens: special,
      userAgent: ANDROID_UA,
    });
    expect(target).toEqual({ url: directIntent, kind: 'intent' });
  });

  it('returns an elo:// scheme URL on iOS', () => {
    const target = buildMobileAuthReturnUrl({
      redirectUri: 'elo://auth-callback',
      state: 'nonce123',
      tokens,
      userAgent: IOS_UA,
    });
    expect(target).toEqual({
      url: buildMobileAuthCallbackUrl('elo://auth-callback', 'nonce123', tokens),
      kind: 'scheme',
    });
    expect(target.url.startsWith('elo://auth-callback?')).toBe(true);
  });

  it('keeps exp:// redirects unchanged even on Android', () => {
    const target = buildMobileAuthReturnUrl({
      redirectUri: 'exp://192.168.0.114:8081/--/auth-callback',
      state: 'state-xyz',
      tokens,
      userAgent: ANDROID_UA,
    });
    expect(target).toEqual({
      url: buildMobileAuthCallbackUrl(
        'exp://192.168.0.114:8081/--/auth-callback',
        'state-xyz',
        tokens,
      ),
      kind: 'scheme',
    });
    expect(target.url.startsWith('exp://192.168.0.114:8081/--/auth-callback?')).toBe(true);
  });

  it('keeps non-elo redirects on the direct scheme URL on Android', () => {
    const target = buildMobileAuthReturnUrl({
      redirectUri: 'https://elo-lyart-ten.vercel.app/auth-callback',
      state: 'nonce123',
      tokens,
      userAgent: ANDROID_UA,
    });
    expect(target.kind).toBe('scheme');
    expect(target.url.startsWith('https://elo-lyart-ten.vercel.app/auth-callback?')).toBe(true);
  });
});
