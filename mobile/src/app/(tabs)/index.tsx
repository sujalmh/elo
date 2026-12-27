import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useAuth, deriveSkills } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { getContact, listActivities, retryProof, selectSkill } from '@/api/endpoints';
import type { ActivitySummary, EventType, SkillSummary } from '@/api/contracts';
import { skillTheme } from '@/theme/skillTheme';
import { colors, fonts, shadows } from '@/theme/tokens';
import {
  Avatar,
  Badge,
  Btn,
  Card,
  EmptyState,
  ErrorBanner,
  NoticeBanner,
  Screen,
  Txt,
} from '@/components/ui';
import { ActivityCard } from '@/components/ActivityCard';
import { CheckIcon, CloseIcon, LeafCheck, MicIcon, PlusIcon, VolumeIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { OllieStamp, OwlArch } from '@/components/painted/Ollie';
import { FieldDecor } from '@/components/painted/Scenes';
import { Flame, Star4 } from '@/components/painted/Motifs';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { PopIn, PressBounce, PulseRings, Reveal, TabFocusFade, WaveBars } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { useOllieChat } from '@/state/ollieChat';
import { useOllieVoice } from '@/state/ollieVoice';
import { OllieAssistantPill } from '@/components/ollie/OllieAssistantPill';
import { useOllieBrief } from '@/components/ollie/useOllieBrief';
import { buildBriefFallback } from '@/lib/ollie';
import { hasDismissedReminder, markReminderDismissed } from '@/lib/reminderStore';
import { formatMinutes, formatRelativeTime, formatTimeLabel } from '@/lib/format';
import { eloRatingOrStart } from '@/lib/elo';

const PROOF_PROCESSING_STATUSES = ['draft', 'uploaded', 'transcribing', 'phase_a', 'scoring'] as const;
const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

interface NextPractice {
  skillName: string;
  dayLabel: string;
  time: string;
}

/** Next scheduled session after today (within the week), preferring the active skill on ties. */
function nextScheduledPractice(
  skills: SkillSummary[],
  selectedId: string,
  proofDate: string | undefined,
): NextPractice | null {
  /* Weekday of the Proof Day calendar date (YYYY-MM-DD), independent of the device timezone. */
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(proofDate ?? '');
  const todayDow = dateMatch
    ? new Date(Date.UTC(Number(dateMatch[1]), Number(dateMatch[2]) - 1, Number(dateMatch[3]))).getUTCDay()
    : new Date().getDay();
  let best: (NextPractice & { offset: number; selected: boolean }) | null = null;
  for (const skill of skills) {
    const days = skill.plan?.daysOfWeek ?? [];
    for (let offset = 1; offset <= 7; offset += 1) {
      const dow = (todayDow + offset) % 7;
      if (!days[dow]) continue;
      const candidate = {
        offset,
        selected: skill.id === selectedId,
        skillName: skill.name,
        dayLabel: offset === 1 ? 'Tomorrow' : WEEKDAY_SHORT[dow],
        time: formatTimeLabel(skill.plan.preferredTime),
      };
      if (
        !best ||
        candidate.offset < best.offset ||
        (candidate.offset === best.offset && candidate.selected && !best.selected)
      ) {
        best = candidate;
      }
      break;
    }
  }
  return best ? { skillName: best.skillName, dayLabel: best.dayLabel, time: best.time } : null;
}

const EVENT_TITLES: Record<EventType, string> = {
  teach_it: 'Practice Update.',
  tricky_bit: 'Tricky Bit.',
  from_memory: 'From Memory.',
  remix: 'Try It Another Way.',
  before_after: 'Then and Now.',
};

interface CtaPlan {
  primary: { label: string; onPress: () => void } | null;
  secondary: { label: string; onPress: () => void } | null;
  panel: 'rest' | 'sealed' | 'technical' | null;
  note: string | null;
}

export default function TodayScreen() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const { openOllie } = useOllieChat();
  const voice = useOllieVoice();
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [callReady, setCallReady] = useState<boolean | undefined>(undefined);
  const [actLoading, setActLoading] = useState(true);
  const [actError, setActError] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [dismissedDay, setDismissedDay] = useState<string | null>(null);

  const today = bootstrap?.today ?? null;
  const profile = bootstrap?.profile ?? null;
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);
  const proofDate = today?.proofDate;

  // Restore "reminder dismissed" for today's Proof Day (persisted across launches).
  useEffect(() => {
    if (!proofDate) return undefined;
    let alive = true;
    hasDismissedReminder(proofDate).then((dismissed) => {
      if (alive && dismissed) setDismissedDay(proofDate);
    });
    return () => {
      alive = false;
    };
  }, [proofDate]);

  const selectedSkill =
    skills.find((s) => s.id === today?.skillId) ?? skills.find((s) => s.isSelected) ?? skills[0] ?? null;
  const selectedId = selectedSkill?.id ?? today?.skillId ?? '';

  /* Ollie's spoken daily brief: GET /api/ollie/brief (Bulbul voice), deterministic fallback line
     voiced via /api/ollie/speak when the endpoint is unavailable, auto-played once per day. */
  const proofDayKey = today?.proofDate ?? '';
  const briefFirstName = (profile?.displayName ?? '').trim().split(/\s+/)[0] || 'there';
  const briefSkillName = selectedSkill?.name ?? today?.skillName ?? 'your skill';
  const briefEvent = today?.event;
  const briefCta = today?.cta ?? 'start';
  const briefStreak = today?.streak?.current ?? 0;
  const briefFallbackText = useMemo(
    () =>
      briefEvent
        ? buildBriefFallback({
            firstName: briefFirstName,
            event: briefEvent,
            skillName: briefSkillName,
            cta: briefCta,
            streak: briefStreak,
          })
        : '',
    [briefFirstName, briefEvent, briefSkillName, briefCta, briefStreak],
  );
  /* Re-fetch the brief whenever the day's state moves (check-in, proof, plan, focus, language). */
  const briefRefreshKey = [
    today?.cta ?? '',
    today?.proof?.id ?? '',
    today?.proof?.status ?? '',
    today?.checkin?.id ?? '',
    today?.seasonDay ?? 0,
    today?.streak?.current ?? 0,
    today?.skillId ?? '',
    selectedSkill?.focusMilestone ?? '',
    profile?.displayName ?? '',
    profile?.ollieLang ?? '',
  ].join('|');
  const brief = useOllieBrief({
    dayKey: proofDayKey,
    refreshKey: briefRefreshKey,
    fallbackText: briefFallbackText,
    languageCode: profile?.ollieLang,
  });

  const loadActivities = useCallback(async () => {
    if (!proofDate) {
      setActLoading(false);
      return;
    }
    try {
      const [res, contact] = await Promise.all([
        listActivities({ from: proofDate, to: proofDate }),
        getContact().catch(() => null),
      ]);
      setActivities(res.activities);
      if (contact?.contact) setCallReady(contact.contact.callable === true);
      setActError(null);
    } catch (err) {
      setActError(errorMessage(err));
    } finally {
      setActLoading(false);
    }
  }, [proofDate]);

  useFocusEffect(
    useCallback(() => {
      void refreshBootstrap();
      setActLoading(true);
      void loadActivities();
    }, [refreshBootstrap, loadActivities]),
  );

  const chooseSkill = async (id: string) => {
    if (selectingId || id === selectedId) return;
    setSelectError(null);
    setSelectingId(id);
    try {
      await selectSkill(id);
      await refreshBootstrap();
      void loadActivities();
    } catch (err) {
      setSelectError(errorMessage(err));
    } finally {
      setSelectingId(null);
    }
  };

  const handleRetry = async (proofId: string) => {
    if (retrying) return;
    setRetrying(true);
    setRetryError(null);
    try {
      await retryProof(proofId);
      await refreshBootstrap();
    } catch (err) {
      setRetryError(errorMessage(err));
    } finally {
      setRetrying(false);
    }
  };

  const updateActivity = useCallback((next: ActivitySummary) => {
    setActivities((prev) => prev.map((a) => (a.id === next.id ? next : a)));
  }, []);

  /* Activities answered "Not today" / "Not coming" leave Today's list (still on the Crew tab). */
  const todayActivities = activities.filter((a) => a.myStatus !== 'out');

  if (!bootstrap || !profile) return <LaunchScreen label="Loading your day…" />;
  if (!today) {
    return (
      <Screen>
        <EmptyState
          title="Today isn't ready yet"
          message="We couldn't find today's practice state. Refresh to try again."
          actionLabel="Refresh"
          onAction={() => void refreshBootstrap()}
        />
      </Screen>
    );
  }

  const visual = skillTheme(selectedSkill?.themeKey ?? today.skillThemeKey);
  const ifThen = selectedSkill?.plan.ifThenText?.trim() || today.plan.ifThenText?.trim() || '';
  const focusText = selectedSkill?.focusMilestone?.trim() || today.focusMilestone?.trim() || '';
  const displayName = profile.displayName.trim() || 'Friend';
  const otherProofNote =
    today.proofAlreadySubmitted && today.dayProofSkillName && today.dayProofSkillName !== selectedSkill?.name
      ? `Today's ranked proof is in for ${today.dayProofSkillName}. Anything you log here counts as extra practice.`
      : null;

  const dayProofId = today.proof?.id ?? today.dayProofId ?? null;
  const checkin = today.checkin;
  const recordPath = checkin
    ? `/recorder?checkinId=${encodeURIComponent(checkin.id)}&mode=${checkin.isBonus ? 'bonus' : checkin.mode}`
    : null;
  const logPath = (extra = '') =>
    `/log?skillId=${encodeURIComponent(selectedId)}${extra ? `&${extra}` : ''}`;
  const openLog = (extra = '') => router.push(logPath(extra));
  const openReceipt = (id: string) => router.push(`/receipt/${encodeURIComponent(id)}`);

  let cta: CtaPlan = { primary: null, secondary: null, panel: null, note: null };
  switch (today.cta) {
    case 'start':
      cta = {
        primary: { label: 'Log what you did', onPress: () => openLog() },
        secondary: null,
        panel: null,
        note: null,
      };
      break;
    case 'rest':
      cta = {
        /* Rest day: "Talk to Ollie" leads, and the rest card carries the next scheduled
           practice plus "Log bonus practice" as the secondary action. */
        primary: null,
        secondary: { label: 'Log bonus practice', onPress: () => openLog('bonus=1') },
        panel: 'rest',
        note: "Bonus practice is optional and doesn't count for the League or streak.",
      };
      break;
    case 'practice_logged':
      cta = {
        primary: { label: 'Log more practice', onPress: () => openLog() },
        secondary: today.dayProofId
          ? { label: "See today's card", onPress: () => openReceipt(today.dayProofId as string) }
          : null,
        panel: null,
        note: "Today's practice is logged.",
      };
      break;
    case 'continue_checkin':
      cta = {
        primary: { label: 'Continue your proof', onPress: () => router.push(recordPath ?? logPath()) },
        secondary: { label: 'Log more practice', onPress: () => openLog() },
        panel: null,
        note: null,
      };
      break;
    case 'awaiting_answer':
      cta = {
        primary: {
          label: 'Answer Ollie',
          onPress: () => router.push(today.proof ? `/ollie/${today.proof.id}` : logPath()),
        },
        secondary: null,
        panel: null,
        note: null,
      };
      break;
    case 'see_card':
      cta = dayProofId
        ? {
            primary: { label: "See today's card", onPress: () => openReceipt(dayProofId) },
            secondary: { label: 'Log more practice', onPress: () => openLog() },
            panel: null,
            note: null,
          }
        : {
            primary: { label: 'Log more practice', onPress: () => openLog() },
            secondary: null,
            panel: null,
            note: null,
          };
      break;
    case 'see_bonus_receipt':
      cta = dayProofId
        ? {
            primary: { label: 'See your bonus receipt', onPress: () => openReceipt(dayProofId) },
            secondary: { label: 'Log more practice', onPress: () => openLog() },
            panel: null,
            note: 'Bonus practice logged today.',
          }
        : {
            primary: { label: 'Log more practice', onPress: () => openLog() },
            secondary: null,
            panel: null,
            note: null,
          };
      break;
    case 'waiting_for_crewmate':
      cta = {
        primary: dayProofId ? { label: 'See your card', onPress: () => openReceipt(dayProofId) } : null,
        secondary: null,
        panel: 'sealed',
        note: null,
      };
      break;
    case 'bonus_in_progress':
      cta = {
        primary: {
          label: 'Continue bonus practice',
          onPress: () => router.push(recordPath ?? logPath('bonus=1')),
        },
        secondary: null,
        panel: null,
        note: "Bonus practice doesn't count for the League or streak.",
      };
      break;
    case 'technical_pending':
      cta = {
        primary: dayProofId ? { label: 'See your card', onPress: () => openReceipt(dayProofId) } : null,
        secondary: null,
        panel: 'technical',
        note: null,
      };
      break;
    case 'retry_rejected':
      cta = {
        primary: {
          label: 'Record again',
          onPress: () => router.push(recordPath ?? logPath()),
        },
        secondary: null,
        panel: null,
        note: 'This proof was rejected. You have one clean re-record left today.',
      };
      break;
    default:
      cta = {
        primary: { label: 'Log what you did', onPress: () => openLog() },
        secondary: null,
        panel: null,
        note: null,
      };
  }

  const streak = today.streak;
  const recent = today.recentSessions ?? [];
  /* Ollie's tone label on the hero: speaking > reading a proof > thinking > listening. */
  const proofIsProcessing = Boolean(
    today.proof && (PROOF_PROCESSING_STATUSES as readonly string[]).includes(today.proof.status),
  );
  const ollieTone = voice.speaking
    ? 'Ollie is speaking…'
    : proofIsProcessing
      ? 'Ollie is reading your proof…'
      : brief.loading
        ? 'Ollie is thinking…'
        : 'Ollie is listening…';
  const heroPulsing = voice.speaking || proofIsProcessing;
  const showTwoMin = today.cta === 'start' && today.isScheduled;
  const primaryHasMic = cta.primary ? /^(log|record|continue|answer)/i.test(cta.primary.label) : false;
  const isRest = today.cta === 'rest';
  const streakCurrent = streak.current;
  const activeWeekMinutes = selectedSkill?.minutesThisWeek ?? today.minutesToday ?? 0;
  const activeWeekTarget =
    selectedSkill?.weeklyTargetMinutes && selectedSkill.weeklyTargetMinutes > 0
      ? selectedSkill.weeklyTargetMinutes
      : Math.max(1, today.plan.minutesTarget * Math.max(1, today.plan.daysOfWeek.filter(Boolean).length));
  const activeWeekPct = Math.min(1, activeWeekMinutes / activeWeekTarget);
  const activeElo = selectedSkill?.elo ?? null;
  /* Unrated skills start at 400 Elo (par 1000); never show an empty rating. */
  const activeEloValue = eloRatingOrStart(activeElo?.rating);
  const activeEloRank = activeElo?.rank ?? null;
  const nextPractice = nextScheduledPractice(skills, selectedId, today.proofDate);
  const showReminder = today.reminderDue && !isRest && dismissedDay !== today.proofDate;
  const dismissReminder = () => {
    const day = today.proofDate;
    setDismissedDay(day);
    void markReminderDismissed(day);
  };

  /* Streak protections/state from the server: U-turn (repair) + Comeback (streak reset). */
  const seasonDays = streak.seasonDays ?? [];
  const seasonStatusByDay = new Map<number, string>(seasonDays.map((d) => [d.day, d.status]));
  const repairedDay = seasonDays.find((d) => d.status === 'uturn')?.day ?? null;
  const streakBadges: { key: string; label: string; tone: 'leaf' | 'marigold' | 'neutral' }[] = [];
  if (streak.comebackEarned) {
    streakBadges.push({ key: 'comeback', label: 'Comeback earned', tone: 'leaf' });
  }
  if (streak.uTurnAvailable) {
    streakBadges.push({ key: 'uturn-ready', label: 'U-turn ready', tone: 'marigold' });
  } else if (repairedDay != null) {
    streakBadges.push({ key: 'uturn-repaired', label: `Day ${repairedDay} repaired`, tone: 'leaf' });
  } else if (streak.uTurnUsed) {
    streakBadges.push({ key: 'uturn-used', label: 'U-turn used', tone: 'neutral' });
  }

  return (
    <Screen
      /* Clear the dock + raised Log FAB when scrolled to the bottom (rest card, activities, footnote). */
      bottomPad={84}
      background={colors.indigo}
      lightStatusBar
      decor={<FieldDecor tone="indigo" />}
      contentStyle={styles.screenContent}
    >
      <TabFocusFade>
      <View style={styles.heroZone}>
        {/* Wordmark + medallion with streak flame */}
        <View style={styles.topRow}>
          <Wordmark size={32} color={colors.cream} dot={colors.marigold} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open your profile"
            onPress={() => router.navigate('/you')}
            hitSlop={10}
            style={styles.avatarBtn}
          >
            <Avatar name={displayName} color={profile.avatarColor} size={40} />
            <View style={styles.streakBubble}>
              <Flame size={12} color={colors.vermilion} inner={colors.marigoldLight} />
              <Text style={styles.streakBubbleText}>{streak.current}</Text>
            </View>
          </Pressable>
        </View>

        {/* In-app reminder: scheduled day at/after preferred time, not yet done (dismiss per day). */}
        {showReminder ? (
          <View style={styles.reminderBanner} testID="today-reminder-banner">
            <Star4 size={15} color={colors.cream} />
            <Text style={styles.reminderText} numberOfLines={2}>
              <Text style={styles.reminderStrong}>Time to practise. </Text>
              Today&apos;s {EVENT_TITLES[today.event]?.replace(/\.$/, '') ?? today.event} is waiting.
            </Text>
            <Pressable
              testID="today-reminder-dismiss"
              accessibilityRole="button"
              accessibilityLabel="Dismiss reminder"
              onPress={dismissReminder}
              hitSlop={8}
              style={styles.reminderClose}
            >
              <CloseIcon size={15} color={colors.ink} />
            </Pressable>
          </View>
        ) : null}

        {/* Compact Ollie hero: painted owl + live tone pill + skill + event title, so the daily
            brief, stats and skills strip all fit above the fold on 360×800 Android phones. */}
        <View style={styles.heroRow}>
          <View style={styles.heroOwl}>
            <View pointerEvents="none" style={styles.archRings}>
              <PulseRings active={heroPulsing} size={112} color={colors.marigoldLight} />
            </View>
            <PopIn delay={40} from={0.86}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Talk to Ollie"
                onPress={() => openOllie({ surface: 'coach' })}
                hitSlop={4}
              >
                <OwlArch width={80} />
              </Pressable>
            </PopIn>
          </View>
          <View style={styles.heroCopy}>
            <Reveal delay={40} y={6}>
              <OllieAssistantPill
                tone={ollieTone}
                onPress={() => openOllie({ surface: 'coach' })}
                pulsing={heroPulsing}
                testID="today-ollie-tone"
                accessibilityLabel={`${ollieTone} Talk to Ollie`}
              />
            </Reveal>
            <View style={styles.skillLine}>
              <View style={styles.skillLineGlyph}>
                <SkillGlyph icon={selectedSkill?.icon ?? today.skillIcon} size={15} />
              </View>
              <Text style={styles.skillLineText} numberOfLines={1}>
                {selectedSkill?.name ?? 'Today'}
              </Text>
              <View style={styles.issueTag}>
                <Text style={styles.issueTagText} numberOfLines={1}>
                  Issue {String(today.issueNo).padStart(2, '0')} · Day {today.seasonDay}
                </Text>
              </View>
            </View>
            <Text
              style={styles.eventTitle}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.72}
            >
              {EVENT_TITLES[today.event] ?? today.event}
            </Text>
          </View>
        </View>

        {/* Ollie's spoken daily brief (auto-plays once per day, replayable, text always visible) */}
        <Reveal delay={110} y={10}>
          <View style={styles.briefCard} testID="today-ollie-brief">
            <View style={styles.briefHead}>
              <View style={styles.briefOwl}>
                <OllieStamp size={26} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.briefKicker}>OLLIE SAYS…</Text>
                <Text style={styles.briefSub} numberOfLines={1}>
                  {brief.speaking
                    ? 'Ollie is speaking…'
                    : brief.loading
                      ? 'Ollie is thinking…'
                      : 'Your daily brief · Bulbul voice'}
                </Text>
              </View>
              {brief.audioUrl ? (
                <Pressable
                  testID="today-ollie-brief-replay"
                  accessibilityRole="button"
                  accessibilityLabel={brief.speaking ? 'Stop Ollie’s brief' : 'Hear Ollie’s brief again'}
                  onPress={brief.play}
                  style={({ pressed }) => [
                    styles.briefReplay,
                    brief.speaking && styles.briefReplayOn,
                    pressed && { opacity: 0.85 },
                  ]}
                  hitSlop={6}
                >
                  {brief.speaking ? (
                    <WaveBars
                      active
                      bars={5}
                      height={14}
                      barWidth={2.5}
                      gap={2}
                      color={colors.ink}
                      activeColor={colors.vermilion}
                    />
                  ) : (
                    <VolumeIcon size={16} />
                  )}
                  <Text style={styles.briefReplayText}>{brief.speaking ? 'Stop' : 'Replay'}</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={styles.briefText}>{brief.text}</Text>
            {brief.textAlt ? (
              <Text style={styles.briefAlt} numberOfLines={2}>
                {brief.textAlt}
              </Text>
            ) : null}
            {ifThen ? (
              <Text style={styles.briefCue} numberOfLines={2}>
                “{ifThen}”
              </Text>
            ) : null}
            {focusText ? (
              <Text style={styles.briefFocus} numberOfLines={2} testID="today-focus-line">
                <Text style={styles.briefFocusLabel}>YOUR FOCUS · </Text>
                {focusText}
              </Text>
            ) : null}
            {brief.loading ? (
              <View style={styles.briefLoading}>
                <ActivityIndicator size="small" color={colors.indigo} />
                <Text style={styles.briefLoadingText}>Ollie is thinking…</Text>
              </View>
            ) : !brief.audioUrl ? (
              <Text style={styles.briefNoVoice}>Ollie’s voice is unavailable right now — his line is above.</Text>
            ) : null}
          </View>
        </Reveal>

        {/* Compact stats: streak, weekly minutes, active-skill Elo + rank, season day progress */}
        <Reveal delay={150} y={8}>
          <View style={styles.statsCard} testID="today-stats">
            <View style={styles.statCell}>
              <Text style={styles.statLabel} numberOfLines={1}>STREAK</Text>
              <View style={styles.statValueRow}>
                <Flame size={12} color={colors.vermilion} inner={colors.marigoldLight} />
                <Text style={[styles.statValue, styles.statValueInRow]} numberOfLines={1}>{streakCurrent}</Text>
              </View>
            </View>
            <View style={styles.statDivider} />
            <View style={[styles.statCell, styles.statCellWide]}>
              <Text style={styles.statLabel} numberOfLines={1}>THIS WEEK</Text>
              <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {activeWeekMinutes}/{activeWeekTarget} min
              </Text>
              <View style={styles.statTrack}>
                <View style={[styles.statFill, { width: `${Math.round(activeWeekPct * 100)}%` }]} />
              </View>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statLabel} numberOfLines={1}>
                {activeEloRank != null ? `ELO · #${activeEloRank}` : 'ELO'}
              </Text>
              <Text style={styles.statValue} numberOfLines={1}>
                {activeEloValue}
              </Text>
            </View>
            <View style={styles.statDivider} />
            <View style={styles.statCell}>
              <Text style={styles.statLabel} numberOfLines={1}>SEASON {today.seasonNo}</Text>
              <Text style={styles.statValue} numberOfLines={1}>Day {today.seasonDay}/5</Text>
              <View style={styles.seasonDots}>
                {[1, 2, 3, 4, 5].map((day) => {
                  const status = seasonStatusByDay.get(day);
                  const done = status
                    ? status === 'done' || status === 'bonus'
                    : day < today.seasonDay;
                  const todayDot = status ? status === 'today' : day === today.seasonDay;
                  const uturn = status === 'uturn';
                  return (
                    <View
                      key={day}
                      style={[
                        styles.seasonDot,
                        done && styles.seasonDotDone,
                        uturn && styles.seasonDotUturn,
                        todayDot && styles.seasonDotToday,
                      ]}
                    />
                  );
                })}
              </View>
            </View>
          </View>
          {streakBadges.length > 0 ? (
            <View style={styles.streakStateRow} testID="today-streak-states">
              {streakBadges.map((badge) => (
                <View
                  key={badge.key}
                  style={[
                    styles.streakStatePill,
                    badge.tone === 'leaf' && styles.streakStateLeaf,
                    badge.tone === 'marigold' && styles.streakStateMarigold,
                  ]}
                >
                  <Text
                    style={[
                      styles.streakStateText,
                      badge.tone === 'leaf' && styles.streakStateTextLeaf,
                      badge.tone === 'neutral' && styles.streakStateTextNeutral,
                    ]}
                  >
                    {badge.label}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
        </Reveal>

        {/* Your shelf strip — skills, weekly minutes vs target, Elo and latest proof state */}
        <View style={styles.shelfHead}>
          <View style={styles.shelfTitleRow}>
            <Star4 size={14} />
            <Text style={styles.shelfTitle}>Your shelf</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.navigate('/skills')}
            hitSlop={10}
          >
            <Text style={styles.shelfLink}>All skills</Text>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.stripContent}
          style={styles.strip}
        >
          {skills.map((skill) => {
            const v = skillTheme(skill.themeKey);
            const isSelected = skill.id === selectedId;
            const inkColor = isSelected ? v.ink : colors.ink;
            const pendingThis = selectingId === skill.id;
            const todayLabel = skill.todayHasProof
              ? 'Proof in'
              : skill.todayCheckinId
                ? 'Logged'
                : skill.scheduledToday
                  ? 'Today'
                  : 'Rest day';
            const pct = skill.weeklyTargetMinutes > 0 ? Math.min(1, skill.minutesThisWeek / skill.weeklyTargetMinutes) : 0;
            return (
              <PressBounce
                key={skill.id}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${skill.name}, ${skill.minutesThisWeek} of ${skill.weeklyTargetMinutes} minutes this week`}
                onPress={() => void chooseSkill(skill.id)}
                disabled={selectingId !== null}
                scaleTo={0.95}
                style={[
                  styles.skillTile,
                  { backgroundColor: isSelected ? v.bg : v.soft },
                  isSelected ? shadows.card : shadows.cardSmall,
                ]}
              >
                <View style={styles.skillTileTop}>
                  <View style={styles.glyphPlate}>
                    <SkillGlyph icon={skill.icon} size={15} />
                  </View>
                  <Text style={[styles.skillName, { color: inkColor }]} numberOfLines={1}>
                    {skill.name}
                  </Text>
                  {pendingThis ? (
                    <ActivityIndicator size="small" color={inkColor} />
                  ) : isSelected ? (
                    <View style={styles.selectedMark}>
                      <CheckIcon size={9} color={colors.ink} strokeWidth={3.2} />
                    </View>
                  ) : skill.todayHasProof ? (
                    <LeafCheck size={15} />
                  ) : null}
                </View>
                <View style={[styles.tileTrack, { borderColor: inkColor }]}>
                  <View
                    style={[
                      styles.tileFill,
                      { width: `${Math.round(pct * 100)}%`, backgroundColor: isSelected ? v.accent : v.bg },
                    ]}
                  />
                </View>
                <View style={styles.tileMetaRow}>
                  <Text style={[styles.skillMeta, { color: inkColor }]} numberOfLines={1}>
                    {skill.minutesThisWeek}/{skill.weeklyTargetMinutes} min
                  </Text>
                  {skill.lastProofScore != null ? (
                    <Text style={[styles.skillScore, { color: inkColor }]} numberOfLines={1}>
                      {skill.lastProofScore.toFixed(1)} last
                    </Text>
                  ) : null}
                </View>
                <View style={styles.skillTileBottom}>
                  <Text style={[styles.skillElo, { color: inkColor }]} numberOfLines={1}>
                    Elo {eloRatingOrStart(skill.elo?.rating)}
                  </Text>
                  <Text style={[styles.skillToday, { color: inkColor }]} numberOfLines={1}>
                    {todayLabel}
                  </Text>
                </View>
              </PressBounce>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a skill"
            onPress={() => router.navigate('/skills')}
            style={({ pressed }) => [styles.addTile, pressed && { opacity: 0.7 }]}
          >
            <PlusIcon size={18} color={colors.cream} />
            <Text style={styles.addTileText}>Add skill</Text>
          </Pressable>
        </ScrollView>

        {bootstrap.creditsExhausted ? (
          <View style={{ marginTop: 10 }}>
            <NoticeBanner
              tone="warn"
              message="Ollie's voice credits are exhausted right now. Practice logs still work; scoring may be delayed."
            />
          </View>
        ) : null}

        {/* CTA zone */}
        <View style={styles.ctaZone}>
          {selectError ? <ErrorBanner message={selectError} /> : null}

          {isRest ? (
            <>
              <Reveal delay={220} y={10}>
                <Btn
                  testID="today-talk-ollie"
                  label="Talk to Ollie"
                  onPress={() => openOllie({ surface: 'coach' })}
                  icon={<MicIcon size={22} color={colors.ink} />}
                />
              </Reveal>
              <Reveal delay={260} y={10}>
                <View style={styles.slip} testID="today-rest-card">
                  <View style={styles.slipHead}>
                    <LeafCheck size={20} />
                    <Text style={styles.slipTitle}>Enjoy your rest day</Text>
                  </View>
                  <Text style={styles.slipBody}>No practice needed today. Your streak is safe.</Text>
                  {nextPractice ? (
                    <View style={styles.nextBox} testID="today-next-practice">
                      <Text style={styles.nextKicker}>NEXT SCHEDULED PRACTICE</Text>
                      <Text style={styles.nextText}>
                        {nextPractice.skillName} · {nextPractice.dayLabel}, {nextPractice.time}
                      </Text>
                    </View>
                  ) : null}
                  {cta.secondary ? (
                    <Btn
                      testID="today-log-cta"
                      label={cta.secondary.label}
                      variant="secondary"
                      size="md"
                      onPress={cta.secondary.onPress}
                      style={{ marginTop: 10 }}
                    />
                  ) : null}
                </View>
              </Reveal>
              {otherProofNote ? (
                <View style={{ marginTop: 10 }}>
                  <NoticeBanner message={otherProofNote} />
                </View>
              ) : null}
              {cta.note ? <Text style={styles.ctaNote}>{cta.note}</Text> : null}
            </>
          ) : (
            <>
              {cta.primary ? (
                <Reveal delay={220} y={10}>
                  <Btn
                    testID={cta.primary.label.toLowerCase().startsWith('log') ? 'today-log-cta' : 'today-primary-cta'}
                    label={cta.primary.label}
                    onPress={cta.primary.onPress}
                    icon={primaryHasMic ? <MicIcon size={22} color={colors.ink} /> : undefined}
                  />
                </Reveal>
              ) : null}

              <Reveal delay={260} y={10}>
                <Btn
                  testID="today-talk-ollie"
                  label="Talk to Ollie"
                  variant="secondary"
                  onPress={() => openOllie({ surface: 'coach' })}
                  icon={<MicIcon size={22} color={colors.ink} />}
                  style={cta.primary ? { marginTop: 10 } : undefined}
                />
              </Reveal>

              {showTwoMin ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openLog('rescue=1')}
                  style={styles.centerLink}
                  hitSlop={10}
                >
                  <Text style={styles.lightLink}>
                    Short on time? Try the {today.twoMinPlan.minutes}-minute version
                  </Text>
                </Pressable>
              ) : null}

              {cta.secondary ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={cta.secondary.onPress}
                  style={styles.centerLink}
                  hitSlop={10}
                >
                  <Text style={styles.lightLink}>{cta.secondary.label}</Text>
                </Pressable>
              ) : null}

              {otherProofNote ? (
                <View style={{ marginTop: 12 }}>
                  <NoticeBanner message={otherProofNote} />
                </View>
              ) : null}

              {cta.panel === 'sealed' ? (
                <View style={styles.slip}>
                  <View style={styles.slipHead}>
                    <Star4 size={18} />
                    <Text style={styles.slipTitle}>Waiting for a Crewmate</Text>
                  </View>
                  <Text style={styles.slipBody}>Ollie will score it once a Crewmate vouches.</Text>
                </View>
              ) : null}

              {cta.panel === 'technical' ? (
                <View style={styles.slip}>
                  <Text style={styles.slipTitle}>Ollie couldn&apos;t score this yet</Text>
                  <Text style={styles.slipBody}>It&apos;s a hiccup on our side. Your proof is saved.</Text>
                  {today.proof?.id ? (
                    <>
                      <Btn
                        label={retrying ? 'Trying again…' : 'Try again'}
                        variant="indigo"
                        size="md"
                        loading={retrying}
                        onPress={() => void handleRetry(today.proof!.id)}
                        style={{ marginTop: 12 }}
                      />
                      {retryError ? <Text style={styles.slipError}>{retryError}</Text> : null}
                    </>
                  ) : null}
                </View>
              ) : null}

              {cta.note ? <Text style={styles.ctaNote}>{cta.note}</Text> : null}
            </>
          )}
        </View>
      </View>

      {/* Paper sheet: today's activities + recent practice */}
      <View style={styles.sheet}>
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>Today&apos;s activities</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push(
                `/activity-new?kind=skill${selectedId ? `&skillId=${encodeURIComponent(selectedId)}` : ''}`,
              )
            }
            hitSlop={10}
          >
            <Text style={styles.sectionLink}>+ Plan</Text>
          </Pressable>
        </View>

        {actError ? (
          <ErrorBanner
            message={actError}
            onRetry={() => {
              setActLoading(true);
              void loadActivities();
            }}
          />
        ) : null}
        {actLoading && activities.length === 0 ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.indigo} />
            <Text style={styles.loadingText}>Loading today&apos;s activities…</Text>
          </View>
        ) : todayActivities.length === 0 && !actError ? (
          <Card tone="paper">
            <Txt variant="bodyMedium">Nothing planned for today.</Txt>
            <Txt variant="small" style={{ marginTop: 3 }}>
              {activities.length > 0
                ? 'Activities you answered “Not today” or “Not coming” are tucked away until you change them in Crew.'
                : 'Set a time for a skill session or plan a Crew activity.'}
            </Txt>
          </Card>
        ) : (
          todayActivities.map((activity) => (
            <ActivityCard
              key={activity.id}
              activity={activity}
              onChanged={updateActivity}
              callReady={callReady}
              onDoNow={(a) =>
                router.push(a.skillId ? `/log?skillId=${encodeURIComponent(a.skillId)}` : '/log')
              }
            />
          ))
        )}

        {recent.length > 0 ? (
          <>
            <View style={[styles.sectionHead, { marginTop: 24 }]}>
              <View style={styles.shelfTitleRow}>
                <Text style={styles.sectionTitle}>Recent practice</Text>
              </View>
            </View>
            <Card padded={false} style={{ overflow: 'hidden' }}>
              {recent.slice(0, 4).map((session, index) => {
                const statusTone =
                  session.status === 'scored'
                    ? 'leaf'
                    : session.status === 'needs_witness'
                      ? 'marigold'
                      : session.status === 'rejected'
                        ? 'vermilion'
                        : 'neutral';
                const statusText =
                  session.status === 'scored'
                    ? 'Scored'
                    : session.status === 'needs_witness'
                      ? 'Crewmate'
                      : session.status === 'rejected'
                        ? 'Not used'
                        : session.status === 'pending'
                          ? 'Scoring'
                          : 'Practice';
                const row = (
                  <View style={[styles.recentRow, index < Math.min(recent.length, 4) - 1 && styles.recentRowBorder]}>
                    {session.photoUrl ? (
                      <Image source={{ uri: session.photoUrl }} style={styles.recentPhoto} />
                    ) : (
                      <View style={[styles.recentIcon, { backgroundColor: visual.soft }]}>
                        <SkillGlyph icon={selectedSkill?.icon ?? today.skillIcon} size={22} />
                      </View>
                    )}
                    <View style={styles.flex}>
                      <Text style={styles.recentTitle} numberOfLines={1}>
                        {session.minutes} min · {EVENT_TITLES[session.event]?.replace(/\.$/, '') ?? session.event}
                      </Text>
                      <Text style={styles.recentNote} numberOfLines={1}>
                        {session.note?.trim() ? session.note.trim() : session.proofDate}
                        {session.isBonus ? ' · Bonus' : ''}
                        {session.isRescue ? ' · Rescue' : ''}
                      </Text>
                    </View>
                    {session.proofScore != null ? (
                      <Badge label={session.proofScore.toFixed(1)} tone="leaf" />
                    ) : (
                      <Badge label={statusText} tone={statusTone} />
                    )}
                  </View>
                );
                return session.proofId ? (
                  <Pressable
                    key={`${session.proofId}-${index}`}
                    accessibilityRole="button"
                    onPress={() => openReceipt(session.proofId as string)}
                  >
                    {row}
                  </Pressable>
                ) : (
                  <View key={`${session.proofDate}-${index}`}>{row}</View>
                );
              })}
            </Card>
          </>
        ) : null}

        <Text style={styles.footNote}>
          {formatMinutes(selectedSkill?.minutesThisWeek ?? 0)} practised this week
          {recent[0]
            ? ` · Last logged ${formatRelativeTime(recent[0].proofDate ? `${recent[0].proofDate}T12:00:00+05:30` : '')}`
            : ''}
        </Text>
      </View>
      </TabFocusFade>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenContent: { paddingHorizontal: 0 },
  heroZone: { paddingHorizontal: 20 },

  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  avatarBtn: { position: 'relative' },
  streakBubble: {
    position: 'absolute',
    right: -8,
    bottom: -6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 2,
    minWidth: 28,
    justifyContent: 'center',
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.marigold,
  },
  streakBubbleText: { fontFamily: fonts.bold, fontSize: 11.5, lineHeight: 14, color: colors.ink },

  reminderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginTop: 5,
    backgroundColor: colors.marigold,
    borderWidth: 2.2,
    borderColor: colors.ink,
    borderRadius: 12,
    paddingLeft: 9,
    paddingRight: 4,
    paddingVertical: 4,
    ...shadows.cardSmall,
  },
  reminderText: { flex: 1, fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15.5, color: colors.ink },
  reminderStrong: { fontFamily: fonts.display, fontWeight: '700', fontSize: 13.5, color: colors.ink },
  reminderClose: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },

  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  heroOwl: { width: 80, height: 78, alignItems: 'center', justifyContent: 'center' },
  archRings: {
    position: 'absolute',
    top: -17,
    left: -16,
    width: 112,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroCopy: { flex: 1, minWidth: 0 },
  tonePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    maxWidth: '100%',
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.indigoDeep,
    paddingHorizontal: 8,
    paddingVertical: 3,
    marginBottom: 4,
  },
  toneDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: colors.leaf },
  toneDotLive: { backgroundColor: colors.marigold },
  toneText: { flexShrink: 1, fontFamily: fonts.bold, fontSize: 11, color: colors.cream, letterSpacing: 0.2 },
  briefCard: {
    marginTop: 8,
    borderWidth: 2.2,
    borderColor: colors.ink,
    borderRadius: 15,
    backgroundColor: colors.cream,
    paddingHorizontal: 10,
    paddingVertical: 5,
    ...shadows.card,
  },
  briefHead: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  briefOwl: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.butter,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  briefKicker: { fontFamily: fonts.bold, fontSize: 9.5, letterSpacing: 1.1, color: colors.vermilionDeep },
  briefSub: { fontFamily: fonts.semibold, fontSize: 10.5, color: colors.inkSoft, marginTop: 1 },
  briefReplay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.marigoldSoft,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  briefReplayOn: { backgroundColor: colors.marigold },
  briefReplayText: { fontFamily: fonts.bold, fontSize: 11, color: colors.ink },
  briefText: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 16.5, color: colors.ink, marginTop: 4 },
  briefAlt: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 14.5, color: colors.inkSoft, marginTop: 2 },
  briefCue: {
    fontFamily: fonts.displayItalic,
    fontSize: 12,
    lineHeight: 15,
    color: colors.indigo,
    marginTop: 3,
  },
  briefFocus: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.ink,
    marginTop: 3,
  },
  briefFocusLabel: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    letterSpacing: 0.8,
    color: colors.vermilionDeep,
  },
  briefNoVoice: { fontFamily: fonts.medium, fontSize: 10.5, color: colors.inkSoft, marginTop: 3 },
  briefLoading: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  briefLoadingText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.inkSoft },

  statsCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 6,
    backgroundColor: colors.cream,
    borderWidth: 2.2,
    borderColor: colors.ink,
    borderRadius: 15,
    paddingVertical: 4,
    paddingHorizontal: 4,
    ...shadows.cardSmall,
  },
  statCell: { flex: 1, minWidth: 0, paddingHorizontal: 6, justifyContent: 'center' },
  statCellWide: { flex: 1.25 },
  statDivider: { width: 1.5, backgroundColor: 'rgba(27,26,47,0.14)', marginVertical: 3 },
  statLabel: {
    fontFamily: fonts.bold,
    fontSize: 9,
    lineHeight: 12,
    letterSpacing: 0.6,
    color: colors.inkSoft,
  },
  statValueRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 2 },
  statValue: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 14.5,
    lineHeight: 18,
    color: colors.ink,
    marginTop: 2,
  },
  statValueInRow: { marginTop: 0 },
  statTrack: {
    height: 4,
    borderRadius: 2,
    borderWidth: 1.2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
    marginTop: 3,
  },
  statFill: { height: '100%', backgroundColor: colors.marigold, borderRadius: 2 },
  seasonDots: { flexDirection: 'row', gap: 2, marginTop: 4, alignItems: 'center' },
  seasonDot: { flex: 1, height: 4, borderRadius: 2, backgroundColor: 'rgba(27,26,47,0.16)' },
  seasonDotDone: { backgroundColor: colors.leaf },
  seasonDotUturn: { backgroundColor: colors.leafDeep },
  seasonDotToday: { backgroundColor: colors.marigold },
  streakStateRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  streakStatePill: {
    borderWidth: 1.8,
    borderColor: colors.ink,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    backgroundColor: colors.paper,
  },
  streakStateLeaf: { backgroundColor: colors.leafSoft },
  streakStateMarigold: { backgroundColor: colors.marigoldSoft },
  streakStateText: { fontFamily: fonts.bold, fontSize: 10.5, lineHeight: 13.5, color: colors.ink },
  streakStateTextLeaf: { color: colors.leafDeep },
  streakStateTextNeutral: { color: colors.inkSoft },

  skillLine: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 },
  skillLineGlyph: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.6,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillLineText: {
    flexShrink: 1,
    fontFamily: fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    letterSpacing: 0.2,
    color: colors.marigoldLight,
  },
  issueTag: {
    marginLeft: 'auto',
    backgroundColor: colors.marigold,
    borderWidth: 1.8,
    borderColor: colors.ink,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  issueTagText: { fontFamily: fonts.bold, fontSize: 10, lineHeight: 13, color: colors.ink, letterSpacing: 0.2 },
  eventTitle: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 26,
    lineHeight: 28,
    letterSpacing: -0.5,
    color: colors.cream,
    marginTop: 2,
  },

  ctaZone: { marginTop: 12 },
  centerLink: { alignSelf: 'center', marginTop: 10, paddingHorizontal: 8, paddingVertical: 2 },
  lightLink: {
    fontFamily: fonts.semibold,
    fontSize: 14.5,
    lineHeight: 20,
    color: colors.cream,
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
  ctaNote: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 19,
    color: 'rgba(251,241,222,0.86)',
    textAlign: 'center',
    marginTop: 10,
  },

  slip: {
    backgroundColor: colors.cream,
    borderWidth: 2.2,
    borderColor: colors.ink,
    borderRadius: 18,
    padding: 12,
    marginTop: 10,
    ...shadows.cardSmall,
  },
  slipHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  slipTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 17, lineHeight: 22, color: colors.ink },
  slipBody: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19, color: colors.inkSoft, marginTop: 3 },
  slipError: { fontFamily: fonts.semibold, fontSize: 13, marginTop: 8, color: colors.vermilionDeep },
  nextBox: {
    marginTop: 9,
    paddingTop: 8,
    borderTopWidth: 1.5,
    borderTopColor: 'rgba(27,26,47,0.14)',
  },
  nextKicker: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    lineHeight: 12,
    letterSpacing: 0.8,
    color: colors.vermilionDeep,
  },
  nextText: { fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 18, color: colors.ink, marginTop: 2 },

  shelfHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 4,
  },
  shelfTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  shelfTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 17, lineHeight: 20, color: colors.cream },
  shelfLink: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.cream,
    textDecorationLine: 'underline',
  },
  strip: { marginHorizontal: -20 },
  stripContent: { paddingHorizontal: 20, paddingBottom: 4, paddingTop: 2, gap: 10 },
  skillTile: {
    width: 142,
    borderRadius: 15,
    borderWidth: 2.2,
    borderColor: colors.ink,
    padding: 9,
  },
  skillTileTop: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 24 },
  glyphPlate: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 1.8,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedMark: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.8,
    borderColor: colors.ink,
    backgroundColor: colors.marigold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillName: { flex: 1, fontFamily: fonts.display, fontWeight: '700', fontSize: 15, lineHeight: 18 },
  tileTrack: {
    height: 6,
    borderRadius: 3,
    borderWidth: 1.4,
    backgroundColor: 'rgba(251,241,222,0.55)',
    overflow: 'hidden',
    marginTop: 5,
  },
  tileFill: { height: '100%', borderRadius: 2 },
  tileMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    marginTop: 3,
  },
  skillMeta: { fontFamily: fonts.medium, fontSize: 10.5, lineHeight: 14, opacity: 0.85 },
  skillScore: { fontFamily: fonts.bold, fontSize: 10.5, lineHeight: 14, opacity: 0.95 },
  skillTileBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    gap: 4,
  },
  skillElo: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 14, opacity: 0.95 },
  skillToday: { fontFamily: fonts.semibold, fontSize: 10, lineHeight: 14, opacity: 0.8 },
  addTile: {
    width: 84,
    minHeight: 91,
    borderRadius: 15,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: 'rgba(251,241,222,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  addTileText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.cream },


  sheet: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
    borderRightWidth: 2.5,
    borderColor: colors.ink,
    marginTop: 20,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 24,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginBottom: 12,
  },
  sectionTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 21, lineHeight: 26, color: colors.ink },
  sectionLink: {
    fontFamily: fonts.semibold,
    fontSize: 13.5,
    color: colors.indigo,
    textDecorationLine: 'underline',
  },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, marginBottom: 10 },
  loadingText: { fontFamily: fonts.medium, fontSize: 14, color: colors.inkSoft },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 13, paddingVertical: 11 },
  recentRowBorder: { borderBottomWidth: 1.5, borderBottomColor: 'rgba(27,26,47,0.14)' },
  recentPhoto: { width: 42, height: 42, borderRadius: 12, borderWidth: 2, borderColor: colors.ink },
  recentIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recentTitle: { fontFamily: fonts.semibold, fontSize: 15.5, lineHeight: 20, color: colors.ink },
  recentNote: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.inkSoft, marginTop: 1 },
  footNote: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.inkSoft,
    textAlign: 'center',
    marginTop: 22,
  },
});
