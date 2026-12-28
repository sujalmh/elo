import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Image,
  Pressable,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/state/auth';
import { useOllieChat } from '@/state/ollieChat';
import { peekSkillOrigin, type SkillMorphOrigin } from '@/state/skillMorph';
import { useSkillOverview } from '@/state/skillOverview';
import { errorMessage } from '@/api/client';
import { getLeaderboard } from '@/api/endpoints';
import {
  LEVEL_LABELS,
  type DeclaredLevel,
  type GlobalLeaderboardResponse,
  type SkillIconKey,
  type SkillThemeKey,
} from '@/api/contracts';
import { skillTheme, skillVisualFor } from '@/theme/skillTheme';
import { colors, fonts, shadows } from '@/theme/tokens';
import { DUR, EASE_IN_OUT, EASE_OUT } from '@/theme/motion';
import {
  Badge,
  Btn,
  Card,
  ErrorBanner,
  ErrorState,
  Screen,
  Seal,
  SectionHeader,
  Sheet,
  Txt,
} from '@/components/ui';
import { ChevronRightIcon, MicIcon } from '@/components/icons';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { Star4 } from '@/components/painted/Motifs';
import { SkeletonPulse, useReducedMotion } from '@/components/painted/Motion';
import { eloRatingOrStart } from '@/lib/elo';
import { formatMinutes, formatProofDate, formatScheduleSummary } from '@/lib/format';

type BadgeTone = 'neutral' | 'leaf' | 'marigold' | 'vermilion' | 'indigo' | 'sky';

