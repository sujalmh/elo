import type { CSSProperties } from 'react';
import type { EloWeekDay, EloWeekState } from '@/lib/contracts';
import styles from './EloWeekStrip.module.css';

export interface EloWeekStripProps {
  /** Seven Mon to Sun Elo cells; returns null when absent. */
  week: EloWeekDay[] | null | undefined;
  rating?: number | null;
  todayDelta?: number | null;
  /** Accessible group label. */
  label?: string;
  /** Soft tint for the compact Today card strip. */
  tint?: string;
  /** Compact variant used inside Today skill cards (no rating header). */
  compact?: boolean;
  className?: string;
  testId?: string;
}

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const STATE_LABELS: Record<EloWeekState, string> = {
  rated: 'Elo change',
  flat: 'no Elo change',
  today: 'today, no proof yet',
  missed: 'missed',
  rest: 'rest',
  upcoming: 'upcoming',
};

export function formatEloDelta(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded === 0) return '0';
  return rounded > 0 ? `+${rounded}` : `\u2212${Math.abs(rounded)}`;
}

function formatRating(rating: number): string {
  return Math.round(rating).toLocaleString('en-US');
}

function cellText(day: EloWeekDay): string {
  if (day.state === 'rated') return day.delta != null ? formatEloDelta(day.delta) : '0';
  if (day.state === 'flat') return '0';
  if (day.state === 'today') return 'today';
  if (day.state === 'missed') return 'miss';
  if (day.state === 'rest') return 'rest';
  return '\u00b7';
}

function cellTone(day: EloWeekDay): 'up' | 'down' | 'flat' {
  if (day.state !== 'rated' || day.delta == null) return 'flat';
  const rounded = Math.round(day.delta);
  if (rounded > 0) return 'up';
  if (rounded < 0) return 'down';
  return 'flat';
}

function cellAria(day: EloWeekDay): string {
  const label = DAY_LABELS[day.dayIndex] ?? '';
  if (day.state === 'rated' && day.delta != null) {
    return `${label} ${formatEloDelta(day.delta)} Elo`;
  }
  return `${label} ${STATE_LABELS[day.state]}`;
}

/**
 * Daily Elo strip: signed rating changes for each Mon to Sun day.
 * On Proof Cards it adds the Elo rating and today's change above the chips;
 * the compact variant replaces Today's week status strip.
 */
export function EloWeekStrip({
  week,
  rating = null,
  todayDelta = null,
  label = 'Daily Elo',
  tint,
  compact = false,
  className,
  testId = 'elo-week-strip',
}: EloWeekStripProps) {
  if (!Array.isArray(week) || week.length === 0) return null;
  const cells = new Map<number, EloWeekDay>();
  for (const entry of week) {
    if (!entry) continue;
    const index = Number(entry.dayIndex);
    if (!Number.isInteger(index) || index < 0 || index > 6) continue;
    if (!cells.has(index)) cells.set(index, { ...entry, dayIndex: index });
  }
  const days = [...cells.values()].sort((a, b) => a.dayIndex - b.dayIndex);
  if (days.length === 0) return null;

  const showHead = !compact && rating != null && Number.isFinite(rating);
  const todayPillTone =
    todayDelta == null || Math.round(todayDelta) === 0
      ? 'flat'
      : todayDelta > 0
        ? 'up'
        : 'down';
  const style: CSSProperties | undefined = tint ? { backgroundColor: tint } : undefined;

  return (
    <div
      className={[styles.wrap, compact ? styles.compact : '', className ?? '']
        .filter(Boolean)
        .join(' ')}
      style={style}
      role="group"
      aria-label={label}
      data-testid={testId}
      data-variant={compact ? 'compact' : 'card'}
    >
      {showHead ? (
        <div className={styles.head}>
          <div className={styles.ratingBlock}>
            <span className={styles.ratingLabel}>Elo rating</span>
            <span className={styles.ratingRow}>
              <strong className={styles.ratingValue}>{formatRating(rating as number)}</strong>
              {todayDelta != null && Number.isFinite(todayDelta) ? (
                <span className={styles.todayPill} data-tone={todayPillTone}>
                  {formatEloDelta(todayDelta)} today
                </span>
              ) : null}
            </span>
          </div>
          <span className={styles.headHint}>Daily Elo</span>
        </div>
      ) : null}
      <ol className={styles.row}>
        {days.map((day) => {
          const dayLabel = DAY_LABELS[day.dayIndex] ?? '';
          return (
            <li
              key={day.dayIndex}
              className={[styles.day, day.today ? styles.dayToday : ''].filter(Boolean).join(' ')}
              data-state={day.state}
              data-today={day.today ? 'true' : undefined}
            >
              <span className={styles.dayLabel} aria-hidden="true">
                {dayLabel}
              </span>
              <span
                className={styles.chip}
                role="img"
                aria-label={cellAria(day)}
                data-tone={cellTone(day)}
                data-state={day.state}
              >
                {cellText(day)}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
