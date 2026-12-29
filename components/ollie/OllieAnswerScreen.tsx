'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ANSWER_MIN_WORDS,
  API,
  EVENT_LABEL,
  PAGES,
  type ProofQuestionResponse,
} from '@/lib/contracts';
import { Owl } from '@/components/brand/Owl';
import { Wordmark } from '@/components/brand/Wordmark';
import { BackButton } from '@/components/ui/BackButton';
import { Button, ButtonLink } from '@/components/ui/Button';
import { MuteToggle } from './OllieThread';
import { formatClock, useClipRecorder } from './useClipRecorder';
import { extensionForAudioMime } from '@/components/recorder/audioMime';
import { useOllieAudio } from './useOllieAudio';
import styles from './OllieAnswerScreen.module.css';

export interface OllieAnswerScreenProps {
  proofId: string;
  preview?: boolean;
  /** Dev preview / tests: pre-loaded question so no GET is needed. */
  initialQuestion?: ProofQuestionResponse;
  /** Optional skill name for the context line (not present in ProofSummary). */
  skillName?: string | null;
}

type LoadState = 'loading' | 'ready' | 'error';

function newIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fall through to the timestamp key
  }
  return `elo-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function readErrorMessage(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as { error?: unknown }).error;
  if (!error || typeof error !== 'object') return null;
  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.trim() !== '' ? message.trim() : null;
}

function SpeakerIcon({ muted = false }: { muted?: boolean }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" fill="currentColor" stroke="currentColor" />
      {muted ? (
        <path d="M16 9.5l4.5 5M20.5 9.5l-4.5 5" />
      ) : (
        <>
          <path d="M15.5 9a4.2 4.2 0 0 1 0 6" />
          <path d="M18 6.6a7.6 7.6 0 0 1 0 10.8" />
        </>
      )}
    </svg>
  );
}

/**
 * Ollie asks — full-screen follow-up question with voice, typed and skip
 * answers. Real loads GET `/api/proofs/:id/question`; answers POST to
 * `/api/proofs/:id/answer` with an Idempotency-Key. Any failure keeps a typed
 * fallback available.
 */
export function OllieAnswerScreen({
  proofId,
  preview = false,
  initialQuestion,
  skillName = null,
}: OllieAnswerScreenProps) {
  const router = useRouter();
  const audio = useOllieAudio();
  const recorder = useClipRecorder({
    maxSeconds: 20,
    unavailableMessage: "The microphone isn't ready yet. You can type your answer instead.",
    deniedMessage: "I couldn't reach your microphone. Check the permission or type your answer instead.",
  });

  const [data, setData] = useState<ProofQuestionResponse | null>(initialQuestion ?? null);
  const [loadState, setLoadState] = useState<LoadState>(initialQuestion ? 'ready' : 'loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [typedOpen, setTypedOpen] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [rerecordUsed, setRerecordUsed] = useState(false);
  const [questionPlayed, setQuestionPlayed] = useState(false);

  const submittingRef = useRef(false);
  const autoplayedRef = useRef(false);
  const mountedRef = useRef(true);
  const reviewRef = useRef<HTMLDivElement | null>(null);
  const typedRef = useRef<HTMLDivElement | null>(null);
  const reviewVisible = recorder.status === 'ready' && recorder.clip !== null;

  /* iOS Safari toolbar can cover bottom actions: bring review/typed actions above it. */
  useEffect(() => {
    if (!reviewVisible) return undefined;
    const handle = window.setTimeout(() => {
      reviewRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
    }, 90);
    return () => window.clearTimeout(handle);
  }, [reviewVisible]);

  useEffect(() => {
    if (!typedOpen) return undefined;
    const handle = window.setTimeout(() => {
      typedRef.current?.scrollIntoView({ block: 'center', behavior: 'auto' });
    }, 90);
    return () => window.clearTimeout(handle);
  }, [typedOpen]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /* ---------------- Load the question ---------------- */
  useEffect(() => {
    if (preview || initialQuestion) return undefined;
    let cancelled = false;

    const load = async () => {
      setLoadState('loading');
      setLoadError(null);
      try {
        const res = await fetch(API.proofs.question(proofId), {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (cancelled) return;
        if (res.status === 404 || res.status === 409) {
          router.replace(PAGES.receipt(proofId));
          return;
        }
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        if (!res.ok) {
          if (res.status === 404 || res.status === 409) {
            router.replace(PAGES.receipt(proofId));
            return;
          }
          setLoadState('error');
          setLoadError("Ollie couldn't read your proof just now.");
          return;
        }
        if (!body || typeof body !== 'object' || !('proof' in body) || !('question' in body)) {
          setLoadState('error');
          setLoadError("Ollie couldn't read your proof just now.");
          return;
        }
        const parsed = body as ProofQuestionResponse;
        const status = parsed.proof && typeof parsed.proof === 'object' ? parsed.proof.status : null;
        if (status !== 'awaiting_answer') {
          router.replace(PAGES.receipt(proofId));
          return;
        }
        if (!parsed.question || typeof parsed.question.text !== 'string' || !parsed.question.text.trim()) {
          setLoadState('error');
          setLoadError("Ollie couldn't read your proof just now.");
          return;
        }
        if (cancelled) return;
        setData(parsed);
        setLoadState('ready');
      } catch {
        if (cancelled) return;
        setLoadState('error');
        setLoadError("Couldn't reach Elo. Check your connection and try again.");
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [preview, initialQuestion, proofId, router, reloadKey]);

  /* ---------------- Auto-play the question once (if unmuted) ---------------- */
  const questionAudioUrl = data?.question.audioUrl ?? null;
  useEffect(() => {
    if (loadState !== 'ready' || !questionAudioUrl || autoplayedRef.current) return;
    autoplayedRef.current = true;
    // play() respects the persisted mute flag and swallows autoplay rejections.
    audio.play(questionAudioUrl);
  }, [loadState, questionAudioUrl, audio]);

  /* ---------------- Submit ---------------- */
  const finishSubmit = useCallback(() => {
    submittingRef.current = false;
    if (mountedRef.current) setSubmitting(false);
  }, []);

  const submitAnswer = useCallback(
    async (kind: 'voice' | 'typed' | 'skip') => {
      if (submittingRef.current) return;
      if (kind === 'voice' && !recorder.clip) return;
      if (kind === 'typed' && countWords(typedText) < ANSWER_MIN_WORDS) return;
      if (kind === 'voice' && recorder.clip && recorder.clip.blob.size === 0) {
        setSubmitError('Nothing was recorded. Try again, or type your answer instead.');
        return;
      }

      if (preview) {
        router.replace(PAGES.receipt(proofId));
        return;
      }

      audio.stop();
      submittingRef.current = true;
      setSubmitting(true);
      setSubmitError(null);

      const key = newIdempotencyKey();
      try {
        let res: Response;
        if (kind === 'voice' && recorder.clip) {
          const form = new FormData();
          form.append('audio', recorder.clip.blob, `answer${extensionForAudioMime(recorder.clip.mime)}`);
          form.append('durationMs', String(Math.max(0, Math.round(recorder.clip.durationMs))));
          res = await fetch(API.proofs.answer(proofId), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Idempotency-Key': key },
            body: form,
          });
        } else if (kind === 'typed') {
          res = await fetch(API.proofs.answer(proofId), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
            body: JSON.stringify({ typedText: typedText.trim() }),
          });
        } else {
          res = await fetch(API.proofs.answer(proofId), {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
            body: JSON.stringify({ skipped: true }),
          });
        }

        if (res.ok) {
          router.replace(PAGES.receipt(proofId));
          router.refresh();
          return;
        }
        if (res.status === 404 || res.status === 409) {
          router.replace(PAGES.receipt(proofId));
          router.refresh();
          return;
        }
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        const serverMessage = readErrorMessage(body);
        let message: string;
        if (res.status === 400 || res.status === 413 || res.status === 422) {
          message =
            serverMessage ??
            (kind === 'typed'
              ? 'Ollie needs a few more words. Try again or record your voice instead.'
              : "Ollie couldn't use that answer. Try again, or type your answer instead.");
        } else if (res.status === 401 || res.status === 403) {
          message = serverMessage ?? 'Your session ran out. Refresh and sign in again.';
        } else {
          message = serverMessage ?? "Couldn't send your answer just now. Try again in a moment.";
        }
        if (!mountedRef.current) return;
        setSubmitError(message);
        finishSubmit();
      } catch {
        if (!mountedRef.current) return;
        setSubmitError("Couldn't reach Elo. Check your connection and try again.");
        finishSubmit();
      }
    },
    [audio, finishSubmit, preview, proofId, recorder.clip, router, typedText],
  );

  /* ---------------- Recording handlers ---------------- */
  const handleMic = () => {
    if (submitting) return;
    setSubmitError(null);
    recorder.start();
  };

  const handleStop = () => {
    recorder.stop();
  };

  const handleRerecord = () => {
    if (rerecordUsed || submitting) return;
    audio.stop();
    setSubmitError(null);
    setRerecordUsed(true);
    recorder.reset();
    recorder.start();
  };

  const wordCount = countWords(typedText);
  const typedEnough = wordCount >= ANSWER_MIN_WORDS;
  const clipDurationMs = recorder.clip?.durationMs ?? 0;
  const clipTooShort = recorder.clip !== null && clipDurationMs < 10_000;

  /* ---------------- Header ---------------- */
  const header = (
    <header className={styles.topbar}>
      <div className={styles.topLeft}>
        <BackButton href={PAGES.today} tone="ink" label="Back to Today" />
        <Wordmark tone="ink" />
      </div>
      <div className={styles.topRight}>
        <MuteToggle
          muted={audio.muted}
          onToggle={audio.toggleMute}
          testId="ollie-answer-mute"
          className={styles.muteBtn}
        />
      </div>
    </header>
  );

  /* ================================================================ */
  /* Loading                                                           */
  /* ================================================================ */
  if (loadState === 'loading') {
    return (
      <div className={styles.screen} data-testid="ollie-answer-screen">
        <main className={styles.column}>
          {header}
          <div className={styles.stateBox} aria-busy="true" aria-live="polite">
            <div className={styles.stateOwl} aria-hidden="true">
              <Owl variant="hero" title="" className={styles.askOwlSvg} />
            </div>
            <h1 className={styles.stateTitle}>Ollie is reading your proof…</h1>
            <p className={styles.stateBody}>One moment while the follow-up question loads.</p>
          </div>
        </main>
      </div>
    );
  }

  /* ================================================================ */
  /* Error                                                             */
  /* ================================================================ */
  if (loadState === 'error' || !data) {
    return (
      <div className={styles.screen} data-testid="ollie-answer-screen">
        <main className={styles.column}>
          {header}
          <div className={styles.stateBox} role="alert">
            <div className={styles.stateOwl} aria-hidden="true">
              <Owl variant="hero" title="" className={styles.askOwlSvg} />
            </div>
            <h1 className={styles.stateTitle}>Ollie couldn&apos;t load the question</h1>
            <p className={styles.stateBody}>
              {loadError ?? "Ollie couldn't read your proof just now."} Try again in a moment.
            </p>
            <div className={styles.stateActions}>
              <Button
                variant="primary"
                size="lg"
                full
                onClick={() => setReloadKey((key) => key + 1)}
              >
                Retry
              </Button>
              <ButtonLink href={PAGES.today} variant="underline" size="md">
                Back to Today
              </ButtonLink>
            </div>
          </div>
        </main>
      </div>
    );
  }

  /* ================================================================ */
  /* Question + answer                                                 */
  /* ================================================================ */
  const { proof, question } = data;
  const eventLabel = proof && proof.event && EVENT_LABEL[proof.event] ? EVENT_LABEL[proof.event] : null;
  const contextParts = [skillName, eventLabel].filter((part): part is string => Boolean(part && part.trim()));
  const hasNative = Boolean(question.textNative && question.textNative.trim() && question.textNative.trim() !== question.text.trim());
  const questionPlaying = Boolean(question.audioUrl && audio.playingUrl === question.audioUrl);
  const recording = recorder.status === 'recording';
  const requesting = recorder.status === 'requesting';
  const review = reviewVisible;
  const clipPlaying = Boolean(recorder.clip && audio.playingUrl === recorder.clip.url);
  const busy = submitting || recording || requesting;

  return (
    <div className={styles.screen} data-testid="ollie-answer-screen">
      <main className={styles.column}>
        {header}

        <section className={styles.askHead} aria-label="Ollie's follow-up question">
          <div className={styles.askOwl} aria-hidden="true">
            <Owl variant="hero" title="" className={styles.askOwlSvg} />
          </div>
          <div className={styles.askMeta}>
            {contextParts.length > 0 ? <p className={styles.context}>{contextParts.join(', ')}</p> : null}
            <p className={styles.bubbleLabel}>Ollie asks</p>
          </div>
        </section>

        <section className={styles.questionCard} aria-labelledby="ollie-question-text">
          <h1 id="ollie-question-text" className={styles.questionText}>
            {question.text}
          </h1>
          {hasNative ? <p className={styles.questionNative}>{question.textNative}</p> : null}
          {question.audioUrl ? (
            <div className={styles.questionActions}>
              <button
                type="button"
                className={styles.playBtn}
                data-testid="ollie-question-play"
                data-playing={questionPlaying ? 'true' : 'false'}
                onClick={() => {
                  if (!question.audioUrl) return;
                  if (questionPlaying) {
                    audio.stop();
                    return;
                  }
                  setQuestionPlayed(true);
                  audio.play(question.audioUrl, { force: true });
                }}
                aria-label={
                  questionPlaying
                    ? "Stop Ollie's question"
                    : questionPlayed
                      ? "Replay Ollie's question"
                      : "Play Ollie's question"
                }
              >
                <SpeakerIcon muted={questionPlaying} />
                <span>{questionPlaying ? 'Stop' : questionPlayed ? 'Replay' : 'Play question'}</span>
              </button>
            </div>
          ) : null}
        </section>

        <section className={styles.answerArea} aria-label="Your answer">
          <h2 className={styles.answerHeading}>Answer in your own way</h2>

          <div aria-live="polite" className="sr-only">
            {submitting
              ? 'Ollie is thinking…'
              : recording
                ? `Recording ${formatClock(recorder.elapsedMs)}`
                : review
                  ? 'Recording ready to review'
                  : ''}
          </div>

          {/* ---------------- Voice: idle / requesting ---------------- */}
          {!recording && !review ? (
            <Button
              variant="primary"
              size="lg"
              full
              data-testid="ollie-answer-mic"
              disabled={busy}
              onClick={handleMic}
            >
              {requesting ? 'Opening the microphone…' : 'Answer with your voice'}
            </Button>
          ) : null}

          {/* ---------------- Voice: recording ---------------- */}
          {recording ? (
            <div className={styles.recCard}>
              <p className={styles.recStatus}>
                <span className={styles.recDot} aria-hidden="true" />
                Listening… {formatClock(recorder.elapsedMs)}
              </p>
              <p className={styles.recHint}>
                Speak for up to 20 seconds. Ollie stops recording for you at 0:20.
              </p>
              <div className={styles.reviewActions}>
                <Button
                  variant="primary"
                  size="lg"
                  full
                  data-testid="ollie-answer-stop"
                  disabled={submitting}
                  onClick={handleStop}
                >
                  Stop recording
                </Button>
              </div>
            </div>
          ) : null}

          {/* ---------------- Voice: review ---------------- */}
          {review && recorder.clip ? (
            <div className={styles.reviewCard} ref={reviewRef}>
              <h3 className={styles.reviewTitle}>Listen back before you send</h3>
              <p className={styles.reviewMeta}>
                Your answer, {formatClock(clipDurationMs)}
              </p>
              <div className={styles.reviewRow}>
                <button
                  type="button"
                  className={styles.playBtn}
                  data-playing={clipPlaying ? 'true' : 'false'}
                  onClick={() => {
                    if (!recorder.clip) return;
                    if (clipPlaying) {
                      audio.stop();
                      return;
                    }
                    audio.play(recorder.clip.url, { force: true });
                  }}
                  aria-label={clipPlaying ? 'Stop your recording' : 'Play your recording'}
                >
                  <SpeakerIcon muted={clipPlaying} />
                  <span>{clipPlaying ? 'Stop' : 'Play recording'}</span>
                </button>
              </div>
              {clipTooShort ? (
                <p className={styles.hintLine}>
                  That was under 10 seconds. A longer answer helps Ollie mark it properly, or type instead.
                </p>
              ) : null}
              <div className={styles.reviewActions}>
                <Button
                  variant="primary"
                  size="lg"
                  full
                  data-testid="ollie-answer-send"
                  disabled={submitting}
                  onClick={() => void submitAnswer('voice')}
                >
                  {submitting ? 'Ollie is thinking…' : 'Send answer'}
                </Button>
                {!rerecordUsed ? (
                  <Button
                    variant="secondary"
                    size="md"
                    full
                    data-testid="ollie-answer-rerecord"
                    disabled={submitting}
                    onClick={handleRerecord}
                  >
                    Re-record once
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}

          {/* ---------------- Recorder error ---------------- */}
          {recorder.error ? (
            <p className={styles.errorLine} role="alert">
              {recorder.error}
            </p>
          ) : null}

          {/* ---------------- Typed ---------------- */}
          <div className={styles.actionsRow}>
            <button
              type="button"
              className={styles.inlineBtn}
              data-testid="ollie-answer-type-toggle"
              aria-expanded={typedOpen}
              aria-controls="ollie-typed-panel"
              disabled={submitting}
              onClick={() => {
                setTypedOpen((open) => !open);
                setSubmitError(null);
              }}
            >
              {typedOpen ? 'Hide typing' : 'Type instead'}
            </button>
          </div>

          {typedOpen ? (
            <div className={styles.typedSection} id="ollie-typed-panel" ref={typedRef}>
              <label htmlFor="ollie-typed" className={styles.typedLabel}>
                Your answer in words
              </label>
              <textarea
                id="ollie-typed"
                className={styles.typedInput}
                data-testid="ollie-answer-typed"
                value={typedText}
                onChange={(event) => {
                  setTypedText(event.target.value.slice(0, 1200));
                  setSubmitError(null);
                }}
                rows={4}
                placeholder="Tell Ollie what you tried next…"
                disabled={submitting}
              />
              <div className={styles.typedMeta}>
                <span className={`${styles.typedCount} ${!typedEnough && wordCount > 0 ? styles.typedShort : ''}`}>
                  {wordCount} of {ANSWER_MIN_WORDS} words
                </span>
                {!typedEnough ? (
                  <span>{wordCount === 0 ? 'Write at least 8 words.' : 'A few more words, please.'}</span>
                ) : null}
              </div>
              <Button
                variant="secondary"
                size="lg"
                full
                data-testid="ollie-answer-typed-send"
                disabled={!typedEnough || submitting}
                onClick={() => void submitAnswer('typed')}
              >
                {submitting ? 'Ollie is thinking…' : 'Send typed answer'}
              </Button>
            </div>
          ) : null}

          {/* ---------------- Errors + skip ---------------- */}
          {submitError ? (
            <p className={styles.errorLine} role="alert">
              {submitError}
            </p>
          ) : null}

          <div className={styles.actions}>
            <Button
              variant="underline"
              size="md"
              data-testid="ollie-answer-skip"
              disabled={submitting}
              onClick={() => void submitAnswer('skip')}
            >
              I don&apos;t know
            </Button>
            {submitting ? (
              <p className={styles.statusLine} role="status">
                Ollie is thinking…
              </p>
            ) : (
              <p className={styles.submitNote}>
                Skipping is fine. Ollie will mark what you gave and move on.
              </p>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
