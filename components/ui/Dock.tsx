'use client';

import Link from 'next/link';
import { PAGES } from '@/lib/contracts';
import { useOllieChat } from '@/components/ollie/OllieChatProvider';
import {
  CrewNavIcon,
  OllieStamp,
  SkillsNavIcon,
  TodayNavIcon,
  YouNavIcon,
} from './NavIcons';
import styles from './Dock.module.css';

export type DockTab = 'today' | 'crew' | 'skill' | 'settings';

export interface DockProps {
  active: DockTab;
}

function itemClass(isActive: boolean): string {
  return [styles.item, isActive ? styles.active : styles.inactive].filter(Boolean).join(' ');
}

/**
 * Small-screen bottom dock: Today, Crew, raised painted Ollie stamp (opens chat),
 * Skills, You. Hidden on desktop where the sidebar rail takes over. Every target
 * is 44px+ and the active pill is reduced-motion safe.
 */
export function Dock({ active }: DockProps) {
  const { openChat } = useOllieChat();
  const isToday = active === 'today';
  const isCrew = active === 'crew';
  const isSkill = active === 'skill';
  const isSettings = active === 'settings';

  return (
    <nav className={styles.dock} aria-label="Bottom navigation" data-testid="bottom-dock">
      <Link
        href={PAGES.today}
        className={itemClass(isToday)}
        aria-current={isToday ? 'page' : undefined}
      >
        <span className={styles.iconWrap}>
          <TodayNavIcon />
        </span>
        <span className={styles.label}>Today</span>
      </Link>

      <Link
        href={PAGES.crew}
        className={itemClass(isCrew)}
        aria-current={isCrew ? 'page' : undefined}
      >
        <span className={styles.iconWrap}>
          <CrewNavIcon />
        </span>
        <span className={styles.label}>Crew</span>
      </Link>

      <div className={styles.micWrap}>
        <button
          type="button"
          className={styles.ollie}
          aria-label="Talk with Ollie"
          data-testid="dock-ollie"
          onClick={() => openChat({ surface: 'coach' })}
        >
          <OllieStamp size={44} className={styles.ollieStamp} />
        </button>
        <span className={styles.ollieLabel} aria-hidden="true">
          Ollie
        </span>
      </div>

      <Link
        href={PAGES.skill}
        className={itemClass(isSkill)}
        aria-current={isSkill ? 'page' : undefined}
      >
        <span className={styles.iconWrap}>
          <SkillsNavIcon />
        </span>
        <span className={styles.label}>Skills</span>
      </Link>

      <Link
        href={PAGES.settings}
        className={itemClass(isSettings)}
        aria-current={isSettings ? 'page' : undefined}
      >
        <span className={styles.iconWrap}>
          <YouNavIcon />
        </span>
        <span className={styles.label}>You</span>
      </Link>
    </nav>
  );
}
