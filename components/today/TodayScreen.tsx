'use client';

import type { ReactNode } from 'react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  API,
  EVENT_CHAT_PROMPT,
  EVENT_LABEL,
  PAGES,
  SEASON_LENGTH_DAYS,
  type ActivitySummary,
  type CrewOverviewResponse,
  type Profile,
  type ProofMode,
  type SkillSummary,
  type TodayRecentSession,
  type TodayState,
} from '@/lib/contracts';
import { useOllieChat } from '@/components/ollie/OllieChatProvider';
import { useProfileLanguage } from '@/lib/i18n/LanguageProvider';
import { Medallion } from '@/components/brand/Medallion';
import { LeafSprig, Rosette, Star4 } from '@/components/brand/Motifs';
import { Wordmark } from '@/components/brand/Wordmark';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Dock } from '@/components/ui/Dock';
import { runViewTransition } from '@/components/ui/viewTransition';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { skillTheme } from '@/components/skills/skillTheme';
import { LogPracticeSheet, type LogPracticeMode } from '@/components/checkin/LogPracticeSheet';
import { TodayActivities } from '@/components/activity/TodayActivities';
import { PlayingCardDeck } from '@/components/deck/PlayingCardDeck';
import { CrewUpdateDeck } from '@/components/crew/CrewUpdateDeck';
import { CrewPersonSheet } from '@/components/crew/CrewPersonSheet';
import { FlagReasonDialog } from '@/components/crew/FlagReasonDialog';
import { useCrewInteractions } from '@/components/crew/useCrewInteractions';
import {
  findMemberStoryEntry,
  isSoloCrew,
  memberDayStatus,
  selectCrewUpdates,
} from '@/components/crew/crewUtils';
import { OllieDailyBrief } from './OllieDailyBrief';
import { parseRescueLogQuery } from './todayLogQuery';
import { WeekStatusStrip } from './WeekStatusStrip';
import { EloWeekStrip } from '@/components/proof/EloWeekStrip';
import { ensureSkills } from '@/components/skill/synthesizeSkill';
import {
  formatPreferredTime,
  formatProofDate,
  normalizeWeekMinutes,
} from '@/components/skill/overviewFallback';
import styles from './TodayScreen.module.css';

type BadgeTone = 'neutral' | 'leaf' | 'marigold' | 'vermilion' | 'indigo' | 'sky';

const STATUS_BY_CTA: Record<string, string> = {
  start: 'Today',
  rest: 'Rest day',
  practice_logged: 'Logged',
  continue_checkin: 'In progress',
  awaiting_answer: 'Proof open',
  see_card: 'Proof scored',
  see_bonus_receipt: 'Bonus',
  waiting_for_crewmate: 'Waiting',
  bonus_in_progress: 'Bonus',
  technical_pending: 'Pending',
  retry_rejected: 'Retry',
};

const TONE_BY_CTA: Record<string, BadgeTone> = {
  start: 'marigold',
  rest: 'neutral',
  practice_logged: 'leaf',
  continue_checkin: 'marigold',
  awaiting_answer: 'marigold',
  see_card: 'leaf',
  see_bonus_receipt: 'leaf',
  waiting_for_crewmate: 'marigold',
  bonus_in_progress: 'marigold',
  technical_pending: 'vermilion',
  retry_rejected: 'vermilion',
};

function CrewInlineIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5" />
      <circle cx="17" cy="9" r="2.6" />
      <path d="M16 14.8c2.7.2 5 2 5 4.7" />
    </svg>
  );
}

function MiniFlame() {
  return (
    <svg viewBox="0 0 32 36" width="13" height="15" focusable="false">
      <path
        d="M16 2 C19 9 28 13 28 22 C28 30 22.5 34 16 34 C9.5 34 4 30 4 22 C4 16 8.5 11.5 11 8 C11 12 13 13.5 14 13.5 C12 9 14 5 16 2 Z"
        fill="#E4472B"
        stroke="#1B1A2F"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M16 12 C19 16 23 18.5 23 23.5 C23 28 20 31 16 31 C12 31 9 28 9 23.5 C9 18.5 13 16 16 12 Z"
        fill="#FFC64B"
      />
    </svg>
  );
}

