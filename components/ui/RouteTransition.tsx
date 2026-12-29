'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import styles from './RouteTransition.module.css';

export interface RouteTransitionProps {
  children: ReactNode;
}

/**
 * App-shell route enter transition. Keyed by pathname so each route mounts
 * with a quiet fade/rise; CSS honours prefers-reduced-motion.
 */
export function RouteTransition({ children }: RouteTransitionProps) {
  const pathname = usePathname();
  return (
    <div key={pathname} className={styles.frame} data-route={pathname}>
      {children}
    </div>
  );
}
