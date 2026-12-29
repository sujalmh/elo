'use client';

import { useState } from 'react';
import Link from 'next/link';
import { PAGES } from '@/lib/contracts';
import { Owl } from '@/components/brand/Owl';
import { Wordmark } from '@/components/brand/Wordmark';
import { Kite, LeafSprig, Rosette, Star4 } from '@/components/brand/Motifs';
import { Seal } from '@/components/ui/Seal';
import { Button } from '@/components/ui/Button';
import { AuthDialog, type AuthMode } from './AuthDialog';
import styles from './LandingScreen.module.css';

const ANDROID_PREVIEW_URL =
  'https://github.com/sujalmh/elo/releases/tag/mobile-v0.1.0-preview';

const PROOF_FIVE = [
  { label: 'Show Up', value: 2 as const },
  { label: 'Evidence', value: 2 as const },
  { label: 'Explain', value: 2 as const },
  { label: 'Struggle', value: 1 as const },
  { label: 'Growth', value: 2 as const },
];

const DAILY_LOOP = [
  {
    n: '01',
    title: 'Pick a skill',
    copy: 'Name anything you want to get better at, from Guitar to Python. Ollie builds a five-level ladder and a weekly plan around your days.',
  },
  {
    n: '02',
    title: 'Log the practice',
    copy: 'Add your minutes, a quick note and an optional photo. Type the note or dictate it with your voice.',
  },
  {
    n: '03',
    title: 'Tell Ollie what you did',
    copy: 'Record 10 to 28 seconds or type at least 20 words. Ollie listens, asks one follow-up, and keeps the prompt honest.',
  },
  {
    n: '04',
    title: 'Keep your Proof Card',
    copy: 'Get a Proof Score and Proof 5 gems for the work you showed. Hear Ollie read the note, share the card, and bring it to your Crew.',
  },
];

const STACK = [
  {
    name: 'Saaras v4',
    role: 'Hears',
    copy: 'Turns your voice notes and proofs into text, including natural code-mixed speech.',
  },
  {
    name: 'DeepSeek',
    role: 'Structures and coaches',
    copy: 'Builds your ladder, reads each proof and writes Ollie\'s replies and questions.',
  },
  {
    name: 'Prism',
    role: 'Keeps scoring fair',
    copy: 'Calibrated rubric tiers and safety checks, with a neutral tile when Ollie is unsure.',
  },
  {
    name: 'Bulbul',
    role: 'Speaks',
    copy: 'Gives Ollie a warm, natural voice for prompts, replies and your Proof Card note.',
  },
];

