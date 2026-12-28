import { makeRedirectUri } from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import * as WebBrowser from 'expo-web-browser';
import { GOOGLE_AUTH_BASE } from '@/api/client';
import type { MobileSessionTokens } from '@/api/contracts';
import {
  buildGoogleHandoffUrlFor,
  isGoogleAuthCallbackUrl,
  tokensFromGoogleCallback,
} from './googleAuthCallback';

export {
  buildGoogleHandoffUrlFor,
  isGoogleAuthCallbackUrl,
  parseCallbackParams,
  tokensFromGoogleCallback,
} from './googleAuthCallback';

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
  "Google sign-in failed. Try email instead.";

export type GoogleSignInResult =
  | { status: 'success'; tokens: MobileSessionTokens }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

/** Deep link the web page redirects back to: elo://auth-callback (Expo Go: exp://…/--/auth-callback). */
export function googleRedirectUri(): string {
  return makeRedirectUri({ scheme: 'elo', path: GOOGLE_AUTH_CALLBACK_PATH });
}

/** Public web handoff URL opened in the auth session. `auto=1` starts Google right away. */
export function buildGoogleHandoffUrl(
  redirectUri: string,
  state: string,
  base: string = GOOGLE_AUTH_BASE,
): string {
  return buildGoogleHandoffUrlFor(redirectUri, state, base);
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

/* ------------------------------------------------------------------ */
/* Pending sign-in state (survives app restarts while the browser is open) */
/* ------------------------------------------------------------------ */

const PENDING_KEY = 'elo.google.pendingState';
const PENDING_TTL_MS = 15 * 60_000;

interface PendingGoogleState {
  state: string;
  createdAt: number;
}

let pendingMemory: PendingGoogleState | null = null;

async function readPendingState(): Promise<PendingGoogleState | null> {
  if (pendingMemory) return pendingMemory;
  try {
    const raw = await SecureStore.getItemAsync(PENDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingGoogleState> | null;
    if (typeof parsed?.state !== 'string' || typeof parsed?.createdAt !== 'number') return null;
    pendingMemory = { state: parsed.state, createdAt: parsed.createdAt };
    return pendingMemory;
  } catch {
    return null;
  }
}

async function rememberPendingState(state: string): Promise<void> {
  const next: PendingGoogleState = { state, createdAt: Date.now() };
  pendingMemory = next;
  try {
    await SecureStore.setItemAsync(PENDING_KEY, JSON.stringify(next));
  } catch {
    /* in-memory copy still covers warm callbacks */
  }
}

async function clearPendingState(): Promise<void> {
  pendingMemory = null;
  try {
    await SecureStore.deleteItemAsync(PENDING_KEY);
  } catch {
    /* ignore */
  }
}

let consumeInFlight: { url: string; promise: Promise<MobileSessionTokens | null> } | null = null;

/**
 * Consumes an `auth-callback` deep link (cold start via `Linking.getInitialURL` or warm via the
 * `url` event): validates the state against the persisted pending nonce, clears it and returns the
 * tokens. Safe to call from several listeners: duplicate calls for the same URL share one
 * in-flight promise, and the pending nonce is only fulfilled once.
 */
export function consumeGoogleCallbackUrl(url: string | null | undefined): Promise<MobileSessionTokens | null> {
  if (!url || !isGoogleAuthCallbackUrl(url)) return Promise.resolve(null);
  if (consumeInFlight?.url === url) return consumeInFlight.promise;
  const promise = (async () => {
    const pending = await readPendingState();
    if (!pending) return null;
    if (Date.now() - pending.createdAt > PENDING_TTL_MS) {
      await clearPendingState();
      return null;
    }
    const tokens = tokensFromGoogleCallback(url, pending.state);
    if (!tokens) return null;
    await clearPendingState();
    return tokens;
  })().finally(() => {
    if (consumeInFlight?.promise === promise) consumeInFlight = null;
  });
  consumeInFlight = { url, promise };
  return promise;
}

/**
 * Opens the web handoff page in an auth session and returns the verified mobile tokens.
 * Cancelling or dismissing the browser resolves `{ status: 'cancelled' }` (no error shown).
 * The pending nonce is kept on cancel/dismiss so a deep link that arrives through Linking (cold
 * or warm app start) can still complete the sign-in through `consumeGoogleCallbackUrl`.
 */
export async function signInWithGoogleBrowser(): Promise<GoogleSignInResult> {
  let redirectUri: string;
  try {
    redirectUri = googleRedirectUri();
  } catch {
    return { status: 'error', message: GOOGLE_AUTH_ERROR };
  }

  const state = makeNonce();
  await rememberPendingState(state);
  const url = buildGoogleHandoffUrl(redirectUri, state);

  try {
    const result = await WebBrowser.openAuthSessionAsync(url, redirectUri);
    if (result.type === 'cancel' || result.type === 'dismiss') return { status: 'cancelled' };
    if (result.type !== 'success') return { status: 'error', message: GOOGLE_AUTH_ERROR };
    const tokens = tokensFromGoogleCallback(result.url, state);
    if (!tokens) return { status: 'error', message: GOOGLE_AUTH_ERROR };
    await clearPendingState();
    return { status: 'success', tokens };
  } catch {
    return { status: 'error', message: GOOGLE_AUTH_ERROR };
  }
}
