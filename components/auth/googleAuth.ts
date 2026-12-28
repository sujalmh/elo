// Firebase web SDK bridge for "Continue with Google".
// - Reads the public Firebase web config from NEXT_PUBLIC_FIREBASE_* (inlined by Next).
// - Keeps Firebase behind lazy dynamic imports so the landing page never evaluates
//   Firebase on the server and only loads the SDK when someone actually signs in
//   (or when returning from a redirect).
// - Never logs the ID token. The backend POST /api/auth/google swaps the verified
//   Firebase ID token for Elo's normal cookie session.

import { API, type GoogleAuthResponse } from '@/lib/contracts';
import { googleErrorMessage } from './googleMessages';

export interface GoogleFirebaseConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  messagingSenderId?: string;
}

export type GooglePopupResult =
  | { kind: 'user'; user: FirebaseUserLike }
  | { kind: 'cancelled' }
  | { kind: 'redirect' }
  | { kind: 'error'; code: string };

export type GoogleRedirectResult =
  | { kind: 'user'; user: FirebaseUserLike }
  | { kind: 'error'; code: string }
  | { kind: 'none' };

export type GoogleExchangeResult =
  | { ok: true; data: GoogleAuthResponse }
  | { ok: false; status: number; code: string | null; message: string };

export type GoogleRedirectOutcome =
  | { kind: 'none' }
  | { kind: 'signed_in'; data: Extract<GoogleAuthResponse, { status: 'signed_in' }> }
  | { kind: 'error'; message: string };

/** Minimal shape we need from a Firebase User, so this module stays decoupled. */
export interface FirebaseUserLike {
  getIdToken(): Promise<string>;
}

type FirebaseAuthLike = import('firebase/auth').Auth;

const CANCELLED_CODES = new Set([
  'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/user-cancelled',
]);

/** In-app browsers / locked-down webviews can't open a popup; redirect is the fallback. */
const REDIRECT_FALLBACK_CODES = new Set([
  'auth/popup-blocked',
  'auth/operation-not-supported-in-this-environment',
  'auth/web-storage-unsupported',
]);

const APP_NAME = 'elo-google-auth';

/** Public Firebase web config, or null when any required key is missing. */
export function readGoogleFirebaseConfig(): GoogleFirebaseConfig | null {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY?.trim();
  const authDomain = process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim();
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim();
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID?.trim();
  const messagingSenderId = process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID?.trim();

  if (!apiKey || !authDomain || !projectId || !appId) return null;

  return {
    apiKey,
    authDomain,
    projectId,
    appId,
    ...(messagingSenderId ? { messagingSenderId } : {}),
  };
}

/**
 * Whether the Google button can be offered at all. Pure env check (no Firebase
 * import) so callers can hide the option gracefully when config is missing.
 */
export function isGoogleConfigured(): boolean {
  return readGoogleFirebaseConfig() !== null;
}

export interface GoogleAuthLocationLike {
  host: string;
  protocol: string;
}

function isFirebaseHostedDomain(domain: string): boolean {
  const host = domain.trim().toLowerCase().replace(/:\d+$/, '');
  return (
    host === 'firebaseapp.com' ||
    host.endsWith('.firebaseapp.com') ||
    host === 'web.app' ||
    host.endsWith('.web.app')
  );
}

function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  const hostname = normalized.startsWith('[')
    ? normalized.slice(0, normalized.indexOf(']') + 1)
    : normalized.split(':')[0];
  return (
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]'
  );
}

