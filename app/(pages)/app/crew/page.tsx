import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/authz';
import { PAGES } from '@/lib/contracts';
import { getBootstrap } from '@/lib/services/bootstrap';
import { Wordmark } from '@/components/brand/Wordmark';
import { Kite, Star4 } from '@/components/brand/Motifs';
import { BackButton } from '@/components/ui/BackButton';
import { ButtonLink } from '@/components/ui/Button';
import { Dock } from '@/components/ui/Dock';
import { Ribbon } from '@/components/ui/Ribbon';
import { CopyInviteButton } from '@/components/crew/CopyInviteButton';
import styles from '@/components/crew/CrewShell.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Crew — Elo',
  description: 'Your Crew on the Crew Ladder field.',
};

/**
 * Crew — Day-1 honest shell on the leaf-deep Crew Ladder field.
 * Shows real Crew data only (name, member count, role, admin invite); the Ladder,
 * today's board and proof feed are marked as arriving next. No fake standings.
 */
export default async function CrewPage() {
  const user = await getSessionUser();
  if (!user) redirect(PAGES.landing);

  const boot = await getBootstrap(user.id);
  if (!boot.crew || boot.needsOnboarding || !boot.today) redirect(PAGES.onboarding);

  const { crew } = boot;

  return (
    <div className={styles.screen}>
      <div className={styles.field} aria-hidden="true">
        <svg
          className={styles.trail}
          viewBox="0 0 390 844"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M-20 780 C 70 720, 40 650, 130 600 S 250 560, 220 470 S 90 380, 170 300 S 330 230, 300 130 S 230 40, 250 -10"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray="1 13"
            opacity="0.42"
          />
          <path
            d="M420 700 C 340 650, 360 580, 290 540 S 180 520, 200 450"
            fill="none"
            stroke="#FFC64B"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="1 12"
            opacity="0.32"
          />
        </svg>
        <Star4 className={styles.starOne} />
        <Star4 className={styles.starTwo} />
        <Kite className={styles.kite} />
      </div>

      <div className={styles.column}>
        <header className={styles.topbar}>
          <BackButton href={PAGES.today} tone="cream" label="Back to Today" />
          <Wordmark tone="cream" className={styles.wordmark} />
        </header>

        <div className={styles.heroBlock}>
          <Ribbon tone="marigold" className={styles.ribbon}>
            Season League
          </Ribbon>
          <h1 className={styles.crewName}>{crew.name}</h1>
          <div className={styles.metaRow}>
            <span className={styles.metaItem}>
              {crew.memberCount} of {crew.maxMembers} Crewmates
            </span>
            <span className={styles.roleTag}>
              {crew.role === 'admin' ? "You're the admin" : "You're a member"}
            </span>
          </div>
        </div>

        {crew.invite ? (
          <section className={styles.invite} aria-labelledby="crew-invite-title">
            <h2 id="crew-invite-title" className={styles.inviteTitle}>
              Invite your Crew
            </h2>
            <p className={styles.inviteLabel}>Invite code</p>
            <p className={styles.inviteCode}>{crew.invite.code}</p>
            <CopyInviteButton url={crew.invite.url} />
          </section>
        ) : null}

        <section className={styles.honestPanel} aria-labelledby="crew-next-title">
          <div className={styles.honestHead}>
            <h2 id="crew-next-title" className={styles.honestTitle}>
              The Ladder is next
            </h2>
            <Star4 className={styles.honestStar} />
          </div>
          <p className={styles.honestText}>
            The Crew Ladder, today&apos;s board and the proof feed are next on the list. Your
            Crew is ready.
          </p>
          <ButtonLink href={PAGES.today} variant="underline" size="md" className={styles.honestLink}>
            Back to Today
          </ButtonLink>
        </section>
      </div>

      <Dock active="crew" />
    </div>
  );
}
