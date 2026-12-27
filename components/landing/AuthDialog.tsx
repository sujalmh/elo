'use client';

import { useEffect, useRef, useState } from 'react';
import type { FormEvent, MouseEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  API,
  PAGES,
  type AuthResponse,
  type LoginRequest,
  type SignupRequest,
} from '@/lib/contracts';
import { Button } from '@/components/ui/Button';
import {
  exchangeGoogleIdToken,
  getGoogleRedirectOutcome,
  hasPendingGoogleRedirect,
  isGoogleConfigured,
  signInWithGooglePopup,
  type GoogleRedirectOutcome,
} from '@/components/auth/googleAuth';
import { GOOGLE_CANCELLED_MESSAGE, googleErrorMessage } from '@/components/auth/googleMessages';
import styles from './AuthDialog.module.css';

export type AuthMode = 'signup' | 'signin';

export interface AuthDialogProps {
  /** null = closed; otherwise the dialog opens on this tab. */
  mode: AuthMode | null;
  onClose: () => void;
  /**
   * Optional handler for a completed sign-in/sign-up. When provided it runs instead of the
   * default router.push/router.refresh so callers (e.g. the invite landing) can route onward.
   */
  onSignedIn?: (res: Extract<AuthResponse, { status: 'signed_in' }>) => void;
  /**
   * Optional handler to open the dialog when a redirect-based Google sign-in returns with
   * an error while the dialog is closed, so the learner actually sees what went wrong.
   */
  onAuthRequested?: (mode: AuthMode) => void;
}

const NETWORK_ERROR = "Couldn't reach Elo. Check your connection and try again.";
const SIGNUP_FALLBACK = "We couldn't create your account. Check your details and try again.";
const SIGNIN_FALLBACK = "We couldn't sign you in. Check your email and password and try again.";
const CONFIRM_NOTICE = 'Check your email to confirm your account, then sign in.';
const GOOGLE_NOT_CONFIGURED =
  "Google sign-in isn't available right now. Use email and password instead.";
const GOOGLE_FALLBACK = "Google sign-in didn't work just now. Try again, or use email and password.";

/*
 * Redirect sign-in bookkeeping (module scope, one page load).
 * AuthDialogBody remounts whenever the dialog opens or closes, so the redirect
 * result is resolved once, cached here, and handed to whichever instance is
 * currently mounted. Routing happens at most once.
 */
let redirectStarted = false;
let redirectOutcome: GoogleRedirectOutcome | null = null;
let redirectApplied = false;
let pendingGoogleRedirectError: string | null = null;
const redirectSubscribers = new Set<(outcome: GoogleRedirectOutcome) => void>();

function publishRedirectOutcome(outcome: GoogleRedirectOutcome) {
  for (const subscriber of Array.from(redirectSubscribers)) subscriber(outcome);
}

