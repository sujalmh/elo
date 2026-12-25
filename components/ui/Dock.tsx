import Link from 'next/link';
import { PAGES } from '@/lib/contracts';
import styles from './Dock.module.css';

export type DockTab = 'today' | 'crew' | 'skill' | 'settings';

export interface DockProps {
  active: DockTab;
}

function itemClass(isActive: boolean): string {
  return [styles.item, isActive ? styles.active : styles.inactive].filter(Boolean).join(' ');
}

/**
 * Cream bottom dock: Today, Crew, raised vermilion mic token (start practice),
 * Skill, Settings. The active tab gets a marigold token behind its icon, a
 * bold label and aria-current="page". Every target is 44px+.
 */
export function Dock({ active }: DockProps) {
  const isToday = active === 'today';
  const isCrew = active === 'crew';
  const isSkill = active === 'skill';
  const isSettings = active === 'settings';

  return (
    <nav className={styles.dock} aria-label="Bottom navigation">
      <Link
        href={PAGES.today}
        className={itemClass(isToday)}
        aria-current={isToday ? 'page' : undefined}
      >
        <span className={styles.iconWrap}>
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#1B1A2F"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M3 11l9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
              fill={isToday ? '#FBF1DE' : '#F6A723'}
            />
            <path d="M9 22v-7h6v7" fill={isToday ? '#F6A723' : '#FBF1DE'} />
          </svg>
        </span>
        <span className={styles.label}>Today</span>
      </Link>

      <Link
        href={PAGES.crew}
        className={itemClass(isCrew)}
        aria-current={isCrew ? 'page' : undefined}
      >
        <span className={styles.iconWrap}>
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#1B1A2F"
            strokeWidth="2.3"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="9" cy="8" r="3.5" />
            <path d="M3 20c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5" />
            <circle cx="17" cy="9" r="2.6" />
            <path d="M16 14.8c2.7.2 5 2 5 4.7" />
          </svg>
        </span>
        <span className={styles.label}>Crew</span>
      </Link>

      <div className={styles.micWrap}>
        <Link href={PAGES.today} className={styles.mic} aria-label="Start today's practice">
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <rect x="9" y="3" width="6" height="11" rx="3" fill="#FBF1DE" />
            <path d="M5 11a7 7 0 0 0 14 0" />
            <line x1="12" y1="18" x2="12" y2="21.5" />
          </svg>
        </Link>
      </div>

      <Link
        href={PAGES.skill}
        className={itemClass(isSkill)}
        aria-current={isSkill ? 'page' : undefined}
      >
        <span className={styles.iconWrap}>
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#1B1A2F"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="12" cy="10" r="6" />
            <path d="M8.5 15l-1.5 6 5-2.5 5 2.5-1.5-6" />
          </svg>
        </span>
        <span className={styles.label}>Skill</span>
      </Link>

      <Link
        href={PAGES.settings}
        className={itemClass(isSettings)}
        aria-current={isSettings ? 'page' : undefined}
      >
        <span className={styles.iconWrap}>
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="#1B1A2F"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            focusable="false"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01A1.65 1.65 0 0 0 10 3.09V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </span>
        <span className={styles.label}>Settings</span>
      </Link>
    </nav>
  );
}
