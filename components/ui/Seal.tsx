import styles from './Seal.module.css';

export type SealKind = 'checked' | 'needs_crewmate' | 'baseline';

export interface SealProps {
  kind?: SealKind;
  className?: string;
}

const LABELS: Record<SealKind, string> = {
  checked: 'Checked wax seal',
  needs_crewmate: 'Needs a Crewmate seal',
  baseline: 'Baseline wax seal',
};

/**
 * Scalloped wax seals.
 * - checked: vermilion wax, star, cream CHECKED text.
 * - needs_crewmate: marigold wax, two-line NEEDS A CREWMATE.
 * - baseline: leaf wax, star, cream BASELINE text.
 * Size with the `--seal-size` custom property (defaults to 86px).
 */
export function Seal({ kind = 'checked', className }: SealProps) {
  const classes = [styles.seal, className].filter(Boolean).join(' ');

  if (kind === 'needs_crewmate') {
    return (
      <span className={classes} role="img" aria-label={LABELS.needs_crewmate}>
        <svg viewBox="0 0 110 110" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
          <path
            d="M55 5 C61 5 65 11 71 12 C77 13 83 10 88 15 C93 20 89 26 93 32 C97 37 103 40 104 47 C105 53 100 58 100 64 C100 70 104 76 101 82 C98 88 91 88 87 93 C83 98 81 104 74 105 C67 106 63 101 56 101 C49 101 44 106 37 104 C30 102 29 95 24 90 C19 85 12 85 10 78 C8 71 13 66 12 59 C11 52 5 48 7 41 C9 34 16 32 20 27 C24 22 23 15 29 11 C35 7 41 12 47 11 C50 10 52 5 55 5 Z"
            fill="#F6A723"
            stroke="#1B1A2F"
            strokeWidth="2.8"
            strokeLinejoin="round"
          />
          <circle cx="55" cy="55" r="38" fill="none" stroke="#1B1A2F" strokeWidth="1.8" strokeDasharray="3 2.5" />
          <text
            x="55"
            y="46"
            textAnchor="middle"
            fill="#1B1A2F"
            fontFamily="var(--font-ui), 'Instrument Sans', sans-serif"
            fontWeight="700"
            fontSize="10.4"
            letterSpacing="0.4"
          >
            NEEDS A
          </text>
          <text
            x="55"
            y="59.5"
            textAnchor="middle"
            fill="#1B1A2F"
            fontFamily="var(--font-ui), 'Instrument Sans', sans-serif"
            fontWeight="700"
            fontSize="10.4"
            letterSpacing="0.3"
          >
            CREWMATE
          </text>
          <path d="M55 67 L56.8 71.2 L61 73 L56.8 74.8 L55 79 L53.2 74.8 L49 73 L53.2 71.2 Z" fill="#C7361C" />
        </svg>
      </span>
    );
  }

  const isBaseline = kind === 'baseline';
  const fill = isBaseline ? '#1E7A52' : '#C7361C';

  return (
    <span className={classes} role="img" aria-label={LABELS[kind]}>
      <svg viewBox="0 0 92 92" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">
        <path
          d="M46 4 C51 4 54 9 59 10 C64 11 69 8 73 12 C77 16 74 21 77 26 C80 30 85 32 86 38 C87 43 83 47 83 52 C83 57 87 62 85 67 C82 72 76 72 73 76 C69 80 68 86 62 87 C57 88 53 84 48 84 C42 84 37 88 32 86 C26 84 25 78 21 74 C17 70 11 70 9 65 C7 59 11 55 10 49 C9 44 4 40 6 34 C8 29 14 27 17 23 C20 19 19 13 24 10 C29 7 34 11 39 10 C42 9 43 4 46 4 Z"
          fill={fill}
          stroke="#1B1A2F"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <circle cx="46" cy="46" r="32" fill="none" stroke="#FBF1DE" strokeWidth="1.8" strokeDasharray="3 2.5" />
        <path d="M46 20 L47.9 25.1 L53 27 L47.9 28.9 L46 34 L44.1 28.9 L39 27 L44.1 25.1 Z" fill="#FFC64B" />
        <text
          x="46"
          y="52.5"
          textAnchor="middle"
          fill="#FBF1DE"
          fontFamily="var(--font-ui), 'Instrument Sans', sans-serif"
          fontWeight="700"
          fontSize={isBaseline ? '9.8' : '10.2'}
          letterSpacing={isBaseline ? '0.6' : '0.55'}
        >
          {isBaseline ? 'BASELINE' : 'CHECKED'}
        </text>
        <circle cx="46" cy="62" r="2.2" fill="#FBF1DE" />
      </svg>
    </span>
  );
}
