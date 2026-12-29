'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  API,
  EVENT_LABEL,
  PAGES,
  type ActivitySummary,
  type AudioUrlResponse,
  type CheerResponse,
  type CrewInvite,
  type CrewOverviewResponse,
  type CrewStreakSummary,
  type FeedItem,
} from '@/lib/contracts';
import { useProfileLanguage } from '@/lib/i18n/LanguageProvider';
import { Medallion } from '@/components/brand/Medallion';
import { Kite, LeafSprig, Rosette, Star4 } from '@/components/brand/Motifs';
import { Wordmark } from '@/components/brand/Wordmark';
import { BackButton } from '@/components/ui/BackButton';
import { ButtonLink } from '@/components/ui/Button';
import { Dock } from '@/components/ui/Dock';
import { Ribbon } from '@/components/ui/Ribbon';
import { ProofFive } from '@/components/proof/ProofFive';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { fallbackSkillLook } from '@/components/skills/skillTheme';
import { CopyInviteButton } from './CopyInviteButton';
import { CrewActivities } from './CrewActivities';
import { ManageCrew } from './ManageCrew';
import { CrewStories } from './CrewStories';
import { CrewUpdateDeck } from './CrewUpdateDeck';
import { CrewPersonSheet } from './CrewPersonSheet';
import { FlagReasonDialog } from './FlagReasonDialog';
import { useCrewInteractions } from './useCrewInteractions';
import {
  findMemberStoryEntry,
  isSoloCrew,
  memberDayStatus,
  selectCrewUpdates,
  sortMembersYouFirst,
} from './crewUtils';
import styles from './CrewScreen.module.css';

export interface CrewScreenProps {
  initialOverview: CrewOverviewResponse | null;
  profileName: string;
  /** The learner's single language setting (profile.ollieLang) for UI localization. */
  appLanguage?: string;
  /** Dev fixture preview: never calls APIs; cheer toggles locally, audio shows a note. */
  preview?: boolean;
  /** Dev preview activities from @/lib/fixtures; real mode fetches from the API. */
  previewActivities?: ActivitySummary[] | null;
}

/** Practice-log entry in the Crew overview practiceFeed (server batch-26 contract). */
type PracticeFeedItem = {
  checkinId: string;
  userId: string;
  displayName: string;
  avatarColor: FeedItem['avatarColor'];
  skillName: string | null;
  isMe: boolean;
  proofDate: string;
  minutes: number;
  note: string | null;
  photoUrl: string | null;
  mode: 'full' | 'rescue';
  isBonus: boolean;
  createdAt: string;
};

type CrewOverviewWithPractice = CrewOverviewResponse & {
  practiceFeed?: PracticeFeedItem[] | null;
};

type FeedListEntry =
  | { kind: 'proof'; createdAt: string; proof: FeedItem }
  | { kind: 'practice'; createdAt: string; practice: PracticeFeedItem };

/** Fixture proofs that already have a typed receipt preview route. */
const PREVIEW_RECEIPT_IDS = new Set(['fx-proof-riya-day5', 'fx-proof-tanvi-day5']);

const STREAK_STATE_LABEL: Record<CrewStreakSummary['todayState'], string> = {
  met: 'Today is counted',
  pending: 'Still time today',
  neutral: 'Rest day today',
  missed: 'Missed today',
};

type RankTone = 'gold' | 'silver' | 'bronze' | 'plain';

function toneForRank(rank: number | null): RankTone {
  if (rank === 1) return 'gold';
  if (rank === 2) return 'silver';
  if (rank === 3) return 'bronze';
  return 'plain';
}

