'use client';

import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  API,
  EVENT_LABEL,
  PAGES,
  type EventType,
  type Profile,
  type ProofMode,
  type TodayCta,
  type TodayState,
} from '@/lib/contracts';
import { Medallion } from '@/components/brand/Medallion';
import { Kite, Rosette, Star4 } from '@/components/brand/Motifs';
import { Owl } from '@/components/brand/Owl';
import { Wordmark } from '@/components/brand/Wordmark';
import { Button } from '@/components/ui/Button';
import { Dock } from '@/components/ui/Dock';
import { Ribbon } from '@/components/ui/Ribbon';
import { CheckinSheet } from './CheckinSheet';
import { SeasonTrail } from './SeasonTrail';
import styles from './TodayScreen.module.css';

/** Day 0: TodayState carries no skill, so the fixture persona (Riya, guitar) gets the guitar motif. */
const FIXTURE_RIYA_ID = 'fx-user-riya';

/** Goal line per daily event type (design/ui-plan.md §4 wording map). */
const EVENT_GOAL: Record<EventType, string> = {
  tricky_bit: "Tell Ollie one thing that still feels tricky, and one small fix you'll try.",
  teach_it: "Teach Ollie one thing you learned today, with one example or analogy.",
  from_memory: "Answer Ollie's two questions from memory, in one take.",
  remix: "Take today's twist and explain it through your skill.",
  before_after: "Teach today's idea again, cold, and show what changed.",
};

