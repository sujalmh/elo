'use client';

import { useEffect, useState } from 'react';
import type { ActivityStatus, ActivitySummary } from '@/lib/contracts';
import styles from './ActivityResponseControls.module.css';

export interface ActivityResponseControlsProps {
  activity: ActivitySummary;
  /** Group/Crew copy differs from individual/skill copy. */
  group: boolean;
  busy: boolean;
  error: string | null;
  /** Today rows use `activity`; Crew rows use `crew-activity`. */
  testPrefix: 'activity' | 'crew-activity';
  onRespond: (response: ActivityStatus, snoozeMinutes?: 10 | 15 | 30) => void;
}

const SNOOZE_CHOICES = [10, 15, 30] as const;

/**
 * Three compact secondary response toggles plus an inline callback snooze
 * choice when "Do it later" is tapped on an activity with a call reminder.
 */
export function ActivityResponseControls({
  activity,
  group,
  busy,
  error,
  testPrefix,
  onRespond,
}: ActivityResponseControlsProps) {
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    if (waiting && !busy) {
      setWaiting(false);
      if (!error) setSnoozeOpen(false);
    }
  }, [waiting, busy, error]);

  const labels: Record<ActivityStatus, string> = group
    ? { in: 'Show up', later: 'Do it later', out: 'Not coming' }
    : { in: 'Do it now', later: 'Do it later', out: 'Not today' };

  const chooseLater = () => {
    if (busy) return;
    if (activity.callReminder) {
      setSnoozeOpen((open) => !open);
      return;
    }
    onRespond('later');
  };

  const chooseSnooze = (minutes?: 10 | 15 | 30) => {
    if (busy) return;
    setWaiting(true);
    onRespond('later', minutes);
  };

  const errorTestId = `${testPrefix}-error-${activity.id}`;

  return (
    <div className={styles.controls}>
      <div className={styles.row} role="group" aria-label={`Response for ${activity.title}`}>
        {(['in', 'later', 'out'] as const).map((status) => {
          const selected = activity.myStatus === status;
          const onClick = status === 'later' ? chooseLater : () => onRespond(status);
          return (
            <button
              key={status}
              type="button"
              className={styles.btn}
              aria-pressed={selected}
              disabled={busy}
              data-testid={`${testPrefix}-respond-${status}-${activity.id}`}
              onClick={onClick}
            >
              {selected ? <span className={styles.check} aria-hidden="true">✓</span> : null}
              <span>{labels[status]}</span>
            </button>
          );
        })}
      </div>

      {snoozeOpen ? (
        <div className={styles.snooze} data-testid={`${testPrefix}-snooze-${activity.id}`}>
          <p className={styles.snoozePrompt}>Want a callback?</p>
          {SNOOZE_CHOICES.map((minutes) => (
            <button
              key={minutes}
              type="button"
              className={styles.snoozeBtn}
              disabled={busy}
              data-testid={`${testPrefix}-snooze-${minutes}-${activity.id}`}
              onClick={() => chooseSnooze(minutes)}
            >
              Callback in {minutes} min
            </button>
          ))}
          <button
            type="button"
            className={`${styles.snoozeBtn} ${styles.snoozeCancel}`}
            disabled={busy}
            data-testid={`${testPrefix}-snooze-none-${activity.id}`}
            onClick={() => chooseSnooze()}
          >
            No callback
          </button>
          <button
            type="button"
            className={`${styles.snoozeBtn} ${styles.snoozeCancel}`}
            disabled={busy}
            data-testid={`${testPrefix}-snooze-cancel-${activity.id}`}
            onClick={() => setSnoozeOpen(false)}
          >
            Cancel
          </button>
        </div>
      ) : null}

      {error ? (
        <p className={styles.error} role="alert" data-testid={errorTestId}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
