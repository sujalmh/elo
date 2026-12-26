import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useAuth, deriveSkills } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { getContact, listActivities, retryProof, selectSkill } from '@/api/endpoints';
import { EVENT_CHAT_PROMPT, type ActivitySummary } from '@/api/contracts';
import { skillTheme } from '@/theme/skillTheme';
import { colors, shadows, space, type as typeStyles } from '@/theme/tokens';
import {
  Avatar,
  Badge,
  Btn,
  Card,
  EmptyState,
  ErrorBanner,
  NoticeBanner,
  Screen,
  SectionHeader,
  Txt,
} from '@/components/ui';
import { ActivityCard } from '@/components/ActivityCard';
import { CheckIcon, LeafCheck, skillEmoji } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import {
  eventLabel,
  formatMinutes,
  formatRelativeTime,
  formatScheduleSummary,
} from '@/lib/format';

function greetingIst(): string {
  try {
    const hour = Number(
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()),
    );
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  } catch {
    return 'Hello';
  }
}

interface CtaPlan {
  primary: { label: string; onPress: () => void } | null;
  secondary: { label: string; onPress: () => void } | null;
  panel: 'rest' | 'sealed' | 'technical' | null;
  note: string | null;
}

export default function TodayScreen() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [callReady, setCallReady] = useState<boolean | undefined>(undefined);
  const [actLoading, setActLoading] = useState(true);
  const [actError, setActError] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const today = bootstrap?.today ?? null;
  const profile = bootstrap?.profile ?? null;
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);
  const proofDate = today?.proofDate;

  const selectedSkill =
    skills.find((s) => s.id === today?.skillId) ?? skills.find((s) => s.isSelected) ?? skills[0] ?? null;
  const selectedId = selectedSkill?.id ?? today?.skillId ?? '';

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
  const selectedFocus = selectedSkill?.focusMilestone || today.focusMilestone || 'Pick a focus from your ladder.';
  const ifThen = selectedSkill?.plan.ifThenText?.trim() || today.plan.ifThenText?.trim() || '';
  const displayName = profile.displayName.trim() || 'Friend';
  const firstName = displayName.split(/\s+/)[0] ?? displayName;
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
        primary: { label: 'Log bonus practice', onPress: () => openLog('bonus=1') },
        secondary: null,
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
  const showTwoMin = today.cta === 'start' && today.isScheduled;
  const showCard = cta.panel !== null || cta.primary !== null || cta.note !== null;

  return (
    <Screen bottomPad={32}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <Txt variant="eyebrow">
            Issue {today.issueNo} · Season {today.seasonNo}
          </Txt>
          <Txt variant="hero" style={{ marginTop: 2 }}>
            Today
          </Txt>
          <Txt variant="body" color={colors.inkSoft}>
            {greetingIst()}, {firstName}
          </Txt>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open your profile"
          onPress={() => router.navigate('/you')}
          hitSlop={8}
        >
          <Avatar name={displayName} color={profile.avatarColor} size={42} />
        </Pressable>
      </View>

      {/* Season pips + streak */}
      <View style={styles.seasonRow}>
        <View style={styles.pips}>
          {[1, 2, 3, 4, 5].map((day) => {
            const state = streak.seasonDays.find((d) => d.day === day);
            const status = state?.status ?? (day < today.seasonDay ? 'done' : day === today.seasonDay ? 'today' : 'upcoming');
            const done = status === 'done';
            const isToday = status === 'today';
            const missed = status === 'missed';
            const bg = done ? colors.leaf : isToday ? colors.marigold : missed ? colors.vermilion : colors.cream;
            const fg = done || missed ? colors.cream : isToday ? colors.ink : colors.inkMuted;
            return (
              <View key={day} style={[styles.pip, { backgroundColor: bg, borderColor: isToday ? colors.ink : 'rgba(27,26,47,0.35)' }]}>
                {done ? (
                  <CheckIcon size={12} color={colors.cream} strokeWidth={3.4} />
                ) : (
                  <Txt variant="tiny" color={fg} style={{ fontFamily: 'InstrumentSans_700Bold', fontSize: 11 }}>
                    {day}
                  </Txt>
                )}
              </View>
            );
          })}
        </View>
        <Txt variant="label" color={colors.inkSoft}>
          {streak.current > 0 ? `${streak.current}-day streak` : 'Fresh streak'}
        </Txt>
      </View>

      {bootstrap.creditsExhausted ? (
        <View style={{ marginTop: 12 }}>
          <NoticeBanner
            tone="warn"
            message="Ollie's voice credits are exhausted right now. Practice logs still work; scoring may be delayed."
          />
        </View>
      ) : null}

      {/* Skills strip */}
      <SectionHeader
        title="Your shelf"
        caption={selectedSkill ? `${selectedSkill.name} · ${formatScheduleSummary(selectedSkill.plan)}` : undefined}
        right={
          <Pressable accessibilityRole="button" onPress={() => router.navigate('/skills')} hitSlop={8}>
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              All skills
            </Txt>
          </Pressable>
        }
      />
      {selectError ? <ErrorBanner message={selectError} /> : null}
      {skills.length > 0 ? (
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
              ? '✓ Proof in'
              : skill.todayCheckinId
                ? '· Logged'
                : skill.scheduledToday
                  ? 'Today'
                  : 'Rest day';
            return (
              <Pressable
                key={skill.id}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={`${skill.name}, ${skill.minutesThisWeek} of ${skill.weeklyTargetMinutes} minutes this week`}
                onPress={() => void chooseSkill(skill.id)}
                disabled={selectingId !== null}
                style={({ pressed }) => [
                  styles.skillTile,
                  {
                    backgroundColor: isSelected ? v.bg : v.soft,
                    borderColor: colors.ink,
                  },
                  isSelected ? shadows.card : shadows.cardSmall,
                  pressed && !isSelected && { opacity: 0.85 },
                ]}
              >
                <View style={styles.skillTileTop}>
                  <Txt style={styles.skillTileEmoji}>{skillEmoji(skill.icon)}</Txt>
                  {pendingThis ? (
                    <ActivityIndicator size="small" color={inkColor} />
                  ) : isSelected ? (
                    <View style={[styles.selectedMark, { backgroundColor: v.accent }]}>
                      <CheckIcon size={12} color={colors.ink} strokeWidth={3.2} />
                    </View>
                  ) : (
                    <Txt variant="tiny" color={v.bg} style={{ fontFamily: 'InstrumentSans_700Bold' }}>
                      {todayLabel}
                    </Txt>
                  )}
                </View>
                <Txt variant="subhead" color={inkColor} numberOfLines={1} style={{ marginTop: 6 }}>
                  {skill.name}
                </Txt>
                <Txt variant="tiny" color={inkColor} style={{ opacity: 0.85, marginTop: 3 }}>
                  {skill.minutesThisWeek}/{skill.weeklyTargetMinutes} min this week
                </Txt>
                <View style={styles.skillTileBottom}>
                  <Txt variant="tiny" color={inkColor} style={{ fontFamily: 'InstrumentSans_700Bold' }}>
                    {skill.elo?.rating != null
                      ? `${Math.round(skill.elo.rating)} Elo`
                      : skill.lastProofScore != null
                        ? `${skill.lastProofScore.toFixed(1)} last`
                        : 'New'}
                  </Txt>
                  {isSelected ? (
                    <Txt variant="tiny" color={inkColor} style={{ fontFamily: 'InstrumentSans_700Bold' }}>
                      {todayLabel}
                    </Txt>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      {/* Primary action card */}
      {showCard ? (
        <Card padded={false} style={styles.actionCard}>
          <View style={[styles.actionBand, { backgroundColor: visual.bg }]}>
            <View style={styles.bandEmojiWrap}>
              <Txt style={styles.bandEmoji}>{skillEmoji(selectedSkill?.icon ?? today.skillIcon)}</Txt>
            </View>
            <View style={styles.flex}>
              <Txt variant="eyebrow" color={visual.ink} style={{ opacity: 0.85 }}>
                {selectedSkill?.name ?? 'Today'} · Day {today.seasonDay} of 5
              </Txt>
              <Txt variant="heading" color={visual.ink} style={{ marginTop: 1 }}>
                {eventLabel(today.event)}
              </Txt>
            </View>
            <View style={[styles.bandBadge, { borderColor: visual.ink }]}>
              <Txt style={[typeStyles.subhead, { color: visual.ink, fontFamily: 'Fraunces_700Bold' }]}>
                {today.proof?.proofScore != null
                  ? today.proof.proofScore.toFixed(1)
                  : today.proof
                    ? '…'
                    : `${today.plan.minutesTarget}m`}
              </Txt>
              <Txt variant="tiny" color={visual.ink} style={{ fontSize: 9, letterSpacing: 0.6 }}>
                {today.proof?.proofScore != null ? 'SCORE' : today.proof ? 'PENDING' : 'TARGET'}
              </Txt>
            </View>
          </View>

          <View style={styles.actionBody}>
            <Txt variant="body" color={colors.inkSoft}>
              {EVENT_CHAT_PROMPT[today.event]}
            </Txt>

            <View style={styles.focusBox}>
              <Txt variant="eyebrow">Today&apos;s focus</Txt>
              <Txt variant="bodyMedium" style={{ marginTop: 3 }}>
                {selectedFocus}
              </Txt>
            </View>

            {ifThen ? (
              <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 8 }}>
                Cue: {ifThen}
              </Txt>
            ) : null}

            {otherProofNote ? (
              <View style={{ marginTop: 10 }}>
                <NoticeBanner message={otherProofNote} />
              </View>
            ) : null}

            {cta.panel === 'rest' ? (
              <View style={styles.panel}>
                <Txt variant="subhead">Enjoy your rest day</Txt>
                <Txt variant="small" style={{ marginTop: 3 }}>
                  No practice needed today. Your streak is safe.
                </Txt>
              </View>
            ) : null}

            {cta.panel === 'sealed' ? (
              <View style={styles.panel}>
                <Txt variant="subhead">Waiting for a Crewmate</Txt>
                <Txt variant="small" style={{ marginTop: 3 }}>
                  Ollie will score it once a Crewmate vouches.
                </Txt>
              </View>
            ) : null}

            {cta.panel === 'technical' ? (
              <View style={styles.panel}>
                <Txt variant="subhead">Ollie couldn&apos;t score this yet</Txt>
                <Txt variant="small" style={{ marginTop: 3 }}>
                  It&apos;s a hiccup on our side. Your proof is saved.
                </Txt>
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
                    {retryError ? (
                      <Txt variant="small" color={colors.vermilionDeep} style={{ marginTop: 6 }}>
                        {retryError}
                      </Txt>
                    ) : null}
                  </>
                ) : null}
              </View>
            ) : null}

            {cta.primary ? (
              <Btn
                testID={cta.primary.label.toLowerCase().startsWith('log') ? 'today-log-cta' : 'today-primary-cta'}
                label={cta.primary.label}
                onPress={cta.primary.onPress}
                style={{ marginTop: 16 }}
              />
            ) : null}

            {cta.secondary ? (
              <Pressable
                accessibilityRole="button"
                onPress={cta.secondary.onPress}
                style={styles.secondaryLink}
                hitSlop={8}
              >
                <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                  {cta.secondary.label}
                </Txt>
              </Pressable>
            ) : null}

            {cta.note ? (
              <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 10 }}>
                {cta.note}
              </Txt>
            ) : null}

            {showTwoMin ? (
              <View style={styles.twoMin}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <LeafCheck size={18} />
                  <Txt variant="label">Short on time? Try {today.twoMinPlan.minutes} minutes</Txt>
                </View>
                <Txt variant="small" style={{ marginTop: 4 }}>
                  {today.twoMinPlan.action}
                </Txt>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openLog('rescue=1')}
                  style={{ marginTop: 8, alignSelf: 'flex-start' }}
                  hitSlop={8}
                >
                  <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                    Try the {today.twoMinPlan.minutes}-minute version
                  </Txt>
                </Pressable>
              </View>
            ) : null}
          </View>
        </Card>
      ) : null}

      {/* Today's activities */}
      <SectionHeader
        title="Today's activities"
        caption="Skill sessions and Crew plans for today"
        right={
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push(
                `/activity-new?kind=skill${selectedId ? `&skillId=${encodeURIComponent(selectedId)}` : ''}`,
              )
            }
            hitSlop={8}
          >
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              + Plan
            </Txt>
          </Pressable>
        }
      />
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
          <Txt variant="small">Loading today&apos;s activities…</Txt>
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

      {/* Recent practice */}
      {recent.length > 0 ? (
        <>
          <SectionHeader title="Recent practice" />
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
                    <View style={styles.recentIcon}>
                      <Txt style={{ fontSize: 18 }}>{skillEmoji(selectedSkill?.icon)}</Txt>
                    </View>
                  )}
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium" numberOfLines={1}>
                      {session.minutes} min · {eventLabel(session.event)}
                    </Txt>
                    <Txt variant="small" numberOfLines={1}>
                      {session.note?.trim() ? session.note.trim() : session.proofDate}
                      {session.isBonus ? ' · Bonus' : ''}
                      {session.isRescue ? ' · Rescue' : ''}
                    </Txt>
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

      <Txt variant="tiny" style={{ textAlign: 'center', marginTop: 22 }}>
        {formatMinutes(selectedSkill?.minutesThisWeek ?? 0)} practised this week
        {recent[0] ? ` · Last logged ${formatRelativeTime(recent[0].proofDate ? `${recent[0].proofDate}T12:00:00+05:30` : '')}` : ''}
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginTop: 14 },
  seasonRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12 },
  pips: { flexDirection: 'row', gap: 6 },
  pip: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  strip: { marginHorizontal: -space.xl },
  stripContent: { paddingHorizontal: space.xl, paddingBottom: 6, gap: 10 },
  skillTile: {
    width: 152,
    borderRadius: 16,
    borderWidth: 2,
    padding: 12,
  },
  skillTileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  skillTileEmoji: { fontSize: 22, lineHeight: 26 },
  selectedMark: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillTileBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    gap: 4,
  },
  actionCard: { marginTop: 18, overflow: 'hidden' },
  actionBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderBottomWidth: 2,
    borderBottomColor: colors.ink,
  },
  bandEmojiWrap: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: 'rgba(251,241,222,0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bandEmoji: { fontSize: 21, lineHeight: 25 },
  bandBadge: {
    borderWidth: 2,
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 5,
    alignItems: 'center',
    backgroundColor: 'rgba(251,241,222,0.7)',
  },
  actionBody: { padding: 16 },
  focusBox: {
    marginTop: 12,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  panel: {
    marginTop: 12,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.paper,
    padding: 12,
  },
  secondaryLink: { alignSelf: 'center', marginTop: 14, paddingVertical: 4 },
  twoMin: {
    marginTop: 16,
    borderTopWidth: 2,
    borderTopColor: 'rgba(27,26,47,0.14)',
    paddingTop: 12,
  },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 11 },
  recentRowBorder: { borderBottomWidth: 1.5, borderBottomColor: 'rgba(27,26,47,0.12)' },
  recentPhoto: { width: 42, height: 42, borderRadius: 10, borderWidth: 2, borderColor: colors.ink },
  recentIcon: {
    width: 42,
    height: 42,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.marigoldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