/** Inline four-colour Google "G" mark. Decorative; the button label carries the meaning. */
function GoogleGlyph() {
  return (
    <svg
      className={styles.googleGlyph}
      width="18"
      height="18"
      viewBox="0 0 48 48"
      aria-hidden="true"
      focusable="false"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}


function readServerMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

/**
 * Native <dialog> auth card for / — plain underlined tabs, real POST to
 * /api/auth/signup or /api/auth/login. Never fakes success; every failure
 * shows an inline role="alert" message.
 */
export function AuthDialog(props: AuthDialogProps) {
  // Remount the dialog body whenever the requested mode changes (closed → signup/signin,
  // or switching tabs on open) so the visible tab and fields always start in sync with
  // the mode that opened the dialog.
  return <AuthDialogBody key={props.mode ?? 'closed'} {...props} />;
}

function AuthDialogBody({ mode, onClose, onSignedIn, onAuthRequested }: AuthDialogProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<AuthMode>(mode ?? 'signup');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [age18, setAge18] = useState(false);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [googleRedirectChecking, setGoogleRedirectChecking] = useState(false);
  const [googleReady, setGoogleReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const busy = loading || googleLoading;

  const modeRef = useRef<AuthMode | null>(mode);
  modeRef.current = mode;

  // Switch the visible tab in the same render that `mode` changes, so opening
  // the dialog in sign-in mode never flashes the sign-up form.
  const [prevMode, setPrevMode] = useState<AuthMode | null>(mode);
  if (mode !== prevMode) {
    setPrevMode(mode);
    if (mode) setTab(mode);
  }

  // Reset transient state whenever the dialog is opened or closed.
  useEffect(() => {
    if (mode) {
      setError(pendingGoogleRedirectError);
      pendingGoogleRedirectError = null;
      setNotice(null);
      setLoading(false);
      setGoogleLoading(false);
    } else {
      setError(null);
      setNotice(null);
      setLoading(false);
      setGoogleLoading(false);
      setPassword('');
      setAge18(false);
      setConsent(false);
      setTab('signup');
    }
  }, [mode]);

  // Only offer "Continue with Google" when the public Firebase web config exists.
  // Read after mount so server and client HTML always match.
  useEffect(() => {
    setGoogleReady(isGoogleConfigured());
  }, []);

  // Completes a redirect-based Google sign-in (popup fallback) exactly once per
  // page load. Runs even while the dialog is closed because the landing page keeps
  // AuthDialog mounted; a returned user is routed straight to onboarding/today.
  useEffect(() => {
    function applyOutcome(outcome: GoogleRedirectOutcome) {
      if (outcome.kind === 'none') {
        setGoogleRedirectChecking(false);
        return;
      }
      if (outcome.kind === 'error') {
        setGoogleRedirectChecking(false);
        if (modeRef.current) {
          setError(outcome.message);
        } else {
          pendingGoogleRedirectError = outcome.message;
          onAuthRequested?.('signin');
        }
        return;
      }
      if (redirectApplied) return;
      redirectApplied = true;
      // Keep the overlay up through the route handoff so the landing page never
      // flashes back while the next route loads.
      setGoogleRedirectChecking(true);
      setError(null);
      setNotice(null);
      setGoogleLoading(true);
      finishSignedIn(outcome.data);
    }

    function onOutcome(outcome: GoogleRedirectOutcome) {
      applyOutcome(outcome);
    }

    redirectSubscribers.add(onOutcome);
    if (redirectOutcome) {
      if (redirectOutcome.kind !== 'none') applyOutcome(redirectOutcome);
    } else if (!redirectStarted) {
      redirectStarted = true;
      if (hasPendingGoogleRedirect()) setGoogleRedirectChecking(true);
      void getGoogleRedirectOutcome().then((outcome) => {
        redirectOutcome = outcome;
        publishRedirectOutcome(outcome);
      });
    } else if (hasPendingGoogleRedirect()) {
      // Remounted while an earlier redirect resolution is still in flight.
      setGoogleRedirectChecking(true);
    }

    return () => {
      redirectSubscribers.delete(onOutcome);
    };
    // Runs once per mounted dialog body; helpers read refs/module state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open/close the native modal in step with the `mode` prop.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (mode) {
      if (!dialog.open) {
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      }
    } else if (dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [mode]);

  function switchTab(next: AuthMode) {
    if (busy || next === tab) return;
    setTab(next);
    setError(null);
    setNotice(null);
  }

  /** Shared post-auth handoff for email and Google: caller hook, or the standard redirect. */
  function finishSignedIn(data: Extract<AuthResponse, { status: 'signed_in' }>) {
    if (onSignedIn) {
      onSignedIn(data);
      return; // keep the buttons busy while the caller routes onward
    }
    const target =
      data.nextPath ||
      (data.crew
        ? data.needsOnboarding
          ? PAGES.onboarding
          : PAGES.today
        : PAGES.onboarding);
    router.push(target);
    router.refresh();
    return; // keep the buttons busy while the next route loads
  }

  async function handleGoogle() {
    if (busy) return;
    setError(null);
    setNotice(null);

    if (!googleReady || !isGoogleConfigured()) {
      setError(GOOGLE_NOT_CONFIGURED);
      return;
    }

    setGoogleLoading(true);
    try {
      const popup = await signInWithGooglePopup();

      if (popup.kind === 'cancelled') {
        setError(GOOGLE_CANCELLED_MESSAGE);
        setGoogleLoading(false);
        return;
      }

      if (popup.kind === 'redirect') {
        return; // keep the busy label while the browser navigates to Google
      }

      if (popup.kind === 'error') {
        setError(googleErrorMessage({ code: popup.code }));
        setGoogleLoading(false);
        return;
      }

      const exchanged = await exchangeGoogleIdToken(popup.user);
      if (!exchanged.ok) {
        setError(
          googleErrorMessage({
            status: exchanged.status,
            code: exchanged.code,
            message: exchanged.message,
          }),
        );
        setGoogleLoading(false);
        return;
      }

      if (exchanged.data.status === 'confirm_email') {
        setNotice(CONFIRM_NOTICE);
        setGoogleLoading(false);
        return;
      }

      finishSignedIn(exchanged.data);
    } catch {
      setError(GOOGLE_FALLBACK);
      setGoogleLoading(false);
    }
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;

    const isSignup = tab === 'signup';
    setError(null);
    setNotice(null);

    const cleanEmail = email.trim();
    const cleanName = displayName.trim();

    if (!cleanEmail || !password) {
      setError(isSignup ? 'Enter your email and choose a password.' : 'Enter your email and password.');
      return;
    }
    if (isSignup) {
      if (cleanName.length < 2 || cleanName.length > 24) {
        setError('Display name must be 2 to 24 characters.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (!age18 || !consent) {
        setError('Please confirm you are 18 or older and agree to the Data & Privacy notice.');
        return;
      }
    }

    setLoading(true);

    const payload: SignupRequest | LoginRequest = isSignup
      ? { email: cleanEmail, password, displayName: cleanName, consent: true, age18: true }
      : { email: cleanEmail, password };

    let res: Response;
    try {
      res = await fetch(isSignup ? API.auth.signup : API.auth.login, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch {
      setError(NETWORK_ERROR);
      setLoading(false);
      return;
    }

    if (res.status === 404) {
      setError(NETWORK_ERROR);
      setLoading(false);
      return;
    }

    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }

    if (!res.ok) {
      setError(readServerMessage(body) ?? (isSignup ? SIGNUP_FALLBACK : SIGNIN_FALLBACK));
      setLoading(false);
      return;
    }

    const data = body as AuthResponse | null;

    if (data && data.status === 'confirm_email') {
      setNotice(CONFIRM_NOTICE);
      setPassword('');
      setLoading(false);
      return;
    }

    if (data && data.status === 'signed_in') {
      finishSignedIn(data);
      return; // keep the button busy while the next route loads
    }

    setError(isSignup ? SIGNUP_FALLBACK : SIGNIN_FALLBACK);
    setLoading(false);
  }

  const errorBox = error ? (
    <p className={styles.error} role="alert" data-testid="auth-error">
      {error}
    </p>
  ) : null;

  const noticeBox = notice ? (
    <p className={styles.notice} role="status">
      {notice}
    </p>
  ) : null;

  return (
    <>
      {googleRedirectChecking ? (
        <div
          className={styles.googleReturnOverlay}
          role="status"
          aria-live="assertive"
          aria-busy="true"
          data-testid="google-redirect-loading"
        >
          <div className={styles.googleReturnCard}>
            <span className={styles.googleReturnSpinner} aria-hidden="true" />
            <p className={styles.googleReturnTitle}>Finishing Google sign-in…</p>
            <p className={styles.googleReturnCopy}>
              Hang on a moment — you&apos;re being signed in. No need to try again.
            </p>
          </div>
        </div>
      ) : null}
      <dialog
        ref={dialogRef}
        className={styles.dialog}
        aria-labelledby="auth-title"
        onClose={onClose}
        onClick={handleBackdropClick}
      >
      <div className={styles.card}>
        <button type="button" className={styles.close} aria-label="Close" onClick={onClose}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>

        <h2 id="auth-title" className={styles.title}>
          Welcome to Elo
        </h2>

        <div className={styles.tabs} role="tablist" aria-label="Account">
          <button
            type="button"
            role="tab"
            id="auth-tab-signup"
            aria-selected={tab === 'signup'}
            aria-controls="auth-panel"
            className={[styles.tab, tab === 'signup' ? styles.tabActive : ''].filter(Boolean).join(' ')}
            onClick={() => switchTab('signup')}
            disabled={busy}
          >
            Create account
          </button>
          <button
            type="button"
            role="tab"
            id="auth-tab-signin"
            aria-selected={tab === 'signin'}
            aria-controls="auth-panel"
            className={[styles.tab, tab === 'signin' ? styles.tabActive : ''].filter(Boolean).join(' ')}
            onClick={() => switchTab('signin')}
            disabled={busy}
          >
            Sign in
          </button>
        </div>

        <div
          id="auth-panel"
          role="tabpanel"
          aria-labelledby={tab === 'signup' ? 'auth-tab-signup' : 'auth-tab-signin'}
        >
          {errorBox}
          {noticeBox}

          {googleReady ? (
            <div className={styles.googleBlock}>
              <button
                type="button"
                className={styles.googleButton}
                data-testid="auth-google"
                onClick={() => void handleGoogle()}
                disabled={busy}
                aria-busy={googleLoading}
              >
                <GoogleGlyph />
                <span>{googleLoading ? 'Opening Google…' : 'Continue with Google'}</span>
              </button>
              <div className={styles.divider}>
                <span className={styles.dividerText}>or use email</span>
              </div>
            </div>
          ) : null}

          {tab === 'signup' ? (
            <form className={styles.form} onSubmit={handleSubmit}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="signup-name">
                  Display name
                </label>
                <input
                  id="signup-name"
                  name="displayName"
                  className={styles.input}
                  type="text"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={24}
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  disabled={busy}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="signup-email">
                  Email
                </label>
                <input
                  id="signup-email"
                  name="email"
                  className={styles.input}
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={busy}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="signup-password">
                  Password
                </label>
                <input
                  id="signup-password"
                  name="password"
                  className={styles.input}
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                />
              </div>

              <label className={styles.check}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={age18}
                  onChange={(event) => setAge18(event.target.checked)}
                  disabled={busy}
                  required
                />
                <span>I am 18 or older.</span>
              </label>

              <label className={styles.check}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={consent}
                  onChange={(event) => setConsent(event.target.checked)}
                  disabled={busy}
                  required
                />
                <span>
                  I agree to the{' '}
                  <Link
                    href={PAGES.privacy}
                    className={styles.inlineLink}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Data &amp; Privacy notice
                  </Link>
                  .
                </span>
              </label>

              <Button type="submit" variant="primary" size="md" full disabled={busy}>
                {loading ? 'Creating your account…' : 'Create my account'}
              </Button>
            </form>
          ) : (
            <form className={styles.form} onSubmit={handleSubmit}>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="signin-email">
                  Email
                </label>
                <input
                  id="signin-email"
                  name="email"
                  className={styles.input}
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  disabled={busy}
                />
              </div>

              <div className={styles.field}>
                <label className={styles.label} htmlFor="signin-password">
                  Password
                </label>
                <input
                  id="signin-password"
                  name="password"
                  className={styles.input}
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  disabled={busy}
                />
              </div>

              <Button type="submit" variant="primary" size="md" full disabled={busy}>
                {loading ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          )}
          </div>
        </div>
      </dialog>
    </>
  );
}
