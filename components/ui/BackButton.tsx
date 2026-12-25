import Link from 'next/link';
import styles from './BackButton.module.css';

export interface BackButtonProps {
  href: string;
  label?: string;
  tone?: 'cream' | 'ink';
  className?: string;
}

/**
 * 44px circular back-chevron link.
 * tone="cream" = cream ring and chevron for dark fields (indigo/leaf/vermilion).
 * tone="ink" = ink ring and chevron on a cream disc for light fields.
 */
export function BackButton({ href, label = 'Back', tone = 'cream', className }: BackButtonProps) {
  const classes = [styles.back, tone === 'ink' ? styles.ink : styles.cream, className]
    .filter(Boolean)
    .join(' ');

  return (
    <Link href={href} className={classes} aria-label={label} title={label}>
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M15 6l-6 6 6 6" />
      </svg>
    </Link>
  );
}
