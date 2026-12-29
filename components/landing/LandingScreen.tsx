'use client';

import { useState } from 'react';
import Link from 'next/link';
import { PAGES } from '@/lib/contracts';
import { Owl } from '@/components/brand/Owl';
import { Wordmark } from '@/components/brand/Wordmark';
import { Rosette, Star4 } from '@/components/brand/Motifs';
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
    copy: 'Name a skill, from Guitar to Python. Ollie builds a five-level ladder and a weekly plan around your days.',
  },
  {
    n: '02',
    title: 'Log the practice',
    copy: 'Add your minutes, a note and an optional photo. Type the note or dictate it.',
  },
  {
    n: '03',
    title: 'Tell Ollie what you did',
    copy: 'Record 10 to 28 seconds or type 20 words. Ollie asks one follow-up.',
  },
  {
    n: '04',
    title: 'Keep your Proof Card',
    copy: 'Get a Proof Score, five gems and Ollie\'s note. Share the card with your Crew.',
  },
];

const STACK = [
  {
    name: 'Saaras v4',
    role: 'Hears',
    copy: 'Turns voice notes and proofs into text, including code-mixed speech.',
  },
  {
    name: 'DeepSeek',
    role: 'Structures and coaches',
    copy: 'Builds the ladder, reads proofs and writes Ollie\'s replies.',
  },
  {
    name: 'Prism',
    role: 'Scores',
    copy: 'Applies rubric and safety checks. Flags uncertain checks for a Crewmate.',
  },
  {
    name: 'Bulbul',
    role: 'Speaks',
    copy: 'Reads Ollie\'s prompts, replies and Proof Card notes aloud.',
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
          <span className={styles.cardMeta}>Guitar / Tricky bit</span>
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
            <span className={styles.cardCheckLine}>Evidence 2 / Explain 2 / Struggle 1</span>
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
        <span>Issue 07 / Day 2</span>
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
            <p className={styles.heroKicker}>Painted League</p>
            <h1 id="landing-title" className={styles.heroTitle}>
              Your daily proof,{' '}
              <span className={styles.heroTitleAccent}>
                rated
                <span className={styles.sunPeriod} aria-hidden="true" />
              </span>
            </h1>
            <p className={styles.heroSub}>
              Name a skill, log a few minutes and tell Ollie what you did. Elo turns it into a
              Proof Card to keep, share and bring to your Crew.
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
            <Rosette className={styles.artRosette} />
          </div>
        </div>
      </section>

      <section id="how-it-works" className={styles.sectionHow} aria-labelledby="how-title">
        <div className={styles.sectionInner}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>Daily loop</p>
            <h2 id="how-title" className={styles.sectionTitle}>
              One practice, one Proof Card
            </h2>
            <p className={styles.sectionLead}>
              Pick a skill, log the practice and tell Ollie what you did.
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
            <p>
              Five prompts rotate through the week: Practice update, Tricky bit, From memory,
              Try it another way, Then and now.
            </p>
          </div>
        </div>
      </section>

      <section id="proof-card" className={styles.sectionCard} aria-labelledby="proof-card-title">
        <div className={styles.sectionInner}>
          <div className={styles.showcaseGrid}>
            <div className={styles.showcaseCopy}>
              <p className={styles.kicker}>Proof Card</p>
              <h2 id="proof-card-title" className={styles.sectionTitle}>
                A receipt for your practice
              </h2>
              <p className={styles.sectionLead}>
                Every scored proof becomes a painted card with its score, five gems and Ollie&apos;s
                note. Share it with your Crew or send the public link.
              </p>
              <ul className={styles.checkList}>
                <li>
                  <span className={styles.checkBullet} aria-hidden="true" />
                  Proof Score out of 10 from Evidence, Explain and Struggle.
                </li>
                <li>
                  <span className={styles.checkBullet} aria-hidden="true" />
                  Proof 5 gems for Show Up, Evidence, Explain, Struggle and Growth.
                </li>
                <li>
                  <span className={styles.checkBullet} aria-hidden="true" />
                  Ollie&apos;s line and a shareable card, with your photo if you added one.
                </li>
              </ul>
              <Button variant="primary" size="md" onClick={() => setAuthMode('signup')}>
                Start practising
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
            </div>
          </div>
        </div>
      </section>

      <section className={styles.sectionLeague} aria-labelledby="league-title">
        <div className={styles.sectionInner}>
          <div className={styles.sectionHead}>
            <p className={styles.kicker}>Season League</p>
            <h2 id="league-title" className={styles.sectionTitle}>
              Fair by design
            </h2>
            <p className={styles.sectionLead}>
              Your Crew&apos;s five-day Season League rewards steady practice and honest proof.
            </p>
          </div>

          <div className={styles.leagueGrid}>
            <div className={styles.weightsCard}>
              <h3 className={styles.weightsTitle}>League score</h3>
              <div className={styles.weightRow}>
                <div className={styles.weightHead}>
                  <span>Proof Quality</span>
                  <strong>55%</strong>
                </div>
                <span className={styles.weightBar}>
                  <span className={styles.weightFill} style={{ width: '55%' }} />
                </span>
                <p>Average Proof Score. Rescue proofs are capped.</p>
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
                <p>Days practised on your plan.</p>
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
                <p>Improvement against your starting point.</p>
              </div>
              <p className={styles.weightsNote}>Your plan sets the pace.</p>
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
                Growth. Growth is feedback only and never enters the Proof Score.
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
            <p className={styles.kicker}>Sarvam stack</p>
            <h2 id="stack-title" className={styles.sectionTitle}>
              Voice, coaching, scoring and speech
            </h2>
            <p className={styles.sectionLead}>Each tool has one job.</p>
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
                speaks and writes in that language.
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
              <p className={styles.kickerLight}>Android</p>
              <h2 id="android-title" className={styles.androidTitle}>
                Elo on Android
              </h2>
              <p className={styles.androidText}>
                The Android preview has the same cards, voice notes, recorder and Crew feed.
                Install the APK from the GitHub release page.
              </p>
            </div>
            <a
              href={ANDROID_PREVIEW_URL}
              className={styles.androidButton}
              target="_blank"
              rel="noreferrer"
            >
              Download APK
            </a>
          </div>
        </div>
      </section>

      <section className={styles.finalCta} aria-labelledby="final-cta-title">
        <div className={styles.finalInner}>
          <h2 id="final-cta-title" className={styles.finalTitle}>
            Start with one practice
          </h2>
          <p className={styles.finalCopy}>
            Pick a skill, log a few minutes and get a Proof Card.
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
              Sign in
            </button>
          </div>
        </div>
      </section>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span className={styles.footerBrand}>Elo / Painted League</span>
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
