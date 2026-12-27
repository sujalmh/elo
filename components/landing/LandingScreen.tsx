'use client';

import { useState } from 'react';
import Link from 'next/link';
import { PAGES } from '@/lib/contracts';
import { Owl } from '@/components/brand/Owl';
import { Wordmark } from '@/components/brand/Wordmark';
import { Kite, Rosette, Star4 } from '@/components/brand/Motifs';
import { Button } from '@/components/ui/Button';
import { Ribbon } from '@/components/ui/Ribbon';
import { AuthDialog, type AuthMode } from './AuthDialog';
import styles from './LandingScreen.module.css';

const PROOF_FIVE: ReadonlyArray<{ label: string; value: 1 | 2 }> = [
  { label: 'Show Up', value: 2 },
  { label: 'Evidence', value: 2 },
  { label: 'Explain', value: 2 },
  { label: 'Struggle', value: 1 },
  { label: 'Growth', value: 2 },
];

/** Octagonal Proof 5 gem: leaf for 2, marigold for 1. Example row 2 2 2 1 2. */
function Gem({ label, value }: { label: string; value: 1 | 2 }) {
  const isTwo = value === 2;
  return (
    <div className={styles.gemCol} role="img" aria-label={`${label}: ${value} of 2`}>
      <svg className={styles.gem} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
        <path
          d="M16 3 L32 3 L45 16 L45 32 L32 45 L16 45 L3 32 L3 16 Z"
          fill={isTwo ? '#1E7A52' : '#F6A723'}
          stroke="#1B1A2F"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path
          d="M16 7.5 L32 7.5 L40.5 16"
          fill="none"
          stroke="#FFC64B"
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.9"
        />
        <path
          d="M8 32 L16 40.5 L32 40.5"
          fill="none"
          stroke={isTwo ? '#155C3D' : '#C7361C'}
          strokeWidth="2"
          strokeLinecap="round"
          opacity="0.7"
        />
        <text
          x="24"
          y="30.5"
          textAnchor="middle"
          fill={isTwo ? '#FBF1DE' : '#1B1A2F'}
          fontFamily="var(--font-display), Georgia, 'Times New Roman', serif"
          fontWeight="900"
          fontSize="19"
        >
          {value}
        </text>
      </svg>
      <span className={styles.gemLabel} aria-hidden="true">
        {label}
      </span>
    </div>
  );
}

/**
 * Public landing + auth shell for `/` (Painted League).
 * Indigo poster hero with Ollie, editorial "How Elo works" on paper, and a
 * real auth dialog that posts to /api/auth/signup or /api/auth/login.
 */
