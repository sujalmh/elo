'use client';

import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from 'react';
import { useRouter } from 'next/navigation';
import { API, type CheckinResponse, type ProofMode, type TodayState } from '@/lib/contracts';
import { Button } from '@/components/ui/Button';
import styles from './CheckinSheet.module.css';

type StepConfig = { step: number; min: number; max: number };

const RESCUE_STEP: StepConfig = { step: 1, min: 2, max: 15 };
const STANDARD_STEP: StepConfig = { step: 5, min: 2, max: 240 };

const TITLES: Record<ProofMode, string> = {
  full: 'How long did you practise?',
  rescue: 'The 2-minute version',
  bonus: 'Bonus practice',
};

const MAX_NOTE = 120;
const TICKS = Array.from({ length: 25 }, (_, index) => index);

function stepConfigFor(mode: ProofMode): StepConfig {
  return mode === 'rescue' ? RESCUE_STEP : STANDARD_STEP;
}

function initialMinutesFor(mode: ProofMode, minutesTarget: number): number {
  if (mode === 'rescue') return RESCUE_STEP.min;
  const rounded = Math.round(minutesTarget / STANDARD_STEP.step) * STANDARD_STEP.step;
  return Math.min(STANDARD_STEP.max, Math.max(5, rounded));
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

export interface CheckinSheetProps {
  open: boolean;
  /** Which sheet the CTA asked for: full check-in, 2-minute rescue, or rest-day bonus. */
  mode: ProofMode;
  today: TodayState;
  /** Preview walks straight to the fixture recorder without saving. */
  preview?: boolean;
  onClose: () => void;
}

/**
 * Check-in bottom sheet (mobile) / centred card (≥600px) — ui-plan §5.9.
 * Native <dialog> for focus trap + Esc; the minutes, rescue notice and
 * Continue action are real controls.
 */
export function CheckinSheet({ open, mode, today, preview = false, onClose }: CheckinSheetProps) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const noteId = useId();

  const [minutes, setMinutes] = useState(() => initialMinutesFor(mode, today.plan.minutesTarget));
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const config = stepConfigFor(mode);
  const rescueMode = mode === 'rescue';
  const bonusMode = mode === 'bonus';

  /* Open / close the native dialog, reset fields, lock scroll, restore focus. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open && !dialog.open) {
      restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setMinutes(initialMinutesFor(mode, today.plan.minutesTarget));
      setNote('');
      setSubmitting(false);
      setError(null);
      dialog.showModal();
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      headingRef.current?.focus({ preventScroll: true });
      return () => {
        document.body.style.overflow = previousOverflow;
      };
    }

    if (!open && dialog.open) {
      dialog.close();
      const target = restoreRef.current;
      restoreRef.current = null;
      target?.focus({ preventScroll: true });
    }

    return undefined;
  }, [open, mode, today.plan.minutesTarget]);

  const requestClose = () => {
    if (submitting) return;
    onClose();
  };

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    requestClose();
  };

  const handleDialogClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) requestClose();
  };

  const changeMinutes = (direction: 1 | -1) => {
    if (submitting) return;
    setError(null);
    setMinutes((current) =>
      Math.min(config.max, Math.max(config.min, current + direction * config.step)),
    );
  };

  let notice: { text: string; bonus: boolean } | null = null;
  if (bonusMode) {
    notice = { text: 'Bonus practice does not count for the League or streak.', bonus: true };
  } else if (rescueMode) {
    notice = {
      text: '2 min + an 8–15s proof. Keeps your streak. Score capped at 6.0.',
      bonus: false,
    };
  } else if (minutes < today.fullThreshold) {
    notice = {
      text: "That's a Rescue: 2 min + an 8–15s proof. Score capped at 6.0, consistency 0.5.",
      bonus: false,
    };
  }

  const markerPercent = clampPercent(((minutes - config.min) / (config.max - config.min)) * 100);
  const canDecrease = minutes > config.min && !submitting;
  const canIncrease = minutes < config.max && !submitting;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    const trimmedNote = note.trim();
    const computedMode: ProofMode = bonusMode
      ? 'bonus'
      : rescueMode || minutes < today.fullThreshold
        ? 'rescue'
        : 'full';

    if (preview) {
      router.push(`/app/today/record?preview=1&mode=${computedMode}`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(API.checkins, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          minutes,
          note: trimmedNote || undefined,
          rescue: rescueMode || undefined,
          bonus: bonusMode || undefined,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<CheckinResponse> & { error?: { message?: string } })
        | null;

      if (res.ok && data && typeof data.checkinId === 'string' && data.checkinId.length > 0) {
        const nextMode: ProofMode = data.isBonus
          ? 'bonus'
          : data.mode === 'rescue'
            ? 'rescue'
            : 'full';
        router.push(
          `/app/today/record?checkinId=${encodeURIComponent(data.checkinId)}&mode=${nextMode}`,
        );
        return;
      }

      setError(data?.error?.message || 'Could not save your check-in. Please try again.');
      setSubmitting(false);
    } catch {
      setError('Could not reach Elo. Check your connection and try again.');
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-modal="true"
      onCancel={handleCancel}
      onClick={handleDialogClick}
    >
      <div className={styles.sheet}>
        <span className={styles.tape} aria-hidden="true" />
        <h2 ref={headingRef} id={titleId} className={styles.title} tabIndex={-1}>
          {TITLES[mode]}
        </h2>

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <div className={styles.stepper}>
            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => changeMinutes(-1)}
              disabled={!canDecrease}
              aria-label="Fewer minutes"
            >
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                <path d="M4 10h12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
              </svg>
            </button>

            <div className={styles.numberBlock}>
              <span className={styles.number}>{minutes}</span>
              <span className={styles.unit}>minutes</span>
            </div>

            <button
              type="button"
              className={styles.stepBtn}
              onClick={() => changeMinutes(1)}
              disabled={!canIncrease}
              aria-label="More minutes"
            >
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
                <path d="M4 10h12M10 4v12" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <p className={styles.srOnly} aria-live="polite" aria-atomic="true">
            {minutes} minutes
          </p>

          <div className={styles.ruler} aria-hidden="true">
            <div className={styles.rulerTicks}>
              {TICKS.map((index) => (
                <span key={index} className={index % 4 === 0 ? styles.tickMajor : styles.tick} />
              ))}
            </div>
            <span className={styles.tapeMark} style={{ left: `${markerPercent}%` }} />
          </div>

          <div className={styles.noticeWrap} aria-live="polite">
            {notice ? (
              <p className={`${styles.notice} ${notice.bonus ? styles.noticeBonus : ''}`}>
                {notice.text}
              </p>
            ) : null}
          </div>

          <div className={styles.noteField}>
            <label htmlFor={noteId} className={styles.noteLabel}>
              Add a note (optional)
            </label>
            <textarea
              id={noteId}
              className={styles.noteInput}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              maxLength={MAX_NOTE}
              rows={2}
            />
          </div>

          {error ? (
            <p className={styles.error} role="alert">
              {error}
            </p>
          ) : null}

          <div className={styles.actions}>
            <Button type="submit" variant="primary" size="lg" full disabled={submitting}>
              {submitting ? 'Saving…' : 'Continue'}
            </Button>
            <Button type="button" variant="underline" onClick={requestClose} disabled={submitting}>
              Not now
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
