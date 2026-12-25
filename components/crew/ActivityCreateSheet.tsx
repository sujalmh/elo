'use client';

import { useEffect, useRef, useState, type FormEvent, type MouseEvent as ReactMouseEvent, type SyntheticEvent } from 'react';
import type { CreateActivityRequest } from '@/lib/contracts';
import { istClock } from '@/components/activity/callLabels';
import styles from './ActivityCreateSheet.module.css';

export interface ActivityCreateSheetProps {
  open: boolean;
  /** Parent performs the POST (real) or local add (preview) and throws on failure. */
  onCreate: (input: CreateActivityRequest) => Promise<void>;
  onClose: () => void;
}

const DURATIONS = [
  { value: '', label: 'None' },
  { value: '15', label: '15 min' },
  { value: '25', label: '25 min' },
  { value: '30', label: '30 min' },
  { value: '45', label: '45 min' },
  { value: '60', label: '60 min' },
  { value: '90', label: '90 min' },
] as const;

const LEADS = [0, 15, 30, 45, 60, 90, 120] as const;

/** Next 19:00 in Asia/Kolkata, or 20:00 if 19:00 already passed today. */
function defaultDateTime(now: Date = new Date()): { date: string; time: string } {
  const clock = istClock(now);
  const [year, month, day] = clock.date.split('-').map(Number);
  const currentMinutes = clock.hhmm.split(':').map(Number);
  const nowMinutes = (currentMinutes[0] ?? 0) * 60 + (currentMinutes[1] ?? 0);
  const toIstDate = (y: number, m: number, d: number) =>
    `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  if (nowMinutes < 19 * 60) return { date: clock.date, time: '19:00' };
  if (nowMinutes < 20 * 60) return { date: clock.date, time: '20:00' };
  const tomorrow = new Date(Date.UTC(year, month - 1, day + 1, 12));
  return {
    date: toIstDate(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate()),
    time: '19:00',
  };
}

/**
 * "Plan an activity" native dialog sheet — all times are Asia/Kolkata
 * (UTC+05:30) and validated against the current clock before submit.
 */
export function ActivityCreateSheet({ open, onCreate, onClose }: ActivityCreateSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);

  const [title, setTitle] = useState('');
  const [date, setDate] = useState(() => defaultDateTime().date);
  const [time, setTime] = useState(() => defaultDateTime().time);
  const [duration, setDuration] = useState('');
  const [note, setNote] = useState('');
  const [callReminder, setCallReminder] = useState(true);
  const [callLeadMinutes, setCallLeadMinutes] = useState(30);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const latestRef = useRef({ onCreate, onClose });
  latestRef.current = { onCreate, onClose };

  function resetForOpen() {
    const initial = defaultDateTime();
    setTitle('');
    setDate(initial.date);
    setTime(initial.time);
    setDuration('');
    setNote('');
    setCallReminder(true);
    setCallLeadMinutes(30);
    setSubmitting(false);
    setError(null);
  }

  /* Native dialog lifecycle: focus, scroll lock, backdrop and Escape. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open && !dialog.open) {
      restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      resetForOpen();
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const requestClose = () => {
    if (submitting) return;
    latestRef.current.onClose();
  };

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    requestClose();
  };

  const handleDialogClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) requestClose();
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;
    setError(null);

    const cleanTitle = title.trim();
    if (cleanTitle.length < 1 || cleanTitle.length > 60) {
      setError('Give your activity a title of up to 60 characters.');
      return;
    }
    const cleanNote = note.trim();
    if (cleanNote.length > 240) {
      setError('Keep the note to 240 characters or fewer.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) {
      setError('Pick a date and time for your activity.');
      return;
    }

    const startsAt = new Date(`${date}T${time}:00+05:30`);
    if (Number.isNaN(startsAt.getTime()) || startsAt.getTime() <= Date.now()) {
      setError('Pick a time in the future.');
      return;
    }

    const input: CreateActivityRequest = {
      kind: 'group',
      title: cleanTitle,
      startsAt: startsAt.toISOString(),
      callReminder,
      callLeadMinutes,
    };
    if (duration) input.durationMinutes = Number(duration);
    if (cleanNote) input.note = cleanNote;

    setSubmitting(true);
    try {
      await latestRef.current.onCreate(input);
      latestRef.current.onClose();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "We couldn't plan that activity. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby="crew-activity-sheet-title"
      onCancel={handleCancel}
      onClick={handleDialogClick}
    >
      <div className={styles.sheet}>
        <span className={styles.tape} aria-hidden="true" />
        <h2 id="crew-activity-sheet-title" className={styles.title} ref={headingRef} tabIndex={-1}>
          Plan an activity
        </h2>
        <p className={styles.intro}>Something to do together, at a time that suits your Crew.</p>

        <form className={styles.form} data-testid="crew-activity-form" onSubmit={(event) => void submit(event)}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="crew-activity-title-input">
              Title
            </label>
            <input
              id="crew-activity-title-input"
              className={styles.input}
              type="text"
              maxLength={60}
              required
              value={title}
              disabled={submitting}
              data-testid="crew-activity-title"
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Crew mock test"
            />
          </div>

          <div className={styles.twoCol}>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="crew-activity-date-input">
                Date
              </label>
              <input
                id="crew-activity-date-input"
                className={styles.input}
                type="date"
                required
                value={date}
                disabled={submitting}
                data-testid="crew-activity-date"
                onChange={(event) => setDate(event.target.value)}
              />
            </div>
            <div className={styles.field}>
              <label className={styles.label} htmlFor="crew-activity-time-input">
                Time
              </label>
              <input
                id="crew-activity-time-input"
                className={styles.input}
                type="time"
                required
                value={time}
                disabled={submitting}
                data-testid="crew-activity-time"
                onChange={(event) => setTime(event.target.value)}
              />
            </div>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="crew-activity-duration-input">
              Duration
            </label>
            <select
              id="crew-activity-duration-input"
              className={styles.select}
              value={duration}
              disabled={submitting}
              data-testid="crew-activity-duration"
              onChange={(event) => setDuration(event.target.value)}
            >
              {DURATIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="crew-activity-note-input">
              Note
            </label>
            <textarea
              id="crew-activity-note-input"
              className={styles.textarea}
              maxLength={240}
              value={note}
              disabled={submitting}
              data-testid="crew-activity-note"
              onChange={(event) => setNote(event.target.value)}
              placeholder="Optional — what should everyone bring?"
            />
          </div>

          <label className={styles.checkRow}>
            <input
              className={styles.checkbox}
              type="checkbox"
              checked={callReminder}
              disabled={submitting}
              data-testid="crew-activity-call"
              onChange={(event) => setCallReminder(event.target.checked)}
            />
            <span className={styles.checkCopy}>
              <span className={styles.checkLabel}>Call reminder</span>
              <span className={styles.checkHint}>We can call you before this starts.</span>
            </span>
          </label>

          {callReminder ? (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="crew-activity-lead-input">
                Call lead minutes
              </label>
              <select
                id="crew-activity-lead-input"
                className={styles.select}
                value={callLeadMinutes}
                disabled={submitting}
                data-testid="crew-activity-lead"
                onChange={(event) => setCallLeadMinutes(Number(event.target.value))}
              >
                {LEADS.map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes === 0 ? 'At the start' : `${minutes} min before`}
                  </option>
                ))}
              </select>
              <p className={styles.helper}>We call this many minutes before the start</p>
            </div>
          ) : null}

          {error ? (
            <p className={styles.error} role="alert" data-testid="crew-activity-error">
              {error}
            </p>
          ) : null}

          <div className={styles.actions}>
            <button
              type="submit"
              className={styles.submit}
              disabled={submitting}
              data-testid="crew-activity-submit"
            >
              {submitting ? 'Planning…' : 'Plan activity'}
            </button>
            <button
              type="button"
              className={styles.cancel}
              disabled={submitting}
              data-testid="crew-activity-cancel"
              onClick={requestClose}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
