'use client';

import { useMemo } from 'react';
import { buildKaraokeTimings } from './karaokeTimings';
import styles from './KaraokeText.module.css';

export interface KaraokeTextProps {
  text: string;
  /** True only while this reply's audio is currently playing. */
  active: boolean;
  /** Clamped 0..1 playback progress while active. */
  progress: number;
  className?: string;
}

/**
 * Karaoke-style reply text: spoken words stay full ink, the active word gets a
 * calm butter highlight, upcoming words stay muted. When not speaking the plain
 * full-ink text renders with no extra markup or layout shift.
 */
export function KaraokeText({ text, active, progress, className }: KaraokeTextProps) {
  const timings = useMemo(() => buildKaraokeTimings(text), [text]);
  if (!active || timings.words.length === 0) {
    return <span className={className}>{text}</span>;
  }
  const clamped = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const finished = clamped >= 0.995;
  if (finished) {
    return <span className={className}>{text}</span>;
  }
  const playhead = clamped * timings.total;
  let activeIndex = 0;
  for (let i = 0; i < timings.words.length; i += 1) {
    const word = timings.words[i];
    if (word.start <= playhead) activeIndex = i;
    else break;
  }
  return (
    <span className={className} data-karaoke-active="true">
      {timings.words.map((word, index) => (
        <span
          key={`${index}-${word.text}`}
          className={
            index === activeIndex
              ? styles.active
              : index > activeIndex
                ? styles.upcoming
                : undefined
          }
        >
          {word.text}
        </span>
      ))}
    </span>
  );
}
