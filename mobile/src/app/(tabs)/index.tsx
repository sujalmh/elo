import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { retryProof } from '@/api/endpoints';
import { skillTheme } from '@/theme/skillTheme';
import { colors, fonts, shadows } from '@/theme/tokens';
import { Avatar, Badge, Btn, EmptyState, ErrorBanner, Screen } from '@/components/ui';
import { ChevronRightIcon, CloseIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { Flame, Star4 } from '@/components/painted/Motifs';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { CountUp, PressBounce, Reveal } from '@/components/painted/Motion';
import { FieldDecor, FieldFoot } from '@/components/painted/Scenes';
import { Wordmark } from '@/components/painted/Wordmark';
import { useOllieChat } from '@/state/ollieChat';
import { useOllieVoice } from '@/state/ollieVoice';
import { OllieAssistantPill } from '@/components/ollie/OllieAssistantPill';
import { hasDismissedReminder, markReminderDismissed } from '@/lib/reminderStore';
import { eloRatingOrStart } from '@/lib/elo';
import { rememberSkillOrigin } from '@/state/skillMorph';
import { rememberOllieOrigin } from '@/state/ollieMorph';

const PROOF_PROCESSING_STATUSES = ['draft', 'uploaded', 'transcribing', 'phase_a', 'scoring'] as const;

const STATUS_BY_CTA: Record<string, string> = {
  start: 'Today',
  rest: 'Rest day',
  practice_logged: 'Logged',
  continue_checkin: 'In progress',
  awaiting_answer: 'Proof in',
  see_card: 'Proof in',
  see_bonus_receipt: 'Bonus',
  waiting_for_crewmate: 'Waiting',
  bonus_in_progress: 'Bonus',
  technical_pending: 'Pending',
  retry_rejected: 'Retry',
};

type BadgeTone = 'neutral' | 'leaf' | 'marigold' | 'vermilion' | 'indigo' | 'sky';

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

export default function TodayScreen() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const { openOllie } = useOllieChat();
  const voice = useOllieVoice();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [dismissedDay, setDismissedDay] = useState<string | null>(null);
  const todaySkillRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const ollieWrapRef = useRef<React.ComponentRef<typeof View> | null>(null);

  const today = bootstrap?.today ?? null;
  const profile = bootstrap?.profile ?? null;
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);
  const proofDate = today?.proofDate;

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

  useFocusEffect(
    useCallback(() => {
      void refreshBootstrap();
    }, [refreshBootstrap]),
  );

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

  /* Ollie pill measures itself, then the chat sheet morphs out of that exact rect. */
  const openOllieFromPill = () => {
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

  /* Skill card measures its full rect, then detail morphs from it into the hero band. */
  const openTodaySkill = () => {
    if (!selectedSkill) {
      router.push('/skills' as never);
      return;
    }
    const go = () => router.push(`/skill/${encodeURIComponent(selectedSkill.id)}` as never);
    const node = todaySkillRef.current;
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) {
          rememberSkillOrigin(selectedSkill.id, { x, y, width, height, radius: 20 });
        }
        go();
      });
    } else {
      go();
    }
  };

  if (!bootstrap || !profile) return <LaunchScreen label="Loading." />;
  if (!today) {
    return (
      <Screen background={colors.fieldLavender}>
        <EmptyState
          title="Today isn't ready"
          message="Try again."
          actionLabel="Refresh"
          onAction={() => void refreshBootstrap()}
        />
      </Screen>
    );
  }

  const visual = skillTheme(selectedSkill?.themeKey ?? today.skillThemeKey);
  const skillName = selectedSkill?.name ?? today.skillName ?? 'Skill';
  const skillIcon = selectedSkill?.icon ?? today.skillIcon;
  const displayName = profile.displayName.trim() || 'Friend';
  const isRest = today.cta === 'rest';
  const dayProofId = today.proof?.id ?? today.dayProofId ?? null;
  const checkin = today.checkin;
  const recordPath = checkin
    ? `/recorder?checkinId=${encodeURIComponent(checkin.id)}&mode=${checkin.isBonus ? 'bonus' : checkin.mode}`
    : null;
  const logPath = (extra = '') => `/log?skillId=${encodeURIComponent(selectedId)}${extra ? `&${extra}` : ''}`;
  const openLog = (extra = '') => router.push(logPath(extra));
  const openReceipt = (id: string) => router.push(`/receipt/${encodeURIComponent(id)}`);

  let primary: { label: string; onPress: () => void; variant?: 'primary' | 'secondary' } | null = null;
  let link: { label: string; onPress: () => void } | null = null;
  let note: string | null = null;
  switch (today.cta) {
    case 'start':
      primary = { label: 'Log practice', onPress: () => openLog() };
      break;
    case 'rest':
      primary = { label: 'Log bonus practice', onPress: () => openLog('bonus=1'), variant: 'secondary' };
      break;
    case 'practice_logged':
      primary = { label: 'Log more', onPress: () => openLog() };
      if (today.dayProofId) {
        link = { label: "See today's card", onPress: () => openReceipt(today.dayProofId as string) };
      }
      break;
    case 'continue_checkin':
      primary = { label: 'Continue proof', onPress: () => router.push(recordPath ?? logPath()) };
      link = { label: 'Log more', onPress: () => openLog() };
      break;
    case 'awaiting_answer':
      primary = {
        label: 'Answer Ollie',
        onPress: () => router.push(today.proof ? `/ollie/${today.proof.id}` : logPath()),
      };
      break;
    case 'see_card':
      primary = dayProofId
        ? { label: "See today's card", onPress: () => openReceipt(dayProofId) }
        : { label: 'Log practice', onPress: () => openLog() };
      break;
    case 'see_bonus_receipt':
      primary = dayProofId
        ? { label: 'See bonus card', onPress: () => openReceipt(dayProofId) }
        : { label: 'Log practice', onPress: () => openLog() };
      break;
    case 'waiting_for_crewmate':
      note = 'Waiting for a Crewmate';
      if (dayProofId) primary = { label: 'See your card', onPress: () => openReceipt(dayProofId) };
      break;
    case 'bonus_in_progress':
      primary = {
        label: 'Continue bonus practice',
        onPress: () => router.push(recordPath ?? logPath('bonus=1')),
      };
      break;
    case 'technical_pending':
      note = 'Saved. Scoring failed.';
      if (today.proof?.id) {
        primary = {
          label: retrying ? 'Trying…' : 'Try again',
          onPress: () => void handleRetry(today.proof!.id),
        };
      }
      break;
    case 'retry_rejected':
      note = 'Rejected. One re-record left.';
      primary = { label: 'Record again', onPress: () => router.push(recordPath ?? logPath()) };
      break;
    default:
      primary = { label: 'Log practice', onPress: () => openLog() };
  }

  const streak = today.streak;
  const streakCurrent = streak.current;
  const activeElo = selectedSkill?.elo ?? null;
  const activeEloValue = eloRatingOrStart(activeElo?.rating);
  const activeEloRank = activeElo?.rank ?? null;
  const proofIsProcessing = Boolean(
    today.proof && (PROOF_PROCESSING_STATUSES as readonly string[]).includes(today.proof.status),
  );
  const ollieTone = voice.speaking
    ? 'Ollie is speaking'
    : proofIsProcessing
      ? 'Ollie is reading'
      : 'Talk to Ollie';
  const heroPulsing = voice.speaking || proofIsProcessing;
  const showReminder = today.reminderDue && !isRest && dismissedDay !== today.proofDate;
  const dismissReminder = () => {
    const day = today.proofDate;
    setDismissedDay(day);
    void markReminderDismissed(day);
  };

  const seasonDays = streak.seasonDays ?? [];
  const repairedDay = seasonDays.find((d) => d.status === 'uturn')?.day ?? null;
  const streakBadges: { key: string; label: string }[] = [];
  if (streak.comebackEarned) streakBadges.push({ key: 'comeback', label: 'Comeback earned' });
  if (streak.uTurnAvailable) {
    streakBadges.push({ key: 'uturn-ready', label: 'U-turn ready' });
  } else if (repairedDay != null) {
    streakBadges.push({ key: 'uturn-repaired', label: `Day ${repairedDay} repaired` });
  } else if (streak.uTurnUsed) {
    streakBadges.push({ key: 'uturn-used', label: 'U-turn used' });
  }

  const statusLabel = STATUS_BY_CTA[today.cta] ?? 'Today';
  const statusTone = TONE_BY_CTA[today.cta] ?? 'neutral';

  return (
    <Screen
      bottomPad={96}
      background={colors.fieldLavender}
      decor={
        <>
          <FieldDecor tone="indigo" />
          <FieldFoot tone="indigo" />
        </>
      }
    >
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
              <Flame size={11} color={colors.vermilionDeep} inner={colors.marigoldLight} />
              <Text style={styles.streakBubbleText}>{streakCurrent}</Text>
            </View>
          </Pressable>
        </View>

        {showReminder ? (
          <View style={styles.reminderBanner} testID="today-reminder-banner">
            <Star4 size={15} color={colors.marigoldLight} />
            <Text style={styles.reminderText}>Time to practise.</Text>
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

        <Reveal delay={20} y={8}>
          <View style={styles.ollieRow}>
            <View ref={ollieWrapRef} collapsable={false}>
              <OllieAssistantPill
                tone={ollieTone}
                onPress={openOllieFromPill}
                pulsing={heroPulsing}
                testID="today-ollie-tone"
                accessibilityLabel={ollieTone === 'Talk to Ollie' ? 'Talk to Ollie' : `${ollieTone}. Talk to Ollie`}
              />
            </View>
          </View>
        </Reveal>

        <Reveal delay={60} y={10}>
          <View ref={todaySkillRef} collapsable={false} style={styles.skillCard}>
            <PressBounce
              testID="today-skill-card"
              accessibilityRole="button"
              accessibilityLabel={`Open ${skillName} details`}
              onPress={openTodaySkill}
              scaleTo={0.98}
              style={[styles.skillBand, { backgroundColor: visual.bg }]}
            >
              <View style={styles.glyphTile}>
                <SkillGlyph icon={skillIcon} size={34} />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.skillName, { color: visual.ink }]} numberOfLines={1}>
                  {skillName}
                </Text>
                <View style={styles.statusRow}>
                  <Badge label={statusLabel} tone={statusTone} />
                </View>
              </View>
              <ChevronRightIcon size={22} color={colors.ink} />
            </PressBounce>
            <View style={styles.skillBody}>
              {note ? (
                <View style={styles.noteRow}>
                  <Star4 size={13} color={colors.marigoldLight} />
                  <Text style={styles.noteText}>{note}</Text>
                </View>
              ) : null}
              {primary ? (
                <Btn
                  testID="today-log-cta"
                  label={primary.label}
                  variant={primary.variant ?? 'primary'}
                  onPress={primary.onPress}
                  loading={retrying && today.cta === 'technical_pending'}
                />
              ) : null}
              {link ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={link.onPress}
                  hitSlop={12}
                  style={styles.linkBtn}
                >
                  <Text style={styles.linkText}>{link.label}</Text>
                </Pressable>
              ) : null}
              {retryError ? (
                <View style={{ marginTop: 10 }}>
                  <ErrorBanner message={retryError} />
                </View>
              ) : null}
            </View>
          </View>
        </Reveal>

        <Reveal delay={100} y={10}>
          <View style={styles.tilesRow} testID="today-stats">
            <View style={[styles.gameTile, styles.streakTile]} testID="today-streak-tile">
              <View style={styles.tileTop}>
                <Flame size={17} color={colors.vermilionDeep} inner={colors.marigoldLight} />
                <Text style={styles.tileLabel}>STREAK</Text>
              </View>
              <View style={styles.tileValueRow}>
                <CountUp
                  value={streakCurrent}
                  decimals={0}
                  duration={700}
                  delay={120}
                  style={styles.tileValue}
                />
                <Text style={styles.tileUnit}>{streakCurrent === 1 ? 'day' : 'days'}</Text>
              </View>
              {streakBadges.length > 0 ? (
                <View style={styles.cheatRow} testID="today-streak-states">
                  {streakBadges.map((badge) => (
                    <View key={badge.key} style={styles.cheatChip}>
                      <Text style={styles.cheatText}>{badge.label}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            <View style={[styles.gameTile, styles.eloTile]} testID="today-elo-tile">
              <View style={styles.tileTop}>
                <Star4 size={16} color={colors.marigoldLight} />
                <Text style={styles.tileLabel}>ELO</Text>
              </View>
              <View style={styles.tileValueRow}>
                <CountUp
                  value={activeEloValue}
                  decimals={0}
                  duration={800}
                  delay={160}
                  style={styles.tileValue}
                />
                <Text style={styles.tileUnit}>Elo</Text>
              </View>
              {activeEloRank != null ? <Text style={styles.rankText}>#{activeEloRank}</Text> : null}
            </View>
          </View>
        </Reveal>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  page: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 12,
  },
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
    borderWidth: 1.5,
    borderColor: colors.ink,
    ...shadows.cardSmall,
  },
  streakBubbleText: { fontFamily: fonts.bold, fontSize: 10.5, color: colors.ink },

  reminderBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    backgroundColor: colors.butter,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 14,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 6,
    ...shadows.cardSmall,
  },
  reminderText: { flex: 1, fontFamily: fonts.bold, fontSize: 13.5, lineHeight: 18, color: colors.ink },
  reminderClose: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },

  ollieRow: { marginBottom: 14, alignItems: 'flex-start' },

  skillCard: {
    backgroundColor: colors.cream,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: colors.ink,
    ...shadows.card,
  },
  skillBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.ink,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
  },
  glyphTile: {
    width: 48,
    height: 48,
    borderRadius: 13,
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillName: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.3,
  },
  statusRow: { flexDirection: 'row', marginTop: 5 },
  skillBody: { paddingHorizontal: 14, paddingTop: 13, paddingBottom: 14 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  noteText: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.ink },
  linkBtn: { alignSelf: 'center', marginTop: 10, paddingVertical: 6, paddingHorizontal: 8 },
  linkText: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.indigoDeep,
    textDecorationLine: 'underline',
  },

  tilesRow: { flexDirection: 'row', alignItems: 'stretch', gap: 12, marginTop: 16 },
  gameTile: {
    flex: 1,
    minWidth: 0,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 14,
    paddingVertical: 13,
    ...shadows.cardSmall,
  },
  streakTile: { backgroundColor: colors.butter },
  eloTile: { backgroundColor: colors.mint },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  tileLabel: {
    fontFamily: fonts.bold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 0.9,
    color: colors.ink,
  },
  tileValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 5, marginTop: 6 },
  tileValue: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -0.8,
    color: colors.ink,
  },
  tileUnit: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.inkSoft },
  rankText: {
    fontFamily: fonts.bold,
    fontSize: 12,
    lineHeight: 16,
    color: colors.ink,
    marginTop: 2,
  },
  cheatRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 6 },
  cheatChip: {
    borderWidth: 1.25,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.cream,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  cheatText: { fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 12, color: colors.ink },
});
