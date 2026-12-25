import type { Metadata } from 'next';
import Link from 'next/link';
import { PAGES } from '@/lib/contracts';
import { Wordmark } from '@/components/brand/Wordmark';
import { Kite, Rosette, Star4 } from '@/components/brand/Motifs';
import { ButtonLink } from '@/components/ui/Button';
import { Ribbon } from '@/components/ui/Ribbon';
import { Seal } from '@/components/ui/Seal';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'How Elo works — Elo',
  description:
    'The daily ritual, five shared prompts, Ollie’s voice, Proof 5 and Proof Score, the 2-minute Rescue, and the fair Season League — a short guide to Elo.',
};

/* ------------------------------------------------------------------ */
/* Local content                                                        */
/* ------------------------------------------------------------------ */

const STEPS: { title: string; text: string }[] = [
  {
    title: 'Build your shelf with Ollie',
    text: 'Say what you want to get better at — one skill or a few, typed or spoken. Ollie sets up a five-level ladder, a weekly plan and one if-then cue for each skill.',
  },
  {
    title: 'Log what you did',
    text: 'After you practise, log your minutes, what you worked on and an optional photo. Elo compares them with your own plan, never with anyone else’s.',
  },
  {
    title: 'Give one proof',
    text: 'Record 10 to 28 seconds for today’s prompt, or type at least 20 words.',
  },
  {
    title: 'Answer one follow-up',
    text: 'For standard prompts Ollie asks one curious question. Answer in 10 to 20 seconds, type it, or say “I don’t know”.',
  },
  {
    title: 'Collect your card',
    text: 'Get a Proof Score and a Proof 5 grid, then share a spoiler-free Proof Card, hear Ollie read the note, or listen to your Crew.',
  },
];

const EVENTS: { name: string; text: string }[] = [
  { name: 'Practice update', text: 'Tell Ollie what you worked on today and one example from it.' },
  {
    name: 'Tricky bit',
    text: 'Name one thing that still feels tricky, and one small fix you’ll try.',
  },
  {
    name: 'From memory',
    text: 'Answer two questions from your earlier proofs, asked before you record.',
  },
  { name: 'Try it another way', text: 'Show how today’s idea works in a new situation.' },
  {
    name: 'Then and now',
    text: 'Tell Ollie what you can do now that you couldn’t on Day 1.',
  },
];

const DEMO_GEMS: { label: string; value: 1 | 2 }[] = [
  { label: 'Show Up', value: 2 },
  { label: 'Evidence', value: 2 },
  { label: 'Explain', value: 2 },
  { label: 'Struggle', value: 1 },
  { label: 'Growth', value: 2 },
];

const LEAGUE_DEFS: { term: string; def: string }[] = [
  {
    term: 'Baseline',
    def: 'Your first full proof of the 5-day Season. It counts in Quality, but it isn’t ranked on the Daily board.',
  },
  {
    term: 'Anchor',
    def: 'The average of your Baseline and your first two scored proofs after it, minus 0.5.',
  },
  {
    term: 'Growth Index',
    def: 'Compares your latest up to three scored proofs with your Anchor, capped from 0 to 1.',
  },
  {
    term: 'Quality',
    def: 'The average Proof Score of every scored proof, with Rescue at the cap, divided by 10.',
  },
  {
    term: 'Consistency',
    def: 'Credit over planned days ended. A full proof earns min(1, minutes ÷ target), a Rescue earns 0.5, and a missed day earns 0.',
  },
  {
    term: 'Eligibility',
    def: 'A Baseline plus at least one ranked full proof.',
  },
  {
    term: 'Most Improved',
    def: 'The highest Growth Index among members with a Baseline and at least two ranked full proofs.',
  },
];

