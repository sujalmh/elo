'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  API,
  PAGES,
  type InvitePreviewResponse,
  type JoinCrewRequest,
  type JoinCrewResponse,
} from '@/lib/contracts';
import { Wordmark } from '@/components/brand/Wordmark';
import { Kite, Rosette, Star4 } from '@/components/brand/Motifs';
import { Button, ButtonLink } from '@/components/ui/Button';
import { AuthDialog, type AuthMode } from '@/components/landing/AuthDialog';
import styles from './JoinCrew.module.css';

export interface JoinCrewProps {
  preview: InvitePreviewResponse;
  code: string;
  signedIn: boolean;
  alreadyInCrew: boolean;
  onboarded: boolean;
  crewName: string | null;
}

interface ApiErrorInfo {
  code?: string;
  message?: string;
}

function readApiError(body: unknown): ApiErrorInfo | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const code = (error as { code?: unknown }).code;
  const message = (error as { message?: unknown }).message;
  return {
    code: typeof code === 'string' ? code : undefined,
    message: typeof message === 'string' && message.trim() !== '' ? message.trim() : undefined,
  };
}

function joinErrorMessage(code?: string, serverMessage?: string): string {
  if (code === 'invalid_code') return "That code didn't match a Crew. Check the six characters.";
  if (code === 'crew_full') return 'That Crew already has 8 members.';
  if (code === 'already_in_crew') return "You're already in a Crew.";
  return serverMessage ?? "Couldn't join that Crew. Try again.";
}

const HOW_IT_WORKS = [
  'Pick one skill',
  'One short daily voice proof',
  'A fair Season League — no XP',
] as const;

/**
 * Public invite landing card (`/join/[code]`).
 * Painted indigo field, cream card with the Crew name and member count.
 * Join posts to the real /api/crews/join route; signed-out visitors open AuthDialog
 * and land back on /onboarding?join=CODE after signing in.
 */
