import { Wordmark } from '@/components/brand/Wordmark';
import styles from './PageLoading.module.css';

/**
 * Instant route-transition fallback (Next.js `loading.tsx`). Shown immediately on
 * navigation while the next server page streams in, so taps never feel dead.
 */
export function PageLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className={styles.page} role="status" aria-live="polite" aria-busy="true">
      <div className={styles.inner}>
        <Wordmark tone="ink" />
        <span className={styles.spinner} aria-hidden="true" />
        <p className={styles.label}>{label}</p>
      </div>
    </div>
  );
}
