import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { router, useFocusEffect } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import {
  getContact,
  getCrewOverview,
  listActivities,
  renameCrew,
  rotateCrewInvite,
} from '@/api/endpoints';
import type { ActivitySummary, CrewOverviewResponse } from '@/api/contracts';
import {
  getCachedCrewOverview,
  storeCrewOverview,
  useCrewInteractions,
} from '@/state/crewOverview';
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
import { CrewStories } from '@/components/crew/CrewStories';
import { CrewUpdateDeck } from '@/components/crew/CrewUpdateDeck';
import { CrewPersonSheet } from '@/components/crew/CrewPersonSheet';
import {
  findMemberStoryItem,
  isSoloCrew,
  memberDayStatus,
  selectCrewUpdates,
  sortMembersYouFirst,
} from '@/components/crew/crewUtils';

/* Bottom scroll clearance for the dock (same role as Today's bottomPad). */
const CREW_BOTTOM_PAD = 84;

/**
 * First-open Crew tab placeholder: painted leaf field + real Crew name/member count/invite code
 * from the auth bootstrap, with a skeleton that mirrors the loaded Crew page: streak pill,
 * updates title + stories + one deck card + dots, Crewmates cards, Group activities row.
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
  const { width: windowWidth } = useWindowDimensions();
  const cardWidth = Math.max(260, windowWidth - 40 - 28);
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

      <View testID="crew-skeleton">
        {/* Streak strip */}
        <SkeletonPulse delay={30} style={{ marginTop: 8 }}>
          <View style={styles.skelStrip}>
            <View style={styles.skelStripFlame} />
            <View style={styles.skelStripLine} />
          </View>
        </SkeletonPulse>

        {/* Crew updates: title + stories + one deck card + dots */}
        <SkeletonPulse delay={70} style={{ marginTop: 22 }}>
          <View style={[styles.skelCream, { width: 138, height: 22, borderRadius: 8 }]} />
        </SkeletonPulse>
        <SkeletonPulse delay={90} style={{ marginTop: 12 }}>
          <View style={styles.skelStoriesRow}>
            {[0, 1, 2, 3, 4].map((i) => (
              <View key={i} style={styles.skelStory}>
                <View style={styles.skelStoryRing}>
                  <View style={styles.skelStoryCircle} />
                </View>
                <View style={[styles.skelCream, { width: 34, height: 8, borderRadius: 4, marginTop: 6 }]} />
              </View>
            ))}
          </View>
        </SkeletonPulse>
        <SkeletonPulse delay={120} style={{ marginTop: 14 }}>
          <View style={[styles.skelUpdateCard, { width: cardWidth }]}>
            <View style={styles.skelRowHead}>
              <View style={styles.skelAvatar} />
              <View style={styles.flex}>
                <View style={[styles.skelCream, { width: '48%', height: 12, borderRadius: 6 }]} />
                <View style={[styles.skelCream, { width: '72%', height: 9, borderRadius: 5, marginTop: 7 }]} />
              </View>
              <View style={styles.skelScoreBadge} />
            </View>
            <View style={styles.skelQuote}>
              <View style={[styles.skelCream, { width: '92%', height: 10, borderRadius: 5 }]} />
              <View style={[styles.skelCream, { width: '64%', height: 10, borderRadius: 5, marginTop: 7 }]} />
            </View>
            <View style={styles.skelActionsRow}>
              <View style={[styles.skelCream, { width: 58, height: 30, borderRadius: 12 }]} />
              <View style={[styles.skelCream, { width: 78, height: 30, borderRadius: 12 }]} />
            </View>
          </View>
          <View style={styles.skelDotsRow}>
            <View style={[styles.skelDot, styles.skelDotActive]} />
            <View style={styles.skelDot} />
            <View style={styles.skelDot} />
          </View>
        </SkeletonPulse>

        {/* Crewmates: title + 2 person cards */}
        <SkeletonPulse delay={150} style={{ marginTop: 24 }}>
          <View style={[styles.skelCream, { width: 108, height: 22, borderRadius: 8 }]} />
        </SkeletonPulse>
        {[0, 1].map((i) => (
          <SkeletonPulse key={i} delay={170 + i * 40}>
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

        {/* Group activities: title + Plan pill */}
        <SkeletonPulse delay={210} style={{ marginTop: 24 }}>
          <View style={styles.skelTitleRow}>
            <View style={[styles.skelCream, { width: 164, height: 22, borderRadius: 8 }]} />
            <View style={styles.skelActionPill} />
          </View>
        </SkeletonPulse>
      </View>
    </Screen>
  );
}

export default function CrewScreen() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const [initialCachedOverview] = useState<CrewOverviewResponse | null>(() =>
    getCachedCrewOverview(bootstrap?.crew?.id),
  );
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
      storeCrewOverview(ov);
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

  const { cheeringId, witnessBusyId, actionError, cheer, vouch, flag } = useCrewInteractions(
    setOverview,
    loadAll,
  );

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
        storeCrewOverview(next);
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
        storeCrewOverview(next);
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

  const { crew, todayBoard, league, crewStreak } = overview;
  const selection = selectCrewUpdates(overview);
  const membersSorted = sortMembersYouFirst(overview.members);
  const solo = isSoloCrew(overview.members);
  const crewHandlers = {
    witnessBusyId,
    cheeringId,
    onVouch: vouch,
    onFlag: flag,
    onCheer: cheer,
  };

  const storyMember = storyMemberId
    ? overview.members.find((member) => member.userId === storyMemberId) ?? null
    : null;
  const storyStatus = storyMember ? memberDayStatus(storyMember.userId, todayBoard) : null;
  const storyItem = storyMember
    ? findMemberStoryItem(storyMember.userId, overview, selection.usingToday)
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

      {/* 1. Crew updates — first view (stories + swipeable deck) */}
      <Reveal delay={40} y={12}>
        <View style={[styles.sectionHead, { marginTop: 20 }]}>
          <View style={styles.sectionTitleRow}>
            <Star4 size={14} color={colors.vermilionDeep} />
            <Text style={styles.sectionTitle}>Crew updates</Text>
          </View>
        </View>
        <CrewStories
          members={overview.members}
          todayBoard={todayBoard}
          onSelectMember={setStoryMemberId}
          testID="crew-stories"
          storyTestIDPrefix="crew-story"
        />
        <View style={{ marginTop: 10 }}>
          <CrewUpdateDeck
            items={selection.items}
            solo={solo}
            testID="crew-updates"
            cardTestIDPrefix="crew-update-card"
            beadTestIDPrefix="crew-deck-bead"
            onCardPress={(item) => setStoryMemberId(item.userId)}
            actionsFor={() => crewHandlers}
          />
        </View>
      </Reveal>

      {/* 2. Crewmates — one card per person */}
      <Reveal delay={80} y={12}>
        <View style={[styles.sectionHead, { marginTop: 24 }]}>
          <View style={styles.sectionTitleRow}>
            <Star4 size={14} color={colors.vermilionDeep} />
            <Text style={styles.sectionTitle}>Crewmates</Text>
          </View>
        </View>
        {membersSorted.map((member) => {
          const status = memberDayStatus(member.userId, todayBoard);
          return (
            <Pressable
              key={member.userId}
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
          );
        })}
      </Reveal>

      {/* 3. Group activities */}
      <Reveal delay={60} y={12}>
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
      <Reveal delay={80} y={12}>
        <View style={[styles.sectionHead, { marginTop: 24 }]}>
          <View style={styles.sectionTitleRow}>
            <Star4 size={14} color={colors.vermilionDeep} />
            <Text style={styles.sectionTitle}>Season league</Text>
          </View>
        </View>
        {league.closed ? <Text style={styles.closedNote}>This season is closed.</Text> : null}
        <View style={{ gap: 10 }}>
          {league.rows.map((row) => {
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
              <View
                key={row.userId}
                style={[styles.leagueBanner, podiumStyle, row.isMe && styles.leagueBannerMe]}
              >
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
            );
          })}
        </View>
      </Reveal>

      {/* 5. Manage Crew (admin) */}
      {overview.myRole === 'admin' ? (
        <Reveal delay={60} y={12}>
          <View style={[styles.sectionHead, { marginTop: 24 }]}>
            <Text style={styles.sectionTitle}>Manage Crew</Text>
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
        </Reveal>
      ) : null}

      {/* Story sheet: a member's today update */}
      <CrewPersonSheet
        member={storyMember}
        status={storyStatus}
        item={storyItem}
        handlers={crewHandlers}
        onClose={() => setStoryMemberId(null)}
      />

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

  /* First-open Crew skeleton */
  crewLoadingNote: {
    fontFamily: fonts.semibold,
    fontSize: 11.5,
    lineHeight: 15,
    color: colors.inkSoft,
    marginTop: 4,
  },
  skelStrip: {
    height: 40,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    ...shadows.cardSmall,
  },
  skelStripFlame: { width: 26, height: 26, borderRadius: 13, backgroundColor: 'rgba(39,40,56,0.12)' },
  skelStripLine: { width: '68%', height: 10, borderRadius: 5, backgroundColor: 'rgba(39,40,56,0.12)' },
  skelStoriesRow: { flexDirection: 'row', gap: 14 },
  skelStory: { alignItems: 'center', width: 54 },
  skelStoryRing: {
    width: 63,
    height: 63,
    borderRadius: 32,
    borderWidth: 2.5,
    borderColor: 'rgba(39,40,56,0.18)',
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skelStoryCircle: { width: 50, height: 50, borderRadius: 25, backgroundColor: 'rgba(39,40,56,0.12)' },
  skelRowHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  skelAvatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(39,40,56,0.12)' },
  skelScoreBadge: {
    width: 46,
    height: 30,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: 'rgba(39,40,56,0.2)',
    backgroundColor: 'rgba(39,40,56,0.08)',
  },
  skelUpdateCard: {
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 16,
    backgroundColor: colors.cream,
    padding: 13,
    ...shadows.cardSmall,
  },
  skelQuote: {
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
  skelActionsRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  skelDotsRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 8 },
  skelDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(39,40,56,0.18)' },
  skelDotActive: { width: 16, height: 6, borderRadius: 3, backgroundColor: 'rgba(39,40,56,0.26)' },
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
  skelTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  skelActionPill: {
    width: 64,
    height: 28,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
  },
  skelCream: { backgroundColor: 'rgba(39,40,56,0.11)' },
});
