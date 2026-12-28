import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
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
import type {
  ActivitySummary,
  CrewMemberView,
  CrewOverviewResponse,
  DailyBoard,
  FeedItem,
} from '@/api/contracts';
import { colors, fonts, shadows } from '@/theme/tokens';
import {
  Avatar,
  Badge,
  Btn,
  Card,
  ErrorBanner,
  ErrorState,
  Field,
  NoticeBanner,
  Screen,
  Sheet,
  Txt,
} from '@/components/ui';
import { ActivityCard } from '@/components/ActivityCard';
import { CheckIcon } from '@/components/icons';
import { Flame, Star4 } from '@/components/painted/Motifs';
import { FieldDecor } from '@/components/painted/Scenes';
import { Reveal, SkeletonPulse } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { eventLabel } from '@/lib/format';

/* Bottom scroll clearance for the dock (same role as Today's bottomPad). */
const CREW_BOTTOM_PAD = 84;
/** Last crew overview per Crew id: returning to the tab renders real content on the first frame. */
const crewOverviewCache = new Map<string, CrewOverviewResponse>();

type DayStatusTone = 'leaf' | 'indigo' | 'marigold' | 'neutral';

interface MemberDayStatus {
  /** Right-side badge: score ("8.3"), "Baseline", "Pending", "Rest", "Not in yet". */
  badge: string;
  tone: DayStatusTone;
  /** Story ring colour: leaf for proof in today, butter for pending, paperDeep for rest. */
  ringColor: string;
  /** Short status word for the person-card subline. */
  word: string;
}

/** Map a member's day state from the today board groups (ranked → baseline → rescue → pending → rest). */
function memberDayStatus(userId: string, todayBoard: DailyBoard): MemberDayStatus {
  const ranked = todayBoard.ranked.find((entry) => entry.userId === userId);
  if (ranked) {
    return {
      badge: ranked.proofScore.toFixed(1),
      tone: 'leaf',
      ringColor: colors.leaf,
      word: ranked.isDailyChamp ? 'Daily champ' : 'Proof in',
    };
  }
  const baseline = todayBoard.baselineToday.find((entry) => entry.userId === userId);
  if (baseline) {
    return { badge: 'Baseline', tone: 'indigo', ringColor: colors.leaf, word: 'Baseline' };
  }
  const rescue = todayBoard.rescues.find((entry) => entry.userId === userId);
  if (rescue) {
    return {
      badge: rescue.proofScore != null ? rescue.proofScore.toFixed(1) : 'Rescue',
      tone: 'marigold',
      ringColor: colors.leaf,
      word: 'Rescue',
    };
  }
  const pending = todayBoard.pending.find((entry) => entry.userId === userId);
  if (pending) {
    return { badge: 'Pending', tone: 'neutral', ringColor: colors.butter, word: 'Pending' };
  }
  const rest = todayBoard.rest.find((entry) => entry.userId === userId);
  if (rest) {
    return { badge: 'Rest', tone: 'neutral', ringColor: colors.paperDeep, word: 'Rest day' };
  }
  return { badge: 'Not in yet', tone: 'neutral', ringColor: colors.paperDeep, word: 'Not in yet' };
}

