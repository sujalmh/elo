import { PAGES } from '@/lib/contracts';
import { Wordmark } from '@/components/brand/Wordmark';
import { Kite } from '@/components/brand/Motifs';
import { ButtonLink } from '@/components/ui/Button';
import styles from './JoinCrew.module.css';

export interface InviteMissingProps {
  /** inactive = unknown/malformed code; error = the server could not look the invite up. */
  kind?: 'inactive' | 'error';
}

/** Friendly cream page for an invite link that cannot be opened. */
export function InviteMissing({ kind = 'inactive' }: InviteMissingProps) {
  const inactive = kind === 'inactive';
  return (
    <div className={styles.missingScreen}>
      <main className={styles.missingCard}>
        <div className={styles.missingTop}>
          <Wordmark tone="ink" />
          <Kite className={styles.missingKite} />
        </div>
        <h1 className={styles.missingTitle}>
          {inactive ? "This invite link isn't active." : "We couldn't open that invite."}
        </h1>
        <p className={styles.missingLine}>
          {inactive
            ? 'Ask your Crewmate for a fresh invite link, or start your own Crew.'
            : 'Something went wrong on our side. Try the link again in a moment.'}
        </p>
        <div className={styles.missingActions}>
          <ButtonLink href={PAGES.landing} variant="primary" size="lg" full>
            Go to Elo home
          </ButtonLink>
        </div>
      </main>
    </div>
  );
}