function firstNameOf(displayName: string): string {
  const trimmed = displayName.trim();
  if (!trimmed) return 'Crewmate';
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

function dayStreakText(streak: number): string {
  if (streak <= 0) return 'No streak yet';
  return `${streak} ${streak === 1 ? 'day' : 'days'} streak`;
}

function prettyDate(isoDate: string): string {
  const parts = isoDate.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (!year || !month || !day) return isoDate;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${day} ${months[month - 1] ?? ''} ${year}`.trim();
}

function leagueStatusText(status: string): string {
  if (status === 'unplaced') return 'Needs a Baseline proof';
  if (status === 'baseline_set') return 'Needs one ranked proof';
  return '';
}

/* ------------------------------------------------------------------ */
/* Painted glyphs                                                      */
/* ------------------------------------------------------------------ */

function FlameIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 36" aria-hidden="true" focusable="false">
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

function RankShield({ rank, tone }: { rank: number | null; tone: RankTone }) {
  const fill =
    tone === 'gold' ? '#F6A723' : tone === 'silver' ? '#FBF1DE' : tone === 'bronze' ? '#E4472B' : '#F3E4CB';
  const ink = tone === 'bronze' ? '#FBF1DE' : '#1B1A2F';
  const inner = tone === 'bronze' ? 'rgba(251,241,222,0.5)' : 'rgba(27,26,47,0.22)';
  return (
    <span
      className={styles.shield}
      role="img"
      aria-label={rank === null ? 'Not ranked yet' : `Rank ${rank}`}
    >
      <svg viewBox="0 0 40 46" aria-hidden="true" focusable="false">
        <path
          d="M20 2 L37 8 V24 C37 34.5 29.5 40.5 20 43.5 C10.5 40.5 3 34.5 3 24 V8 Z"
          fill={fill}
          stroke="#1B1A2F"
          strokeWidth="2.6"
          strokeLinejoin="round"
        />
        <path
          d="M20 6.5 L33 11 V24 C33 32.5 27 37.5 20 40 C13 37.5 7 32.5 7 24 V11 Z"
          fill="none"
          stroke={inner}
          strokeWidth="1.4"
        />
      </svg>
      <span className={styles.shieldNum} style={{ color: ink }} aria-hidden="true">
        {rank ?? '–'}
      </span>
    </span>
  );
}

function LockMark() {
  return (
    <span className={styles.lockMark} aria-hidden="true">
      <svg viewBox="0 0 72 72" aria-hidden="true" focusable="false">
        <circle cx="36" cy="36" r="33" fill="#F6A723" stroke="#1B1A2F" strokeWidth="3" />
        <circle cx="36" cy="36" r="26" fill="none" stroke="#1B1A2F" strokeWidth="1.8" strokeDasharray="3 3" />
        <path
          d="M27 34 V27 C27 22 31 18 36 18 C41 18 45 22 45 27 V34"
          fill="none"
          stroke="#1B1A2F"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <rect x="23" y="33" width="26" height="20" rx="4.5" fill="#FBF1DE" stroke="#1B1A2F" strokeWidth="3" />
        <circle cx="36" cy="42" r="3.2" fill="#1B1A2F" />
        <path d="M36 44 V48.5" stroke="#1B1A2F" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </span>
  );
}

function PlayGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <path d="M4 2.6 L15 9 L4 15.4 Z" fill="#F6A723" stroke="#1B1A2F" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function StopGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 18 18" aria-hidden="true" focusable="false">
      <rect x="3.2" y="3.2" width="11.6" height="11.6" rx="2" fill="#E4472B" stroke="#1B1A2F" strokeWidth="2" />
    </svg>
  );
}

function CheerIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M12 20.5 C5.5 16.4 3 12.9 3 9.4 C3 6.6 5.1 4.6 7.7 4.6 C9.4 4.6 10.9 5.5 12 7 C13.1 5.5 14.6 4.6 16.3 4.6 C18.9 4.6 21 6.6 21 9.4 C21 12.9 18.5 16.4 12 20.5 Z"
        fill={filled ? '#E4472B' : '#FBF1DE'}
        stroke="#1B1A2F"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/* Painted field backdrop                                              */
/* ------------------------------------------------------------------ */

function CrewField() {
  return (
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
      <Rosette className={styles.rosette} />
      <LeafSprig className={styles.leaf} />
      <Kite className={styles.kite} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Feed quote + transcript                                             */
/* ------------------------------------------------------------------ */

function FeedBody({ item }: { item: FeedItem }) {
  const transcript = (item.transcript ?? '').trim();
  const quote = (item.quote ?? '').trim();

  if (!transcript && !quote) {
    return <p className={styles.transcriptQuiet}>No words shared on this proof.</p>;
  }

  if (quote && transcript) {
    const at = transcript.toLowerCase().indexOf(quote.toLowerCase());
    if (at >= 0) {
      const before = transcript.slice(0, at);
      const match = transcript.slice(at, at + quote.length);
      const after = transcript.slice(at + quote.length);
      return (
        <p className={styles.transcript}>
          {before}
          <mark className={styles.quoteMark}>{match}</mark>
          {after}
        </p>
      );
    }
  }

  return (
    <>
      {quote ? (
        <blockquote className={styles.quote}>
          <p>{quote}</p>
        </blockquote>
      ) : null}
      {transcript ? <p className={styles.transcript}>{transcript}</p> : null}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Screen                                                              */
/* ------------------------------------------------------------------ */

export function CrewScreen({
  initialOverview,
  profileName,
  appLanguage,
  preview = false,
  previewActivities = null,
}: CrewScreenProps) {
  useProfileLanguage(appLanguage);
  const router = useRouter();
  const [overview, setOverview] = useState<CrewOverviewResponse | null>(initialOverview);

  useEffect(() => {
    setOverview(initialOverview);
  }, [initialOverview]);

  /* Crew updates deck + person sheet state. */
  const [storyMemberId, setStoryMemberId] = useState<string | null>(null);
  const closeStory = useCallback(() => setStoryMemberId(null), []);
  const refreshRoute = useCallback(() => {
    router.refresh();
  }, [router]);
  const crewActions = useCrewInteractions({
    overview,
    setOverview,
    preview,
    onRefresh: refreshRoute,
  });

  /* Cheer */
  const [cheeringId, setCheeringId] = useState<string | null>(null);
  const [cheerError, setCheerError] = useState<{ proofId: string; message: string } | null>(null);

  /* Audio */
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [audioNotice, setAudioNotice] = useState<{
    proofId: string;
    kind: 'error' | 'info';
    message: string;
  } | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const stopAudio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.pause();
      audioRef.current = null;
    }
    setPlayingId(null);
  }, []);

  useEffect(
    () => () => {
      const audio = audioRef.current;
      if (audio) {
        audio.onended = null;
        audio.pause();
        audioRef.current = null;
      }
    },
    [],
  );

  /* Admin Crew management (rename + rotate invite code). */
  function handleCrewRenamed(name: string) {
    setOverview((prev) => (prev ? { ...prev, crew: { ...prev.crew, name } } : prev));
    router.refresh();
  }

  function handleInviteRotated(invite: CrewInvite) {
    setOverview((prev) => (prev ? { ...prev, crew: { ...prev.crew, invite } } : prev));
    router.refresh();
  }

  function updateFeedItem(proofId: string, patch: Partial<FeedItem>) {
    setOverview((prev) => {
      if (!prev || !prev.feed) return prev;
      return {
        ...prev,
        feed: prev.feed.map((entry) => (entry.proofId === proofId ? { ...entry, ...patch } : entry)),
      };
    });
  }

  async function handleCheer(item: FeedItem) {
    if (cheeringId) return;
    setCheerError(null);

    if (preview) {
      const nextCheered = !item.cheeredByMe;
      updateFeedItem(item.proofId, {
        cheeredByMe: nextCheered,
        cheerCount: Math.max(0, item.cheerCount + (nextCheered ? 1 : -1)),
      });
      return;
    }

    setCheeringId(item.proofId);
    try {
      const res = await fetch(API.proofs.cheer(item.proofId), { method: 'POST' });
      const data = (await res.json().catch(() => null)) as
        | (Partial<CheerResponse> & { error?: { message?: string } })
        | null;
      if (!res.ok || !data || data.ok !== true || typeof data.cheerCount !== 'number') {
        setCheerError({
          proofId: item.proofId,
          message: data?.error?.message || "We couldn't send your cheer. Try again.",
        });
        if (res.status === 409 || res.status === 404 || res.status === 403) router.refresh();
        return;
      }
      updateFeedItem(item.proofId, {
        cheerCount: data.cheerCount,
        cheeredByMe: data.cheeredByMe === true,
      });
    } catch {
      setCheerError({
        proofId: item.proofId,
        message: "We couldn't send your cheer. Check your connection and try again.",
      });
    } finally {
      setCheeringId(null);
    }
  }

  async function handleAudio(item: FeedItem) {
    setAudioNotice(null);

    if (preview) {
      setAudioNotice({ proofId: item.proofId, kind: 'info', message: 'Audio plays in the app.' });
      return;
    }

    if (playingId === item.proofId) {
      stopAudio();
      return;
    }
    if (loadingAudioId) return;

    stopAudio();
    setLoadingAudioId(item.proofId);
    try {
      const res = await fetch(API.proofs.audioUrl(item.proofId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'proof' }),
      });
      const data = (await res.json().catch(() => null)) as
        | (Partial<AudioUrlResponse> & { error?: { message?: string } })
        | null;
      if (!res.ok || !data || typeof data.url !== 'string') {
        setAudioNotice({
          proofId: item.proofId,
          kind: 'error',
          message: data?.error?.message || "We couldn't open that recording right now. Try again.",
        });
        return;
      }
      const audio = new Audio(data.url);
      audioRef.current = audio;
      audio.onended = () => {
        if (audioRef.current === audio) {
          audioRef.current = null;
          setPlayingId(null);
        }
      };
      try {
        await audio.play();
        setPlayingId(item.proofId);
      } catch {
        if (audioRef.current === audio) audioRef.current = null;
        setPlayingId(null);
        setAudioNotice({
          proofId: item.proofId,
          kind: 'error',
          message: "We couldn't start the recording. Tap play to try again.",
        });
      }
    } catch {
      setAudioNotice({
        proofId: item.proofId,
        kind: 'error',
        message: "We couldn't open that recording. Check your connection and try again.",
      });
    } finally {
      setLoadingAudioId(null);
    }
  }

  const topbar = (
    <header className={styles.topbar}>
      <BackButton href={PAGES.today} tone="cream" label="Back to Today" />
      <Wordmark tone="cream" className={styles.wordmark} />
    </header>
  );

  /* Warm failure panel when the overview could not be read. */
  if (!overview) {
    return (
      <div className={styles.screen} data-testid="crew-screen">
        <CrewField />
        <div className={styles.column}>
          {topbar}
          <section
            className={`${styles.creamCard} ${styles.errorPanel}`}
            role="alert"
            aria-labelledby="crew-error-title"
          >
            <h1 id="crew-error-title" className={styles.errorTitle}>
              We couldn&apos;t load your Crew
            </h1>
            <p className={styles.errorText}>
              Something went wrong on our side. Your Crew, your streak and today&apos;s proofs are safe.
            </p>
            <ButtonLink href={PAGES.crew} variant="primary" size="md" className={styles.errorCta}>
              Try again
            </ButtonLink>
          </section>
        </div>
        <Dock active="crew" />
      </div>
    );
  }

  const { crew, season, myRole, members, todayBoard, league, crewStreak, feedLocked, feed } = overview;
  const invite = crew.invite;
  const eventLabel = EVENT_LABEL[season.event];
  const seasonRibbon = season.seasonNo === 1 ? 'Season League' : `Season ${season.seasonNo} League`;
  const champs = todayBoard.ranked.filter((entry) => entry.isDailyChamp);
  const feedItems = feed ?? [];
  const practiceFeed = (overview as CrewOverviewWithPractice).practiceFeed ?? [];
  const practiceLoggedToday = new Set(
    practiceFeed
      .filter((entry) => entry.proofDate === season.proofDate && !entry.isBonus)
      .map((entry) => entry.userId),
  );
  /* baselineToday also lists unplaced members (no proof yet). A member who only logged
     practice today belongs in the Logged group, not under Baseline proofs. */
  const baselineProofsToday = todayBoard.baselineToday.filter(
    (entry) => entry.isBaselineToday || entry.proofScore != null,
  );
  const loggedUnplaced = todayBoard.baselineToday.filter(
    (entry) => !entry.isBaselineToday && entry.proofScore == null && practiceLoggedToday.has(entry.userId),
  );
  const pendingWithLogged = [...loggedUnplaced, ...todayBoard.pending];
  const feedEntries: FeedListEntry[] = [
    ...feedItems.map((proof): FeedListEntry => ({ kind: 'proof', createdAt: proof.createdAt, proof })),
    ...practiceFeed.map(
      (practice): FeedListEntry => ({ kind: 'practice', createdAt: practice.createdAt, practice }),
    ),
  ].sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
  });
  const nobodyScored =
    todayBoard.ranked.length === 0 && baselineProofsToday.length === 0 && todayBoard.rescues.length === 0;
  const everyoneResting = pendingWithLogged.length === 0 && todayBoard.rest.length > 0;

  /* Crew streak */
  const streakNeutral = crewStreak.todayState === 'neutral' || crewStreak.todayRequired === 0;
  const streakCopy =
    crewStreak.todayState === 'missed'
      ? 'Today fell short of the Crew mark. The streak starts fresh tomorrow.'
      : crewStreak.explanation;
  const progressMax = Math.max(crewStreak.todayRequired, crewStreak.todaySubmitted, 1);
  const progressPct = streakNeutral
    ? 0
    : Math.min(100, Math.round((crewStreak.todaySubmitted / Math.max(crewStreak.todayRequired, 1)) * 100));
  const streakTotal =
    crewStreak.todayScheduled > 0 ? crewStreak.todayScheduled : crewStreak.todayRequired;

  const updatesSelection = selectCrewUpdates(overview);
  const soloCrew = isSoloCrew(members);
  const membersSorted = sortMembersYouFirst(members);
  const crewDeckHandlers = {
    witnessBusyId: crewActions.witnessBusyId,
    cheeringId: crewActions.cheeringId,
    onVouch: crewActions.vouch,
    onFlag: crewActions.requestFlag,
    onCheer: crewActions.cheer,
  };
  const storyMember = storyMemberId
    ? members.find((member) => member.userId === storyMemberId) ?? null
    : null;
  const storyStatus = storyMember
    ? memberDayStatus(storyMember.userId, todayBoard, practiceFeed, season.proofDate)
    : null;
  const storyEntry = storyMember
    ? findMemberStoryEntry(storyMember.userId, overview, updatesSelection.usingToday)
    : null;

  return (
    <div className={styles.screen} data-testid="crew-screen">
      <CrewField />

      <div className={styles.column}>
        {topbar}

        <main className={styles.layout}>
          {/* ---------- Hero ---------- */}
          <section className={styles.hero} aria-labelledby="crew-hero-title">
            <Ribbon tone="marigold" className={styles.ribbon}>
              {seasonRibbon}
            </Ribbon>
            <h1 id="crew-hero-title" className={styles.crewName}>
              {crew.name}
            </h1>
            <div className={styles.metaRow}>
              <span className={styles.metaItem}>
                {crew.memberCount} of {crew.maxMembers} Crewmates
              </span>
              <span className={styles.roleTag}>
                {myRole === 'admin' ? "You're the admin" : "You're a member"}
              </span>
            </div>
            <div className={styles.seasonLine}>
              <span className={styles.dayText}>
                Day {season.day} of {season.totalDays}
              </span>
              <span className={styles.eventPlate}>{eventLabel}</span>
              {season.closed ? <span className={styles.closedPlate}>Season closed</span> : null}
            </div>
          </section>

          <aside className={styles.railCol} aria-label="Crew context">
          {/* ---------- Crew streak ---------- */}
          <section
            className={`${styles.creamCard} ${styles.streakCard}`}
            aria-labelledby="crew-streak-title"
            data-testid="crew-streak"
          >
            <div className={styles.streakTop}>
              <div className={styles.streakHead}>
                <span className={styles.flameBadgeBig} aria-hidden="true">
                  <FlameIcon className={styles.flameBig} />
                </span>
                <div>
                  <h2 id="crew-streak-title" className={styles.cardTitle}>
                    Crew streak
                  </h2>
                  <p className={styles.streakNumber}>
                    <strong>{crewStreak.current}</strong>
                    <span>{crewStreak.current === 1 ? 'day' : 'days'}</span>
                  </p>
                </div>
              </div>
              <span className={styles.statePlate} data-state={crewStreak.todayState}>
                {STREAK_STATE_LABEL[crewStreak.todayState]}
              </span>
            </div>
            <p className={styles.streakCopy}>{streakCopy}</p>
            <div className={styles.streakMeter}>
              {streakNeutral ? (
                <div className={styles.meterTrackIdle} aria-hidden="true" />
              ) : (
                <div
                  className={styles.meterTrack}
                  role="progressbar"
                  aria-label="Crewmates practised today"
                  aria-valuemin={0}
                  aria-valuemax={progressMax}
                  aria-valuenow={Math.min(crewStreak.todaySubmitted, progressMax)}
                >
                  <span
                    className={styles.meterFill}
                    data-state={crewStreak.todayState}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              )}
              <p className={styles.meterLabel}>
                {streakNeutral
                  ? 'Planned rest day today'
                  : `${crewStreak.todaySubmitted} of ${streakTotal} Crewmates in today`}
              </p>
            </div>
          </section>

          {/* ---------- Today's board ---------- */}
          <section className={styles.section} aria-labelledby="crew-board-title" data-testid="crew-board">
            <div className={styles.sectionHead}>
              <h2 id="crew-board-title" className={styles.sectionTitle}>
                Today&apos;s board
              </h2>
              <p className={styles.sectionSub}>Proofs given today, ranked by Proof Score.</p>
            </div>

            {champs.length > 0 ? (
              <div className={styles.champCard}>
                <Rosette className={styles.champRosette} />
                <p className={styles.champKicker}>
                  {champs.length > 1 ? 'Daily Champs' : 'Daily Champ'}
                </p>
                <ul className={styles.champList}>
                  {champs.map((entry) => (
                    <li key={entry.userId} className={styles.champRow}>
                      <Medallion initial={entry.displayName} color={entry.avatarColor} size="lg" title="" />
                      <div className={styles.champWho}>
                        <p className={styles.champName}>
                          {entry.displayName}
                          {entry.isMe ? ' (you)' : ''}
                        </p>
                        {entry.skillName ? <p className={styles.champSkill}>{entry.skillName}</p> : null}
                      </div>
                      <p className={styles.champScore}>
                        <strong>{entry.proofScore.toFixed(1)}</strong>
                        <span>/10</span>
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {todayBoard.ranked.length > 0 ? (
              <ol className={styles.boardList} aria-label="Today's ranked proofs">
                {todayBoard.ranked.map((entry) => (
                  <li
                    key={entry.proofId}
                    className={[styles.creamCard, styles.boardRow, entry.isMe ? styles.rowMe : '']
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <div className={styles.rowMain}>
                      <RankShield rank={entry.rank} tone={toneForRank(entry.rank)} />
                      <Medallion initial={entry.displayName} color={entry.avatarColor} size="md" title="" />
                      <div className={styles.rowWho}>
                        <p className={styles.rowName}>
                          {entry.displayName}
                          {entry.isMe ? ' (you)' : ''}
                        </p>
                        <p className={styles.rowMeta}>
                          {entry.skillName ? <span>{entry.skillName}</span> : null}
                          <span className={styles.rowStreak}>
                            <FlameIcon className={styles.rowFlame} />
                            {dayStreakText(entry.streak)}
                          </span>
                        </p>
                      </div>
                      <p className={styles.rowScore}>
                        <strong>{entry.proofScore.toFixed(1)}</strong>
                        <span>/10</span>
                      </p>
                    </div>
                    <div className={styles.rowFiveWrap}>
                      <ProofFive grid={entry.grid} animate={false} />
                    </div>
                  </li>
                ))}
              </ol>
            ) : null}

            {nobodyScored ? (
              <div className={`${styles.creamCard} ${styles.emptyNote}`}>
                <Star4 className={styles.emptyStar} />
                <p>
                  {everyoneResting
                    ? 'Everyone is on a rest day today. The Crew streak carries.'
                    : 'No proofs on the board yet today. The first one sets the pace.'}
                </p>
              </div>
            ) : null}

            {baselineProofsToday.length > 0 ? (
              <div className={`${styles.creamCard} ${styles.groupCard}`}>
                <h3 className={styles.groupTitle}>Baseline proofs</h3>
                <ul className={styles.compactList}>
                  {baselineProofsToday.map((member) => (
                    <li key={member.userId} className={styles.compactRow}>
                      <Medallion initial={member.displayName} color={member.avatarColor} size="sm" title="" />
                      <span className={styles.compactName}>
                        {member.displayName}
                        {member.isMe ? ' (you)' : ''}
                      </span>
                      {member.skillName ? <span className={styles.compactSkill}>{member.skillName}</span> : null}
                      <span className={styles.compactEnd}>
                        <span className={styles.compactPlate} data-done={member.isBaselineToday}>
                          {member.isBaselineToday ? 'Baseline today' : 'Baseline pending'}
                        </span>
                        {member.proofScore != null ? (
                          <span className={styles.compactScore}>{member.proofScore.toFixed(1)}/10</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {pendingWithLogged.length > 0 ? (
              <div className={`${styles.creamCard} ${styles.groupCard}`}>
                <h3 className={styles.groupTitle}>Still to give today</h3>
                <ul className={styles.compactList}>
                  {pendingWithLogged.map((member) => (
                    <li key={member.userId} className={styles.compactRow}>
                      <Medallion initial={member.displayName} color={member.avatarColor} size="sm" title="" />
                      <span className={styles.compactName}>
                        {member.displayName}
                        {member.isMe ? ' (you)' : ''}
                      </span>
                      {member.skillName ? <span className={styles.compactSkill}>{member.skillName}</span> : null}
                      <span className={styles.compactPlate}>
                        {practiceLoggedToday.has(member.userId) ? 'Logged' : 'Not in yet'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {todayBoard.rest.length > 0 ? (
              <div className={`${styles.creamCard} ${styles.groupCard}`}>
                <h3 className={styles.groupTitle}>Rest day</h3>
                <ul className={styles.compactList}>
                  {todayBoard.rest.map((member) => (
                    <li key={member.userId} className={styles.compactRow}>
                      <Medallion initial={member.displayName} color={member.avatarColor} size="sm" title="" />
                      <span className={styles.compactName}>
                        {member.displayName}
                        {member.isMe ? ' (you)' : ''}
                      </span>
                      {member.skillName ? <span className={styles.compactSkill}>{member.skillName}</span> : null}
                      <span className={styles.compactPlate}>Resting today</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {todayBoard.rescues.length > 0 ? (
              <div className={`${styles.creamCard} ${styles.groupCard}`}>
                <h3 className={styles.groupTitle}>2-minute Rescues</h3>
                <ul className={styles.compactList}>
                  {todayBoard.rescues.map((member) => (
                    <li key={member.userId} className={styles.compactRow}>
                      <Medallion initial={member.displayName} color={member.avatarColor} size="sm" title="" />
                      <span className={styles.compactName}>
                        {member.displayName}
                        {member.isMe ? ' (you)' : ''}
                      </span>
                      {member.skillName ? <span className={styles.compactSkill}>{member.skillName}</span> : null}
                      <span className={styles.compactEnd}>
                        <span className={styles.compactPlate}>2-minute</span>
                        {member.proofScore != null ? (
                          <span className={styles.compactScore}>{member.proofScore.toFixed(1)}/10</span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>

          {/* ---------- The Crew Ladder ---------- */}
          <section className={styles.section} aria-labelledby="crew-ladder-title" data-testid="crew-ladder">
            <div className={styles.sectionHead}>
              <h2 id="crew-ladder-title" className={styles.sectionTitle}>
                The Crew Ladder
              </h2>
              <p className={styles.sectionSub}>
                {league.closed ? 'Final standings' : 'Live standings'} for Season {league.seasonNo}, as of{' '}
                {prettyDate(league.asOfProofDate)}.
              </p>
            </div>

            {league.rows.length === 0 ? (
              <div className={`${styles.creamCard} ${styles.emptyNote}`}>
                <Star4 className={styles.emptyStar} />
                <p>No one is on the Ladder yet. The first ranked proof places the first Crewmate.</p>
              </div>
            ) : (
              <ol className={styles.ladderList} aria-label="Season League standings">
                {league.rows.map((row, index) => {
                  const hasScore = row.eligible && row.leagueScore != null;
                  const showIndexes =
                    row.eligible && row.growthIndex != null && row.quality != null && row.consistency != null;
                  return (
                    <li
                      key={row.userId}
                      className={[styles.creamCard, styles.ladderRow, row.isMe ? styles.rowMe : '']
                        .filter(Boolean)
                        .join(' ')}
                      data-testid={`crew-league-row-${index}`}
                    >
                      <div className={styles.ladderMain}>
                        <RankShield rank={row.rank} tone={toneForRank(row.rank)} />
                        <Medallion initial={row.displayName} color={row.avatarColor} size="md" title="" />
                        <div className={styles.rowWho}>
                          <p className={styles.rowName}>
                            {row.displayName}
                            {row.isMe ? ' (you)' : ''}
                          </p>
                          {row.skillName ? <p className={styles.rowSkill}>{row.skillName}</p> : null}
                        </div>
                        <div className={styles.ladderScoreBox}>
                          <p className={styles.ladderScore}>
                            <strong>{hasScore ? row.leagueScore!.toFixed(1) : '--'}</strong>
                          </p>
                          <p className={styles.ladderScoreLabel}>League Score</p>
                        </div>
                      </div>

                      {row.mostImproved ? (
                        <span className={styles.improvedWrap}>
                          <Ribbon tone="marigold" className={styles.improvedRibbon}>
                            Most Improved
                          </Ribbon>
                        </span>
                      ) : null}

                      {showIndexes ? (
                        <p className={styles.indexLine}>
                          <span className={styles.indexItem}>
                            Growth <strong>{Math.round(row.growthIndex! * 100)}%</strong>
                          </span>
                          <span className={styles.indexItem}>
                            Quality <strong>{Math.round(row.quality! * 100)}%</strong>
                          </span>
                          <span className={styles.indexItem}>
                            Consistency <strong>{Math.round(row.consistency! * 100)}%</strong>
                          </span>
                        </p>
                      ) : (
                        <p className={styles.statusLine}>{leagueStatusText(row.status)}</p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}

            <details className={styles.explainer}>
              <summary className={styles.explainerSummary}>How the League is scored</summary>
              <div className={styles.explainerBody}>
                {league.explainer.formula ? (
                  <p className={styles.explainerFormula}>{league.explainer.formula}</p>
                ) : null}
                <ul className={styles.weightList}>
                  <li>
                    <strong>{league.explainer.weights.growth}%</strong> Growth
                  </li>
                  <li>
                    <strong>{league.explainer.weights.quality}%</strong> Proof Quality
                  </li>
                  <li>
                    <strong>{league.explainer.weights.consistency}%</strong> Consistency
                  </li>
                </ul>
                {league.explainer.anchorRule ? <p>{league.explainer.anchorRule}</p> : null}
                {league.explainer.eligibility ? <p>{league.explainer.eligibility}</p> : null}
              </div>
            </details>
          </section>

          </aside>

          <div className={styles.mainCol}>
            {/* ---------- Crew updates (stories + shared deck) ---------- */}
            <section
              className={styles.section}
              aria-labelledby="crew-updates-title"
              data-testid="crew-updates-section"
            >
              <div className={styles.sectionHead}>
                <h2 id="crew-updates-title" className={styles.sectionTitle}>
                  Crew updates
                </h2>
                <p className={styles.sectionSub}>
                  What your Crew shared today. Cheer the ones that land.
                </p>
              </div>
              <CrewStories
                members={members}
                todayBoard={todayBoard}
                practiceFeed={practiceFeed}
                proofDate={season.proofDate}
                onSelectMember={setStoryMemberId}
                testId="crew-stories"
                storyTestIdPrefix="crew-story"
              />
              <div className={styles.updatesDeck}>
                <CrewUpdateDeck
                  items={updatesSelection.items}
                  solo={soloCrew}
                  preview={preview}
                  testId="crew-updates"
                  cardTestIdPrefix="crew-update-card"
                  actionTestIdPrefix="crew-update"
                  onCardPress={setStoryMemberId}
                  actionsFor={() => crewDeckHandlers}
                />
              </div>
              {crewActions.actionError ? (
                <p role="alert" className={styles.inlineError}>
                  {crewActions.actionError}
                </p>
              ) : null}
            </section>

          {/* ---------- Proof feed ---------- */}
          <section className={styles.section} aria-labelledby="crew-feed-title" data-testid="crew-feed">
            <div className={styles.sectionHead}>
              <h2 id="crew-feed-title" className={styles.sectionTitle}>
                Proof feed
              </h2>
              <p className={styles.sectionSub}>What your Crew shared today. Cheer the ones that land.</p>
            </div>

            {feedLocked ? (
              <div
                className={`${styles.creamCard} ${styles.lockedCard}`}
                data-testid="crew-feed-locked"
              >
                <LockMark />
                <h3 className={styles.lockedTitle}>Give today&apos;s proof to unlock the feed</h3>
                <p className={styles.lockedCopy}>
                  Your Crew&apos;s proofs open as soon as you&apos;ve given yours today. That keeps it fair.
                </p>
                <ButtonLink
                  href={PAGES.today}
                  variant="primary"
                  size="md"
                  data-testid="crew-give-proof-cta"
                  className={styles.lockedCta}
                >
                  Give today&apos;s proof
                </ButtonLink>
              </div>
            ) : feedEntries.length === 0 ? (
              <div className={`${styles.creamCard} ${styles.emptyNote}`}>
                <Star4 className={styles.emptyStar} />
                <div>
                  <p>No proofs in the feed yet today. Be the first.</p>
                  <ButtonLink href={PAGES.today} variant="underline" className={styles.emptyLink}>
                    Give today&apos;s proof
                  </ButtonLink>
                </div>
              </div>
            ) : (
              <ul className={styles.feedList}>
                {feedEntries.map((entry) => {
                  if (entry.kind === 'practice') {
                    const practice = entry.practice;
                    const who = practice.isMe ? 'You' : practice.displayName;
                    const note = (practice.note ?? '').trim();
                    return (
                      <li
                        key={`practice-${practice.checkinId}`}
                        className={[
                          styles.creamCard,
                          styles.feedCard,
                          practice.isMe ? styles.rowMe : '',
                        ]
                          .filter(Boolean)
                          .join(' ')}
                        data-testid={`crew-feed-item-${practice.checkinId}`}
                      >
                        <div className={styles.feedHead}>
                          <Medallion
                            initial={practice.displayName}
                            color={practice.avatarColor}
                            size="md"
                            title=""
                          />
                          <div className={styles.feedWho}>
                            <p className={styles.feedName}>{who}</p>
                            <p className={styles.feedMeta}>
                              <span>{practice.skillName ?? 'Skill'}</span>
                              <span className={styles.feedEvent}>Practice logged</span>
                            </p>
                          </div>
                          <div className={styles.feedScoreBox}>
                            <p className={styles.feedScore}>
                              <strong>{practice.minutes}</strong>
                              <span> min</span>
                            </p>
                            {practice.isBonus ? (
                              <p className={styles.feedTags}>
                                <span className={styles.tag}>Bonus</span>
                              </p>
                            ) : null}
                          </div>
                        </div>
                        {practice.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            className={styles.practicePhoto}
                            src={practice.photoUrl}
                            alt={`${practice.displayName}'s practice`}
                          />
                        ) : null}
                        {note ? (
                          <blockquote className={styles.quote}>
                            <p>{note}</p>
                          </blockquote>
                        ) : null}
                        <p className={styles.practiceFine}>
                          {practice.isBonus ? 'Practice logged · Bonus' : 'Practice logged'}
                        </p>
                      </li>
                    );
                  }
                  const item = entry.proof;
                  const first = firstNameOf(item.displayName);
                  const who = item.isMe ? 'You' : item.displayName;
                  const scored = item.status === 'scored' && item.proofScore != null;
                  const playing = playingId === item.proofId;
                  const loadingAudio = loadingAudioId === item.proofId;
                  const cheering = cheeringId === item.proofId;
                  const notice = audioNotice?.proofId === item.proofId ? audioNotice : null;
                  const cheerErr = cheerError?.proofId === item.proofId ? cheerError.message : null;
                  const receiptAvailable =
                    item.isMe && (!preview || PREVIEW_RECEIPT_IDS.has(item.proofId));
                  const vouchHref = preview
                    ? `${PAGES.vouch(item.proofId)}?preview=1&case=canvouch`
                    : PAGES.vouch(item.proofId);
                  const ownerWord = item.isMe ? 'your' : `${first}'s`;

                  return (
                    <li
                      key={item.proofId}
                      className={[styles.creamCard, styles.feedCard, item.isMe ? styles.rowMe : '']
                        .filter(Boolean)
                        .join(' ')}
                      data-testid={`crew-feed-item-${item.proofId}`}
                    >
                      <div className={styles.feedHead}>
                        <Medallion initial={item.displayName} color={item.avatarColor} size="md" title="" />
                        <div className={styles.feedWho}>
                          <p className={styles.feedName}>{who}</p>
                          <p className={styles.feedMeta}>
                            {item.skillName ? <span>{item.skillName}</span> : null}
                            <span className={styles.feedEvent}>{EVENT_LABEL[item.event]}</span>
                          </p>
                        </div>
                        <div className={styles.feedScoreBox}>
                          {scored ? (
                            <>
                              <p className={styles.feedScore}>
                                <strong>{item.proofScore!.toFixed(1)}</strong>
                                <span>/10</span>
                              </p>
                              {item.isBaseline || item.isRescue ? (
                                <p className={styles.feedTags}>
                                  {item.isBaseline ? <span className={styles.tag}>Baseline</span> : null}
                                  {item.isRescue ? <span className={styles.tag}>2-minute</span> : null}
                                </p>
                              ) : null}
                            </>
                          ) : (
                            <p className={styles.witnessPlate}>Needs a Crewmate</p>
                          )}
                        </div>
                      </div>

                      <FeedBody item={item} />

                      <div className={styles.feedActions}>
                        <div className={styles.actionGroup}>
                          {item.audio.available ? (
                            <button
                              type="button"
                              className={styles.actionBtn}
                              data-testid={`crew-play-${item.proofId}`}
                              aria-label={
                                playing
                                  ? `Stop ${ownerWord} recording`
                                  : `Play ${ownerWord} recording`
                              }
                              aria-pressed={playing}
                              onClick={() => void handleAudio(item)}
                              disabled={loadingAudio}
                            >
                              {playing ? <StopGlyph /> : <PlayGlyph />}
                              <span>{loadingAudio ? 'Opening...' : playing ? 'Stop' : 'Hear it'}</span>
                              {item.audio.seconds ? (
                                <span className={styles.audioSeconds}>{item.audio.seconds}s</span>
                              ) : null}
                            </button>
                          ) : null}

                          {item.canCheer ? (
                            <button
                              type="button"
                              className={styles.actionBtn}
                              data-testid={`crew-cheer-${item.proofId}`}
                              aria-label={
                                item.cheeredByMe
                                  ? `Cheered. ${item.cheerCount} ${item.cheerCount === 1 ? 'cheer' : 'cheers'}`
                                  : `Cheer for ${first}`
                              }
                              aria-pressed={item.cheeredByMe}
                              onClick={() => void handleCheer(item)}
                              disabled={cheering}
                            >
                              <CheerIcon filled={item.cheeredByMe} />
                              <span>
                                {cheering ? 'Sending...' : item.cheeredByMe ? 'Cheered' : 'Cheer'}
                              </span>
                              {item.cheerCount > 0 ? (
                                <span className={styles.cheerCount}>{item.cheerCount}</span>
                              ) : null}
                            </button>
                          ) : item.cheerCount > 0 ? (
                            <span className={styles.cheerReadOnly}>
                              {item.cheerCount} {item.cheerCount === 1 ? 'cheer' : 'cheers'}
                            </span>
                          ) : null}
                        </div>

                        <div className={styles.actionGroup}>
                          {item.status === 'needs_witness' && item.canVouch ? (
                            <ButtonLink
                              href={vouchHref}
                              variant="secondary"
                              size="md"
                              data-testid={`crew-vouch-${item.proofId}`}
                              className={styles.vouchBtn}
                            >
                              Vouch for {first}
                            </ButtonLink>
                          ) : null}
                          {item.canFlag ? (
                            <button
                              type="button"
                              className={styles.flagBtn}
                              data-testid={`crew-flag-${item.proofId}`}
                              disabled={crewActions.witnessBusyId !== null}
                              onClick={() => crewActions.requestFlag(item)}
                            >
                              Flag
                            </button>
                          ) : null}
                          {receiptAvailable ? (
                            <ButtonLink
                              href={PAGES.receipt(item.proofId)}
                              variant="underline"
                              data-testid={`crew-receipt-${item.proofId}`}
                              className={styles.receiptLink}
                            >
                              See your card
                            </ButtonLink>
                          ) : null}
                        </div>
                      </div>

                      {item.status === 'needs_witness' && !item.canVouch ? (
                        <p className={styles.witnessNote}>
                          {item.myWitnessAction === 'flag'
                            ? 'You flagged this proof'
                            : item.myWitnessAction === 'vouch'
                              ? "You vouched. It's being scored."
                              : item.vouchedByDisplayName
                                ? `Vouched by ${item.vouchedByDisplayName}`
                                : 'Waiting for a Crewmate'}
                        </p>
                      ) : null}

                      {notice ? (
                        <p
                          role={notice.kind === 'error' ? 'alert' : 'status'}
                          className={notice.kind === 'error' ? styles.inlineError : styles.inlineNote}
                        >
                          {notice.message}
                        </p>
                      ) : null}
                      {cheerErr ? (
                        <p role="alert" className={styles.inlineError}>
                          {cheerErr}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* ---------- Activities (placed after Proof feed, before Crewmates) ---------- */}
          <CrewActivities
            proofDate={season.proofDate}
            myRole={myRole}
            preview={preview}
            previewActivities={previewActivities}
          />

          {/* ---------- Crewmates ---------- */}
          <section className={styles.section} aria-labelledby="crew-members-title" data-testid="crew-members">
            <div className={styles.sectionHead}>
              <h2 id="crew-members-title" className={styles.sectionTitle}>
                Crewmates
              </h2>
              <p className={styles.sectionSub}>
                {crew.memberCount} of {crew.maxMembers} seats filled.
              </p>
            </div>
            <ul className={styles.memberGrid}>
              {membersSorted.map((member) => {
                const look = member.skillName ? fallbackSkillLook(member.skillName) : null;
                const memberStatus = memberDayStatus(
                  member.userId,
                  todayBoard,
                  practiceFeed,
                  season.proofDate,
                );
                return (
                  <li key={member.userId}>
                    <button
                      type="button"
                      className={[styles.creamCard, styles.memberCard, member.isMe ? styles.rowMe : '']
                        .filter(Boolean)
                        .join(' ')}
                      data-testid={`crew-person-${member.userId}`}
                      aria-label={`${member.displayName}, ${memberStatus.badge}`}
                      onClick={() => setStoryMemberId(member.userId)}
                    >
                      <Medallion initial={member.displayName} color={member.avatarColor} size="md" title="" />
                      <span className={styles.memberWho}>
                        <span className={styles.memberName}>
                          {member.displayName}
                          {member.isMe ? ' (you)' : ''}
                        </span>
                        {member.skillName && look ? (
                          <span className={styles.memberSkill}>
                            <SkillGlyph icon={look.icon} className={styles.memberGlyph} />
                            <span>{member.skillName}</span>
                          </span>
                        ) : (
                          <span className={styles.memberSkillQuiet}>No skill on the shelf yet</span>
                        )}
                        <span className={styles.memberFoot}>
                          {member.role === 'admin' ? (
                            <span className={styles.rolePlate}>Admin</span>
                          ) : null}
                          <span className={styles.rowStreak}>
                            <FlameIcon className={styles.rowFlame} />
                            {dayStreakText(member.currentStreak)}
                          </span>
                        </span>
                      </span>
                      <span className={styles.memberBadge} data-tone={memberStatus.tone}>
                        {memberStatus.badge}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>

          {/* ---------- Invite (admin only) ---------- */}
          {invite ? (
            <section className={styles.invite} aria-labelledby="crew-invite-title" data-testid="crew-invite">
              <h2 id="crew-invite-title" className={styles.inviteTitle}>
                Invite your Crew
              </h2>
              <p className={styles.inviteIntro}>Send this code to a friend. They join your Crew on Elo.</p>
              <div className={styles.invitePanel}>
                <p className={styles.inviteLabel}>Invite code</p>
                <p className={styles.inviteCode}>{invite.code}</p>
                <CopyInviteButton url={invite.url} />
                <p className={styles.shareTextLabel}>Share message</p>
                <p className={styles.shareText}>{invite.shareText}</p>
              </div>
              <ManageCrew
                crewName={crew.name}
                inviteCode={invite.code}
                preview={preview}
                onRenamed={handleCrewRenamed}
                onInviteRotated={handleInviteRotated}
              />
            </section>
          ) : null}

          {/* ---------- Footer ---------- */}
          <footer className={styles.footer}>
            <p className={styles.footerNote}>That&apos;s your Crew, {profileName}.</p>
            <ButtonLink href={PAGES.today} variant="underline" className={styles.footerLink}>
              Back to Today
            </ButtonLink>
          </footer>
          </div>
        </main>
      </div>

      <CrewPersonSheet
        member={storyMember}
        status={storyStatus}
        entry={storyEntry}
        handlers={crewDeckHandlers}
        preview={preview}
        onClose={closeStory}
      />

      <FlagReasonDialog
        open={crewActions.flagTarget !== null}
        busy={crewActions.witnessBusyId !== null}
        onCancel={crewActions.cancelFlag}
        onPick={crewActions.confirmFlag}
      />

      <Dock active="crew" />
    </div>
  );
}

export default CrewScreen;
