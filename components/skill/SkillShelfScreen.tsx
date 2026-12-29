'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  API,
  EVENT_LABEL,
  PAGES,
  type CrewReadingResponse,
  type GlobalLeaderboardResponse,
  type HabitPlan,
  type NotebookStatus,
  type PracticeLogEntry,
  type PracticeLogStatus,
  type Profile,
  type SkillOverviewResponse,
  type SkillStats,
  type SkillSummary,
  type TodayState,
} from '@/lib/contracts';
import { useOllieChat } from '@/components/ollie/OllieChatProvider';
import { useProfileLanguage } from '@/lib/i18n/LanguageProvider';
import { LeafSprig, Rosette, Star4 } from '@/components/brand/Motifs';
import { Wordmark } from '@/components/brand/Wordmark';
import { BackButton } from '@/components/ui/BackButton';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Dock } from '@/components/ui/Dock';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { skillTheme } from '@/components/skills/skillTheme';
import { adaptIfThenText } from '@/components/skills/planIfThen';
import { ReadingSection } from '@/components/reading/ReadingSection';
import { isReadingSkillName, type ReadingOverviewWithPrivacy } from '@/components/reading/readingTypes';
import { rescueLogHref } from '@/components/today/todayLogQuery';
import { ensureSkills } from './synthesizeSkill';
import {
  alignOverviewToSummary,
  DAY_ORDER_MONDAY_FIRST,
  DAY_SHORT,
  formatPreferredTime,
  formatProofDate,
  resolveWeekly,
} from './overviewFallback';
import styles from './SkillShelfScreen.module.css';