function MiniTrophy() {
  return (
    <svg viewBox="0 0 24 24" width="13" height="13" focusable="false">
      <path
        d="M7 4h10v5a5 5 0 0 1-10 0V4Z"
        fill="#FFC64B"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M7 5H4v2a3 3 0 0 0 3 3M17 5h3v2a3 3 0 0 1-3 3M12 14v4M8.5 20h7"
        fill="none"
        stroke="#1B1A2F"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}



/** Day 0 fixture persona (Riya, guitar) keeps the guitar motif on the avatar medallion. */
const FIXTURE_RIYA_ID = 'fx-user-riya';

function pickInitialSkillId(list: SkillSummary[], today: TodayState): string {
  return (
    list.find((skill) => skill.isSelected)?.id ??
    list.find((skill) => skill.id === today.skillId)?.id ??
    list[0]?.id ??
    ''
  );
}

function recentStatusText(session: TodayRecentSession): string {
  switch (session.status) {
    case 'scored':
      return session.proofScore != null ? `${session.proofScore.toFixed(1)}/10` : 'Scored';
    case 'needs_witness':
      return 'Waiting for a Crewmate';
    case 'pending':
      return 'Checking';
    case 'rejected':
      return 'Try again';
    case 'practice':
    default:
      return 'Practice logged';
  }
}

/** Recent practice from TodayState, falling back to today's check-in when the server sends no list. */
function recentSessionsFor(today: TodayState): TodayRecentSession[] {
  const given = Array.isArray(today.recentSessions) ? today.recentSessions : [];
  if (given.length > 0) return given;
  if (!today.checkin) return [];

  const proof = today.proof;
  let status: TodayRecentSession['status'] = 'practice';
  if (proof) {
    if (proof.status === 'scored') status = 'scored';
    else if (proof.status === 'needs_witness') status = 'needs_witness';
    else if (proof.status === 'rejected') status = 'rejected';
    else status = 'pending';
  }

  return [
    {
      proofDate: today.proofDate,
      minutes: today.checkin.loggedMinutes,
      note: today.checkin.logNote,
      photoUrl: today.checkin.photoUrl ?? null,
      proofId: proof?.id ?? null,
      proofScore: proof?.proofScore ?? null,
      event: today.event,
      isBonus: today.checkin.isBonus,
      isRescue: today.checkin.mode === 'rescue',
      status,
    },
  ];
}

/** Preview mode walks straight to the fixture recorder; real mode carries the saved check-in. */
function recordHref(today: TodayState, preview: boolean, fallbackMode: ProofMode = 'full'): string {
  const checkin = today.checkin;
  const mode: ProofMode = checkin ? (checkin.isBonus ? 'bonus' : checkin.mode) : fallbackMode;
  if (preview) return `/app/today/record?preview=1&mode=${mode}`;
  if (checkin) return `/app/today/record?checkinId=${encodeURIComponent(checkin.id)}&mode=${mode}`;
  return `/app/today/record?mode=${mode}`;
}

/** Non-negative whole minutes; guards NaN/negative/undefined from old payloads. */
function safeMinutes(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** Real trailing run from weekMinutes (index 6 = today): consecutive days with minutes ending today or yesterday. */
function trailingRun(week: number[]): number {
  let index = week.length - 1;
  if (index < 0) return 0;
  if (week[index] <= 0) index -= 1;
  let run = 0;
  for (; index >= 0 && week[index] > 0; index -= 1) run += 1;
  return run;
}

interface TileProofState {
  text: string;
  /** True when today already has a proof or logged practice for this skill. */
  isToday: boolean;
}

/** Truthful latest-proof state for a shelf tile. */
function tileProofState(skill: SkillSummary): TileProofState {
  if (skill.todayHasProof) return { text: 'Proof in', isToday: true };
  if (skill.todayCheckinId) return { text: 'Logged', isToday: true };
  const last = skill.lastProofScore;
  if (typeof last === 'number' && Number.isFinite(last)) {
    return { text: `Last proof ${last.toFixed(1)}/10`, isToday: false };
  }
  if (safeMinutes(skill.totalProofs) === 0) return { text: 'First proof', isToday: false };
  return { text: 'No proof yet', isToday: false };
}

/** Elo copy for a tile, or null when the rating API has no data yet (never faked). */
function eloParts(skill: SkillSummary): { rating: string; rank: string; delta: string | null; up: boolean } | null {
  const elo = skill.elo;
  if (!elo || typeof elo.rating !== 'number' || !Number.isFinite(elo.rating)) return null;
  const rank = typeof elo.rank === 'number' && Number.isFinite(elo.rank) ? `#${elo.rank}` : 'Unranked';
  let delta: string | null = null;
  let up = false;
  const tidy = (value: number): string => {
    const rounded = Math.round(value * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  };
  if (typeof elo.delta === 'number' && Number.isFinite(elo.delta) && elo.delta !== 0) {
    up = elo.delta > 0;
    delta = up ? `+${tidy(Math.abs(elo.delta))}` : `\u2212${tidy(Math.abs(elo.delta))}`;
  }
  return { rating: `Elo ${tidy(elo.rating)}`, rank, delta, up };
}

const PIP_LABEL: Record<string, (day: number) => string> = {
  done: (d) => `Day ${d} done`,
  today: (d) => `Day ${d}, today`,
  rest: (d) => `Day ${d}, rest`,
  upcoming: (d) => `Day ${d}, coming up`,
  missed: (d) => `Day ${d} missed`,
  paused: (d) => `Day ${d} paused`,
  uturn: (d) => `Day ${d}, repaired with a U-turn`,
  technical_pending: (d) => `Day ${d}, Ollie could not score it yet`,
  bonus: (d) => `Day ${d}, bonus practice done`,
};

function pipClass(status: string): string {
  switch (status) {
    case 'done':
    case 'bonus':
    case 'uturn':
      return styles.pipDone;
    case 'today':
      return styles.pipToday;
    case 'rest':
      return styles.pipRest;
    case 'missed':
    case 'paused':
    case 'technical_pending':
      return styles.pipMissed;
    default:
      return styles.pipUpcoming;
  }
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
  /** Every active skill on the learner's shelf; synthesized from today when missing. */
  skills?: SkillSummary[];
  preview?: boolean;
  /** Dev preview activities from @/lib/fixtures; real mode fetches from the API. */
  previewActivities?: ActivitySummary[] | null;
  /** Crew overview for the Today teaser deck; omitted when the Crew read fails. */
  crewOverview?: CrewOverviewResponse | null;
}

/**
 * Today — calm, non-repetitive tracker on the warm paper field.
 * ONE rich skills strip (per-skill stats + Elo) → ONE action card for the selected skill →
 * ONE quiet activities list → ONE recent-practice list, with quiet cue/plan/reminder details below.
 */
export function TodayScreen({
  profile,
  today,
  skills,
  preview = false,
  previewActivities = null,
  crewOverview = null,
}: TodayScreenProps) {
  const router = useRouter();
  const { openChat } = useOllieChat();
  useProfileLanguage(profile.ollieLang);
  const uid = useId();
  const shelfHeadingId = `${uid}-shelf`;
  const actionHeadingId = `${uid}-action`;
  const recentHeadingId = `${uid}-recent`;
  const cueHeadingId = `${uid}-cue`;
  const planHeadingId = `${uid}-plan`;
  const crewHeadingId = `${uid}-crew`;

  const skillList = useMemo(() => ensureSkills(skills, today), [skills, today]);

  const [selectedId, setSelectedId] = useState<string>(() => pickInitialSkillId(skillList, today));
  const [selecting, setSelecting] = useState(false);
  const [selectError, setSelectError] = useState<string | null>(null);
  const selectSeq = useRef(0);

  const searchParams = useSearchParams();
  const [sheet, setSheet] = useState<LogPracticeMode | null>(null);
  /** Skill passed to the open sheet; null lets LogPracticeSheet use the selected shelf skill. */
  const [sheetSkillId, setSheetSkillId] = useState<string | null>(null);
  const logQueryHandledRef = useRef(false);
  const [reminderDismissed, setReminderDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryMsg, setRetryMsg] = useState<string | null>(null);
  const [crewState, setCrewState] = useState<CrewOverviewResponse | null>(crewOverview);
  const [storyMemberId, setStoryMemberId] = useState<string | null>(null);
  const refreshRoute = useCallback(() => {
    router.refresh();
  }, [router]);
  const crewActions = useCrewInteractions({
    overview: crewState,
    setOverview: setCrewState,
    preview,
    onRefresh: refreshRoute,
  });
  const closeStory = useCallback(() => setStoryMemberId(null), []);

  useEffect(() => {
    setCrewState(crewOverview ?? null);
  }, [crewOverview]);

  /* Keep the local selection valid (and follow the server's pick) when the shelf changes after router.refresh(). */
  useEffect(() => {
    setSelectedId((current) => {
      const stillOnShelf = Boolean(current) && skillList.some((skill) => skill.id === current);
      const flagged = skillList.find((skill) => skill.isSelected)?.id;
      if (flagged) return flagged;
      if (stillOnShelf) return current;
      return pickInitialSkillId(skillList, today);
    });
  }, [skillList, today]);

  /* One-shot deep link from the skill tracker: /app/today?log=rescue&skill=<skillId>. */
  useEffect(() => {
    if (logQueryHandledRef.current) return;
    logQueryHandledRef.current = true;
    const request = parseRescueLogQuery(searchParams);
    if (!request) return;
    const match = request.skillId
      ? skillList.find((skill) => skill.id === request.skillId)
      : undefined;
    if (match) {
      setSelectedId(match.id);
      setSheetSkillId(match.id);
    } else {
      setSheetSkillId(null);
    }
    setSheet('rescue');
  }, [searchParams, skillList]);

  const selected =
    skillList.find((skill) => skill.id === selectedId) ??
    skillList.find((skill) => skill.isSelected) ??
    skillList[0];

  const visual = skillTheme(selected.themeKey ?? today.skillThemeKey);
  const icon = selected.icon ?? today.skillIcon ?? 'custom';
  const displayName = profile.displayName.trim() || 'Friend';
  const firstName = displayName.split(/\s+/)[0] || displayName;
  const initial = displayName.charAt(0).toUpperCase() || '?';
  const motif: 'guitar' | 'none' = profile.id === FIXTURE_RIYA_ID ? 'guitar' : 'none';
  const streak = today.streak?.current ?? 0;
  const seasonDays = today.streak?.seasonDays ?? [];
  const avatarLabel = streak > 0 ? `${displayName}, ${streak} session streak` : `${displayName}, profile`;
  const showBanner = today.reminderDue && !reminderDismissed;

  /* ----- Season pips (compact, inside the action card only) ----- */
  const seasonPips =
    seasonDays.length > 0
      ? seasonDays.map((day) => ({ day: day.day as number, status: day.status as string }))
      : Array.from({ length: SEASON_LENGTH_DAYS }, (_, i) => ({
          day: i + 1,
          status: i + 1 === today.seasonDay ? 'today' : i + 1 < today.seasonDay ? 'done' : 'upcoming',
        }));
  const seasonTotal = seasonDays.length > 0 ? seasonDays.length : SEASON_LENGTH_DAYS;
  const seasonAria = `Season: ${seasonPips
    .map((pip) => (PIP_LABEL[pip.status] ?? PIP_LABEL.upcoming)(pip.day))
    .join(', ')}`;

  /* ----- Per-skill action-card context (selected skill's own plan) ----- */
  const sameAsToday = today.skillId ? selected.id === today.skillId : skillList.length <= 1;
  const selectedFocus =
    selected.focusMilestone ||
    today.focusMilestone ||
    today.twoMinPlan?.focusMilestone?.trim() ||
    'No focus yet.';
  const cueText = selected.plan?.ifThenText?.trim() || today.plan.ifThenText;
  const reminderTime = selected.plan?.preferredTime || today.plan.preferredTime;
  const twoMin = sameAsToday
    ? { minutes: today.twoMinPlan.minutes, action: today.twoMinPlan.action }
    : {
        minutes: 2,
        action: `Spend 2 minutes: ${selectedFocus}. Then tell Ollie what you did.`,
      };

  const otherProofNote =
    today.proofAlreadySubmitted && today.dayProofSkillName && today.dayProofSkillName !== selected.name
      ? `Today's ranked proof is in for ${today.dayProofSkillName}. Anything you log here counts as extra practice.`
      : null;

  const recent = recentSessionsFor(today);

  const crewSelection = crewState ? selectCrewUpdates(crewState) : null;
  const crewSolo = crewState ? isSoloCrew(crewState.members) : false;
  const hasCrewBlock = Boolean(
    crewState &&
      crewSelection &&
      ((crewState.feed?.length ?? 0) > 0 ||
        (crewState.practiceFeed?.length ?? 0) > 0 ||
        (crewState.members?.length ?? 0) > 0),
  );
  const crewHandlers = {
    witnessBusyId: crewActions.witnessBusyId,
    cheeringId: crewActions.cheeringId,
    onVouch: crewActions.vouch,
    onFlag: crewActions.requestFlag,
    onCheer: crewActions.cheer,
  };
  const storyMember =
    crewState && storyMemberId
      ? crewState.members.find((member) => member.userId === storyMemberId) ?? null
      : null;
  const storyStatus =
    crewState && storyMember
      ? memberDayStatus(
          storyMember.userId,
          crewState.todayBoard,
          crewState.practiceFeed,
          crewState.season.proofDate,
        )
      : null;
  const storyEntry =
    crewState && storyMember && crewSelection
      ? findMemberStoryEntry(storyMember.userId, crewState, crewSelection.usingToday)
      : null;

  const openSheet = (mode: LogPracticeMode) => {
    setSheetSkillId(null);
    setSheet(mode);
  };
  const closeSheet = () => {
    setSheet(null);
    setSheetSkillId(null);
  };
  const talkOllie = () => openChat({ surface: 'coach', skillId: selected.id });
  const addSkill = () => openChat({ surface: 'coach', intro: 'Add another skill to my shelf' });

  const selectSkill = async (skillId: string) => {
    if (skillId === selected.id) return;
    setSelectError(null);
    setSelectedId(skillId);
    if (preview) return;

    const seq = selectSeq.current + 1;
    selectSeq.current = seq;
    setSelecting(true);
    try {
      const res = await fetch(API.skillSelect, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skillId }),
      });
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      if (seq !== selectSeq.current) return;
      if (res.ok) {
        router.refresh();
      } else {
        setSelectError(
          data?.error?.message || "We couldn't save that switch. You can still look around.",
        );
      }
    } catch {
      if (seq === selectSeq.current) {
        setSelectError('Could not reach Elo to save that switch. Check your connection and try again.');
      }
    } finally {
      if (seq === selectSeq.current) setSelecting(false);
    }
  };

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
      setRetryMsg(data?.error?.message ?? 'Ollie could not retry. Try again.');
    } catch {
      setRetryMsg('Could not reach Elo. Check your connection and try again.');
    }
    setRetrying(false);
  }

  /* ----- CTA building blocks (one filled primary per view) ----- */
  const primaryAction = (label: string, action: { href?: string; onClick?: () => void }): ReactNode => {
    const testId = label.toLowerCase().startsWith('log') ? 'today-action-cta' : 'today-primary-cta';
    return action.href ? (
      <ButtonLink
        href={action.href}
        variant="primary"
        size="lg"
        full
        className={styles.ctaButton}
        data-testid={testId}
        onClick={action.onClick}
      >
        {label}
      </ButtonLink>
    ) : (
      <Button
        type="button"
        variant="primary"
        size="lg"
        full
        className={styles.ctaButton}
        data-testid={testId}
        onClick={action.onClick}
      >
        {label}
      </Button>
    );
  };

  const secondaryAction = (
    label: string,
    onClick: () => void,
    testId?: string,
  ): ReactNode => (
    <Button
      type="button"
      variant="secondary"
      size="md"
      full
      className={styles.ctaButton}
      data-testid={testId}
      onClick={onClick}
    >
      {label}
    </Button>
  );

  const talkButton = (): ReactNode => secondaryAction('Talk with Ollie', talkOllie, 'today-talk-ollie');

  const rescueLink = (
    <button
      type="button"
      className={styles.textLink}
      onClick={() => openSheet('rescue')}
      data-testid="today-two-min"
    >
      Short on time? Try the 2-minute version
    </button>
  );

  const dayProofReceiptId = today.proof?.id ?? today.dayProofId ?? null;
  const logMore = () => openSheet('normal');

  let ctaBlock: ReactNode = null;
  let deckCta: { label: string; run: () => void; disabled?: boolean } | null = null;
  let activeNote: string | null = null;
  /* Read as string so a server that still sends a legacy alias ('continue_proof') is handled too. */
  const cta: string = today.cta;

  switch (cta) {
    case 'start':
      deckCta = { label: 'Log practice', run: logMore };
      ctaBlock = (
        <>
          {primaryAction('Log what you did', { onClick: logMore })}
          {talkButton()}
          {rescueLink}
        </>
      );
      break;

    case 'rest':
      deckCta = { label: 'Log bonus practice', run: () => openSheet('bonus') };
      ctaBlock = (
        <>
          <div className={styles.restPanel}>
            <p className={styles.restTitle}>Enjoy your rest day</p>
            <p className={styles.restLine}>No practice needed today. Your streak is safe.</p>
          </div>
          {primaryAction('Log what you did', { onClick: () => openSheet('bonus') })}
          <p className={styles.ctaNote}>
            Bonus practice is optional and doesn&apos;t count for the League or streak.
          </p>
          {talkButton()}
        </>
      );
      break;

    case 'practice_logged':
      deckCta = { label: 'Log more practice', run: logMore };
      ctaBlock = (
        <>
          {primaryAction('Log more practice', { onClick: logMore })}
          {today.dayProofId ? (
            <ButtonLink
              href={PAGES.receipt(today.dayProofId)}
              variant="secondary"
              size="md"
              full
              className={styles.ctaButton}
              data-testid="today-see-card"
            >
              See today&apos;s card
            </ButtonLink>
          ) : null}
          {talkButton()}
          <p className={styles.ctaNote}>Today&apos;s practice is logged.</p>
        </>
      );
      break;

    case 'continue_checkin':
    case 'continue_proof':
      deckCta = {
        label: 'Continue your proof',
        run: () => router.push(recordHref(today, preview, 'full')),
      };
      ctaBlock = (
        <>
          {primaryAction('Continue your proof', { href: recordHref(today, preview, 'full') })}
          {secondaryAction('Log more practice', logMore)}
          {talkButton()}
        </>
      );
      break;

    case 'awaiting_answer':
      deckCta = {
        label: 'Answer Ollie',
        run: () => router.push(today.proof ? PAGES.ollie(today.proof.id) : PAGES.today),
      };
      ctaBlock = (
        <>
          {primaryAction('Answer Ollie', {
            href: today.proof ? PAGES.ollie(today.proof.id) : PAGES.today,
          })}
          {talkButton()}
        </>
      );
      break;

    case 'see_card':
      deckCta = dayProofReceiptId
        ? { label: 'View card', run: () => router.push(PAGES.receipt(dayProofReceiptId)) }
        : { label: 'Log practice', run: logMore };
      ctaBlock = dayProofReceiptId ? (
        <>
          {primaryAction('See today\u2019s card', { href: PAGES.receipt(dayProofReceiptId) })}
          {secondaryAction('Log more practice', logMore)}
          {talkButton()}
        </>
      ) : (
        <>
          {primaryAction('Log more practice', { onClick: logMore })}
          {talkButton()}
        </>
      );
      break;

    case 'see_bonus_receipt':
      deckCta = dayProofReceiptId
        ? { label: 'See bonus card', run: () => router.push(PAGES.receipt(dayProofReceiptId)) }
        : { label: 'Log practice', run: logMore };
      ctaBlock = dayProofReceiptId ? (
        <>
          {primaryAction('See your bonus receipt', { href: PAGES.receipt(dayProofReceiptId) })}
          <p className={styles.ctaNote}>Bonus practice logged today.</p>
          {secondaryAction('Log more practice', logMore)}
          {talkButton()}
        </>
      ) : (
        <>
          {primaryAction('Log more practice', { onClick: logMore })}
          {talkButton()}
        </>
      );
      break;

    case 'waiting_for_crewmate':
      activeNote = 'Waiting for a Crewmate';
      deckCta = dayProofReceiptId
        ? { label: 'See your card', run: () => router.push(PAGES.receipt(dayProofReceiptId)) }
        : { label: 'Talk with Ollie', run: talkOllie };
      ctaBlock = (
        <>
          <div className={styles.sealedNote} role="status">
            <span className={styles.seal} aria-hidden="true">
              <SealStar />
            </span>
            <div className={styles.sealedCopy}>
              <p className={styles.sealedTitle}>Waiting for a Crewmate</p>
              <p className={styles.sealedLine}>Ollie will score it once a Crewmate vouches.</p>
            </div>
          </div>
          {dayProofReceiptId ? (
            primaryAction('See your card', { href: PAGES.receipt(dayProofReceiptId) })
          ) : null}
          {talkButton()}
        </>
      );
      break;

    case 'bonus_in_progress':
      deckCta = {
        label: 'Continue bonus practice',
        run: () => router.push(recordHref(today, preview, 'bonus')),
      };
      ctaBlock = (
        <>
          {primaryAction('Continue bonus practice', {
            href: recordHref(today, preview, 'bonus'),
          })}
          <p className={styles.ctaNote}>
            Bonus practice doesn&apos;t count for the League or streak.
          </p>
        </>
      );
      break;

    case 'technical_pending':
      deckCta = {
        label: retrying ? 'Trying again…' : 'Try again',
        run: () => {
          void handleRetry();
        },
        disabled: retrying,
      };
      activeNote = retryMsg;
      ctaBlock = (
        <>
          <div className={styles.technicalPanel}>
            <p className={styles.technicalTitle}>Ollie couldn&apos;t score this yet</p>
            <p className={styles.technicalLine}>
              It&apos;s a hiccup on our side. Your proof is saved.
            </p>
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
          {dayProofReceiptId ? (
            primaryAction('See your card', { href: PAGES.receipt(dayProofReceiptId) })
          ) : null}
        </>
      );
      break;

    case 'retry_rejected':
      deckCta = {
        label: 'Record again',
        run: () => {
          if (today.checkin) router.push(recordHref(today, preview, 'full'));
          else openSheet('normal');
        },
      };
      ctaBlock = (
        <>
          {primaryAction('Record again', {
            onClick: () => {
              if (today.checkin) router.push(recordHref(today, preview, 'full'));
              else openSheet('normal');
            },
          })}
          <p className={styles.ctaNote}>
            This proof was rejected. You have one clean re-record left today.
          </p>
        </>
      );
      break;

    default:
      deckCta = { label: 'Log practice', run: logMore };
      ctaBlock = null;
  }

  const openSkillDetails = (skill: SkillSummary, alreadySelected: boolean) => {
    if (!alreadySelected) void selectSkill(skill.id);
    runViewTransition(() => {
      router.push(`${PAGES.skill}?skill=${encodeURIComponent(skill.id)}`);
    });
  };

  const deckIndex = Math.max(0, skillList.findIndex((skill) => skill.id === selected.id));
  const deckResetKey = skillList.map((skill) => skill.id).join('|');
  const deckKeyExtractor = (skill: SkillSummary) => skill.id;

  const handleDeckIndexChange = (index: number) => {
    const next = skillList[index];
    if (next && next.id !== selected.id) void selectSkill(next.id);
  };

  const renderSkillCard = (skill: SkillSummary, isFront: boolean) => {
    const cardVisual = skillTheme(skill.themeKey);
    const cardIcon = skill.icon ?? 'custom';
    const isSelected = skill.id === selected.id;
    const showActive = isFront && isSelected;
    const cardElo = eloParts(skill);
    const ratingNum =
      typeof skill.elo?.rating === 'number' && Number.isFinite(skill.elo.rating)
        ? Number.isInteger(skill.elo.rating)
          ? String(skill.elo.rating)
          : skill.elo.rating.toFixed(1)
        : '\u2014';
    const rankText =
      skill.elo?.rank != null ? `#${skill.elo.rank}` : cardElo ? 'Unranked' : 'Elo';
    const isRestCard = !skill.scheduledToday && !skill.todayCheckinId && !skill.todayHasProof;
    const statusLabel = showActive
      ? (STATUS_BY_CTA[today.cta] ?? 'Today')
      : skill.todayHasProof
        ? 'Proof scored'
        : skill.todayCheckinId
          ? 'Logged'
          : skill.scheduledToday
            ? 'Today'
            : 'Rest day';
    const statusTone: BadgeTone = showActive
      ? (TONE_BY_CTA[today.cta] ?? 'neutral')
      : skill.todayHasProof
        ? 'leaf'
        : skill.todayCheckinId || skill.scheduledToday
          ? 'marigold'
          : 'neutral';
    const cardCta =
      showActive && deckCta
        ? deckCta
        : isRestCard
          ? {
              label: 'Log bonus practice',
              run: () => {
                if (skill.id !== selected.id) void selectSkill(skill.id);
                setSheetSkillId(skill.id);
                setSheet('bonus');
              },
              disabled: false,
            }
          : {
              label: 'Log practice',
              run: () => {
                if (skill.id !== selected.id) void selectSkill(skill.id);
                setSheetSkillId(skill.id);
                setSheet('normal');
              },
              disabled: false,
            };
    const cardNote = showActive ? (activeNote ?? selectError) : null;
    const cardIsError = showActive && !activeNote && Boolean(selectError);

    return (
      <article
        className={[styles.skillCard, showActive ? styles.skillCardActive : '']
          .filter(Boolean)
          .join(' ')}
        style={showActive ? { viewTransitionName: 'active-skill-card' } : undefined}
      >
        <button
          type="button"
          className={styles.skillBand}
          style={{ backgroundColor: cardVisual.bg, color: cardVisual.ink }}
          aria-label={`Open ${skill.name} details`}
          data-testid={`shelf-skill-${skill.id}`}
          tabIndex={isFront ? 0 : -1}
          onClick={() => openSkillDetails(skill, isSelected)}
        >
          <span className={styles.bandPattern} aria-hidden="true">
            <span className={styles.bandRing} />
            <span className={styles.bandStripe} />
            <span className={styles.bandDotA} />
            <span className={styles.bandDotB} />
          </span>
          <span className={styles.glyphTile} aria-hidden="true">
            <SkillGlyph icon={cardIcon} />
          </span>
          <span className={styles.bandCopy}>
            <span className={styles.bandName}>{skill.name}</span>
            <span className={styles.bandStatus} data-tone={statusTone}>
              {statusLabel}
            </span>
          </span>
          <svg
            className={styles.bandChevron}
            width="22"
            height="22"
            viewBox="0 0 24 24"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M9.5 5.5 L16 12 L9.5 18.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>

        {skill.eloWeek && skill.eloWeek.length === 7 ? (
          <EloWeekStrip
            week={skill.eloWeek}
            label={`${skill.name} daily Elo`}
            tint={cardVisual.soft}
            compact
            testId={`today-elo-${skill.id}`}
          />
        ) : (
          <WeekStatusStrip
            skill={skill}
            proofDate={today.proofDate}
            tint={cardVisual.soft}
            testIdPrefix="today-week"
          />
        )}

        <div className={styles.skillBody}>
          <div className={styles.miniRow}>
            <div
              className={`${styles.miniTile} ${styles.streakMini}`}
              data-testid={showActive ? 'today-streak-tile' : undefined}
            >
              <div className={styles.miniTop}>
                <span className={styles.miniIconBadge} aria-hidden="true">
                  <MiniFlame />
                </span>
                <span className={styles.miniLabel}>STREAK</span>
              </div>
              <div className={styles.miniValRow}>
                <span className={styles.miniValue}>{streak}</span>
                <span className={styles.miniUnit}>{streak === 1 ? 'day' : 'days'}</span>
              </div>
            </div>
            <div
              className={`${styles.miniTile} ${styles.eloMini}`}
              data-testid={`shelf-elo-${skill.id}`}
            >
              <div className={styles.miniTop}>
                <span className={styles.miniIconBadge} aria-hidden="true">
                  <MiniTrophy />
                </span>
                <span className={styles.miniLabel}>ELO</span>
              </div>
              <div className={styles.miniValRow}>
                <span className={styles.miniValue}>{ratingNum}</span>
                <span className={styles.miniUnit}>{rankText}</span>
                {cardElo?.delta ? (
                  <span
                    className={styles.miniDelta}
                    data-up={cardElo.up ? 'true' : 'false'}
                    data-testid={`shelf-elo-delta-${skill.id}`}
                  >
                    {cardElo.delta}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <div className={styles.statusSlot}>
            {cardNote ? (
              <p className={cardIsError ? `${styles.noteRow} ${styles.noteError}` : styles.noteRow}>
                {cardNote}
              </p>
            ) : null}
          </div>

          <Button
            type="button"
            variant="secondary"
            size="md"
            full
            className={styles.cardCta}
            data-testid={isFront ? 'today-log-cta' : `today-skill-cta-${skill.id}`}
            disabled={Boolean(cardCta.disabled)}
            onClick={cardCta.run}
          >
            {cardCta.label}
          </Button>
        </div>
        <span className={styles.cardInnerLine} aria-hidden="true" />
      </article>
    );
  };

  return (
    <div className={styles.screen}>
      <div className={styles.doodles} aria-hidden="true">
        <LeafSprig className={styles.doodleLeaf} />
        <Star4 className={styles.doodleStarOne} />
        <Rosette className={styles.doodleRosette} />
        <Star4 className={styles.doodleStarTwo} />
      </div>

      <div className={styles.column}>
        <header className={styles.top}>
          <div className={styles.topLeft}>
            <Wordmark tone="ink" className={styles.topWordmark} />
            <p className={styles.dayLine}>
              Hi {firstName}, Day {today.seasonDay} of 5, {formatProofDate(today.proofDate)}
            </p>
          </div>
          <div className={styles.avatarWrap} role="img" aria-label={avatarLabel}>
            <Medallion initial={initial} color={profile.avatarColor} size="lg" motif={motif} />
          </div>
        </header>

        {showBanner ? (
          <aside className={styles.banner} aria-label="Practice reminder">
            <span className={styles.bannerStar} aria-hidden="true">
              <svg viewBox="0 0 24 24" width="18" height="18" focusable="false">
                <path
                  d="M12 2l2.6 7.4L22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z"
                  fill="#FBF1DE"
                  stroke="#1B1A2F"
                  strokeWidth="2.2"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <p className={styles.bannerLine}>
              <strong>Time to practise.</strong> Today&apos;s {EVENT_LABEL[today.event]} is waiting.
            </p>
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

        <div className={styles.dashboard}>
          <div className={styles.primaryCol}>
            {/* ----- Skill deck + painted front card ----- */}
            <section
              className={styles.shelfSection}
              aria-labelledby={shelfHeadingId}
              aria-busy={selecting}
              data-testid="today-shelf"
            >
              <div className={styles.shelfHead}>
                <h2 id={shelfHeadingId} className={styles.shelfTitle}>
                  Your shelf
                </h2>
                <div className={styles.shelfHeadLinks}>
                  <button
                    type="button"
                    className={styles.addSkillLink}
                    data-testid="shelf-add-skill"
                    onClick={addSkill}
                  >
                    <span aria-hidden="true">+</span> <span>Add skill</span>
                  </button>
                  <Link href={PAGES.skill} className={styles.sectionLink}>
                    Open tracker
                  </Link>
                </div>
              </div>
              <div className={styles.deckWrap}>
                <PlayingCardDeck
                  data={skillList}
                  keyExtractor={deckKeyExtractor}
                  activeIndex={deckIndex}
                  onIndexChange={handleDeckIndexChange}
                  resetKey={deckResetKey}
                  ariaLabel="Your shelf"
                  prevLabel="Previous skill"
                  nextLabel="Next skill"
                  testId="today-skill-deck"
                  cardTestIdPrefix="today-skill-card"
                  renderCard={(skill, _index, { isFront }) => renderSkillCard(skill, isFront)}
                />
              </div>
              {selecting ? (
                <p className={styles.shelfBusy} role="status">
                  Saving your pick…
                </p>
              ) : selectError && skillList.length === 0 ? (
                <p className={styles.shelfError} role="status">
                  {selectError}
                </p>
              ) : null}
            </section>

            {/* ----- Rich context for the selected skill ----- */}
            <section
              className={styles.actionCard}
              aria-labelledby={actionHeadingId}
              data-testid="today-hero"
            >
              <h2 id={actionHeadingId} className={styles.srOnly}>
                Today&apos;s practice
              </h2>
              <div className={styles.actionTop}>
                <span className={styles.eventPlate}>{EVENT_LABEL[today.event]}</span>
                <span className={styles.streakStat}>
                  <span className={styles.statFlame} aria-hidden="true">
                    <svg viewBox="0 0 32 36" width="13" height="15" focusable="false">
                      <path
                        d="M16 2 C19 9 28 13 28 22 C28 30 22.5 34 16 34 C9.5 34 4 30 4 22 C4 16 8.5 11.5 11 8 C11 12 13 13.5 14 13.5 C12 9 14 5 16 2 Z"
                        fill="#E4472B"
                        stroke="#1B1A2F"
                        strokeWidth="2.4"
                        strokeLinejoin="round"
                      />
                      <path
                        d="M16 12 C19 16 23 18.5 23 23.5 C23 28 20 31 16 31 C12 31 9 28 9 23.5 C9 18.5 13 16 16 12 Z"
                        fill="#FFC64B"
                      />
                    </svg>
                  </span>
                  <span className={styles.streakText}>
                    <strong className={styles.streakNum}>{streak}</strong>{' '}
                    {streak === 1 ? 'day' : 'days'} streak
                  </span>
                </span>
              </div>

              <p className={styles.actionPrompt}>{EVENT_CHAT_PROMPT[today.event]}</p>
              <p className={styles.actionFocus}>{selectedFocus}</p>

              <div className={styles.seasonRow}>
                <span className={styles.seasonPips} role="img" aria-label={seasonAria}>
                  {seasonPips.map((pip) => (
                    <span
                      key={pip.day}
                      className={`${styles.pip} ${pipClass(pip.status)}`}
                      style={pip.status === 'today' ? { background: visual.bg } : undefined}
                    />
                  ))}
                </span>
                <span className={styles.seasonText}>
                  Day {today.seasonDay} of {seasonTotal}
                </span>
              </div>

              {otherProofNote ? <p className={styles.actionNote}>{otherProofNote}</p> : null}

              <div className={styles.cta}>{ctaBlock}</div>
            </section>

            {/* ----- Crew teaser: shared update deck ----- */}
            {hasCrewBlock && crewState && crewSelection ? (
              <section
                className={styles.crewBlock}
                aria-labelledby={crewHeadingId}
                data-testid="today-crew"
              >
                <div className={styles.crewHead}>
                  <div className={styles.crewTitleRow}>
                    <CrewInlineIcon />
                    <h2 id={crewHeadingId} className={styles.crewTitle}>
                      Crew
                    </h2>
                  </div>
                  <Link href={PAGES.crew} className={styles.sectionLink} aria-label="Open Crew">
                    Open Crew
                  </Link>
                </div>
                {crewActions.actionError ? (
                  <p className={styles.crewError} role="alert">
                    {crewActions.actionError}
                  </p>
                ) : null}
                <CrewUpdateDeck
                  items={crewSolo ? [] : crewSelection.items}
                  solo={crewSolo}
                  preview={preview}
                  testId="today-crew-updates"
                  cardTestIdPrefix="today-crew-update"
                  actionTestIdPrefix="today-crew-update"
                  onCardPress={setStoryMemberId}
                  actionsFor={() => crewHandlers}
                  className={styles.crewDeck}
                />
              </section>
            ) : null}
          </div>

          <aside className={styles.rail}>
            <OllieDailyBrief
              displayName={profile.displayName}
              today={today}
              skillName={selected.name}
              preview={preview}
            />

            <div className={styles.activitiesSlot}>
              <TodayActivities
                proofDate={today.proofDate}
                preview={preview}
                previewActivities={previewActivities}
              />
            </div>

            <section className={styles.recent} aria-labelledby={recentHeadingId} data-testid="today-recent">
              <div className={styles.recentHead}>
                <h2 id={recentHeadingId} className={styles.sectionTitle}>
                  Recent practice
                </h2>
                <Link href={PAGES.skill} className={styles.sectionLink}>
                  See all
                </Link>
              </div>
              {recent.length > 0 ? (
                <ul className={styles.sessionList}>
                  {recent.map((session, index) => {
                    const title = session.note?.trim() || EVENT_LABEL[session.event] || 'Practice';
                    const when = formatProofDate(session.proofDate);
                    const eventLabel = EVENT_LABEL[session.event] || 'Practice';
                    const metaParts = session.note?.trim()
                      ? [when, `${session.minutes} min`, eventLabel]
                      : [when, `${session.minutes} min`];
                    const meta = metaParts.join(', ');
                    const statusLabel = recentStatusText(session);
                    const canLink = Boolean(session.proofId) && session.status !== 'practice';
                    const rowBody = (
                      <>
                        <span className={styles.sessionThumb} style={{ background: visual.soft }}>
                          {session.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img className={styles.sessionImg} src={session.photoUrl} alt="" loading="lazy" />
                          ) : (
                            <SkillGlyph icon={icon} className={styles.sessionGlyph} />
                          )}
                        </span>
                        <span className={styles.sessionBody}>
                          <span className={styles.sessionTitle}>{title}</span>
                          <span className={styles.sessionMeta}>
                            {metaParts.map((part, partIndex) => (
                              <span key={partIndex} className={styles.sessionMetaPart}>
                                {part}
                                {partIndex < metaParts.length - 1 ? ',' : ''}
                              </span>
                            ))}
                          </span>
                        </span>
                        <span className={styles.sessionStatus}>{statusLabel}</span>
                      </>
                    );
                    return (
                      <li
                        key={`${session.proofDate}-${session.proofId ?? 'practice'}-${index}`}
                        className={styles.sessionItem}
                        data-testid={`today-session-${index}`}
                      >
                        {canLink && session.proofId ? (
                          <Link
                            href={PAGES.receipt(session.proofId)}
                            className={styles.sessionRow}
                            aria-label={`${title}. ${meta}. ${statusLabel}. Open card`}
                          >
                            {rowBody}
                          </Link>
                        ) : (
                          <div className={styles.sessionRow}>{rowBody}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.emptyNote}>Your first log will show up here.</p>
              )}
            </section>

            <div className={styles.extras}>
              <section className={styles.cueBlock} aria-labelledby={cueHeadingId}>
                <div className={styles.cueHead}>
                  <h2 id={cueHeadingId} className={styles.sectionTitle}>
                    Your cue
                  </h2>
                  <Link href={PAGES.settings} className={styles.sectionLink}>
                    Change
                  </Link>
                </div>
                <p className={styles.cueText}>{cueText}</p>
              </section>

              <section className={styles.planBlock} aria-labelledby={planHeadingId}>
                <div className={styles.planCard}>
                  <h2 id={planHeadingId} className={styles.planTitle}>
                    Your 2-minute version
                  </h2>
                  <p className={styles.planMinutes}>{twoMin.minutes} minutes</p>
                  <p className={styles.planBody}>{twoMin.action}</p>
                </div>
                <p className={styles.reminderRow}>
                  <span>Reminder at {formatPreferredTime(reminderTime)}</span>
                  <a href={API.remindersIcs} download className={styles.textLink}>
                    Download .ics
                  </a>
                </p>
              </section>
            </div>
          </aside>
        </div>
      </div>

      <Dock active="today" />

      <LogPracticeSheet
        open={sheet !== null}
        today={today}
        skills={skillList}
        selectedSkillId={sheetSkillId ?? selected.id}
        defaultMode={sheet ?? 'normal'}
        preview={preview}
        onClose={closeSheet}
      />

      <CrewPersonSheet
        member={storyMember}
        status={storyStatus}
        entry={storyEntry}
        handlers={crewHandlers}
        preview={preview}
        onClose={closeStory}
      />

      <FlagReasonDialog
        open={crewActions.flagTarget !== null}
        busy={crewActions.witnessBusyId !== null}
        onCancel={crewActions.cancelFlag}
        onPick={crewActions.confirmFlag}
      />
    </div>
  );
}
