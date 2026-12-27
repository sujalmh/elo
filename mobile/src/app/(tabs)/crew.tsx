import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import {
  cheerProof,
  getContact,
  getCrewOverview,
  listActivities,
  renameCrew,
  rotateCrewInvite,
  witnessProof,
} from '@/api/endpoints';
import type { ActivitySummary, AvatarColor, CrewOverviewResponse, FeedItem } from '@/api/contracts';
import { colors, fonts, shadows } from '@/theme/tokens';
import {
  Avatar,
  Btn,
  Card,
  ErrorBanner,
  ErrorState,
  Field,
  NoticeBanner,
  Ribbon,
  Screen,
  Sheet,
  Txt,
} from '@/components/ui';
import { ActivityCard } from '@/components/ActivityCard';
import { CheckIcon } from '@/components/icons';
import { Trophy } from '@/components/painted/Glyphs';
import { Flame, Star4 } from '@/components/painted/Motifs';
import { FieldDecor } from '@/components/painted/Scenes';
import { PopIn, Reveal, SkeletonPulse, TabFocusFade } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { eventLabel, formatRelativeTime } from '@/lib/format';

const CREW_TRAIL = require('../../../assets/art/crew-trail.jpg');
const LEAF_FIELD = '#155C3D';
/* Bottom scroll clearance for the dock + raised Log button (same role as Today's bottomPad). */
const CREW_BOTTOM_PAD = 84;
/** Last crew overview per Crew id: returning to the tab renders real content on the first frame. */
const crewOverviewCache = new Map<string, CrewOverviewResponse>();

/**
 * First-open Crew tab placeholder: painted leaf field + real Crew name/member count/invite code
 * from the auth bootstrap, with pulsing skeleton banners/cards — never a blank cream spinner.
 */
function CrewLoadingSkeleton({
  name,
  memberCount,
  maxMembers,
  role,
  inviteCode,
}: {
  name: string;
  memberCount?: number;
  maxMembers?: number;
  role: 'admin' | 'member';
  inviteCode: string | null;
}) {
  const meta =
    memberCount != null && maxMembers != null
      ? `${memberCount} of ${maxMembers} members`
      : 'Opening your Crew…';
  return (
    <Screen
      bottomPad={CREW_BOTTOM_PAD}
      background={LEAF_FIELD}
      lightStatusBar
      decor={<FieldDecor tone="leaf" />}
      contentStyle={styles.screenContent}
    >
      <TabFocusFade>
        <View style={styles.heroZone} testID="crew-skeleton">
          <View style={styles.topRow}>
            <Wordmark size={30} color={colors.cream} dot={colors.marigold} />
            <View style={styles.topRight}>
              <Star4 size={15} color={colors.marigoldLight} />
              <Text style={styles.roleText}>{role === 'admin' ? 'You’re the admin' : 'Member'}</Text>
            </View>
          </View>
          <View style={styles.crewTitleRow}>
            <Text style={styles.crewName} numberOfLines={1}>
              {name}
            </Text>
            <Text style={styles.crewCount} numberOfLines={1}>
              {meta}
            </Text>
          </View>
          {inviteCode ? (
            <View style={styles.inviteInline}>
              <Text style={styles.inviteCodeHero}>Code {inviteCode}</Text>
              <Text style={styles.inviteCopyLink}>Copy invite link</Text>
            </View>
          ) : null}
          <Text style={styles.crewLoadingNote}>Opening your Crew…</Text>

          {/* Painted Season League trail placeholder: the real scenic art under a soft dim,
              breathing with SkeletonPulse — reads as loading a painted Crew, not an empty box. */}
          <SkeletonPulse style={{ marginTop: 12, borderRadius: 16 }}>
            <View style={styles.skelTrailFrame}>
              <Image source={CREW_TRAIL} style={styles.skelTrailImage} resizeMode="cover" />
              <View style={styles.skelTrailDim} pointerEvents="none" />
              <View style={styles.skelTrailSheen} pointerEvents="none" />
            </View>
          </SkeletonPulse>

          <SkeletonPulse delay={90}>
            <View style={styles.skelStreakCard}>
              <View style={styles.skelStreakRow}>
                <View style={[styles.skelCream, { width: 78, height: 42, borderRadius: 12 }]} />
                <View
                  style={[
                    styles.skelCream,
                    { width: 64, height: 30, borderRadius: 10, alignSelf: 'flex-end' },
                  ]}
                />
              </View>
              <View style={[styles.skelCream, { width: '92%', height: 10, borderRadius: 5, marginTop: 12 }]} />
              <View style={[styles.skelCream, { width: '64%', height: 10, borderRadius: 5, marginTop: 7 }]} />
            </View>
          </SkeletonPulse>
        </View>

        <View style={[styles.sheet, { marginBottom: -CREW_BOTTOM_PAD }]}>
          <SkeletonPulse delay={60}>
            <View style={[styles.skelCream, { width: 132, height: 22, borderRadius: 8 }]} />
          </SkeletonPulse>
          <SkeletonPulse delay={120}>
            <View style={styles.skelCard}>
              <View style={[styles.skelCream, { width: '52%', height: 14, borderRadius: 7 }]} />
              <View style={[styles.skelCream, { width: '86%', height: 10, borderRadius: 5, marginTop: 10 }]} />
              <View style={[styles.skelCream, { width: '68%', height: 10, borderRadius: 5, marginTop: 6 }]} />
            </View>
          </SkeletonPulse>
          <SkeletonPulse delay={200}>
            <View style={styles.skelCard}>
              <View style={[styles.skelCream, { width: '44%', height: 14, borderRadius: 7 }]} />
              <View style={[styles.skelCream, { width: '78%', height: 10, borderRadius: 5, marginTop: 10 }]} />
            </View>
          </SkeletonPulse>
          <SkeletonPulse delay={280}>
            <View style={styles.skelCard}>
              <View style={[styles.skelCream, { width: '58%', height: 14, borderRadius: 7 }]} />
              <View style={[styles.skelCream, { width: '90%', height: 10, borderRadius: 5, marginTop: 10 }]} />
            </View>
          </SkeletonPulse>
        </View>
      </TabFocusFade>
    </Screen>
  );
}

