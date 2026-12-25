import type { Metadata } from 'next';
import Link from 'next/link';
import { PAGES } from '@/lib/contracts';
import { Wordmark } from '@/components/brand/Wordmark';
import { Star4 } from '@/components/brand/Motifs';
import { BackButton } from '@/components/ui/BackButton';
import styles from './privacy.module.css';

export const metadata: Metadata = {
  title: 'Data & Privacy — Elo',
  description:
    'What Elo collects, why it needs it, what stays private, how long it keeps data, and the choices you have.',
};

export default function PrivacyPage() {
  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <div className={styles.brandGroup}>
            <BackButton href={PAGES.landing} label="Back to Elo" tone="ink" />
            <Link href={PAGES.landing} className={styles.brandLink} aria-label="Elo home">
              <Wordmark tone="ink" />
            </Link>
          </div>
          <span className={styles.topbarNote}>Your data, in plain words</span>
        </div>
      </header>

      <main className={styles.main}>
        <h1 className={styles.title}>
          Data &amp; Privacy
          <Star4 className={styles.titleStar} />
        </h1>
        <p className={styles.lede}>
          Elo is a daily practice tracker for small Crews. This page says what we keep, why we need
          it, and how you remove it. No legal fog.
        </p>

        <section className={styles.section} aria-labelledby="privacy-collect">
          <h2 id="privacy-collect" className={styles.h2}>
            What Elo collects
          </h2>
          <ul className={styles.list}>
            <li>
              <strong>Account:</strong> your email, password and display name, plus the Crew you
              belong to. Passwords are handled by Supabase Auth and never stored by Elo in the
              clear.
            </li>
            <li>
              <strong>Your proofs:</strong> the voice recording or typed text you submit, its
              transcript, Ollie&rsquo;s one follow-up question and your answer, the scores and the
              written feedback.
            </li>
            <li>
              <strong>Your practice:</strong> check-in minutes, your ladder, Notebook entries,
              streak, and the Season League numbers built from them.
            </li>
            <li>
              <strong>Usage logs:</strong> timestamps, route names, request IDs and error codes, so
              we can debug failures and block abuse.
            </li>
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="privacy-why">
          <h2 id="privacy-why" className={styles.h2}>
            Why Elo uses it
          </h2>
          <ul className={styles.list}>
            <li>
              <strong>To sign you in and run your Crew:</strong> your account and Crew membership
              decide what you can see, and proof audio stays inside your Crew.
            </li>
            <li>
              <strong>To rate your daily proof:</strong> voice proofs go to Sarvam AI for
              transcription (Saaras), Ollie&rsquo;s follow-up question (Sarvam 105B), safety and
              scoring checks (Prism) and spoken questions (Bulbul). Transcripts, scores and
              feedback are stored on Supabase, and Elo runs on Vercel.
            </li>
            <li>
              <strong>To keep it fair:</strong> we send each step only what it needs. We do not
              sell your data, and we do not use it for ads.
            </li>
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="privacy-private">
          <h2 id="privacy-private" className={styles.h2}>
            What stays private
          </h2>
          <ul className={styles.list}>
            <li>
              <strong>Audio is Crew-only.</strong> Proof and answer recordings are served through
              short-lived signed links to you and your Crew, never publicly.
            </li>
            <li>
              <strong>Share cards are text only.</strong> A public proof card shows the event, your
              Proof Score, the Proof 5 tiles, your streak, a quote you choose and your display
              name. It never includes your email, audio, transcript or user id.
            </li>
            <li>
              <strong>Your practice photo is opt-in.</strong> It is left off public cards by
              default, and until you add a real photo Elo shows painted placeholder art instead.
            </li>
            <li>
              <strong>The Crew feed stays locked</strong> until you have submitted your own proof
              for the day, so nobody peeks without practising.
            </li>
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="privacy-retention">
          <h2 id="privacy-retention" className={styles.h2}>
            How long we keep it
          </h2>
          <ul className={styles.list}>
            <li>
              <strong>Raw proof and answer audio:</strong> deleted automatically after 30 days.
            </li>
            <li>
              <strong>Transcripts, scores and feedback:</strong> kept until you delete your
              account, so your ladder and Notebook stay coherent.
            </li>
            <li>
              <strong>Usage logs:</strong> kept for 90 days.
            </li>
            <li>
              <strong>Share cards:</strong> removed when the proof is voided or your account is
              deleted.
            </li>
          </ul>
        </section>

        <section className={styles.section} aria-labelledby="privacy-choices">
          <h2 id="privacy-choices" className={styles.h2}>
            Your choices
          </h2>
          <ul className={styles.list}>
            <li>
              <strong>Delete your account</strong> in Settings. It removes your audio, your
              sign-in and your data rows; backups clear within 7 days.
            </li>
            <li>
              <strong>Leave a Crew</strong> in Settings at any time. Leaving ends your access to
              that Crew&rsquo;s feed, ladder and audio; your own data stays with your account.
            </li>
            <li>
              <strong>18 and over only.</strong> Elo is a practice tracker, not a medical,
              therapeutic or diagnostic service, and it makes no clinical claims.
            </li>
          </ul>
        </section>

        <p className={styles.backLine}>
          <Link href={PAGES.landing} className={styles.textLink}>
            Back to Elo
          </Link>
        </p>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span className={styles.footerBrand}>Elo — Painted League</span>
          <nav className={styles.footerLinks} aria-label="Footer">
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
    </div>
  );
}