const LEAGUE_ROWS = [
  { name: 'Aisha', skill: 'Python', growth: '1.00', quality: '0.73', consistency: '1.00', league: '85.3' },
  { name: 'Rohan', skill: 'UPSC', growth: '0.52', quality: '0.80', consistency: '0.80', league: '78.5' },
  { name: 'Tanvi', skill: 'Tamil', growth: '0.82', quality: '0.57', consistency: '1.00', league: '75.3' },
  { name: 'Riya', skill: 'Guitar', growth: '0.52', quality: '0.63', consistency: '0.80', league: '69.5' },
];

const STACK: { name: string; text: string }[] = [
  { name: 'Saaras v4', text: 'Speech to text in 23 languages, code-mix aware.' },
  { name: 'Sarvam 105B and a fallback model', text: 'Structured questions, quotes and ladders.' },
  { name: 'Prism', text: 'Safety checks and calibrated scoring tiers.' },
  { name: 'Bulbul v4 Flash', text: 'Ollie’s voice in 11 languages.' },
];

/* ------------------------------------------------------------------ */
/* Small painted gem (ported from the landing Proof 5 row)              */
/* ------------------------------------------------------------------ */

function Gem({ label, value }: { label: string; value: 1 | 2 }) {
  const isTwo = value === 2;
  return (
    <li className={styles.gemCol}>
      <span role="img" aria-label={`${label}: ${value} of 2`} className={styles.gemToken}>
        <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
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
      </span>
      <span className={styles.gemLabel} aria-hidden="true">
        {label}
      </span>
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

/**
 * /how-it-works — public Painted League editorial explainer for judges and
 * new users. Static, no auth, no Dock. One filled primary button (hero CTA).
 */
export default function HowItWorksPage() {
  return (
    <div className={styles.page}>
      {/* Painted indigo hero */}
      <header className={styles.hero}>
        <div className={styles.heroDecor} aria-hidden="true">
          <span className={styles.heroRing} />
          <Kite className={styles.heroKite} />
          <Star4 className={styles.heroStarOne} />
          <Star4 className={styles.heroStarTwo} />
          <Rosette className={styles.heroRosette} />
        </div>

        <div className={styles.heroInner}>
          <div className={styles.topbar}>
            <Link href={PAGES.landing} className={styles.brandLink} aria-label="Elo home">
              <Wordmark tone="cream" />
            </Link>
            <ButtonLink href={PAGES.landing} variant="underline" size="md" className={styles.backLink}>
              Back to Elo
            </ButtonLink>
          </div>

          <div className={styles.heroCopy}>
            <h1 className={styles.heroTitle}>How Elo works</h1>
            <p className={styles.heroTagline}>Your daily proof, rated.</p>
            <p className={styles.heroLede}>
              Elo is a daily practice ritual for small Crews. Keep a shelf of skills you’re
              growing, log what you did, and give one short proof. Ollie listens, asks one curious
              question, and your Crew climbs a fair Season League. Here is the whole system, in
              plain words.
            </p>
            <div className={styles.heroActions}>
              <ButtonLink href={PAGES.landing} variant="primary" size="lg">
                Start your own practice
              </ButtonLink>
            </div>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        {/* 1 — The daily ritual */}
        <section className={styles.section} aria-labelledby="how-ritual">
          <div className={styles.wrap}>
            <h2 id="how-ritual" className={styles.h2}>
              The daily ritual
            </h2>
            <p className={styles.sectionLede}>
              One short loop, once a day. Rest days never break your streak.
            </p>
            <ol className={styles.steps}>
              {STEPS.map((step, index) => (
                <li key={step.title} className={styles.step}>
                  <span className={styles.stepNum} aria-hidden="true">
                    <span className={styles.stepBrush} />
                    <span className={styles.stepDigit}>{index + 1}</span>
                  </span>
                  <div className={styles.stepBody}>
                    <h3 className={styles.stepTitle}>{step.title}</h3>
                    <p className={styles.stepText}>{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* 2 — Five events */}
        <section className={`${styles.section} ${styles.eventsSection}`} aria-labelledby="how-events">
          <div className={styles.wrap}>
            <h2 id="how-events" className={styles.h2}>
              Five prompts, one for everyone
            </h2>
            <p className={styles.sectionLede}>
              Every Season runs five days, one shared prompt per day. Your tracker leads; the
              prompt is a gentle nudge, not a curriculum.
            </p>
            <ul className={styles.events}>
              {EVENTS.map((event, index) => (
                <li key={event.name} className={styles.eventRow}>
                  <span className={styles.eventIndex} aria-hidden="true">
                    {index + 1}
                  </span>
                  <h3 className={styles.eventName}>{event.name}</h3>
                  <p className={styles.eventText}>{event.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 3 — Proof 5 and Proof Score */}
        <section className={styles.section} aria-labelledby="how-proof-five">
          <div className={styles.wrap}>
            <div className={styles.proofCard}>
              <div className={styles.proofCopy}>
                <h2 id="how-proof-five" className={styles.h2}>
                  Proof 5 and your Proof Score
                </h2>
                <p className={styles.bodyText}>
                  Three checks decide your Proof Score: Evidence, Explain and Struggle. Each is
                  judged 0, 1 or 2 against shared rubrics.
                </p>
                <p className={styles.scoreFormula}>
                  Proof Score = 10 × (Evidence + Explain + Struggle) / 6
                </p>
                <p className={styles.bodyText}>
                  Scores land on one of seven values: 0.0, 1.7, 3.3, 5.0, 6.7, 8.3 or 10.0.
                </p>
                <ul className={styles.noteList}>
                  <li>
                    <strong>Show Up</strong> compares your minutes with your own plan.
                  </li>
                  <li>
                    <strong>Growth</strong> is feedback only. It never enters the Proof Score.
                  </li>
                  <li>Elo never scores accent, fluency or charisma.</li>
                </ul>
              </div>

              <div className={styles.proofDemo}>
                <p className={styles.demoLabel}>An example Proof 5 from a scored proof</p>
                <ol className={styles.gems} aria-label="Example Proof 5 grid">
                  {DEMO_GEMS.map((gem) => (
                    <Gem key={gem.label} label={gem.label} value={gem.value} />
                  ))}
                </ol>
                <p className={styles.demoNote}>
                  An example grid: Show Up 2, Evidence 2, Explain 2, Struggle 1, Growth 2. Show
                  Up and Growth stay separate from the score.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 4 — Rescue */}
        <section className={styles.section} aria-labelledby="how-rescue">
          <div className={styles.wrap}>
            <div className={styles.callout}>
              <div className={styles.calloutHead}>
                <h2 id="how-rescue" className={styles.h2}>
                  The two-minute version (Rescue)
                </h2>
                <Ribbon tone="marigold" className={styles.calloutRibbon}>
                  Short on time
                </Ribbon>
              </div>
              <ul className={styles.bulletList}>
                <li>Log 2 or more minutes and give an 8 to 15 second proof.</li>
                <li>Keeps your streak.</li>
                <li>The Proof Score is capped at 6.0.</li>
                <li>Counts in Quality and Growth at the cap. Consistency earns 0.5.</li>
                <li>Never becomes a Baseline and never appears on the Daily board.</li>
              </ul>
            </div>
          </div>
        </section>

        {/* 5 — Season League */}
        <section className={`${styles.section} ${styles.leagueSection}`} aria-labelledby="how-league">
          <div className={styles.wrap}>
            <div className={styles.leaguePanel}>
              <div className={styles.leagueDecor} aria-hidden="true">
                <Star4 className={styles.leagueStarOne} />
                <Star4 className={styles.leagueStarTwo} />
                <Kite className={styles.leagueKite} />
              </div>

              <h2 id="how-league" className={`${styles.h2} ${styles.leagueH2}`}>
                A fair Season League
              </h2>
              <p className={styles.leagueFormula}>
                5% Growth + 55% Proof Quality + 40% Consistency
              </p>

              <dl className={styles.defs}>
                {LEAGUE_DEFS.map((row) => (
                  <div key={row.term} className={styles.defRow}>
                    <dt className={styles.defTerm}>{row.term}</dt>
                    <dd className={styles.defText}>{row.def}</dd>
                  </div>
                ))}
              </dl>

              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <caption className={styles.tableCaption}>
                    A worked example after five days
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Member</th>
                      <th scope="col">Growth</th>
                      <th scope="col">Quality</th>
                      <th scope="col">Consistency</th>
                      <th scope="col">League</th>
                    </tr>
                  </thead>
                  <tbody>
                    {LEAGUE_ROWS.map((row) => (
                      <tr key={row.name}>
                        <th scope="row" className={styles.memberCell}>
                          <span className={styles.memberName}>{row.name}</span>
                          <span className={styles.memberSkill}>{row.skill}</span>
                        </th>
                        <td>{row.growth}</td>
                        <td>{row.quality}</td>
                        <td>{row.consistency}</td>
                        <td className={styles.leagueCell}>{row.league}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <p className={styles.leagueNote}>
                Aisha wins with full consistency and the largest growth bonus, even though Rohan
                has the highest Quality.
              </p>
              <p className={styles.leagueNote}>
                Raising a proof score never lowers your League Score.
              </p>
              <p className={styles.leagueTagline}>
                No XP. No popularity. Your own plan sets the pace.
              </p>
            </div>
          </div>
        </section>

        {/* 6 — Doubt + Vouch */}
        <section className={styles.section} aria-labelledby="how-doubt">
          <div className={styles.wrap}>
            <div className={styles.doubtPanel}>
              <div className={styles.doubtHead}>
                <div>
                  <h2 id="how-doubt" className={styles.h2}>
                    Doubt is handled honestly
                  </h2>
                  <p className={styles.sectionLede}>
                    When the AI is unsure, a person in your Crew steps in. Scores stay out of
                    their hands.
                  </p>
                </div>
                <Seal kind="needs_crewmate" className={styles.doubtSeal} />
              </div>
              <ul className={styles.doubtList}>
                <li>
                  <strong>Needs a Crewmate.</strong> If the AI is unsure — two or more uncertain
                  checks, an off-task answer, or a required quote that can’t be verified — the
                  proof waits for one Crew-mate to Vouch.
                </li>
                <li>
                  A Vouch does not grade. It replays the stored Prism tiers.
                </li>
                <li>
                  Crew-mates can flag unsafe or fake proofs. Two flags void a proof; in a
                  two-person Crew, one flag is enough.
                </li>
                <li>Peers never assign scores.</li>
              </ul>
            </div>
          </div>
        </section>

        {/* 7 — Built with Sarvam */}
        <section className={styles.section} aria-labelledby="how-sarvam">
          <div className={styles.wrap}>
            <h2 id="how-sarvam" className={styles.h2}>
              Built with Sarvam
            </h2>
            <ul className={styles.stack}>
              {STACK.map((row) => (
                <li key={row.name} className={styles.stackRow}>
                  <h3 className={styles.stackName}>{row.name}</h3>
                  <p className={styles.stackText}>{row.text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <div className={styles.footerBrand}>
            <Wordmark tone="cream" />
            <span className={styles.footerName}>Elo — Painted League</span>
          </div>
          <nav className={styles.footerLinks} aria-label="Footer">
            <Link href={PAGES.landing} className={styles.footerLink}>
              Start your own practice
            </Link>
            <Link href={PAGES.privacy} className={styles.footerLink}>
              Data &amp; Privacy
            </Link>
            <a
              href="https://github.com/sujalmh/elo"
              className={styles.footerLink}
              target="_blank"
              rel="noreferrer"
            >
              GitHub
            </a>
          </nav>
          <p className={styles.footerCredit}>
            Paintings: Pollinations. Type: Fraunces + Instrument Sans (OFL).
          </p>
        </div>
      </footer>
    </div>
  );
}
