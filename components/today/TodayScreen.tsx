'use client';

import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  API,
  EVENT_CHAT_PROMPT,
  EVENT_LABEL,
  PAGES,
  SEASON_LENGTH_DAYS,
  type Profile,
  type ProofGrid,
  type ProofMode,
  type SkillSummary,
  type TodayRecentSession,
  type TodayState,
} from '@/lib/contracts';
import { useOllieChat } from '@/components/ollie/OllieChatProvider';
import { Medallion } from '@/components/brand/Medallion';
import { LeafSprig, Rosette, Star4 } from '@/components/brand/Motifs';
import { Wordmark } from '@/components/brand/Wordmark';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Dock } from '@/components/ui/Dock';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { skillTheme } from '@/components/skills/skillTheme';
import { LogPracticeSheet, type LogPracticeMode } from '@/components/checkin/LogPracticeSheet';
import { ensureSkills } from '@/components/skill/synthesizeSkill';
import {
  DAY_INITIAL,
  DAY_SHORT,
  formatPreferredTime,
  formatProofDate,
  normalizeWeekMinutes,
  weekdayForWeekIndex,
} from '@/components/skill/overviewFallback';
import { SeasonTrail } from './SeasonTrail';
import styles from './TodayScreen.module.css';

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

interface ProofTrendInfo {
  score: number | null;
  text: string;
  /** 'trend' rows render as score + arrow phrase; 'label' rows render as "Latest proof 5.0/10". */
  kind: 'trend' | 'label' | 'none';
  direction: 'up' | 'down' | 'flat';
}

/** Latest proof score + change from the previous scored session, from recentSessions (newest first). */
function proofTrendFor(
  today: TodayState,
  selected: SkillSummary,
  recent: TodayRecentSession[],
): ProofTrendInfo {
  const sameSkill = !today.skillId || today.skillId === selected.id;
  const scored = sameSkill
    ? recent.filter(
        (s): s is TodayRecentSession & { proofScore: number } =>
          s.status === 'scored' && typeof s.proofScore === 'number' && Number.isFinite(s.proofScore),
      )
    : [];
  const latest = scored[0];
  const previous = scored[1];

  if (latest) {
    const score = latest.proofScore;
    if (previous) {
      const diff = score - previous.proofScore;
      if (Math.abs(diff) < 0.05) {
        return { score, text: 'same as last time', kind: 'trend', direction: 'flat' };
      }
      return {
        score,
        text: `${diff > 0 ? '\u2191' : '\u2193'} ${Math.abs(diff).toFixed(1)} from last time`,
        kind: 'trend',
        direction: diff > 0 ? 'up' : 'down',
      };
    }
    const last = selected.lastProofScore;
    const isFirst =
      selected.totalProofs <= 1 && (last == null || Math.abs(last - score) < 0.05);
    return {
      score,
      text: isFirst ? 'First scored proof' : 'Latest proof',
      kind: 'label',
      direction: 'flat',
    };
  }

  const last = selected.lastProofScore;
  if (typeof last === 'number' && Number.isFinite(last)) {
    return { score: last, text: 'Last proof', kind: 'label', direction: 'flat' };
  }
  return { score: null, text: 'No proof yet', kind: 'none', direction: 'flat' };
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

const PROOF_TILES: ReadonlyArray<{ key: keyof ProofGrid; label: string }> = [
  { key: 'showUp', label: 'Show up' },
  { key: 'evidence', label: 'Evidence' },
  { key: 'explain', label: 'Explain' },
  { key: 'struggle', label: 'Struggle' },
  { key: 'growth', label: 'Growth' },
];

const WEEK_RING_RADIUS = 26;
const WEEK_RING_CIRC = 2 * Math.PI * WEEK_RING_RADIUS;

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
}

/**
 * Today — personalised tracker on the warm paper field.
 * Painted skill shelf, the selected skill's weekly tracker card, today's nudge,
 * one filled CTA driven by `today.cta`, Season Trail and recent practice.
 */
