'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { PAGES } from '@/lib/contracts';
import { Wordmark } from '@/components/brand/Wordmark';
import { useOllieChat } from '@/components/ollie/OllieChatProvider';
import {
  CrewNavIcon,
  OllieStamp,
  SkillsNavIcon,
  TodayNavIcon,
  YouNavIcon,
} from './NavIcons';
import styles from './AppShell.module.css';

const NAV_ITEMS = [
  { key: 'today', href: PAGES.today, label: 'Today', Icon: TodayNavIcon },
  { key: 'crew', href: PAGES.crew, label: 'Crew', Icon: CrewNavIcon },
  { key: 'skill', href: PAGES.skill, label: 'Skills', Icon: SkillsNavIcon },
  { key: 'settings', href: PAGES.settings, label: 'You', Icon: YouNavIcon },
] as const;

function isActivePath(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * App shell: a painted left navigation rail on desktop/tablet landscape
 * (Today, Crew, Skills, You + Talk with Ollie) and a full-width canvas.
 * On small screens the rail hides and each screen renders the bottom Dock.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { openChat } = useOllieChat();

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar} data-testid="app-sidebar">
        <div className={styles.brandRow}>
          <Link href={PAGES.today} className={styles.brandLink}>
            <Wordmark tone="ink" className={styles.brandMark} />
          </Link>
        </div>

        <nav className={styles.nav} aria-label="Main">
          <ul className={styles.navList}>
            {NAV_ITEMS.map(({ key, href, label, Icon }) => {
              const active = isActivePath(pathname, href);
              return (
                <li key={key}>
                  <Link
                    href={href}
                    className={[styles.navItem, active ? styles.navActive : '']
                      .filter(Boolean)
                      .join(' ')}
                    aria-current={active ? 'page' : undefined}
                    data-testid={`sidebar-${key}`}
                  >
                    <span className={styles.navIcon}>
                      <Icon size={21} />
                    </span>
                    <span className={styles.navLabel}>{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className={styles.railFoot}>
          <button
            type="button"
            className={styles.ollieBtn}
            aria-label="Talk with Ollie"
            data-testid="sidebar-ollie"
            onClick={() => openChat({ surface: 'coach' })}
          >
            <span className={styles.ollieStampWrap}>
              <OllieStamp size={44} className={styles.ollieStamp} />
            </span>
            <span className={styles.ollieCopy}>
              <span className={styles.ollieKicker}>Ollie</span>
              <span className={styles.ollieLabel}>Talk with Ollie</span>
            </span>
          </button>
        </div>
      </aside>

      <div className={styles.main}>{children}</div>
    </div>
  );
}
