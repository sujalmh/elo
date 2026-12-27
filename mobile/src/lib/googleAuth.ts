import { makeRedirectUri } from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import { GOOGLE_AUTH_BASE } from '@/api/client';
import type { MobileSessionTokens } from '@/api/contracts';

/**
 * Browser-handoff Google sign-in for the native app.
 *
 * The app opens the public web page `<GOOGLE_AUTH_BASE>/auth/mobile?redirect=…&state=…` in a
 * secure auth session (ASWebAuthenticationSession / Chrome Custom Tabs). That page completes the
 * existing Firebase web Google sign-in, bridges the cookie session to mobile bearer tokens via
 * POST /api/auth/mobile/exchange, then redirects to `elo://auth-callback?access_token=…&…&state=…`
 * (or `exp://…/--/auth-callback` in Expo Go). Here we verify the returned state, read the tokens
 * from the query string (or fragment) and hand them to the auth provider for SecureStore.
 */

export const GOOGLE_AUTH_CALLBACK_PATH = 'auth-callback';
export const GOOGLE_AUTH_ERROR =
  "Google sign-in didn't work just now. Try again, or use email and password.";

export type GoogleSignInResult =
  | { status: 'success'; tokens: MobileSessionTokens }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

/** Deep link the web page redirects back to: elo://auth-callback (Expo Go: exp://…/--/auth-callback). */
export function googleRedirectUri(): string {
  return makeRedirectUri({ scheme: 'elo', path: GOOGLE_AUTH_CALLBACK_PATH });
}

/** Public web handoff URL opened in the auth session. */
export function buildGoogleHandoffUrl(
  redirectUri: string,
  state: string,
  base: string = GOOGLE_AUTH_BASE,
): string {
  const origin = base.replace(/\/+$/, '');
  const query = `redirect=${encodeURIComponent(redirectUri)}&state=${encodeURIComponent(state)}`;
  return `${origin}/auth/mobile?${query}`;
}

function makeNonce(): string {
  const bytes = new Uint8Array(16);
  const maybeCrypto = (globalThis as { crypto?: { getRandomValues?: (input: Uint8Array) => Uint8Array } })
    .crypto;
  if (maybeCrypto?.getRandomValues) {
    maybeCrypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
    const stamp = Date.now();
    for (let index = 0; index < 6; index += 1) {
      bytes[index] ^= Math.floor(stamp / 2 ** (index * 8)) & 0xff;
    }
  }
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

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

/**
 * Opens the web handoff page in an auth session and returns the verified mobile tokens.
 * Cancelling or dismissing the browser resolves `{ status: 'cancelled' }` (no error shown).
 */
export async function signInWithGoogleBrowser(): Promise<GoogleSignInResult> {
  let redirectUri: string;
  try {
    redirectUri = googleRedirectUri();
  } catch {
    return { status: 'error', message: GOOGLE_AUTH_ERROR };
  }

  const state = makeNonce();
  const url = buildGoogleHandoffUrl(redirectUri, state);

  try {
    const result = await WebBrowser.openAuthSessionAsync(url, redirectUri);
    if (result.type === 'cancel' || result.type === 'dismiss') return { status: 'cancelled' };
    if (result.type !== 'success') return { status: 'error', message: GOOGLE_AUTH_ERROR };
    const tokens = tokensFromGoogleCallback(result.url, state);
    if (!tokens) return { status: 'error', message: GOOGLE_AUTH_ERROR };
    return { status: 'success', tokens };
  } catch {
    return { status: 'error', message: GOOGLE_AUTH_ERROR };
  }
}
