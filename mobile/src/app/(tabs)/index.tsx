import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  EmptyState,
  ErrorBanner,
  NoticeBanner,
  Screen,
} from '@/components/ui';
import { ActivityCard } from '@/components/ActivityCard';
import { CheckIcon, CloseIcon, LeafCheck, MicIcon, PlusIcon, VolumeIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { OllieStamp } from '@/components/painted/Ollie';
import { Flame, Star4 } from '@/components/painted/Motifs';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { CountUp, PressBounce, Reveal, TabFocusFade, WaveBars } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { useOllieChat } from '@/state/ollieChat';
import { useOllieVoice } from '@/state/ollieVoice';
import { OllieAssistantPill } from '@/components/ollie/OllieAssistantPill';
import { KaraokeText } from '@/components/ollie/KaraokeText';
import { useOllieBrief } from '@/components/ollie/useOllieBrief';
import { buildBriefFallback } from '@/lib/ollie';
import { hasDismissedReminder, markReminderDismissed } from '@/lib/reminderStore';
import { formatMinutes, formatRelativeTime, formatTimeLabel } from '@/lib/format';
import { eloRatingOrStart } from '@/lib/elo';
import { rememberSkillOrigin } from '@/state/skillMorph';
import { rememberOllieOrigin } from '@/state/ollieMorph';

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
  const tileRefs = useRef<Record<string, React.ComponentRef<typeof View> | null>>({});
  const ollieWrapRef = useRef<React.ComponentRef<typeof View> | null>(null);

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

  /* Hero Ollie pill measures itself, then the chat sheet morphs out of that exact rect. */
  const openOllieFromHero = () => {
    const go = () => openOllie({ surface: 'coach' });
    const node = ollieWrapRef.current;
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) rememberOllieOrigin({ x, y, width, height });
        go();
      });
    } else {
      go();
    }
  };

  /* Shared-element open: selected shelf tile measures itself, records its rect, then pushes detail. */
  const openSkillFromTile = (skill: SkillSummary) => {
    const go = () => router.push(`/skill/${encodeURIComponent(skill.id)}` as never);
    const node = tileRefs.current[skill.id];
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) {
          rememberSkillOrigin(skill.id, { x, y, width, height, radius: 18 });
        }
        go();
      });
    } else {
      go();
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

  const primaryTestId =
    cta.primary && (cta.primary.label.toLowerCase().startsWith('log') || cta.primary.label === 'Log more practice')
      ? 'today-log-cta'
      : 'today-primary-cta';

  return (
    <Screen bottomPad={84} background={colors.cream} contentStyle={styles.screenContent}>
      <TabFocusFade>
        <View style={styles.page}>
          <View style={styles.topRow}>
            <Wordmark size={30} color={colors.ink} dot={colors.marigold} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open your profile"
              onPress={() => router.navigate('/you')}
              hitSlop={10}
              style={styles.avatarBtn}
            >
              <Avatar name={displayName} color={profile.avatarColor} size={40} />
              <View style={styles.streakBubble}>
                <Flame size={12} color={colors.vermilionDeep} inner={colors.butter} />
                <Text style={styles.streakBubbleText}>{streakCurrent}</Text>
              </View>
            </Pressable>
          </View>

          {/* Attention strip only when practice is due and not dismissed. */}
          {showReminder ? (
            <View style={styles.reminderBanner} testID="today-reminder-banner">
              <Star4 size={15} color={colors.ink} />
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

          {/* One calm pastel hero owns the page: meta, Ollie entry, headline, brief, primary action. */}
          <Reveal delay={40} y={10}>
            <View style={styles.heroCard}>
              <View pointerEvents="none" style={styles.heroDecorA} />
              <View pointerEvents="none" style={styles.heroDecorB} />

              <View style={styles.heroMetaRow}>
                <View style={styles.heroGlyph}>
                  <SkillGlyph icon={selectedSkill?.icon ?? today.skillIcon} size={14} />
                </View>
                <Text style={styles.heroSkillName} numberOfLines={1}>
                  {selectedSkill?.name ?? 'Today'}
                </Text>
                <Text style={styles.heroMetaDot}>·</Text>
                <Text style={styles.heroIssue} numberOfLines={1}>
                  Issue {String(today.issueNo).padStart(2, '0')} · Day {today.seasonDay}
                </Text>
              </View>

              <View style={styles.heroHeadRow}>
                <Text
                  style={styles.eventTitle}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.72}
                >
                  {EVENT_TITLES[today.event] ?? today.event}
                </Text>
              </View>

              <View style={styles.heroPillRow}>
                <View
                  ref={ollieWrapRef}
                  collapsable={false}
                >
                  <OllieAssistantPill
                    tone={ollieTone}
                    onPress={openOllieFromHero}
                    pulsing={heroPulsing}
                    testID="today-ollie-tone"
                    accessibilityLabel={`${ollieTone} Talk to Ollie`}
                  />
                </View>
              </View>

              <View style={styles.briefBlock} testID="today-ollie-brief">
                <View style={styles.briefHead}>
                  <OllieStamp size={24} />
                  <View style={styles.flex}>
                    <Text style={styles.briefKicker}>OLLIE&apos;S BRIEF</Text>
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
                      style={({ pressed }) => [styles.briefReplay, pressed && { opacity: 0.6 }]}
                      hitSlop={8}
                    >
                      {brief.speaking ? (
                        <WaveBars
                          active
                          bars={5}
                          height={14}
                          barWidth={2.5}
                          gap={2}
                          color={colors.ink}
                          activeColor={colors.vermilionDeep}
                        />
                      ) : (
                        <VolumeIcon size={16} color={colors.indigoDeep} />
                      )}
                      <Text style={styles.briefReplayText}>{brief.speaking ? 'Stop' : 'Replay'}</Text>
                    </Pressable>
                  ) : null}
                </View>
                <KaraokeText
                  text={brief.text}
                  active={brief.speaking && Boolean(brief.audioUrl)}
                  style={styles.briefText}
                />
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
                  <View style={styles.briefFocusBlock}>
                    <Text style={styles.briefFocus} numberOfLines={2} testID="today-focus-line">
                      <Text style={styles.briefFocusLabel}>YOUR FOCUS · </Text>
                      {focusText}
                    </Text>
                  </View>
                ) : null}
                {brief.loading ? (
                  <View style={styles.briefLoading}>
                    <ActivityIndicator size="small" color={colors.indigoDeep} />
                    <Text style={styles.briefLoadingText}>Ollie is thinking…</Text>
                  </View>
                ) : !brief.audioUrl ? (
                  <Text style={styles.briefNoVoice}>Ollie’s voice is unavailable right now — his line is above.</Text>
                ) : null}
              </View>

              {selectError ? (
                <View style={{ marginTop: 10 }}>
                  <ErrorBanner message={selectError} />
                </View>
              ) : null}

              <View style={styles.heroActions}>
                {isRest ? (
                  cta.secondary ? (
                    <Btn
                      testID="today-log-cta"
                      label={cta.secondary.label}
                      variant="primary"
                      size="lg"
                      onPress={cta.secondary.onPress}
                    />
                  ) : null
                ) : cta.primary ? (
                  <Btn
                    testID={primaryTestId}
                    label={cta.primary.label}
                    onPress={cta.primary.onPress}
                    icon={primaryHasMic ? <MicIcon size={20} color={colors.white} /> : undefined}
                  />
                ) : null}

                {showTwoMin ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openLog('rescue=1')}
                    style={styles.heroLink}
                    hitSlop={10}
                  >
                    <Text style={styles.heroLinkText}>
                      Short on time? Try the {today.twoMinPlan.minutes}-minute version
                    </Text>
                  </Pressable>
                ) : null}

                {!isRest && cta.secondary ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={cta.secondary.onPress}
                    style={styles.heroLink}
                    hitSlop={10}
                  >
                    <Text style={styles.heroLinkText}>{cta.secondary.label}</Text>
                  </Pressable>
                ) : null}

                {cta.note ? <Text style={styles.heroNote}>{cta.note}</Text> : null}
              </View>
            </View>
          </Reveal>

          {isRest ? (
            <Reveal delay={100} y={10}>
              <View style={styles.restCard} testID="today-rest-card">
                <View style={styles.restHead}>
                  <LeafCheck size={20} />
                  <Text style={styles.restTitle}>Enjoy your rest day</Text>
                </View>
                <Text style={styles.restBody}>No practice needed today. Your streak is safe.</Text>
                {nextPractice ? (
                  <View style={styles.nextRow} testID="today-next-practice">
                    <Text style={styles.nextKicker}>NEXT SCHEDULED PRACTICE</Text>
                    <Text style={styles.nextText}>
                      {nextPractice.skillName} · {nextPractice.dayLabel}, {nextPractice.time}
                    </Text>
                  </View>
                ) : null}
              </View>
            </Reveal>
          ) : null}

          {otherProofNote ? (
            <View style={{ marginTop: 12 }}>
              <NoticeBanner message={otherProofNote} />
            </View>
          ) : null}

          {!isRest && cta.panel === 'sealed' ? (
            <View style={styles.infoCard}>
              <View style={styles.infoHead}>
                <Star4 size={16} color={colors.marigold} />
                <Text style={styles.infoTitle}>Waiting for a Crewmate</Text>
              </View>
              <Text style={styles.infoBody}>Ollie will score it once a Crewmate vouches.</Text>
            </View>
          ) : null}

          {!isRest && cta.panel === 'technical' ? (
            <View style={styles.infoCard}>
              <Text style={styles.infoTitle}>Ollie couldn&apos;t score this yet</Text>
              <Text style={styles.infoBody}>It&apos;s a hiccup on our side. Your proof is saved.</Text>
              {today.proof?.id ? (
                <>
                  <Btn
                    label={retrying ? 'Trying again…' : 'Try again'}
                    variant="secondary"
                    size="md"
                    loading={retrying}
                    onPress={() => void handleRetry(today.proof!.id)}
                    style={{ marginTop: 10 }}
                  />
                  {retryError ? <Text style={styles.slipError}>{retryError}</Text> : null}
                </>
              ) : null}
            </View>
          ) : null}

          {/* Calm stats strip */}
          <Reveal delay={120} y={10}>
            <View style={styles.statsCard} testID="today-stats">
              <View style={styles.statCell}>
                <Text style={styles.statLabel} numberOfLines={1}>STREAK</Text>
                <View style={styles.statValueRow}>
                  <Flame size={13} color={colors.vermilion} inner={colors.butter} />
                  <CountUp value={streakCurrent} decimals={0} duration={700} delay={120} style={styles.statValue} />
                </View>
              </View>
              <View style={styles.statDivider} />
              <View style={[styles.statCell, styles.statCellWide]}>
                <Text style={styles.statLabel} numberOfLines={1}>THIS WEEK</Text>
                <Text
                  style={styles.statValue}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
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
                <CountUp value={activeEloValue} decimals={0} duration={800} delay={160} style={styles.statValue} />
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
                  <View key={badge.key} style={styles.streakStateItem}>
                    <View
                      style={[
                        styles.streakStateDot,
                        badge.tone === 'leaf' && styles.streakStateDotLeaf,
                        badge.tone === 'marigold' && styles.streakStateDotMarigold,
                      ]}
                    />
                    <Text
                      style={[
                        styles.streakStateText,
                        badge.tone === 'leaf' && styles.streakStateTextLeaf,
                        badge.tone === 'marigold' && styles.streakStateTextMarigold,
                      ]}
                    >
                      {badge.label}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Reveal>

          {/* Shelf strip — compact pastel tiles, peeking next card */}
          <View style={styles.shelfHead}>
            <Text style={styles.shelfTitle}>Your shelf</Text>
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
              const pendingThis = selectingId === skill.id;
              const todayLabel = skill.todayHasProof
                ? 'Proof in'
                : skill.todayCheckinId
                  ? 'Logged'
                  : skill.scheduledToday
                    ? 'Today'
                    : 'Rest day';
              const pct =
                skill.weeklyTargetMinutes > 0
                  ? Math.min(1, skill.minutesThisWeek / skill.weeklyTargetMinutes)
                  : 0;
              return (
                <View
                  key={skill.id}
                  ref={(node) => {
                    tileRefs.current[skill.id] = node;
                  }}
                  collapsable={false}
                >
                <PressBounce
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  accessibilityLabel={`${skill.name}, ${skill.minutesThisWeek} of ${skill.weeklyTargetMinutes} minutes this week`}
                  onPress={() => {
                    if (isSelected) openSkillFromTile(skill);
                    else void chooseSkill(skill.id);
                  }}
                  disabled={selectingId !== null}
                  scaleTo={0.95}
                  style={[
                    styles.skillTile,
                    { backgroundColor: v.bg },
                    isSelected && styles.skillTileSelected,
                    isSelected && shadows.cardSmall,
                  ]}
                >
                  <View style={styles.skillTileTop}>
                    <View style={styles.glyphPlate}>
                      <SkillGlyph icon={skill.icon} size={15} />
                    </View>
                    <Text style={styles.skillName} numberOfLines={1}>
                      {skill.name}
                    </Text>
                    {pendingThis ? (
                      <ActivityIndicator size="small" color={colors.ink} />
                    ) : isSelected ? (
                      <View style={styles.selectedMark}>
                        <CheckIcon size={9} color={colors.white} strokeWidth={3.2} />
                      </View>
                    ) : skill.todayHasProof ? (
                      <LeafCheck size={15} />
                    ) : null}
                  </View>
                  <View style={styles.tileTrack}>
                    <View style={[styles.tileFill, { width: `${Math.round(pct * 100)}%`, backgroundColor: v.accent }]} />
                  </View>
                  <View style={styles.tileMetaRow}>
                    <Text style={styles.skillMeta} numberOfLines={1}>
                      {skill.minutesThisWeek}/{skill.weeklyTargetMinutes} min
                    </Text>
                    {skill.lastProofScore != null ? (
                      <Text style={styles.skillScore} numberOfLines={1}>
                        {skill.lastProofScore.toFixed(1)} last
                      </Text>
                    ) : null}
                  </View>
                  <View style={styles.skillTileBottom}>
                    <Text style={styles.skillElo} numberOfLines={1}>
                      Elo {eloRatingOrStart(skill.elo?.rating)}
                    </Text>
                    <Text style={styles.skillToday} numberOfLines={1}>
                      {todayLabel}
                    </Text>
                  </View>
                </PressBounce>
                </View>
              );
            })}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a skill"
              onPress={() => router.navigate('/skills')}
              style={({ pressed }) => [styles.addTile, pressed && { opacity: 0.7 }]}
            >
              <PlusIcon size={18} color={colors.inkSoft} />
              <Text style={styles.addTileText}>Add skill</Text>
            </Pressable>
          </ScrollView>

          {bootstrap.creditsExhausted ? (
            <View style={{ marginTop: 12 }}>
              <NoticeBanner
                tone="warn"
                message="Ollie's voice credits are exhausted right now. Practice logs still work; scoring may be delayed."
              />
            </View>
          ) : null}

          {/* Today's activities */}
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
              <ActivityIndicator size="small" color={colors.indigoDeep} />
              <Text style={styles.loadingText}>Loading today&apos;s activities…</Text>
            </View>
          ) : todayActivities.length === 0 && !actError ? (
            <View style={styles.inlineEmpty} testID="today-activities-empty">
              <Text style={styles.inlineEmptyTitle}>Nothing planned for today.</Text>
              <Text style={styles.inlineEmptyBody}>
                {activities.length > 0
                  ? 'Activities you answered “Not today” or “Not coming” are tucked away until you change them in Crew.'
                  : 'Set a time for a skill session or plan a Crew activity.'}
              </Text>
            </View>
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
                <Text style={styles.sectionTitle}>Recent practice</Text>
              </View>
              <View style={styles.recentCard}>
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
                    <View
                      style={[
                        styles.recentRow,
                        index < Math.min(recent.length, 4) - 1 && styles.recentRowBorder,
                      ]}
                    >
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
              </View>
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
  page: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },

  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2, marginBottom: 12 },
  avatarBtn: { position: 'relative' },
  streakBubble: {
    position: 'absolute',
    right: -6,
    bottom: -5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 999,
    backgroundColor: colors.butter,
    borderWidth: 1,
    borderColor: colors.white,
    ...shadows.cardSmall,
  },
  streakBubbleText: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.ink },

  reminderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    backgroundColor: colors.butter,
    borderLeftWidth: 4,
    borderLeftColor: colors.vermilion,
    borderRadius: 14,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 8,
  },
  reminderText: { flex: 1, fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, color: colors.ink },
  reminderStrong: { fontFamily: fonts.semibold, fontWeight: '600' },
  reminderClose: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },

  /* One calm pastel hero — lavender owns the page, everything else stays white/paper. */
  heroCard: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: colors.lavender,
    borderRadius: 24,
    padding: 16,
    ...shadows.hero,
  },
  heroDecorA: {
    position: 'absolute',
    right: -46,
    top: -40,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(255,253,249,0.35)',
  },
  heroDecorB: {
    position: 'absolute',
    right: 48,
    bottom: -54,
    width: 108,
    height: 108,
    borderRadius: 54,
    backgroundColor: 'rgba(255,253,249,0.22)',
  },
  heroMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroGlyph: {
    width: 24,
    height: 24,
    borderRadius: 8,
    backgroundColor: 'rgba(255,253,249,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroSkillName: { fontFamily: fonts.bold, fontSize: 13.5, lineHeight: 18, color: colors.ink, flexShrink: 1 },
  heroMetaDot: { fontFamily: fonts.bold, fontSize: 13, color: 'rgba(39,40,56,0.45)' },
  heroIssue: { fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft },
  heroHeadRow: { marginTop: 10 },
  eventTitle: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 32,
    lineHeight: 36,
    letterSpacing: -0.7,
    color: colors.ink,
  },
  heroPillRow: { marginTop: 10, alignItems: 'flex-start' },

  briefBlock: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(39,40,56,0.12)' },
  briefHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  briefKicker: { fontFamily: fonts.bold, fontSize: 10, lineHeight: 13, letterSpacing: 0.9, color: colors.indigoDeep },
  briefSub: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 14, color: colors.inkSoft, marginTop: 1 },
  briefReplay: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, paddingVertical: 4 },
  briefReplayText: { fontFamily: fonts.bold, fontSize: 12, color: colors.indigoDeep },
  briefText: { fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 20.5, color: colors.ink, marginTop: 8 },
  briefAlt: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, marginTop: 3 },
  briefCue: { fontFamily: fonts.displayItalic, fontSize: 13, lineHeight: 18, color: colors.indigoDeep, marginTop: 6 },
  briefFocusBlock: { marginTop: 8, paddingTop: 7, borderTopWidth: 1, borderTopColor: 'rgba(39,40,56,0.10)' },
  briefFocus: { fontFamily: fonts.semibold, fontSize: 12.5, lineHeight: 17, color: colors.ink },
  briefFocusLabel: { fontFamily: fonts.bold, fontSize: 9.5, letterSpacing: 0.7, color: colors.inkSoft },
  briefLoading: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  briefLoadingText: { fontFamily: fonts.semibold, fontSize: 12, color: colors.inkSoft },
  briefNoVoice: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 15, color: colors.inkSoft, marginTop: 6 },
  heroActions: { marginTop: 14, gap: 4 },
  heroLink: { alignSelf: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  heroLinkText: {
    fontFamily: fonts.semibold,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.indigoDeep,
    textDecorationLine: 'underline',
    textAlign: 'center',
  },
  heroNote: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, color: colors.inkSoft, textAlign: 'center', marginTop: 2 },

  restCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 16,
    marginTop: 12,
    ...shadows.cardSmall,
  },
  restHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  restTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, lineHeight: 23, color: colors.ink },
  restBody: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19, color: colors.inkSoft, marginTop: 4 },
  nextRow: { marginTop: 10, paddingTop: 9, borderTopWidth: 1, borderTopColor: colors.hairline },
  nextKicker: { fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 12, letterSpacing: 0.7, color: colors.inkMuted },
  nextText: { fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 18, color: colors.ink, marginTop: 2 },

  infoCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.hairline,
    padding: 16,
    marginTop: 12,
    ...shadows.cardSmall,
  },
  infoHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  infoTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 17, lineHeight: 22, color: colors.ink },
  infoBody: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19, color: colors.inkSoft, marginTop: 4 },
  slipError: { fontFamily: fonts.semibold, fontSize: 13, marginTop: 8, color: colors.vermilionDeep },

  statsCard: {
    flexDirection: 'row',
    alignItems: 'stretch',
    marginTop: 16,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 20,
    paddingVertical: 10,
    paddingHorizontal: 6,
    ...shadows.cardSmall,
  },
  statCell: { flex: 1, minWidth: 0, paddingHorizontal: 6, justifyContent: 'center' },
  statCellWide: { flex: 1.3 },
  statDivider: { width: 1, backgroundColor: colors.hairline, marginVertical: 5 },
  statLabel: { fontFamily: fonts.semibold, fontSize: 9, lineHeight: 12, letterSpacing: 0.7, color: colors.inkMuted },
  statValueRow: { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 3 },
  statValue: { fontFamily: fonts.display, fontWeight: '700', fontSize: 15.5, lineHeight: 20, color: colors.ink, marginTop: 2 },
  statTrack: { height: 5, borderRadius: 3, backgroundColor: colors.paperDeep, overflow: 'hidden', marginTop: 4 },
  statFill: { height: '100%', backgroundColor: colors.indigo, borderRadius: 3 },
  seasonDots: { flexDirection: 'row', gap: 2, marginTop: 5, alignItems: 'center' },
  seasonDot: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.paperDeep },
  seasonDotDone: { backgroundColor: colors.leaf },
  seasonDotUturn: { backgroundColor: colors.leafDeep },
  seasonDotToday: { backgroundColor: colors.indigo },

  streakStateRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, marginTop: 8, marginLeft: 4 },
  streakStateItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  streakStateDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.inkMuted },
  streakStateDotLeaf: { backgroundColor: colors.leaf },
  streakStateDotMarigold: { backgroundColor: colors.marigold },
  streakStateText: { fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft },
  streakStateTextLeaf: { color: colors.leafDeep },
  streakStateTextMarigold: { color: colors.vermilionDeep },

  shelfHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 24, marginBottom: 10 },
  shelfTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 20, lineHeight: 25, color: colors.ink },
  shelfLink: { fontFamily: fonts.semibold, fontSize: 13, color: colors.indigoDeep, textDecorationLine: 'underline' },
  strip: { marginHorizontal: -20 },
  stripContent: { paddingHorizontal: 20, paddingBottom: 4, paddingTop: 2, gap: 10 },
  skillTile: { width: 150, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(39,40,56,0.08)', padding: 11 },
  skillTileSelected: { borderWidth: 1.5, borderColor: 'rgba(39,40,56,0.22)' },
  skillTileTop: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 24 },
  glyphPlate: {
    width: 24,
    height: 24,
    borderRadius: 8,
    backgroundColor: 'rgba(255,253,249,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  selectedMark: { width: 16, height: 16, borderRadius: 8, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  skillName: { flex: 1, fontFamily: fonts.display, fontWeight: '700', fontSize: 15, lineHeight: 18, color: colors.ink },
  tileTrack: { height: 5, borderRadius: 3, backgroundColor: 'rgba(39,40,56,0.10)', overflow: 'hidden', marginTop: 7 },
  tileFill: { height: '100%', borderRadius: 3 },
  tileMetaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4, marginTop: 4 },
  skillMeta: { fontFamily: fonts.medium, fontSize: 10.5, lineHeight: 14, color: colors.inkSoft },
  skillScore: { fontFamily: fonts.semibold, fontSize: 10.5, lineHeight: 14, color: colors.ink },
  skillTileBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 3, gap: 4 },
  skillElo: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, color: colors.ink },
  skillToday: { fontFamily: fonts.semibold, fontSize: 10, lineHeight: 14, color: colors.inkSoft },
  addTile: {
    width: 92,
    minHeight: 92,
    borderRadius: 18,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: 'rgba(39,40,56,0.2)',
    backgroundColor: 'rgba(255,253,249,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  addTileText: { fontFamily: fonts.semibold, fontSize: 11.5, color: colors.inkSoft },

  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 24, marginBottom: 10 },
  sectionTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 20, lineHeight: 25, color: colors.ink },
  sectionLink: { fontFamily: fonts.semibold, fontSize: 13, color: colors.indigoDeep, textDecorationLine: 'underline' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  loadingText: { fontFamily: fonts.medium, fontSize: 13.5, color: colors.inkSoft },
  inlineEmpty: { paddingVertical: 2 },
  inlineEmptyTitle: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19, color: colors.ink },
  inlineEmptyBody: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.inkSoft, marginTop: 2 },

  recentCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.hairline,
    overflow: 'hidden',
    ...shadows.cardSmall,
  },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  recentRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.hairline },
  recentPhoto: { width: 42, height: 42, borderRadius: 12 },
  recentIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  recentTitle: { fontFamily: fonts.semibold, fontSize: 15, lineHeight: 20, color: colors.ink },
  recentNote: { fontFamily: fonts.body, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, marginTop: 1 },
  footNote: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.inkMuted, textAlign: 'center', marginTop: 24, marginBottom: 4 },
});
