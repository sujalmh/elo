'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BackButton } from '@/components/ui/BackButton';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Ribbon } from '@/components/ui/Ribbon';
import { Seal } from '@/components/ui/Seal';
import { Owl } from '@/components/brand/Owl';
import { PracticeArch } from '@/components/brand/PracticeArch';
import { Wordmark } from '@/components/brand/Wordmark';
import {
  API,
  CHECK_KEYS,
  EVENT_LABEL,
  PAGES,
  type CheckKey,
  type OllieSpeakResponse,
  type ProofStatus,
  type ProofSummary,
  type ReceiptResponse,
} from '@/lib/contracts';
import { ProofFive } from './ProofFive';
import { Barcode, ShareCardModal, padIssue } from './ShareCardModal';
import { ShareCardWeekStrip } from './ShareCardWeekStrip';
import styles from './Receipt.module.css';

export interface ReceiptScreenProps {
  receipt: ReceiptResponse;
  profileName: string;
  /** Fallback when the receipt payload does not carry the check-in skill name yet. */
  skillName?: string | null;
  /** Dev fixture preview: ShareCardModal builds the card locally instead of calling the API. */
  preview?: boolean;
}

const PROCESSING_STATUSES: readonly ProofStatus[] = [
  'draft',
  'uploaded',
  'transcribing',
  'phase_a',
  'scoring',
];

/** "Hear Ollie" — asks Bulbul to speak Ollie's line for this proof (graceful when TTS is down). */
function HearOllieButton({ text }: { text: string }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'playing' | 'unavailable'>('idle');

  useEffect(
    () => () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    },
    [],
  );

  const playUrl = async (url: string) => {
    const audio = new Audio(url);
    audioRef.current = audio;
    audio.onended = () => setStatus('idle');
    audio.onerror = () => setStatus('unavailable');
    try {
      await audio.play();
      setStatus('playing');
    } catch {
      setStatus('unavailable');
    }
  };

  const handleClick = async () => {
    const current = audioRef.current;
    if (current && !current.paused) {
      current.pause();
      current.currentTime = 0;
      setStatus('idle');
      return;
    }
    if (audioUrl) {
      setStatus('loading');
      await playUrl(audioUrl);
      return;
    }
    setStatus('loading');
    try {
      const res = await fetch(API.ollie.speak, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error('speak failed');
      const data = (await res.json()) as OllieSpeakResponse;
      if (!data || !data.audioUrl) {
        setStatus('unavailable');
        return;
      }
      setAudioUrl(data.audioUrl);
      await playUrl(data.audioUrl);
    } catch {
      setStatus('unavailable');
    }
  };

  return (
    <div className={styles.hearOllie}>
      <Button
        variant="secondary"
        size="md"
        onClick={() => void handleClick()}
        disabled={status === 'loading'}
        data-testid="receipt-hear-ollie"
      >
        {status === 'loading'
          ? 'Finding Ollie’s voice…'
          : status === 'playing'
            ? 'Stop Ollie'
            : 'Hear Ollie'}
      </Button>
      {status === 'unavailable' ? (
        <p className={styles.hearOllieNote} role="status">
          Ollie&apos;s voice isn&apos;t available right now. You can still read the note above.
        </p>
      ) : null}
    </div>
  );
}

const CHECK_LABELS: Record<CheckKey, string> = {
  evidence: 'Evidence',
  explain: 'Explain',
  struggle: 'Struggle',
};

const REASON_BY_CODE: Record<string, string> = {
  asr_unclear: 'Ollie could not hear enough words in this take.',
  off_topic: 'This take did not answer the practice prompt for the day.',
  on_task_failed: 'This take did not answer the practice prompt for the day.',
  irrelevant: 'This take did not answer the practice prompt for the day.',
  unsafe: 'This take did not pass the safety check.',
  injection: 'This take did not pass the safety check.',
  flagged: 'A Crew-mate flagged this proof and it was voided.',
  void: 'This proof was voided after flags.',
  timeout: 'Scoring timed out before a score was ready.',
  internal_error: 'Scoring hit a snag on our side.',
  credits_exhausted: 'Service credits are exhausted right now.',
  upload_cap_reached: 'No takes are left for today.',
  audio_too_long: 'This take ran past the time limit.',
  audio_too_short: 'This take was too short to score.',
};

