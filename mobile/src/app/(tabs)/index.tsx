import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { useT } from '@/i18n/I18nProvider';
import { router, useFocusEffect } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { getCrewOverview, retryProof, selectSkill } from '@/api/endpoints';
import type { CrewOverviewResponse, SkillSummary } from '@/api/contracts';
import {
  getCachedCrewOverview,
  storeCrewOverview,
  subscribeCrewOverview,
  useCrewInteractions,
} from '@/state/crewOverview';
import { skillTheme } from '@/theme/skillTheme';
import { colors, fonts, layout, shadows } from '@/theme/tokens';
import { Avatar, Badge, Btn, EmptyState, ErrorBanner, Screen } from '@/components/ui';
import { ChevronRightIcon, ClockIcon, CloseIcon, CrewIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { Flame } from '@/components/painted/Motifs';
import { SkillGlyph, Trophy } from '@/components/painted/Glyphs';
import { PressBounce, Reveal } from '@/components/painted/Motion';
import { FieldDecor, FieldFoot } from '@/components/painted/Scenes';
import { Wordmark } from '@/components/painted/Wordmark';
import { PlayingCardDeck } from '@/components/deck/PlayingCardDeck';
import { WeekStatusStrip } from '@/components/today/WeekStatusStrip';
import { EloWeekStrip } from '@/components/proof/EloWeekStrip';
import { CrewUpdateDeck } from '@/components/crew/CrewUpdateDeck';
import { CrewPersonSheet } from '@/components/crew/CrewPersonSheet';
import {
  findMemberStoryEntry,
  isSoloCrew,
  memberDayStatus,
  selectCrewUpdates,
} from '@/components/crew/crewUtils';
import { hasDismissedReminder, markReminderDismissed } from '@/lib/reminderStore';
import { eloRatingOrStart } from '@/lib/elo';
import { formatTimeLabel } from '@/lib/format';
import { rememberSkillOrigin } from '@/state/skillMorph';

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

function parsePreferredMinutes(preferredTime: string | null | undefined): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec((preferredTime ?? '').trim());
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return null;
  return hour * 60 + minute;
}

function formatSlotShort(preferredTime: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(preferredTime.trim());
  if (!match) return preferredTime;
  const hour = Number(match[1]);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${match[2]}`;
}

function countdownLabel(diffMinutes: number): string {
  const hours = Math.floor(diffMinutes / 60);
  const mins = diffMinutes % 60;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${Math.max(1, mins)}m`;
}

/** Time-aware label for the active card's start CTA from the skill's preferred practice slot. */
function startCtaLabel(
  preferredTime: string | null | undefined,
  now: Date,
  t?: (text: string) => string,
): string {
  const tr = (text: string) => (t ? t(text) : text);
  const preferred = preferredTime?.trim();
  if (!preferred) return tr('Log practice');
  const slotMin = parsePreferredMinutes(preferred);
  if (slotMin == null) return tr('Log practice');
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const diff = slotMin - nowMin;
  const slotTime = formatTimeLabel(preferred, t);
  if (diff > 120) return tr(`Log practice · ${slotTime}`);
  if (diff > 20) return tr(`Starts in ${countdownLabel(diff)} · Log now`);
  if (diff > -15) return tr(`It's ${formatSlotShort(preferred)} · Log now`);
  return tr(`${slotTime} slot passed · Log now`);
}

