import styles from './ShareCardWeekStrip.module.css';

export type ShareCardWeekDayState = 'practised' | 'missed' | 'rest' | 'upcoming';

export interface ShareCardWeekDay {
  /** 0 = Monday ... 6 = Sunday. */
  dayIndex: 0 | 1 | 2 | 3 | 4 | 5 | 6;
  state: ShareCardWeekDayState;
}

export interface ShareCardWeekStripProps {
  /** Seven-day (Mon to Sun) summary from the share card / receipt; renders nothing when absent. */
  week: ShareCardWeekDay[] | null | undefined;
  className?: string;
  /** Group and visible kicker label (default: This week). */
  label?: string;
}

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const STATE_LABELS: Record<ShareCardWeekDayState, string> = {
  practised: 'practised',
  missed: 'missed',
  rest: 'rest',
  upcoming: 'upcoming',
};

const STATE_GLYPHS: Record<ShareCardWeekDayState, string> = {
  practised: '+',
  missed: '×',
  rest: '×',
  upcoming: '·',
};

/**
 * Compact Mon to Sun day-status strip for Proof Cards and share sheets.
 * Practised days show a leaf plus token, missed days a vermilion-soft cross,
 * rest days a muted cross and upcoming days a hollow dot token. Returns null
 * when the week data is absent so older receipts keep their layout.
 */
export function ShareCardWeekStrip({
  week,
  className,
  label = 'This week',
}: ShareCardWeekStripProps) {
  if (!Array.isArray(week) || week.length === 0) return null;

  const statesByDay = new Map<number, ShareCardWeekDayState>();
  for (const entry of week) {
    if (!entry) continue;
    const index = Number(entry.dayIndex);
    if (!Number.isInteger(index) || index < 0 || index > 6) continue;
    if (statesByDay.has(index)) continue;
    const state = entry.state;
    if (!(state in STATE_LABELS)) continue;
    statesByDay.set(index, state);
  }

  const days = [...statesByDay.entries()].sort((a, b) => a[0] - b[0]);
  if (days.length === 0) return null;

  return (
    <div
      className={[styles.wrap, className].filter(Boolean).join(' ')}
      role="group"
      aria-label={label}
      data-testid="share-week-strip"
    >
      <span className={styles.label} aria-hidden="true">
        {label}
      </span>
      <ol className={styles.row}>
        {days.map(([dayIndex, state]) => {
          const day = DAY_LABELS[dayIndex];
          const stateLabel = STATE_LABELS[state];
          return (
            <li key={dayIndex} className={styles.day} data-state={state}>
              <span className={styles.dayLabel} aria-hidden="true">
                {day}
              </span>
              <span
                className={[styles.chip, styles[state]].join(' ')}
                role="img"
                aria-label={`${day} ${stateLabel}`}
              >
                <span aria-hidden="true">{STATE_GLYPHS[state]}</span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
