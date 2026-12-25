import type { AvatarColor } from '@/lib/contracts';
import styles from './Medallion.module.css';

export type MedallionSize = 'sm' | 'md' | 'lg' | 'xl';
export type MedallionMotif =
  | 'guitar'
  | 'laptop'
  | 'books'
  | 'speech'
  | 'pan'
  | 'dumbbell'
  | 'none';

export interface MedallionProps {
  initial: string;
  color: AvatarColor;
  size?: MedallionSize;
  motif?: MedallionMotif;
  className?: string;
  title?: string;
}

/** Tiny painted motif glyphs (ink outlines, marigold/leaf/vermilion fills). */
function MotifGlyph({ motif }: { motif: Exclude<MedallionMotif, 'none'> }) {
  switch (motif) {
    case 'guitar':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <g transform="translate(10,10) rotate(-32)">
            <rect x="-1.1" y="-8" width="2.2" height="7" rx="1" fill="#1B1A2F" />
            <path
              d="M0 -2 C-3.2 -2 -4 1 -3 3 C-5 4 -5 8 -2 9 L2 9 C5 8 5 4 3 3 C4 1 3.2 -2 0 -2 Z"
              fill="#E4472B"
              stroke="#1B1A2F"
              strokeWidth="1.3"
            />
            <circle cx="0" cy="3" r="1.4" fill="#FBF1DE" />
          </g>
        </svg>
      );
    case 'laptop':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <rect x="4.5" y="4.5" width="11" height="8" rx="1.6" fill="#1B1A2F" stroke="#1B1A2F" strokeWidth="1.6" />
          <rect x="6" y="6" width="8" height="5" rx="0.7" fill="#1E2A78" />
          <path d="M2.5 14.5 H17.5 L15.8 17 H4.2 Z" fill="#FBF1DE" stroke="#1B1A2F" strokeWidth="1.5" strokeLinejoin="round" />
          <path d="M7.5 8.4 L9.8 9.7 L7.5 11 Z" fill="#F6A723" />
        </svg>
      );
    case 'books':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <rect x="3" y="10.5" width="14" height="4.2" rx="1" fill="#1E7A52" stroke="#1B1A2F" strokeWidth="1.5" />
          <rect x="4.5" y="14.2" width="13" height="2.4" rx="0.9" fill="#FBF1DE" stroke="#1B1A2F" strokeWidth="1.4" />
          <rect x="5" y="6.2" width="11.5" height="4.2" rx="1" fill="#E4472B" stroke="#1B1A2F" strokeWidth="1.5" />
          <path d="M7 8.3 H14.6" stroke="#FBF1DE" strokeWidth="1.3" strokeLinecap="round" />
          <path d="M5.6 12.6 H14.4" stroke="#FFC64B" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case 'speech':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path
            d="M4 5.2 C4 3.9 5 3 6.3 3 H13.7 C15 3 16 3.9 16 5.2 V10.8 C16 12.1 15 13 13.7 13 H9.4 L6 16 V13 H6.3 C5 13 4 12.1 4 10.8 Z"
            fill="#FBF1DE"
            stroke="#1B1A2F"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <circle cx="7.6" cy="8" r="1.1" fill="#1B1A2F" />
          <circle cx="10.2" cy="8" r="1.1" fill="#1B1A2F" />
          <circle cx="12.8" cy="8" r="1.1" fill="#1B1A2F" />
        </svg>
      );
    case 'pan':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="M12.6 11.4 L16.8 15.6" stroke="#1B1A2F" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M12.6 11.4 L16.8 15.6" stroke="#7A4B2A" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="8.6" cy="8.6" r="5.4" fill="#2F6F9F" stroke="#1B1A2F" strokeWidth="1.7" />
          <circle cx="8.6" cy="8.6" r="3" fill="#F6A723" stroke="#1B1A2F" strokeWidth="1.3" />
          <path d="M7.2 7.4 Q8.2 6.5 9.4 7" fill="none" stroke="#FBF1DE" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case 'dumbbell':
      return (
        <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path d="M6.5 10 H13.5" stroke="#1B1A2F" strokeWidth="2.2" strokeLinecap="round" />
          <rect x="3.6" y="5.2" width="3.2" height="9.6" rx="1.2" fill="#E4472B" stroke="#1B1A2F" strokeWidth="1.6" />
          <rect x="13.2" y="5.2" width="3.2" height="9.6" rx="1.2" fill="#E4472B" stroke="#1B1A2F" strokeWidth="1.6" />
          <path d="M6.6 8.2 V11.8 M13.4 8.2 V11.8" stroke="#FFC64B" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
  }
}

/**
 * Painted initial medallion used wherever a person appears until an opt-in
 * practice photo exists. No AI faces: initial in a member-colour disc with an
 * ink outline, hard offset shadow and an optional tiny painted motif.
 */
export function Medallion({
  initial,
  color,
  size = 'md',
  motif = 'none',
  className,
  title,
}: MedallionProps) {
  const glyph = initial.trim().slice(0, 1).toUpperCase() || '?';
  const classes = [styles.medallion, className].filter(Boolean).join(' ');
  const label = (title ?? `${glyph} medallion`).trim();

  return (
    <span
      className={classes}
      data-color={color}
      data-size={size}
      {...(label === ''
        ? ({ 'aria-hidden': true } as const)
        : ({ role: 'img', 'aria-label': label } as const))}
    >
      <span className={styles.disc}>
        <span className={styles.shine} aria-hidden="true" />
        <span className={styles.initial} aria-hidden="true">
          {glyph}
        </span>
      </span>
      {motif !== 'none' ? (
        <span className={styles.badge} aria-hidden="true">
          <MotifGlyph motif={motif} />
        </span>
      ) : null}
    </span>
  );
}