export default function SkillOverviewScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const skillId = typeof params.id === 'string' ? params.id : '';
  const { bootstrap, refreshBootstrap } = useAuth();
  const { openOllie } = useOllieChat();
  const reducedMotion = useReducedMotion();
  const {
    overview,
    loadState,
    setLoadState,
    loadError,
    setLoadError,
    hadCachedOnMount,
    load,
  } = useSkillOverview(skillId);

  const shelfSkill = useMemo(
    () => bootstrap?.skills?.find((s) => s.id === skillId) ?? null,
    [bootstrap, skillId],
  );
  const [contentOpacity] = useState(() => new Animated.Value(hadCachedOnMount ? 1 : 0));
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);

  /* ---- Shared-element hero morph (card rect → detail header band, reversed on Back) ---- */
  const [origin] = useState<SkillMorphOrigin | null>(() => (skillId ? peekSkillOrigin(skillId) : null));
  const useMorph = Boolean(origin) && !reducedMotion;
  const heroBandRef = useRef<React.ComponentRef<typeof View> | null>(null);
  const [ghostTarget, setGhostTarget] = useState<{ x: number; y: number; width: number; height: number } | null>(
    null,
  );
  const [ghostGone, setGhostGone] = useState(!useMorph);
  const [morph] = useState(() => new Animated.Value(0));
  const [morphRadius] = useState(() => new Animated.Value(0));
  const morphStartedRef = useRef(false);
  const morphSettledRef = useRef(!useMorph);
  const backBusyRef = useRef(false);
  const [reversing, setReversing] = useState(false);
  const [reverseFade] = useState(() => new Animated.Value(1));
  const [settle] = useState(() => new Animated.Value(useMorph ? 0 : 1));
  const heroName = overview?.skill.name ?? shelfSkill?.name ?? 'Your skill';
  const heroLevel = overview?.skill.declaredLevel ?? shelfSkill?.declaredLevel;
  const heroIcon = shelfSkill?.icon ?? skillVisualFor(heroName).icon;
  const heroVisual = skillTheme(shelfSkill?.themeKey);

  const measureHeroBand = useCallback(() => {
    if (!useMorph || ghostGone || morphStartedRef.current) return;
    const node = heroBandRef.current;
    if (!node?.measureInWindow) return;
    node.measureInWindow((x, y, width, height) => {
      if (width > 0 && height > 0) {
        setGhostTarget((prev) =>
          prev &&
          Math.abs(prev.x - x) < 0.5 &&
          Math.abs(prev.y - y) < 0.5 &&
          Math.abs(prev.width - width) < 0.5 &&
          Math.abs(prev.height - height) < 0.5
            ? prev
            : { x, y, width, height },
        );
      }
    });
  }, [useMorph, ghostGone]);

  const handleHeroBandLayout = useCallback(
    (_event: LayoutChangeEvent) => {
      requestAnimationFrame(measureHeroBand);
    },
    [measureHeroBand],
  );

  // Forward morph: spring from the tapped card rect into the detail hero band.
  useEffect(() => {
    if (!useMorph || !origin || !ghostTarget || morphStartedRef.current) return undefined;
    morphStartedRef.current = true;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      morphSettledRef.current = true;
      setGhostGone(true);
    };
    const safety = setTimeout(finish, 760);
    Animated.parallel([
      /* Driver split: the ghost's outer view animates transform natively from `morph`; the inner
         view animates borderRadius (JS-only prop) from `morphRadius`. No view mixes drivers. */
      Animated.spring(morph, { toValue: 1, useNativeDriver: true, friction: 18, tension: 180 }),
      Animated.timing(morphRadius, {
        toValue: 1,
        duration: 420,
        easing: EASE_OUT,
        useNativeDriver: false,
      }),
      Animated.timing(settle, {
        toValue: 1,
        duration: 340,
        delay: 170,
        easing: EASE_OUT,
        useNativeDriver: true,
      }),
    ]).start(({ finished: done }) => {
      if (done) finish();
    });
    return () => clearTimeout(safety);
  }, [useMorph, origin, ghostTarget, morph, morphRadius, settle]);

  // Safety: if layout/measure never resolves, reveal the normal hero (never blank/dead-end).
  useEffect(() => {
    if (!useMorph) return undefined;
    const timer = setTimeout(() => {
      if (!morphStartedRef.current) {
        morphStartedRef.current = true;
        morphSettledRef.current = true;
        settle.setValue(1);
        setGhostGone(true);
      }
    }, 340);
    return () => clearTimeout(timer);
  }, [useMorph, settle]);

  const leaveDetail = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/skills' as never);
  }, []);

  const handleBack = useCallback(() => {
    /* While the detail is still loading (skeleton, overview null) skip the ghost reverse —
       the 140ms stack fade handles the pop. Keep the morph for loaded detail only. */
    if (!overview || loadState === 'loading') {
      leaveDetail();
      return;
    }
    if (!useMorph || !origin || !ghostTarget || !morphSettledRef.current || backBusyRef.current) {
      leaveDetail();
      return;
    }
    backBusyRef.current = true;
    morphSettledRef.current = false;
    setGhostGone(false);
    setReversing(true);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      backBusyRef.current = false;
      leaveDetail();
    };
    const safety = setTimeout(finish, 560);
    Animated.parallel([
      /* Same driver split as the forward morph: outer transform native, inner radius JS. */
      Animated.timing(morph, {
        toValue: 0,
        duration: 280,
        easing: EASE_IN_OUT,
        useNativeDriver: true,
      }),
      Animated.timing(morphRadius, {
        toValue: 0,
        duration: 280,
        easing: EASE_IN_OUT,
        useNativeDriver: false,
      }),
      Animated.timing(reverseFade, {
        toValue: 0,
        duration: DUR.exit,
        easing: EASE_OUT,
        useNativeDriver: true,
      }),
    ]).start(() => {
      clearTimeout(safety);
      finish();
    });
  }, [overview, loadState, useMorph, origin, ghostTarget, morph, morphRadius, reverseFade, leaveDetail]);

  // Android hardware back plays the same reverse morph.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (backBusyRef.current) return true;
      handleBack();
      return true;
    });
    return () => sub.remove();
  }, [handleBack]);

  // Left-edge swipe plays the reverse morph too.
  const edgeStartRef = useRef({ x: 0, y: 0, lastX: 0, lastY: 0, startT: 0, lastT: 0 });
  const edgeSwipeProps = {
    onStartShouldSetResponder: (event: GestureResponderEvent) => {
      const { pageX, pageY } = event.nativeEvent;
      const now = Date.now();
      edgeStartRef.current = { x: pageX, y: pageY, lastX: pageX, lastY: pageY, startT: now, lastT: now };
      return false;
    },
    onMoveShouldSetResponder: (event: GestureResponderEvent) => {
      const start = edgeStartRef.current;
      const dx = event.nativeEvent.pageX - start.x;
      const dy = event.nativeEvent.pageY - start.y;
      return start.x <= 34 && dx > 14 && Math.abs(dx) > Math.abs(dy) * 1.4;
    },
    onResponderMove: (event: GestureResponderEvent) => {
      edgeStartRef.current.lastX = event.nativeEvent.pageX;
      edgeStartRef.current.lastT = Date.now();
    },
    onResponderRelease: (event: GestureResponderEvent) => {
      const start = edgeStartRef.current;
      const dx = event.nativeEvent.pageX - start.x;
      const elapsed = Math.max(16, start.lastT - start.startT);
      const vx = (start.lastX - start.x) / elapsed;
      if (dx > 72 || vx > 0.35) handleBack();
    },
    onResponderTerminate: () => undefined,
  };

  const [lbOpen, setLbOpen] = useState(false);
  const [lbData, setLbData] = useState<GlobalLeaderboardResponse | null>(null);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);

  useEffect(() => {
    void refreshBootstrap();
  }, [refreshBootstrap]);

  // Smooth reveal once the first overview lands (cached re-opens start already visible).
  const hasOverview = overview !== null;
  const revealedRef = useRef(false);
  useEffect(() => {
    if (hadCachedOnMount || revealedRef.current) return undefined;
    if (loadState !== 'ready' || !hasOverview) return undefined;
    revealedRef.current = true;
    if (reducedMotion) {
      contentOpacity.setValue(1);
      return undefined;
    }
    const anim = Animated.timing(contentOpacity, {
      toValue: 1,
      duration: DUR.enter,
      easing: EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [loadState, hasOverview, hadCachedOnMount, reducedMotion, contentOpacity]);

  const openLadder = async () => {
    if (!overview) return;
    setLbOpen(true);
    setLbLoading(true);
    setLbError(null);
    try {
      const res = await getLeaderboard(overview.skill.name);
      setLbData(res);
    } catch (err) {
      setLbError(errorMessage(err));
      setLbData(null);
    } finally {
      setLbLoading(false);
    }
  };

  const hideHeroBand = useMorph && (!ghostGone || reversing);

  /* Shared-element hero ghost: the target hero band laid out at its final rect, transformed
     back to the tapped card's exact rect and sprung to identity (and reversed on Back). */
  const ghostOverlay = (() => {
    if (!useMorph || ghostGone || !ghostTarget || !origin) return null;
    const sx = origin.width / ghostTarget.width;
    const sy = origin.height / ghostTarget.height;
    const tx0 = origin.x - ghostTarget.x + ((sx - 1) * ghostTarget.width) / 2;
    const ty0 = origin.y - ghostTarget.y + ((sy - 1) * ghostTarget.height) / 2;
    return (
      <Animated.View
        pointerEvents="none"
        testID="skill-morph-ghost"
        style={[
          styles.morphGhost,
          {
            left: ghostTarget.x,
            top: ghostTarget.y,
            width: ghostTarget.width,
            height: ghostTarget.height,
            transform: [
              { translateX: morph.interpolate({ inputRange: [0, 1], outputRange: [tx0, 0] }) },
              { translateY: morph.interpolate({ inputRange: [0, 1], outputRange: [ty0, 0] }) },
              { scaleX: morph.interpolate({ inputRange: [0, 1], outputRange: [sx, 1] }) },
              { scaleY: morph.interpolate({ inputRange: [0, 1], outputRange: [sy, 1] }) },
            ],
          },
        ]}
      >
        {/* Inner view owns the JS-driven borderRadius + background fill so the outer transform
            stays on the native driver (never mix driver families on one Animated.View). */}
        <Animated.View
          style={[
            styles.morphGhostFill,
            {
              backgroundColor: heroVisual.bg,
              borderRadius: morphRadius.interpolate({
                inputRange: [0, 1],
                outputRange: [origin.radius ?? 18, 24],
              }),
            },
          ]}
        >
          {/* Text fades in as the panel grows (and out early on Back) so the non-uniform
              scaleX/scaleY stretch isn't readable. Native driver from `morph` (opacity only). */}
          <Animated.View
            style={[
              styles.morphGhostInner,
              {
                opacity: morph.interpolate({
                  inputRange: [0, 0.35, 1],
                  outputRange: [0, 1, 1],
                }),
              },
            ]}
          >
            <View style={styles.morphGhostTile}>
              <SkillGlyph icon={heroIcon} size={30} />
            </View>
            <View style={styles.flex}>
              <Txt variant="eyebrow" color={heroVisual.ink} style={{ opacity: 0.8 }}>
                {heroLevel ? LEVEL_LABELS[heroLevel] : 'YOUR SKILL'}
              </Txt>
              <Txt variant="title" color={heroVisual.ink} numberOfLines={1} style={{ marginTop: 1 }}>
                {heroName}
              </Txt>
            </View>
          </Animated.View>
        </Animated.View>
      </Animated.View>
    );
  })();

  /* First frame after a push: real hero (from the bootstrap shelf) + painted skeleton cards,
     so the screen never looks blank while /api/skill/overview loads. */
  if (!overview && loadState !== 'error') {
    const shelfName = shelfSkill?.name ?? '';
    return (
      <View style={styles.morphRoot} {...edgeSwipeProps}>
        <Screen bottomPad={48} entrance={false}>
          <SkillOverviewSkeleton
            name={shelfName || 'Your skill'}
            declaredLevel={shelfSkill?.declaredLevel}
            themeKey={shelfSkill?.themeKey}
            icon={shelfSkill?.icon ?? (shelfName ? skillVisualFor(shelfName).icon : 'custom')}
            onBack={handleBack}
            heroBandRef={heroBandRef}
            onHeroBandLayout={handleHeroBandLayout}
            hideHeroBand={hideHeroBand}
          />
        </Screen>
        {ghostOverlay}
      </View>
    );
  }

  if (loadState === 'error' || !overview) {
    return (
      <View style={styles.morphRoot} {...edgeSwipeProps}>
        <Screen>
          <View style={styles.topPad}>
            <Pressable onPress={handleBack} hitSlop={12} accessibilityRole="button" style={styles.backPill}>
              <Txt variant="label" color={colors.ink}>
                ‹ Back
              </Txt>
            </Pressable>
          </View>
          <ErrorState
            title="We couldn't load this skill"
            message={loadError ?? 'Please try again.'}
            onRetry={() => {
              setLoadState('loading');
              setLoadError(null);
              void load();
            }}
          />
        </Screen>
        {ghostOverlay}
      </View>
    );
  }

  const skill = overview.skill;
  const plan = bootstrap?.skills?.find((s) => s.id === skill.id)?.plan ?? overview.plan;
  const stats = overview.stats;
  const v = skillTheme(bootstrap?.skills?.find((s) => s.id === skill.id)?.themeKey);
  const skillIcon = bootstrap?.skills?.find((s) => s.id === skill.id)?.icon ?? skillVisualFor(skill.name).icon;
  const hasQualityStats =
    stats.proofQuality != null || stats.consistency != null || stats.growthIndex != null;
  const elo = overview.elo;
  const eloValue = eloRatingOrStart(elo?.rating);

  const statusLabel = shelfSkill?.todayHasProof
    ? 'Proof in'
    : shelfSkill?.todayCheckinId
      ? 'Logged'
      : shelfSkill?.scheduledToday
        ? 'Today'
        : 'Rest day';
  const statusTone: BadgeTone = shelfSkill?.todayHasProof
    ? 'leaf'
    : shelfSkill?.todayCheckinId || shelfSkill?.scheduledToday
      ? 'marigold'
      : 'neutral';
  const focusMilestone = skill.focusMilestone.trim();
  const focusLevelNo =
    skill.ladder.levels.find((level) => level.canDo.includes(skill.focusMilestone))?.n ?? null;
  const proofCount = stats.proofsFull + stats.proofsRescue;
  /* Latest practice photo from the practice log (newest first); hidden when absent or failed. */
  const photoEntry = overview.practiceLog.find((entry) => Boolean(entry.photoUrl?.trim())) ?? null;
  const practicePhotoUrl = photoEntry?.photoUrl?.trim() || null;
  const showPracticePhoto = Boolean(practicePhotoUrl) && failedPhotoUrl !== practicePhotoUrl;

  const contentMotion = reducedMotion
    ? undefined
    : {
        opacity: contentOpacity,
        transform: [
          { translateY: contentOpacity.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) },
        ],
      };
  const settleMotion =
    useMorph && !reducedMotion
      ? {
          opacity: settle,
          transform: [
            { translateY: settle.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
            { scale: settle.interpolate({ inputRange: [0, 1], outputRange: [0.985, 1] }) },
          ],
        }
      : undefined;

  const openSub = (sub: 'focus' | 'logs' | 'plan') => {
    router.push(`/skill/${encodeURIComponent(skill.id)}/${sub}` as never);
  };

  return (
    <View style={styles.morphRoot} {...edgeSwipeProps}>
      <Screen bottomPad={48} entrance={false}>
        <Animated.View style={[contentMotion, useMorph ? { opacity: reverseFade } : null]}>
          {/* Hero */}
          <View style={styles.heroWrap}>
            <View style={styles.topPad}>
              <Pressable
                onPress={handleBack}
                hitSlop={12}
                accessibilityRole="button"
                accessibilityLabel="Back"
                style={styles.backPill}
              >
                <Txt variant="label" color={colors.ink}>
                  ‹ Back
                </Txt>
              </Pressable>
            </View>

            <Card padded={false} style={styles.heroCard}>
              <View
                ref={heroBandRef}
                collapsable={false}
                onLayout={handleHeroBandLayout}
                style={[styles.heroBand, { backgroundColor: v.bg }, hideHeroBand && styles.heroBandHidden]}
              >
                <View style={styles.heroTile}>
                  <SkillGlyph icon={skillIcon} size={36} />
                </View>
                <View style={styles.flex}>
                  <Txt variant="eyebrow" color={v.ink} style={{ opacity: 0.85 }}>
                    {LEVEL_LABELS[skill.declaredLevel]}
                  </Txt>
                  <Txt variant="title" color={v.ink} style={{ marginTop: 2 }} numberOfLines={1}>
                    {skill.name}
                  </Txt>
                </View>
              </View>

              <View style={styles.heroBody}>
                <View style={styles.overviewHead}>
                  <View style={styles.overviewEyebrowRow}>
                    <Text style={styles.overviewStar}>✦</Text>
                    <Txt variant="eyebrow" style={styles.overviewEyebrow}>
                      TODAY&apos;S FOCUS
                    </Txt>
                  </View>
                  <Badge label={statusLabel} tone={statusTone} />
                </View>
                <Text style={styles.focusStatement}>
                  {focusMilestone || 'No focus set yet.'}
                </Text>
                <Pressable
                  testID="skill-ask-ollie"
                  accessibilityRole="button"
                  accessibilityLabel={`Ask Ollie about ${skill.name}`}
                  onPress={() =>
                    openOllie({
                      surface: 'progress',
                      skillId: skill.id,
                      skillName: skill.name,
                      intro: `Ask Ollie about ${skill.name}`,
                    })
                  }
                  style={({ pressed }) => [styles.askOllieRow, pressed && { opacity: 0.7 }]}
                  hitSlop={10}
                >
                  <MicIcon size={17} color={colors.indigo} />
                  <Text style={styles.askOllieText}>Ask Ollie about this skill</Text>
                </Pressable>
              </View>
            </Card>
          </View>

          <Animated.View style={settleMotion}>
            {showPracticePhoto && practicePhotoUrl && photoEntry ? (
              <View style={styles.photoPanel} testID="skill-overview-photo">
                <View style={styles.photoPanelHead}>
                  <View style={styles.photoPanelEyebrowRow}>
                    <Star4 size={12} color={colors.marigoldLight} />
                    <Txt variant="eyebrow" style={styles.photoPanelEyebrow}>
                      PRACTICE PHOTO
                    </Txt>
                  </View>
                  <Text style={styles.photoPanelDate}>{formatProofDate(photoEntry.proofDate)}</Text>
                </View>
                <View style={styles.photoPanelFrame}>
                  <Image
                    source={{ uri: practicePhotoUrl }}
                    style={StyleSheet.absoluteFill}
                    resizeMode="cover"
                    onError={() => setFailedPhotoUrl(practicePhotoUrl)}
                  />
                </View>
              </View>
            ) : null}

            {/* Stats grid - 3 × 2 inside the gutters; before the first proof show only the 3 real tiles */}
            <View style={styles.statsGrid} testID="skill-stats-grid">
              {hasQualityStats ? (
                <>
                  <StatPill label="Proof quality" value={stats.proofQuality != null ? stats.proofQuality.toFixed(1) : '-'} />
                  <StatPill
                    label="Consistency"
                    value={stats.consistency != null ? `${Math.round(stats.consistency * 100)}%` : '-'}
                  />
                  <StatPill
                    label="Growth"
                    value={stats.growthIndex != null ? `${Math.round(stats.growthIndex * 100)}%` : '-'}
                  />
                </>
              ) : null}
              <StatPill label="Streak" value={`${stats.currentStreak}d`} />
              <StatPill label="Total time" value={formatMinutes(stats.totalMinutes)} />
              <StatPill label="Full proofs" value={`${stats.proofsFull}`} />
            </View>
            {!hasQualityStats ? <Text style={styles.statsEmptyCaption}>After your first proof.</Text> : null}

            {/* Elo rating */}
            <SectionHeader title="Elo rating" />
            <Card tone="cream">
              <View style={styles.eloRow}>
                <View style={styles.flex}>
                  <Txt variant="eyebrow">Rating</Txt>
                  <Txt style={styles.eloRating}>{eloValue}</Txt>
                  <Txt variant="small" color={colors.inkSoft}>
                    {elo?.rank != null
                      ? `#${elo.rank} globally${elo.delta != null ? ` · ${elo.delta >= 0 ? '+' : ''}${elo.delta} last proof` : ''}`
                      : 'Unranked'}
                  </Txt>
                </View>
                <Seal label="Elo" tone="indigo" size={46} />
              </View>
              <Btn
                label="View global ladder"
                variant="secondary"
                size="md"
                onPress={() => void openLadder()}
                style={{ marginTop: 12 }}
              />
            </Card>

            {/* Section pages */}
            <View style={styles.navCardWrap}>
              <Card padded={false}>
                <NavRow
                  testID="skill-nav-focus"
                  label="Focus & ladder"
                  summary={focusLevelNo != null ? `Level ${focusLevelNo}` : LEVEL_LABELS[skill.declaredLevel]}
                  onPress={() => openSub('focus')}
                />
                <View style={styles.navDivider} />
                <NavRow
                  testID="skill-nav-logs"
                  label="Practice log"
                  summary={
                    proofCount > 0
                      ? `${proofCount} ${proofCount === 1 ? 'proof' : 'proofs'}`
                      : 'No entries yet'
                  }
                  onPress={() => openSub('logs')}
                />
                <View style={styles.navDivider} />
                <NavRow
                  testID="skill-nav-plan"
                  label="Plan"
                  summary={`${plan.minutesTarget} min · ${formatScheduleSummary(plan).split(' · ')[0]}`}
                  onPress={() => openSub('plan')}
                />
              </Card>
            </View>
          </Animated.View>
        </Animated.View>

        {/* Global ladder sheet */}
        <Sheet
          visible={lbOpen}
          onClose={() => setLbOpen(false)}
          title={`${skill.name} ladder`}
          footer={
            <Btn label="Close" variant="secondary" size="md" onPress={() => setLbOpen(false)} />
          }
        >
          {lbLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator size="small" color={colors.indigo} />
              <Txt variant="small">Loading…</Txt>
            </View>
          ) : lbError ? (
            <ErrorBanner message={lbError} onRetry={() => void openLadder()} />
          ) : lbData ? (
            <>
              <Txt variant="small" style={{ marginBottom: 10 }}>
                {lbData.myRank != null
                  ? `#${lbData.myRank} · ${eloRatingOrStart(lbData.myRating)} Elo`
                  : `${eloRatingOrStart(lbData.myRating)} Elo · Unranked`}
              </Txt>
              {lbData.entries.length === 0 ? (
                <Card tone="paper">
                  <Txt variant="bodyMedium">No ranked proofs yet.</Txt>
                </Card>
              ) : (
                lbData.entries.map((entry) => (
                  <View
                    key={`${entry.rank}-${entry.displayName}`}
                    style={[styles.lbRow, entry.isMe && { backgroundColor: colors.butter }]}
                  >
                    <Txt style={styles.lbRank}>{entry.rank}</Txt>
                    <View style={styles.flex}>
                      <Txt variant="bodyMedium" numberOfLines={1}>
                        {entry.displayName}
                        {entry.isMe ? ' (you)' : ''}
                      </Txt>
                      {entry.proofsRated != null ? (
                        <Txt variant="tiny">
                          {entry.proofsRated} rated {entry.proofsRated === 1 ? 'proof' : 'proofs'}
                        </Txt>
                      ) : null}
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Txt variant="bodyMedium">{Math.round(entry.rating)}</Txt>
                      {entry.delta != null ? (
                        <Txt variant="tiny" color={entry.delta >= 0 ? colors.leaf : colors.vermilionDeep}>
                          {entry.delta >= 0 ? '+' : ''}
                          {entry.delta}
                        </Txt>
                      ) : null}
                    </View>
                  </View>
                ))
              )}
            </>
          ) : null}
        </Sheet>
      </Screen>
      {ghostOverlay}
    </View>
  );
}

function NavRow({
  testID,
  label,
  summary,
  onPress,
}: {
  testID: string;
  label: string;
  summary: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${summary}`}
      onPress={onPress}
      style={({ pressed }) => [styles.navRow, pressed && { backgroundColor: colors.paper }]}
    >
      <Txt variant="bodyMedium" style={styles.flex}>
        {label}
      </Txt>
      <Txt variant="tiny" color={colors.inkSoft} numberOfLines={1} style={styles.navSummary}>
        {summary}
      </Txt>
      <ChevronRightIcon size={20} color={colors.ink} />
    </Pressable>
  );
}

function StatPill({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statPill}>
      <Txt style={styles.statValue} numberOfLines={1}>
        {value}
      </Txt>
      <Txt variant="tiny" numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

/**
 * Instant pushed-screen placeholder that mirrors the loaded Overview: real hero band (glyph,
 * level, name) + focus body bars, one row of 3 stat tiles + caption bar, Elo section + card
 * with rating and button bars, and the 3 nav rows in one card — so the swap doesn't jump.
 */
function SkillOverviewSkeleton({
  name,
  declaredLevel,
  themeKey,
  icon,
  onBack,
  heroBandRef,
  onHeroBandLayout,
  hideHeroBand,
}: {
  name: string;
  declaredLevel?: DeclaredLevel;
  themeKey?: SkillThemeKey;
  icon: SkillIconKey;
  onBack: () => void;
  heroBandRef: React.RefObject<React.ComponentRef<typeof View> | null>;
  onHeroBandLayout: (event: LayoutChangeEvent) => void;
  hideHeroBand: boolean;
}) {
  const v = skillTheme(themeKey);
  return (
    <View testID="skill-skeleton">
      <View style={styles.heroWrap}>
        <View style={styles.topPad}>
          <Pressable onPress={onBack} hitSlop={12} accessibilityRole="button" style={styles.backPill}>
            <Txt variant="label" color={colors.ink}>
              ‹ Back
            </Txt>
          </Pressable>
        </View>
        <Card padded={false} style={styles.heroCard}>
          <View
            ref={heroBandRef}
            collapsable={false}
            onLayout={onHeroBandLayout}
            style={[styles.heroBand, { backgroundColor: v.bg }, hideHeroBand && styles.heroBandHidden]}
          >
            <View style={styles.heroTile}>
              <SkillGlyph icon={icon} size={36} />
            </View>
            <View style={styles.flex}>
              <Txt variant="eyebrow" color={v.ink} style={{ opacity: 0.85 }}>
                {declaredLevel ? LEVEL_LABELS[declaredLevel] : 'YOUR SKILL'}
              </Txt>
              <Txt variant="title" color={v.ink} style={{ marginTop: 2 }}>
                {name}
              </Txt>
            </View>
          </View>
          <View style={styles.heroBody}>
            <SkeletonPulse style={{ gap: 8 }}>
              <View style={styles.skelRowBetween}>
                <View style={[styles.skelBar, { width: 96, height: 11 }]} />
                <View style={styles.skelBadge} />
              </View>
              <View style={[styles.skelBar, { width: '88%', height: 16, marginTop: 2 }]} />
              <View style={[styles.skelBar, { width: '62%', height: 16 }]} />
              <View style={styles.skelRule} />
              <View style={[styles.skelBar, { width: 148, height: 12, marginTop: 4 }]} />
            </SkeletonPulse>
          </View>
        </Card>
      </View>

      {/* Stats: one row of 3 tiles + caption bar */}
      <View style={styles.statsGrid}>
        {[0, 1, 2].map((i) => (
          <View key={i} style={styles.skelStatPill}>
            <SkeletonPulse delay={30}>
              <View style={[styles.skelBar, { width: 34, height: 22 }]} />
              <View style={[styles.skelBar, { width: 46, height: 10, marginTop: 6 }]} />
            </SkeletonPulse>
          </View>
        ))}
      </View>
      <SkeletonPulse delay={30}>
        <View style={[styles.skelBar, { width: 122, height: 10, marginTop: 8 }]} />
      </SkeletonPulse>

      {/* Elo rating section */}
      <View style={styles.skelSectionHead}>
        <View style={[styles.skelBar, { width: 104, height: 20 }]} />
      </View>
      <Card tone="cream">
        <View style={styles.eloRow}>
          <View style={styles.flex}>
            <SkeletonPulse delay={50} style={{ gap: 6 }}>
              <View style={[styles.skelBar, { width: 48, height: 10 }]} />
              <View style={[styles.skelBar, { width: 86, height: 36, marginTop: 4 }]} />
              <View style={[styles.skelBar, { width: 78, height: 10, marginTop: 4 }]} />
            </SkeletonPulse>
          </View>
          <View style={styles.skelSeal} />
        </View>
        <SkeletonPulse delay={70} style={{ marginTop: 12 }}>
          <View style={styles.skelWideBtn} />
        </SkeletonPulse>
      </Card>

      {/* Nav rows in one card */}
      <View style={styles.navCardWrap}>
        <Card padded={false}>
          <SkeletonPulse delay={90}>
            {[0, 1, 2].map((i) => (
              <View key={i}>
                {i > 0 ? <View style={styles.navDivider} /> : null}
                <View style={styles.navRow}>
                  <View style={[styles.skelBar, { width: i === 0 ? 112 : i === 1 ? 96 : 52, height: 14 }]} />
                  <View style={styles.flex} />
                  <View style={[styles.skelBar, { width: 58, height: 10 }]} />
                  <View style={styles.skelChevron} />
                </View>
              </View>
            ))}
          </SkeletonPulse>
        </Card>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  morphRoot: { flex: 1, backgroundColor: colors.cream },
  morphGhost: {
    position: 'absolute',
    zIndex: 40,
  },
  morphGhostFill: {
    flex: 1,
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: colors.ink,
    elevation: 12,
    ...shadows.hero,
  },
  morphGhostInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
  },
  morphGhostTile: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBandHidden: { opacity: 0 },
  topPad: { paddingTop: 0, paddingBottom: 0 },
  /* Back is a quiet inline control, not a bordered pill; 13pt padding + 18pt label = 44pt tap height. */
  backPill: {
    alignSelf: 'flex-start',
    paddingVertical: 13,
    paddingHorizontal: 2,
    marginLeft: -2,
  },
  heroWrap: { marginHorizontal: -20, paddingHorizontal: 20 },
  heroCard: {
    overflow: 'hidden',
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.ink,
    ...shadows.hero,
  },
  heroBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: colors.ink,
  },
  heroTile: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroBody: { padding: 16 },
  overviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  overviewEyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  overviewStar: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 14, color: colors.vermilionDeep },
  overviewEyebrow: { letterSpacing: 0.8 },
  focusStatement: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 20,
    lineHeight: 25,
    color: colors.ink,
    marginTop: 5,
  },
  askOllieRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    paddingTop: 10,
    paddingBottom: 4,
    borderTopWidth: 1.5,
    borderTopColor: 'rgba(39,40,56,0.14)',
  },
  askOllieText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.indigoDeep },
  photoPanel: { marginTop: 16 },
  photoPanelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
    paddingHorizontal: 2,
  },
  photoPanelEyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  photoPanelEyebrow: { letterSpacing: 0.8 },
  photoPanelDate: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    lineHeight: 16,
    color: colors.inkSoft,
  },
  photoPanelFrame: {
    height: 196,
    borderRadius: 20,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
    ...shadows.card,
  },
  statsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 16,
  },
  statPill: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 0,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    paddingVertical: 10,
    ...shadows.cardSmall,
  },
  statValue: { fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: colors.ink },
  statsEmptyCaption: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: colors.inkSoft,
    marginTop: 8,
  },
  eloRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  eloRating: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, color: colors.ink, marginTop: 1 },
  navCardWrap: { marginTop: 16 },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    minHeight: 56,
    paddingVertical: 12,
  },
  navSummary: { maxWidth: 150, textAlign: 'right' },
  navDivider: { height: 1.5, backgroundColor: 'rgba(39,40,56,0.14)' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  lbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.hairline,
  },
  lbRank: { fontFamily: fonts.display, fontSize: 20, width: 32, color: colors.ink },
  skelBar: { height: 12, borderRadius: 6, backgroundColor: 'rgba(27,26,47,0.14)' },
  skelRowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  skelBadge: {
    width: 54,
    height: 20,
    borderRadius: 7,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
  skelRule: { height: 1.5, backgroundColor: 'rgba(39,40,56,0.14)', marginTop: 4, marginBottom: 2 },
  skelStatPill: {
    flexGrow: 1,
    flexBasis: '30%',
    minWidth: 0,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    paddingVertical: 10,
    ...shadows.cardSmall,
  },
  skelSectionHead: {
    marginTop: 24,
    marginBottom: 12,
    flexDirection: 'row',
    alignItems: 'flex-end',
  },
  skelSeal: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.lavender,
    ...shadows.cardSmall,
  },
  skelWideBtn: {
    height: 46,
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    ...shadows.cardSmall,
  },
  skelChevron: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
});
