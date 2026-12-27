import React, { useCallback, useState } from 'react';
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
import { PopIn, Reveal } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { eventLabel, formatRelativeTime } from '@/lib/format';

const CREW_TRAIL = require('../../../assets/art/crew-trail.jpg');
const LEAF_FIELD = '#155C3D';

export default function CrewScreen() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const [overview, setOverview] = useState<CrewOverviewResponse | null>(null);
  const [manageNotice, setManageNotice] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [rotateOpen, setRotateOpen] = useState(false);
  const [rotateBusy, setRotateBusy] = useState(false);
  const [rotateError, setRotateError] = useState<string | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activities, setActivities] = useState<ActivitySummary[]>([]);
  const [callReady, setCallReady] = useState<boolean | undefined>(undefined);
  const [actError, setActError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [cheeringId, setCheeringId] = useState<string | null>(null);
  const [witnessBusyId, setWitnessBusyId] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const loadAll = useCallback(async () => {
    setLoadError(null);
    setActError(null);
    try {
      const [ov, acts, contact] = await Promise.all([
        getCrewOverview(),
        listActivities(),
        getContact().catch(() => null),
      ]);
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
    setTimeout(() => setCopiedInvite(false), 1800);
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
      setOverview((prev) => (prev ? { ...prev, crew: res.crew } : prev));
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
      setOverview((prev) =>
        prev ? { ...prev, crew: { ...prev.crew, invite: res.invite } } : prev,
      );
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
    return (
      <Screen>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.indigo} />
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 12 }}>
            Loading your Crew…
          </Txt>
        </View>
      </Screen>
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
      bottomPad={0}
      background={LEAF_FIELD}
      lightStatusBar
      decor={<FieldDecor tone="leaf" />}
      contentStyle={styles.screenContent}
    >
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

        <Text style={styles.crewName} numberOfLines={2}>
          {crew.name}
        </Text>
        <Text style={styles.crewMeta} numberOfLines={2}>
          {crew.memberCount} of {crew.maxMembers} members · {eventLabel(season.event)} · Day {season.day} of{' '}
          {season.totalDays}
        </Text>

        {crew.invite ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Copy Crew invite link"
            onPress={() => void copyInvite()}
            style={({ pressed }) => [styles.inviteTag, pressed && { opacity: 0.85 }]}
            hitSlop={6}
          >
            <Text style={styles.inviteCode}>Code {crew.invite.code}</Text>
            <View style={styles.inviteCopy}>
              {copiedInvite ? <CheckIcon size={14} color={colors.ink} /> : null}
              <Text style={styles.inviteCopyText}>{copiedInvite ? 'Link copied' : 'Copy invite link'}</Text>
            </View>
          </Pressable>
        ) : null}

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
        <Reveal delay={40} y={16}>
          <View style={styles.trailFrame}>
            <Image source={CREW_TRAIL} style={styles.trailImage} resizeMode="cover" />
            <View style={styles.trailRibbon}>
              <Ribbon tone="cream" textStyle={styles.trailRibbonText}>
                Season League
              </Ribbon>
            </View>
            <PopIn delay={220} from={0.4} style={styles.trophyWrap}>
              <View style={styles.trophyPlate}>
                <Trophy size={36} />
              </View>
            </PopIn>
          </View>
        </Reveal>

        {/* Crew streak card overlapping the trail */}
        <Reveal delay={140} y={14}>
          <View style={styles.streakCard}>
            <Text style={styles.streakKicker}>Crew streak</Text>
            <View style={styles.streakTop}>
              <View style={styles.streakNumCol}>
                <Text style={styles.streakNumber}>{crewStreak.current}</Text>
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
                <View style={[styles.streakFill, { width: `${Math.round(Math.min(1, streakPct) * 100)}%` }]} />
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
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>Group activities</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/activity-new?kind=group' as never)}
            hitSlop={8}
          >
            <Text style={styles.sectionLink}>+ Plan</Text>
          </Pressable>
        </View>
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
        <View style={[styles.sectionHead, { marginTop: 24 }]}>
          <Text style={styles.sectionTitle}>Today&apos;s board</Text>
        </View>
        {boardRows.length === 0 ? (
          <Card tone="paper">
            <Txt variant="small">No one has an entry today yet.</Txt>
          </Card>
        ) : (
          <Card padded={false} style={{ overflow: 'hidden' }}>
            {boardRows.map((row, index) => (
              <View
                key={row.key}
                style={[styles.boardRow, index < boardRows.length - 1 && styles.rowBorder]}
              >
                <Avatar name={row.name} color={row.color} size={34} />
                <View style={styles.flex}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {row.name}
                    {row.isMe ? ' (you)' : ''}
                  </Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {row.line}
                  </Text>
                </View>
                {/^[0-9.]+$/.test(row.badge) ? (
                  <Text style={styles.boardScore}>{row.badge}</Text>
                ) : (
                  <Text style={styles.boardStatus}>{row.badge}</Text>
                )}
              </View>
            ))}
          </Card>
        )}

        {/* Season league — stacked banners like the Crew Ladder */}
        <View style={[styles.sectionHead, { marginTop: 26 }]}>
          <Text style={styles.sectionTitle}>Season league</Text>
          <Text style={styles.sectionCaption}>5% growth · 55% quality · 40% consistency</Text>
        </View>
        {league.closed ? <Text style={styles.closedNote}>This season is closed.</Text> : null}
        <View style={{ gap: 9 }}>
          {league.rows.map((row) => (
            <View key={row.userId} style={[styles.leagueBanner, row.isMe && styles.leagueBannerMe]}>
              <View style={[styles.rankToken, row.rank === 1 && { backgroundColor: colors.marigold }]}>
                <Text style={[styles.rankNum, row.rank === 1 && { color: colors.ink }]}>{row.rank ?? '—'}</Text>
              </View>
              <Avatar name={row.displayName} color={row.avatarColor} size={36} />
              <View style={styles.flex}>
                <Text style={styles.rowName} numberOfLines={1}>
                  {row.displayName}
                  {row.isMe ? ' (you)' : ''}
                </Text>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {row.skillName ?? 'Skill'}
                </Text>
                {row.mostImproved ? <Text style={styles.improved}>Most improved</Text> : null}
              </View>
              {row.eligible && row.leagueScore != null ? (
                <View style={styles.scoreShield}>
                  <Text style={styles.scoreShieldText}>{row.leagueScore.toFixed(1)}</Text>
                  <Text style={styles.scoreShieldLabel}>pts</Text>
                </View>
              ) : (
                <Text style={styles.boardStatus}>
                  {row.status === 'baseline_set' ? 'Baseline set' : 'Unplaced'}
                </Text>
              )}
            </View>
          ))}
        </View>
        <Text style={styles.leagueFine}>
          {league.explainer.formula} {league.explainer.eligibility}
        </Text>

        {/* Feed */}
        <View style={[styles.sectionHead, { marginTop: 26 }]}>
          <Text style={styles.sectionTitle}>Crew feed</Text>
        </View>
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
            <Txt variant="small">No proofs in the feed yet.</Txt>
          </Card>
        ) : (
          feed.slice(0, 8).map((item) => (
            <Card key={item.proofId} tone="cream" style={styles.feedCard}>
              <View style={styles.feedHead}>
                <Avatar name={item.displayName} color={item.avatarColor} size={36} />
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
          ))
        )}

        <Text style={styles.footerNote}>
          Signed in as {bootstrap?.profile.displayName ?? 'you'} · Crew kept private to members.
        </Text>
      </View>

      {/* Rename Crew sheet (admin) */}
      <Sheet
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
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  roleText: { fontFamily: fonts.semibold, fontSize: 12.5, color: 'rgba(251,241,222,0.9)' },
  crewName: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -0.6,
    color: colors.cream,
    marginTop: 12,
  },
  crewMeta: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    lineHeight: 20,
    color: 'rgba(251,241,222,0.9)',
    marginTop: 4,
  },

  inviteTag: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 10,
    marginTop: 12,
    backgroundColor: colors.cream,
    borderWidth: 2.2,
    borderColor: colors.ink,
    borderRadius: 12,
    paddingHorizontal: 11,
    paddingVertical: 7,
    ...shadows.cardSmall,
  },
  inviteCode: { fontFamily: fonts.display, fontWeight: '700', fontSize: 15, letterSpacing: 1.6, color: colors.ink },
  manageRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  manageDivider: { height: 1.5, backgroundColor: 'rgba(27,26,47,0.10)', marginVertical: 2 },
  inviteCopy: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  inviteCopyText: { fontFamily: fonts.semibold, fontSize: 12.5, color: colors.indigo, textDecorationLine: 'underline' },

  trailFrame: {
    marginTop: 16,
    height: 150,
    borderRadius: 20,
    borderWidth: 2.6,
    borderColor: colors.ink,
    overflow: 'hidden',
    backgroundColor: colors.leafDeep,
    ...shadows.card,
  },
  trailImage: { width: '100%', height: '100%' },
  trailRibbon: { position: 'absolute', top: 12, left: 10 },
  trailRibbonText: { fontSize: 13, lineHeight: 16, paddingLeft: 10, paddingRight: 20, paddingVertical: 5 },
  trophyWrap: { position: 'absolute', right: 12, top: 10 },
  trophyPlate: {
    width: 54,
    height: 54,
    borderRadius: 27,
    borderWidth: 2.4,
    borderColor: colors.ink,
    backgroundColor: colors.marigoldLight,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },

  streakCard: {
    backgroundColor: colors.cream,
    borderRadius: 20,
    borderWidth: 2.5,
    borderColor: colors.ink,
    padding: 14,
    marginTop: -20,
    marginHorizontal: 10,
    ...shadows.card,
  },
  streakKicker: { fontFamily: fonts.bold, fontSize: 12.5, lineHeight: 17, color: colors.vermilionDeep, marginBottom: 2 },
  streakTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  streakNumCol: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  streakNumber: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 44,
    lineHeight: 46,
    letterSpacing: -1,
    color: colors.indigo,
  },
  streakUnit: { fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19, color: colors.inkSoft, marginBottom: 6 },
  streakRight: { alignItems: 'flex-end', marginTop: 4 },
  streakTodayLabel: { fontFamily: fonts.semibold, fontSize: 12, lineHeight: 16, color: colors.inkSoft },
  streakTodayValue: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, lineHeight: 23, color: colors.ink },
  streakTrack: {
    height: 10,
    borderRadius: 5,
    borderWidth: 1.8,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
    marginTop: 8,
  },
  streakFill: { height: '100%', backgroundColor: colors.marigold },
  streakNote: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.inkSoft, marginTop: 8 },

  sheet: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 2.5,
    borderLeftWidth: 2.5,
    borderRightWidth: 2.5,
    borderColor: colors.ink,
    marginTop: 22,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 28,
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

  boardRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10 },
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
    borderWidth: 2.2,
    borderColor: colors.ink,
    paddingHorizontal: 10,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  leagueBannerMe: { backgroundColor: colors.marigoldSoft, borderWidth: 2.8 },
  rankToken: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.indigo,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankNum: { fontFamily: fonts.display, fontWeight: '700', fontSize: 15, lineHeight: 18, color: colors.cream },
  improved: { fontFamily: fonts.bold, fontSize: 11.5, lineHeight: 15, color: colors.vermilionDeep, marginTop: 1 },
  scoreShield: {
    minWidth: 62,
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 2.2,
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
    alignSelf: 'flex-start',
    backgroundColor: colors.marigoldLight,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    marginTop: 10,
  },
  feedQuoteText: { fontFamily: fonts.displayItalic, fontSize: 16, lineHeight: 22, color: colors.ink },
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
});
