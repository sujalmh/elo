'use client';

import type { CSSProperties } from 'react';
import styles from './WeekStatusStrip.module.css';
import {
  parseProofDateUtcMs,
  weekStatusCells,
  type WeekDayState,
  type WeekStatusSkill,
} from './weekStatus';

const DAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const STATE_A11Y: Record<WeekDayState, string> = {
  done: 'done',
  missed: 'missed',
  'today-done': 'done today',
  today: 'today',
  rest: 'rest day',
  upcoming: 'upcoming',
};

export interface WeekStatusStripProps {
  skill: WeekStatusSkill & { id: string };
  proofDate: string | null | undefined;
  /** Optional soft pastel strip background (skill theme soft tint). */
  tint?: string;
  testIdPrefix?: string;
  className?: string;
}

/**
 * Painted Monday to Sunday week strip for a skill card: leaf checks for
 * practised days, vermilion crosses for missed scheduled days, butter dot plus
 * ink halo for today, faint dash for rest days and outlined cream tokens for
 * upcoming scheduled days.
 */
export function WeekStatusStrip({
  skill,
  proofDate,
  tint,
  testIdPrefix = 'today-week',
  className,
}: WeekStatusStripProps) {
  const cells = weekStatusCells(skill, proofDate);
  const proofMs = parseProofDateUtcMs(proofDate);
  const style: CSSProperties | undefined = tint ? { backgroundColor: tint } : undefined;

  return (
    <div
      className={[styles.strip, className].filter(Boolean).join(' ')}
      style={style}
      data-testid={`${testIdPrefix}-${skill.id}`}
    >
      <div className={styles.row} data-testid={`today-skill-days-${skill.id}`}>
        {cells.map((cell) => {
          const label = DAY_SHORT[cell.dayIndex] ?? '';
          const isTodayCol = proofMs != null && cell.dateMs === proofMs;
          const isRest = cell.state === 'rest';
          const isTodayState = cell.state === 'today' || cell.state === 'today-done';
          return (
            <div key={cell.dayIndex} className={styles.col}>
              <span
                className={[
                  styles.label,
                  isTodayCol ? styles.labelToday : '',
                  isRest && !isTodayCol ? styles.labelRest : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {label}
              </span>
              <span
                className={styles.slot}
                role="img"
                aria-label={`Day ${label} ${STATE_A11Y[cell.state]}`}
                data-testid={`${testIdPrefix}-${skill.id}-${cell.dayIndex}`}
                data-state={cell.state}
              >
                {isTodayState ? <span className={styles.halo} aria-hidden="true" /> : null}
                {cell.state === 'rest' ? (
                  <span className={styles.tokenRest} aria-hidden="true">
                    <span className={styles.restDash} />
                  </span>
                ) : cell.state === 'done' || cell.state === 'today-done' ? (
                  <span className={`${styles.token} ${styles.tokenDone}`} aria-hidden="true">
                    <svg viewBox="0 0 20 20" width="13" height="13" focusable="false">
                      <path
                        d="M4.5 10.5 L8 14 L15.5 6"
                        fill="none"
                        stroke="var(--cream, #fbf1de)"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </span>
                ) : cell.state === 'missed' ? (
                  <span className={`${styles.token} ${styles.tokenMissed}`} aria-hidden="true">
                    <svg viewBox="0 0 20 20" width="12" height="12" focusable="false">
                      <path
                        d="M5 5 L15 15 M15 5 L5 15"
                        fill="none"
                        stroke="var(--vermilion-deep, #c7361c)"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                ) : cell.state === 'today' ? (
                  <span className={`${styles.token} ${styles.tokenToday}`} aria-hidden="true">
                    <span className={styles.todayDot} />
                  </span>
                ) : (
                  <span className={`${styles.token} ${styles.tokenUpcoming}`} aria-hidden="true" />
                )}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