function safeNumber(value: number | null | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

const PRACTICE_STATUS_LABEL: Record<PracticeLogStatus, string> = {
  scored: 'Scored',
  needs_witness: 'Waiting for a Crewmate',
  technical_pending: 'Checking',
  missed: 'Missed',
  rest: 'Rest',
  pending: 'Checking',
  rejected: 'Try again',
  void: 'Void',
  logged: 'Practice logged',
};

const NOTEBOOK_STATUS_LABEL: Record<NotebookStatus, string> = {
  learned: 'Learned',
  retained: 'Retained',
  needs_relearning: 'Needs relearning',
};

function practiceStatusText(entry: PracticeLogEntry): string {
  if (entry.dayStatus === 'scored') {
    return entry.proofScore != null ? `${entry.proofScore.toFixed(1)}/10` : 'Scored';
  }
  return PRACTICE_STATUS_LABEL[entry.dayStatus] ?? 'Logged';
}

function notebookStatusText(status: NotebookStatus | string): string {
  const known = NOTEBOOK_STATUS_LABEL[status as NotebookStatus];
  if (known) return known;
  const cleaned = String(status ?? '').replace(/_/g, ' ').trim();
  if (!cleaned) return 'In notebook';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

const SCHEDULE_MINUTES_MIN = 5;
const SCHEDULE_MINUTES_MAX = 120;
const SCHEDULE_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function scheduleTimeOptions(current: string): string[] {
  const out: string[] = [];
  for (let minutes = 6 * 60; minutes <= 21 * 60 + 30; minutes += 30) {
    const hh = String(Math.floor(minutes / 60)).padStart(2, '0');
    const mm = String(minutes % 60).padStart(2, '0');
    out.push(`${hh}:${mm}`);
  }
  if (current && SCHEDULE_TIME_RE.test(current) && !out.includes(current)) {
    out.push(current);
    out.sort();
  }
  return out;
}

function formatEloRating(rating: number): string {
  const rounded = Math.round(rating * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function eloDeltaText(delta: number | null | undefined, proofsRated?: number): string | null {
  if (delta == null || !Number.isFinite(delta)) return null;
  if (proofsRated !== undefined && proofsRated < 1) return null;
  if (delta === 0) return '0';
  return `${delta > 0 ? '+' : ''}${formatEloRating(delta)}`;
}

function formatPlayerCount(value: number): string {
  try {
    return new Intl.NumberFormat('en-IN').format(Math.max(0, Math.round(value)));
  } catch {
    return String(value);
  }
}

function plannedDayCount(daysOfWeek: boolean[] | undefined): number {
  return Array.isArray(daysOfWeek) ? daysOfWeek.filter(Boolean).length : 0;
}

function planDaysLine(daysOfWeek: boolean[] | undefined): string {
  const active = DAY_ORDER_MONDAY_FIRST.filter((index) => daysOfWeek?.[index]);
  if (active.length === 0) return 'No practice days picked';
  if (active.length === 7) return 'Every day';
  return active.map((index) => DAY_SHORT[index]).join(', ');
}

function statItemsFor(stats: SkillStats | null | undefined): Array<{ label: string; value: string }> {
  if (!stats) return [];
  const items: Array<{ label: string; value: string }> = [];
  if (stats.proofQuality != null) {
    items.push({ label: 'Proof quality', value: `${stats.proofQuality.toFixed(1)}/10` });
  }
  if (stats.growthIndex != null) {
    items.push({ label: 'Growth', value: `${Math.round(stats.growthIndex * 100)}%` });
  }
  if (stats.consistency != null) {
    items.push({ label: 'Consistency', value: `${Math.round(stats.consistency * 100)}%` });
  }
  if (typeof stats.proofsFull === 'number' || typeof stats.proofsRescue === 'number') {
    items.push({
      label: 'Proofs',
      value: `${stats.proofsFull ?? 0} full, ${stats.proofsRescue ?? 0} rescue`,
    });
  }
  if (typeof stats.currentStreak === 'number' && stats.currentStreak > 0) {
    items.push({
      label: 'Streak days',
      value: `${stats.currentStreak} ${stats.currentStreak === 1 ? 'day' : 'days'}`,
    });
  }
  return items;
}

export interface SkillShelfScreenProps {
  profile: Profile;
  today: TodayState;
  skills: SkillSummary[];
  preview?: boolean;
  /** Optional `?skill=` deep link from Today's skill card; falls back to the selected skill. */
  initialSkillId?: string | null;
  initialOverview?: SkillOverviewResponse | null;
  /** Dev preview only: sample global ladder data (real UI hides the ladder until the API is live). */
  previewLeaderboard?: GlobalLeaderboardResponse | null;
  /** Dev preview only: Reading fixture for the Reading skill. */
  previewReading?: ReadingOverviewWithPrivacy | null;
  /** Dev preview only: Crew reads fixture for the Reading skill. */
  previewCrewReading?: CrewReadingResponse | null;
}

/**
 * My shelf — painted skill cards plus the selected skill's tracker:
 * this week's bars, numbers, ladder, focus editing, practice log, Notebook
 * and the 2-minute version. Reads the real overview API and falls back to a
 * summary-derived view when the backend has not shipped per-skill overview yet.
 */
export function SkillShelfScreen({
  profile,
  today,
  skills,
  preview = false,
  initialSkillId = null,
  initialOverview = null,
  previewLeaderboard = null,
  previewReading = null,
  previewCrewReading = null,
}: SkillShelfScreenProps) {
  const router = useRouter();
  const { openChat } = useOllieChat();
  useProfileLanguage(profile.ollieLang);
  const uid = useId();

  const normalizedSkills = useMemo(() => ensureSkills(skills, today), [skills, today]);
  const [skillsState, setSkillsState] = useState<SkillSummary[]>(normalizedSkills);

  useEffect(() => {
    setSkillsState(normalizedSkills);
  }, [normalizedSkills]);

  const initialSelectedId =
    (initialSkillId
      ? normalizedSkills.find((skill) => skill.id === initialSkillId)?.id
      : undefined) ??
    normalizedSkills.find((skill) => skill.isSelected)?.id ??
    normalizedSkills.find((skill) => skill.id === today.skillId)?.id ??
    normalizedSkills[0]?.id ??
    '';
  const [selectedId, setSelectedId] = useState(initialSelectedId);

  /* Keep the selection valid when the shelf changes after router.refresh(). */
  useEffect(() => {
    setSelectedId((current) => {
      if (current && skillsState.some((skill) => skill.id === current)) return current;
      return (
        skillsState.find((skill) => skill.isSelected)?.id ??
        skillsState.find((skill) => skill.id === today.skillId)?.id ??
        skillsState[0]?.id ??
        ''
      );
    });
  }, [skillsState, today.skillId]);

  const selectedSummary =
    skillsState.find((skill) => skill.id === selectedId) ??
    skillsState.find((skill) => skill.isSelected) ??
    skillsState[0];

  const [overview, setOverview] = useState<SkillOverviewResponse | null>(() => {
    if (!initialOverview) return null;
    const first =
      normalizedSkills.find((skill) => skill.id === initialSelectedId) ?? normalizedSkills[0];
    return first ? alignOverviewToSummary(initialOverview, first, today) : initialOverview;
  });
  const [loading, setLoading] = useState(!initialOverview);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [savingSelect, setSavingSelect] = useState(false);
  const [selectError, setSelectError] = useState<string | null>(null);
  const selectSeq = useRef(0);

  const [editingPlan, setEditingPlan] = useState(false);
  const [planDays, setPlanDays] = useState<boolean[]>(() => [false, true, true, true, true, true, false]);
  const [planMinutes, setPlanMinutes] = useState(20);
  const [planTime, setPlanTime] = useState('19:30');
  const [planIfThen, setPlanIfThen] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);
  const [planMsg, setPlanMsg] = useState<string | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);

  const [ladderOpen, setLadderOpen] = useState(false);
  const [ladderLoading, setLadderLoading] = useState(false);
  const [ladderError, setLadderError] = useState<string | null>(null);
  const [ladderData, setLadderData] = useState<GlobalLeaderboardResponse | null>(null);
  const [ladderHidden, setLadderHidden] = useState(false);
  const ladderDialogRef = useRef<HTMLDialogElement | null>(null);

  const latestRef = useRef({ skillsState, today });
  latestRef.current = { skillsState, today };

  /* Reset per-skill editing UI when the picked skill changes. */
  useEffect(() => {
    setEditingPlan(false);
    setPlanMsg(null);
    setPlanError(null);
    setLadderOpen(false);
    setLadderData(null);
    setLadderError(null);
    setLadderLoading(false);
    setLadderHidden(false);
  }, [selectedId]);

  /* Open/close the global ladder dialog with the native modal API. */
  useEffect(() => {
    const dialog = ladderDialogRef.current;
    if (!dialog) return;
    if (ladderOpen) {
      if (!dialog.open) {
        try {
          if (typeof dialog.showModal === 'function') dialog.showModal();
          else dialog.setAttribute('open', '');
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      try {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
      } catch {
        dialog.removeAttribute('open');
      }
    }
  }, [ladderOpen]);

  /* Fetch the selected skill's overview (or align the preview fixture). */
  useEffect(() => {
    if (!selectedId) {
      setOverview(null);
      setLoading(false);
      return undefined;
    }

    const latest = latestRef.current;
    const summary =
      latest.skillsState.find((skill) => skill.id === selectedId) ??
      latest.skillsState.find((skill) => skill.isSelected) ??
      latest.skillsState[0];

    if (preview) {
      let next = initialOverview ? alignOverviewToSummary(initialOverview, summary, latest.today) : null;
      /* Keep an edited focus across preview skill switches. */
      if (next && summary?.focusMilestone && next.skill.focusMilestone !== summary.focusMilestone) {
        next = { ...next, skill: { ...next.skill, focusMilestone: summary.focusMilestone } };
      }
      setOverview(next);
      setError(null);
      setLoading(false);
      return undefined;
    }

    /* The server prefetched this skill's overview: show it immediately, no client fetch flash. */
    if (
      initialOverview &&
      reloadKey === 0 &&
      (initialOverview.skill.id === selectedId || initialOverview.skill.id === summary?.id)
    ) {
      setOverview(alignOverviewToSummary(initialOverview, summary, latest.today));
      setError(null);
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const res = await fetch(`${API.skillOverview}?skillId=${encodeURIComponent(selectedId)}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => null)) as
          | (SkillOverviewResponse & { error?: { message?: string } })
          | null;
        if (cancelled) return;
        if (!res.ok || !data || !data.skill) {
          setOverview(null);
          setError(data?.error?.message || "We couldn't open this skill. Try again.");
          setLoading(false);
          return;
        }
        setOverview(alignOverviewToSummary(data, summary, latest.today));
        setError(null);
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setOverview(null);
        setError('Could not reach Elo to open this skill. Check your connection and try again.');
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
    /* latestRef carries the newest shelf/today; only the picked skill drives the fetch. */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, preview, initialOverview, reloadKey]);

  const handleSelect = async (skillId: string) => {
    if (!skillId) return;
    if (skillId === selectedId && !selectError) return;
    setSelectError(null);
    setSelectedId(skillId);
    if (preview) return;

    const seq = selectSeq.current + 1;
    selectSeq.current = seq;
    setSavingSelect(true);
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
          data?.error?.message || "We couldn't save that shelf pick. You can still look around.",
        );
      }
    } catch {
      if (seq === selectSeq.current) {
        setSelectError('Could not reach Elo to save that pick. Check your connection and try again.');
      }
    } finally {
      if (seq === selectSeq.current) setSavingSelect(false);
    }
  };

  const startEditPlan = () => {
    const currentPlan = overview?.plan ?? selectedSummary?.plan ?? today.plan;
    setPlanDays(Array.from({ length: 7 }, (_, index) => Boolean(currentPlan.daysOfWeek?.[index])));
    setPlanMinutes(currentPlan.minutesTarget || 20);
    setPlanTime(currentPlan.preferredTime || '19:30');
    setPlanIfThen(currentPlan.ifThenText || '');
    setPlanError(null);
    setPlanMsg(null);
    setEditingPlan(true);
  };

  const savePlan = async () => {
    if (savingPlan) return;
    const targetId = selectedId;
    const targetName = detail?.skill.name || selectedSummary?.name || 'this skill';
    const dayCount = planDays.filter(Boolean).length;
    if (dayCount < 2) {
      setPlanError('Pick at least 2 practice days for this skill.');
      return;
    }
    if (!Number.isInteger(planMinutes) || planMinutes < SCHEDULE_MINUTES_MIN || planMinutes > SCHEDULE_MINUTES_MAX) {
      setPlanError(`Minutes target must be a whole number from ${SCHEDULE_MINUTES_MIN} to ${SCHEDULE_MINUTES_MAX}.`);
      return;
    }
    if (!SCHEDULE_TIME_RE.test(planTime)) {
      setPlanError('Pick a preferred time for this skill.');
      return;
    }
    const rawIfThen = planIfThen.trim();
    if (rawIfThen.length < 1 || rawIfThen.length > 200) {
      setPlanError('Write a short if-then sentence (1 to 200 characters).');
      return;
    }
    const ifThen = adaptIfThenText(rawIfThen, {
      minutesTarget: planMinutes,
      preferredTime: planTime,
    });
    setPlanIfThen(ifThen);

    const applyLocally = (next: Partial<HabitPlan>) => {
      setOverview((prev) =>
        prev ? { ...prev, plan: { ...prev.plan, ...next } } : prev,
      );
      setSkillsState((prev) =>
        prev.map((skill) =>
          skill.id === targetId ? { ...skill, plan: { ...skill.plan, ...next } } : skill,
        ),
      );
    };

    setPlanError(null);
    setPlanMsg(null);

    if (preview) {
      applyLocally({
        daysOfWeek: [...planDays],
        minutesTarget: planMinutes,
        preferredTime: planTime,
        ifThenText: ifThen,
      });
      setEditingPlan(false);
      setPlanMsg(`Schedule saved for ${targetName}.`);
      return;
    }

    setSavingPlan(true);
    try {
      const res = await fetch(API.plan, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillId: targetId,
          daysOfWeek: planDays,
          minutesTarget: planMinutes,
          preferredTime: planTime,
          ifThenText: ifThen,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { plan?: HabitPlan; effectiveFrom?: string; error?: { message?: string } }
        | null;
      if (!res.ok || !data?.plan) {
        setPlanError(data?.error?.message || "We couldn't save that schedule. Try again.");
        setSavingPlan(false);
        return;
      }
      applyLocally(data.plan);
      setEditingPlan(false);
      setPlanMsg(
        `Schedule saved for ${targetName}. Applies from ${data.effectiveFrom ?? 'the next Proof Day'}.`,
      );
      setSavingPlan(false);
      router.refresh();
    } catch {
      setPlanError('Could not reach Elo to save that schedule. Check your connection and try again.');
      setSavingPlan(false);
    }
  };

  const openLadder = async () => {
    const name = detail?.skill.name || selectedSummary?.name || '';
    if (!name) return;
    setLadderError(null);
    setLadderData(null);
    if (preview) {
      if (!previewLeaderboard) return;
      setLadderData({ ...previewLeaderboard, skillName: name });
      setLadderOpen(true);
      return;
    }
    setLadderOpen(true);
    setLadderLoading(true);
    try {
      const res = await fetch(
        `${API.leaderboard}?skill=${encodeURIComponent(name)}&limit=50`,
        { credentials: 'same-origin', cache: 'no-store' },
      );
      if (res.status === 404) {
        /* API not live yet: hide the global ladder entirely rather than faking it. */
        setLadderOpen(false);
        setLadderLoading(false);
        setLadderHidden(true);
        return;
      }
      const data = (await res.json().catch(() => null)) as
        | (GlobalLeaderboardResponse & { error?: { message?: string } })
        | null;
      if (!res.ok || !data || !Array.isArray(data.entries)) {
        setLadderError(data?.error?.message || "We couldn't load the global ladder right now.");
        setLadderLoading(false);
        return;
      }
      setLadderData(data);
      setLadderLoading(false);
    } catch {
      setLadderError('Could not reach Elo to load the global ladder. Check your connection and try again.');
      setLadderLoading(false);
    }
  };

  const talkOllie = () => {
    const name = overview?.skill.name || selectedSummary?.name || 'this skill';
    openChat({
      surface: 'progress',
      skillId: selectedId || undefined,
      intro: `Walk me through my ${name} progress this week and what to try next.`,
    });
  };

  const firstName = profile.displayName.trim().split(/\s+/)[0] || 'Friend';
  const detailVisual = skillTheme(selectedSummary?.themeKey ?? today.skillThemeKey);
  const detailIcon = selectedSummary?.icon ?? today.skillIcon ?? 'custom';

  const detail = overview;
  const detailFocus = detail?.skill.focusMilestone ?? selectedSummary?.focusMilestone ?? '';
  const weeklyView =
    detail && selectedSummary ? resolveWeekly(detail, selectedSummary, today) : null;
  const weekDays = weeklyView?.days ?? [];
  const maxWeekMinutes = Math.max(...weekDays.map((day) => day.minutes), 1);

  const stats = detail?.stats ?? null;
  const statItems = statItemsFor(stats);
  const firstCanDo =
    (Array.isArray(detail?.skill?.ladder?.levels) ? detail.skill.ladder.levels : [])
      .flatMap((level) => level.canDo ?? [])
      .find((item) => typeof item === 'string' && item.trim().length > 0)
      ?.trim() ?? '';
  const shownFocus = detailFocus || firstCanDo || 'No focus yet.';
  const practiceLog = Array.isArray(detail?.practiceLog) ? detail.practiceLog : [];
  const notebook = Array.isArray(detail?.notebook) ? detail.notebook : [];
  const plan = detail?.plan ?? selectedSummary?.plan ?? today.plan;
  const twoMin = detail?.twoMinPlan ?? {
    minutes: 2,
    action: `Spend two minutes on ${selectedSummary?.name ?? 'your skill'}: ${detailFocus || 'one small step you can show'}.`,
    focusMilestone: detailFocus,
  };
  const skillElo = detail?.elo ?? selectedSummary?.elo ?? null;
  const hasElo = Boolean(skillElo && Number.isFinite(skillElo.rating));
  const ladderSkillName = detail?.skill.name || selectedSummary?.name || '';
  const canOpenLadder = hasElo && !ladderHidden && Boolean(ladderSkillName);
  const planTimeOptions = scheduleTimeOptions(planTime);
  const ladderEntries = ladderData?.entries ?? [];
  const showPinnedMe = Boolean(
    ladderData && ladderData.myRank != null && !ladderEntries.some((entry) => entry.isMe),
  );

  return (
    <div className={styles.screen}>
      <div className={styles.doodles} aria-hidden="true">
        <LeafSprig className={styles.leafOne} />
        <Star4 className={styles.starOne} />
        <Rosette className={styles.rosette} />
        <Star4 className={styles.starTwo} />
      </div>

      <div className={styles.column}>
        <header className={styles.topbar}>
          <BackButton href={PAGES.today} tone="ink" label="Back to Today" />
          <Wordmark tone="ink" className={styles.wordmark} />
        </header>

        <div className={styles.titleRow}>
          <h1 className={styles.title}>My shelf</h1>
          <Star4 className={styles.titleStar} />
        </div>
        <p className={styles.subline}>
          {firstName}, pick a skill to open its tracker, ladder and notebook.
        </p>

        {/* ----- Shelf deck ----- */}
        <section
          className={styles.shelfSection}
          aria-labelledby="skill-shelf-title"
          aria-busy={savingSelect}
          data-testid="skill-shelf"
        >
          <div className={styles.blockHead}>
            <h2 id="skill-shelf-title" className={styles.sectionTitle}>
              On your shelf
            </h2>
            <span className={styles.blockMeta}>
              {skillsState.length} {skillsState.length === 1 ? 'skill' : 'skills'}
            </span>
          </div>
          <div className={styles.shelfRow} role="list">
            {skillsState.map((skill) => {
              const visual = skillTheme(skill.themeKey);
              const isCurrent = skill.id === selectedSummary?.id;
              const icon = skill.icon ?? 'custom';
              const days = plannedDayCount(skill.plan?.daysOfWeek);
              const targetMinutes = Math.max(1, safeNumber(skill.weeklyTargetMinutes));
              const pct = Math.max(
                0,
                Math.min(
                  100,
                  Math.round((Math.max(0, safeNumber(skill.minutesThisWeek)) / targetMinutes) * 100),
                ),
              );
              const hasElo = Boolean(skill.elo && Number.isFinite(skill.elo.rating));
              return (
                <div className={styles.shelfCell} role="listitem" key={skill.id}>
                  <button
                    type="button"
                    className={styles.skillCard}
                    style={{ background: 'var(--cream, #fbf1de)', color: 'var(--ink, #1b1a2f)' }}
                    aria-current={isCurrent ? 'true' : undefined}
                    aria-label={`${skill.name}, ${skill.minutesThisWeek} of ${skill.weeklyTargetMinutes} minutes this week${isCurrent ? '. Selected.' : ''}`}
                    data-testid={`skill-card-${skill.id}`}
                    onClick={() => {
                      void handleSelect(skill.id);
                    }}
                  >
                    <span
                      className={styles.cardBand}
                      style={{ backgroundColor: visual.bg, color: visual.ink }}
                    >
                      <span className={styles.cardBandPattern} aria-hidden="true" />
                      <span className={styles.cardGlyph} aria-hidden="true">
                        <SkillGlyph icon={icon} />
                      </span>
                      <span className={styles.cardHeadCopy}>
                        <span className={styles.cardName}>{skill.name}</span>
                        <span className={styles.cardPlan}>
                          {skill.plan.minutesTarget} min, {days} {days === 1 ? 'day' : 'days'} a week
                        </span>
                      </span>
                      {isCurrent ? (
                        <span className={styles.cardTag} aria-hidden="true">
                          On Today
                        </span>
                      ) : null}
                      <svg
                        className={styles.cardChevron}
                        width="20"
                        height="20"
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
                    </span>
                    <span className={styles.cardBody}>
                      <span className={styles.cardProgressRow}>
                        <span className={styles.cardProgress}>
                          {skill.minutesThisWeek} of {skill.weeklyTargetMinutes} min
                        </span>
                        <span className={styles.cardProgressSub}>
                          {skill.daysThisWeek} {skill.daysThisWeek === 1 ? 'day' : 'days'} this week
                        </span>
                      </span>
                      <span className={styles.cardBar} aria-hidden="true">
                        <span
                          className={styles.cardBarFill}
                          style={{ width: `${pct}%`, backgroundColor: visual.bg }}
                        />
                      </span>
                      <span className={styles.cardStats}>
                        <span className={styles.cardStat}>
                          <span className={styles.cardStatValue}>
                            {hasElo && skill.elo ? formatEloRating(skill.elo.rating) : '—'}
                          </span>
                          <span className={styles.cardStatLabel}>
                            {hasElo && skill.elo?.rank != null ? `Elo · #${skill.elo.rank}` : 'Elo'}
                          </span>
                        </span>
                        <span className={styles.cardStat}>
                          <span className={styles.cardStatValue}>
                            {typeof skill.lastProofScore === 'number' && Number.isFinite(skill.lastProofScore)
                              ? skill.lastProofScore.toFixed(1)
                              : '—'}
                          </span>
                          <span className={styles.cardStatLabel}>Last proof</span>
                        </span>
                        <span className={styles.cardStat}>
                          <span className={styles.cardStatValue}>{skill.totalProofs}</span>
                          <span className={styles.cardStatLabel}>Proofs</span>
                        </span>
                      </span>
                      {hasElo && skill.elo ? (
                        <span
                          className={styles.cardHidden}
                          data-testid={`skill-card-elo-${skill.id}`}
                          aria-hidden="true"
                        >
                          Elo {formatEloRating(skill.elo.rating)}
                          {skill.elo.rank != null ? ` #${skill.elo.rank}` : ''}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </div>
              );
            })}
            <div className={styles.shelfCell} role="listitem">
              <button
                type="button"
                className={styles.addCard}
                data-testid="skill-add"
                onClick={() =>
                  openChat({ surface: 'coach', intro: 'Add another skill to my shelf' })
                }
              >
                <span className={styles.addPlus} aria-hidden="true">
                  +
                </span>
                <span className={styles.addLabel}>Add skill</span>
              </button>
            </div>
          </div>
          {savingSelect ? (
            <p className={styles.shelfBusy} role="status">
              Saving your pick…
            </p>
          ) : selectError ? (
            <p className={styles.shelfError} role="status">
              {selectError}
            </p>
          ) : null}
        </section>

        {/* ----- Detail states ----- */}
        {loading ? (
          <div className={styles.loadingCard} role="status" aria-live="polite">
            <span className={styles.loadingStar} aria-hidden="true">
              <Star4 />
            </span>
            <p className={styles.loadingTitle}>Opening your shelf…</p>
            <p className={styles.loadingLine}>
              Getting this week&apos;s tracker, ladder and notebook ready.
            </p>
          </div>
        ) : error ? (
          <div className={styles.errorCard} role="alert">
            <p className={styles.errorTitle}>We couldn&apos;t open this skill.</p>
            <p className={styles.errorLine}>{error}</p>
            <Button
              type="button"
              variant="primary"
              size="md"
              full
              onClick={() => setReloadKey((value) => value + 1)}
            >
              Try again
            </Button>
          </div>
        ) : detail && selectedSummary ? (
          <div className={styles.detail} data-testid="skill-detail">
            <div className={styles.detailHead}>
            {/* Hero strip */}
            <section
              className={styles.heroStrip}
              style={{ background: detailVisual.soft, viewTransitionName: 'active-skill-card' }}
              aria-labelledby="skill-hero-title"
            >
              <span
                className={styles.heroGlyph}
                style={{ background: detailVisual.bg, color: detailVisual.ink }}
                aria-hidden="true"
              >
                <SkillGlyph icon={detailIcon} />
              </span>
              <div className={styles.heroCopy}>
                <p className={styles.heroKicker}>Selected skill</p>
                <h2 id="skill-hero-title" className={styles.heroName}>
                  {detail.skill.name || selectedSummary.name}
                </h2>
                <p className={styles.heroFocus}>{shownFocus}</p>
              </div>
              {hasElo && skillElo ? (
                <div className={styles.heroEloRow} data-testid="skill-elo">
                  <p className={styles.heroElo}>
                    <span className={styles.heroEloRating}>Elo {formatEloRating(skillElo.rating)}</span>
                    <span className={styles.heroEloRank}>
                      {skillElo.rank != null ? `Global rank #${skillElo.rank}` : 'Unrated'}
                    </span>
                    {eloDeltaText(skillElo.delta, skillElo.proofsRated) ? (
                      <span className={styles.heroEloDelta}>
                        {eloDeltaText(skillElo.delta, skillElo.proofsRated)} from latest proof
                      </span>
                    ) : null}
                  </p>
                  {canOpenLadder ? (
                    <Button
                      type="button"
                      variant="underline"
                      size="md"
                      onClick={() => void openLadder()}
                      data-testid="skill-global-ladder-toggle"
                    >
                      Global ladder
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="md"
                full
                className={styles.heroBtn}
                data-testid="skill-talk-ollie"
                onClick={talkOllie}
              >
                Hear Ollie&apos;s take
              </Button>
            </section>

            {/* Books live inside the Reading skill; hidden until the reading API responds. */}
            {isReadingSkillName(detail.skill.name || selectedSummary.name) ? (
              <ReadingSection
                skillId={selectedId}
                skillName={detail.skill.name || selectedSummary.name}
                preview={preview}
                previewReading={preview ? previewReading : null}
                previewCrewReading={preview ? previewCrewReading : null}
              />
            ) : null}

            </div>

            <div className={styles.detailGrid}>
            <div className={styles.detailMain}>
            {/* This week */}
            <section className={styles.block} aria-labelledby="skill-week-title" data-testid="skill-week">
              <div className={styles.blockHead}>
                <h2 id="skill-week-title" className={styles.sectionTitle}>
                  This week
                </h2>
                {weeklyView?.latestProofScore != null ? (
                  <span className={styles.blockMeta}>
                    Latest proof {weeklyView.latestProofScore.toFixed(1)}/10
                  </span>
                ) : null}
              </div>
              <div className={styles.weekCard}>
                <div className={styles.weekBars} role="group" aria-label="Minutes for the last seven days">
                  {weekDays.map((day, index) => {
                    const weekday = day.weekday;
                    const height =
                      day.minutes > 0
                        ? Math.max(8, Math.round((day.minutes / maxWeekMinutes) * 100))
                        : 0;
                    const isToday = index === weekDays.length - 1;
                    return (
                      <span key={`${day.date}-${index}`} className={styles.weekCol}>
                        <span className={styles.weekTrack}>
                          <span
                            className={`${styles.weekBar} ${isToday ? styles.weekBarToday : ''}`}
                            style={{ height: `${height}%` }}
                            role="img"
                            aria-label={`${DAY_SHORT[weekday] ?? 'Day'}, ${day.minutes} ${day.minutes === 1 ? 'minute' : 'minutes'}`}
                          />
                        </span>
                        <span className={styles.weekDay} aria-hidden="true">
                          {DAY_SHORT[weekday] ?? ''}
                        </span>
                        {isToday ? (
                          <span className={styles.weekToday} aria-hidden="true">
                            Today
                          </span>
                        ) : null}
                      </span>
                    );
                  })}
                </div>
                <p className={styles.weekLine}>
                  <strong>{weeklyView?.totalMinutes ?? 0}</strong> of {weeklyView?.targetMinutes ?? 0} min
                  <span className={styles.weekLineSoft}>
                    {weeklyView?.daysLogged ?? 0} {(weeklyView?.daysLogged ?? 0) === 1 ? 'day' : 'days'} logged
                  </span>
                </p>
              </div>
            </section>

            {/* Numbers */}
            {statItems.length > 0 ? (
              <section className={styles.block} aria-labelledby="skill-stats-title">
                <h2 id="skill-stats-title" className={styles.sectionTitle}>
                  Your numbers
                </h2>
                <dl className={styles.statsGrid}>
                  {statItems.map((item) => (
                    <div key={item.label} className={styles.statCell}>
                      <dt>{item.label}</dt>
                      <dd>{item.value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}

            {/* This week's focus (auto, read-only) */}
            <section className={styles.focusBlock} aria-labelledby="skill-focus-title">
              <div className={styles.blockHead}>
                <h2 id="skill-focus-title" className={styles.sectionTitle}>
                  This week&apos;s focus
                </h2>
              </div>
              <p className={styles.focusText}>{shownFocus}</p>
            </section>

            {/* Practice log */}
            <section className={styles.block} aria-labelledby="skill-log-title" data-testid="skill-log">
              <h2 id="skill-log-title" className={styles.sectionTitle}>
                Practice log
              </h2>
              {practiceLog.length > 0 ? (
                <ul className={styles.logList}>
                  {practiceLog.map((entry, index) => {
                    const status = practiceStatusText(entry);
                    const when = formatProofDate(entry.proofDate);
                    const eventLabel = EVENT_LABEL[entry.event] ?? 'Practice';
                    const metaParts = [when];
                    if (entry.loggedMinutes != null) metaParts.push(`${entry.loggedMinutes} min`);
                    if (entry.isBonus) metaParts.push('Bonus');
                    else if (entry.isRescue) metaParts.push('Rescue');
                    const linkable =
                      Boolean(entry.proofId) &&
                      entry.dayStatus !== 'logged' &&
                      entry.dayStatus !== 'missed' &&
                      entry.dayStatus !== 'rest';
                    const rowBody = (
                      <>
                        <span className={styles.logThumb}>
                          {entry.photoUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              className={styles.logImg}
                              src={entry.photoUrl}
                              alt="Practice photo"
                              loading="lazy"
                            />
                          ) : (
                            <SkillGlyph icon={detailIcon} className={styles.logGlyph} />
                          )}
                        </span>
                        <span className={styles.logBody}>
                          <span className={styles.logTitle}>{eventLabel}</span>
                          <span className={styles.logMeta}>{metaParts.join(', ')}</span>
                          {entry.note ? <span className={styles.logNote}>{entry.note}</span> : null}
                        </span>
                        <span className={styles.logStatus}>{status}</span>
                      </>
                    );
                    return (
                      <li
                        key={`${entry.proofDate}-${entry.proofId ?? 'log'}-${index}`}
                        className={styles.logItem}
                        data-testid={`skill-log-row-${index}`}
                      >
                        {linkable && entry.proofId ? (
                          <Link
                            href={PAGES.receipt(entry.proofId)}
                            className={styles.logRow}
                            aria-label={`${eventLabel}. ${metaParts.join(', ')}. ${status}. Open card`}
                          >
                            {rowBody}
                          </Link>
                        ) : (
                          <div className={styles.logRow}>{rowBody}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className={styles.emptyNote}>
                  Nothing logged for this skill yet. Your first practice log will show up here.
                </p>
              )}
            </section>

            </div>

            <div className={styles.detailSide}>
            {/* Ollie's Notebook */}
            <section
              className={styles.block}
              aria-labelledby="skill-notebook-title"
              data-testid="skill-notebook"
            >
              <h2 id="skill-notebook-title" className={styles.sectionTitle}>
                Ollie&apos;s Notebook
              </h2>
              <p className={styles.sectionSub}>
                What you proved well enough to keep, and what needs another look.
              </p>
              {notebook.length > 0 ? (
                <ul className={styles.notebookList}>
                  {notebook.map((entry) => (
                    <li key={entry.id} className={styles.notebookItem}>
                      <span className={styles.notebookTop}>
                        <span className={styles.notebookTitle}>{entry.title}</span>
                        <span className={styles.notebookStatus} data-status={entry.status}>
                          {notebookStatusText(entry.status)}
                        </span>
                      </span>
                      <span className={styles.notebookMeta}>
                        {EVENT_LABEL[entry.event] ?? 'Practice'}, {formatProofDate(entry.proofDate)}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={styles.emptyNote}>
                  Nothing in Ollie&apos;s Notebook for this skill yet. A strong proof will add its
                  first page.
                </p>
              )}
            </section>

            {/* 2-minute version + plan */}
            <section className={styles.block} aria-labelledby="skill-plan-title">
              <div className={styles.twoMinCard}>
                <h2 id="skill-plan-title" className={styles.twoMinTitle}>
                  Your 2-minute version
                </h2>
                <p className={styles.twoMinMinutes}>{twoMin.minutes} minutes</p>
                <p className={styles.twoMinAction}>{twoMin.action}</p>
                <ButtonLink
                  href={rescueLogHref(selectedId)}
                  variant="underline"
                  size="md"
                  className={styles.twoMinLink}
                >
                  Log 2-minute practice
                </ButtonLink>
              </div>
              <div className={styles.planCard}>
                <h3 className={styles.planTitle}>Your weekly plan</h3>
                {editingPlan ? (
                  <form
                    className={styles.scheduleForm}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void savePlan();
                    }}
                    noValidate
                  >
                    <p className={styles.scheduleNote}>
                      Schedule for {detail?.skill.name || selectedSummary?.name || 'this skill'}. Other
                      skills keep their own days and time.
                    </p>
                    <fieldset className={styles.scheduleFieldset}>
                      <legend className={styles.scheduleLabel}>Practice days</legend>
                      <div className={styles.dayRow}>
                        {DAY_ORDER_MONDAY_FIRST.map((dayIndex) => {
                          const active = Boolean(planDays[dayIndex]);
                          return (
                            <button
                              key={dayIndex}
                              type="button"
                              className={`${styles.dayToggle} ${active ? styles.dayToggleActive : ''}`}
                              aria-pressed={active}
                              aria-label={`${DAY_SHORT[dayIndex]} practice day`}
                              data-testid={`skill-schedule-day-${dayIndex}`}
                              disabled={savingPlan}
                              onClick={() =>
                                setPlanDays((prev) =>
                                  prev.map((value, index) => (index === dayIndex ? !value : value)),
                                )
                              }
                            >
                              {DAY_SHORT[dayIndex]}
                            </button>
                          );
                        })}
                      </div>
                    </fieldset>
                    <div className={styles.scheduleRow}>
                      <div className={styles.scheduleField}>
                        <label className={styles.scheduleLabel} htmlFor={`${uid}-plan-time`}>
                          Preferred time
                        </label>
                        <select
                          id={`${uid}-plan-time`}
                          className={styles.scheduleInput}
                          value={planTime}
                          onChange={(event) => setPlanTime(event.target.value)}
                          disabled={savingPlan}
                          data-testid="skill-schedule-time"
                        >
                          {planTimeOptions.map((option) => (
                            <option key={option} value={option}>
                              {formatPreferredTime(option)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className={styles.scheduleField}>
                        <span className={styles.scheduleLabel}>Minutes target</span>
                        <div className={styles.minutesStepper}>
                          <button
                            type="button"
                            className={styles.stepBtn}
                            aria-label="Fewer minutes"
                            disabled={savingPlan || planMinutes <= SCHEDULE_MINUTES_MIN}
                            onClick={() =>
                              setPlanMinutes((value) => Math.max(SCHEDULE_MINUTES_MIN, value - 5))
                            }
                          >
                            −
                          </button>
                          <span className={styles.minutesValue} data-testid="skill-schedule-minutes">
                            {planMinutes} min
                          </span>
                          <button
                            type="button"
                            className={styles.stepBtn}
                            aria-label="More minutes"
                            disabled={savingPlan || planMinutes >= SCHEDULE_MINUTES_MAX}
                            onClick={() =>
                              setPlanMinutes((value) => Math.min(SCHEDULE_MINUTES_MAX, value + 5))
                            }
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                    <div className={styles.scheduleField}>
                      <label className={styles.scheduleLabel} htmlFor={`${uid}-plan-ifthen`}>
                        Your if-then sentence
                      </label>
                      <input
                        id={`${uid}-plan-ifthen`}
                        className={styles.scheduleInput}
                        type="text"
                        value={planIfThen}
                        maxLength={200}
                        onChange={(event) => setPlanIfThen(event.target.value)}
                        disabled={savingPlan}
                        data-testid="skill-schedule-ifthen"
                      />
                    </div>
                    {planError ? (
                      <p className={styles.inlineError} role="alert">
                        {planError}
                      </p>
                    ) : null}
                    <div className={styles.scheduleActions}>
                      <Button
                        type="submit"
                        variant="primary"
                        size="md"
                        disabled={savingPlan}
                        data-testid="skill-schedule-save"
                      >
                        {savingPlan ? 'Saving…' : 'Save schedule'}
                      </Button>
                      <Button
                        type="button"
                        variant="underline"
                        size="md"
                        disabled={savingPlan}
                        onClick={() => {
                          setEditingPlan(false);
                          setPlanError(null);
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : (
                  <>
                    <dl className={styles.planList}>
                      <div className={styles.planRow}>
                        <dt>Practice days</dt>
                        <dd>{planDaysLine(plan.daysOfWeek)}</dd>
                      </div>
                      <div className={styles.planRow}>
                        <dt>Minutes target</dt>
                        <dd>{plan.minutesTarget} minutes</dd>
                      </div>
                      <div className={styles.planRow}>
                        <dt>Preferred time</dt>
                        <dd>{formatPreferredTime(plan.preferredTime)}</dd>
                      </div>
                      <div className={styles.planRow}>
                        <dt>Your if-then sentence</dt>
                        <dd className={styles.ifThenText}>{plan.ifThenText}</dd>
                      </div>
                    </dl>
                    {planError ? (
                      <p className={styles.inlineError} role="alert">
                        {planError}
                      </p>
                    ) : null}
                    <div className={styles.planActions}>
                      <Button
                        type="button"
                        variant="secondary"
                        size="md"
                        onClick={startEditPlan}
                        data-testid="skill-schedule-edit"
                      >
                        Change schedule
                      </Button>
                      <ButtonLink href={PAGES.settings} variant="underline" size="md">
                        Change plan
                      </ButtonLink>
                      <Button
                        type="button"
                        variant="underline"
                        size="md"
                        onClick={() =>
                          openChat({
                            surface: 'coach',
                            skillId: selectedId || undefined,
                            intro: 'I want to tweak my practice plan.',
                          })
                        }
                      >
                        Ask Ollie to tweak it
                      </Button>
                    </div>
                  </>
                )}
                {planMsg ? (
                  <p className={styles.inlineOk} role="status">
                    {planMsg}
                  </p>
                ) : null}
              </div>
            </section>

            <nav className={styles.footerLinks} aria-label="Skill tracker links">
              <ButtonLink href={PAGES.today} variant="underline" size="md">
                Back to Today
              </ButtonLink>
            </nav>
            </div>
            </div>
          </div>
        ) : (
          <p className={styles.emptyNote}>
            No skills on your shelf yet. Add one from Today to open its tracker.
          </p>
        )}
      </div>

      <Dock active="skill" />

      <dialog
        ref={ladderDialogRef}
        className={styles.ladderDialog}
        aria-labelledby="global-ladder-title"
        data-testid="global-ladder-sheet"
        onCancel={(event) => {
          event.preventDefault();
          setLadderOpen(false);
        }}
        onClick={(event) => {
          if (event.target === ladderDialogRef.current) setLadderOpen(false);
        }}
      >
        <div className={styles.ladderSheet}>
          <div className={styles.ladderHead}>
            <div>
              <p className={styles.ladderKicker}>Global ladder</p>
              <h2 id="global-ladder-title" className={styles.ladderTitle}>
                {ladderData?.skillName || ladderSkillName || 'Skill'}
              </h2>
            </div>
            <button
              type="button"
              className={styles.ladderClose}
              aria-label="Close global ladder"
              onClick={() => setLadderOpen(false)}
            >
              ×
            </button>
          </div>

          {ladderLoading ? (
            <p className={styles.ladderNote} role="status">
              Opening the global ladder…
            </p>
          ) : ladderError ? (
            <div className={styles.ladderErrorBox} role="alert">
              <p className={styles.ladderNote}>{ladderError}</p>
              <Button type="button" variant="secondary" size="md" onClick={() => void openLadder()}>
                Try again
              </Button>
            </div>
          ) : ladderData ? (
            <>
              <div className={styles.ladderStanding} data-testid="global-ladder-me">
                {ladderData.myRank != null ? (
                  <>
                    <p className={styles.ladderRankBig}>#{ladderData.myRank}</p>
                    <div className={styles.ladderStandingCopy}>
                      <span className={styles.ladderStandingLabel}>Your global rank</span>
                      <span className={styles.ladderStandingStats}>
                        {ladderData.myRating != null ? (
                          <span>Elo {formatEloRating(ladderData.myRating)}</span>
                        ) : null}
                        {eloDeltaText(ladderData.myDelta, 1) ? (
                          <span>{eloDeltaText(ladderData.myDelta, 1)} from latest proof</span>
                        ) : null}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className={styles.ladderStandingCopy}>
                    <span className={styles.ladderStandingLabel}>Unrated on this ladder</span>
                    <span className={styles.ladderNote}>
                      Give a scored proof to earn your first rating. Everyone starts at 400.
                    </span>
                  </div>
                )}
              </div>
              <p className={styles.ladderCount}>
                {formatPlayerCount(ladderData.totalPlayers)}{' '}
                {ladderData.totalPlayers === 1 ? 'rated player' : 'rated players'}
              </p>

              {ladderEntries.length === 0 && !showPinnedMe ? (
                <p className={styles.ladderNote}>
                  No rated proofs in {ladderData.skillName} yet. Be the first on this ladder.
                </p>
              ) : (
                <ol className={styles.ladderList}>
                  {ladderEntries.map((entry, index) => {
                    const delta = eloDeltaText(entry.delta, entry.proofsRated);
                    const tone =
                      entry.delta == null || entry.delta === 0
                        ? 'flat'
                        : entry.delta > 0
                          ? 'up'
                          : 'down';
                    return (
                      <li
                        key={`${entry.rank}-${entry.displayName}-${index}`}
                        className={`${styles.ladderRow} ${entry.isMe ? styles.ladderRowMe : ''}`}
                        data-testid={`global-ladder-row-${entry.rank}`}
                      >
                        <span className={styles.ladderRank}>{entry.rank}</span>
                        <span className={styles.ladderName}>
                          {entry.displayName}
                          {entry.isMe ? ' (you)' : ''}
                        </span>
                        <span className={styles.ladderRating}>Elo {formatEloRating(entry.rating)}</span>
                        <span className={styles.ladderDelta} data-tone={tone}>
                          {delta ?? '--'}
                        </span>
                      </li>
                    );
                  })}
                  {showPinnedMe && ladderData ? (
                    <li className={`${styles.ladderRow} ${styles.ladderRowMe}`} data-testid="global-ladder-me-row">
                      <span className={styles.ladderRank}>{ladderData.myRank}</span>
                      <span className={styles.ladderName}>{profile.displayName} (you)</span>
                      <span className={styles.ladderRating}>
                        {ladderData.myRating != null ? `Elo ${formatEloRating(ladderData.myRating)}` : '--'}
                      </span>
                      <span
                        className={styles.ladderDelta}
                        data-tone={
                          ladderData.myDelta == null || ladderData.myDelta === 0
                            ? 'flat'
                            : ladderData.myDelta > 0
                              ? 'up'
                              : 'down'
                        }
                      >
                        {eloDeltaText(ladderData.myDelta, 1) ?? '--'}
                      </span>
                    </li>
                  ) : null}
                </ol>
              )}

              <p className={styles.ladderRule}>
                Elo-style rating from scored proofs: everyone starts at 400, par 1000, K=32.
                Baseline and Rescue (capped) count; bonus practice and practice-only logs
                don&apos;t. Needs a Crewmate counts once vouched.
              </p>
            </>
          ) : null}

          <div className={styles.ladderFoot}>
            <Button type="button" variant="underline" size="md" onClick={() => setLadderOpen(false)}>
              Close
            </Button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
