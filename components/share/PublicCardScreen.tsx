import Link from 'next/link';
import {
  APP_TAGLINE,
  EVENT_LABEL,
  PAGES,
  type ShareCardData,
} from '@/lib/contracts';
import { Wordmark } from '@/components/brand/Wordmark';
import { Kite, Rosette, Star4 } from '@/components/brand/Motifs';
import { PracticeArch } from '@/components/brand/PracticeArch';
import { ProofFive } from '@/components/proof/ProofFive';
import { ShareCardWeekStrip } from '@/components/proof/ShareCardWeekStrip';
import { Seal } from '@/components/ui/Seal';
import { Ribbon } from '@/components/ui/Ribbon';
import { ButtonLink } from '@/components/ui/Button';
import styles from './PublicCardScreen.module.css';

export type PublicCardScreenProps =
  | { mode: 'missing'; card?: undefined }
  | { mode?: 'card'; card: ShareCardData };

function padIssue(issueNo: number): string {
  return String(Math.max(0, Math.round(issueNo))).padStart(2, '0');
}

/** Proof dates are calendar days (YYYY-MM-DD in IST); format in UTC so the day never shifts. */
function formatProofDate(proofDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(proofDate);
  if (!match) return proofDate;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (Number.isNaN(date.getTime())) return proofDate;
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(date);
}

/** Decorative barcode — same sketch-board footer feel as the Marked Card. */
function CardBarcode({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="68"
      height="32"
      viewBox="0 0 68 32"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="2" y="2" width="3" height="28" fill="#1B1A2F" />
      <rect x="7" y="2" width="1.5" height="28" fill="#1B1A2F" />
      <rect x="11" y="2" width="4" height="26" fill="#1B1A2F" />
      <rect x="18" y="2" width="2" height="28" fill="#1B1A2F" />
      <rect x="22" y="2" width="1.5" height="25" fill="#1B1A2F" />
      <rect x="26" y="2" width="3.5" height="28" fill="#1B1A2F" />
      <rect x="32" y="2" width="2" height="27" fill="#1B1A2F" />
      <rect x="36" y="2" width="4.5" height="28" fill="#1B1A2F" />
      <rect x="43" y="2" width="1.5" height="26" fill="#1B1A2F" />
      <rect x="47" y="2" width="3" height="28" fill="#1B1A2F" />
      <rect x="52" y="2" width="2" height="27" fill="#1B1A2F" />
      <rect x="56" y="2" width="4" height="28" fill="#1B1A2F" />
      <rect x="63" y="2" width="2.5" height="28" fill="#1B1A2F" />
    </svg>
  );
}

function CornerFlourish({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      width="14"
      height="14"
      viewBox="0 0 14 14"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M1.5 12.5 V4 Q1.5 1.5 4 1.5 H12.5"
        fill="none"
        stroke="#1B1A2F"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle cx="4.6" cy="4.6" r="1.4" fill="#F6A723" stroke="#1B1A2F" strokeWidth="1" />
    </svg>
  );
}

/** Painted indigo field with kite, rosette and stars. Decorative only. */
function FieldBackdrop() {
  return (
    <div className={styles.field} aria-hidden="true">
      <svg
        className={styles.trail}
        viewBox="0 0 420 820"
        preserveAspectRatio="xMidYMid slice"
        focusable="false"
      >
        <path
          d="M-20 150 Q100 78 220 156 T440 118"
          fill="none"
          stroke="#FBF1DE"
          strokeWidth="2.4"
          strokeDasharray="5 11"
          strokeLinecap="round"
          opacity="0.22"
        />
        <path
          d="M-30 690 Q130 604 280 668 T450 620"
          fill="none"
          stroke="#FBF1DE"
          strokeWidth="2"
          strokeDasharray="4 10"
          strokeLinecap="round"
          opacity="0.16"
        />
        <path
          d="M360 62 L364 72 L374 76 L364 80 L360 90 L356 80 L346 76 L356 72 Z"
          fill="#FFC64B"
          stroke="#1B1A2F"
          strokeWidth="1.6"
        />
        <path
          d="M24 742 L27 750 L35 753 L27 756 L24 764 L21 756 L13 753 L21 750 Z"
          fill="#FBF1DE"
          opacity="0.8"
        />
        <circle cx="20" cy="392" r="4" fill="#F6A723" />
        <circle cx="386" cy="474" r="4" fill="#E4472B" />
        <circle cx="116" cy="42" r="3" fill="#FBF1DE" opacity="0.55" />
        <circle cx="356" cy="756" r="3.5" fill="#FBF1DE" opacity="0.5" />
      </svg>
      <Kite className={styles.kite} />
      <Rosette className={styles.rosette} />
      <Star4 className={styles.starA} />
      <Star4 className={styles.starB} />
      <Star4 className={styles.starC} />
    </div>
  );
}

function TopBar() {
  return (
    <header className={styles.topBar}>
      <Link href={PAGES.landing} className={styles.homeLink} aria-label="Elo home">
        <Wordmark tone="cream" />
      </Link>
    </header>
  );
}

function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <Wordmark tone="cream" />
      <span className={styles.tagline}>{APP_TAGLINE}</span>
    </footer>
  );
}

