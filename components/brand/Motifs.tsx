import styles from './Motifs.module.css';

export interface MotifProps {
  className?: string;
}

/** Patang kite — vermilion with a marigold half and a cream tail. Decorative. */
export function Kite({ className }: MotifProps) {
  return (
    <svg
      className={[styles.motif, className].filter(Boolean).join(' ')}
      width={36}
      height={52}
      viewBox="0 0 58 84"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <g transform="translate(26, 6) rotate(18)">
        <path d="M0 0 L15 17 L0 36 L-15 17 Z" fill="#E4472B" stroke="#1B1A2F" strokeWidth="2.2" strokeLinejoin="round" />
        <path d="M0 0 L15 17 L0 17 Z" fill="#F6A723" />
        <line x1="0" y1="0" x2="0" y2="36" stroke="#1B1A2F" strokeWidth="1.6" />
        <path d="M-15 17 Q0 10 15 17" fill="none" stroke="#1B1A2F" strokeWidth="1.6" />
        <path d="M0 36 L-6 45 L6 45 Z" fill="#FFC64B" stroke="#1B1A2F" strokeWidth="1.8" strokeLinejoin="round" />
        <path d="M0 45 Q-10 58 4 70" fill="none" stroke="#FBF1DE" strokeWidth="1.8" strokeLinecap="round" />
      </g>
    </svg>
  );
}

/** Marigold rosette — five marigold petals around a vermilion-deep centre. */
export function Rosette({ className }: MotifProps) {
  return (
    <svg
      className={[styles.motif, className].filter(Boolean).join(' ')}
      width={36}
      height={36}
      viewBox="0 0 40 40"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="20" cy="9" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2" />
      <circle cx="30.5" cy="16.5" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2" />
      <circle cx="26.5" cy="28.5" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2" />
      <circle cx="13.5" cy="28.5" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2" />
      <circle cx="9.5" cy="16.5" r="7" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2" />
      <circle cx="20" cy="20" r="6" fill="#C7361C" stroke="#1B1A2F" strokeWidth="2" />
    </svg>
  );
}

/** Four-point painted star in marigold-light. */
export function Star4({ className }: MotifProps) {
  return (
    <svg
      className={[styles.motif, className].filter(Boolean).join(' ')}
      width={24}
      height={24}
      viewBox="0 0 32 32"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M16 2 L19.5 12.5 L30 16 L19.5 19.5 L16 30 L12.5 19.5 L2 16 L12.5 12.5 Z"
        fill="#FFC64B"
        stroke="#1B1A2F"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Small painted leaf sprig for quiet corners. */
export function LeafSprig({ className }: MotifProps) {
  return (
    <svg
      className={[styles.motif, className].filter(Boolean).join(' ')}
      width={32}
      height={32}
      viewBox="0 0 44 44"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M8 38 Q18 24 36 8" fill="none" stroke="#155C3D" strokeWidth="3" strokeLinecap="round" />
      <path
        d="M16 28 C6 24 4 34 12 38 C17 36 19 32 16 28 Z"
        fill="#1E7A52"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M24 18 C30 8 40 12 36 22 C31 26 25 24 24 18 Z"
        fill="#1E7A52"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}