export function LandingScreen() {
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);

  return (
    <div className={styles.page}>
      <section className={styles.hero} aria-labelledby="landing-title">
        <div className={styles.heroBackdrop} aria-hidden="true">
          <svg viewBox="0 0 1440 840" preserveAspectRatio="xMidYMid slice" focusable="false">
            <path
              d="M-20 190 Q230 96 520 172 T1070 178 T1500 118"
              fill="none"
              stroke="#FBF1DE"
              strokeWidth="2.4"
              strokeDasharray="5 11"
              strokeLinecap="round"
              opacity="0.26"
            />
            <path
              d="M-30 720 Q380 612 740 682 T1470 640"
              fill="none"
              stroke="#FBF1DE"
              strokeWidth="2"
              strokeDasharray="4 10"
              strokeLinecap="round"
              opacity="0.16"
            />
            {/* Four-point painted stars */}
            <path
              d="M160 96 L164 110 L178 114 L164 118 L160 132 L156 118 L142 114 L156 110 Z"
              fill="#FFC64B"
              opacity="0.9"
            />
            <path
              d="M1210 128 L1213.4 139.6 L1225 143 L1213.4 146.4 L1210 158 L1206.6 146.4 L1195 143 L1206.6 139.6 Z"
              fill="#FBF1DE"
              opacity="0.6"
            />
            <path
              d="M1310 452 L1313.4 463.6 L1325 467 L1313.4 470.4 L1310 482 L1306.6 470.4 L1295 467 L1306.6 463.6 Z"
              fill="#FFC64B"
              opacity="0.7"
            />
            <path
              d="M68 512 L71 521 L80 524 L71 527 L68 536 L65 527 L56 524 L65 521 Z"
              fill="#FBF1DE"
              opacity="0.45"
            />
            {/* Painted dots and petals */}
            <circle cx="286" cy="86" r="6" fill="#F6A723" opacity="0.72" />
            <circle cx="474" cy="118" r="4" fill="#FBF1DE" opacity="0.5" />
            <circle cx="1118" cy="86" r="4.5" fill="#E4472B" opacity="0.66" />
            <circle cx="1166" cy="612" r="6" fill="#F6A723" opacity="0.6" />
            <circle cx="146" cy="700" r="4" fill="#FBF1DE" opacity="0.4" />
            <circle cx="1338" cy="232" r="4" fill="#FBF1DE" opacity="0.42" />
            <path d="M952 744 Q970 734 980 750 Q966 766 950 758 Z" fill="#F6A723" opacity="0.5" />
            <path d="M1010 190 Q1028 182 1036 198 Q1022 212 1008 204 Z" fill="#FBF1DE" opacity="0.22" />
          </svg>
        </div>

        <header className={styles.topbar}>
          <Link href={PAGES.landing} className={styles.brandLink} aria-label="Elo home">
            <Wordmark tone="cream" />
          </Link>
          <button type="button" className={styles.signInLink} onClick={() => setAuthMode('signin')}>
            Sign in
          </button>
        </header>

        <div className={styles.heroGrid}>
          <div className={styles.heroCopy}>
            <h1 id="landing-title" className={styles.heroTitle}>
              Your daily proof, rated
              <span className={styles.sunPeriod} aria-hidden="true" />
            </h1>
            <p className={styles.heroSub}>
              Name any skill you want to grow. Keep a shelf of them, log what you did, and give
              Elo one short daily proof. Ollie listens, asks one question, and your Crew climbs a
              fair Season League.
            </p>
            <div className={styles.heroCtas}>
              <Button variant="primary" size="lg" onClick={() => setAuthMode('signup')}>
                Start your own practice
              </Button>
              <Button variant="underline" size="lg" onClick={() => setAuthMode('signin')}>
                I already have an account
              </Button>
            </div>
          </div>

          <div className={styles.heroArt}>
            <div className={styles.arch}>
              <div className={styles.archInner}>
                <Owl variant="hero" />
              </div>
            </div>
            <Kite className={styles.artKite} />
            <Rosette className={styles.artRosette} />
            <Star4 className={styles.artStar} />
            <Ribbon className={styles.artRibbon} tone="marigold">
              28 seconds a day
            </Ribbon>
          </div>
        </div>
      </section>

      <section id="how-it-works" className={styles.how} aria-labelledby="how-title">
        <div className={styles.howInner}>
          <div className={styles.howHead}>
            <h2 id="how-title" className={styles.howTitle}>
              How Elo works
            </h2>
            <Star4 className={styles.howStar} />
          </div>

          <ol className={styles.steps}>
            <svg
              className={styles.trail}
              viewBox="0 0 1000 40"
              preserveAspectRatio="none"
              aria-hidden="true"
              focusable="false"
            >
              <path
                d="M14 24 Q120 4 250 20 T500 20 T750 22 T986 18"
                fill="none"
                stroke="#1B1A2F"
                strokeWidth="2.6"
                strokeDasharray="2 9"
                strokeLinecap="round"
                opacity="0.5"
              />
            </svg>

            <li className={styles.step}>
              <span className={styles.stepNum} aria-hidden="true">
                1
              </span>
              <h3 className={styles.stepTitle}>Build your shelf with Ollie</h3>
              <p className={styles.stepCopy}>
                Tell Ollie what you want to get better at — one skill or a few, typed or spoken.
                It builds a five-level ladder and a weekly plan for each.
              </p>
            </li>

            <li className={styles.step}>
              <span className={styles.stepNum} aria-hidden="true">
                2
              </span>
              <h3 className={styles.stepTitle}>Log what you did, then give one short proof</h3>
              <p className={styles.stepCopy}>
                Add your minutes, a note and an optional photo. Then record 10 to 28 seconds or
                type it. Today&rsquo;s prompt is shared by everyone: Practice update, Tricky bit,
                From memory, Try it another way, Then and now.
              </p>
            </li>

            <li className={styles.step}>
              <span className={styles.stepNum} aria-hidden="true">
                3
              </span>
              <h3 className={styles.stepTitle}>Answer one question, get a fair score</h3>
              <p className={styles.stepCopy}>
                Ollie asks one follow-up. Every proof is rated on Evidence, Explain and Struggle.
                The Season League adds consistency and a small growth bonus, never XP or popularity.
              </p>
            </li>
          </ol>

          <div className={styles.fairness}>
            <div className={styles.gems}>
              {PROOF_FIVE.map((item) => (
                <Gem key={item.label} label={item.label} value={item.value} />
              ))}
            </div>
            <div className={styles.fairnessCopy}>
              <p className={styles.formula}>
                5% Growth + 55% Proof Quality + 40% Consistency
              </p>
              <p className={styles.formulaNote}>
                No XP. No popularity. Your own plan sets the pace.
              </p>
            </div>
          </div>
        </div>
      </section>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span className={styles.footerBrand}>Elo — Painted League</span>
          <nav className={styles.footerLinks} aria-label="Footer">
            <Link href={PAGES.privacy} className={styles.footerLink}>
              Data &amp; Privacy
            </Link>
            <a
              href="https://github.com/sujalmh/elo"
              className={styles.footerLink}
              target="_blank"
              rel="noreferrer"
            >
              Source on GitHub
            </a>
          </nav>
        </div>
      </footer>

      <AuthDialog
        mode={authMode}
        onClose={() => setAuthMode(null)}
        onAuthRequested={setAuthMode}
      />
    </div>
  );
}