export default function TodayScreen() {
  const t = useT();
  const { bootstrap, refreshBootstrap } = useAuth();
  const { width: windowWidth } = useWindowDimensions();
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [dismissedDay, setDismissedDay] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [pendingSelectId, setPendingSelectId] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [crewOverview, setCrewOverview] = useState<CrewOverviewResponse | null>(() =>
    getCachedCrewOverview(bootstrap?.crew?.id),
  );
  const [storyMemberId, setStoryMemberId] = useState<string | null>(null);
  const cardRefs = useRef<Record<string, React.ComponentRef<typeof View> | null>>({});
  const bootstrapCrewId = bootstrap?.crew?.id;

  const loadCrew = useCallback(async () => {
    const cached = getCachedCrewOverview(bootstrapCrewId);
    if (cached) setCrewOverview(cached);
    try {
      const ov = await getCrewOverview();
      storeCrewOverview(ov);
      setCrewOverview(ov);
    } catch {
      // Keep the last Crew data on Today if the refresh fails.
    }
  }, [bootstrapCrewId]);

  const crewActions = useCrewInteractions(setCrewOverview, loadCrew);

  useEffect(() => subscribeCrewOverview(() => { void loadCrew(); }), [loadCrew]);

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

  /* Front card tracking: resets to card 0 whenever selectedId changes (keyed state) and clamps
     if the deck shrinks. Active features belong only to the front card when it is the selected skill. */
  const [frontState, setFrontState] = useState<{ selectedId: string; index: number }>(() => ({
    selectedId,
    index: 0,
  }));
  const frontIndexRaw = frontState.selectedId === selectedId ? frontState.index : 0;
  const safeFrontIndex =
    deckSkills.length > 0 ? Math.min(Math.max(frontIndexRaw, 0), deckSkills.length - 1) : 0;
  const frontSkillId = deckSkills[safeFrontIndex]?.id ?? selectedId;

  const cardWidth = Math.max(260, windowWidth - 40);

  // 30s clock tick + refresh on app foreground so the time-aware CTA stays current.
  useEffect(() => {
    const tick = () => setNow(new Date());
    const timer = setInterval(tick, 30000);
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') tick();
    });
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);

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

  useFocusEffect(
    useCallback(() => {
      void refreshBootstrap();
      void loadCrew();
    }, [refreshBootstrap, loadCrew]),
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
          rememberSkillOrigin(skillId, { x, y, width, height, radius: layout.heroRadius });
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
      activePrimary = {
        label: startCtaLabel(selectedSkill?.plan.preferredTime, now, t),
        onPress: () => openLog(),
      };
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

  const activeStatusLabel = STATUS_BY_CTA[today.cta] ?? 'Today';
  const activeStatusTone = TONE_BY_CTA[today.cta] ?? 'neutral';

  const crew = crewOverview;
  const crewSelection = crew ? selectCrewUpdates(crew) : null;
  const crewSolo = crew ? isSoloCrew(crew.members) : false;
  const crewHandlers = {
    witnessBusyId: crewActions.witnessBusyId,
    cheeringId: crewActions.cheeringId,
    onVouch: crewActions.vouch,
    onFlag: crewActions.flag,
    onCheer: crewActions.cheer,
  };
  const storyMember =
    crew && storyMemberId ? crew.members.find((member) => member.userId === storyMemberId) ?? null : null;
  const storyStatus =
    crew && storyMember
      ? memberDayStatus(storyMember.userId, crew.todayBoard, crew.practiceFeed, crew.season.proofDate)
      : null;
  const storyEntry =
    crew && storyMember && crewSelection
      ? findMemberStoryEntry(storyMember.userId, crew, crewSelection.usingToday)
      : null;

  return (
    <Screen
      bottomPad={layout.dockBottomPad}
      background={colors.fieldLavender}
      decor={
        <>
          <FieldDecor tone="indigo" />
          <FieldFoot />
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
            <ClockIcon size={16} color={colors.ink} />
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
          <View style={{ marginBottom: layout.cardGap }}>
            <ErrorBanner message={selectError} />
          </View>
        ) : null}

        <Reveal delay={40} y={12}>
          <View testID="today-stats">
            <PlayingCardDeck
              data={deckSkills}
              keyExtractor={(skill) => skill.id}
              cardWidth={cardWidth}
              resetKey={selectedId}
              onIndexChange={(index) => setFrontState({ selectedId, index })}
              testID="today-skill-deck"
              cardTestIDPrefix="today-skill-card"
              renderCard={(skill) => {
                const isFront = skill.id === frontSkillId;
                const isSelected = skill.id === selectedId;
                const showActive = isFront && isSelected;
                const visual = skillTheme(skill.themeKey);
                const pending = pendingSelectId === skill.id;
                const eloValue = eloRatingOrStart(skill.elo?.rating);
                const eloRank = skill.elo?.rank ?? null;
                const rawEloDelta = skill.elo?.delta;
                const eloDelta =
                  typeof rawEloDelta === 'number' && Number.isFinite(rawEloDelta) && rawEloDelta !== 0
                    ? (() => {
                        const tidy = Math.round(rawEloDelta * 10) / 10;
                        const abs = Number.isInteger(tidy) ? String(Math.abs(tidy)) : Math.abs(tidy).toFixed(1);
                        return tidy > 0 ? `+${abs}` : `\u2212${abs}`;
                      })()
                    : null;
                const isRestCard =
                  !skill.scheduledToday && !skill.todayCheckinId && !skill.todayHasProof;
                const statusLabel = showActive
                  ? activeStatusLabel
                  : skill.todayHasProof
                    ? 'Proof in'
                    : skill.todayCheckinId
                      ? 'Logged'
                      : skill.scheduledToday
                        ? 'Today'
                        : 'Rest day';
                const statusTone: BadgeTone = showActive
                  ? activeStatusTone
                  : skill.todayHasProof
                    ? 'leaf'
                    : skill.todayCheckinId || skill.scheduledToday
                      ? 'marigold'
                      : 'neutral';
                const ctaLabel = showActive
                  ? activePrimary?.label
                  : isRestCard
                    ? 'Log bonus practice'
                    : 'Log practice';
                const ctaVariant: 'primary' | 'secondary' = showActive
                  ? activePrimary?.variant ?? 'primary'
                  : isRestCard
                    ? 'secondary'
                    : 'primary';
                const ctaPress = showActive
                  ? activePrimary?.onPress
                  : () => void logOtherSkill(skill, isRestCard);
                const ctaLoading = showActive
                  ? retrying && today.cta === 'technical_pending'
                  : pending;
                return (
                  <View
                    ref={(node) => {
                      cardRefs.current[skill.id] = node;
                    }}
                    collapsable={false}
                    style={[styles.cardShadow, showActive && styles.cardShadowActive]}
                  >
                    <View style={styles.cardClip}>
                      <PressBounce
                        testID={showActive ? 'today-skill-card' : `today-skill-band-${skill.id}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Open ${skill.name} details`}
                        onPress={() => openSkillCard(skill.id)}
                        scaleTo={0.98}
                        style={[styles.skillBand, { backgroundColor: visual.bg }]}
                      >
                        <View pointerEvents="none" style={styles.bandPattern}>
                          <View style={[styles.bandRing, { borderColor: visual.ink }]} />
                          <View style={[styles.bandStripe, { backgroundColor: visual.ink }]} />
                          <View style={[styles.bandDotA, { backgroundColor: visual.ink }]} />
                          <View style={[styles.bandDotB, { backgroundColor: visual.ink }]} />
                        </View>
                        <View style={styles.glyphTile}>
                          <SkillGlyph icon={skill.icon} size={30} />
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

                      {skill.eloWeek && skill.eloWeek.length === 7 ? (
                        <EloWeekStrip
                          week={skill.eloWeek}
                          tint={visual.soft}
                          compact
                          testID={`today-elo-${skill.id}`}
                        />
                      ) : (
                        <WeekStatusStrip skill={skill} proofDate={today.proofDate} tint={visual.soft} />
                      )}

                      <View style={styles.skillBody}>
                        <View style={styles.miniRow}>
                          <View
                            style={[styles.miniTile, styles.streakMini]}
                            testID={showActive ? 'today-streak-tile' : undefined}
                          >
                            <View style={styles.miniTop}>
                              <View style={styles.miniIconBadge}>
                                <Flame size={13} color={colors.vermilionDeep} inner={colors.marigoldLight} />
                              </View>
                              <Text style={styles.miniLabel}>STREAK</Text>
                            </View>
                            <View style={styles.miniValRow}>
                              <Text style={styles.miniValue}>{streakCurrent}</Text>
                              <Text style={styles.miniUnit}>{streakCurrent === 1 ? 'day' : 'days'}</Text>
                            </View>
                          </View>
                          <View
                            style={[styles.miniTile, styles.eloMini]}
                            testID={showActive ? 'today-elo-tile' : undefined}
                          >
                            <View style={styles.miniTop}>
                              <View style={styles.miniIconBadge}>
                                <Trophy size={13} />
                              </View>
                              <Text style={styles.miniLabel}>ELO</Text>
                            </View>
                            <View style={styles.miniValRow}>
                              <Text style={styles.miniValue}>{eloValue}</Text>
                              <Text style={styles.miniUnit}>{eloRank != null ? `#${eloRank}` : 'Elo'}</Text>
                              {eloDelta ? (
                                <Text
                                  testID={showActive ? 'today-elo-delta' : undefined}
                                  style={[
                                    styles.miniDelta,
                                    rawEloDelta != null && rawEloDelta < 0 ? styles.miniDeltaDown : null,
                                  ]}
                                >
                                  {eloDelta}
                                </Text>
                              ) : null}
                            </View>
                          </View>
                        </View>

                        {/* Fixed-height status slot keeps every card the same height across
                            states: active note/error, else active link, else empty. */}
                        <View style={styles.statusSlot}>
                          {showActive && (retryError || activeNote) ? (
                            <View style={styles.noteRow}>
                              <Text
                                accessibilityRole={retryError ? 'alert' : undefined}
                                style={[styles.noteText, retryError ? styles.noteErrorText : null]}
                                numberOfLines={1}
                              >
                                {retryError ?? activeNote}
                              </Text>
                            </View>
                          ) : showActive && activeLink ? (
                            <Pressable
                              testID="today-active-link"
                              accessibilityRole="button"
                              onPress={activeLink.onPress}
                              hitSlop={10}
                              style={styles.statusLinkBtn}
                            >
                              <Text style={styles.statusLinkText} numberOfLines={1}>
                                {activeLink.label}
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>

                        <View style={styles.ctaSlot}>
                          {ctaLabel && ctaPress ? (
                            <Btn
                              testID={showActive ? 'today-log-cta' : `today-skill-cta-${skill.id}`}
                              label={ctaLabel}
                              variant={ctaVariant}
                              onPress={ctaPress}
                              loading={ctaLoading}
                            />
                          ) : null}
                        </View>
                      </View>
                      <View pointerEvents="none" style={styles.cardInnerLine} />
                    </View>
                  </View>
                );
              }}
            />
          </View>
        </Reveal>

        {crew &&
        crewSelection &&
        (crew.feed?.length || crew.practiceFeed?.length || crew.members?.length) ? (
          <Reveal delay={80} y={12}>
            <View testID="today-crew" style={styles.crewBlock}>
              <View style={styles.crewHead}>
                <View style={styles.crewTitleRow}>
                  <CrewIcon size={18} color={colors.ink} />
                  <Text style={styles.crewTitle}>Crew</Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open Crew"
                  onPress={() => router.navigate('/crew')}
                  hitSlop={10}
                  style={styles.crewLinkBtn}
                >
                  <Text style={styles.crewLink}>Open Crew</Text>
                </Pressable>
              </View>
              {crewActions.actionError ? (
                <View style={{ marginTop: layout.cardGap }}>
                  <ErrorBanner message={crewActions.actionError} />
                </View>
              ) : null}
              <CrewUpdateDeck
                items={crewSolo ? [] : crewSelection.items}
                solo={crewSolo}
                testID="today-crew-updates"
                cardTestIDPrefix="today-crew-update"
                onCardPress={(userId) => setStoryMemberId(userId)}
                actionsFor={() => crewHandlers}
              />
            </View>
          </Reveal>
        ) : null}
      </View>

      <CrewPersonSheet
        member={storyMember}
        status={storyStatus}
        entry={storyEntry}
        handlers={crewHandlers}
        onClose={() => setStoryMemberId(null)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  /* Screen applies the 20pt gutter; PlayingCardDeck bleeds back out to the screen edges. */
  page: { paddingHorizontal: 0, paddingTop: 0, paddingBottom: 8 },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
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

  cardShadow: {
    borderRadius: 24,
    backgroundColor: colors.cream,
    ...shadows.hero,
  },
  cardShadowActive: { boxShadow: '5px 5px 0px #272838' },
  cardClip: {
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    overflow: 'hidden',
  },
  cardInnerLine: {
    position: 'absolute',
    top: 5,
    left: 5,
    right: 5,
    bottom: 5,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: 'rgba(39,40,56,0.22)',
  },
  skillBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: layout.cardPad,
    paddingVertical: 12,
    minHeight: 92,
    borderBottomWidth: 2,
    borderBottomColor: colors.ink,
  },
  /* Patterned band: low-opacity ink shapes sit behind the glyph and name. */
  bandPattern: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  bandRing: {
    position: 'absolute',
    width: 132,
    height: 132,
    borderRadius: 66,
    borderWidth: 16,
    right: -42,
    top: -52,
    opacity: 0.07,
  },
  bandStripe: {
    position: 'absolute',
    width: 190,
    height: 14,
    left: -32,
    bottom: 4,
    opacity: 0.055,
    transform: [{ rotate: '-14deg' }],
  },
  bandDotA: { position: 'absolute', width: 8, height: 8, borderRadius: 4, right: 58, top: 16, opacity: 0.14 },
  bandDotB: { position: 'absolute', width: 5, height: 5, borderRadius: 3, right: 84, top: 29, opacity: 0.12 },
  glyphTile: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: colors.cream,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },
  skillName: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 25,
    lineHeight: 29,
    letterSpacing: -0.3,
  },
  statusRow: { flexDirection: 'row', marginTop: 5 },

  skillBody: {
    paddingHorizontal: layout.cardPad,
    paddingTop: 12,
    paddingBottom: layout.cardPad,
  },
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
  miniTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  miniIconBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
  miniDelta: {
    marginLeft: 'auto',
    fontFamily: fonts.bold,
    fontSize: 11,
    lineHeight: 15,
    color: colors.leafDeep,
    fontVariant: ['tabular-nums'],
  },
  miniDeltaDown: { color: colors.vermilionDeep },
  statusSlot: {
    height: 20,
    marginTop: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteRow: { flexDirection: 'row', alignItems: 'center' },
  noteText: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.ink },
  noteErrorText: { color: colors.vermilionDeep },
  statusLinkBtn: { paddingVertical: 0, paddingHorizontal: 6, justifyContent: 'center' },
  statusLinkText: {
    fontFamily: fonts.bold,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.indigoDeep,
    textDecorationLine: 'underline',
  },
  ctaSlot: { marginTop: 2, height: 54 },
  /* Today's Crew block under the skill deck */
  crewBlock: { marginTop: layout.sectionGap },
  crewHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: layout.cardGap,
  },
  crewTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  crewTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 21, lineHeight: 26, color: colors.ink },
  crewLinkBtn: { paddingVertical: 4, paddingHorizontal: 2 },
  crewLink: {
    fontFamily: fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: colors.indigoDeep,
    textDecorationLine: 'underline',
  },
});