function MissingScreen() {
  return (
    <div className={styles.screen}>
      <FieldBackdrop />
      <TopBar />
      <main className={styles.main} data-testid="public-card-missing">
        <section className={styles.missingCard} aria-labelledby="public-card-missing-title">
          <Kite className={styles.missingKite} />
          <h1 id="public-card-missing-title" className={styles.missingTitle}>
            This Proof Card isn&apos;t here
          </h1>
          <p className={styles.missingLine}>
            The link may be mistyped, or the card was removed.
          </p>
          <div className={styles.missingActions}>
            <ButtonLink href={PAGES.landing} variant="primary" size="lg" full>
              Start your own practice
            </ButtonLink>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

function CardScreen({ card }: { card: ShareCardData }) {
  const cappedNote =
    card.isRescue || card.capped ? '2-minute version, capped at 6.0' : null;
  const streakLabel = `${card.streak} ${card.streak === 1 ? 'day' : 'days'} streak`;
  const dateLabel = formatProofDate(card.proofDate);

  return (
    <div className={styles.screen}>
      <FieldBackdrop />
      <TopBar />
      <main className={styles.main}>
        <div className={styles.cardScene}>
          <div className={styles.cardWrap}>
            <div className={styles.sealWrap}>
              <Seal kind="checked" />
            </div>
            <article
              className={styles.proofCard}
              data-testid="public-card"
              aria-labelledby="public-card-title"
            >
              <div className={styles.cardGrain} aria-hidden="true" />
              <div className={styles.borderOuter} aria-hidden="true" />
              <div className={styles.borderInner} aria-hidden="true" />
              <CornerFlourish className={`${styles.corner} ${styles.cornerTl}`} />
              <CornerFlourish className={`${styles.corner} ${styles.cornerTr}`} />
              <CornerFlourish className={`${styles.corner} ${styles.cornerBl}`} />
              <CornerFlourish className={`${styles.corner} ${styles.cornerBr}`} />

              <h1 id="public-card-title" className={styles.ribbonTitle}>
                <Ribbon className={styles.nameRibbon}>
                  {card.sharerName}&apos;s Proof Card
                </Ribbon>
              </h1>
              <div className={styles.metaLine}>
                <span className={styles.eloNo}>Elo #{padIssue(card.issueNo)}</span>
                <span className={styles.eventName}>{EVENT_LABEL[card.event]}</span>
              </div>

              <div className={styles.archWrap}>
                <PracticeArch
                  name={card.sharerName}
                  skill={card.skillName}
                  photoUrl={card.practicePhotoUrl}
                  showPhotoNote={false}
                />
              </div>

              <div className={styles.scoreRow}>
                <div className={styles.scoreLeft}>
                  <span className={styles.scoreLabel}>Proof Score</span>
                  <div className={styles.scoreNumWrap}>
                    <span className={styles.scoreBig}>{card.proofScore.toFixed(1)}</span>
                    <span className={styles.scoreDen}>/10</span>
                  </div>
                  {cappedNote ? <span className={styles.scoreNote}>{cappedNote}</span> : null}
                </div>
              </div>

              <ProofFive
                grid={card.grid}
                uncertain={card.uncertain ?? null}
                animate={false}
                className={styles.cardFive}
              />

              {card.quote ? (
                <div className={styles.quoteWrap}>
                  <p className={styles.quote}>
                    <mark>{card.quote}</mark>
                  </p>
                </div>
              ) : null}

              {card.reading ? (
                <div className={styles.readingWrap} data-testid="public-card-reading">
                  <span className={styles.readingLabel}>Reading</span>
                  <p className={styles.readingTitle}>{card.reading.title}</p>
                  <p className={styles.readingMeta}>
                    {[
                      card.reading.authors.length > 0 ? card.reading.authors.join(', ') : null,
                      card.reading.progressPct !== null ? `${card.reading.progressPct}% read` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
              ) : null}

              <ShareCardWeekStrip week={card.week} className={styles.cardWeekStrip} label="This week" />

              <div className={styles.factRow}>
                <span className={styles.fact}>{streakLabel}</span>
                {card.beat ? (
                  <span className={styles.fact}>
                    Beat {card.beat.k} of {card.beat.of} Crewmates today
                  </span>
                ) : null}
              </div>

              <div className={styles.cardFooter}>
                <div className={styles.issued}>
                  <span className={styles.issuedMain}>Issued to {card.sharerName}</span>
                  <span className={styles.issuedNo}>Proof Day {dateLabel}</span>
                </div>
                <CardBarcode className={styles.barcode} />
              </div>
              <div className={styles.cardBrandRow}>
                <Wordmark tone="ink" className={styles.cardBrandWordmark} />
              </div>
            </article>
          </div>
        </div>

        <section className={styles.below} aria-label="Start your own practice">
          <p className={styles.shareKicker}>Proof Card on Elo</p>
          <h2 className={styles.shareHeadline}>{card.sharerName}&apos;s Proof Card</h2>
          <p className={styles.shareScoreLine}>
            {card.sharerName} scored {card.proofScore.toFixed(1)}/10 on {EVENT_LABEL[card.event]}.{' '}
            {streakLabel}.
          </p>
          <p className={styles.inviteLine}>Different skills. One fair daily proof.</p>
          <div className={styles.ctas}>
            <ButtonLink
              href={PAGES.landing}
              variant="primary"
              size="lg"
              full
              data-testid="public-card-cta"
            >
              Start your own proof
            </ButtonLink>
            <ButtonLink
              href={PAGES.howItWorks}
              variant="underline"
              size="md"
              className={styles.linkOnField}
            >
              How Elo works
            </ButtonLink>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

/**
 * Public Proof Card landing (`/share/[cardId]`).
 * A collectible cream card on the painted indigo field — no Dock, no auth chrome.
 */
export function PublicCardScreen(props: PublicCardScreenProps) {
  if (props.mode === 'missing' || !props.card) {
    return <MissingScreen />;
  }
  return <CardScreen card={props.card} />;
}

export default PublicCardScreen;
