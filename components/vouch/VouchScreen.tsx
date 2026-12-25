'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  API,
  EVENT_LABEL,
  FLAG_REASONS,
  PAGES,
  type FlagReason,
  type FeedItem,
  type WitnessRequest,
  type WitnessResponse,
} from '@/lib/contracts';
import { Medallion } from '@/components/brand/Medallion';
import { Rosette, Star4 } from '@/components/brand/Motifs';
import { Wordmark } from '@/components/brand/Wordmark';
import { ProofFive } from '@/components/proof/ProofFive';
import { BackButton } from '@/components/ui/BackButton';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Seal, type SealKind } from '@/components/ui/Seal';
import styles from './VouchScreen.module.css';

export type VouchEmptyState = 'locked' | 'missing' | 'unavailable';

export interface VouchScreenProps {
  proofId: string;
  /** The feed item for this proof when the viewer has unlocked the feed. Null when locked/missing/unavailable. */
  item: FeedItem | null;
  /** Why there is no item. Ignored when `item` is present. Defaults to 'missing'. */
  emptyState?: VouchEmptyState;
  /** Viewer's display name (fallback when the server omits `vouchedByDisplayName`). */
  profileName: string;
  /** Dev fixture preview: never calls the API; simulates vouch/flag outcomes. */
  preview?: boolean;
}

interface ActionError {
  message: string;
  code: string | null;
  status: number | null;
  /** True for 404/409/vouch_unavailable — the page state was refreshed. */
  refresh: boolean;
}

const FLAG_REASON_LABELS: Record<FlagReason, string> = {
  fake: "Not their own work",
  irrelevant: "Off topic for today's prompt",
  unsafe: 'Unsafe or harmful',
  other: 'Something else',
};

function firstNameOf(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) return 'your Crewmate';
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

function readErrorField(body: unknown, field: 'message' | 'code'): string | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const value = (error as Record<string, unknown>)[field];
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function formatScore(score: number): string {
  return score.toFixed(1);
}

function SpeakerIcon({ stop = false }: { stop?: boolean }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {stop ? (
        <rect x="6.5" y="6.5" width="11" height="11" rx="1.6" fill="currentColor" stroke="none" />
      ) : (
        <>
          <path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" fill="currentColor" stroke="currentColor" />
          <path d="M15.5 9a4.2 4.2 0 0 1 0 6" />
          <path d="M18 6.6a7.6 7.6 0 0 1 0 10.8" />
        </>
      )}
    </svg>
  );
}

/**
 * Vouch review screen — the full-screen, no-Dock counterpart to a Needs a
 * Crewmate proof card. One focused decision: vouch for the Crewmate or flag
 * something that's off. Real actions POST /api/proofs/:id/witness; audio
 * streams via POST /api/proofs/:id/audio-url.
 */
