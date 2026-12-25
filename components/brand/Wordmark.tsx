import styles from './Wordmark.module.css';

export interface WordmarkProps {
  tone?: 'cream' | 'ink';
  className?: string;
}

/**
 * `elo` wordmark: Fraunces 900 lowercase with a marigold sun dot.
 * Accessible text is simply "elo"; the dot is decorative.
 */
export function Wordmark({ tone = 'cream', className }: WordmarkProps) {
  const classes = [styles.wordmark, tone === 'ink' ? styles.ink : styles.cream, className]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes}>
      elo
      <span className={styles.dot} aria-hidden="true" />
    </span>
  );
}
