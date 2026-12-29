import type { SVGProps } from 'react';

type IconProps = {
  size?: number;
  className?: string;
} & Omit<SVGProps<SVGSVGElement>, 'width' | 'height' | 'viewBox'>;

const STROKE = '#1B1A2F';

/** Painted home glyph used by the desktop rail and mobile dock. */
export function TodayNavIcon({ size = 22, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={STROKE}
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      <path d="M3 11l9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="none" />
      <path d="M9 22v-7h6v7" fill="none" />
    </svg>
  );
}

export function CrewNavIcon({ size = 22, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={STROKE}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5" />
      <circle cx="17" cy="9" r="2.6" />
      <path d="M16 14.8c2.7.2 5 2 5 4.7" />
    </svg>
  );
}

export function SkillsNavIcon({ size = 22, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={STROKE}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      <circle cx="12" cy="9.5" r="6" />
      <path d="M8.5 14.5l-1.5 6.5 5-2.6 5 2.6-1.5-6.5" />
    </svg>
  );
}

export function YouNavIcon({ size = 22, className, ...rest }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={STROKE}
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 21c0-4.1 3.4-6.8 7.5-6.8s7.5 2.7 7.5 6.8" />
    </svg>
  );
}

/** Painted Ollie owl stamp (butter disc, indigo owl, vermilion beak). Decorative. */
export function OllieStamp({
  size = 40,
  className,
  ...rest
}: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 80 80"
      aria-hidden="true"
      focusable="false"
      className={className}
      {...rest}
    >
      <circle cx="40" cy="40" r="40" fill="#F6C453" />
      <path
        d="M15 39 C15 12 65 12 65 39"
        fill="none"
        stroke="#1B1A2F"
        strokeWidth="6.5"
        strokeLinecap="round"
      />
      <path
        d="M15 39 C15 12 65 12 65 39"
        fill="none"
        stroke="#1E2A78"
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      <path d="M24 26 L16 14 L32 22 Z" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="2.4" strokeLinejoin="round" />
      <path d="M56 26 L64 14 L48 22 Z" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="2.4" strokeLinejoin="round" />
      <circle cx="40" cy="45" r="24" fill="#1E2A78" stroke="#1B1A2F" strokeWidth="2.8" />
      <path
        d="M40 31 C36 25 22 25 18 35 C15 44 20 56 32 58 C36 59 38 57 40 55 C42 57 44 59 48 58 C60 56 65 44 62 35 C58 25 44 25 40 31 Z"
        fill="#FBF1DE"
        stroke="#1B1A2F"
        strokeWidth="2.2"
      />
      <circle cx="30" cy="42" r="8" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="2.2" />
      <circle cx="31" cy="42.5" r="4.5" fill="#1B1A2F" />
      <circle cx="29" cy="40.5" r="1.8" fill="#FFFFFF" />
      <circle cx="50" cy="42" r="8" fill="#FFFFFF" stroke="#1B1A2F" strokeWidth="2.2" />
      <circle cx="49" cy="42.5" r="4.5" fill="#1B1A2F" />
      <circle cx="47" cy="40.5" r="1.8" fill="#FFFFFF" />
      <path d="M40 46 L45 52 L40 58 L35 52 Z" fill="#E4472B" stroke="#1B1A2F" strokeWidth="2" strokeLinejoin="round" />
      <rect x="9" y="33" width="11" height="20" rx="5.5" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2.4" />
      <rect x="60" y="33" width="11" height="20" rx="5.5" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2.4" />
    </svg>
  );
}
