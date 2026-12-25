import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/authz';
import { PAGES } from '@/lib/contracts';
import { getBootstrap } from '@/lib/services/bootstrap';
import { Wordmark } from '@/components/brand/Wordmark';
import { LeafSprig, Rosette, Star4 } from '@/components/brand/Motifs';
import { BackButton } from '@/components/ui/BackButton';
import { ButtonLink } from '@/components/ui/Button';
import { Dock } from '@/components/ui/Dock';
import styles from '@/components/skill/SkillShell.module.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Skill — Elo',
  description: "This week's focus, your 2-minute version and weekly plan.",
};

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** Monday-first display order; stored arrays stay 0 = Sunday. */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

function formatTime(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return hhmm;
  const hours24 = Number(match[1]);
  const minutes = match[2];
  const suffix = hours24 >= 12 ? 'pm' : 'am';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${minutes} ${suffix}`;
}

function FlameIcon() {
  return (
    <svg viewBox="0 0 32 36" width="28" height="32" aria-hidden="true" focusable="false">
      <path
        d="M16 2 C19 9 28 13 28 22 C28 30 22.5 34 16 34 C9.5 34 4 30 4 22 C4 16 8.5 11.5 11 8 C11 12 13 13.5 14 13.5 C12 9 14 5 16 2 Z"
        fill="#E4472B"
        stroke="#1B1A2F"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <path
        d="M16 12 C19 16 23 18.5 23 23.5 C23 28 20 31 16 31 C12 31 9 28 9 23.5 C9 18.5 13 16 16 12 Z"
        fill="#FFC64B"
      />
    </svg>
  );
}

/**
 * Skill — Day-1 honest shell on the paper field. Shows only real bootstrap data:
 * this week's focus, the deterministic 2-minute plan, the weekly plan and the
 * current streak. The full tracker, ladder and notebook arrive with the tracker.
 */
export default async function SkillPage() {
  const user = await getSessionUser();
  if (!user) redirect(PAGES.landing);

  const boot = await getBootstrap(user.id);
  if (!boot.crew || boot.needsOnboarding || !boot.today) redirect(PAGES.onboarding);

  const { today } = boot;
  const { plan, twoMinPlan } = today;
  const currentStreak = today.streak.current;

  const activeDays = DAY_ORDER.filter((index) => plan.daysOfWeek?.[index]);
  const daysLine =
    activeDays.length > 0 ? activeDays.map((index) => DAY_NAMES[index]).join(', ') : 'No practice days picked';
  const focusText = today.focusMilestone.trim() || 'Pick a focus from your ladder.';

  return (
    <div className={styles.screen}>
      <div className={styles.doodles} aria-hidden="true">
        <LeafSprig className={styles.leafOne} />
        <Star4 className={styles.starOne} />
        <Rosette className={styles.rosette} />
        <Star4 className={styles.starTwo} />
      </div>

      <div className={styles.column}>
        <header className={styles.topbar}>
          <BackButton href={PAGES.today} tone="ink" label="Back to Today" />
          <Wordmark tone="ink" className={styles.wordmark} />
        </header>

        <h1 className={styles.title}>
          Your practice
          <Star4 className={styles.titleStar} />
        </h1>

        <div className={styles.focusRow}>
          <section className={styles.focusBlock} aria-labelledby="skill-focus-title">
            <h2 id="skill-focus-title" className={styles.focusLabel}>
              This week&apos;s focus
            </h2>
            <p className={styles.focusText}>{focusText}</p>
          </section>

          <div
            className={styles.streakPlate}
            role="img"
            aria-label={`Current streak: ${currentStreak} ${currentStreak === 1 ? 'day' : 'days'}`}
          >
            <FlameIcon />
            <span className={styles.streakNum}>{currentStreak}</span>
            <span className={styles.streakLabel}>day streak</span>
          </div>
        </div>

        <section className={styles.twoMinCard} aria-labelledby="skill-two-min-title">
          <h2 id="skill-two-min-title" className={styles.cardLabel}>
            Your 2-minute version
          </h2>
          <p className={styles.twoMinMinutes}>{twoMinPlan.minutes} minutes</p>
          <p className={styles.twoMinAction}>{twoMinPlan.action}</p>
        </section>

        <section className={styles.planSection} aria-labelledby="skill-plan-title">
          <h2 id="skill-plan-title" className={styles.sectionTitle}>
            Your weekly plan
          </h2>
          <dl className={styles.planList}>
            <div className={styles.planRow}>
              <dt>Practice days</dt>
              <dd>{daysLine}</dd>
            </div>
            <div className={styles.planRow}>
              <dt>Minutes target</dt>
              <dd>{plan.minutesTarget} minutes</dd>
            </div>
            <div className={styles.planRow}>
              <dt>Preferred time</dt>
              <dd>{formatTime(plan.preferredTime)}</dd>
            </div>
            <div className={styles.planRow}>
              <dt>Your if-then sentence</dt>
              <dd className={styles.ifThenText}>{plan.ifThenText}</dd>
            </div>
          </dl>
        </section>

        <section className={styles.notePanel} aria-labelledby="skill-note-title">
          <LeafSprig className={styles.noteLeaf} />
          <div>
            <h2 id="skill-note-title" className={styles.noteTitle}>
              More on the way
            </h2>
            <p className={styles.noteText}>
              Your full ladder, practice log, stats and Ollie&apos;s Notebook arrive with the
              tracker.
            </p>
          </div>
        </section>

        <nav className={styles.links} aria-label="Practice links">
          <ButtonLink href={PAGES.settings} variant="underline" size="md" className={styles.link}>
            Change plan
          </ButtonLink>
          <ButtonLink href={PAGES.today} variant="underline" size="md" className={styles.link}>
            Back to Today
          </ButtonLink>
        </nav>
      </div>

      <Dock active="skill" />
    </div>
  );
}
