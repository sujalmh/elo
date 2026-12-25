import type { SeasonDayState } from '@/lib/contracts';
import { SEASON_LENGTH_DAYS } from '@/lib/contracts';
import styles from './SeasonTrail.module.css';

export interface SeasonTrailProps {
  days: SeasonDayState[];
  seasonDay: number;
  /** 'cream' = on a dark indigo field; 'ink' = on the warm paper field. */
  tone?: 'cream' | 'ink';
}

type DayStatus = SeasonDayState['status'];

const STATUS_LABEL: Record<DayStatus, (day: number) => string> = {
  done: (d) => `Day ${d} done`,
  today: (d) => `Day ${d}, today`,
  rest: (d) => `Day ${d}, rest`,
  upcoming: (d) => `Day ${d}, coming up`,
  missed: (d) => `Day ${d} missed`,
  paused: (d) => `Day ${d} paused`,
  uturn: (d) => `Day ${d}, repaired with a U-turn`,
  technical_pending: (d) => `Day ${d}, Ollie could not score it yet`,
  bonus: (d) => `Day ${d}, bonus practice done`,
};

function nodeClass(status: DayStatus): string {
  switch (status) {
    case 'done':
      return styles.done;
    case 'today':
      return styles.today;
    case 'rest':
      return styles.rest;
    case 'upcoming':
      return styles.upcoming;
    case 'missed':
    case 'paused':
      return styles.neutral;
    case 'uturn':
      return styles.uturn;
    case 'technical_pending':
      return styles.pending;
    case 'bonus':
      return styles.bonus;
    default:
      return styles.upcoming;
  }
}

function CheckIcon() {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" aria-hidden="true" focusable="false">
      <path
        d="M5 12.5l4.5 4.5L19 7.5"
        stroke="currentColor"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FlameIcon() {
  return (
    <svg viewBox="0 0 32 34" width="24" height="26" aria-hidden="true" focusable="false">
      <path
        d="M16 2 C19 9 27 12 27 21 C27 28 22 32 16 32 C10 32 5 28 5 21 C5 15 9 11 11 8 C11 12 13 13 14 13 C12 9 14 5 16 2 Z"
        fill="#C7361C"
        stroke="#1B1A2F"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M16 12 C18 16 21 18 21 22 C21 25.5 18.8 28 16 28 C13.2 28 11 25.5 11 22 C11 18.5 13.5 15.5 16 12 Z"
        fill="#FBF1DE"
      />
    </svg>
  );
}

function FlagIcon() {
  return (
    <svg
      className={styles.flag}
      viewBox="0 0 22 20"
      width="21"
      height="20"
      aria-hidden="true"
      focusable="false"
    >
      <line x1="3" y1="2" x2="3" y2="19" stroke="#1B1A2F" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M4 3 L20 6.5 L4 11.5 Z" fill="#E4472B" stroke="#1B1A2F" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path
        d="M14.5 4.2a8 8 0 1 0 5.6 12.2A7 7 0 0 1 14.5 4.2Z"
        fill="currentColor"
        stroke="#1B1A2F"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function HourglassIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false">
      <path d="M6.5 4.5h11L12 11.5 6.5 4.5Z" fill="currentColor" />
      <path d="M6.5 19.5h11L12 12.5 6.5 19.5Z" fill="currentColor" />
      <path d="M6 4h12M6 20h12" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

function UTurnBadge() {
  return (
    <span className={styles.uturnBadge}>
      <svg viewBox="0 0 20 20" width="11" height="11" fill="none" aria-hidden="true" focusable="false">
        <path
          d="M5 15V8.5A3.5 3.5 0 0 1 8.5 5H14M14 5l-3-3M14 5l-3 3"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

function TokenBody({ day }: { day: SeasonDayState }) {
  switch (day.status) {
    case 'done':
    case 'bonus':
      return <CheckIcon />;
    case 'uturn':
      return (
        <>
          <CheckIcon />
          <UTurnBadge />
        </>
      );
    case 'today':
      return (
        <>
          <FlameIcon />
          <FlagIcon />
        </>
      );
    case 'rest':
      return <MoonIcon />;
    case 'technical_pending':
      return <HourglassIcon />;
    case 'upcoming':
    case 'missed':
    case 'paused':
    default:
      return <span className={styles.dayNum}>{day.day}</span>;
  }
}

/**
 * Season Trail — five diegetic tokens on a dotted path.
 * Tokens are status markers, not buttons. No shame colour for missed/paused.
 * tone="ink" swaps the cream path and dark tokens for the warm paper field.
 */
export function SeasonTrail({ days, seasonDay, tone = 'cream' }: SeasonTrailProps) {
  const total = days.length > 0 ? days.length : SEASON_LENGTH_DAYS;
  const rootClass = [styles.trail, tone === 'ink' ? styles.ink : ''].filter(Boolean).join(' ');

  return (
    <section className={rootClass} aria-label="Season Trail">
      <div className={styles.wrap}>
        <svg
          className={styles.line}
          viewBox="0 0 310 22"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M0 11 Q42 2 80 11 T160 11 T240 11 T310 11"
            fill="none"
            stroke={tone === 'ink' ? '#1B1A2F' : '#FBF1DE'}
            strokeWidth="2.5"
            strokeDasharray="4 7"
            strokeLinecap="round"
            opacity={tone === 'ink' ? 0.55 : 1}
          />
        </svg>
        <ol className={styles.row}>
          {days.map((day) => (
            <li key={day.day} className={styles.item}>
              <span
                role="img"
                aria-label={(STATUS_LABEL[day.status] ?? STATUS_LABEL.upcoming)(day.day)}
                className={`${styles.node} ${nodeClass(day.status)}`}
              >
                <TokenBody day={day} />
              </span>
            </li>
          ))}
        </ol>
      </div>
      <p className={styles.label}>
        Day {seasonDay} of {total}
      </p>
    </section>
  );
}
