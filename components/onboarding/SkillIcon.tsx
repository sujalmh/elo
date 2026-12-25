import type { SkillIconName } from './skills';

export interface SkillIconProps {
  name: SkillIconName;
  className?: string;
}

const INK = '#1B1A2F';
const CREAM = '#FBF1DE';
const MARIGOLD = '#F6A723';
const VERMILION = '#E4472B';
const INDIGO = '#1E2A78';

/**
 * Custom painted tile icons for the skill picker (one inline SVG each).
 * Decorative: the tile label carries the accessible name.
 */
export function SkillIcon({ name, className }: SkillIconProps) {
  const classes = className;
  const common = {
    className: classes,
    viewBox: '0 0 96 96',
    xmlns: 'http://www.w3.org/2000/svg',
    'aria-hidden': true as const,
    focusable: 'false' as const,
  };

  if (name === 'guitar') {
    return (
      <svg {...common}>
        <g transform="translate(48 48) rotate(-28) scale(0.92)">
          <rect x="-5" y="-40" width="10" height="42" rx="4" fill={CREAM} stroke={INK} strokeWidth="4" />
          <rect x="-9" y="-46" width="18" height="11" rx="3.5" fill={INK} />
          <path
            d="M-13 2 C-23 2 -25 12 -19 19 C-31 23 -33 40 -15 44 H15 C33 40 31 23 19 19 C25 12 23 2 13 2 Z"
            fill={VERMILION}
            stroke={INK}
            strokeWidth="4"
            strokeLinejoin="round"
          />
          <circle cx="0" cy="21" r="9" fill={CREAM} stroke={INK} strokeWidth="3.5" />
          <path d="M-11 38 H11" stroke={CREAM} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M-2.6 -38 V40 M0 -38 V40 M2.6 -38 V40" stroke={INK} strokeWidth="1.3" opacity="0.55" />
        </g>
      </svg>
    );
  }

  if (name === 'python') {
    return (
      <svg {...common}>
        <rect x="18" y="18" width="60" height="42" rx="7" fill={CREAM} stroke={INK} strokeWidth="4" />
        <rect x="25" y="25" width="46" height="28" rx="3.5" fill={INDIGO} stroke={INK} strokeWidth="3" />
        <path
          d="M34 34 L43 39.5 L34 45"
          fill="none"
          stroke={MARIGOLD}
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M48 45 H59" stroke={CREAM} strokeWidth="4" strokeLinecap="round" />
        <path d="M11 62 H85 L79 75 H17 Z" fill={CREAM} stroke={INK} strokeWidth="4" strokeLinejoin="round" />
        <path d="M38 68 H58" stroke={INK} strokeWidth="3" strokeLinecap="round" opacity="0.5" />
      </svg>
    );
  }

  if (name === 'upsc') {
    return (
      <svg {...common}>
        <rect x="16" y="60" width="64" height="15" rx="4.5" fill={CREAM} stroke={INK} strokeWidth="4" />
        <rect x="20" y="43" width="56" height="15" rx="4.5" fill="#FFC64B" stroke={INK} strokeWidth="4" />
        <rect x="24" y="26" width="48" height="15" rx="4.5" fill={CREAM} stroke={INK} strokeWidth="4" />
        <path d="M33 34 H52" stroke={INK} strokeWidth="3" strokeLinecap="round" />
        <path d="M29 50.5 H56" stroke={INK} strokeWidth="3" strokeLinecap="round" />
        <path d="M27 67.5 H58" stroke={INK} strokeWidth="3" strokeLinecap="round" />
        <path
          d="M60 17 V42 L65.5 37 L71 42 V17 Z"
          fill={VERMILION}
          stroke={INK}
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (name === 'cooking') {
    return (
      <svg {...common}>
        <path d="M55 49 L85 79" stroke={INK} strokeWidth="12" strokeLinecap="round" />
        <path d="M55 49 L85 79" stroke={CREAM} strokeWidth="5.5" strokeLinecap="round" />
        <circle cx="39" cy="43" r="25" fill={CREAM} stroke={INK} strokeWidth="4" />
        <circle cx="39" cy="43" r="16" fill={MARIGOLD} stroke={INK} strokeWidth="3.5" />
        <path d="M31 40 Q39 31 47 40" fill="none" stroke={CREAM} strokeWidth="3.5" strokeLinecap="round" />
        <path
          d="M28 15 Q24 9 29 3 M42 13 Q38 7 43 1"
          fill="none"
          stroke={CREAM}
          strokeWidth="3.5"
          strokeLinecap="round"
          opacity="0.92"
        />
      </svg>
    );
  }

  if (name === 'fitness') {
    return (
      <svg {...common}>
        <g transform="rotate(-20 48 48)">
          <rect x="36" y="42" width="24" height="12" fill={CREAM} stroke={INK} strokeWidth="4" />
          <rect x="27" y="28" width="15" height="40" rx="6.5" fill={VERMILION} stroke={INK} strokeWidth="4" />
          <rect x="54" y="28" width="15" height="40" rx="6.5" fill={VERMILION} stroke={INK} strokeWidth="4" />
          <rect x="15" y="34" width="11" height="28" rx="5.5" fill={CREAM} stroke={INK} strokeWidth="4" />
          <rect x="70" y="34" width="11" height="28" rx="5.5" fill={CREAM} stroke={INK} strokeWidth="4" />
          <path d="M32 35 V61 M61 35 V61" stroke="#FFC64B" strokeWidth="3" strokeLinecap="round" />
        </g>
      </svg>
    );
  }

  if (name === 'tamil') {
    return (
      <svg {...common}>
        <path
          d="M19 17 H77 A9 9 0 0 1 86 26 V56 A9 9 0 0 1 77 65 H45 L28 82 V65 H19 A9 9 0 0 1 10 56 V26 A9 9 0 0 1 19 17 Z"
          fill={CREAM}
          stroke={INK}
          strokeWidth="4"
          strokeLinejoin="round"
        />
        <text
          x="48"
          y="54"
          textAnchor="middle"
          fontFamily="'Noto Sans Tamil', 'Latha', 'Tamil Sangam MN', 'Nirmala UI', sans-serif"
          fontSize="34"
          fontWeight="700"
          fill={INK}
        >
          அ
        </text>
      </svg>
    );
  }

  // Generic painted star for custom skills.
  return (
    <svg {...common}>
      <path
        d="M48 10 L57 37 L86 48 L57 59 L48 86 L39 59 L10 48 L39 37 Z"
        fill={CREAM}
        stroke={INK}
        strokeWidth="4"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="48" r="9" fill={MARIGOLD} stroke={INK} strokeWidth="3.5" />
    </svg>
  );
}