function notScoredReason(proof: ProofSummary): string {
  const code = proof.errorCode ?? null;
  if (code && REASON_BY_CODE[code]) return REASON_BY_CODE[code];
  if (proof.status === 'void') return 'This proof was voided after flags.';
  if (proof.status === 'rejected') return 'This take did not meet the proof rules.';
  if (proof.status === 'failed') return 'This take could not be scored.';
  return "It didn't meet the proof rules this time. You can try again on your next practice day.";
}

function CornerFlourish({ position }: { position: 'tl' | 'tr' | 'bl' | 'br' }) {
  const positionClass =
    position === 'tl'
      ? styles.cornerTl
      : position === 'tr'
        ? styles.cornerTr
        : position === 'bl'
          ? styles.cornerBl
          : styles.cornerBr;
  return (
    <svg
      className={`${styles.corner} ${positionClass}`}
      viewBox="0 0 14 14"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M1 1 L10 1 M1 1 L1 10" stroke="#1B1A2F" strokeWidth="2" />
      <circle cx="5" cy="5" r="2" fill="#F6A723" stroke="#1B1A2F" strokeWidth="1.2" />
    </svg>
  );
}

function LeafCheck() {
  return (
    <svg
      className={styles.leafCheck}
      width="17"
      height="17"
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2.5 12.5 C2 6.5 6.5 2.5 17 2.5 C16.5 12 12 17 6 16.5 C4 16.3 2.8 14.8 2.5 12.5 Z"
        fill="#1E7A52"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M6 10.2 L8.8 12.8 L13.4 6.8"
        fill="none"
        stroke="#FBF1DE"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Scatter() {
  return (
    <svg
      className={styles.scatter}
      viewBox="0 0 390 844"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M-10 150 Q190 40 405 170"
        fill="none"
        stroke="#FBF1DE"
        strokeWidth="1.6"
        strokeDasharray="4 9"
        opacity="0.24"
      />
      <path
        d="M-10 730 Q190 660 405 745"
        fill="none"
        stroke="#F6A723"
        strokeWidth="1.8"
        strokeDasharray="4 8"
        opacity="0.35"
      />
      <path
        d="M358 46 L362 56 L372 60 L362 64 L358 74 L354 64 L344 60 L354 56 Z"
        fill="#FFC64B"
        stroke="#1B1A2F"
        strokeWidth="1.6"
      />
      <path
        d="M18 698 L21 706 L29 709 L21 712 L18 720 L15 712 L7 709 L15 706 Z"
        fill="#FBF1DE"
        opacity="0.85"
      />
      <circle cx="14" cy="390" r="4" fill="#F6A723" />
      <circle cx="378" cy="480" r="4" fill="#E4472B" />
      <circle cx="110" cy="36" r="3" fill="#FBF1DE" opacity="0.6" />
      <circle cx="360" cy="760" r="3.5" fill="#FBF1DE" opacity="0.55" />
    </svg>
  );
}

/** Collectible tilted cream card with ornate borders + corner flourishes. */
function CardShell({
  children,
  seal,
  label,
}: {
  children: ReactNode;
  seal: ReactNode;
  label: string;
}) {
  return (
    <div className={styles.cardScene}>
      <div className={styles.cardWrap}>
        <div className={styles.sealWrap}>{seal}</div>
        <article className={styles.proofCard} aria-label={label}>
          <div className={styles.cardGrain} aria-hidden="true" />
          <div className={styles.borderOuter} aria-hidden="true" />
          <div className={styles.borderInner} aria-hidden="true" />
          <CornerFlourish position="tl" />
          <CornerFlourish position="tr" />
          <CornerFlourish position="bl" />
          <CornerFlourish position="br" />
          {children}
        </article>
      </div>
    </div>
  );
}

function CardHeader({
  profileName,
  seasonDay,
  issueNo,
  event,
}: {
  profileName: string;
  seasonDay: number;
  issueNo: number;
  event: ProofSummary['event'];
}) {
  return (
    <div className={styles.cardTop}>
      <div className={styles.ribbonStack}>
        <Ribbon className={styles.nameRibbon}>
          {profileName}'s Day {seasonDay}
        </Ribbon>
        <div className={styles.metaLine}>
          <span className={styles.eloNo}>Elo #{padIssue(issueNo)}</span>
          <span className={styles.eventName}>{EVENT_LABEL[event]}</span>
        </div>
      </div>
    </div>
  );
}

function CardFooter({
  profileName,
  issueNo,
}: {
  profileName: string;
  issueNo: number;
}) {
  return (
    <>
      <div className={styles.cardFooter}>
        <div className={styles.issued}>
          <span className={styles.owlStamp}>
            <Owl variant="stamp" title="" />
          </span>
          <div className={styles.issuedText}>
            <span className={styles.issuedMain}>Issued to {profileName}</span>
            <span className={styles.issuedNo}>No. {padIssue(issueNo)}</span>
          </div>
        </div>
        <Barcode className={styles.barcode} />
      </div>
      <div className={styles.cardBrandRow}>
        <Wordmark tone="ink" className={styles.cardBrandWordmark} />
      </div>
    </>
  );
}

/**
 * Marked Card receipt (`/app/today/receipt/[proofId]`).
 *
 * Four honest states, all deterministic from the receipt payload:
 * - scored (full, Rescue capped at 6.0, Baseline, or Bonus without share)
 * - needs_witness → "Needs a Crewmate" dashed Proof 5 with no score/share
 * - rejected / void / failed → truthful "This proof didn't score."
 */
export function ReceiptScreen({
  receipt,
  profileName,
  skillName: skillNameProp,
  preview = false,
}: ReceiptScreenProps) {
  const proof = receipt.proof;
  const feedback = receipt.feedback;
  const isScored = proof.status === 'scored';
  const isNeedsCrewmate = proof.status === 'needs_witness';
  const isProcessing = PROCESSING_STATUSES.includes(proof.status);
  const isBonus = proof.isBonus || proof.mode === 'bonus';
  const finalScore = proof.proofScore ?? 0;

  const [displayScore, setDisplayScore] = useState(0);
  const [shareOpen, setShareOpen] = useState(false);

  /* Score count-up once on mount; reduced motion shows the final score at once. */
  useEffect(() => {
    if (!isScored || proof.proofScore === null) return undefined;
    if (typeof window === 'undefined') return undefined;
    const prefersReduced =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      setDisplayScore(finalScore);
      return undefined;
    }
    setDisplayScore(0);
    let raf = 0;
    const startAt = performance.now() + 280;
    const duration = 700;
    const step = (now: number) => {
      const elapsed = now - startAt;
      if (elapsed <= 0) {
        raf = requestAnimationFrame(step);
        return;
      }
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      if (progress >= 1) {
        setDisplayScore(finalScore);
        return;
      }
      setDisplayScore(finalScore * eased);
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [isScored, proof.proofScore, finalScore]);

  const effectiveSkill = receipt.skillName ?? skillNameProp ?? null;
  const safeSkill = effectiveSkill && effectiveSkill.trim().length > 0 ? effectiveSkill.trim() : null;
  const practicePhotoUrl = receipt.practicePhotoUrl ?? null;
  const checkinNote =
    typeof receipt.checkinNote === 'string' && receipt.checkinNote.trim().length > 0
      ? receipt.checkinNote.trim()
      : null;
  const notebookTitle = receipt.tracker.notebook?.title?.trim() || null;
  /* Notebook titles are stored in ≤60 chars; flag the cut with an ellipsis instead of stopping mid-phrase. */
  const notebookDisplay =
    notebookTitle && notebookTitle.length >= 56 && !/[.!?…]$/.test(notebookTitle)
      ? `${notebookTitle}…`
      : notebookTitle;
  const sessionCount = receipt.tracker.streak.current;
  const showShare = isScored && !isBonus;

  /* ---------------- Still marking ---------------- */
  if (isProcessing) {
    return (
      <main className={`${styles.receiptPage} ${styles.pageDeep}`} data-status={proof.status}>
        <Scatter />
        <div className={styles.column}>
          <header className={styles.topBar}>
            <BackButton href={PAGES.today} label="Back to Today" tone="cream" />
          </header>
          <div className={styles.notScored}>
            <h1 className={styles.notScoredTitle}>Ollie is still marking this proof.</h1>
            <p className={styles.notScoredReason}>
              Give it a few seconds, then refresh this page.
            </p>
            <div className={styles.footerLinks}>
              <ButtonLink href={PAGES.receipt(proof.id)} variant="underline" className={styles.linkOnField}>
                Refresh
              </ButtonLink>
              <ButtonLink href={PAGES.today} variant="underline" className={styles.linkOnField}>
                Back to Today
              </ButtonLink>
            </div>
          </div>
        </div>
      </main>
    );
  }

  /* ---------------- Needs a Crewmate ---------------- */
  if (isNeedsCrewmate) {
    return (
      <main className={`${styles.receiptPage} ${styles.pageDeep}`} data-status="needs_witness">
        <Scatter />
        <div className={styles.column}>
          <header className={styles.topBar}>
            <BackButton href={PAGES.today} label="Back to Today" tone="cream" />
          </header>

          <CardShell
            label={`Proof Card for ${profileName}, waiting for a Crew-mate`}
            seal={<Seal kind="needs_crewmate" />}
          >
            <CardHeader
              profileName={profileName}
              seasonDay={receipt.tracker.seasonDay}
              issueNo={proof.issueNo}
              event={proof.event}
            />
            <div className={styles.artWrap}>
              <PracticeArch
                name={profileName}
                skill={safeSkill}
                photoUrl={practicePhotoUrl}
                showPhotoNote
                className={styles.arch}
              />
            </div>
            <div className={styles.crewmateHead}>
              <h1 className={styles.crewmateTitle}>Ollie isn&apos;t sure.</h1>
              <p className={styles.crewmateLine}>One Crew-mate can confirm this proof.</p>
            </div>
            <ProofFive pending animate={false} className={styles.cardFive} />
            <ShareCardWeekStrip week={receipt.week} className={styles.cardWeekStrip} label="This week" />
            <div className={styles.crewmateFoot}>
              <span className={styles.issuedNo}>No. {padIssue(proof.issueNo)}</span>
              <Barcode className={styles.barcode} />
            </div>
          </CardShell>

          <section className={styles.below} aria-label="What happens next">
            <div className={styles.authorNote}>
              <p className={styles.authorNoteText}>
                Your proof is saved and your streak counts for now. It joins the League once a
                Crew-mate vouches.
              </p>
            </div>

            {proof.transcript && proof.transcript.trim().length > 0 ? (
              <div className={styles.transcriptNote}>
                <h2 className={styles.noteLabel}>What you said</h2>
                <p className={styles.transcriptText}>{proof.transcript}</p>
              </div>
            ) : null}

            {checkinNote ? (
              <div className={styles.transcriptNote} data-testid="receipt-worked-on">
                <h2 className={styles.noteLabel}>What you worked on</h2>
                <p className={styles.transcriptText}>{checkinNote}</p>
              </div>
            ) : null}

            <div className={styles.footerLinks}>
              <ButtonLink href={PAGES.today} variant="underline" className={styles.linkOnField}>
                Back to Today
              </ButtonLink>
            </div>
          </section>
        </div>
      </main>
    );
  }

  /* ---------------- Rejected / void / failed / anything not scored ---------------- */
  if (!isScored) {
    return (
      <main className={styles.receiptPage} data-status={proof.status}>
        <Scatter />
        <div className={styles.column}>
          <header className={styles.topBar}>
            <BackButton href={PAGES.today} label="Back to Today" tone="cream" />
          </header>
          <div className={styles.notScored}>
            <h1 className={styles.notScoredTitle}>This proof didn&apos;t score.</h1>
            <p className={styles.notScoredReason}>{notScoredReason(proof)}</p>
            <div className={styles.footerLinks}>
              <ButtonLink href={PAGES.today} variant="underline" className={styles.linkOnField}>
                Back to Today
              </ButtonLink>
            </div>
          </div>
        </div>
      </main>
    );
  }

  /* ---------------- Scored (full, Rescue, Baseline, Bonus) ---------------- */
  const scoreNote = proof.isRescue
    ? '2-minute version, capped at 6.0'
    : proof.isBaseline
      ? 'Baseline proof'
      : isBonus
        ? 'Bonus practice'
        : null;

  return (
    <main className={styles.receiptPage} data-status="scored">
      <Scatter />
      <div className={styles.column}>
        <header className={styles.topBar}>
          <BackButton href={PAGES.today} label="Back to Today" tone="cream" />
        </header>
        <h1 className={styles.srOnly}>Proof Card for {profileName}</h1>

        <CardShell
          label={`Proof Card for ${profileName}: ${EVENT_LABEL[proof.event]}, ${finalScore.toFixed(1)} out of 10`}
          seal={<Seal kind={proof.isBaseline ? 'baseline' : 'checked'} />}
        >
          <CardHeader
            profileName={profileName}
            seasonDay={receipt.tracker.seasonDay}
            issueNo={proof.issueNo}
            event={proof.event}
          />
          <div className={styles.artWrap}>
            <PracticeArch
              name={profileName}
              skill={safeSkill}
              photoUrl={practicePhotoUrl}
              showPhotoNote
              className={styles.arch}
            />
          </div>

          <div className={styles.scoreRow}>
            <div className={styles.scoreLeft}>
              <span className={styles.scoreLabel}>Proof Score</span>
              <div className={styles.scoreNumWrap}>
                <span className={styles.scoreBig} aria-hidden="true">
                  {displayScore.toFixed(1)}
                </span>
                <span className={styles.scoreDen} aria-hidden="true">
                  /10
                </span>
                <span className={styles.srOnly}>
                  Proof Score {finalScore.toFixed(1)} out of 10
                </span>
              </div>
              {scoreNote ? <span className={styles.scoreNote}>{scoreNote}</span> : null}
            </div>
            <div
              className={styles.issueBurst}
              role="img"
              aria-label={`Issue ${padIssue(proof.issueNo)}`}
            >
              <svg viewBox="0 0 80 80" width="76" height="76" aria-hidden="true" focusable="false">
                <path
                  d="M40 4 L48 16 L62 12 L62 27 L75 33 L66 44 L72 58 L57 60 L53 74 L40 66 L27 74 L23 60 L8 58 L14 44 L5 33 L18 27 L18 12 L32 16 Z"
                  fill="#FFC64B"
                  stroke="#1B1A2F"
                  strokeWidth="2.3"
                  strokeLinejoin="round"
                />
              </svg>
              <span className={styles.issueBurstText} aria-hidden="true">
                Issue
                <br />
                {padIssue(proof.issueNo)}
              </span>
            </div>
          </div>

          <ProofFive
            grid={proof.grid}
            uncertain={proof.uncertain ?? null}
            animate
            className={styles.cardFive}
          />

          {receipt.quote && receipt.quote.trim().length > 0 ? (
            <div className={styles.quoteWrap}>
              <p className={styles.quote}>
                <mark>{receipt.quote}</mark>
              </p>
            </div>
          ) : null}

          <ShareCardWeekStrip week={receipt.week} className={styles.cardWeekStrip} label="This week" />

          <CardFooter profileName={profileName} issueNo={proof.issueNo} />
        </CardShell>

        <section className={styles.below} aria-label="Ollie's feedback">
          {showShare ? (
            <div className={styles.ctas}>
              <Button
                variant="primary"
                size="lg"
                full
                onClick={() => setShareOpen(true)}
              >
                Share Proof Card
              </Button>
              <ButtonLink href={PAGES.crew} variant="underline" className={styles.linkOnField}>
                Hear your Crew
              </ButtonLink>
            </div>
          ) : null}

          {checkinNote ? (
            <div className={styles.transcriptNote} data-testid="receipt-worked-on">
              <h2 className={styles.noteLabel}>What you worked on</h2>
              <p className={styles.transcriptText}>{checkinNote}</p>
            </div>
          ) : null}

          {feedback ? (
            <>
              <div className={styles.ollieNote}>
                <p className={styles.ollieLine}>{feedback.ollieLine}</p>
                <HearOllieButton text={feedback.ollieLine} />
              </div>

              <section className={styles.checksBlock} aria-label="What Ollie checked">
                <h2 className={styles.blockLabel}>What Ollie checked</h2>
                <div className={styles.checks}>
                  {CHECK_KEYS.map((key) => {
                    const check = proof.checks?.[key];
                    const verifiedQuote =
                      check && typeof check.quote === 'string' && check.quote.trim().length > 0
                        ? check.quote
                        : null;
                    return (
                      <div key={key} className={styles.check}>
                        <h3 className={styles.checkLabel}>{CHECK_LABELS[key]}</h3>
                        <p className={styles.checkText}>{feedback.perCheck[key]}</p>
                        {verifiedQuote ? (
                          <p className={styles.checkQuote}>
                            <LeafCheck />
                            <span>&ldquo;{verifiedQuote}&rdquo;</span>
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>

              {feedback.beforeAfterNote && feedback.beforeAfterNote.trim().length > 0 ? (
                <div className={styles.beforeAfter}>
                  <span className={styles.beforeAfterLabel}>Then → Now</span>
                  <span className={styles.beforeAfterNote}>{feedback.beforeAfterNote}</span>
                </div>
              ) : null}
            </>
          ) : null}

          {isBonus ? (
            <div className={styles.bonusNote}>
              <p className={styles.bonusLabel}>Bonus practice</p>
              <p className={styles.bonusLine}>
                Bonus practice stays off the League and streak.
              </p>
            </div>
          ) : null}

          <div className={styles.tracker}>
            <span className={styles.trackerStats}>
              <span>
                {sessionCount} {sessionCount === 1 ? 'session' : 'sessions'}
              </span>
              <span>
                Day {receipt.tracker.seasonDay} of {receipt.tracker.seasonTotal}
              </span>
            </span>
            {notebookDisplay ? (
              <span className={styles.notebook}>
                <span className={styles.notebookLabel}>Ollie&apos;s Notebook</span>
                <span className={styles.notebookTitle}>{notebookDisplay}</span>
              </span>
            ) : null}
          </div>

          <div className={styles.footerLinks}>
            <ButtonLink href={PAGES.today} variant="underline" className={styles.linkOnField}>
              Back to Today
            </ButtonLink>
          </div>
        </section>
      </div>

      {showShare ? (
        <ShareCardModal
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          receipt={receipt}
          profileName={profileName}
          skillName={safeSkill ?? ''}
          preview={preview}
        />
      ) : null}
    </main>
  );
}

export default ReceiptScreen;
