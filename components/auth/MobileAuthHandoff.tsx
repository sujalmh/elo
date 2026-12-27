'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { API, PAGES, type MobileSessionTokens } from '@/lib/contracts';
import {
  exchangeGoogleIdToken,
  hasPendingGoogleRedirect,
  isGoogleConfigured,
  resolveGoogleRedirect,
  signInWithGooglePopup,
  type FirebaseUserLike,
} from '@/components/auth/googleAuth';
import { GOOGLE_CANCELLED_MESSAGE, googleErrorMessage } from '@/components/auth/googleMessages';
import { GoogleGlyph } from '@/components/auth/GoogleGlyph';
import {
  buildMobileAuthCallbackUrl,
  type MobileAuthCallbackTokens,
} from '@/lib/domain/mobileAuthHandoff';
import styles from './MobileAuthHandoff.module.css';

type Phase = 'idle' | 'checking' | 'working' | 'done';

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

/* Module-scope guard: resolve a returning Firebase redirect at most once per page load
   (React StrictMode re-runs mount effects in dev). */
let redirectRun = false;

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
  redirectUri: string;
  state: string;
  googleReady: boolean;
}

/**
 * "Continue with Google" card for the public /auth/mobile handoff page. Completes the existing
 * Firebase Google flow, bridges into the browser cookie session (/api/auth/google), exchanges it
 * for mobile bearer tokens (/api/auth/mobile/exchange) and redirects back to the native app with
 * the tokens + state in the URL.
 */
export function MobileAuthHandoff({ redirectUri, state, googleReady }: MobileAuthHandoffProps) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<string | null>(googleReady ? null : GOOGLE_NOT_CONFIGURED);
  const [doneUrl, setDoneUrl] = useState<string | null>(null);
  const startedRef = useRef(false);

  const finishWithUser = useCallback(
    async (user: FirebaseUserLike) => {
      setPhase('working');
      setError(null);

      const exchanged = await exchangeGoogleIdToken(user);
      if (!exchanged.ok) {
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
        setPhase('idle');
        setError(CONFIRM_MESSAGE);
        return;
      }

      const mobile = await exchangeMobileSession();
      if (!mobile.ok) {
        setPhase('idle');
        setError(mobile.message);
        return;
      }

      let target: string;
      try {
        target = buildMobileAuthCallbackUrl(redirectUri, state, mobile.tokens);
      } catch {
        setPhase('idle');
        setError(HANDOFF_FAILED);
        return;
      }

      setDoneUrl(target);
      setPhase('done');
      /* Hand the tokens back to the native app (elo:// or exp:// deep link). If Chrome blocks
         the automatic scheme launch, the "Open Elo" button stays on screen as a fallback. */
      try {
        window.location.replace(target);
      } catch {
        /* the fallback "Open Elo" link stays visible */
      }
    },
    [redirectUri, state],
  );

  // Returning from the Firebase redirect fallback: resolve the result once per page load.
  useEffect(() => {
    if (!googleReady || redirectRun) return;
    redirectRun = true;
    void (async () => {
      try {
        if (hasPendingGoogleRedirect()) setPhase('checking');
        const resolved = await resolveGoogleRedirect();
        if (resolved.kind === 'none') {
          setPhase('idle');
          return;
        }
        if (resolved.kind === 'error') {
          setPhase('idle');
          setError(googleErrorMessage({ code: resolved.code }));
          return;
        }
        await finishWithUser(resolved.user);
      } catch {
        setPhase('idle');
        setError(GOOGLE_FALLBACK);
      }
    })();
  }, [googleReady, finishWithUser]);

  async function handleGoogle() {
    if (phase === 'checking' || phase === 'working' || phase === 'done' || startedRef.current) return;
    setError(null);
    if (!googleReady || !isGoogleConfigured()) {
      setError(GOOGLE_NOT_CONFIGURED);
      return;
    }
    startedRef.current = true;
    setPhase('working');
    try {
      const popup = await signInWithGooglePopup();
      if (popup.kind === 'cancelled') {
        setPhase('idle');
        setError(GOOGLE_CANCELLED_MESSAGE);
        return;
      }
      if (popup.kind === 'redirect') {
        // Keep the busy label while the browser navigates to Google; the page resolves the
        // redirect result on return via resolveGoogleRedirect above.
        return;
      }
      if (popup.kind === 'error') {
        setPhase('idle');
        setError(googleErrorMessage({ code: popup.code }));
        return;
      }
      await finishWithUser(popup.user);
    } catch {
      setPhase('idle');
      setError(GOOGLE_FALLBACK);
    } finally {
      startedRef.current = false;
    }
  }

  if (phase === 'done') {
    return (
      <>
        <p className={styles.kicker}>Signed in</p>
        <h1 className={styles.title}>Opening Elo…</h1>
        <p className={styles.copy}>
          If the app didn&apos;t open by itself, tap the button below. You can close this tab
          afterwards.
        </p>
        {doneUrl ? (
          <a href={doneUrl} className={styles.googleButton} data-testid="mobile-auth-open-app">
            <GoogleGlyph className={styles.googleGlyph} />
            <span>Open Elo</span>
          </a>
        ) : null}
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
