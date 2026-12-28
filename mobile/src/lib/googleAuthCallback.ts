import type { MobileSessionTokens } from '../api/contracts';

/* Pure URL helpers for the browser Google handoff (no React Native / Expo imports, unit-tested
   from the repo root test suite). The native session code lives in `googleAuth.ts`. */

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Reads key/value params from a redirect URL's query string and/or fragment (hash wins). */
export function parseCallbackParams(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!url) return out;
  const hashIndex = url.indexOf('#');
  const beforeHash = hashIndex >= 0 ? url.slice(0, hashIndex) : url;
  const hash = hashIndex >= 0 ? url.slice(hashIndex + 1) : '';
  const queryIndex = beforeHash.indexOf('?');
  const query = queryIndex >= 0 ? beforeHash.slice(queryIndex + 1) : '';
  for (const part of [query, hash]) {
    if (!part) continue;
    for (const pair of part.split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const rawKey = eq >= 0 ? pair.slice(0, eq) : pair;
      const rawValue = eq >= 0 ? pair.slice(eq + 1) : '';
      const key = safeDecode(rawKey.replace(/\+/g, ' ')).trim();
      const value = safeDecode(rawValue.replace(/\+/g, ' '));
      if (key) out[key] = value;
    }
  }
  return out;
}

/**
 * Validates the state nonce and extracts MobileSessionTokens from the callback URL.
 * Returns null when the state doesn't match or required bearer fields are missing/invalid.
 */
export function tokensFromGoogleCallback(
  url: string,
  expectedState: string,
): MobileSessionTokens | null {
  if (!url || !expectedState) return null;
  const params = parseCallbackParams(url);
  if (!params.state || params.state !== expectedState) return null;
  const tokenType = (params.token_type ?? 'bearer').trim().toLowerCase();
  if (tokenType !== 'bearer') return null;
  const accessToken = (params.access_token ?? '').trim();
  const refreshToken = (params.refresh_token ?? '').trim();
  if (!accessToken || !refreshToken) return null;

  const now = Date.now();
  const expiresInRaw = Number(params.expires_in);
  const expiresAtRaw = Number(params.expires_at);
  const expiresIn =
    Number.isFinite(expiresInRaw) && expiresInRaw > 0 ? Math.round(expiresInRaw) : 3600;
  const expiresAt =
    Number.isFinite(expiresAtRaw) && expiresAtRaw > 0
      ? Math.round(expiresAtRaw)
      : now + expiresIn * 1000;

  return { tokenType: 'bearer', accessToken, refreshToken, expiresAt, expiresIn };
}

/** True when a URL is an `auth-callback` deep link carrying Google handoff params. */
export function isGoogleAuthCallbackUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  if (!/(^|[/:])auth-callback(?:[/?#]|$)/i.test(url)) return false;
  try {
    const params = parseCallbackParams(url);
    return Boolean(params.access_token || params.refresh_token || params.error || params.state);
  } catch {
    return false;
  }
}

/** Public web handoff URL opened in the auth session. `auto=1` starts Google right away. */
export function buildGoogleHandoffUrlFor(
  redirectUri: string,
  state: string,
  base: string,
): string {
  const origin = base.replace(/\/+$/, '');
  const query = `redirect=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}&auto=1`;
  return `${origin}/auth/mobile?${query}`;
}