const LANGUAGES = [
  'English',
  'हिंदी',
  'বাংলা',
  'ગુજરાતી',
  'ಕನ್ನಡ',
  'മലയാളം',
  'मराठी',
  'ଓଡ଼ିଆ',
  'ਪੰਜਾਬੀ',
  'தமிழ்',
  'తెలుగు',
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

/** The painted Proof Card sample used in the hero deck and the Proof Card showcase. */
function SampleProofCard({ compact = false }: { compact?: boolean }) {
  return (
    <article
      className={[styles.proofCard, compact ? styles.proofCardCompact : '']
        .filter(Boolean)
        .join(' ')}
      aria-label="Sample Proof Card for Asha's Guitar tricky bit"
    >
      <div className={styles.cardBand}>
        <span className={styles.cardAvatar} aria-hidden="true">
          A
        </span>
        <span className={styles.cardWho}>
          <span className={styles.cardName}>Asha</span>
          <span className={styles.cardMeta}>Guitar · Tricky bit</span>
        </span>
        <span className={styles.sampleFlag}>Sample card</span>
      </div>
      <div className={styles.cardBody}>
        <div className={styles.cardScoreRow}>
          <div className={styles.medallion} aria-label="Sample Proof Score 8.3 out of 10">
            <Star4 className={styles.medallionStar} />
            <span className={styles.medallionScore}>8.3</span>
            <span className={styles.medallionOf}>/ 10</span>
          </div>
          <div className={styles.cardScoreCopy}>
            <span className={styles.cardKicker}>Proof Score</span>
            <span className={styles.cardCheckLine}>Evidence 2 · Explain 2 · Struggle 1</span>
          </div>
        </div>

        {!compact ? (
          <div className={styles.cardGems}>
            {PROOF_FIVE.map((item) => (
              <Gem key={item.label} label={item.label} value={item.value} />
            ))}
          </div>
        ) : null}

        <blockquote className={styles.cardQuote}>
          &ldquo;I slowed the chord change down and kept my wrist loose.&rdquo;
        </blockquote>
        <p className={styles.cardOllie}>
          <span className={styles.cardOllieTag}>Ollie&apos;s line</span>
          You named the tricky bit and a fix you can try next.
        </p>
      </div>
      <div className={styles.cardFoot}>
        <span>Issue 07 · Day 2</span>
        <span className={styles.cardBarcode} aria-hidden="true" />
      </div>
      <Seal kind="checked" className={styles.cardSeal} />
      <span className={styles.cardInnerFrame} aria-hidden="true" />
    </article>
  );
}

export function LandingScreen() {
  const [authMode, setAuthMode] = useState<AuthMode | null>(null);

  return (
    <div className={styles.page}>
      <section className={styles.hero} aria-labelledby="landing-title">
        <div className={styles.heroBackdrop} aria-hidden="true">
          <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice" focusable="false">
            <path
              d="M-30 200 Q230 92 520 170 T1070 176 T1510 110"
              fill="none"
              stroke="#FBF1DE"
              strokeWidth="2.4"
              strokeDasharray="5 11"
              strokeLinecap="round"
              opacity="0.24"
            />
            <path
              d="M-40 700 Q380 586 760 672 T1480 620"
              fill="none"
              stroke="#FBF1DE"
              strokeWidth="2"
              strokeDasharray="4 10"
              strokeLinecap="round"
              opacity="0.16"
            />
            <path
              d="M160 98 L164 112 L178 116 L164 120 L160 134 L156 120 L142 116 L156 112 Z"
              fill="#FFC64B"
              opacity="0.9"
            />
            <path
              d="M1210 128 L1213.4 139.6 L1225 143 L1213.4 146.4 L1210 158 L1206.6 146.4 L1195 143 L1206.6 139.6 Z"
              fill="#FBF1DE"
              opacity="0.58"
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
            <circle cx="286" cy="86" r="6" fill="#F6A723" opacity="0.72" />
            <circle cx="474" cy="118" r="4" fill="#FBF1DE" opacity="0.5" />
            <circle cx="1118" cy="86" r="4.5" fill="#E4472B" opacity="0.68" />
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
          <nav className={styles.topNav} aria-label="Primary">
            <a href="#how-it-works" className={styles.navLink}>
              How it works
            </a>
            <a href="#proof-card" className={styles.navLink}>
              Proof Card
            </a>
            <a href="#android" className={styles.navLink}>
              Android
            </a>
            <button type="button" className={styles.signInLink} onClick={() => setAuthMode('signin')}>
              Sign in
            </button>
          </nav>
        </header>

        <div className={styles.heroGrid}>
          <div className={styles.heroCopy}>
            <p className={styles.heroKicker}>
              <span className={styles.kickerDot} aria-hidden="true" />
              Painted League · one practice a day
            </p>
            <h1 id="landing-title" className={styles.heroTitle}>
              Your daily proof,{' '}
              <span className={styles.heroTitleAccent}>
                rated
                <span className={styles.sunPeriod} aria-hidden="true" />
              </span>
            </h1>
            <p className={styles.heroSub}>
              Name a skill, log a few honest minutes and tell Ollie what you did. Elo turns it
              into a fair Proof Card you can keep, share and bring to your Crew.
            </p>
            <div className={styles.heroCtas}>
              <Button
                variant="primary"
                size="lg"
                className={styles.heroPrimary}
                onClick={() => setAuthMode('signup')}
              >
                Start practising
              </Button>
              <a href="#how-it-works" className={styles.heroSecondary}>
                See how it works
              </a>
            </div>
            <div className={styles.heroChips} aria-label="Example skills on your shelf">
              <span className={styles.skillChip}>
                <span className={styles.chipDot} data-tone="marigold" aria-hidden="true" />
                Guitar
              </span>
              <span className={styles.skillChip}>
                <span className={styles.chipDot} data-tone="indigo" aria-hidden="true" />
                Python
              </span>
              <span className={styles.skillChip}>
                <span className={styles.chipDot} data-tone="leaf" aria-hidden="true" />
                Reading
              </span>
              <span className={styles.skillChip}>
                <span className={styles.chipDot} data-tone="vermilion" aria-hidden="true" />
                Cooking
              </span>
            </div>
          </div>

          <div className={styles.heroStage} aria-label="Example Proof Card stack">
            <div className={styles.deckShadow} aria-hidden="true" />
            <div className={styles.deckBack} aria-hidden="true">
              <span className={styles.deckBackMark}>
                <Star4 />
              </span>
              <span className={styles.deckBackWord}>elo</span>
            </div>
            <div className={styles.deckFront}>
              <SampleProofCard />
            </div>
            <div className={styles.floatTag} aria-hidden="true">
              <span className={styles.floatTagDot} />
              Ollie asks one follow-up
            </div>
            <div className={styles.floatChip} aria-hidden="true">
              <span className={styles.floatChipOwl}>
                <Owl variant="stamp" title="" />
              </span>
              <span>
                <strong>Voice or typed</strong>
                <span>10 to 28 seconds</span>
              </span>
            </div>
            <Kite className={styles.artKite} />
            <Rosette className={styles.artRosette} />
            <Star4 className={styles.artStar} />
            <LeafSprig className={styles.artLeaf} />
          </div>
        </div>
      </section>

      <section id="how-it-works" className={styles.sectionHow} aria-labelledby="how-title">
        <div className={styles.sectionInner}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>The daily loop</p>
            <h2 id="how-title" className={styles.sectionTitle}>
              One small practice, one real proof
            </h2>
            <p className={styles.sectionLead}>
              Elo is built for the days between lessons. You do the practice, Ollie helps you
              notice what changed, and you keep a receipt of the work.
            </p>
          </div>

          <ol className={styles.loopGrid}>
            {DAILY_LOOP.map((step) => (
              <li key={step.n} className={styles.loopCard}>
                <span className={styles.loopNum} aria-hidden="true">
                  {step.n}
                </span>
                <h3 className={styles.loopTitle}>{step.title}</h3>
                <p className={styles.loopCopy}>{step.copy}</p>
              </li>
            ))}
          </ol>

          <div className={styles.loopNote}>
            <Star4 className={styles.noteStar} />
            <p>
              Five shared prompts keep the week varied: Practice update, Tricky bit, From memory,
              Try it another way, Then and now.
            </p>
          </div>
        </div>
      </section>

      <section id="proof-card" className={styles.sectionCard} aria-labelledby="proof-card-title">
        <div className={styles.sectionInner}>
          <div className={styles.showcaseGrid}>
            <div className={styles.showcaseCopy}>
              <p className={styles.kicker}>Your Proof Card</p>
              <h2 id="proof-card-title" className={styles.sectionTitle}>
                A receipt for the work you actually did
              </h2>
              <p className={styles.sectionLead}>
                Every scored proof becomes a painted card with its score, its five gems and
                Ollie&apos;s note. Share it with your Crew or send the public link.
              </p>
              <ul className={styles.checkList}>
                <li>
                  <span className={styles.checkBullet} aria-hidden="true" />
                  Proof Score out of 10, built from Evidence, Explain and Struggle.
                </li>
                <li>
                  <span className={styles.checkBullet} aria-hidden="true" />
                  Proof 5 gems show where the proof was strong and where it was honest.
                </li>
                <li>
                  <span className={styles.checkBullet} aria-hidden="true" />
                  Ollie&apos;s line and one shareable card, with your photo if you added one.
                </li>
              </ul>
              <Button variant="primary" size="md" onClick={() => setAuthMode('signup')}>
                Start your first card
              </Button>
            </div>

            <div className={styles.showcaseArt}>
              <div className={styles.showcaseFrame}>
                <SampleProofCard compact />
              </div>
              <div className={styles.publicStrip}>
                <span className={styles.publicDot} aria-hidden="true" />
                <span className={styles.publicUrl}>elo / share / proof-card</span>
                <span className={styles.publicTag}>Public preview</span>
              </div>
              <Star4 className={styles.showcaseStar} />
            </div>
          </div>
        </div>
      </section>

      <section className={styles.sectionLeague} aria-labelledby="league-title">
        <div className={styles.sectionInner}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>The Season League</p>
            <h2 id="league-title" className={styles.sectionTitle}>
              Fair by design, not by vibes
            </h2>
            <p className={styles.sectionLead}>
              Your Crew&apos;s five-day Season League pays for steady practice, not popularity.
              Every score is made from three transparent parts.
            </p>
          </div>

          <div className={styles.leagueGrid}>
            <div className={styles.weightsCard}>
              <h3 className={styles.weightsTitle}>How the League score is built</h3>
              <div className={styles.weightRow}>
                <div className={styles.weightHead}>
                  <span>Proof Quality</span>
                  <strong>55%</strong>
                </div>
                <span className={styles.weightBar}>
                  <span className={styles.weightFill} style={{ width: '55%' }} />
                </span>
                <p>Average Proof Score across scored proofs, capped fairly for Rescue proofs.</p>
              </div>
              <div className={styles.weightRow}>
                <div className={styles.weightHead}>
                  <span>Consistency</span>
                  <strong>40%</strong>
                </div>
                <span className={styles.weightBar}>
                  <span
                    className={`${styles.weightFill} ${styles.weightFillLeaf}`}
                    style={{ width: '40%' }}
                  />
                </span>
                <p>Credit for showing up on the days your own plan asks for.</p>
              </div>
              <div className={styles.weightRow}>
                <div className={styles.weightHead}>
                  <span>Growth</span>
                  <strong>5%</strong>
                </div>
                <span className={styles.weightBar}>
                  <span
                    className={`${styles.weightFill} ${styles.weightFillVermilion}`}
                    style={{ width: '5%' }}
                  />
                </span>
                <p>A small bonus for improving against your own starting point.</p>
              </div>
              <p className={styles.weightsNote}>No XP. No popularity. Your plan sets the pace.</p>
            </div>

            <div className={styles.proofFiveCard}>
              <div className={styles.gems}>
                {PROOF_FIVE.map((item) => (
                  <Gem key={item.label} label={item.label} value={item.value} />
                ))}
              </div>
              <h3 className={styles.proofFiveTitle}>Proof 5</h3>
              <p className={styles.proofFiveCopy}>
                Five checks, each scored 0, 1 or 2: Show Up, Evidence, Explain, Struggle and
                Growth. When Ollie is unsure, the check becomes a neutral 1 instead of guessing.
              </p>
              <div className={styles.formulaChip}>
                5% Growth + 55% Proof Quality + 40% Consistency
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className={styles.sectionStack} aria-labelledby="stack-title">
        <div className={styles.sectionInner}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>The Sarvam stack</p>
            <h2 id="stack-title" className={styles.sectionTitle}>
              Voice in, fair score out
            </h2>
            <p className={styles.sectionLead}>
              Four tools do one clear job each, so Ollie can listen closely, coach plainly and
              keep the score honest.
            </p>
          </div>

          <div className={styles.stackGrid}>
            {STACK.map((item) => (
              <article key={item.name} className={styles.stackCard}>
                <p className={styles.stackRole}>{item.role}</p>
                <h3 className={styles.stackName}>{item.name}</h3>
                <p className={styles.stackCopy}>{item.copy}</p>
              </article>
            ))}
          </div>

          <div className={styles.languageBand}>
            <div className={styles.languageCopy}>
              <h3>11 languages</h3>
              <p>
                English and ten Indian languages. Pick yours in Settings and Ollie listens,
                speaks and writes in the same language.
              </p>
            </div>
            <ul className={styles.languageList} aria-label="Supported languages">
              {LANGUAGES.map((language) => (
                <li key={language}>{language}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section id="android" className={styles.sectionAndroid} aria-labelledby="android-title">
        <div className={styles.sectionInner}>
          <div className={styles.androidCard}>
            <div className={styles.androidCopy}>
              <p className={styles.kickerLight}>Elo for Android</p>
              <h2 id="android-title" className={styles.androidTitle}>
                Take Ollie with you
              </h2>
              <p className={styles.androidText}>
                The Android preview carries the same painted cards, voice notes, recorder and
                Crew updates in your pocket. Install the APK from the GitHub release page.
              </p>
            </div>
            <a
              href={ANDROID_PREVIEW_URL}
              className={styles.androidButton}
              target="_blank"
              rel="noreferrer"
            >
              Get the Android preview
              <span aria-hidden="true"> ↗</span>
            </a>
          </div>
        </div>
      </section>

      <section className={styles.finalCta} aria-labelledby="final-cta-title">
        <div className={styles.finalInner}>
          <Star4 className={styles.finalStar} />
          <p className={styles.kicker}>Your first proof</p>
          <h2 id="final-cta-title" className={styles.finalTitle}>
            Start with one small practice today
          </h2>
          <p className={styles.finalCopy}>
            Pick a skill, spend a few minutes on it, and let Ollie turn it into a Proof Card.
          </p>
          <div className={styles.finalActions}>
            <Button variant="primary" size="lg" onClick={() => setAuthMode('signup')}>
              Start practising
            </Button>
            <button
              type="button"
              className={styles.finalSignIn}
              onClick={() => setAuthMode('signin')}
            >
              I already have an account
            </button>
          </div>
        </div>
      </section>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span className={styles.footerBrand}>Elo · Painted League</span>
          <nav className={styles.footerLinks} aria-label="Footer">
            <Link href={PAGES.howItWorks} className={styles.footerLink}>
              How it works
            </Link>
            <a href="#proof-card" className={styles.footerLink}>
              Proof Card
            </a>
            <Link href={PAGES.privacy} className={styles.footerLink}>
              Data &amp; Privacy
            </Link>
            <a
              href={ANDROID_PREVIEW_URL}
              className={styles.footerLink}
              target="_blank"
              rel="noreferrer"
            >
              Android preview
            </a>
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