function formatTime(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  if (!match) return hhmm;
  const hours24 = Number(match[1]);
  const minutes = Number(match[2]);
  const suffix = hours24 >= 12 ? 'pm' : 'am';
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${hours12}:${String(minutes).padStart(2, '0')} ${suffix}`;
}

/** Preview mode walks straight to the fixture recorder; real mode carries the saved check-in. */
function recordHref(today: TodayState, preview: boolean, fallbackMode: ProofMode = 'full'): string {
  const checkin = today.checkin;
  const mode: ProofMode = checkin ? (checkin.isBonus ? 'bonus' : checkin.mode) : fallbackMode;
  if (preview) return `/app/today/record?preview=1&mode=${mode}`;
  if (checkin) return `/app/today/record?checkinId=${encodeURIComponent(checkin.id)}&mode=${mode}`;
  return `/app/today/record?mode=${mode}`;
}

function MicIcon() {
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true" focusable="false">
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d="M5 11a7 7 0 0 0 14 0" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
      <line x1="12" y1="18" x2="12" y2="21.5" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    </svg>
  );
}

function FlameBadge({ streak }: { streak: number }) {
  return (
    <span className={styles.flameBadge} aria-hidden="true">
      <svg className={styles.flameSvg} viewBox="0 0 32 36" focusable="false">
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
      <span className={styles.flameNum}>{streak}</span>
    </span>
  );
}

function RestIcon() {
  return (
    <svg viewBox="0 0 48 48" width="46" height="46" aria-hidden="true" focusable="false">
      <path
        d="M28 8a16 16 0 1 0 11 27A13 13 0 0 1 28 8Z"
        fill="#FFC64B"
        stroke="#1B1A2F"
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <path
        d="M35 14l2 5 5 2-5 2-2 5-2-5-5-2 5-2z"
        fill="#FBF1DE"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SealStar() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
      <path
        d="M12 2l2.2 7.8L22 12l-7.8 2.2L12 22l-2.2-7.8L2 12l7.8-2.2Z"
        fill="#FBF1DE"
        stroke="#1B1A2F"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export interface TodayScreenProps {
  profile: Profile;
  today: TodayState;
  preview?: boolean;
}

/**
 * Today — the daily invitation (design/ui-plan.md §5.1).
 * Full-viewport indigo field, painted Ollie arch, Season Trail, one marigold CTA.
 */
export function TodayScreen({ profile, today, preview = false }: TodayScreenProps) {
  const router = useRouter();
  const uid = useId();
  const cueHeadingId = `${uid}-cue`;
  const planHeadingId = `${uid}-plan`;

  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetMode, setSheetMode] = useState<ProofMode>('full');
  const [reminderDismissed, setReminderDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryMsg, setRetryMsg] = useState<string | null>(null);

  const displayName = profile.displayName.trim() || 'Friend';
  const firstName = displayName.split(/\s+/)[0] ?? displayName;
  const initial = displayName.charAt(0).toUpperCase() || '?';
  const motif: 'guitar' | 'none' = profile.id === FIXTURE_RIYA_ID ? 'guitar' : 'none';
  const issueNo = String(today.issueNo).padStart(2, '0');
  const streak = today.streak.current;
  const seasonDays = today.streak.seasonDays ?? [];
  const hasDoneDay = seasonDays.some((day) => day.status === 'done');
  const avatarLabel = streak > 0 ? `${displayName}, ${streak} session streak` : `${displayName}, profile`;
  const showBanner = today.reminderDue && !reminderDismissed;

  const openSheet = (mode: ProofMode) => {
    setSheetMode(mode);
    setSheetOpen(true);
  };
  const closeSheet = () => setSheetOpen(false);
  const goReceipt = () => {
    if (today.proof) router.push(PAGES.receipt(today.proof.id));
    else router.refresh();
  };
  const goOllie = () => {
    if (today.proof) router.push(PAGES.ollie(today.proof.id));
    else router.refresh();
  };

  /* ----- CTA mapping (TodayCta → one primary / calm panel) ----- */
  type PrimaryAction = { label: string; onClick: () => void; mic: boolean };
  let primary: PrimaryAction | null = null;
  let ctaNote: string | null = null;
  let showRescueLink = false;
  let panel: 'rest' | 'waiting' | 'technical' | null = null;

  const cta: TodayCta = today.cta;
  switch (cta) {
    case 'start':
      primary = {
        label: hasDoneDay ? "Let's do today's practice" : 'Record the starting proof',
        onClick: () => openSheet('full'),
        mic: true,
      };
      showRescueLink = today.isScheduled;
      break;
    case 'continue_checkin':
      // The check-in already exists for today (one per Proof Day) — go straight to the recorder.
      primary = {
        label: 'Continue your proof',
        onClick: () => router.push(recordHref(today, preview, 'full')),
        mic: true,
      };
      break;
    case 'awaiting_answer':
      primary = { label: 'Answer Ollie', onClick: goOllie, mic: true };
      break;
    case 'see_card':
      primary = { label: "See today's card", onClick: goReceipt, mic: false };
      ctaNote = 'Done for today';
      break;
    case 'see_bonus_receipt':
      primary = { label: 'See your feedback', onClick: goReceipt, mic: false };
      ctaNote = 'Bonus practice logged today.';
      break;
    case 'waiting_for_crewmate':
      panel = 'waiting';
      break;
    case 'retry_rejected':
      primary = {
        label: 'Record again',
        onClick: () => {
          if (today.checkin) router.push(recordHref(today, preview, 'full'));
          else openSheet('full');
        },
        mic: true,
      };
      break;
    case 'rest':
      panel = 'rest';
      break;
    case 'bonus_in_progress':
      primary = {
        label: 'Continue bonus practice',
        onClick: () => router.push(recordHref(today, preview, 'bonus')),
        mic: true,
      };
      ctaNote = "Bonus practice doesn't count for the League or streak.";
      break;
    case 'technical_pending':
      panel = 'technical';
      break;
    default:
      primary = null;
  }

  async function handleRetry() {
    if (retrying) return;
    setRetryMsg(null);
    if (preview) {
      setRetryMsg('This is sample data. Try again will retry the proof once live data is connected.');
      return;
    }
    const proofId = today.proof?.id;
    if (!proofId) {
      setRetryMsg('Nothing to retry yet. Come back in a moment.');
      return;
    }
    setRetrying(true);
    try {
      const res = await fetch(API.proofs.retry(proofId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (res.ok) {
        setRetrying(false);
        router.refresh();
        return;
      }
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setRetryMsg(data?.error?.message ?? 'Ollie could not retry just now. Please try again.');
    } catch {
      setRetryMsg('Could not reach Elo. Check your connection and try again.');
    }
    setRetrying(false);
  }

  /* ----- CTA block ----- */
  let ctaBlock: ReactNode = null;
  if (primary) {
    ctaBlock = (
      <>
        <Button
          type="button"
          variant="primary"
          size="lg"
          full
          onClick={primary.onClick}
          className={styles.ctaButton}
        >
          {primary.mic ? <MicIcon /> : null}
          <span>{primary.label}</span>
        </Button>
        {showRescueLink ? (
          <button type="button" className={styles.textLink} onClick={() => openSheet('rescue')}>
            Short on time? Try the 2-minute version
          </button>
        ) : null}
        {ctaNote ? <p className={styles.ctaNote}>{ctaNote}</p> : null}
      </>
    );
  } else if (panel === 'rest') {
    ctaBlock = (
      <div className={styles.restPanel}>
        <span className={styles.restIcon} aria-hidden="true">
          <RestIcon />
        </span>
        <p className={styles.restTitle}>Enjoy your rest day</p>
        <p className={styles.restLine}>No practice needed today. Your streak is safe.</p>
        <Button type="button" variant="secondary" size="md" full onClick={() => openSheet('bonus')}>
          Bonus practice
        </Button>
      </div>
    );
  } else if (panel === 'waiting') {
    ctaBlock = (
      <div className={styles.sealedNote} role="status">
        <span className={styles.seal} aria-hidden="true">
          <SealStar />
        </span>
        <div className={styles.sealedCopy}>
          <p className={styles.sealedTitle}>Waiting for a Crewmate</p>
          <p className={styles.sealedLine}>Ollie will score it once a Crewmate vouches.</p>
        </div>
      </div>
    );
  } else if (panel === 'technical') {
    ctaBlock = (
      <div className={styles.technicalPanel}>
        <p className={styles.technicalTitle}>Ollie couldn&apos;t score this yet</p>
        <p className={styles.technicalLine}>It&apos;s a hiccup on our side. Your proof is saved.</p>
        <Button
          type="button"
          variant="secondary"
          size="md"
          full
          disabled={retrying}
          onClick={handleRetry}
        >
          {retrying ? 'Trying again…' : 'Try again'}
        </Button>
        {retryMsg ? (
          <p className={styles.inlineMsg} role="alert">
            {retryMsg}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className={styles.screen}>
      <div className={styles.field} aria-hidden="true">
        <svg className={styles.sideLeft} viewBox="0 0 200 360" focusable="false">
          <path
            d="M12 70 Q100 18 190 58"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2"
            strokeDasharray="5 10"
            strokeLinecap="round"
            opacity="0.28"
          />
          <g transform="translate(64 140)">
            <circle cx="0" cy="-22" r="13" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3" />
            <circle cx="21" cy="-7" r="13" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3" />
            <circle cx="13" cy="17" r="13" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3" />
            <circle cx="-13" cy="17" r="13" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3" />
            <circle cx="-21" cy="-7" r="13" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3" />
            <circle cx="0" cy="0" r="11" fill="#C7361C" stroke="#1B1A2F" strokeWidth="3" />
          </g>
          <path
            d="M100 150 Q146 194 122 252"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2"
            strokeDasharray="5 10"
            strokeLinecap="round"
            opacity="0.3"
          />
          <path d="M150 236l4 10 10 4-10 4-4 10-4-10-10-4 10-4z" fill="#FBF1DE" opacity="0.55" />
          <path
            d="M110 312 C126 292 150 300 142 320 C132 330 116 326 110 312 Z"
            fill="#1E7A52"
            stroke="#1B1A2F"
            strokeWidth="2.5"
            opacity="0.9"
          />
          <circle cx="38" cy="300" r="5" fill="#F6A723" opacity="0.7" />
        </svg>
        <svg className={styles.sideRight} viewBox="0 0 200 360" focusable="false">
          <g transform="translate(112 62) rotate(16)">
            <path
              d="M0 0 L42 46 L0 104 L-42 46 Z"
              fill="#E4472B"
              stroke="#1B1A2F"
              strokeWidth="5"
              strokeLinejoin="round"
            />
            <path d="M0 0 L42 46 L0 46 Z" fill="#F6A723" />
            <line x1="0" y1="0" x2="0" y2="104" stroke="#1B1A2F" strokeWidth="4" />
            <path d="M-42 46 Q0 28 42 46" fill="none" stroke="#1B1A2F" strokeWidth="4" />
            <path
              d="M0 104 L-16 126 L16 126 Z"
              fill="#FFC64B"
              stroke="#1B1A2F"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <path
              d="M0 126 Q-24 164 8 198"
              fill="none"
              stroke="#FBF1DE"
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray="1 12"
              opacity="0.8"
            />
          </g>
          <path
            d="M28 250l5 12 12 5-12 5-5 12-5-12-12-5 12-5z"
            fill="#FFC64B"
            opacity="0.8"
            stroke="#1B1A2F"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="164" cy="286" r="6" fill="#FBF1DE" opacity="0.45" />
          <circle cx="48" cy="320" r="4" fill="#F6A723" opacity="0.8" />
          <path
            d="M20 336 Q100 300 180 330"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="2"
            strokeDasharray="5 10"
            strokeLinecap="round"
            opacity="0.24"
          />
        </svg>
      </div>
      <div className={styles.grain} aria-hidden="true" />

      <div className={styles.column}>
        <svg
          className={styles.scatter}
          viewBox="0 0 390 844"
          preserveAspectRatio="xMidYMin meet"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M22 162 Q195 92 372 150"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="1.6"
            strokeDasharray="4 8"
            opacity="0.22"
          />
          <circle cx="352" cy="430" r="3.5" fill="#F6A723" opacity="0.8" />
          <circle cx="36" cy="526" r="2.8" fill="#FBF1DE" opacity="0.45" />
          <circle cx="360" cy="368" r="2.8" fill="#FBF1DE" opacity="0.45" />
          <circle cx="372" cy="712" r="3" fill="#FBF1DE" opacity="0.4" />
          <path
            d="M340 690 L342.6 697 L349.5 699.5 L342.6 702 L340 709 L337.4 702 L330.5 699.5 L337.4 697 Z"
            fill="#FFC64B"
            opacity="0.55"
          />
          <path
            d="M30 720 Q120 690 210 716"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="1.6"
            strokeDasharray="4 8"
            opacity="0.18"
          />
        </svg>
        <svg
          className={styles.scatterBottom}
          viewBox="0 0 390 260"
          preserveAspectRatio="xMidYMax meet"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M20 210 Q120 170 240 200 T372 180"
            fill="none"
            stroke="#FBF1DE"
            strokeWidth="1.6"
            strokeDasharray="4 8"
            opacity="0.18"
          />
          <circle cx="46" cy="96" r="3" fill="#F6A723" opacity="0.7" />
          <circle cx="356" cy="64" r="2.6" fill="#FBF1DE" opacity="0.4" />
        </svg>

        <header className={styles.top}>
          <Wordmark tone="cream" />
          <div className={styles.avatarWrap} role="img" aria-label={avatarLabel}>
            <Medallion initial={initial} color={profile.avatarColor} size="lg" motif={motif} />
            {streak > 0 ? <FlameBadge streak={streak} /> : null}
          </div>
        </header>

        {showBanner ? (
          <aside className={styles.banner} aria-label="Practice reminder">
            <span className={styles.bannerStar} aria-hidden="true">
              <svg viewBox="0 0 24 24" width="22" height="22" focusable="false">
                <path
                  d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z"
                  fill="#FBF1DE"
                  stroke="#1B1A2F"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <div className={styles.bannerCopy}>
              <p className={styles.bannerTitle}>Time to practise</p>
              <p className={styles.bannerLine}>Today&apos;s {EVENT_LABEL[today.event]} is waiting.</p>
            </div>
            <button
              type="button"
              className={styles.bannerClose}
              aria-label="Dismiss reminder"
              onClick={() => setReminderDismissed(true)}
            >
              <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
                <path d="M4 4l12 12M16 4L4 16" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
              </svg>
            </button>
          </aside>
        ) : null}

        <main className={styles.main}>
          <div className={styles.hero}>
            <Kite className={styles.kite} />
            <Rosette className={styles.rosette} />
            <Star4 className={styles.star} />
            <div className={styles.archFrame}>
              <div className={styles.archInner}>
                <Owl variant="hero" />
              </div>
            </div>
            <div className={styles.ribbonWrap}>
              <span className={styles.issueTag}>Issue {issueNo}</span>
              <Ribbon tone="marigold">{`${firstName}'s Day ${today.seasonDay}`}</Ribbon>
            </div>
          </div>

          <div className={styles.copy}>
            <h1 className={styles.title}>
              {EVENT_LABEL[today.event]}
              <span className={styles.titleDot} aria-hidden="true">
                .
              </span>
            </h1>
            <p className={styles.goal}>{EVENT_GOAL[today.event]}</p>
          </div>

          <SeasonTrail days={seasonDays} seasonDay={today.seasonDay} />

          <div className={styles.cta}>{ctaBlock}</div>

          <div className={styles.extras}>
            <section className={styles.cueBlock} aria-labelledby={cueHeadingId}>
              <div className={styles.cueHead}>
                <h2 id={cueHeadingId} className={styles.sectionLabel}>
                  Your cue
                </h2>
                <Link href={PAGES.settings} className={styles.textLink}>
                  Change
                </Link>
              </div>
              <p className={styles.cueText}>{today.plan.ifThenText}</p>
            </section>

            <section className={styles.planBlock} aria-labelledby={planHeadingId}>
              <div className={styles.planCard}>
                <h2 id={planHeadingId} className={styles.planTitle}>
                  Today&apos;s 2-min plan
                </h2>
                <p className={styles.planBody}>{today.twoMinPlan.action}</p>
              </div>
              <p className={styles.reminderRow}>
                <span>Reminder at {formatTime(today.plan.preferredTime)}</span>
                <a href={API.remindersIcs} download className={styles.textLink}>
                  Download .ics
                </a>
              </p>
            </section>
          </div>
        </main>
      </div>

      <Dock active="today" />

      <CheckinSheet
        open={sheetOpen}
        mode={sheetMode}
        today={today}
        preview={preview}
        onClose={closeSheet}
      />
    </div>
  );
}
