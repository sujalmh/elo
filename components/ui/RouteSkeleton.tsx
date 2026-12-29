import styles from './RouteSkeleton.module.css';

export type RouteSkeletonVariant = 'crew' | 'skill' | 'receipt' | 'today' | 'settings' | 'share';

/**
 * Static page-shaped skeleton shown by route `loading.tsx` files while the next
 * server page streams in. Keeps the sidebar and field colour stable so a tab
 * switch never flashes a blank page.
 */
export function RouteSkeleton({ variant }: { variant: RouteSkeletonVariant }) {
  const label =
    variant === 'crew'
      ? 'Loading Crew'
      : variant === 'skill'
        ? 'Loading Skills'
        : variant === 'receipt'
          ? 'Loading Proof Card'
          : variant === 'settings'
            ? 'Loading Settings'
            : variant === 'share'
              ? 'Loading shared Proof Card'
              : 'Loading Today';

  return (
    <div
      className={`${styles.screen} ${styles[variant]}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label}
      data-testid={`route-skeleton-${variant}`}
    >
      <div className={styles.inner}>
        <div className={styles.topRow}>
          <span className={`${styles.block} ${styles.titleBlock}`} />
          <span className={`${styles.block} ${styles.pillBlock}`} />
        </div>
        {variant === 'receipt' || variant === 'share' ? (
          <div className={styles.receiptLayout}>
            <span className={`${styles.block} ${styles.receiptCard}`} />
            <div className={styles.receiptSide}>
              <span className={`${styles.block} ${styles.buttonBlock}`} />
              <span className={`${styles.block} ${styles.lineBlock}`} />
              <span className={`${styles.block} ${styles.lineBlockWide}`} />
              <span className={`${styles.block} ${styles.lineBlock}`} />
              <span className={`${styles.block} ${styles.lineBlockWide}`} />
            </div>
          </div>
        ) : (
          <div className={styles.grid}>
            <div className={styles.mainCol}>
              <span className={`${styles.block} ${styles.heroBlock}`} />
              <span className={`${styles.block} ${styles.wideBlock}`} />
              <span className={`${styles.block} ${styles.wideBlockShort}`} />
            </div>
            <div className={styles.railCol}>
              <span className={`${styles.block} ${styles.railBlock}`} />
              <span className={`${styles.block} ${styles.railBlockTall}`} />
            </div>
          </div>
        )}
        <span className={styles.srOnly}>{label}</span>
      </div>
    </div>
  );
}
