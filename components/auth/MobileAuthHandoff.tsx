'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { API, PAGES, type MobileSessionTokens } from '@/lib/contracts';
import {
  clearPendingGoogleRedirect,
  exchangeGoogleIdToken,
  hasPendingGoogleRedirect,
  isGoogleConfigured,
  resolveGoogleRedirect,
  signInWithGoogleRedirectOnly,
  type FirebaseUserLike,
} from '@/components/auth/googleAuth';
import { googleErrorMessage } from '@/components/auth/googleMessages';
import { GoogleGlyph } from '@/components/auth/GoogleGlyph';
import {
  buildMobileAuthReturnUrl,
  isAllowedMobileRedirect,
  isValidMobileAuthState,
  type MobileAuthCallbackTokens,
  type MobileAuthReturnTarget,
} from '@/lib/domain/mobileAuthHandoff';
import styles from './MobileAuthHandoff.module.css';

type Phase = 'restoring' | 'idle' | 'checking' | 'working' | 'done' | 'invalid';

interface HandoffLink {
  redirectUri: string;
  state: string;
  auto: boolean;
}

const HANDOFF_STORAGE_KEY = 'elo:mobile-auth-handoff';
const AUTO_ATTEMPT_KEY = 'elo:mobile-auth-auto-attempt';
const AUTO_ATTEMPT_TTL_MS = 15 * 60_000;

const GOOGLE_FALLBACK =
  "Google sign-in didn't work just now. Try again, or use email and password.";
const GOOGLE_NOT_CONFIGURED =
  "Google sign-in isn't available right now. Use email and password in the app instead.";
const CONFIRM_MESSAGE =
  'Your Google email needs confirmation before you can sign in. Use email and password in the app instead.';
const HANDOFF_MISSING =
  "Google signed in, but the mobile handoff isn't available on this server yet. Try again shortly.";
const HANDOFF_EXPIRED =
  'Your sign-in session expired before we could finish. Tap Continue with Google and try again.';
const HANDOFF_CSRF =
  "We couldn't verify that sign-in request. Tap Continue with Google and try again.";
const HANDOFF_FAILED =
  "Google signed in, but Elo couldn't finish connecting the app. Try again, or use email and password.";
const NETWORK_ERROR = "Couldn't reach Elo. Check your connection and try again.";

/* Module-scope guards: resolve a returning Firebase redirect and auto-start at most once per
   page load (React StrictMode re-runs mount effects in dev). */
let redirectRun = false;
let autoRun = false;

function parseHandoff(redirectUri: unknown, state: unknown, auto: unknown): HandoffLink | null {
  if (typeof redirectUri !== 'string' || typeof state !== 'string') return null;
  const cleanRedirect = redirectUri.trim();
  const cleanState = state.trim();
  if (!isAllowedMobileRedirect(cleanRedirect) || !isValidMobileAuthState(cleanState)) return null;
  return { redirectUri: cleanRedirect, state: cleanState, auto: auto === true };
}

function storeHandoff(link: HandoffLink): void {
  try {
    window.sessionStorage.setItem(HANDOFF_STORAGE_KEY, JSON.stringify(link));
  } catch {
    /* storage unavailable: the query params survive on redirects that keep them */
  }
}

