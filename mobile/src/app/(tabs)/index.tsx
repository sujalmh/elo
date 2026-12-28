import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { retryProof, selectSkill } from '@/api/endpoints';
import type { SkillSummary } from '@/api/contracts';
import { skillTheme } from '@/theme/skillTheme';
import { colors, fonts, shadows } from '@/theme/tokens';
import { Avatar, Badge, Btn, EmptyState, ErrorBanner, Screen } from '@/components/ui';
import { ChevronRightIcon, CloseIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { Flame, Star4 } from '@/components/painted/Motifs';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { PressBounce, Reveal } from '@/components/painted/Motion';
import { FieldDecor, FieldFoot } from '@/components/painted/Scenes';
import { Wordmark } from '@/components/painted/Wordmark';
import { hasDismissedReminder, markReminderDismissed } from '@/lib/reminderStore';
import { eloRatingOrStart } from '@/lib/elo';
import { rememberSkillOrigin } from '@/state/skillMorph';

const CARD_GAP = 12;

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
  const { width: windowWidth } = useWindowDimensions();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [dismissedDay, setDismissedDay] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [pendingSelectId, setPendingSelectId] = useState<string | null>(null);
  const [deckIndex, setDeckIndex] = useState(0);
  const cardRefs = useRef<Record<string, React.ComponentRef<typeof View> | null>>({});
  const deckRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const today = bootstrap?.today ?? null;
  const profile = bootstrap?.profile ?? null;
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);
  const proofDate = today?.proofDate;

  const selectedSkill =
    skills.find((s) => s.id === today?.skillId) ?? skills.find((s) => s.isSelected) ?? skills[0] ?? null;
  const selectedId = selectedSkill?.id ?? today?.skillId ?? '';
  const deckSkills = useMemo(() => {
    if (!selectedSkill) return skills.slice(0, 5);
    return [selectedSkill, ...skills.filter((s) => s.id !== selectedSkill.id)].slice(0, 5);
  }, [skills, selectedSkill]);

  const cardWidth = Math.max(260, windowWidth - 40 - 28);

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

  // A new active skill moves its card to the front of the deck.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setDeckIndex(0);
      deckRef.current?.scrollTo({ x: 0, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId]);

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

  /* Skill card measures its full rect, then the detail hero morphs out of it. */
  const openSkillCard = (skillId: string) => {
    const go = () => router.push(`/skill/${encodeURIComponent(skillId)}` as never);
    const node = cardRefs.current[skillId];
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) {
          rememberSkillOrigin(skillId, { x, y, width, height, radius: 20 });
        }
        go();
      });
    } else {
      go();
    }
  };

  /* Other skill cards: make that skill active, refresh, then open Log practice for it. */
  const logOtherSkill = async (skill: SkillSummary, bonus: boolean) => {
    if (pendingSelectId) return;
    setSelectError(null);
    setPendingSelectId(skill.id);
    try {
      await selectSkill(skill.id);
      await refreshBootstrap();
      router.push(`/log?skillId=${encodeURIComponent(skill.id)}${bonus ? '&bonus=1' : ''}` as never);
    } catch (err) {
      setSelectError(errorMessage(err));
    } finally {
      setPendingSelectId(null);
    }
  };

  const onDeckScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const next = Math.round(event.nativeEvent.contentOffset.x / (cardWidth + CARD_GAP));
    const clamped = Math.max(0, Math.min(deckSkills.length - 1, next));
    setDeckIndex((prev) => (prev === clamped ? prev : clamped));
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

  const displayName = profile.displayName.trim() || 'Friend';
  const isRest = today.cta === 'rest';
  const dayProofId = today.proof?.id ?? today.dayProofId ?? null;
  const checkin = today.checkin;
  const recordPath = checkin
    ? `/recorder?checkinId=${encodeURIComponent(checkin.id)}&mode=${checkin.isBonus ? 'bonus' : checkin.mode}`
    : null;
  const logPath = (extra = '') => `/log?skillId=${encodeURIComponent(selectedId)}${extra ? `&${extra}` : ''}`;
  const openLog = (extra = '') => router.push(logPath(extra) as never);
  const openReceipt = (id: string) => router.push(`/receipt/${encodeURIComponent(id)}` as never);

  /* Active card CTA mapping from today.cta. */
  let activePrimary: { label: string; onPress: () => void; variant?: 'primary' | 'secondary' } | null = null;
  let activeLink: { label: string; onPress: () => void } | null = null;
  let activeNote: string | null = null;
  switch (today.cta) {
    case 'start':
      activePrimary = { label: 'Log practice', onPress: () => openLog() };
      break;
    case 'rest':
      activePrimary = { label: 'Log bonus practice', onPress: () => openLog('bonus=1'), variant: 'secondary' };
      break;
    case 'practice_logged':
      activePrimary = { label: 'Log more', onPress: () => openLog() };
      if (today.dayProofId) {
        activeLink = { label: "See today's card", onPress: () => openReceipt(today.dayProofId as string) };
      }
      break;
    case 'continue_checkin':
      activePrimary = { label: 'Continue proof', onPress: () => router.push((recordPath ?? logPath()) as never) };
      activeLink = { label: 'Log more', onPress: () => openLog() };
      break;
    case 'awaiting_answer':
      activePrimary = {
        label: 'Answer Ollie',
        onPress: () => router.push((today.proof ? `/ollie/${today.proof.id}` : logPath()) as never),
      };
      break;
    case 'see_card':
      activePrimary = dayProofId
        ? { label: "See today's card", onPress: () => openReceipt(dayProofId) }
        : { label: 'Log practice', onPress: () => openLog() };
      break;
    case 'see_bonus_receipt':
      activePrimary = dayProofId
        ? { label: 'See bonus card', onPress: () => openReceipt(dayProofId) }
        : { label: 'Log practice', onPress: () => openLog() };
      break;
    case 'waiting_for_crewmate':
      activeNote = 'Waiting for a Crewmate';
      if (dayProofId) activePrimary = { label: 'See your card', onPress: () => openReceipt(dayProofId) };
      break;
    case 'bonus_in_progress':
      activePrimary = {
        label: 'Continue bonus practice',
        onPress: () => router.push((recordPath ?? logPath('bonus=1')) as never),
      };
      break;
    case 'technical_pending':
      activeNote = 'Saved. Scoring failed.';
      if (today.proof?.id) {
        activePrimary = {
          label: retrying ? 'Trying…' : 'Try again',
          onPress: () => void handleRetry(today.proof!.id),
        };
      }
      break;
    case 'retry_rejected':
      activeNote = 'Rejected. One re-record left.';
      activePrimary = { label: 'Record again', onPress: () => router.push((recordPath ?? logPath()) as never) };
      break;
    default:
      activePrimary = { label: 'Log practice', onPress: () => openLog() };
  }

  const streak = today.streak;
  const streakCurrent = streak.current;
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

  const activeStatusLabel = STATUS_BY_CTA[today.cta] ?? 'Today';
  const activeStatusTone = TONE_BY_CTA[today.cta] ?? 'neutral';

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
          >
            <Avatar name={displayName} color={profile.avatarColor} size={40} />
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

        {selectError ? (
          <View style={{ marginBottom: 10 }}>
            <ErrorBanner message={selectError} />
          </View>
        ) : null}

        <Reveal delay={40} y={10}>
          <View testID="today-stats">
            <ScrollView
              ref={deckRef}
              testID="today-skill-deck"
              horizontal
              showsHorizontalScrollIndicator={false}
              snapToInterval={cardWidth + CARD_GAP}
              snapToAlignment="start"
              decelerationRate="fast"
              contentContainerStyle={styles.deckContent}
              style={styles.deck}
              onScroll={onDeckScroll}
              scrollEventThrottle={32}
              onMomentumScrollEnd={onDeckScroll}
            >
              {deckSkills.map((skill) => {
                const isActive = skill.id === selectedId;
                const visual = skillTheme(skill.themeKey);
                const pending = pendingSelectId === skill.id;
                const eloValue = eloRatingOrStart(skill.elo?.rating);
                const eloRank = skill.elo?.rank ?? null;
                const isRestCard =
                  !skill.scheduledToday && !skill.todayCheckinId && !skill.todayHasProof;
                const statusLabel = isActive
                  ? activeStatusLabel
                  : skill.todayHasProof
                    ? 'Proof in'
                    : skill.todayCheckinId
                      ? 'Logged'
                      : skill.scheduledToday
                        ? 'Today'
                        : 'Rest day';
                const statusTone: BadgeTone = isActive
                  ? activeStatusTone
                  : skill.todayHasProof
                    ? 'leaf'
                    : skill.todayCheckinId || skill.scheduledToday
                      ? 'marigold'
                      : 'neutral';
                const ctaLabel = isActive
                  ? activePrimary?.label
                  : isRestCard
                    ? 'Log bonus practice'
                    : 'Log practice';
                const ctaVariant: 'primary' | 'secondary' = isActive
                  ? activePrimary?.variant ?? 'primary'
                  : isRestCard
                    ? 'secondary'
                    : 'primary';
                const ctaPress = isActive
                  ? activePrimary?.onPress
                  : () => void logOtherSkill(skill, isRestCard);
                const ctaLoading = isActive
                  ? retrying && today.cta === 'technical_pending'
                  : pending;
                return (
                  <View
                    key={skill.id}
                    ref={(node) => {
                      cardRefs.current[skill.id] = node;
                    }}
                    collapsable={false}
                    testID={`today-skill-card-${skill.id}`}
                    style={[styles.cardShadow, { width: cardWidth }]}
                  >
                    <View style={styles.cardClip}>
                      <PressBounce
                        testID={isActive ? 'today-skill-card' : `today-skill-band-${skill.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${skill.name} details`}
                        onPress={() => openSkillCard(skill.id)}
                        scaleTo={0.98}
                        style={[styles.skillBand, { backgroundColor: visual.bg }]}
                      >
                        <View style={styles.glyphTile}>
                          <SkillGlyph icon={skill.icon} size={34} />
                        </View>
                        <View style={styles.flex}>
                          <Text style={[styles.skillName, { color: visual.ink }]} numberOfLines={1}>
                            {skill.name}
                          </Text>
                          <View style={styles.statusRow}>
                            <Badge label={statusLabel} tone={statusTone} />
                          </View>
                        </View>
                        <ChevronRightIcon size={22} color={colors.ink} />
                      </PressBounce>

                      <View style={styles.skillBody}>
                        <View style={styles.miniRow}>
                          <View
                            style={[styles.miniTile, styles.streakMini]}
                            testID={isActive ? 'today-streak-tile' : undefined}
                          >
                            <View style={styles.miniTop}>
                              <Flame size={14} color={colors.vermilionDeep} inner={colors.marigoldLight} />
                              <Text style={styles.miniLabel}>STREAK</Text>
                            </View>
                            <View style={styles.miniValRow}>
                              <Text style={styles.miniValue}>{streakCurrent}</Text>
                              <Text style={styles.miniUnit}>{streakCurrent === 1 ? 'day' : 'days'}</Text>
                            </View>
                          </View>
                          <View
                            style={[styles.miniTile, styles.eloMini]}
                            testID={isActive ? 'today-elo-tile' : undefined}
                          >
                            <View style={styles.miniTop}>
                              <Star4 size={14} color={colors.marigoldLight} />
                              <Text style={styles.miniLabel}>ELO</Text>
                            </View>
                            <View style={styles.miniValRow}>
                              <Text style={styles.miniValue}>{eloValue}</Text>
                              <Text style={styles.miniUnit}>{eloRank != null ? `#${eloRank}` : 'Elo'}</Text>
                            </View>
                          </View>
                        </View>

                        {isActive && streakBadges.length > 0 ? (
                          <View style={styles.cheatRow} testID="today-streak-states">
                            {streakBadges.map((badge) => (
                              <View key={badge.key} style={styles.cheatChip}>
                                <Text style={styles.cheatText}>{badge.label}</Text>
                              </View>
                            ))}
                          </View>
                        ) : null}

                        {isActive && activeNote ? (
                          <View style={styles.noteRow}>
                            <Star4 size={13} color={colors.marigoldLight} />
                            <Text style={styles.noteText}>{activeNote}</Text>
                          </View>
                        ) : null}

                        {isActive && retryError ? (
                          <View style={{ marginTop: 8 }}>
                            <ErrorBanner message={retryError} />
                          </View>
                        ) : null}

                        {ctaLabel && ctaPress ? (
                          <Btn
                            testID={isActive ? 'today-log-cta' : `today-skill-cta-${skill.id}`}
                            label={ctaLabel}
                            variant={ctaVariant}
                            onPress={ctaPress}
                            loading={ctaLoading}
                            style={{ marginTop: 12 }}
                          />
                        ) : null}

                        {isActive && activeLink ? (
                          <Pressable
                            accessibilityRole="button"
                            onPress={activeLink.onPress}
                            hitSlop={12}
                            style={styles.linkBtn}
                          >
                            <Text style={styles.linkText}>{activeLink.label}</Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>
                  </View>
                );
              })}
            </ScrollView>

            {deckSkills.length > 1 ? (
              <View style={styles.dotsRow}>
                {deckSkills.map((skill, index) => (
                  <View
                    key={skill.id}
                    style={[styles.dot, index === deckIndex && styles.dotActive]}
                  />
                ))}
              </View>
            ) : null}
          </View>
        </Reveal>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  /* Screen already applies the 20pt gutter; the deck bleeds edge to edge with its own padding. */
  page: { paddingHorizontal: 0, paddingTop: 4, paddingBottom: 8 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 12,
  },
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

  deck: { marginHorizontal: -20 },
  deckContent: { paddingHorizontal: 20, gap: CARD_GAP, paddingTop: 4, paddingBottom: 8 },
  cardShadow: {
    borderRadius: 24,
    backgroundColor: colors.cream,
    ...shadows.hero,
  },
  cardClip: {
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    overflow: 'hidden',
  },
  skillBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 13,
    minHeight: 92,
    borderBottomWidth: 2,
    borderBottomColor: colors.ink,
  },
  glyphTile: {
    width: 50,
    height: 50,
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
    fontSize: 25,
    lineHeight: 29,
    letterSpacing: -0.3,
  },
  statusRow: { flexDirection: 'row', marginTop: 5 },
  skillBody: { paddingHorizontal: 14, paddingTop: 13, paddingBottom: 14 },
  miniRow: { flexDirection: 'row', gap: 10 },
  miniTile: {
    flex: 1,
    minWidth: 0,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 11,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  streakMini: { backgroundColor: colors.butter },
  eloMini: { backgroundColor: colors.mint },
  miniTop: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  miniLabel: { fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 12, letterSpacing: 0.8, color: colors.ink },
  miniValRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4, marginTop: 4 },
  miniValue: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 24,
    lineHeight: 28,
    color: colors.ink,
  },
  miniUnit: { fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft },
  cheatRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 8 },
  cheatChip: {
    borderWidth: 1.25,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.cream,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  cheatText: { fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 12, color: colors.ink },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  noteText: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.ink },
  linkBtn: { alignSelf: 'center', marginTop: 10, paddingVertical: 6, paddingHorizontal: 8 },
  linkText: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.indigoDeep,
    textDecorationLine: 'underline',
  },
  dotsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 4 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.paperDeep },
  dotActive: {
    width: 16,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.butter,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
});
