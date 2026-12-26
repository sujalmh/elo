import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { cheerProof, getContact, getCrewOverview, listActivities, witnessProof } from '@/api/endpoints';
import type { ActivitySummary, AvatarColor, CrewOverviewResponse, FeedItem } from '@/api/contracts';
import { colors, fonts, radii, shadows } from '@/theme/tokens';
import {
  Avatar,
  Badge,
  Btn,
  Card,
  ErrorBanner,
  ErrorState,
  Screen,
  SectionHeader,
  Txt,
} from '@/components/ui';
import { ActivityCard } from '@/components/ActivityCard';
import { CheckIcon } from '@/components/icons';
import { eventLabel, formatRelativeTime } from '@/lib/format';

function statusTone(status: string): 'leaf' | 'marigold' | 'vermilion' | 'neutral' | 'indigo' {
  if (status === 'scored' || status === 'ranked') return 'leaf';
  if (status === 'needs_witness' || status === 'baseline_set') return 'marigold';
  if (status === 'missed') return 'vermilion';
  if (status === 'ranked') return 'indigo';
  return 'neutral';
}

export default function CrewScreen() {
  const { bootstrap } = useAuth();
  const [overview, setOverview] = useState<CrewOverviewResponse | null>(null);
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
    <Screen bottomPad={32}>
      {/* Header */}
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <Txt variant="eyebrow">Your Crew</Txt>
          <Txt variant="hero" style={{ marginTop: 2 }} numberOfLines={2}>
            {crew.name}
          </Txt>
          <Txt variant="body" color={colors.inkSoft}>
            {crew.memberCount}/{crew.maxMembers} members · {eventLabel(season.event)} · Day {season.day} of{' '}
            {season.totalDays}
          </Txt>
        </View>
        <Badge label={overview.myRole === 'admin' ? 'Admin' : 'Member'} tone="indigo" />
      </View>

      {crew.invite ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy Crew invite link"
          onPress={() => void copyInvite()}
          style={({ pressed }) => [styles.inviteRow, pressed && { opacity: 0.85 }]}
        >
          <View style={styles.flex}>
            <Txt variant="eyebrow">Invite code</Txt>
            <Txt variant="subhead" style={{ letterSpacing: 2, marginTop: 1 }}>
              {crew.invite.code}
            </Txt>
          </View>
          <View style={styles.inviteCopy}>
            {copiedInvite ? <CheckIcon size={15} /> : null}
            <Txt variant="label" color={colors.indigo}>
              {copiedInvite ? 'Link copied' : 'Copy invite link'}
            </Txt>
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

      {/* Crew streak */}
      <Card tone="indigo" style={{ marginTop: 16 }}>
        <View style={styles.streakRow}>
          <View style={styles.flex}>
            <Txt variant="eyebrow" color={colors.marigoldLight}>
              Crew streak
            </Txt>
            <View style={styles.streakNumberRow}>
              <Txt style={styles.streakNumber}>{crewStreak.current}</Txt>
              <Txt variant="body" color={colors.cream} style={{ marginLeft: 8, marginTop: 12 }}>
                {crewStreak.current === 1 ? 'day' : 'days'} in a row
              </Txt>
            </View>
          </View>
          <View style={styles.streakRight}>
            <Txt variant="label" color={colors.cream}>
              Today
            </Txt>
            <Txt variant="subhead" color={colors.marigoldLight}>
              {crewStreak.todayRequired > 0
                ? `${crewStreak.todaySubmitted} of ${crewStreak.todayRequired} in`
                : crewStreak.todayState === 'met'
                  ? 'Done'
                  : 'Safe'}
            </Txt>
          </View>
        </View>
        {crewStreak.todayRequired > 0 ? (
          <View style={{ marginTop: 12 }}>
            <View style={styles.streakTrack}>
              <View
                style={{
                  width: `${Math.round(Math.min(1, streakPct) * 100)}%`,
                  height: '100%',
                  backgroundColor: colors.marigold,
                }}
              />
            </View>
          </View>
        ) : null}
        <Txt variant="small" color={colors.cream} style={{ marginTop: 10, opacity: 0.9 }}>
          {crewStreak.explanation}
        </Txt>
      </Card>

      {/* Group activities */}
      <SectionHeader
        title="Group activities"
        caption="Plan one and see who's in"
        right={
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push('/activity-new?kind=group' as never)}
            hitSlop={8}
          >
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              + Plan
            </Txt>
          </Pressable>
        }
      />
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
      <SectionHeader title="Today's board" caption="Ranked proofs score; baselines set the anchor" />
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
                <Txt variant="bodyMedium" numberOfLines={1}>
                  {row.name}
                  {row.isMe ? ' (you)' : ''}
                </Txt>
                <Txt variant="tiny" numberOfLines={1}>
                  {row.line}
                </Txt>
              </View>
              <Badge label={row.badge} tone={row.tone} />
            </View>
          ))}
        </Card>
      )}

      {/* Season league */}
      <SectionHeader
        title="Season league"
        caption="5% growth · 55% quality · 40% consistency"
      />
      {league.closed ? (
        <Txt variant="small" style={{ marginBottom: 8 }}>
          This season is closed.
        </Txt>
      ) : null}
      <Card padded={false} style={{ overflow: 'hidden' }}>
        {league.rows.map((row, index) => (
          <View
            key={row.userId}
            style={[
              styles.boardRow,
              index < league.rows.length - 1 && styles.rowBorder,
              row.isMe && { backgroundColor: colors.marigoldSoft },
            ]}
          >
            <View style={styles.rankBox}>
              <Txt style={styles.rankNum}>{row.rank ?? '—'}</Txt>
            </View>
            <Avatar name={row.displayName} color={row.avatarColor} size={34} />
            <View style={styles.flex}>
              <Txt variant="bodyMedium" numberOfLines={1}>
                {row.displayName}
                {row.isMe ? ' (you)' : ''}
              </Txt>
              <Txt variant="tiny" numberOfLines={1}>
                {row.skillName ?? 'Skill'}
                {row.mostImproved ? ' · Most improved' : ''}
              </Txt>
            </View>
            {row.eligible && row.leagueScore != null ? (
              <View style={{ alignItems: 'flex-end' }}>
                <Txt style={styles.leagueScore}>{row.leagueScore.toFixed(1)}</Txt>
                <Txt variant="tiny">league pts</Txt>
              </View>
            ) : (
              <Badge
                label={row.status === 'baseline_set' ? 'Baseline set' : 'Unplaced'}
                tone={row.status === 'baseline_set' ? 'marigold' : 'neutral'}
              />
            )}
          </View>
        ))}
      </Card>
      <Txt variant="tiny" style={{ marginTop: 8 }}>
        {league.explainer.formula} {league.explainer.eligibility}
      </Txt>

      {/* Feed */}
      <SectionHeader title="Crew feed" caption="Recent proofs from your Crew" />
      {feedLocked || !feed ? (
        <Card tone="paper">
          <Txt variant="bodyMedium">Your Crew feed unlocks once you submit today&apos;s proof.</Txt>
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
              <Avatar name={item.displayName} color={item.avatarColor} size={34} />
              <View style={styles.flex}>
                <Txt variant="bodyMedium" numberOfLines={1}>
                  {item.displayName}
                  {item.isMe ? ' (you)' : ''}
                </Txt>
                <Txt variant="tiny" numberOfLines={1}>
                  {item.skillName ?? 'Skill'} · {eventLabel(item.event)} · {formatRelativeTime(item.createdAt)}
                </Txt>
              </View>
              {item.proofScore != null ? (
                <Badge label={item.proofScore.toFixed(1)} tone={item.status === 'scored' ? 'leaf' : 'marigold'} />
              ) : (
                <Badge
                  label={item.status === 'needs_witness' ? 'Needs a Crewmate' : statusTone(item.status) === 'leaf' ? 'Scored' : 'Pending'}
                  tone={item.status === 'needs_witness' ? 'marigold' : 'neutral'}
                />
              )}
            </View>
            {item.quote || item.transcript ? (
              <Txt variant="body" style={{ marginTop: 8 }}>
                “{(item.quote || item.transcript || '').trim()}”
              </Txt>
            ) : null}
            {item.capped || item.isRescue || item.isBaseline ? (
              <View style={styles.feedTags}>
                {item.isBaseline ? <Badge label="Baseline" tone="indigo" /> : null}
                {item.isRescue ? <Badge label="Rescue" tone="marigold" /> : null}
                {item.capped ? <Badge label="Capped" tone="neutral" /> : null}
              </View>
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
                  <Txt variant="tiny" color={colors.vermilionDeep} style={{ textDecorationLine: 'underline' }}>
                    Flag
                  </Txt>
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
                    <Txt variant="label">
                      👏 Cheer{item.cheerCount > 0 ? ` · ${item.cheerCount}` : ''}
                    </Txt>
                  )}
                </Pressable>
              ) : item.cheerCount > 0 || item.cheeredByMe ? (
                <Txt variant="label" color={colors.inkSoft}>
                  👏 {item.cheerCount}{item.cheeredByMe ? ' · You cheered' : ''}
                </Txt>
              ) : null}
            </View>
          </Card>
        ))
      )}

      <Txt variant="tiny" style={{ textAlign: 'center', marginTop: 20 }}>
        Signed in as {bootstrap?.profile.displayName ?? 'you'} · Crew kept private to members.
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 16 },
  inviteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.cream,
    ...shadows.cardSmall,
  },
  inviteCopy: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  streakRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  streakNumberRow: { flexDirection: 'row', alignItems: 'baseline' },
  streakNumber: {
    fontFamily: fonts.display,
    fontSize: 46,
    lineHeight: 50,
    color: colors.cream,
  },
  streakRight: { alignItems: 'flex-end' },
  streakTrack: {
    height: 12,
    borderRadius: 6,
    backgroundColor: 'rgba(251,241,222,0.25)',
    borderWidth: 1.5,
    borderColor: colors.cream,
    overflow: 'hidden',
  },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowBorder: { borderBottomWidth: 1.5, borderBottomColor: 'rgba(27,26,47,0.10)' },
  rankBox: { width: 26, alignItems: 'center' },
  rankNum: { fontFamily: fonts.display, fontSize: 19, color: colors.ink },
  leagueScore: { fontFamily: fonts.display, fontSize: 20, lineHeight: 23, color: colors.ink },
  feedCard: { marginBottom: 12, padding: 14 },
  feedHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  feedTags: { flexDirection: 'row', gap: 6, marginTop: 8 },
  feedFoot: { flexDirection: 'row', alignItems: 'center', marginTop: 10, gap: 10 },
  cheerBtn: {
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.pill,
    backgroundColor: colors.marigoldSoft,
    paddingHorizontal: 12,
    paddingVertical: 7,
    minWidth: 78,
    alignItems: 'center',
    ...shadows.cardSmall,
  },
});