function readStoredHandoff(autoDefault: boolean): HandoffLink | null {
  try {
    const raw = window.sessionStorage.getItem(HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return parseHandoff(parsed.redirectUri, parsed.state, parsed.auto === true || autoDefault);
  } catch {
    return null;
  }
}

function clearStoredHandoff(): void {
  try {
    window.sessionStorage.removeItem(HANDOFF_STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

function markAutoAttempt(): void {
  try {
    window.sessionStorage.setItem(AUTO_ATTEMPT_KEY, String(Date.now()));
  } catch {
    /* storage unavailable */
  }
}

function consumeAutoAttempt(): boolean {
  try {
    const raw = window.sessionStorage.getItem(AUTO_ATTEMPT_KEY);
    if (!raw) return false;
    window.sessionStorage.removeItem(AUTO_ATTEMPT_KEY);
    const startedAt = Number(raw);
    return Number.isFinite(startedAt) && Date.now() - startedAt < AUTO_ATTEMPT_TTL_MS;
  } catch {
    return false;
  }
}

function clearAutoAttempt(): void {
  try {
    window.sessionStorage.removeItem(AUTO_ATTEMPT_KEY);
  } catch {
    /* storage unavailable */
  }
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

type ExchangeResult =
  | { ok: true; tokens: MobileAuthCallbackTokens }
  | { ok: false; message: string };

/**
 * POST /api/auth/mobile/exchange — authenticated by the normal browser cookie session only
 * (same-origin fetch, credentials included, no Authorization header, no body) → mobile tokens.
 */
async function exchangeMobileSession(): Promise<ExchangeResult> {
  let res: Response;
  try {
    res = await fetch(API.auth.mobile.exchange, {
      method: 'POST',
      credentials: 'include',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
  } catch {
    return { ok: false, message: NETWORK_ERROR };
  }

  if (res.status === 404) return { ok: false, message: HANDOFF_MISSING };

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const { message } = readErrorField(body);
    if (res.status === 401) return { ok: false, message: HANDOFF_EXPIRED };
    if (res.status === 403) return { ok: false, message: HANDOFF_CSRF };
    if (res.status === 429) {
      return {
        ok: false,
        message: message || 'Too many sign-in attempts. Wait a minute and try again.',
      };
    }
    if (res.status >= 500) {
      return {
        ok: false,
        message: message || "Elo couldn't finish connecting the app just now. Try again in a moment.",
      };
    }
    return { ok: false, message: message || HANDOFF_FAILED };
  }

  const data = body as Partial<MobileSessionTokens> | null;
  const accessToken = typeof data?.accessToken === 'string' ? data.accessToken.trim() : '';
  const refreshToken = typeof data?.refreshToken === 'string' ? data.refreshToken.trim() : '';
  const expiresInRaw =
    typeof data?.expiresIn === 'number' && Number.isFinite(data.expiresIn) && data.expiresIn > 0
      ? Math.floor(data.expiresIn)
      : 0;
  const expiresAtRaw =
    typeof data?.expiresAt === 'number' && Number.isFinite(data.expiresAt) && data.expiresAt > 0
      ? Math.round(data.expiresAt)
      : 0;
  if (!accessToken || !refreshToken) return { ok: false, message: HANDOFF_FAILED };

  const expiresIn = expiresInRaw || 3600;
  const expiresAt = expiresAtRaw || Date.now() + expiresIn * 1000;
  const tokenType =
    typeof data?.tokenType === 'string' && data.tokenType.trim().toLowerCase() === 'bearer'
      ? 'bearer'
      : 'bearer';

  return {
    ok: true,
    tokens: { accessToken, refreshToken, expiresAt, expiresIn, tokenType },
  };
}

export interface MobileAuthHandoffProps {
  /** Allow-listed app redirect URI; empty while restoring from sessionStorage. */
  redirectUri: string;
  /** Opaque state nonce; empty while restoring from sessionStorage. */
  state: string;
  /** Auto-start the Google redirect once on mount (mobile app sends auto=1). */
  auto?: boolean;
  googleReady: boolean;
}

/**
 * Google sign-in handoff card for /auth/mobile. Uses redirect-only Firebase sign-in (no popups),
 * stores the return link across the redirect, exchanges the cookie session for mobile bearer
 * tokens and returns to the native app with an intent URL on Android or the scheme URL elsewhere.
 */
export function MobileAuthHandoff({
  redirectUri,
  state,
  auto = false,
  googleReady,
}: MobileAuthHandoffProps) {
  const initialLink = parseHandoff(redirectUri, state, auto);
  const [handoff, setHandoff] = useState<HandoffLink | null>(initialLink);
  const [phase, setPhase] = useState<Phase>(() => {
    if (initialLink) return 'idle';
    if (redirectUri.trim() && state.trim()) return 'invalid';
    return 'restoring';
  });
  const [error, setError] = useState<string | null>(googleReady ? null : GOOGLE_NOT_CONFIGURED);
  const [doneTarget, setDoneTarget] = useState<MobileAuthReturnTarget | null>(null);
  const startedRef = useRef(false);

  const finishWithUser = useCallback(async (user: FirebaseUserLike, link: HandoffLink) => {
    setPhase('working');
    setError(null);

    const exchanged = await exchangeGoogleIdToken(user);
    if (!exchanged.ok) {
      clearPendingGoogleRedirect();
      setPhase('idle');
      setError(
        googleErrorMessage({
          status: exchanged.status,
          code: exchanged.code,
          message: exchanged.message,
        }),
      );
      return;
    }
    if (exchanged.data.status !== 'signed_in') {
      clearPendingGoogleRedirect();
      setPhase('idle');
      setError(CONFIRM_MESSAGE);
      return;
    }

    const mobile = await exchangeMobileSession();
    if (!mobile.ok) {
      clearPendingGoogleRedirect();
      setPhase('idle');
      setError(mobile.message);
      return;
    }

    let target: MobileAuthReturnTarget;
    try {
      target = buildMobileAuthReturnUrl({
        redirectUri: link.redirectUri,
        state: link.state,
        tokens: mobile.tokens,
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      });
    } catch {
      clearPendingGoogleRedirect();
      setPhase('idle');
      setError(HANDOFF_FAILED);
      return;
    }

    clearStoredHandoff();
    clearAutoAttempt();
    clearPendingGoogleRedirect();
    setDoneTarget(target);
    setPhase('done');
    /* Hand the tokens back to the native app. Android uses an intent URL for Chrome Custom Tabs;
       the "Open Elo" button stays visible as a user-gesture fallback. */
    try {
      window.location.replace(target.url);
    } catch {
      /* the fallback "Open Elo" link stays visible */
    }
  }, []);

  const startRedirect = useCallback(
    async (link: HandoffLink) => {
      if (!googleReady || !isGoogleConfigured()) {
        setPhase('idle');
        setError(GOOGLE_NOT_CONFIGURED);
        return;
      }
      setError(null);
      setPhase('working');
      storeHandoff(link);
      markAutoAttempt();
      const result = await signInWithGoogleRedirectOnly();
      if (!result.ok) {
        clearAutoAttempt();
        setPhase('idle');
        setError(googleErrorMessage({ code: result.code }));
      }
    },
    [googleReady],
  );

  // Mount once: resolve/restore the handoff link, read any returning redirect result, then
  // auto-start the redirect when auto=1 and nothing was returned.
  useEffect(() => {
    if (redirectRun) return;
    redirectRun = true;
    void (async () => {
      let link = initialLink;
      if (!link) {
        if (redirectUri.trim() && state.trim()) {
          clearStoredHandoff();
          setPhase('invalid');
          return;
        }
        const stored = readStoredHandoff(auto);
        if (!stored) {
          clearStoredHandoff();
          setPhase('invalid');
          return;
        }
        link = stored;
        setHandoff(stored);
        setPhase('idle');
      }

      if (!googleReady) {
        setError(GOOGLE_NOT_CONFIGURED);
        setPhase('idle');
        return;
      }

      try {
        if (hasPendingGoogleRedirect()) setPhase('checking');
        const resolved = await resolveGoogleRedirect();
        if (resolved.kind === 'error') {
          clearAutoAttempt();
          setPhase('idle');
          setError(googleErrorMessage({ code: resolved.code }));
          return;
        }
        if (resolved.kind === 'user') {
          clearAutoAttempt();
          await finishWithUser(resolved.user, link);
          return;
        }
        setPhase('idle');
        if (link.auto && !autoRun && isGoogleConfigured()) {
          if (consumeAutoAttempt()) {
            setPhase('idle');
            setError(googleErrorMessage({ code: 'auth/redirect-result-missing' }));
            return;
          }
          autoRun = true;
          await startRedirect(link);
        } else {
          clearAutoAttempt();
        }
      } catch {
        clearAutoAttempt();
        setPhase('idle');
        setError(GOOGLE_FALLBACK);
      }
    })();
    // Mount-only initialization; guards prevent reruns across StrictMode.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleGoogle() {
    if (
      phase === 'restoring' ||
      phase === 'invalid' ||
      phase === 'checking' ||
      phase === 'working' ||
      phase === 'done' ||
      startedRef.current
    ) {
      return;
    }
    if (!handoff) return;
    setError(null);
    startedRef.current = true;
    try {
      await startRedirect(handoff);
    } catch {
      clearAutoAttempt();
      setPhase('idle');
      setError(GOOGLE_FALLBACK);
    } finally {
      startedRef.current = false;
    }
  }

  if (phase === 'restoring') {
    return (
      <>
        <p className={styles.kicker}>Google sign-in</p>
        <h1 className={styles.title}>Checking sign-in…</h1>
      </>
    );
  }

  if (phase === 'invalid') {
    return (
      <>
        <p className={styles.kicker}>Google sign-in</p>
        <h1 className={styles.title}>This sign-in link is incomplete.</h1>
        <p className={styles.copy} role="alert" data-testid="mobile-auth-invalid">
          Open the Elo app and tap &ldquo;Continue with Google&rdquo; again to get a fresh link.
          You can close this tab.
        </p>
        <Link href={PAGES.landing} className={styles.link}>
          Back to Elo
        </Link>
      </>
    );
  }

  if (phase === 'done' && doneTarget) {
    return (
      <>
        <p className={styles.kicker}>Signed in</p>
        <h1 className={styles.title}>Signed in.</h1>
        <p className={styles.copy}>Tap below to return to Elo.</p>
        <a
          href={doneTarget.url}
          className={styles.googleButton}
          data-testid="mobile-auth-open-app"
        >
          Open Elo
        </a>
        <Link href={PAGES.landing} className={styles.link}>
          Back to Elo
        </Link>
      </>
    );
  }

  const busy = phase === 'checking' || phase === 'working';
  return (
    <>
      <p className={styles.kicker}>Google sign-in</p>
      <h1 className={styles.title}>Continue with Google.</h1>
      <p className={styles.copy}>
        Finish signing in for the Elo app. You&apos;ll go straight back to where you left off.
      </p>
      {error ? (
        <p className={styles.error} role="alert" data-testid="mobile-auth-error">
          {error}
        </p>
      ) : null}
      {googleReady ? (
        <button
          type="button"
          className={styles.googleButton}
          data-testid="mobile-auth-google"
          onClick={() => void handleGoogle()}
          disabled={busy}
          aria-busy={busy}
        >
          <GoogleGlyph className={styles.googleGlyph} />
          <span>
            {phase === 'checking'
              ? 'Checking sign-in…'
              : phase === 'working'
                ? 'Opening Google…'
                : error
                  ? 'Try again'
                  : 'Continue with Google'}
          </span>
        </button>
      ) : null}
      <Link href={PAGES.landing} className={styles.link}>
        Back to Elo
      </Link>
      <p className={styles.fine}>Trouble signing in? Use email and password in the Elo app instead.</p>
    </>
  );
}
