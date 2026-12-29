'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  API,
  PAGES,
  type CreateCrewRequest,
  type CreateCrewResponse,
  type CrewSummary,
  type JoinCrewRequest,
  type JoinCrewResponse,
} from '@/lib/contracts';
import { Wordmark } from '@/components/brand/Wordmark';
import { Owl } from '@/components/brand/Owl';
import { Kite, Rosette, Star4 } from '@/components/brand/Motifs';
import { Button } from '@/components/ui/Button';
import { AppLanguagePicker } from './AppLanguagePicker';
import styles from './OnboardingFlow.module.css';

export interface CrewGateProps {
  /** Dev preview: never call the API; simulate Crew setup locally. */
  preview?: boolean;
  /** Invite code from ?join= — auto-attempted once. */
  joinCode: string | null;
  onCrewReady: (crew: CrewSummary) => void;
}

type GateTab = 'create' | 'join';

interface ApiErrorInfo {
  code?: string;
  message?: string;
}

function normalizeCode(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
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

/**
 * Crew gate (Painted League indigo screen): create a Crew or join one with a
 * 6-character code. Logic preserved from the previous onboarding flow — the
 * same API calls, invite copy and `?join=` auto-join.
 */
export function CrewGate({ preview = false, joinCode, onCrewReady }: CrewGateProps) {
  const normalizedJoinCode = joinCode ? normalizeCode(joinCode) : '';
  const [tab, setTab] = useState<GateTab>(joinCode ? 'join' : 'create');
  const [crewNameInput, setCrewNameInput] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createdCrew, setCreatedCrew] = useState<CrewSummary | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
  const [joinCodeInput, setJoinCodeInput] = useState(normalizedJoinCode);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinErrorCode, setJoinErrorCode] = useState<string | null>(null);
  const autoJoinRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  async function copyInviteLink(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState('copied');
      window.setTimeout(() => setCopyState((current) => (current === 'copied' ? 'idle' : current)), 2200);
    } catch {
      setCopyState('failed');
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    const name = crewNameInput.trim();
    if (name.length < 2 || name.length > 24) {
      setCreateError('Crew name must be 2 to 24 characters.');
      return;
    }
    setCreating(true);
    setCreateError(null);

    if (preview) {
      const code = 'PREVEW';
      const localCrew: CrewSummary = {
        id: 'preview-crew',
        name,
        memberCount: 2,
        maxMembers: 8,
        role: 'admin',
        invite: {
          code,
          path: PAGES.join(code),
          url: `http://localhost:3000${PAGES.join(code)}`,
          shareText: `Join ${name} on Elo. Use code ${code}.`,
        },
      };
      setCreating(false);
      setCopyState('idle');
      setCreatedCrew(localCrew);
      return;
    }

    try {
      const payload: CreateCrewRequest = { name };
      const res = await fetch(API.crews.create, {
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
      if (!mountedRef.current) return;
      if (!res.ok) {
        const info = readApiError(body);
        setCreateError(info?.message ?? "Couldn't create your Crew. Try again.");
        setCreating(false);
        return;
      }
      const data = body as CreateCrewResponse | null;
      if (!data || !data.crew) {
        setCreateError("Couldn't create your Crew. Try again.");
        setCreating(false);
        return;
      }
      setCreating(false);
      setCopyState('idle');
      setCreatedCrew(data.crew);
    } catch {
      if (!mountedRef.current) return;
      setCreateError("Couldn't reach Elo. Check your connection and try again.");
      setCreating(false);
    }
  }

  function continueAfterCreate() {
    if (!createdCrew) return;
    const next = createdCrew;
    setCreatedCrew(null);
    setCreateError(null);
    onCrewReady(next);
  }

  async function joinWithCode(rawCode: string) {
    const code = normalizeCode(rawCode);
    if (code.length !== 6) {
      setJoinError('Enter the 6-character code.');
      setJoinErrorCode(null);
      return;
    }
    setJoining(true);
    setJoinError(null);
    setJoinErrorCode(null);

    if (preview) {
      const localCrew: CrewSummary = {
        id: 'preview-crew',
        name: 'Preview Crew',
        memberCount: 3,
        maxMembers: 8,
        role: 'member',
        invite: null,
      };
      setJoining(false);
      onCrewReady(localCrew);
      return;
    }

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
      if (!mountedRef.current) return;
      if (!res.ok) {
        const info = readApiError(body);
        setJoinErrorCode(info?.code ?? null);
        setJoinError(joinErrorMessage(info?.code, info?.message));
        setJoining(false);
        return;
      }
      const data = body as JoinCrewResponse | null;
      if (!data || !data.crew) {
        setJoinError("Couldn't join that Crew. Try again.");
        setJoining(false);
        return;
      }
      setJoining(false);
      onCrewReady(data.crew);
    } catch {
      if (!mountedRef.current) return;
      setJoining(false);
      setJoinError("Couldn't reach Elo. Check your connection and try again.");
    }
  }

  function handleJoinSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (joining) return;
    void joinWithCode(joinCodeInput);
  }

  // Auto-attempt the invite code from ?join= on mount (manual tabs stay usable).
  useEffect(() => {
    if (!joinCode || autoJoinRef.current) return;
    autoJoinRef.current = true;
    const code = normalizeCode(joinCode);
    setTab('join');
    setJoinCodeInput(code);
    if (code.length !== 6) {
      setJoinError('Enter the 6-character code from your invite link.');
      setJoinErrorCode(null);
      return;
    }
    void joinWithCode(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinCode]);

  return (
    <div className={styles.gateScreen}>
      <div className={styles.gateDecor} aria-hidden="true">
        <svg className={styles.gateTrail} viewBox="0 0 400 800" preserveAspectRatio="xMidYMid slice" focusable="false">
          <path
            d="M-20 150 Q90 90 200 160 T420 120"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2.4"
            strokeDasharray="5 11"
            strokeLinecap="round"
            opacity="0.22"
          />
          <path
            d="M-30 690 Q120 610 260 668 T440 620"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2"
            strokeDasharray="4 10"
            strokeLinecap="round"
            opacity="0.16"
          />
        </svg>
        <Kite className={styles.gateKite} />
        <Rosette className={styles.gateRosette} />
        <Star4 className={styles.gateStarA} />
        <Star4 className={styles.gateStarB} />
      </div>

      <div className={styles.gateColumn}>
        <header className={styles.gateTop}>
          <Wordmark tone="cream" />
          <Owl variant="hero" className={styles.gateOwl} title="" />
        </header>

        <h1 className={styles.gateTitle}>Find your Crew</h1>
        <p className={styles.gateLede}>Elo is built for 2 to 8 friends learning different things.</p>

        <div className={styles.gateCard}>
          <div className={styles.gateLanguageRow}>
            <AppLanguagePicker preview={preview} tone="ink" testId="onboarding-language" />
          </div>
          {createdCrew ? (
            <div className={styles.createdPanel}>
              <div className={styles.createdHead}>
                <Rosette className={styles.createdRosette} />
                <div>
                  <h2 className={styles.createdTitle}>{createdCrew.name} is ready</h2>
                  {createdCrew.invite ? (
                    <>
                      <p className={styles.codeLabel}>Invite code</p>
                      <p className={styles.codeBig}>{createdCrew.invite.code}</p>
                    </>
                  ) : null}
                </div>
              </div>

              {createdCrew.invite ? (
                <div className={styles.copyRow}>
                  <Button
                    variant="underline"
                    size="md"
                    onClick={() => {
                      if (createdCrew.invite) void copyInviteLink(createdCrew.invite.url);
                    }}
                  >
                    {copyState === 'copied' ? 'Copied' : 'Copy invite link'}
                  </Button>
                  <span className="sr-only" role="status">
                    {copyState === 'copied' ? 'Invite link copied.' : ''}
                  </span>
                  {copyState === 'failed' ? (
                    <span className={styles.copyFailed} role="alert">
                      Couldn&apos;t copy. Try again.
                    </span>
                  ) : null}
                </div>
              ) : null}

              <p className={styles.createdNote}>
                Share the code or invite link with your friends. You can also invite them later from your
                Crew.
              </p>

              <Button variant="primary" size="lg" full onClick={continueAfterCreate}>
                Continue
              </Button>
            </div>
          ) : (
            <>
              <div className={styles.tabs} role="tablist" aria-label="Crew">
                <button
                  type="button"
                  role="tab"
                  id="gate-tab-create"
                  aria-selected={tab === 'create'}
                  aria-controls="gate-panel"
                  className={styles.tab}
                  onClick={() => setTab('create')}
                >
                  Create a Crew
                </button>
                <button
                  type="button"
                  role="tab"
                  id="gate-tab-join"
                  aria-selected={tab === 'join'}
                  aria-controls="gate-panel"
                  className={styles.tab}
                  onClick={() => setTab('join')}
                >
                  Join with a code
                </button>
              </div>

              <div
                id="gate-panel"
                role="tabpanel"
                aria-labelledby={tab === 'create' ? 'gate-tab-create' : 'gate-tab-join'}
              >
                {tab === 'create' ? (
                  <form className={styles.gateForm} onSubmit={handleCreate} noValidate>
                    {createError ? (
                      <p className={styles.formError} role="alert">
                        {createError}
                      </p>
                    ) : null}

                    <div className={styles.field}>
                      <label htmlFor="crew-name" className={styles.label}>
                        Crew name
                      </label>
                      <input
                        id="crew-name"
                        name="crewName"
                        className={styles.input}
                        type="text"
                        value={crewNameInput}
                        onChange={(event) => setCrewNameInput(event.target.value.slice(0, 24))}
                        maxLength={24}
                        placeholder="Hostel Crew"
                        autoComplete="off"
                        disabled={creating}
                      />
                      <p className={styles.hint}>2 to 24 characters. Something your friends will recognise.</p>
                    </div>

                    <Button type="submit" variant="primary" size="lg" full disabled={creating}>
                      {creating ? 'Creating your Crew…' : 'Create my Crew'}
                    </Button>
                  </form>
                ) : (
                  <form className={styles.gateForm} onSubmit={handleJoinSubmit} noValidate>
                    {joining ? (
                      <p className={styles.joiningNote} role="status">
                        Joining your Crew…
                      </p>
                    ) : null}
                    {joinError ? (
                      <p className={styles.formError} role="alert">
                        {joinError}
                        {joinErrorCode === 'already_in_crew' ? (
                          <>
                            {' '}
                            <Link href={PAGES.today} className={styles.inlineLink}>
                              Go to Today
                            </Link>
                          </>
                        ) : null}
                      </p>
                    ) : null}

                    <div className={styles.field}>
                      <label htmlFor="join-code" className={styles.label}>
                        6-character code
                      </label>
                      <input
                        id="join-code"
                        name="joinCode"
                        className={`${styles.input} ${styles.codeInput}`}
                        type="text"
                        value={joinCodeInput}
                        onChange={(event) => {
                          setJoinCodeInput(normalizeCode(event.target.value));
                          setJoinError(null);
                          setJoinErrorCode(null);
                        }}
                        maxLength={6}
                        placeholder="ABCDEF"
                        autoCapitalize="characters"
                        autoComplete="off"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-describedby="join-code-hint"
                        disabled={joining}
                      />
                      <p id="join-code-hint" className={styles.hint}>
                        Ask a Crewmate for their code, or open their invite link.
                      </p>
                    </div>

                    <Button type="submit" variant="primary" size="lg" full disabled={joining}>
                      {joining ? 'Joining…' : 'Join this Crew'}
                    </Button>
                  </form>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