function hostFromUrl(value: string | undefined): string | null {
  const raw = value?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.host.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Which Firebase authDomain to use for this page load.
 *
 * Browsers partition third-party storage, so the hidden helper iframe at
 * `<project>.firebaseapp.com/__/auth/iframe` cannot read the redirect result written by
 * the handler on that origin, and `getRedirectResult()` silently returns null. We proxy
 * `/__/auth/*` through this app (next.config.ts), so on the canonical HTTPS deployment we
 * point `authDomain` at our own host and the helper becomes same-origin.
 *
 * Localhost and preview hosts keep the Firebase-hosted helper because Google OAuth only
 * authorizes the production `/__/auth/handler` callback URI; their popup flow keeps
 * working unchanged. A non-Firebase authDomain already configured explicitly is used as-is.
 */
export function resolveGoogleAuthDomain(
  configuredAuthDomain: string,
  location: GoogleAuthLocationLike | null = typeof window !== 'undefined' ? window.location : null,
  appUrl: string | undefined = process.env.NEXT_PUBLIC_APP_URL,
): string {
  const configured = configuredAuthDomain.trim();
  if (!configured) return configured;
  if (!isFirebaseHostedDomain(configured)) return configured;
  if (!location) return configured;
  if (location.protocol !== 'https:') return configured;

  const host = location.host.trim().toLowerCase();
  if (!host || isLoopbackHost(host)) return configured;

  // Only switch the canonical public host to same-origin. Preview deployments (different
  // host) keep the Firebase-hosted helper so their popup sign-in keeps working.
  const configuredAppHost = hostFromUrl(appUrl);
  if (configuredAppHost && !isLoopbackHost(configuredAppHost) && configuredAppHost !== host) {
    return configured;
  }

  return host;
}

function isSameOriginAuthDomain(authDomain: string): boolean {
  if (typeof window === 'undefined' || window.location.protocol !== 'https:') return false;
  return authDomain.trim().toLowerCase() === window.location.host.toLowerCase();
}

const REDIRECT_PENDING_KEY = 'elo:google-redirect-pending';
const REDIRECT_PENDING_TTL_MS = 15 * 60_000;

/** Marks the tab as mid-redirect so a silent null result can surface a real error. */
function markRedirectPending(): void {
  try {
    window.sessionStorage.setItem(REDIRECT_PENDING_KEY, String(Date.now()));
  } catch {
    /* storage unavailable: nothing to mark */
  }
}

function clearRedirectPending(): void {
  try {
    window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
  } catch {
    /* storage unavailable */
  }
}

function consumeRedirectPending(): boolean {
  try {
    const raw = window.sessionStorage.getItem(REDIRECT_PENDING_KEY);
    if (!raw) return false;
    window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
    const startedAt = Number(raw);
    return Number.isFinite(startedAt) && Date.now() - startedAt < REDIRECT_PENDING_TTL_MS;
  } catch {
    return false;
  }
}

/** Clear the redirect-pending marker (after a redirect result was handled or failed). */
export function clearPendingGoogleRedirect(): void {
  clearRedirectPending();
}

/**
 * True while this tab is returning from a redirect sign-in and the result is still
 * being resolved (no mutation), so the UI can show a "finishing sign-in" state.
 */
export function hasPendingGoogleRedirect(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const raw = window.sessionStorage.getItem(REDIRECT_PENDING_KEY);
    if (!raw) return false;
    const startedAt = Number(raw);
    if (!Number.isFinite(startedAt) || Date.now() - startedAt >= REDIRECT_PENDING_TTL_MS) {
      window.sessionStorage.removeItem(REDIRECT_PENDING_KEY);
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

let firebaseAuthPromise: Promise<FirebaseAuthLike> | null = null;

/** Lazy singleton Firebase Auth for this page load. Only ever called from browser handlers. */
export async function getFirebaseAuth(): Promise<FirebaseAuthLike> {
  if (firebaseAuthPromise) return firebaseAuthPromise;

  const config = readGoogleFirebaseConfig();
  if (!config) {
    throw Object.assign(new Error('Google sign-in is not configured.'), {
      code: 'auth/configuration-not-found',
    });
  }

  const resolvedConfig: GoogleFirebaseConfig = {
    ...config,
    authDomain: resolveGoogleAuthDomain(config.authDomain),
  };

  const pending = (async () => {
    const [appSdk, authSdk] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const existing = appSdk.getApps().find((app) => app.name === APP_NAME);
    const app = existing ?? appSdk.initializeApp(resolvedConfig, APP_NAME);
    return authSdk.getAuth(app);
  })();

  firebaseAuthPromise = pending;

  try {
    return await pending;
  } catch (error) {
    // Let a later attempt retry cleanly (e.g. transient chunk load failure).
    if (firebaseAuthPromise === pending) firebaseAuthPromise = null;
    throw error;
  }
}

function readErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

function readErrorField(body: unknown): { code: string | null; message: string } {
  if (!body || typeof body !== 'object') return { code: null, message: '' };
  const envelope = (body as { error?: unknown }).error;
  if (!envelope || typeof envelope !== 'object') return { code: null, message: '' };
  const code = (envelope as { code?: unknown }).code;
  const message = (envelope as { message?: unknown }).message;
  return {
    code: typeof code === 'string' && code.trim() !== '' ? code.trim() : null,
    message: typeof message === 'string' && message.trim() !== '' ? message.trim() : '',
  };
}

/**
 * Best-effort local Firebase sign-out after Elo sign-out or account deletion. Only touches an
 * already-initialized app (never initializes Firebase for email/password users). Never throws
 * and never logs tokens.
 */
export async function signOutGoogleClient(): Promise<void> {
  if (!readGoogleFirebaseConfig()) return;
  try {
    const appSdk = await import('firebase/app');
    const existing = appSdk.getApps().find((app) => app.name === APP_NAME);
    if (!existing) return;
    const authSdk = await import('firebase/auth');
    await authSdk.signOut(authSdk.getAuth(existing));
  } catch {
    /* best-effort: never block Elo sign-out or account deletion */
  }
}

/**
 * Opens the Google account chooser in a popup. If the browser blocks popups
 * (or the environment can't support them) we fall back to a full-page redirect,
 * which is resolved on the next load by `resolveGoogleRedirect`.
 *
 * The redirect fallback only runs when the auth helper is same-origin (production):
 * on localhost/preview hosts the cross-origin helper would lose the result to browser
 * storage partitioning, so we surface the blocked-popup error instead of stranding
 * the learner on Google's page.
 */
export async function signInWithGooglePopup(): Promise<GooglePopupResult> {
  try {
    const [authSdk, auth] = await Promise.all([import('firebase/auth'), getFirebaseAuth()]);
    const provider = new authSdk.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      const credential = await authSdk.signInWithPopup(auth, provider);
      if (credential && credential.user) return { kind: 'user', user: credential.user };
      return { kind: 'error', code: 'auth/no-user' };
    } catch (error) {
      const code = readErrorCode(error);
      if (CANCELLED_CODES.has(code)) return { kind: 'cancelled' };
      if (REDIRECT_FALLBACK_CODES.has(code)) {
        const config = readGoogleFirebaseConfig();
        const resolvedDomain = config ? resolveGoogleAuthDomain(config.authDomain) : '';
        if (!isSameOriginAuthDomain(resolvedDomain)) {
          return { kind: 'error', code };
        }
        markRedirectPending();
        try {
          await authSdk.signInWithRedirect(auth, provider);
          return { kind: 'redirect' };
        } catch (redirectError) {
          clearRedirectPending();
          return { kind: 'error', code: readErrorCode(redirectError) || code };
        }
      }
      return { kind: 'error', code };
    }
  } catch (error) {
    return { kind: 'error', code: readErrorCode(error) };
  }
}

export type GoogleRedirectSignInResult = { ok: true } | { ok: false; code: string };

/**
 * Redirect-only Google sign-in. Used by the mobile handoff page where popups are unreliable
 * in Custom Tabs. Marks the redirect pending before leaving and clears it on failure.
 */
export async function signInWithGoogleRedirectOnly(): Promise<GoogleRedirectSignInResult> {
  try {
    const [authSdk, auth] = await Promise.all([import('firebase/auth'), getFirebaseAuth()]);
    const provider = new authSdk.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    markRedirectPending();
    try {
      await authSdk.signInWithRedirect(auth, provider);
      return { ok: true };
    } catch (error) {
      clearRedirectPending();
      return { ok: false, code: readErrorCode(error) };
    }
  } catch (error) {
    return { ok: false, code: readErrorCode(error) };
  }
}

/** Reads the result of a redirect sign-in, if this page load came back from one. Never throws. */
export async function resolveGoogleRedirect(): Promise<GoogleRedirectResult> {
  if (!isGoogleConfigured()) return { kind: 'none' };
  try {
    const [authSdk, auth] = await Promise.all([import('firebase/auth'), getFirebaseAuth()]);
    let credential: Awaited<ReturnType<typeof authSdk.getRedirectResult>>;
    try {
      credential = await authSdk.getRedirectResult(auth);
    } catch (error) {
      clearRedirectPending();
      return { kind: 'error', code: readErrorCode(error) };
    }
    if (credential && credential.user) {
      // Keep the pending marker until the token exchange finishes so the returning
      // page keeps showing its "finishing sign-in" state through the network call.
      return { kind: 'user', user: credential.user };
    }
    if (consumeRedirectPending()) {
      return { kind: 'error', code: 'auth/redirect-result-missing' };
    }
    return { kind: 'none' };
  } catch (error) {
    return { kind: 'error', code: readErrorCode(error) };
  }
}

/**
 * Swaps a Firebase user's ID token for Elo's cookie session via POST /api/auth/google.
 * The token is only ever placed in the request body; it is never logged or stored.
 */
export async function exchangeGoogleIdToken(user: FirebaseUserLike): Promise<GoogleExchangeResult> {
  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch (error) {
    const code = readErrorCode(error);
    return {
      ok: false,
      status: 0,
      code: code || null,
      message: googleErrorMessage({ status: 0, code }),
    };
  }

  if (!idToken) {
    return {
      ok: false,
      status: 0,
      code: null,
      message: googleErrorMessage({ status: 0 }),
    };
  }

  let res: Response;
  try {
    res = await fetch(API.auth.google, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
  } catch {
    return { ok: false, status: 0, code: null, message: googleErrorMessage({ status: 0 }) };
  }

  // A missing route behaves like the auth API being unreachable.
  if (res.status === 404) {
    return { ok: false, status: 404, code: null, message: googleErrorMessage({ status: 404 }) };
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const { code, message } = readErrorField(body);
    return { ok: false, status: res.status, code, message };
  }

  const data = body as GoogleAuthResponse | null;
  if (data && (data.status === 'signed_in' || data.status === 'confirm_email')) {
    return { ok: true, data };
  }

  return {
    ok: false,
    status: res.status,
    code: null,
    message: googleErrorMessage({}),
  };
}

let redirectOutcomePromise: Promise<GoogleRedirectOutcome> | null = null;

/**
 * Completes a redirect sign-in exactly once per page load: resolves the redirect
 * result, exchanges the ID token and reports a final outcome. Shared across the
 * AuthDialog remounts that happen when the dialog opens or closes.
 */
export function getGoogleRedirectOutcome(): Promise<GoogleRedirectOutcome> {
  if (redirectOutcomePromise) return redirectOutcomePromise;

  redirectOutcomePromise = (async (): Promise<GoogleRedirectOutcome> => {
    try {
      const resolved = await resolveGoogleRedirect();

      if (resolved.kind === 'none') return { kind: 'none' };

      if (resolved.kind === 'error') {
        return { kind: 'error', message: googleErrorMessage({ code: resolved.code }) };
      }

      const exchanged = await exchangeGoogleIdToken(resolved.user);
      if (!exchanged.ok) {
        return {
          kind: 'error',
          message: googleErrorMessage({
            status: exchanged.status,
            code: exchanged.code,
            message: exchanged.message,
          }),
        };
      }

      if (exchanged.data.status === 'signed_in') {
        return { kind: 'signed_in', data: exchanged.data };
      }

      return { kind: 'error', message: googleErrorMessage({}) };
    } finally {
      clearRedirectPending();
    }
  })();

  return redirectOutcomePromise;
}
