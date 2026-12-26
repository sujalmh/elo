'use client';

import { Button, ButtonLink } from '@/components/ui/Button';
import { PAGES, type RecallQuestionsResponse } from '@/lib/contracts';
import styles from './RecallPreStep.module.css';

export interface RecallPreStepProps {
  state: 'loading' | 'error' | 'ready';
  recall: RecallQuestionsResponse | null;
  error: string | null;
  notice: string | null;
  eventLabel: string;
  onRetry: () => void;
  onStart: () => void;
}

/**
 * Cold Recall ("From Memory") pre-step: before the recorder opens on a full From Memory day,
 * Ollie shows the two questions picked from the learner's earlier scored proofs. The learner
 * reads / hears them, then starts one proof (voice or typed) that answers both.
 */
export function RecallPreStep({
  state,
  recall,
  error,
  notice,
  eventLabel,
  onRetry,
  onStart,
}: RecallPreStepProps) {
  if (state === 'loading') {
    return (
      <section className={styles.wrap} data-testid="recall-prestep" data-state="loading" aria-label={`${eventLabel} questions`}>
        <div className={styles.panelCard} role="status" aria-live="polite">
          <p className={styles.panelTitle}>Ollie is picking your two questions…</p>
          <p className={styles.panelText}>
            They come from what you proved earlier this season. This takes a few seconds.
          </p>
        </div>
      </section>
    );
  }

  if (state === 'error' || !recall) {
    return (
      <section className={styles.wrap} data-testid="recall-prestep" data-state="error" aria-label={`${eventLabel} questions`}>
        <div className={styles.panelCard} role="alert" data-testid="recall-error">
          <p className={styles.panelTitle}>We couldn&apos;t load your From Memory questions.</p>
          <p className={styles.panelText} data-testid="recall-error-text">
            {error ?? 'Something went wrong picking your questions. Try again.'}
          </p>
          <div className={styles.panelActions}>
            <Button
              type="button"
              variant="primary"
              size="lg"
              full
              onClick={onRetry}
              data-testid="recall-retry"
            >
              Try again
            </Button>
            <ButtonLink href={PAGES.today} variant="underline" className={styles.panelLink}>
              Back to Today
            </ButtonLink>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className={styles.wrap} data-testid="recall-prestep" data-state="ready" aria-label={`${eventLabel} questions`}>
      <header className={styles.head}>
        <span className={styles.kicker}>{eventLabel}</span>
        <h1 className={styles.title}>Ollie&apos;s two questions</h1>
        <p className={styles.lede}>
          Read or hear both first. Then answer both in one proof — a voice take or a typed proof.
        </p>
      </header>

      {notice ? (
        <p className={styles.notice} role="status" data-testid="recall-notice">
          {notice}
        </p>
      ) : null}

      <ol className={styles.questionList}>
        {recall.questions.slice(0, 2).map((question, index) => {
          const native = (question.textNative ?? '').trim();
          const english = (question.textEn ?? '').trim();
          const hasNative = native.length > 0 && native !== english;
          const primary = hasNative ? native : english;
          return (
            <li
              key={`${recall.promptId}-${index}`}
              className={styles.qCard}
              data-testid={`recall-question-${index}`}
            >
              <span className={styles.qNum} aria-hidden="true">
                {index + 1}
              </span>
              <div className={styles.qBody}>
                <p className={styles.qLabel}>Question {index + 1}</p>
                <p className={styles.qText}>{primary}</p>
                {hasNative && english ? <p className={styles.qEnglish}>{english}</p> : null}
                {question.audioUrl ? (
                  <audio
                    className={styles.audio}
                    controls
                    preload="none"
                    src={question.audioUrl}
                    aria-label={`Hear question ${index + 1}`}
                    data-testid={`recall-question-audio-${index}`}
                  >
                    <track kind="captions" />
                  </audio>
                ) : (
                  <p className={styles.noAudio}>Audio isn&apos;t available for this question — read it above.</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <div className={styles.actions}>
        <Button
          type="button"
          variant="primary"
          size="lg"
          full
          onClick={onStart}
          data-testid="recall-start"
        >
          I&apos;ve got the questions — start
        </Button>
        <p className={styles.expiry}>These questions last 15 minutes. If they expire, Ollie will pick two fresh ones.</p>
        <ButtonLink href={PAGES.today} variant="underline" className={styles.linkOnField}>
          Back to Today
        </ButtonLink>
      </div>
    </section>
  );
}

export default RecallPreStep;