function firstNameOf(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return 'Friend';
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

function finePrintFor(item: FeedItem): string | null {
  const parts = [
    item.isBaseline ? 'Baseline' : null,
    item.isRescue ? 'Rescue' : null,
    item.capped ? 'Capped' : null,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Shared witness/cheer actions for a Crew update — used on update cards and inside the story sheet.
 * Keeps Vouch / Flag / Cheer behaviours identical everywhere.
 */
function UpdateActions({
  item,
  witnessBusyId,
  cheeringId,
  onVouch,
  onFlag,
  onCheer,
}: {
  item: FeedItem;
  witnessBusyId: string | null;
  cheeringId: string | null;
  onVouch: (proofId: string) => void;
  onFlag: (item: FeedItem) => void;
  onCheer: (proofId: string) => void;
}) {
  const hasAny =
    item.vouchedByDisplayName ||
    item.myWitnessAction ||
    item.canVouch ||
    item.canFlag ||
    item.canCheer ||
    item.cheerCount > 0 ||
    item.cheeredByMe;
  if (!hasAny) return null;
  return (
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
          onPress={() => onVouch(item.proofId)}
        />
      ) : null}
      {item.canFlag ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => onFlag(item)}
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
          onPress={() => onCheer(item.proofId)}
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
  );
}

/**
 * First-open Crew tab placeholder: painted leaf field + real Crew name/member count/invite code
 * from the auth bootstrap, with pulsing skeleton header, stories, updates and Crewmate cards.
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
      : 'Loading Crew…';
  return (
    <Screen bottomPad={CREW_BOTTOM_PAD} background={colors.fieldMint} decor={<FieldDecor tone="leaf" />}>
      <View style={styles.topRow}>
        <Wordmark size={30} color={colors.ink} dot={colors.marigold} />
        <View style={styles.topRight}>
          <Star4 size={15} color={colors.marigold} />
          <Text style={styles.roleText}>{role === 'admin' ? 'You’re the admin' : 'Member'}</Text>
        </View>
      </View>
      <View testID="crew-skeleton">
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
        <Text style={styles.crewLoadingNote}>Loading Crew…</Text>

        {/* Compact streak strip placeholder */}
        <SkeletonPulse delay={40} style={{ marginTop: 12 }}>
          <View style={styles.skelStrip} />
        </SkeletonPulse>

        {/* Stories row placeholders */}
        <SkeletonPulse delay={80} style={{ marginTop: 20 }}>
          <View style={[styles.skelCream, { width: 124, height: 20, borderRadius: 8 }]} />
          <View style={styles.skelStoriesRow}>
            {[0, 1, 2, 3, 4].map((index) => (
              <View key={index} style={styles.skelStory}>
                <View style={styles.skelStoryCircle} />
                <View style={[styles.skelCream, { width: 34, height: 8, borderRadius: 4, marginTop: 6 }]} />
              </View>
            ))}
          </View>
        </SkeletonPulse>

        {/* 2 update card skeletons */}
        {[0, 1].map((index) => (
          <SkeletonPulse key={index} delay={130 + index * 60}>
            <View style={styles.skelCard}>
              <View style={styles.skelRowHead}>
                <View style={styles.skelAvatar} />
                <View style={styles.flex}>
                  <View style={[styles.skelCream, { width: '48%', height: 12, borderRadius: 6 }]} />
                  <View style={[styles.skelCream, { width: '72%', height: 9, borderRadius: 5, marginTop: 7 }]} />
                </View>
              </View>
              <View style={[styles.skelCream, { width: '92%', height: 10, borderRadius: 5, marginTop: 12 }]} />
              <View style={[styles.skelCream, { width: '64%', height: 10, borderRadius: 5, marginTop: 6 }]} />
            </View>
          </SkeletonPulse>
        ))}

        {/* 2 person card skeletons */}
        <SkeletonPulse delay={240} style={{ marginTop: 22 }}>
          <View style={[styles.skelCream, { width: 104, height: 18, borderRadius: 8 }]} />
        </SkeletonPulse>
        {[0, 1].map((index) => (
          <SkeletonPulse key={index} delay={270 + index * 60}>
            <View style={styles.skelPersonCard}>
              <View style={styles.skelAvatar} />
              <View style={styles.flex}>
                <View style={[styles.skelCream, { width: '42%', height: 12, borderRadius: 6 }]} />
                <View style={[styles.skelCream, { width: '66%', height: 9, borderRadius: 5, marginTop: 7 }]} />
              </View>
              <View style={[styles.skelCream, { width: 46, height: 20, borderRadius: 10 }]} />
            </View>
          </SkeletonPulse>
        ))}
      </View>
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
  const [storyMemberId, setStoryMemberId] = useState<string | null>(null);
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
        const next = {
          ...prev,
          feed: prev.feed.map((item) =>
            item.proofId === proofId
              ? { ...item, cheerCount: res.cheerCount, cheeredByMe: res.cheeredByMe, canCheer: !res.cheeredByMe && item.canCheer }
              : item,
          ),
        };
        crewOverviewCache.set(next.crew.id, next);
        return next;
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

  /* You first in stories + Crewmates (server order kept for everyone else). */
  const membersSorted = [
    ...overview.members.filter((member) => member.isMe),
    ...overview.members.filter((member) => !member.isMe),
  ];
  const statusFor = (member: CrewMemberView) => memberDayStatus(member.userId, todayBoard);

  const todayFeed = feed ? feed.filter((item) => item.proofDate === season.proofDate) : [];
  const usingTodayFeed = todayFeed.length > 0;
  const updateItems = feedLocked || !feed ? [] : usingTodayFeed ? todayFeed.slice(0, 4) : feed.slice(0, 3);

  const storyMember = storyMemberId
    ? membersSorted.find((member) => member.userId === storyMemberId) ?? null
    : null;
  const storyStatus = storyMember ? statusFor(storyMember) : null;
  const storyItem =
    storyMember && feed
      ? usingTodayFeed
        ? feed.find(
            (item) => item.userId === storyMember.userId && item.proofDate === season.proofDate,
          ) ?? null
        : feed.find((item) => item.userId === storyMember.userId) ?? null
      : null;

  const streakLine =
    crewStreak.todayRequired > 0
      ? `Crew streak · ${crewStreak.current} ${crewStreak.current === 1 ? 'day' : 'days'} · Today ${
          crewStreak.todaySubmitted >= crewStreak.todayRequired
            ? 'All in'
            : `${crewStreak.todaySubmitted}/${crewStreak.todayRequired}`
        }`
      : `Crew streak · ${crewStreak.current} ${crewStreak.current === 1 ? 'day' : 'days'} · Today ${
          crewStreak.todayState === 'met' ? 'done' : 'safe'
        }`;

  return (
    <Screen bottomPad={CREW_BOTTOM_PAD} background={colors.fieldMint} decor={<FieldDecor tone="leaf" />}>
      {/* Compact header on mint */}
      <View style={styles.topRow}>
        <Wordmark size={30} color={colors.ink} dot={colors.marigold} />
        <View style={styles.topRight}>
          <Star4 size={15} color={colors.marigold} />
          <Text style={styles.roleText}>
            {overview.myRole === 'admin' ? 'You’re the admin' : 'Member'}
          </Text>
        </View>
      </View>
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
      {crew.invite ? (
        <Pressable
          testID="crew-invite-copy"
          accessibilityRole="button"
          accessibilityLabel={copiedInvite ? 'Link copied' : 'Copy Crew invite link'}
          accessibilityLiveRegion="polite"
          onPress={() => void copyInvite()}
          style={({ pressed }) => [styles.inviteInline, pressed && { opacity: 0.8 }]}
          hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
        >
          <Text style={styles.inviteCodeHero}>Code {crew.invite.code}</Text>
          {copiedInvite ? (
            <View style={styles.inviteCopiedChip}>
              <CheckIcon size={12} color={colors.ink} />
              <Text style={styles.inviteCopiedText}>Copied</Text>
            </View>
          ) : (
            <Text style={styles.inviteCopyLink}>Copy invite link</Text>
          )}
        </Pressable>
      ) : null}
      <View style={styles.streakStrip}>
        <View style={styles.streakFlameBadge}>
          <Flame size={15} color={colors.vermilion} inner={colors.marigoldLight} />
        </View>
        <Text style={styles.streakStripText} numberOfLines={1}>
          {streakLine}
        </Text>
      </View>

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

      {/* 1. Crew updates — first view */}
      <Reveal delay={40} y={10}>
        <View style={[styles.sectionHead, { marginTop: 20 }]}>
          <View style={styles.sectionTitleRow}>
            <Star4 size={14} color={colors.vermilionDeep} />
            <Text style={styles.sectionTitle}>Crew updates</Text>
          </View>
        </View>
      </Reveal>

      {membersSorted.length > 0 ? (
        <Reveal delay={60} y={8}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            testID="crew-stories"
            style={styles.storiesScroll}
            contentContainerStyle={styles.storiesContent}
          >
            {membersSorted.map((member) => {
              const status = statusFor(member);
              return (
                <Pressable
                  key={member.userId}
                  testID={`crew-story-${member.userId}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${member.displayName} update`}
                  onPress={() => setStoryMemberId(member.userId)}
                  style={({ pressed }) => [styles.storyItem, pressed && { opacity: 0.85 }]}
                >
                  <View style={[styles.storyRing, { borderColor: status.ringColor }]}>
                    <View style={styles.storyInkRing}>
                      <Avatar name={member.displayName} color={member.avatarColor} size={48} />
                    </View>
                  </View>
                  <Text style={styles.storyName} numberOfLines={1}>
                    {firstNameOf(member.displayName)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </Reveal>
      ) : null}

      {feedLocked || !feed ? (
        <Reveal delay={80} y={10}>
          <View testID="crew-updates">
            <Card tone="cream">
              <View style={styles.lockedHead}>
                <Flame size={18} color={colors.vermilionDeep} inner={colors.marigoldLight} />
                <Txt variant="bodyMedium" style={styles.flex}>
                  Log today&apos;s practice to see Crew updates.
                </Txt>
              </View>
              <Btn
                label="Log practice"
                variant="secondary"
                size="md"
                onPress={() => router.push('/log')}
                style={{ marginTop: 12 }}
              />
            </Card>
          </View>
        </Reveal>
      ) : updateItems.length === 0 ? (
        <Reveal delay={80} y={10}>
          <View testID="crew-updates">
            <Card tone="cream">
              <Txt variant="bodyMedium">No updates yet today.</Txt>
            </Card>
          </View>
        </Reveal>
      ) : (
        <View testID="crew-updates">
          {updateItems.map((item, index) => {
            const fine = finePrintFor(item);
            return (
              <Reveal key={item.proofId} delay={Math.min(index, 4) * 45} y={10}>
                <Card tone="cream" style={styles.updateCard}>
                  <View testID={`crew-update-card-${item.proofId}`}>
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
                          {item.skillName ?? 'Skill'} · {eventLabel(item.event)}
                        </Text>
                      </View>
                      {item.proofScore != null ? (
                        <View style={styles.updateScore}>
                          <Text style={styles.updateScoreText}>{item.proofScore.toFixed(1)}</Text>
                        </View>
                      ) : (
                        <Badge
                          label={
                            item.status === 'needs_witness'
                              ? 'Needs a Crewmate'
                              : item.status === 'scored'
                                ? 'Scored'
                                : 'Pending'
                          }
                          tone="neutral"
                        />
                      )}
                    </View>
                    {item.quote || item.transcript ? (
                      <View style={styles.feedQuote}>
                        <Text style={styles.feedQuoteText}>
                          “{(item.quote || item.transcript || '').trim()}”
                        </Text>
                      </View>
                    ) : null}
                    {fine ? <Text style={styles.feedFine}>{fine}</Text> : null}
                    <UpdateActions
                      item={item}
                      witnessBusyId={witnessBusyId}
                      cheeringId={cheeringId}
                      onVouch={(proofId) => void submitWitness(proofId, { action: 'vouch' })}
                      onFlag={openFlagMenu}
                      onCheer={(proofId) => void cheer(proofId)}
                    />
                  </View>
                </Card>
              </Reveal>
            );
          })}
        </View>
      )}

      {/* 2. Crewmates — one card per person */}
      <Reveal delay={60} y={10}>
        <View style={[styles.sectionHead, { marginTop: 24 }]}>
          <View style={styles.sectionTitleRow}>
            <Star4 size={14} color={colors.vermilionDeep} />
            <Text style={styles.sectionTitle}>Crewmates</Text>
          </View>
        </View>
      </Reveal>
      {membersSorted.map((member, index) => {
        const status = statusFor(member);
        return (
          <Reveal key={member.userId} delay={Math.min(index, 6) * 40} y={8}>
            <Pressable
              testID={`crew-person-${member.userId}`}
              accessibilityRole="button"
              accessibilityLabel={`${member.displayName}, ${status.badge}`}
              onPress={() => setStoryMemberId(member.userId)}
              style={({ pressed }) => [styles.personCard, pressed && { opacity: 0.9 }]}
            >
              <View style={styles.personAvatarRing}>
                <Avatar name={member.displayName} color={member.avatarColor} size={38} />
              </View>
              <View style={styles.flex}>
                <View style={styles.personNameRow}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {member.displayName}
                    {member.isMe ? ' (you)' : ''}
                  </Text>
                  {member.role === 'admin' ? (
                    <View style={styles.roleTag}>
                      <Text style={styles.roleTagText}>Admin</Text>
                    </View>
                  ) : null}
                </View>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {member.skillName ?? 'Skill'} · {status.word}
                </Text>
              </View>
              <Badge label={status.badge} tone={status.tone} />
            </Pressable>
          </Reveal>
        );
      })}

      {/* 3. Group activities */}
      <Reveal delay={60} y={10}>
        <View style={[styles.sectionHead, { marginTop: 24 }]}>
          <View style={styles.sectionTitleRow}>
            <Star4 size={14} color={colors.vermilion} />
            <Text style={styles.sectionTitle}>Group activities</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/activity-new?kind=group' as never)}
            hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
            style={styles.sectionActionPill}
          >
            <Text style={styles.sectionLink}>+ Plan</Text>
          </Pressable>
        </View>
      </Reveal>
      {actError ? <ErrorBanner message={actError} onRetry={() => void loadAll()} /> : null}
      {activities.length === 0 ? (
        <View style={styles.groupEmpty}>
          <Txt variant="bodyMedium">No group activities yet.</Txt>
        </View>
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

      {/* 4. Season league */}
      <Reveal delay={80} y={10}>
        <View style={[styles.sectionHead, { marginTop: 24 }]}>
          <View style={styles.sectionTitleRow}>
            <Star4 size={14} color={colors.vermilionDeep} />
            <Text style={styles.sectionTitle}>Season league</Text>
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
                      {row.rank ?? '-'}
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

      {/* 5. Manage Crew (admin) */}
      {overview.myRole === 'admin' ? (
        <>
          <Reveal delay={60} y={10}>
            <View style={[styles.sectionHead, { marginTop: 24 }]}>
              <Text style={styles.sectionTitle}>Manage Crew</Text>
            </View>
          </Reveal>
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
              </View>
              <Txt variant="label" color={colors.indigoDeep}>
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
                <Txt variant="bodyMedium">New invite code</Txt>
              </View>
              <Txt variant="label" color={colors.indigoDeep}>
                Generate
              </Txt>
            </Pressable>
          </Card>
        </>
      ) : null}

      {/* Story sheet: a member's today update */}
      <Sheet
        fit
        visible={storyMember !== null}
        onClose={() => setStoryMemberId(null)}
        title="Update"
      >
        {storyMember && storyStatus ? (
          <View testID="crew-person-sheet">
            <View style={styles.storySheetHead}>
              <View style={[styles.storySheetRing, { borderColor: storyStatus.ringColor }]}>
                <View style={styles.storySheetInkRing}>
                  <Avatar name={storyMember.displayName} color={storyMember.avatarColor} size={62} />
                </View>
              </View>
              <View style={styles.flex}>
                <Text style={styles.storySheetName} numberOfLines={1}>
                  {storyMember.displayName}
                  {storyMember.isMe ? ' (you)' : ''}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {storyMember.role === 'admin' ? 'Admin' : 'Member'}
                </Text>
              </View>
            </View>
            <View style={styles.storySheetMetaRow}>
              <Txt variant="bodyMedium" style={styles.flex} numberOfLines={1}>
                {storyMember.skillName ?? 'Skill'}
              </Txt>
              <Badge label={storyStatus.badge} tone={storyStatus.tone} />
            </View>
            {storyItem?.quote || storyItem?.transcript ? (
              <View style={styles.feedQuote}>
                <Text style={styles.feedQuoteText}>
                  “{(storyItem.quote || storyItem.transcript || '').trim()}”
                </Text>
              </View>
            ) : null}
            {storyItem && finePrintFor(storyItem) ? (
              <Text style={styles.feedFine}>{finePrintFor(storyItem)}</Text>
            ) : null}
            {storyItem ? (
              <UpdateActions
                item={storyItem}
                witnessBusyId={witnessBusyId}
                cheeringId={cheeringId}
                onVouch={(proofId) => void submitWitness(proofId, { action: 'vouch' })}
                onFlag={openFlagMenu}
                onCheer={(proofId) => void cheer(proofId)}
              />
            ) : null}
          </View>
        ) : null}
      </Sheet>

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

  /* Header on the mint field */
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2, marginBottom: 10 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  roleText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.inkSoft },
  crewTitleRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 10,
  },
  crewName: {
    flex: 1,
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.5,
    color: colors.ink,
  },
  crewCount: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    lineHeight: 16,
    color: colors.inkSoft,
    marginBottom: 5,
  },
  inviteInline: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 10,
    marginTop: 4,
    paddingVertical: 3,
  },
  inviteCodeHero: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 13.5,
    letterSpacing: 1.1,
    color: colors.ink,
  },
  inviteCopyLink: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    color: colors.indigoDeep,
    textDecorationLine: 'underline',
  },
  inviteCopiedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  inviteCopiedText: { fontFamily: fonts.bold, fontSize: 11.5, color: colors.leafDeep },
  streakStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.cream,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 10,
    paddingVertical: 7,
    marginTop: 8,
    ...shadows.cardSmall,
  },
  streakFlameBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.butter,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakStripText: {
    flex: 1,
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.ink,
  },

  /* Section headers */
  sectionHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 10,
  },
  sectionTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 21, lineHeight: 26, color: colors.ink },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  sectionLink: { fontFamily: fonts.bold, fontSize: 13, color: colors.indigoDeep, textDecorationLine: 'underline' },
  sectionActionPill: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.cream,
    paddingHorizontal: 11,
    paddingVertical: 4,
    ...shadows.cardSmall,
  },
  closedNote: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.vermilionDeep, marginBottom: 8 },

  /* Stories strip */
  storiesScroll: { marginTop: 2 },
  storiesContent: { gap: 14, paddingVertical: 2, paddingRight: 6 },
  storyItem: { alignItems: 'center', width: 66 },
  storyRing: {
    borderWidth: 2.5,
    borderRadius: 999,
    padding: 2,
    backgroundColor: colors.cream,
  },
  storyInkRing: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    padding: 1.5,
    backgroundColor: colors.cream,
  },
  storyName: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.ink,
    marginTop: 5,
    maxWidth: 62,
    textAlign: 'center',
  },

  /* Updates */
  lockedHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  updateCard: { marginBottom: 10, padding: 13 },
  feedHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  feedAvatarRing: {
    borderWidth: 1.5,
    borderRadius: 22,
    padding: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
  },
  updateScore: {
    minWidth: 46,
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.mint,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  updateScoreText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, lineHeight: 21, color: colors.ink },
  feedQuote: {
    alignSelf: 'stretch',
    backgroundColor: colors.paper,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderLeftWidth: 5,
    borderLeftColor: colors.butter,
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
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.butter,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minWidth: 78,
    alignItems: 'center',
    ...shadows.cardSmall,
  },
  cheerText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 13.5, color: colors.ink },
  cheeredText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.inkSoft },

  rowName: { fontFamily: fonts.semibold, fontSize: 15.5, lineHeight: 20, color: colors.ink, flexShrink: 1 },
  rowMeta: { fontFamily: fonts.body, fontSize: 12.5, lineHeight: 17, color: colors.inkSoft, marginTop: 1 },
  boardStatus: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.inkSoft, maxWidth: 92, textAlign: 'right' },

  /* Crewmate person cards */
  personCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.cream,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
    ...shadows.cardSmall,
  },
  personAvatarRing: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 22,
    padding: 1.5,
    backgroundColor: colors.cream,
  },
  personNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  roleTag: {
    borderWidth: 1.25,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.butter,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  roleTagText: { fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 12, letterSpacing: 0.4, color: colors.ink },

  /* Group activities */
  groupEmpty: { paddingVertical: 4, paddingHorizontal: 2 },

  /* Season league banners */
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
  leagueBannerMe: { backgroundColor: colors.lavender },
  leagueBannerFirst: { backgroundColor: colors.butter },
  leagueBannerSecond: { backgroundColor: colors.cream },
  leagueBannerThird: { backgroundColor: colors.peach },
  rankToken: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.lavender,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankNum: { fontFamily: fonts.display, fontWeight: '700', fontSize: 15, lineHeight: 18, color: colors.indigoDeep },
  leagueMedalGold: { backgroundColor: colors.marigoldLight },
  leagueMedalSilver: { backgroundColor: colors.cream },
  leagueMedalBronze: { backgroundColor: colors.peach },
  leagueAvatarRing: {
    borderWidth: 1.5,
    borderRadius: 23,
    padding: 1.5,
    backgroundColor: colors.cream,
  },
  leagueNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  improvedPill: {
    borderRadius: 999,
    borderWidth: 1.25,
    borderColor: colors.ink,
    backgroundColor: colors.lavender,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  improved: { fontFamily: fonts.bold, fontSize: 11.5, lineHeight: 15, color: colors.vermilionDeep, marginTop: 1 },
  scoreShield: {
    minWidth: 62,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.butter,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  scoreShieldFirst: { backgroundColor: colors.butter },
  scoreShieldText: { fontFamily: fonts.display, fontWeight: '700', fontSize: 20, lineHeight: 23, color: colors.ink },
  scoreShieldLabel: { fontFamily: fonts.bold, fontSize: 9.5, lineHeight: 12, letterSpacing: 0.8, color: colors.inkSoft },
  unplacedPill: {
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },

  /* Manage Crew rows */
  manageRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12, minHeight: 44 },
  manageDivider: { height: 1, backgroundColor: 'rgba(39,40,56,0.18)', marginVertical: 2 },

  /* Story sheet */
  storySheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  storySheetRing: {
    borderWidth: 2.5,
    borderRadius: 999,
    padding: 2,
    backgroundColor: colors.cream,
  },
  storySheetInkRing: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    padding: 1.5,
    backgroundColor: colors.cream,
  },
  storySheetName: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 22,
    lineHeight: 27,
    color: colors.ink,
  },
  storySheetMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14 },

  /* First-open Crew skeleton */
  crewLoadingNote: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.inkSoft,
    marginTop: 4,
  },
  skelStrip: {
    height: 38,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    ...shadows.cardSmall,
  },
  skelStoriesRow: { flexDirection: 'row', gap: 14, marginTop: 12 },
  skelStory: { alignItems: 'center', width: 54 },
  skelStoryCircle: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(39,40,56,0.12)' },
  skelRowHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  skelAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(39,40,56,0.12)' },
  skelCard: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 16,
    backgroundColor: colors.cream,
    padding: 14,
    marginTop: 12,
    ...shadows.cardSmall,
  },
  skelPersonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 16,
    backgroundColor: colors.cream,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 10,
    ...shadows.cardSmall,
  },
  skelCream: { backgroundColor: 'rgba(39,40,56,0.11)' },
});
