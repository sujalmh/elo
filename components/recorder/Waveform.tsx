'use client';

import styles from './Recorder.module.css';

export interface WaveformProps {
  /** Normalised 0–1 levels from the live AnalyserNode (20 bars). */
  levels: number[];
  /** True only while the mic is actually recording. */
  active: boolean;
  bars?: number;
  className?: string;
}

const STATIC_BARS = [12, 20, 14, 26, 16, 22, 12, 28, 18, 24, 14, 20, 16, 26, 12, 22, 18, 24, 12, 16];
const HOT_EVERY = 3;
const HOT_OFFSET = 1;

function staticHeight(index: number): number {
  return STATIC_BARS[index % STATIC_BARS.length] ?? 14;
}

function activeHeight(level: number | undefined): number {
  const safe = typeof level === 'number' && Number.isFinite(level) ? level : 0;
  const clamped = Math.min(1, Math.max(0, safe));
  return Math.round(6 + clamped * 38);
}

/**
 * Live cream waveform bars. Driven by real audio levels while recording;
 * static low bars when idle or on a finished take (never fake oscillation).
 */
export function Waveform({ levels, active, bars = 20, className }: WaveformProps) {
  const count = Math.max(8, Math.min(24, Math.round(bars)));
  const classes = [styles.wave, className].filter(Boolean).join(' ');

  return (
    <div
      className={`${classes}${active ? ` ${styles.waveActive}` : ''}`}
      aria-hidden="true"
    >
      {Array.from({ length: count }, (_, index) => {
        const height = active ? activeHeight(levels[index]) : staticHeight(index);
        const hot = index % HOT_EVERY === HOT_OFFSET;
        return (
          <span
            key={index}
            className={hot ? `${styles.waveBar} ${styles.waveBarHot}` : styles.waveBar}
            style={{ height: `${height}px` }}
          />
        );
      })}
    </div>
  );
}