export function JoinCrew({
  preview,
  code,
  signedIn,
  alreadyInCrew,
  onboarded,
  crewName,
}: JoinCrewProps) {
  const router = useRouter();
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const inThisCrew = alreadyInCrew && crewName !== null && crewName === preview.crewName;
  const full = preview.full;
  const slots = Array.from({ length: preview.maxMembers }, (_, index) => index < preview.memberCount);

  async function handleJoin() {
    if (joining) return;
    setJoining(true);
    setError(null);
    setErrorCode(null);
    try {
      const payload: JoinCrewRequest = { code };
      const res = await fetch(API.crews.join, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      let body: unknown = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok) {
        const info = readApiError(body);
        setErrorCode(info?.code ?? null);
        setError(joinErrorMessage(info?.code, info?.message));
        setJoining(false);
        return;
      }
      const data = body as JoinCrewResponse | null;
      if (!data || !data.crew) {
        setError("Couldn't join that Crew. Try again.");
        setJoining(false);
        return;
      }
      const nextPath =
        typeof data.nextPath === 'string' && data.nextPath.startsWith('/')
          ? data.nextPath
          : PAGES.onboarding;
      router.push(nextPath);
      router.refresh();
    } catch {
      setError("Couldn't reach Elo. Check your connection and try again.");
      setJoining(false);
    }
  }

  function handleSignedIn() {
    router.push(`${PAGES.onboarding}?join=${encodeURIComponent(code)}`);
    router.refresh();
  }

  function handleStartOwnCrew() {
    if (signedIn) return;
    setAuthMode('signup');
  }

  return (
    <div className={styles.screen}>
      <div className={styles.field} aria-hidden="true">
        <svg className={styles.trail} viewBox="0 0 420 820" preserveAspectRatio="xMidYMid slice" focusable="false">
          <path
            d="M-20 140 Q100 70 220 148 T440 110"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2.4"
            strokeDasharray="5 11"
            strokeLinecap="round"
            opacity="0.22"
          />
          <path
            d="M-30 700 Q130 612 280 676 T450 628"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2"
            strokeDasharray="4 10"
            strokeLinecap="round"
            opacity="0.16"
          />
        </svg>
        <Kite className={styles.kite} />
        <Rosette className={styles.rosette} />
        <Star4 className={styles.starA} />
        <Star4 className={styles.starB} />
        <Star4 className={styles.starC} />
      </div>

      <main className={styles.main}>
        <section className={styles.card} aria-labelledby="join-crew-name">
          <div className={styles.cardTop}>
            <Wordmark tone="ink" />
            <Rosette className={styles.cardRosette} />
          </div>

          <p className={styles.inviteLine}>You&apos;re invited to join</p>
          <h1 id="join-crew-name" className={styles.crewName}>
            {preview.crewName}
          </h1>
          <p className={styles.count}>
            {preview.memberCount} of {preview.maxMembers} friends in
          </p>
          <div className={styles.dots} aria-hidden="true">
            {slots.map((filled, index) => (
              <span key={index} className={filled ? `${styles.dot} ${styles.dotFilled}` : styles.dot} />
            ))}
          </div>

          <ul className={styles.howList} aria-label="How Elo works">
            {HOW_IT_WORKS.map((line) => (
              <li key={line} className={styles.howItem}>
                <Star4 className={styles.howStar} />
                <span>{line}</span>
              </li>
            ))}
          </ul>

          <div className={styles.actions}>
            {inThisCrew ? (
              <>
                <p className={styles.stateNote} role="status">
                  You&apos;re already in {preview.crewName}.{' '}
                  {onboarded
                    ? "You're all set for today's proof."
                    : 'Finish setting up your skill and plan next.'}
                </p>
                <ButtonLink href={PAGES.today} variant="primary" size="lg" full>
                  Go to Today
                </ButtonLink>
              </>
            ) : alreadyInCrew ? (
              <>
                <p className={styles.stateNote} role="status">
                  You&apos;re already in {crewName ?? 'another Crew'}. One active Crew at a time.
                </p>
                <ButtonLink href={PAGES.today} variant="primary" size="lg" full>
                  Go to Today
                </ButtonLink>
              </>
            ) : full ? (
              <>
                <p className={styles.stateNote} role="status">
                  This Crew is full.
                </p>
                {signedIn ? (
                  <ButtonLink href={PAGES.onboarding} variant="primary" size="lg" full>
                    Start your own Crew
                  </ButtonLink>
                ) : (
                  <>
                    <Button variant="primary" size="lg" full onClick={handleStartOwnCrew}>
                      Start your own Crew
                    </Button>
                    <p className={styles.subNote}>
                      Create an account and start a Crew of your own.
                    </p>
                  </>
                )}
              </>
            ) : signedIn ? (
              <>
                {error ? (
                  <p className={styles.formError} role="alert">
                    {error}
                    {errorCode === 'already_in_crew' ? (
                      <>
                        {' '}
                        <Link href={PAGES.today} className={styles.inlineLink}>
                          Go to Today
                        </Link>
                      </>
                    ) : null}
                  </p>
                ) : null}
                <Button
                  variant="primary"
                  size="lg"
                  full
                  disabled={joining}
                  onClick={() => void handleJoin()}
                >
                  {joining ? 'Joining…' : `Join ${preview.crewName}`}
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="primary"
                  size="lg"
                  full
                  onClick={() => setAuthMode('signup')}
                >
                  Create an account to join
                </Button>
                <Button
                  variant="underline"
                  size="md"
                  className={styles.signinLink}
                  onClick={() => setAuthMode('signin')}
                >
                  I already have an account
                </Button>
              </>
            )}
          </div>
        </section>

        <footer className={styles.footer}>
          <Link href={PAGES.howItWorks} className={styles.footerLink}>
            How Elo works
          </Link>
          <Link href={PAGES.privacy} className={styles.footerLink}>
            Data &amp; Privacy
          </Link>
        </footer>
      </main>

      <AuthDialog
        mode={authMode}
        onClose={() => setAuthMode(null)}
        onSignedIn={handleSignedIn}
        onAuthRequested={setAuthMode}
      />
    </div>
  );
}