export function TodayScreen({ profile, today, skills, preview = false }: TodayScreenProps) {
  const router = useRouter();
  const { openChat } = useOllieChat();
  const uid = useId();
  const shelfHeadingId = `${uid}-shelf`;
  const heroHeadingId = `${uid}-hero`;
  const nudgeHeadingId = `${uid}-nudge`;
  const recentHeadingId = `${uid}-recent`;
  const cueHeadingId = `${uid}-cue`;
  const planHeadingId = `${uid}-plan`;

  const skillList = useMemo(() => ensureSkills(skills, today), [skills, today]);

  const [selectedId, setSelectedId] = useState<string>(() => pickInitialSkillId(skillList, today));
  const [selecting, setSelecting] = useState(false);
  const [selectError, setSelectError] = useState<string | null>(null);
  const selectSeq = useRef(0);

  const [sheet, setSheet] = useState<LogPracticeMode | null>(null);
  const [reminderDismissed, setReminderDismissed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [retryMsg, setRetryMsg] = useState<string | null>(null);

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

  /* ----- Weekly minutes strip (index 6 = today) ----- */
  const rawWeek = normalizeWeekMinutes(selected.weekMinutes);
  const minutesTodayFallback = selected.id === today.skillId ? Math.max(0, today.minutesToday ?? 0) : 0;
  const week = rawWeek.some((value) => value > 0)
    ? rawWeek
    : minutesTodayFallback > 0
      ? [0, 0, 0, 0, 0, 0, minutesTodayFallback]
      : rawWeek;
  const maxWeek = Math.max(...week, 1);

  /* ----- Weekly ring (real numbers, clamped fill) ----- */
  const weekMinutes = safeMinutes(selected.minutesThisWeek);
  const weeklyTarget = safeMinutes(selected.weeklyTargetMinutes);
  const rawPct = weeklyTarget > 0 ? (weekMinutes / weeklyTarget) * 100 : 0;
  const ringFillPct = Math.max(0, Math.min(100, rawPct));
  const ringOffset = WEEK_RING_CIRC * (1 - ringFillPct / 100);
  const pctLabel = weeklyTarget > 0 ? `${Math.round(rawPct)}%` : null;
  const ringAria =
    weeklyTarget > 0
      ? `${weekMinutes} of ${weeklyTarget} minutes this week, ${Math.round(rawPct)} percent of the weekly target`
      : `${weekMinutes} minutes this week`;
  const ringStyle = {
    strokeDasharray: WEEK_RING_CIRC,
    strokeDashoffset: ringOffset,
    '--ring-full': `${WEEK_RING_CIRC}`,
    '--ring-offset': `${ringOffset}`,
  } as CSSProperties;

  /* ----- Streak + season pips + proof trend + Proof 5 gems ----- */
  const seasonPips =
    seasonDays.length > 0
      ? seasonDays.map((day) => ({ day: day.day as number, status: day.status as string }))
      : Array.from({ length: SEASON_LENGTH_DAYS }, (_, i) => ({
          day: i + 1,
          status: i + 1 === today.seasonDay ? 'today' : i + 1 < today.seasonDay ? 'done' : 'upcoming',
        }));
  const seasonTotal = seasonDays.length > 0 ? seasonDays.length : SEASON_LENGTH_DAYS;
  const trend = proofTrendFor(today, selected, recentSessionsFor(today));
  const proofGrid = today.proof?.grid ?? null;
  const gemsBelongToSelected = !today.dayProofSkillName || today.dayProofSkillName === selected.name;
  const showGems = Boolean(proofGrid) && gemsBelongToSelected;
  const gemsAria = proofGrid
    ? `Proof 5 today: ${PROOF_TILES.map((tile) => `${tile.label} ${proofGrid[tile.key]} of 2`).join(', ')}`
    : '';

  const otherProofNote =
    today.proofAlreadySubmitted && today.dayProofSkillName && today.dayProofSkillName !== selected.name
      ? `Today's ranked proof is in for ${today.dayProofSkillName}. Anything you log here counts as extra practice.`
      : null;

  const recent = recentSessionsFor(today);

  const openSheet = (mode: LogPracticeMode) => {
    setSheet(mode);
  };
  const closeSheet = () => setSheet(null);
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
          data?.error?.message || "We couldn't save that switch just now. You can still look around.",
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
      setRetryMsg(data?.error?.message ?? 'Ollie could not retry just now. Please try again.');
    } catch {
      setRetryMsg('Could not reach Elo. Check your connection and try again.');
    }
    setRetrying(false);
  }

  /* ----- CTA building blocks (one filled primary per view) ----- */
  const primaryAction = (label: string, action: { href?: string; onClick?: () => void }): ReactNode => {
    const testId = label.toLowerCase().startsWith('log') ? 'today-log-cta' : 'today-primary-cta';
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
  /* Read as string so a server that still sends a legacy alias ('continue_proof') is handled too. */
  const cta: string = today.cta;

  switch (cta) {
    case 'start':
      ctaBlock = (
        <>
          {primaryAction('Log what you did', { onClick: logMore })}
          {talkButton()}
          {rescueLink}
        </>
      );
      break;

    case 'rest':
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
      ctaBlock = (
        <>
          {primaryAction('Continue your proof', { href: recordHref(today, preview, 'full') })}
          {secondaryAction('Log more practice', logMore)}
          {talkButton()}
        </>
      );
      break;

    case 'awaiting_answer':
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
      ctaBlock = null;
  }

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
            <Wordmark tone="ink" />
            <p className={styles.dayLine}>
              Hi {firstName}, Day {today.seasonDay} of 5, {formatProofDate(today.proofDate)}
            </p>
          </div>
          <div className={styles.avatarWrap} role="img" aria-label={avatarLabel}>
            <Medallion initial={initial} color={profile.avatarColor} size="lg" motif={motif} />
            {streak > 0 ? <FlameBadge streak={streak} /> : null}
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

        <main className={styles.main}>
          {/* ----- Skill shelf strip ----- */}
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
              <Link href={PAGES.skill} className={styles.sectionLink}>
                Open tracker
              </Link>
            </div>
            <div className={styles.shelfStrip} role="list">
              {skillList.map((skill) => {
                const cardVisual = skillTheme(skill.themeKey);
                const isCurrent = skill.id === selected.id;
                const cardIcon = skill.icon ?? 'custom';
                return (
                  <div className={styles.shelfCell} role="listitem" key={skill.id}>
                    <button
                      type="button"
                      className={styles.shelfCard}
                      style={{ background: cardVisual.bg, color: cardVisual.ink }}
                      aria-current={isCurrent ? 'true' : undefined}
                      aria-label={`${skill.name}, ${skill.minutesThisWeek} of ${skill.weeklyTargetMinutes} minutes this week`}
                      data-testid={`shelf-skill-${skill.id}`}
                      onClick={() => {
                        void selectSkill(skill.id);
                      }}
                    >
                      {isCurrent ? (
                        <span className={styles.shelfTag} aria-hidden="true">
                          On Today
                        </span>
                      ) : null}
                      <span className={styles.shelfGlyph} aria-hidden="true">
                        <SkillGlyph icon={cardIcon} />
                      </span>
                      <span className={styles.shelfName}>{skill.name}</span>
                      <span className={styles.shelfMinutes}>{skill.minutesThisWeek} min this week</span>
                    </button>
                  </div>
                );
              })}
              <div className={styles.shelfCell} role="listitem">
                <button
                  type="button"
                  className={styles.addCard}
                  data-testid="shelf-add-skill"
                  onClick={addSkill}
                >
                  <span className={styles.addPlus} aria-hidden="true">
                    +
                  </span>
                  <span className={styles.addLabel}>Add skill</span>
                </button>
              </div>
            </div>
            {selecting ? (
              <p className={styles.shelfBusy} role="status">
                Saving your pick…
              </p>
            ) : selectError ? (
              <p className={styles.shelfError} role="status">
                {selectError}
              </p>
            ) : null}
          </section>

          {/* ----- Selected skill tracker card ----- */}
          <section
            className={styles.heroCard}
            style={{ background: visual.bg, color: visual.ink }}
            aria-labelledby={heroHeadingId}
            data-testid="today-hero"
          >
            <div className={styles.heroTop}>
              <div className={styles.heroTitles}>
                <p className={styles.heroKicker}>Today&apos;s skill</p>
                <div className={styles.heroNameRow}>
                  <span className={styles.heroGlyph} aria-hidden="true">
                    <SkillGlyph icon={icon} />
                  </span>
                  <h2 id={heroHeadingId} className={styles.heroName}>
                    {selected.name}
                  </h2>
                </div>
                <p className={styles.heroFocus}>
                  {selected.focusMilestone || today.focusMilestone || 'Pick a focus from your ladder.'}
                </p>
              </div>

              <div className={styles.ringWrap}>
                <svg className={styles.ringSvg} viewBox="0 0 72 72" aria-hidden="true" focusable="false">
                  <circle className={styles.ringTrack} cx="36" cy="36" r={WEEK_RING_RADIUS} />
                  <circle
                    className={styles.ringFill}
                    cx="36"
                    cy="36"
                    r={WEEK_RING_RADIUS}
                    style={ringStyle}
                  />
                </svg>
                <div className={styles.ringCenter} role="img" aria-label={ringAria}>
                  <span className={styles.ringNum}>{weekMinutes}</span>
                  <span className={styles.ringOf}>
                    {weeklyTarget > 0 ? `of ${weeklyTarget} min` : 'min this week'}
                  </span>
                  {pctLabel ? <span className={styles.ringPct}>{pctLabel}</span> : null}
                </div>
              </div>
            </div>

            <div className={styles.heroStats}>
              <div className={styles.weekBars} role="group" aria-label="Minutes over the last seven days">
                {week.map((minutes, index) => {
                  const weekday = weekdayForWeekIndex(today.proofDate, index);
                  const height = minutes > 0 ? Math.max(10, Math.round((minutes / maxWeek) * 100)) : 0;
                  const isToday = index === 6;
                  return (
                    <span key={index} className={`${styles.weekCol} ${isToday ? styles.weekColToday : ''}`}>
                      <span className={styles.weekTrack}>
                        <span
                          className={`${styles.weekFill} ${isToday ? styles.weekFillToday : ''}`}
                          style={{ height: `${height}%`, animationDelay: `${60 + index * 45}ms` }}
                          role="img"
                          aria-label={`${index === 6 ? 'Today, ' : ''}${DAY_SHORT[weekday]}, ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`}
                        />
                      </span>
                      <span
                        className={`${styles.weekDay} ${isToday ? styles.weekDayToday : ''}`}
                        aria-hidden="true"
                      >
                        {DAY_INITIAL[weekday]}
                      </span>
                    </span>
                  );
                })}
              </div>

              <div className={styles.statCol}>
                <div className={styles.statRow}>
                  <span
                    className={styles.seasonPips}
                    role="img"
                    aria-label={`Season: ${seasonPips
                      .map((pip) => (PIP_LABEL[pip.status] ?? PIP_LABEL.upcoming)(pip.day))
                      .join(', ')}`}
                  >
                    {seasonPips.map((pip) => (
                      <span
                        key={pip.day}
                        className={`${styles.pip} ${pipClass(pip.status)}`}
                        style={pip.status === 'today' ? { background: visual.accent } : undefined}
                      />
                    ))}
                  </span>
                  <span className={styles.statText}>
                    Day {today.seasonDay} of {seasonTotal}
                  </span>
                </div>

                <div className={styles.statRow}>
                  <span className={styles.statFlame} aria-hidden="true">
                    <svg viewBox="0 0 32 36" width="12" height="14" focusable="false">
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
                  <span className={styles.statText}>
                    <strong className={styles.statNum}>{streak}</strong> {streak === 1 ? 'day' : 'days'} streak
                  </span>
                </div>

                <div className={styles.statRow}>
                  {trend.score != null && trend.kind === 'trend' ? (
                    <span
                      className={`${styles.trend} ${trend.direction === 'down' ? styles.trendDown : ''}`}
                    >
                      <strong className={styles.statNum}>{trend.score.toFixed(1)}</strong>
                      <span className={styles.statOf}>/10</span> {trend.text}
                    </span>
                  ) : trend.score != null ? (
                    <span className={styles.trend}>
                      {trend.text} <strong className={styles.statNum}>{trend.score.toFixed(1)}</strong>
                      <span className={styles.statOf}>/10</span>
                    </span>
                  ) : (
                    <span className={styles.trend}>{trend.text}</span>
                  )}
                </div>

                {showGems && proofGrid ? (
                  <div className={styles.statRow}>
                    <span className={styles.gems} role="img" aria-label={gemsAria}>
                      {PROOF_TILES.map((tile) => {
                        const value = proofGrid[tile.key];
                        return (
                          <svg
                            key={tile.key}
                            className={`${styles.gem} ${value >= 2 ? styles.gemFull : value === 1 ? styles.gemHalf : ''}`}
                            viewBox="0 0 12 12"
                            width="10"
                            height="10"
                            aria-hidden="true"
                            focusable="false"
                          >
                            <path
                              d="M6 1 L11 6 L6 11 L1 6 Z"
                              fill={value >= 2 ? 'currentColor' : value === 1 ? visual.accent : 'none'}
                              stroke="currentColor"
                              strokeWidth="1.5"
                              strokeLinejoin="round"
                            />
                          </svg>
                        );
                      })}
                    </span>
                    <span className={styles.gemsLabel}>Proof 5 today</span>
                  </div>
                ) : null}
              </div>
            </div>

            {otherProofNote ? <p className={styles.heroNote}>{otherProofNote}</p> : null}
          </section>

          {/* ----- Today's nudge ----- */}
          <section className={styles.nudge} aria-labelledby={nudgeHeadingId}>
            <div className={styles.nudgeHead}>
              <h2 id={nudgeHeadingId} className={styles.nudgeTitle}>
                Today
              </h2>
              <span className={styles.eventPlate}>{EVENT_LABEL[today.event]}</span>
            </div>
            <p className={styles.nudgePrompt}>{EVENT_CHAT_PROMPT[today.event]}</p>
          </section>

          {/* ----- CTA ----- */}
          <div className={styles.cta}>{ctaBlock}</div>

          {/* ----- Season Trail ----- */}
          <SeasonTrail days={seasonDays} seasonDay={today.seasonDay} tone="ink" />

          {/* ----- Recent practice ----- */}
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
              <>
                <div
                  className={styles.photoStrip}
                  role="list"
                  aria-label="Recent practice photos"
                  data-testid="today-photo-strip"
                >
                  {recent.map((session, index) => {
                    const title = session.note?.trim() || EVENT_LABEL[session.event] || 'Practice';
                    const statusLabel = recentStatusText(session);
                    const canLink = Boolean(session.proofId) && session.status !== 'practice';
                    const photoInner = (
                      <>
                        <span className={styles.photoFrame} style={{ background: visual.soft }}>
                          {session.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              className={styles.photoImg}
                              src={session.photoUrl}
                              alt=""
                              loading="lazy"
                            />
                          ) : (
                            <SkillGlyph icon={icon} className={styles.photoGlyph} />
                          )}
                          <span className={styles.photoScore}>
                            {session.proofScore != null && session.status === 'scored'
                              ? `${session.proofScore.toFixed(1)}/10`
                              : statusLabel}
                          </span>
                        </span>
                        <span className={styles.photoTitle}>{title}</span>
                        <span className={styles.photoMeta}>
                          {formatProofDate(session.proofDate)}, {session.minutes} min
                        </span>
                      </>
                    );
                    return (
                      <div
                        className={styles.photoCell}
                        role="listitem"
                        key={`photo-${session.proofDate}-${session.proofId ?? 'practice'}-${index}`}
                      >
                        {canLink && session.proofId ? (
                          <Link
                            href={PAGES.receipt(session.proofId)}
                            className={styles.photoCard}
                            aria-label={`${title}. ${formatProofDate(session.proofDate)}, ${session.minutes} min, ${statusLabel}. Open card`}
                          >
                            {photoInner}
                          </Link>
                        ) : (
                          <div className={styles.photoCard}>{photoInner}</div>
                        )}
                      </div>
                    );
                  })}
                </div>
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
              </>
            ) : (
              <p className={styles.emptyNote}>Your first log will show up here.</p>
            )}
          </section>

          {/* ----- Cue + 2-minute plan + reminder ----- */}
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
              <p className={styles.cueText}>{today.plan.ifThenText}</p>
            </section>

            <section className={styles.planBlock} aria-labelledby={planHeadingId}>
              <div className={styles.planCard}>
                <h2 id={planHeadingId} className={styles.planTitle}>
                  Your 2-minute version
                </h2>
                <p className={styles.planMinutes}>{today.twoMinPlan.minutes} minutes</p>
                <p className={styles.planBody}>{today.twoMinPlan.action}</p>
              </div>
              <p className={styles.reminderRow}>
                <span>Reminder at {formatPreferredTime(today.plan.preferredTime)}</span>
                <a href={API.remindersIcs} download className={styles.textLink}>
                  Download .ics
                </a>
              </p>
            </section>
          </div>
        </main>
      </div>

      <Dock active="today" />

      <LogPracticeSheet
        open={sheet !== null}
        today={today}
        skills={skillList}
        selectedSkillId={selected.id}
        defaultMode={sheet ?? 'normal'}
        preview={preview}
        onClose={closeSheet}
      />
    </div>
  );
}
