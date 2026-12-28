// Pure helpers for the browser-handoff Google sign-in used by the native app:
// the public /auth/mobile page validates where it may send the mobile session back to, and
// builds the redirect URL carrying the bearer tokens + state (as query OR fragment params).

/** Only these app/web redirect prefixes are allowed for the mobile handoff. */
export const MOBILE_AUTH_REDIRECT_PREFIXES = [
  'elo://',
  'exp://',
  'http://localhost',
  'https://elo-lyart-ten.vercel.app',
] as const;

const PROD_HOST = 'elo-lyart-ten.vercel.app';
/** Opaque nonce echoed back to the app: URL-safe, no whitespace/control characters. */
const STATE_RE = /^[A-Za-z0-9._~=-]{1,200}$/;

/**
 * Accepts only the Elo custom scheme, Expo Go deep links, localhost and the production origin.
 * Prefix checks are paired with URL host/protocol checks so look-alikes such as
 * `https://elo-lyart-ten.vercel.app.evil.com` or `http://localhost.evil.com` are rejected.
 */
export function isAllowedMobileRedirect(raw: string | null | undefined): boolean {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!value || value.length > 512) return false;
  if (/[\s\u0000-\u001f]/.test(value)) return false;

  if (value.startsWith('elo://')) return value.length > 'elo://'.length;
  if (value.startsWith('exp://')) return value.length > 'exp://'.length;

  if (value.startsWith('http://localhost')) {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' && url.hostname === 'localhost';
    } catch {
      return false;
    }
  }

  if (value.startsWith(`https://${PROD_HOST}`)) {
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && url.hostname === PROD_HOST && (url.port === '' || url.port === '443');
    } catch {
      return false;
    }
  }

  return false;
}

/** True when the state parameter is a non-empty, URL-safe opaque value. */
export function isValidMobileAuthState(raw: string | null | undefined): boolean {
  return typeof raw === 'string' && STATE_RE.test(raw.trim());
}

export interface MobileAuthCallbackTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  expiresIn: number;
  tokenType?: string;
}

/**
 * Append the mobile bearer session + state to the app's redirect URI (keeping any existing
 * query params, using `?` or `&` correctly) — works for elo://, exp:// and http(s) URLs.
 */
export function buildMobileAuthCallbackUrl(
  redirectUri: string,
  state: string,
  tokens: MobileAuthCallbackTokens,
): string {
  const url = new URL(redirectUri);
  url.searchParams.set('access_token', tokens.accessToken);
  url.searchParams.set('refresh_token', tokens.refreshToken);
  url.searchParams.set('expires_at', String(tokens.expiresAt));
  url.searchParams.set('expires_in', String(tokens.expiresIn));
  url.searchParams.set('token_type', tokens.tokenType || 'bearer');
  url.searchParams.set('state', state);
  return url.toString();
}

export const ANDROID_APP_PACKAGE = 'app.elo.mobile';

/** True when the browser user-agent identifies Android. */
export function isAndroidUserAgent(userAgent: string | null | undefined): boolean {
  return typeof userAgent === 'string' && /\bandroid\b/i.test(userAgent);
}

/**
 * Convert an `elo://auth-callback?...` URL into a Chrome Android intent URL:
 * `intent://auth-callback?<same query>#Intent;scheme=elo;package=app.elo.mobile;end`.
 * Throws when the input is not an Elo-scheme URL.
 */
export function buildAndroidIntentUrl(callbackUrl: string): string {
  const url = new URL(callbackUrl);
  if (url.protocol !== 'elo:') throw new Error('Not an Elo scheme URL');
  const host = url.host || 'auth-callback';
  const path = url.pathname === '/' ? '' : url.pathname;
  const query = url.search.startsWith('?') ? url.search.slice(1) : '';
  return `intent://${host}${path}${query ? `?${query}` : ''}#Intent;scheme=elo;package=${ANDROID_APP_PACKAGE};end`;
}

export interface MobileAuthReturnTarget {
  url: string;
  kind: 'intent' | 'scheme';
}

/**
 * Build the URL that returns the mobile session to the app. Android Chrome gets an intent URL
 * for `elo://` redirects; iOS/other platforms and Expo Go (`exp://`) get the direct scheme URL.
 */
export function buildMobileAuthReturnUrl(input: {
  redirectUri: string;
  state: string;
  tokens: MobileAuthCallbackTokens;
  userAgent?: string | null;
}): MobileAuthReturnTarget {
  const schemeUrl = buildMobileAuthCallbackUrl(input.redirectUri, input.state, input.tokens);
  const redirect = input.redirectUri.trim().toLowerCase();
  if (redirect.startsWith('elo://') && isAndroidUserAgent(input.userAgent)) {
    try {
      return { url: buildAndroidIntentUrl(schemeUrl), kind: 'intent' };
    } catch {
      return { url: schemeUrl, kind: 'scheme' };
    }
  }
  return { url: schemeUrl, kind: 'scheme' };
}
