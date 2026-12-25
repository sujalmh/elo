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
}

const NETWORK_ERROR = "Couldn't reach Elo. Check your connection and try again.";
const SIGNUP_FALLBACK = "We couldn't create your account. Check your details and try again.";
const SIGNIN_FALLBACK = "We couldn't sign you in. Check your email and password and try again.";
const CONFIRM_NOTICE = 'Check your email to confirm your account, then sign in.';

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

function AuthDialogBody({ mode, onClose, onSignedIn }: AuthDialogProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<AuthMode>(mode ?? 'signup');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [age18, setAge18] = useState(false);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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
      setError(null);
      setNotice(null);
      setLoading(false);
    } else {
      setError(null);
      setNotice(null);
      setLoading(false);
      setPassword('');
      setAge18(false);
      setConsent(false);
      setTab('signup');
    }
  }, [mode]);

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
    if (loading || next === tab) return;
    setTab(next);
    setError(null);
    setNotice(null);
  }

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === dialogRef.current) onClose();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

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
      if (onSignedIn) {
        onSignedIn(data);
        return; // keep the button busy while the caller routes onward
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
      return; // keep the button busy while the next route loads
    }

    setError(isSignup ? SIGNUP_FALLBACK : SIGNIN_FALLBACK);
    setLoading(false);
  }

  const errorBox = error ? (
    <p className={styles.error} role="alert">
      {error}
    </p>
  ) : null;

  const noticeBox = notice ? (
    <p className={styles.notice} role="status">
      {notice}
    </p>
  ) : null;

  return (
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
            disabled={loading}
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
            disabled={loading}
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
                  disabled={loading}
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
                  disabled={loading}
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
                  disabled={loading}
                />
              </div>

              <label className={styles.check}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={age18}
                  onChange={(event) => setAge18(event.target.checked)}
                  disabled={loading}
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
                  disabled={loading}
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

              <Button type="submit" variant="primary" size="md" full disabled={loading}>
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
                  disabled={loading}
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
                  disabled={loading}
                />
              </div>

              <Button type="submit" variant="primary" size="md" full disabled={loading}>
                {loading ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          )}
        </div>
      </div>
    </dialog>
  );
}