export default function CrewScreen() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const [initialCachedOverview] = useState<CrewOverviewResponse | null>(() => {
    const crew = bootstrap?.crew;
    if (!crew) return null;
    const cached = crewOverviewCache.get(crew.id) ?? null;
    return cached && cached.crew.id === crew.id ? cached : null;
  });
  const [overview, setOverview] = useState<CrewOverviewResponse | null>(initialCachedOverview);
  const [manageNotice, setManageNotice] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [rotateOpen, setRotateOpen] = useState(false);
  const [rotateBusy, setRotateBusy] = useState(false);
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(() =>
    initialCachedOverview ? 'ready' : 'loading',
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [callReady, setCallReady] = useState<boolean | undefined>(undefined);
  const [actError, setActError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cheeringId, setCheeringId] = useState<string | null>(null);
  const [witnessBusyId, setWitnessBusyId] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copyTimer.current) clearTimeout(copyTimer.current);
    },
    [],
  );

  const loadAll = useCallback(async () => {
    setLoadError(null);
    setActError(null);
    try {
      const [ov, acts, contact] = await Promise.all([
        getCrewOverview(),
        listActivities(),
        getContact().catch(() => null),
      ]);
      crewOverviewCache.set(ov.crew.id, ov);
      setOverview(ov);
      setActivities(acts.activities.filter((a) => a.kind === 'group'));
      if (contact?.contact) setCallReady(contact.contact.callable === true);
      setLoadState('ready');
    } catch (err) {
      const msg = errorMessage(err);
      setLoadError(msg);
      setLoadState((prev) => (prev === 'ready' ? prev : 'error'));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadAll();
    }, [loadAll]),
  );

  const updateActivity = useCallback((next: ActivitySummary) => {
    setActivities((prev) => prev.map((a) => (a.id === next.id ? next : a)));
  }, []);

  const copyInvite = async () => {
    if (!overview?.crew.invite) return;
    await Clipboard.setStringAsync(overview.crew.invite.url);
    setCopiedInvite(true);
    if (copyTimer.current) clearTimeout(copyTimer.current);
    copyTimer.current = setTimeout(() => setCopiedInvite(false), 2200);
  };

  const openRename = () => {
    if (!overview) return;
    setRenameDraft(overview.crew.name);
    setRenameError(null);
    setRenameOpen(true);
  };

  const saveRename = async () => {
    if (renameBusy || !overview) return;
    const name = renameDraft.trim().replace(/\s+/g, ' ');
    if (name.length < 2) {
      setRenameError('Give your Crew a name (at least 2 characters).');
      return;
    }
    if (name.length > 40) {
      setRenameError('Keep the Crew name to 40 characters or fewer.');
      return;
    }
    setRenameError(null);
    setRenameBusy(true);
    try {
      const res = await renameCrew(name);
      setOverview((prev) => {
        if (!prev) return prev;
        const next = { ...prev, crew: res.crew };
        crewOverviewCache.set(next.crew.id, next);
        return next;
      });
      await refreshBootstrap();
      setRenameOpen(false);
      setManageNotice('Crew renamed.');
    } catch (err) {
      setRenameError(errorMessage(err));
    } finally {
      setRenameBusy(false);
    }
  };

  const confirmRotateInvite = async () => {
    if (rotateBusy || !overview) return;
    setRotateError(null);
    setRotateBusy(true);
    try {
      const res = await rotateCrewInvite();
      setOverview((prev) => {
        if (!prev) return prev;
        const next = { ...prev, crew: { ...prev.crew, invite: res.invite } };
        crewOverviewCache.set(next.crew.id, next);
        return next;
      });
      await refreshBootstrap();
      setRotateOpen(false);
      setManageNotice('New invite code created. The old code no longer works.');
    } catch (err) {
      setRotateError(errorMessage(err));
    } finally {
      setRotateBusy(false);
    }
  };

  const cheer = async (proofId: string) => {
    if (cheeringId) return;
    setActionError(null);
    setCheeringId(proofId);
    try {
      const res = await cheerProof(proofId);
      setOverview((prev) => {
        if (!prev || !prev.feed) return prev;
        return {
          ...prev,
          feed: prev.feed.map((item) =>
            item.proofId === proofId
              ? { ...item, cheerCount: res.cheerCount, cheeredByMe: res.cheeredByMe, canCheer: !res.cheeredByMe && item.canCheer }
              : item,
          ),
        };
      });
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setCheeringId(null);
    }
  };

  const submitWitness = async (
    proofId: string,
    action: { action: 'vouch' } | { action: 'flag'; reason: 'fake' | 'irrelevant' | 'unsafe' | 'other' },
  ) => {
    if (witnessBusyId) return;
    setActionError(null);
    setWitnessBusyId(proofId);
    try {
      await witnessProof(proofId, action);
      await loadAll();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setWitnessBusyId(null);
    }
  };

  const openFlagMenu = (item: FeedItem) => {
    Alert.alert(
      'Flag this proof?',
      'Flags are for proofs that look fake, off-topic or unsafe. Enough flags void a proof.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Fake', onPress: () => void submitWitness(item.proofId, { action: 'flag', reason: 'fake' }) },
        { text: 'Irrelevant', onPress: () => void submitWitness(item.proofId, { action: 'flag', reason: 'irrelevant' }) },
        { text: 'Unsafe', style: 'destructive', onPress: () => void submitWitness(item.proofId, { action: 'flag', reason: 'unsafe' }) },
      ],
    );
  };

  if (loadState === 'loading' && !overview) {
    const bootCrew = bootstrap?.crew ?? null;
    return (
      <CrewLoadingSkeleton
        name={bootCrew?.name ?? 'Your Crew'}
        memberCount={bootCrew?.memberCount}
        maxMembers={bootCrew?.maxMembers}
        role={bootCrew?.role ?? 'member'}
        inviteCode={bootCrew?.invite?.code ?? null}
      />
    );
  }

  if (loadState === 'error' || !overview) {
    return (
      <Screen>
        <ErrorState
          title="We couldn't load your Crew"
          message={loadError ?? 'Check your connection and try again.'}
          onRetry={() => {
            setLoadState('loading');
            void loadAll();
          }}
        />
      </Screen>
    );
  }

  const { crew, season, todayBoard, league, crewStreak, feed, feedLocked } = overview;

  const boardRows: {
    key: string;
    name: string;
    color: AvatarColor;
    isMe: boolean;
    line: string;
    badge: string;
    tone: 'leaf' | 'marigold' | 'neutral' | 'vermilion' | 'indigo' | 'sky';
    rank?: number | null;
  }[] = [];
  for (const entry of todayBoard.ranked) {
    boardRows.push({
      key: `ranked-${entry.proofId}`,
      name: entry.displayName,
      color: entry.avatarColor,
      isMe: entry.isMe,
      line: `${entry.skillName ?? 'Skill'}${entry.isDailyChamp ? ' · Daily champ' : ''}`,
      badge: entry.proofScore.toFixed(1),
      tone: 'leaf',
      rank: entry.rank,
    });
  }
  for (const entry of todayBoard.baselineToday) {
    boardRows.push({
      key: `baseline-${entry.userId}`,
      name: entry.displayName,
      color: entry.avatarColor,
      isMe: entry.isMe,
      line: `${entry.skillName ?? 'Skill'} · Baseline`,
      badge: entry.proofScore != null ? entry.proofScore.toFixed(1) : 'Baseline',
      tone: 'indigo',
    });
  }
  for (const entry of todayBoard.rescues) {
    boardRows.push({
      key: `rescue-${entry.userId}`,
      name: entry.displayName,
      color: entry.avatarColor,
      isMe: entry.isMe,
      line: `${entry.skillName ?? 'Skill'} · Rescue`,
      badge: entry.proofScore != null ? entry.proofScore.toFixed(1) : 'Rescue',
      tone: 'marigold',
    });
  }
  for (const entry of todayBoard.pending) {
    boardRows.push({
      key: `pending-${entry.userId}`,
      name: entry.displayName,
      color: entry.avatarColor,
      isMe: entry.isMe,
      line: `${entry.skillName ?? 'Skill'} · Not in yet`,
      badge: 'Pending',
      tone: 'neutral',
    });
  }
  for (const entry of todayBoard.rest) {
    boardRows.push({
      key: `rest-${entry.userId}`,
      name: entry.displayName,
      color: entry.avatarColor,
      isMe: entry.isMe,
      line: `${entry.skillName ?? 'Skill'} · Rest day`,
      badge: 'Rest',
      tone: 'neutral',
    });
  }

  const streakPct =
    crewStreak.todayRequired > 0 ? crewStreak.todaySubmitted / crewStreak.todayRequired : 0;

  return (
    <Screen
      /* Clear the dock + raised Log FAB so the footer and feed never sit under it at rest. */
      bottomPad={CREW_BOTTOM_PAD}
      background={LEAF_FIELD}
      lightStatusBar
      decor={<FieldDecor tone="leaf" />}
      contentStyle={styles.screenContent}
    >
      <TabFocusFade>
      <View style={styles.heroZone}>
        <View style={styles.topRow}>
          <Wordmark size={30} color={colors.cream} dot={colors.marigold} />
          <View style={styles.topRight}>
            <Star4 size={15} color={colors.marigoldLight} />
            <Text style={styles.roleText}>
              {overview.myRole === 'admin' ? 'You’re the admin' : 'Member'}
            </Text>
          </View>
        </View>

        <Reveal delay={20} y={8}>
          <View style={styles.crewTitleRow}>
            <Text
              style={styles.crewName}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
            >
              {crew.name}
            </Text>
            <Text style={styles.crewCount} numberOfLines={1}>
              {crew.memberCount} of {crew.maxMembers} members
            </Text>
          </View>
        </Reveal>

        {/* People + invite on slim horizontal rows — no tall hero stack, no boxed invite pill. */}
        <Reveal delay={45} y={6}>
          <View style={styles.peopleRow}>
            {overview.members.length > 0 ? (
              <View style={styles.memberStack}>
                {overview.members.slice(0, 5).map((member, index) => (
                  <View
                    key={member.userId}
                    style={[styles.stackAvatar, index > 0 && { marginLeft: -8 }, member.isMe && styles.stackAvatarMe]}
                  >
                    <Avatar name={member.displayName} color={member.avatarColor} size={24} />
                  </View>
                ))}
              </View>
            ) : null}
            <Text style={styles.memberStackText} numberOfLines={1}>
              {overview.members.length === 1
                ? 'Just you so far — invite a Crewmate'
                : `${overview.members.length} Crewmates pulling together`}
            </Text>
          </View>
          {crew.invite ? (
            <Pressable
              testID="crew-invite-copy"
              accessibilityRole="button"
              accessibilityLabel={copiedInvite ? 'Link copied' : 'Copy Crew invite link'}
              accessibilityLiveRegion="polite"
              onPress={() => void copyInvite()}
              style={({ pressed }) => [styles.inviteInline, pressed && { opacity: 0.8 }]}
              hitSlop={8}
            >
              <Text style={styles.inviteCodeHero}>Code {crew.invite.code}</Text>
              {copiedInvite ? (
                <View style={styles.inviteCopiedChip}>
                  <CheckIcon size={12} color={colors.ink} />
                  <Text style={styles.inviteCopiedText}>Copied!</Text>
                </View>
              ) : (
                <Text style={styles.inviteCopyLink}>Copy invite link</Text>
              )}
            </Pressable>
          ) : null}
        </Reveal>

        {loadError ? (
          <View style={{ marginTop: 12 }}>
            <ErrorBanner message={loadError} onRetry={() => void loadAll()} />
          </View>
        ) : null}
        {actionError ? (
          <View style={{ marginTop: 12 }}>
            <ErrorBanner message={actionError} />
          </View>
        ) : null}

        {/* Painted trail hero with summit trophy */}
        <Reveal delay={80} y={16}>
          <View style={styles.trailFrame}>
            <Image source={CREW_TRAIL} style={styles.trailImage} resizeMode="cover" />
            <View style={styles.trailShade} pointerEvents="none" />
            <View style={styles.trailRibbon}>
              <Ribbon tone="cream" textStyle={styles.trailRibbonText}>
                Season League
              </Ribbon>
            </View>
            <View style={styles.trailStar} pointerEvents="none">
              <Star4 size={15} color={colors.marigoldLight} />
            </View>
            <PopIn delay={220} from={0.4} style={styles.trophyWrap}>
              <View style={styles.trophyPlate}>
                <Trophy size={27} />
              </View>
            </PopIn>
            <View style={styles.trailCaption}>
              <Text style={styles.trailCaptionText} numberOfLines={1}>
                {eventLabel(season.event)} · Day {season.day} of {season.totalDays}
              </Text>
            </View>
          </View>
        </Reveal>

        {/* Crew streak card overlapping the trail */}
        <Reveal delay={170} y={14}>
          <View style={styles.streakCard}>
            <View style={styles.streakHeadRow}>
              <View style={styles.streakFlameBadge}>
                <Flame size={18} color={colors.vermilion} inner={colors.marigoldLight} />
              </View>
              <Text style={styles.streakKicker}>CREW STREAK</Text>
              <View style={styles.streakHeadRule} />
            </View>
            <View style={styles.streakTop}>
              <View style={styles.streakNumCol}>
                <PopIn delay={240} from={0.65}>
                  <Text style={styles.streakNumber}>{crewStreak.current}</Text>
                </PopIn>
                <Text style={styles.streakUnit}>
                  {crewStreak.current === 1 ? 'day' : 'days'} in a row
                </Text>
              </View>
              <View style={styles.streakRight}>
                <Text style={styles.streakTodayLabel}>Today</Text>
                <Text style={styles.streakTodayValue}>
                  {crewStreak.todayRequired > 0
                    ? `${crewStreak.todaySubmitted} of ${crewStreak.todayRequired} in`
                    : crewStreak.todayState === 'met'
                      ? 'Done'
                      : 'Safe'}
                </Text>
              </View>
            </View>
            {crewStreak.todayRequired > 0 ? (
              <View style={styles.streakTrack}>
                <Reveal
                  delay={300}
                  y={0}
                  duration={520}
                  style={[styles.streakFillWrap, { width: `${Math.round(Math.min(1, streakPct) * 100)}%` }]}
                >
                  <View style={[styles.streakFill, { width: '100%' }]} />
                </Reveal>
              </View>
            ) : null}
            <Text style={styles.streakNote}>{crewStreak.explanation}</Text>
          </View>
        </Reveal>
      </View>

      {/* Paper sheet: activities, board, league, feed */}
      <View style={styles.sheet}>
        {/* Admin: Manage Crew */}
        {overview.myRole === 'admin' ? (
          <>
            <View style={styles.sectionHead}>
              <Text style={styles.sectionTitle}>Manage Crew</Text>
              <Text style={styles.sectionCaption}>Admin</Text>
            </View>
            {manageNotice ? <NoticeBanner tone="success" message={manageNotice} /> : null}
            <Card tone="cream">
              <Pressable
                testID="crew-rename-open"
                accessibilityRole="button"
                onPress={openRename}
                style={({ pressed }) => [styles.manageRow, pressed && { opacity: 0.8 }]}
              >
                <View style={styles.flex}>
                  <Txt variant="bodyMedium">Rename Crew</Txt>
                  <Txt variant="small" style={{ marginTop: 2 }}>
                    Change the name your Crewmates see.
                  </Txt>
                </View>
                <Txt variant="label" color={colors.indigo}>
                  Edit
                </Txt>
              </Pressable>
              <View style={styles.manageDivider} />
              <Pressable
                testID="crew-rotate-open"
                accessibilityRole="button"
                onPress={() => {
                  setRotateError(null);
                  setRotateOpen(true);
                }}
                style={({ pressed }) => [styles.manageRow, pressed && { opacity: 0.8 }]}
              >
                <View style={styles.flex}>
                  <Txt variant="bodyMedium">Regenerate invite code</Txt>
                  <Txt variant="small" style={{ marginTop: 2 }}>
                    The old code stops working immediately.
                  </Txt>
                </View>
                <Txt variant="label" color={colors.indigo}>
                  New code
                </Txt>
              </Pressable>
            </Card>
          </>
        ) : null}

        {/* Group activities */}
        <Reveal delay={60} y={10}>
          <View style={styles.sectionHead}>
            <View style={styles.sectionTitleRow}>
              <Star4 size={14} color={colors.vermilion} />
              <Text style={styles.sectionTitle}>Group activities</Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push('/activity-new?kind=group' as never)}
              hitSlop={8}
              style={styles.sectionActionPill}
            >
              <Text style={styles.sectionLink}>+ Plan</Text>
            </Pressable>
          </View>
        </Reveal>
        {actError ? <ErrorBanner message={actError} onRetry={() => void loadAll()} /> : null}
        {activities.length === 0 ? (
          <Card tone="paper">
            <Txt variant="bodyMedium">No group activities yet.</Txt>
            <Txt variant="small" style={{ marginTop: 3 }}>
              Plan a Crew session — everyone can say Show up, Do it later or Not coming.
            </Txt>
            <Btn
              label="Plan a Crew activity"
              variant="secondary"
              size="md"
              onPress={() => router.push('/activity-new?kind=group' as never)}
              style={{ marginTop: 12 }}
            />
          </Card>
        ) : (
          activities.map((activity) => (
            <ActivityCard
              key={activity.id}
              activity={activity}
              onChanged={updateActivity}
              callReady={callReady}
            />
          ))
        )}

        {/* Today's board */}
        <Reveal delay={80} y={10}>
          <View style={[styles.sectionHead, { marginTop: 24 }]}>
            <View style={styles.sectionTitleRow}>
              <Star4 size={14} color={colors.vermilion} />
              <Text style={styles.sectionTitle}>Today&apos;s board</Text>
            </View>
            <Text style={styles.sectionCaption}>Proofs in today · ranked by score</Text>
          </View>
        </Reveal>
        {boardRows.length === 0 ? (
          <Reveal delay={100} y={10}>
            <Card tone="paper">
              <View style={styles.emptyRow}>
                <View style={styles.emptySeal}>
                  <Star4 size={16} color={colors.ink} />
                </View>
                <View style={styles.flex}>
                  <Txt variant="bodyMedium">The board opens with the first proof.</Txt>
                  <Txt variant="small" style={{ marginTop: 2 }}>
                    Log today&apos;s practice and your name goes up first.
                  </Txt>
                </View>
              </View>
            </Card>
          </Reveal>
        ) : (
          <Card padded={false} style={{ overflow: 'hidden' }}>
            {boardRows.map((row, index) => {
              const numeric = /^[0-9.]+$/.test(row.badge);
              const isChampion = row.rank === 1;
              const medalStyle =
                row.rank === 1
                  ? styles.boardRankGold
                  : row.rank === 2
                    ? styles.boardRankSilver
                    : row.rank === 3
                      ? styles.boardRankBronze
                      : null;
              const ringColor =
                row.tone === 'leaf'
                  ? colors.leaf
                  : row.tone === 'marigold'
                    ? colors.marigold
                    : row.tone === 'indigo'
                      ? colors.indigo
                      : colors.inkMuted;
              return (
                <Reveal key={row.key} delay={Math.min(index, 6) * 45} y={8}>
                  <View
                    style={[
                      styles.boardRow,
                      isChampion && styles.boardRowChampion,
                      row.isMe && styles.boardRowMe,
                      index < boardRows.length - 1 && styles.rowBorder,
                    ]}
                  >
                    {row.rank != null ? (
                      <View style={[styles.boardRankMedal, medalStyle]}>
                        {isChampion ? (
                          <Star4 size={14} color={colors.ink} />
                        ) : (
                          <Text style={[styles.boardRankNum, isChampion && { color: colors.ink }]}>
                            {row.rank}
                          </Text>
                        )}
                      </View>
                    ) : (
                      <View style={[styles.boardToneDot, { backgroundColor: ringColor }]} />
                    )}
                    <View style={[styles.boardAvatarRing, { borderColor: ringColor }]}>
                      <Avatar name={row.name} color={row.color} size={34} />
                    </View>
                    <View style={styles.flex}>
                      <Text style={styles.rowName} numberOfLines={1}>
                        {row.name}
                        {row.isMe ? ' (you)' : ''}
                      </Text>
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        {row.line}
                      </Text>
                    </View>
                    {numeric ? (
                      <View style={[styles.boardScoreShield, row.tone === 'indigo' && styles.boardScoreShieldIndigo]}>
                        <Text style={[styles.boardScore, row.tone === 'indigo' && { color: colors.cream }]}>
                          {row.badge}
                        </Text>
                      </View>
                    ) : (
                      <View style={styles.boardStatusPill}>
                        <Text style={styles.boardStatus} numberOfLines={1}>
                          {row.badge}
                        </Text>
                      </View>
                    )}
                  </View>
                </Reveal>
              );
            })}
          </Card>
        )}

        {/* Season league — painted podium banners */}
        <Reveal delay={80} y={10}>
          <View style={[styles.sectionHead, { marginTop: 26 }]}>
            <View style={styles.sectionTitleRow}>
              <Star4 size={14} color={colors.vermilion} />
              <Text style={styles.sectionTitle}>Season league</Text>
            </View>
            <View style={styles.leagueLegendRow}>
              <View style={styles.legendChip}><View style={[styles.legendDot, { backgroundColor: colors.leaf }]} /><Text style={styles.legendText}>5% growth</Text></View>
              <View style={styles.legendChip}><View style={[styles.legendDot, { backgroundColor: colors.marigold }]} /><Text style={styles.legendText}>55% quality</Text></View>
              <View style={styles.legendChip}><View style={[styles.legendDot, { backgroundColor: colors.vermilion }]} /><Text style={styles.legendText}>40% consistency</Text></View>
            </View>
          </View>
        </Reveal>
        {league.closed ? <Text style={styles.closedNote}>This season is closed.</Text> : null}
        <View style={{ gap: 10 }}>
          {league.rows.map((row, index) => {
            const podiumStyle =
              row.rank === 1
                ? styles.leagueBannerFirst
                : row.rank === 2
                  ? styles.leagueBannerSecond
                  : row.rank === 3
                    ? styles.leagueBannerThird
                    : null;
            const medalStyle =
              row.rank === 1
                ? styles.leagueMedalGold
                : row.rank === 2
                  ? styles.leagueMedalSilver
                  : row.rank === 3
                    ? styles.leagueMedalBronze
                    : null;
            return (
              <Reveal key={row.userId} delay={Math.min(index, 6) * 55} y={10}>
                <View style={[styles.leagueBanner, podiumStyle, row.isMe && styles.leagueBannerMe]}>
                  <View style={[styles.rankToken, medalStyle]}>
                    {row.rank === 1 ? (
                      <Star4 size={15} color={colors.ink} />
                    ) : (
                      <Text style={[styles.rankNum, (row.rank === 2 || row.rank === 3) && { color: colors.ink }]}>
                        {row.rank ?? '—'}
                      </Text>
                    )}
                  </View>
                  <View style={[styles.leagueAvatarRing, { borderColor: row.rank === 1 ? colors.marigold : colors.ink }]}>
                    <Avatar name={row.displayName} color={row.avatarColor} size={36} />
                  </View>
                  <View style={styles.flex}>
                    <View style={styles.leagueNameRow}>
                      <Text style={styles.rowName} numberOfLines={1}>
                        {row.displayName}
                        {row.isMe ? ' (you)' : ''}
                      </Text>
                      {row.mostImproved ? (
                        <View style={styles.improvedPill}>
                          <Text style={styles.improved}>★ Most improved</Text>
                        </View>
                      ) : null}
                    </View>
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {row.skillName ?? 'Skill'}
                    </Text>
                    {row.eligible && row.points ? (
                      <View style={styles.leagueStackBar}>
                        <View style={[styles.leagueStackSeg, { flex: Math.max(row.points.growth, 0.02), backgroundColor: colors.leaf }]} />
                        <View style={[styles.leagueStackSeg, { flex: Math.max(row.points.quality, 0.02), backgroundColor: colors.marigold }]} />
                        <View style={[styles.leagueStackSeg, { flex: Math.max(row.points.consistency, 0.02), backgroundColor: colors.vermilion }]} />
                      </View>
                    ) : null}
                  </View>
                  {row.eligible && row.leagueScore != null ? (
                    <View style={[styles.scoreShield, row.rank === 1 && styles.scoreShieldFirst]}>
                      <Text style={styles.scoreShieldText}>{row.leagueScore.toFixed(1)}</Text>
                      <Text style={styles.scoreShieldLabel}>PTS</Text>
                    </View>
                  ) : (
                    <View style={styles.unplacedPill}>
                      <Text style={styles.boardStatus} numberOfLines={1}>
                        {row.status === 'baseline_set' ? 'Baseline set' : 'Unplaced'}
                      </Text>
                    </View>
                  )}
                </View>
              </Reveal>
            );
          })}
        </View>
        <Text style={styles.leagueFine}>
          {league.explainer.formula} {league.explainer.eligibility}
        </Text>

        {/* Feed */}
        <Reveal delay={60} y={10}>
          <View style={[styles.sectionHead, { marginTop: 26 }]}>
            <View style={styles.sectionTitleRow}>
              <Star4 size={14} color={colors.vermilion} />
              <Text style={styles.sectionTitle}>Crew feed</Text>
            </View>
            <Text style={styles.sectionCaption}>Cheer the work · Vouch when asked</Text>
          </View>
        </Reveal>
        {feedLocked || !feed ? (
          <Card tone="paper">
            <View style={styles.lockedHead}>
              <Flame size={18} color={colors.vermilion} inner={colors.marigoldLight} />
              <Txt variant="bodyMedium" style={styles.flex}>
                Your Crew feed unlocks once you submit today&apos;s proof.
              </Txt>
            </View>
            <Txt variant="small" style={{ marginTop: 3 }}>
              Show up first — then cheer the others on.
            </Txt>
            <Btn
              label="Log today's practice"
              variant="secondary"
              size="md"
              onPress={() => router.push('/log')}
              style={{ marginTop: 12 }}
            />
          </Card>
        ) : feed.length === 0 ? (
          <Card tone="paper">
            <View style={styles.emptyRow}>
              <View style={[styles.emptySeal, { backgroundColor: colors.marigoldSoft }]}>
                <Flame size={16} color={colors.vermilion} inner={colors.marigoldLight} />
              </View>
              <View style={styles.flex}>
                <Txt variant="bodyMedium">The feed fills as your Crew practises.</Txt>
                <Txt variant="small" style={{ marginTop: 2 }}>
                  Submit a proof and cheer a Crewmate to start the roll.
                </Txt>
              </View>
            </View>
          </Card>
        ) : (
          feed.slice(0, 8).map((item, index) => (
            <Reveal key={item.proofId} delay={Math.min(index, 6) * 50} y={10}>
            <Card tone="cream" style={styles.feedCard}>
              <View style={styles.feedHead}>
                <View style={styles.feedAvatarRing}>
                  <Avatar name={item.displayName} color={item.avatarColor} size={36} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {item.displayName}
                    {item.isMe ? ' (you)' : ''}
                  </Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {item.skillName ?? 'Skill'} · {eventLabel(item.event)} · {formatRelativeTime(item.createdAt)}
                  </Text>
                </View>
                {item.proofScore != null ? (
                  <Text style={styles.feedScore}>{item.proofScore.toFixed(1)}</Text>
                ) : (
                  <Text style={styles.boardStatus}>
                    {item.status === 'needs_witness'
                      ? 'Needs a Crewmate'
                      : item.status === 'scored'
                        ? 'Scored'
                        : 'Pending'}
                  </Text>
                )}
              </View>
              {item.quote || item.transcript ? (
                <View style={styles.feedQuote}>
                  <Text style={styles.feedQuoteText}>“{(item.quote || item.transcript || '').trim()}”</Text>
                </View>
              ) : null}
              {item.capped || item.isRescue || item.isBaseline ? (
                <Text style={styles.feedFine}>
                  {[item.isBaseline ? 'Baseline' : null, item.isRescue ? 'Rescue' : null, item.capped ? 'Capped at 6.0' : null]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              ) : null}
              <View style={styles.feedFoot}>
                {item.vouchedByDisplayName ? (
                  <Txt variant="tiny" style={styles.flex}>
                    Vouched by {item.vouchedByDisplayName}
                  </Txt>
                ) : item.myWitnessAction ? (
                  <Txt variant="tiny" style={styles.flex}>
                    You {item.myWitnessAction === 'vouch' ? 'vouched for' : 'flagged'} this proof.
                  </Txt>
                ) : (
                  <View style={styles.flex} />
                )}
                {item.canVouch ? (
                  <Btn
                    label={witnessBusyId === item.proofId ? 'Vouching…' : 'Vouch'}
                    variant="leaf"
                    size="sm"
                    full={false}
                    loading={witnessBusyId === item.proofId}
                    onPress={() => void submitWitness(item.proofId, { action: 'vouch' })}
                  />
                ) : null}
                {item.canFlag ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => openFlagMenu(item)}
                    disabled={witnessBusyId !== null}
                    hitSlop={8}
                    style={{ paddingHorizontal: 4, paddingVertical: 6 }}
                  >
                    <Text style={styles.flagLink}>Flag</Text>
                  </Pressable>
                ) : null}
                {item.canCheer ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Cheer ${item.displayName}`}
                    onPress={() => void cheer(item.proofId)}
                    disabled={cheeringId === item.proofId}
                    style={({ pressed }) => [styles.cheerBtn, pressed && { opacity: 0.85 }]}
                  >
                    {cheeringId === item.proofId ? (
                      <ActivityIndicator size="small" color={colors.ink} />
                    ) : (
                      <Text style={styles.cheerText}>
                        Cheer{item.cheerCount > 0 ? ` · ${item.cheerCount}` : ''}
                      </Text>
                    )}
                  </Pressable>
                ) : item.cheerCount > 0 || item.cheeredByMe ? (
                  <Text style={styles.cheeredText}>
                    {item.cheerCount}
                    {item.cheeredByMe ? ' · You cheered' : ' cheers'}
                  </Text>
                ) : null}
              </View>
            </Card>
            </Reveal>
          ))
        )}

        <Text style={styles.footerNote}>
          Signed in as {bootstrap?.profile.displayName ?? 'you'} · Crew kept private to members.
        </Text>
      </View>
      </TabFocusFade>

      {/* Rename Crew sheet (admin) */}
      <Sheet
        fit
        visible={renameOpen}
        onClose={() => {
          if (!renameBusy) setRenameOpen(false);
        }}
        title="Rename Crew"
        footer={
          <Btn
            testID="crew-rename-save"
            label={renameBusy ? 'Saving…' : 'Save Crew name'}
            onPress={() => void saveRename()}
            loading={renameBusy}
            disabled={!renameDraft.trim() || renameDraft.trim() === (overview?.crew.name ?? '')}
          />
        }
      >
        {renameError ? <ErrorBanner message={renameError} /> : null}
        <Field
          testID="crew-rename-input"
          label="Crew name"
          value={renameDraft}
          onChangeText={(text) => {
            setRenameDraft(text);
            if (renameError) setRenameError(null);
          }}
          placeholder="e.g. The Practice Room"
          maxLength={40}
          autoCapitalize="words"
          editable={!renameBusy}
        />
        <Txt variant="small">
          Your Crewmates will see the new name on boards, the feed and invites.
        </Txt>
      </Sheet>

      {/* Regenerate invite code sheet (admin) */}
      <Sheet
        fit
        visible={rotateOpen}
        onClose={() => {
          if (!rotateBusy) setRotateOpen(false);
        }}
        title="Regenerate invite code?"
        footer={
          <>
            {rotateError ? <ErrorBanner message={rotateError} /> : null}
            <Btn
              testID="crew-rotate-confirm"
              label={rotateBusy ? 'Creating a new code…' : 'Create new invite code'}
              variant="danger"
              onPress={() => void confirmRotateInvite()}
              loading={rotateBusy}
            />
          </>
        }
      >
        <Txt variant="body">
          The current invite code{overview?.crew.invite ? ` (${overview.crew.invite.code})` : ''} stops
          working immediately. Anyone who already joined stays in the Crew.
        </Txt>
        <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 10 }}>
          Share the new code or invite link with friends you want to join.
        </Txt>
        <Btn
          label="Cancel"
          variant="secondary"
          size="md"
          onPress={() => setRotateOpen(false)}
          disabled={rotateBusy}
          style={{ marginTop: 14 }}
        />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenContent: { paddingHorizontal: 0 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },

  heroZone: { paddingHorizontal: 20 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  roleText: { fontFamily: fonts.semibold, fontSize: 12.5, color: 'rgba(251,241,222,0.9)' },

  /* Compact Crew hero: name + member count on one line, slim people/invite rows. */
  crewTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 6,
  },
  crewName: {
    flex: 1,
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.5,
    color: colors.cream,
  },
  crewCount: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    lineHeight: 16,
    color: 'rgba(251,241,222,0.84)',
    marginBottom: 5,
  },
  peopleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  inviteInline: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 10,
    marginTop: 5,
    paddingVertical: 3,
  },
  inviteCodeHero: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 13.5,
    letterSpacing: 1.1,
    color: colors.cream,
  },
  inviteCopyLink: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.cream,
    textDecorationLine: 'underline',
  },
  inviteCopiedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.marigold,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  inviteCopiedText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.ink },

  manageRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  manageDivider: { height: 1, backgroundColor: 'rgba(27,26,47,0.10)', marginVertical: 2 },

  /* Wide painted strip (was a tall banner that pushed the streak card below the fold). */
  trailFrame: {
    marginTop: 12,
    height: 112,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.ink,
    overflow: 'hidden',
    backgroundColor: colors.leafDeep,
    ...shadows.cardSmall,
  },
  trailImage: { width: '100%', height: '100%' },
  trailRibbon: { position: 'absolute', top: 8, left: 8 },
  trailRibbonText: { fontSize: 11.5, lineHeight: 14, paddingLeft: 8, paddingRight: 16, paddingVertical: 3 },
  trophyWrap: { position: 'absolute', right: 10, top: 8 },
  trophyPlate: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.marigoldLight,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },

  streakCard: {
    backgroundColor: colors.cream,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.ink,
    padding: 12,
    marginTop: 10,
    ...shadows.cardSmall,
  },
  streakKicker: { fontFamily: fonts.bold, fontSize: 12.5, lineHeight: 17, letterSpacing: 0.6, color: colors.vermilionDeep },
  streakTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  streakNumCol: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  streakNumber: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 38,
    lineHeight: 40,
    letterSpacing: -0.8,
    color: colors.indigo,
  },
  streakUnit: { fontFamily: fonts.semibold, fontSize: 13.5, lineHeight: 18, color: colors.inkSoft, marginBottom: 5 },
  streakRight: { alignItems: 'flex-end', marginTop: 2 },
  streakTodayLabel: { fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft },
  streakTodayValue: { fontFamily: fonts.display, fontWeight: '700', fontSize: 17, lineHeight: 21, color: colors.ink },
  streakTrack: {
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
    marginTop: 6,
  },
  streakFillWrap: { height: '100%' },
  streakFill: { height: '100%', backgroundColor: colors.marigold, borderRadius: 3 },
  streakNote: { fontFamily: fonts.body, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, marginTop: 6 },

  sheet: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderTopWidth: 2,
    borderLeftWidth: 2,
    borderRightWidth: 2,
    borderColor: colors.ink,
    marginTop: 14,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 20,
    /* Let the cream panel run to the bottom edge while Screen keeps the scroll clearance. */
    marginBottom: -CREW_BOTTOM_PAD,
  },
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  sectionTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 22, lineHeight: 27, color: colors.ink },
  sectionLink: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.indigo, textDecorationLine: 'underline' },
  sectionCaption: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft },
  closedNote: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.vermilionDeep, marginBottom: 8 },

  boardRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, paddingVertical: 11 },
  rowBorder: { borderBottomWidth: 1.5, borderBottomColor: 'rgba(27,26,47,0.10)' },
  rowName: { fontFamily: fonts.semibold, fontSize: 15.5, lineHeight: 20, color: colors.ink },
  rowMeta: { fontFamily: fonts.body, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, marginTop: 1 },
  boardScore: { fontFamily: fonts.display, fontWeight: '700', fontSize: 21, lineHeight: 25, color: colors.indigo },
  boardStatus: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.inkSoft, maxWidth: 92, textAlign: 'right' },

  leagueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.cream,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 10,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  leagueBannerMe: { backgroundColor: colors.marigoldSoft, borderWidth: 2 },
  rankToken: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.indigo,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },
  rankNum: { fontFamily: fonts.display, fontWeight: '700', fontSize: 15, lineHeight: 18, color: colors.cream },
  improved: { fontFamily: fonts.bold, fontSize: 11.5, lineHeight: 15, color: colors.vermilionDeep, marginTop: 1 },
  scoreShield: {
    minWidth: 62,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.marigoldLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  scoreShieldText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 20, lineHeight: 23, color: colors.ink },
  scoreShieldLabel: { fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 12, letterSpacing: 0.8, color: 'rgba(27,26,47,0.7)' },
  leagueFine: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.inkSoft, marginTop: 10 },

  lockedHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  feedCard: { marginBottom: 12, padding: 14 },
  feedHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  feedScore: { fontFamily: fonts.display, fontWeight: '700', fontSize: 24, lineHeight: 28, color: colors.leaf },
  feedQuote: {
    alignSelf: 'stretch',
    backgroundColor: colors.paper,
    borderWidth: 1.8,
    borderColor: colors.ink,
    borderLeftWidth: 5,
    borderLeftColor: colors.marigold,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginTop: 10,
  },
  feedQuoteText: { fontFamily: fonts.displayItalic, fontSize: 15.5, lineHeight: 21, color: colors.ink },
  feedFine: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.inkSoft, marginTop: 8 },
  feedFoot: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 10 },
  flagLink: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.vermilionDeep, textDecorationLine: 'underline' },
  cheerBtn: {
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.marigoldSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minWidth: 78,
    alignItems: 'center',
    ...shadows.cardSmall,
  },
  cheerText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 13.5, color: colors.ink },
  cheeredText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.inkSoft },
  footerNote: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, color: colors.inkSoft, textAlign: 'center', marginTop: 18 },

  /* Painted Crew redesign */
  memberStack: { flexDirection: 'row', alignItems: 'center' },
  stackAvatar: {
    borderWidth: 1.5,
    borderColor: colors.cream,
    borderRadius: 14,
    backgroundColor: colors.leafDeep,
  },
  stackAvatarMe: { borderColor: colors.marigold },
  memberStackText: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: 'rgba(251,241,222,0.88)',
  },
  trailShade: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 34,
    backgroundColor: 'rgba(21,92,61,0.6)',
  },
  trailStar: { position: 'absolute', right: 58, top: 14 },
  /* Plain caption text on the painted strip (no cream label pill). */
  trailCaption: { position: 'absolute', left: 10, bottom: 7 },
  trailCaptionText: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 14, color: colors.cream },
  streakHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 2 },
  streakFlameBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.marigold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakHeadRule: { flex: 1, height: 1, borderRadius: 1, backgroundColor: 'rgba(27,26,47,0.12)' },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  sectionActionPill: {
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.marigoldSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  boardRowChampion: { backgroundColor: colors.marigoldSoft },
  boardRowMe: { borderLeftWidth: 4, borderLeftColor: colors.vermilion },
  boardRankMedal: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.indigo,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },
  boardRankGold: { backgroundColor: colors.marigoldLight },
  boardRankSilver: { backgroundColor: colors.cream },
  boardRankBronze: { backgroundColor: colors.paperDeep },
  boardRankNum: { fontFamily: fonts.display, fontWeight: '700', fontSize: 14, lineHeight: 17, color: colors.cream },
  boardToneDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.8,
    borderColor: colors.ink,
    marginHorizontal: 10,
  },
  boardAvatarRing: {
    borderWidth: 1.5,
    borderRadius: 21,
    padding: 1.5,
    backgroundColor: colors.cream,
  },
  boardScoreShield: {
    minWidth: 50,
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.marigoldSoft,
    paddingHorizontal: 8,
    paddingVertical: 4,
    ...shadows.cardSmall,
  },
  boardScoreShieldIndigo: { backgroundColor: colors.indigo },
  boardStatusPill: {
    borderWidth: 1.8,
    borderColor: 'rgba(27,26,47,0.25)',
    borderRadius: 999,
    backgroundColor: colors.paper,
    paddingHorizontal: 9,
    paddingVertical: 4,
    maxWidth: 100,
  },
  leagueLegendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, justifyContent: 'flex-end' },
  legendChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1.5,
    borderColor: 'rgba(27,26,47,0.18)',
    borderRadius: 999,
    backgroundColor: colors.paper,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
  },
  legendDot: { width: 7, height: 7, borderRadius: 3.5, borderWidth: 1, borderColor: colors.ink },
  legendText: { fontFamily: fonts.semibold, fontSize: 9.5, lineHeight: 12, color: colors.inkSoft },
  leagueBannerFirst: { backgroundColor: '#FCE3A6', borderWidth: 2 },
  leagueBannerSecond: { backgroundColor: colors.paper },
  leagueBannerThird: { backgroundColor: colors.marigoldSoft },
  leagueMedalGold: { backgroundColor: colors.marigoldLight },
  leagueMedalSilver: { backgroundColor: colors.cream },
  leagueMedalBronze: { backgroundColor: colors.paperDeep },
  leagueAvatarRing: {
    borderWidth: 1.5,
    borderRadius: 23,
    padding: 1.5,
    backgroundColor: colors.cream,
  },
  leagueNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  improvedPill: {
    borderWidth: 1.6,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.marigoldLight,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  leagueStackBar: {
    flexDirection: 'row',
    height: 5,
    borderRadius: 3,
    borderWidth: 1.2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    overflow: 'hidden',
    marginTop: 5,
    maxWidth: 150,
  },
  leagueStackSeg: { height: '100%' },
  scoreShieldFirst: { backgroundColor: colors.marigold, borderWidth: 2 },
  unplacedPill: {
    borderWidth: 1.8,
    borderColor: 'rgba(27,26,47,0.25)',
    borderRadius: 999,
    backgroundColor: colors.cream,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  feedAvatarRing: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 22,
    padding: 1.5,
    backgroundColor: colors.marigoldSoft,
  },
  emptyRow: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  emptySeal: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.marigoldLight,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },

  /* First-open Crew skeleton (painted, matches loaded hero + sheet) */
  crewLoadingNote: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    color: 'rgba(251,241,222,0.74)',
    marginTop: 5,
  },
  skelTrailFrame: {
    height: 112,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.ink,
    overflow: 'hidden',
    backgroundColor: colors.leafDeep,
  },
  skelTrailImage: { width: '100%', height: '100%' },
  skelTrailDim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(21,92,61,0.34)',
  },
  skelTrailSheen: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: '42%',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  skelStreakCard: {
    backgroundColor: colors.cream,
    borderRadius: 18,
    borderWidth: 1.5,
    borderColor: colors.ink,
    padding: 12,
    marginTop: 10,
  },
  skelStreakRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  skelCream: { backgroundColor: 'rgba(27,26,47,0.15)' },
  skelCard: {
    borderWidth: 1,
    borderColor: 'rgba(27,26,47,0.18)',
    borderRadius: 16,
    backgroundColor: 'rgba(27,26,47,0.06)',
    padding: 14,
    marginTop: 12,
  },
});
