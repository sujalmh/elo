import type { ReactNode } from 'react';
import styles from './Ribbon.module.css';

export interface RibbonProps {
  children: ReactNode;
  className?: string;
  tone?: 'marigold' | 'cream';
}

/**
 * Notched marigold/cream ribbon with an ink outline and hard offset shadow.
 * The SVG shape is decorative; the label inside is real text.
 */
export function Ribbon({ children, className, tone = 'marigold' }: RibbonProps) {
  const classes = [styles.ribbon, tone === 'cream' ? styles.cream : styles.marigold, className]
    .filter(Boolean)
    .join(' ');

  return (
    <span className={classes}>
      <svg
        className={styles.shape}
        viewBox="0 0 154 38"
        preserveAspectRatio="none"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M3 3 L150 3 L137 19 L150 35 L3 35 Z" vectorEffect="non-scaling-stroke" />
      </svg>
      <span className={styles.label}>{children}</span>
    </span>
  );
}