export function VouchScreen({
  proofId,
  item,
  emptyState,
  profileName,
  preview = false,
}: VouchScreenProps) {
  const router = useRouter();
  const mountedRef = useRef(true);

  const [submitting, setSubmitting] = useState<'vouch' | 'flag' | null>(null);
  const [result, setResult] = useState<WitnessResponse | null>(null);
  const [resultAction, setResultAction] = useState<'vouch' | 'flag' | null>(null);
  const [error, setError] = useState<ActionError | null>(null);

  const [flagOpen, setFlagOpen] = useState(false);
  const [flagReason, setFlagReason] = useState<FlagReason | null>(null);

  const [audioState, setAudioState] = useState<'idle' | 'loading' | 'playing' | 'error'>('idle');
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audioRef.current = null;
      }
    };
  }, []);

  /* When the server state changes (e.g. after router.refresh()), clear the local outcome. */
  const itemKey = item ? `${item.proofId}:${item.status}:${item.myWitnessAction ?? ''}` : '';
  useEffect(() => {
    setResult(null);
    setResultAction(null);
    setError(null);
    setFlagOpen(false);
    setFlagReason(null);
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audioRef.current = null;
    }
    setAudioState('idle');
    setAudioNote(null);
  }, [itemKey]);

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      audioRef.current = null;
    }
    setAudioState((prev) => (prev === 'playing' || prev === 'loading' ? 'idle' : prev));
  }, []);

  const toggleAudio = async () => {
    if (audioState === 'playing') {
      stopAudio();
      return;
    }
    if (audioState === 'loading') return;

    if (preview) {
      setAudioNote(
        "Audio preview isn't available. In the app this plays the 60-second take.",
      );
      return;
    }

    setAudioNote(null);
    setAudioState('loading');

    let url = audioUrlRef.current;
    if (!url) {
      try {
        const res = await fetch(API.proofs.audioUrl(proofId), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ kind: 'proof' }),
        });
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        if (!mountedRef.current) return;
        const maybeUrl =
          body && typeof body === 'object' && typeof (body as { url?: unknown }).url === 'string'
            ? (body as { url: string }).url
            : null;
        if (!res.ok || !maybeUrl) {
          const message =
            readErrorField(body, 'message') ??
            "The recording couldn't load right now. Try again in a moment.";
          setAudioState('error');
          setAudioNote(message);
          return;
        }
        url = maybeUrl;
        audioUrlRef.current = url;
      } catch {
        if (!mountedRef.current) return;
        setAudioState('error');
        setAudioNote("Couldn't reach Elo to load the recording. Check your connection and try again.");
        return;
      }
    }

    if (!mountedRef.current) return;
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onended = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setAudioState('idle');
      }
    };
    audio.onerror = () => {
      if (audioRef.current === audio) {
        audioRef.current = null;
        setAudioState('error');
        setAudioNote("This recording couldn't play. Try again in a moment.");
      }
    };
    try {
      await audio.play();
      if (!mountedRef.current || audioRef.current !== audio) {
        audio.pause();
        return;
      }
      setAudioState('playing');
    } catch {
      if (!mountedRef.current) return;
      if (audioRef.current === audio) {
        audioRef.current = null;
        setAudioState('error');
        setAudioNote("This recording couldn't play. Tap play to try again.");
      }
    }
  };

  const goToCrew = () => {
    router.push(PAGES.crew);
    router.refresh();
  };

  const submitWitness = async (body: WitnessRequest, kind: 'vouch' | 'flag') => {
    if (submitting) return;
    setError(null);
    setSubmitting(kind);
    stopAudio();

    if (preview) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (!mountedRef.current) return;
      const simulated: WitnessResponse =
        kind === 'vouch'
          ? {
              ok: true,
              proofId,
              action: 'vouch',
              proofStatus: 'scored',
              resolved: true,
              flagCount: 0,
              voidThreshold: 2,
            }
          : {
              ok: true,
              proofId,
              action: 'flag',
              proofStatus: 'void',
              resolved: true,
              flagCount: 2,
              voidThreshold: 2,
            };
      setResult(simulated);
      setResultAction(kind);
      setSubmitting(null);
      return;
    }

    try {
      const res = await fetch(API.proofs.witness(proofId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      let data: unknown = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (!mountedRef.current) return;

      if (res.ok && data && typeof data === 'object' && (data as { ok?: unknown }).ok === true) {
        setResult(data as WitnessResponse);
        setResultAction(kind);
        setSubmitting(null);
        return;
      }

      const code = readErrorField(data, 'code');
      const message =
        readErrorField(data, 'message') ??
        (kind === 'vouch'
          ? "Your vouch didn't go through. Try again."
          : "Your flag didn't go through. Try again.");
      const refresh =
        res.status === 404 ||
        res.status === 409 ||
        code === 'not_found' ||
        code === 'conflict' ||
        code === 'vouch_unavailable';
      setError({ message, code, status: res.status, refresh });
      setSubmitting(null);
      if (refresh) router.refresh();
    } catch {
      if (!mountedRef.current) return;
      setError({
        message: "Couldn't reach Elo. Check your connection and try again.",
        code: null,
        status: null,
        refresh: false,
      });
      setSubmitting(null);
    }
  };

  /* ---------------- Derived view state ---------------- */
  const isReady =
    !result && item !== null && item.canVouch && item.myWitnessAction === null;
  const firstName = item ? firstNameOf(item.displayName) : 'your Crewmate';

  let body: ReactNode;

  if (result && resultAction) {
    body = (
      <ResolvedPanel
        result={result}
        action={resultAction}
        firstName={firstName}
        displayName={item?.displayName ?? 'Your Crewmate'}
        onBack={goToCrew}
      />
    );
  } else if (!item) {
    const reason: VouchEmptyState = emptyState ?? 'missing';
    body = <EmptyPanel reason={reason} />;
  } else if (isReady) {
    body = (
      <ReadyPanel
        item={item}
        firstName={firstName}
        submitting={submitting}
        error={error}
        flagOpen={flagOpen}
        flagReason={flagReason}
        onToggleFlag={() => setFlagOpen((open) => !open)}
        onPickReason={setFlagReason}
        onCancelFlag={() => {
          setFlagOpen(false);
          setFlagReason(null);
        }}
        onVouch={() => void submitWitness({ action: 'vouch' }, 'vouch')}
        onFlag={() => {
          if (flagReason) void submitWitness({ action: 'flag', reason: flagReason }, 'flag');
        }}
        audioState={audioState}
        audioNote={audioNote}
        onToggleAudio={() => void toggleAudio()}
      />
    );
  } else {
    body = <HandledPanel item={item} profileName={profileName} />;
  }

  return (
    <div className={styles.screen} data-testid="vouch-screen">
      <div className={styles.doodles} aria-hidden="true">
        <Star4 className={styles.doodleStar} />
        <Rosette className={styles.doodleRosette} />
      </div>
      <main className={styles.column}>
        <header className={styles.topbar}>
          <BackButton href={PAGES.crew} label="Back to Crew" tone="ink" />
          <Wordmark tone="ink" />
        </header>
        {body}
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ready — what the Crewmate is asking to verify                       */
/* ------------------------------------------------------------------ */

interface ReadyPanelProps {
  item: FeedItem;
  firstName: string;
  submitting: 'vouch' | 'flag' | null;
  error: ActionError | null;
  flagOpen: boolean;
  flagReason: FlagReason | null;
  onToggleFlag: () => void;
  onPickReason: (reason: FlagReason) => void;
  onCancelFlag: () => void;
  onVouch: () => void;
  onFlag: () => void;
  audioState: 'idle' | 'loading' | 'playing' | 'error';
  audioNote: string | null;
  onToggleAudio: () => void;
}

function ReadyPanel({
  item,
  firstName,
  submitting,
  error,
  flagOpen,
  flagReason,
  onToggleFlag,
  onPickReason,
  onCancelFlag,
  onVouch,
  onFlag,
  audioState,
  audioNote,
  onToggleAudio,
}: ReadyPanelProps) {
  const busy = submitting !== null;
  const audioSeconds = item.audio.seconds;
  const audioLabel =
    audioState === 'playing' ? 'Stop' : audioState === 'loading' ? 'Loading…' : 'Play recording';

  return (
    <>
      <section className={styles.card} aria-labelledby="vouch-heading">
        <div className={styles.cardTop}>
          <div className={styles.cardTopText}>
            <span className={styles.plateNeeds}>Needs a Crewmate</span>
            <h1 id="vouch-heading" className={styles.heading}>
              Vouch for {firstName}
            </h1>
          </div>
          <Seal kind="needs_crewmate" className={styles.seal} />
        </div>

        <div className={styles.personRow}>
          <Medallion
            initial={firstName}
            color={item.avatarColor}
            size="xl"
            title={`${item.displayName} medallion`}
          />
          <div className={styles.personText}>
            <p className={styles.personName}>{item.displayName}</p>
            <ul className={styles.factRow} aria-label="Proof details">
              {item.skillName ? <li className={styles.factTile}>{item.skillName}</li> : null}
              <li className={styles.factTile}>{EVENT_LABEL[item.event]}</li>
              <li className={styles.factTile}>Day {item.issueNo}</li>
            </ul>
          </div>
        </div>

        {item.quote ? (
          <blockquote className={styles.quoteBlock}>
            <mark className={styles.highlight}>{item.quote}</mark>
          </blockquote>
        ) : null}

        {item.transcript ? (
          <div className={styles.transcriptBox}>
            <h2 className={styles.sectionLabel}>What {firstName} said</h2>
            <p className={styles.transcriptText}>{item.transcript}</p>
          </div>
        ) : null}

        {item.audio.available ? (
          <div className={styles.audioRow}>
            <button
              type="button"
              className={styles.audioBtn}
              data-testid="vouch-play-audio"
              aria-pressed={audioState === 'playing'}
              disabled={audioState === 'loading' || busy}
              onClick={onToggleAudio}
            >
              <SpeakerIcon stop={audioState === 'playing'} />
              <span>{audioLabel}</span>
            </button>
            {typeof audioSeconds === 'number' && audioSeconds > 0 ? (
              <span className={styles.audioMeta}>{audioSeconds} second recording</span>
            ) : null}
            {audioNote ? (
              <p
                className={[
                  styles.audioNote,
                  audioState === 'error' ? styles.audioNoteError : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                role={audioState === 'error' ? 'alert' : 'status'}
              >
                {audioNote}
              </p>
            ) : null}
          </div>
        ) : null}

        <div className={styles.checksBox}>
          <h2 className={styles.sectionLabel}>Proof checks</h2>
          <ProofFive pending animate={false} />
          <p className={styles.calmNote}>
            Ollie wasn&apos;t sure, so a Crewmate decides. Once you vouch, Ollie scores the proof.
          </p>
        </div>

        <p className={styles.explain}>
          Vouching confirms the recording is theirs and answers the prompt. Flagged proofs are
          removed when enough Crewmates agree.
        </p>

        {error ? (
          <div className={styles.errorBox} role="alert" data-testid="vouch-error">
            <p className={styles.errorText}>{error.message}</p>
            {error.refresh ? (
              <ButtonLink href={PAGES.crew} variant="secondary" data-testid="vouch-back">
                Back to Crew
              </ButtonLink>
            ) : null}
          </div>
        ) : null}

        <div className={styles.actions}>
          <Button
            variant="primary"
            size="lg"
            full
            data-testid="vouch-primary"
            disabled={busy}
            onClick={onVouch}
          >
            {submitting === 'vouch' ? 'Vouching…' : `Vouch for ${firstName}`}
          </Button>
          <Button
            variant="secondary"
            size="md"
            full
            data-testid="vouch-flag-toggle"
            aria-expanded={flagOpen}
            aria-controls="vouch-flag-panel"
            disabled={busy}
            onClick={onToggleFlag}
          >
            {flagOpen ? 'Never mind' : "Something's off?"}
          </Button>
        </div>
      </section>

      {flagOpen ? (
        <section
          id="vouch-flag-panel"
          className={styles.flagPanel}
          aria-labelledby="vouch-flag-title"
        >
          <h2 id="vouch-flag-title" className={styles.flagTitle}>
            What&apos;s off?
          </h2>
          <p className={styles.flagHint}>
            Pick the reason that fits best. A Crewmate&apos;s proof is removed once enough
            Crewmates flag it.
          </p>
          <div className={styles.reasons} role="radiogroup" aria-label="Reason for flagging">
            {FLAG_REASONS.map((reason) => {
              const checked = flagReason === reason;
              return (
                <button
                  key={reason}
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  className={styles.reason}
                  data-testid={`vouch-flag-reason-${reason}`}
                  disabled={busy}
                  onClick={() => onPickReason(reason)}
                >
                  <span className={styles.reasonMark} aria-hidden="true" />
                  <span>{FLAG_REASON_LABELS[reason]}</span>
                </button>
              );
            })}
          </div>
          <div className={styles.flagActions}>
            <Button
              variant="ink"
              size="md"
              full
              data-testid="vouch-flag-submit"
              disabled={!flagReason || busy}
              onClick={onFlag}
            >
              {submitting === 'flag' ? 'Sending flag…' : 'Flag this proof'}
            </Button>
            <Button variant="underline" size="md" disabled={busy} onClick={onCancelFlag}>
              Cancel
            </Button>
          </div>
        </section>
      ) : null}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Resolved — vouch or flag succeeded                                    */
/* ------------------------------------------------------------------ */

interface ResolvedPanelProps {
  result: WitnessResponse;
  action: 'vouch' | 'flag';
  firstName: string;
  displayName: string;
  onBack: () => void;
}

function ResolvedPanel({ result, action, firstName, displayName, onBack }: ResolvedPanelProps) {
  let heading: string;
  let lines: string[];
  let seal: SealKind | null = null;

  if (action === 'vouch') {
    heading = `Vouched for ${firstName}`;
    seal = 'checked';
    if (result.proofStatus === 'scored') {
      lines = [`${firstName}'s proof is scored and back in the League.`];
      lines.push(
        result.resolved
          ? `${displayName}'s Proof Score is on the board now.`
          : 'It will be scored shortly.',
      );
    } else {
      lines = ['Thanks. Your vouch is saved.'];
      if (!result.resolved) lines.push('It will be scored shortly.');
    }
  } else {
    heading = 'Flag saved';
    if (result.proofStatus === 'void') {
      lines = ['This proof has been removed from the League.'];
    } else {
      lines = [`${result.flagCount} of ${result.voidThreshold} Crewmates have flagged this proof.`];
    }
  }

  return (
    <section className={styles.stateCard} data-testid="vouch-resolved" aria-labelledby="vouch-state-heading">
      {seal ? <Seal kind={seal} className={styles.stateSeal} /> : null}
      <h1 id="vouch-state-heading" className={styles.stateHeading}>
        {heading}
      </h1>
      {lines.map((line) => (
        <p key={line} className={styles.stateCopy}>
          {line}
        </p>
      ))}
      <div className={styles.stateActions}>
        <Button
          variant="primary"
          size="lg"
          full
          data-testid="vouch-back"
          onClick={onBack}
        >
          Back to Crew
        </Button>
        <ButtonLink href={PAGES.today} variant="secondary" size="md" full>
          Go to Today
        </ButtonLink>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Empty — locked / missing / unavailable                               */
/* ------------------------------------------------------------------ */

function EmptyPanel({ reason }: { reason: VouchEmptyState }) {
  if (reason === 'locked') {
    return (
      <section
        className={styles.stateCard}
        data-testid="vouch-locked"
        aria-labelledby="vouch-state-heading"
      >
        <Seal kind="needs_crewmate" className={styles.stateSeal} />
        <h1 id="vouch-state-heading" className={styles.stateHeading}>
          Give today&apos;s proof first
        </h1>
        <p className={styles.stateCopy}>
          Your Crew&apos;s proofs unlock once you&apos;ve given today&apos;s proof. That keeps the
          feed fair.
        </p>
        <div className={styles.stateActions}>
          <ButtonLink href={PAGES.today} variant="primary" size="lg" full>
            Go to Today
          </ButtonLink>
          <ButtonLink
            href={PAGES.crew}
            variant="secondary"
            size="md"
            full
            data-testid="vouch-back"
          >
            Back to Crew
          </ButtonLink>
        </div>
      </section>
    );
  }

  const unavailable = reason === 'unavailable';

  return (
    <section className={styles.stateCard} aria-labelledby="vouch-state-heading">
      <h1 id="vouch-state-heading" className={styles.stateHeading}>
        This proof isn&apos;t waiting for a vouch
      </h1>
      <p className={styles.stateCopy}>
        {unavailable
          ? "We couldn't load this proof right now. Try again in a moment."
          : "It may be from another day, or it's already been settled."}
      </p>
      <div className={styles.stateActions}>
        <ButtonLink
          href={PAGES.crew}
          variant="primary"
          size="lg"
          full
          data-testid="vouch-back"
        >
          Back to Crew
        </ButtonLink>
        <ButtonLink href={PAGES.today} variant="secondary" size="md" full>
          Go to Today
        </ButtonLink>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Already handled — own proof, already vouched, flagged, or settled    */
/* ------------------------------------------------------------------ */

interface HandledPanelProps {
  item: FeedItem;
  profileName: string;
}

function HandledPanel({ item, profileName }: HandledPanelProps) {
  const name = item.displayName;
  const firstName = firstNameOf(name);

  let heading: string;
  const lines: string[] = [];
  let seal: SealKind | null = null;
  let receiptHref: string | null = null;
  let note: string | null = null;

  if (item.isMe) {
    heading = 'This is your own proof';
    seal = 'needs_crewmate';
    lines.push('A Crewmate needs to vouch for it.');
    if (item.status === 'needs_witness') {
      note = 'Your proof is saved and your streak counts. It joins the League once a Crewmate vouches.';
    }
    receiptHref = PAGES.receipt(item.proofId);
  } else if (
    item.myWitnessAction === 'vouch' ||
    (item.status === 'scored' && item.vouchedByDisplayName !== null)
  ) {
    heading = `You vouched for ${name}.`;
    seal = 'checked';
    if (item.status === 'scored') {
      lines.push(`${name}'s proof is scored.`);
    } else {
      lines.push(`${name}'s proof is on its way back to the League.`);
    }
    if (item.proofScore !== null) {
      lines.push(`Proof Score ${formatScore(item.proofScore)}/10.`);
    }
    const vouchedBy = item.vouchedByDisplayName?.trim() || profileName.trim();
    if (vouchedBy && item.myWitnessAction === 'vouch') {
      note = `Vouched by ${vouchedBy}.`;
    }
  } else if (item.myWitnessAction === 'flag') {
    heading = 'You flagged this proof.';
    lines.push(
      item.status === 'needs_witness'
        ? "It's with your Crew now."
        : 'This proof was removed after flags.',
    );
  } else if (item.status === 'scored') {
    heading = 'Already settled.';
    seal = 'checked';
    if (item.proofScore !== null) {
      lines.push(`Proof Score ${formatScore(item.proofScore)}/10.`);
    } else {
      lines.push(`${firstName}'s proof is already scored.`);
    }
  } else {
    heading = "This proof isn't waiting for your vouch.";
    lines.push('A Crewmate may have vouched for it already.');
  }

  return (
    <section className={styles.stateCard} aria-labelledby="vouch-state-heading">
      {seal ? <Seal kind={seal} className={styles.stateSeal} /> : null}
      <h1 id="vouch-state-heading" className={styles.stateHeading}>
        {heading}
      </h1>
      {lines.map((line) => (
        <p key={line} className={styles.stateCopy}>
          {line}
        </p>
      ))}
      {note ? <p className={styles.stateNote}>{note}</p> : null}
      <div className={styles.stateActions}>
        <ButtonLink
          href={PAGES.crew}
          variant="primary"
          size="lg"
          full
          data-testid="vouch-back"
        >
          Back to Crew
        </ButtonLink>
        {receiptHref ? (
          <ButtonLink href={receiptHref} variant="secondary" size="md" full>
            Open your proof card
          </ButtonLink>
        ) : null}
        <ButtonLink
          href={PAGES.today}
          variant={receiptHref ? 'underline' : 'secondary'}
          size="md"
          full
        >
          Go to Today
        </ButtonLink>
      </div>
    </section>
  );
}

export default VouchScreen;
