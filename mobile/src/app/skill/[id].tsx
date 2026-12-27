import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/state/auth';
import { useOllieChat } from '@/state/ollieChat';
import { peekSkillOrigin, type SkillMorphOrigin } from '@/state/skillMorph';
import { errorMessage } from '@/api/client';
import {
  getLeaderboard,
  getReadingOverview,
  getSkillOverview,
  ollieChat,
  selectSkill,
  updatePlan,
  updateSkillFocus,
} from '@/api/endpoints';
import {
  LEVEL_LABELS,
  type DeclaredLevel,
  type GlobalLeaderboardResponse,
  type ReadingOverviewResponse,
  type SkillIconKey,
  type SkillOverviewResponse,
  type SkillThemeKey,
} from '@/api/contracts';
import { isReadingSkillName, skillTheme, skillVisualFor } from '@/theme/skillTheme';
import { colors, fonts, shadows, space } from '@/theme/tokens';
import {
  Badge,
  Btn,
  Card,
  ErrorBanner,
  ErrorState,
  Field,
  NoticeBanner,
  ProgressBar,
  Screen,
  Seal,
  SectionHeader,
  Sheet,
  Txt,
} from '@/components/ui';
import { CheckIcon, LeafCheck, MicIcon } from '@/components/icons';
import { OllieStamp } from '@/components/painted/Ollie';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { FluidBars, Reveal, SkeletonPulse, ThinkingOrbit, useReducedMotion } from '@/components/painted/Motion';
import { PlanEditorFields } from '@/components/PlanEditor';
import { extractFocusIdeas, focusIdeasPrompt } from '@/lib/ollie';
import { rebaseTwoMinPlan } from '@/lib/twoMinPlan';
import { ELO_PAR_RATING, ELO_START_RATING, eloRatingOrStart } from '@/lib/elo';
import {
  buildIfThenText,
  cleanPlan,
  eventLabel,
  formatMinutes,
  formatProofDate,
  formatScheduleSummary,
  practiceStatusLabel,
  type SkillPlan,
} from '@/lib/format';

function statusTone(status: string): 'leaf' | 'marigold' | 'vermilion' | 'neutral' | 'sky' {
  if (status === 'scored') return 'leaf';
  if (status === 'needs_witness' || status === 'pending' || status === 'technical_pending') return 'marigold';
  if (status === 'rejected' || status === 'void' || status === 'missed') return 'vermilion';
  if (status === 'logged') return 'sky';
  return 'neutral';
}

/** Last overview per skill so reopening a pushed skill shows real content on the first frame. */
const overviewCache = new Map<string, SkillOverviewResponse>();

export default function SkillDetailScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const skillId = typeof params.id === 'string' ? params.id : '';
  const { bootstrap, refreshBootstrap } = useAuth();
  const { openOllie } = useOllieChat();
  const reducedMotion = useReducedMotion();

  /* Freeze the cache lookup at mount: later renders must NOT re-read overviewCache (load() writes
     to it, which used to flip the reveal guard and leave first-open content stuck at opacity 0). */
  const [hadCachedOnMount] = useState(() => Boolean(skillId && overviewCache.has(skillId)));
  const [overview, setOverview] = useState<SkillOverviewResponse | null>(() =>
    skillId ? (overviewCache.get(skillId) ?? null) : null,
  );
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(() =>
    skillId ? (hadCachedOnMount ? 'ready' : 'loading') : 'error',
  );
  const [loadError, setLoadError] = useState<string | null>(
    skillId ? null : 'We could not find that skill.',
  );
  const [contentOpacity] = useState(() => new Animated.Value(hadCachedOnMount ? 1 : 0));
  const shelfSkill = useMemo(
    () => bootstrap?.skills?.find((s) => s.id === skillId) ?? null,
    [bootstrap, skillId],
  );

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
      /* JS driver: this Animated.Value shares the ghost hero view with the JS-driven
         borderRadius (morphRadius). Mixing native + JS driven props on one Animated.View makes
         RN move the view's nodes to the native driver and then throw when morphRadius animates. */
      Animated.spring(morph, { toValue: 1, useNativeDriver: false, friction: 18, tension: 180 }),
      Animated.timing(morphRadius, {
        toValue: 1,
        duration: 420,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(settle, {
        toValue: 1,
        duration: 340,
        delay: 170,
        easing: Easing.out(Easing.cubic),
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
      /* JS driver to match morphRadius on the same ghost hero view (see forward morph note). */
      Animated.timing(morph, {
        toValue: 0,
        duration: 300,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(morphRadius, {
        toValue: 0,
        duration: 300,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: false,
      }),
      Animated.timing(reverseFade, {
        toValue: 0,
        duration: 260,
        easing: Easing.in(Easing.cubic),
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

  // Left-edge swipe plays the reverse morph too (native stack gesture is disabled for this route).
  // Uses direct responder props instead of PanResponder so no callbacks are built during render.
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

  const [actionError, setActionError] = useState<string | null>(null);
  const [focusBusy, setFocusBusy] = useState(false);
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  /* Sub-sheet hero collapse: opening Edit plan / Choose focus compresses the tall hero card
     into just its pastel banner (icon + skill name) while the sheet rises; closing restores. */
  const [heroCollapse] = useState(() => new Animated.Value(0));
  const [heroBodyH, setHeroBodyH] = useState(180);
  const [planOpen, setPlanOpen] = useState(false);
  const [draftPlan, setDraftPlan] = useState<SkillPlan>(cleanPlan(null));
  const [planSaving, setPlanSaving] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const [focusOpen, setFocusOpen] = useState(false);
  const [draftFocus, setDraftFocus] = useState('');
  const [focusSaving, setFocusSaving] = useState(false);
  const [focusError, setFocusError] = useState<string | null>(null);
  const [focusIdeas, setFocusIdeas] = useState<string[]>([]);
  const [focusIdeasBusy, setFocusIdeasBusy] = useState(false);
  const [focusIdeasError, setFocusIdeasError] = useState<string | null>(null);

  const subSheetOpen = planOpen || focusOpen;
  useEffect(() => {
    if (reducedMotion) {
      heroCollapse.setValue(subSheetOpen ? 1 : 0);
      return undefined;
    }
    const anim = Animated.timing(heroCollapse, {
      toValue: subSheetOpen ? 1 : 0,
      duration: subSheetOpen ? 280 : 260,
      easing: subSheetOpen ? Easing.out(Easing.cubic) : Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [subSheetOpen, reducedMotion, heroCollapse]);

  const [lbOpen, setLbOpen] = useState(false);
  const [lbData, setLbData] = useState<GlobalLeaderboardResponse | null>(null);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);

  const [readingLookup, setReadingLookup] = useState<{
    skillId: string;
    overview: ReadingOverviewResponse | null;
  } | null>(null);

  const load = useCallback(async () => {
    if (!skillId) {
      return;
    }
    try {
      const res = await getSkillOverview(skillId);
      overviewCache.set(skillId, res);
      setOverview(res);
      setLoadError(null);
      setLoadState('ready');
    } catch (err) {
      setLoadError(errorMessage(err));
      /* Keep showing cached content if a quiet refresh fails; only a cold load shows the error. */
      setLoadState((prev) => (prev === 'ready' ? 'ready' : 'error'));
    }
  }, [skillId]);

  useFocusEffect(
    useCallback(() => {
      void load();
      void refreshBootstrap();
    }, [load, refreshBootstrap]),
  );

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
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [loadState, hasOverview, hadCachedOnMount, reducedMotion, contentOpacity]);

  const skillName = overview?.skill.name;
  const isReading = isReadingSkillName(skillName);

  // Quietly load (and refresh on focus) the Reading summary for a Reading skill.
  const readingSkillKey = isReading && skillId ? skillId : '';
  useFocusEffect(
    useCallback(() => {
      if (!readingSkillKey) return undefined;
      let alive = true;
      getReadingOverview(readingSkillKey)
        .then((res) => {
          if (alive) setReadingLookup({ skillId: readingSkillKey, overview: res });
        })
        .catch(() => {
          if (alive) {
            setReadingLookup((prev) =>
              prev && prev.skillId === readingSkillKey ? prev : { skillId: readingSkillKey, overview: null },
            );
          }
        });
      return () => {
        alive = false;
      };
    }, [readingSkillKey]),
  );

  const reading = readingLookup && readingLookup.skillId === skillId ? readingLookup.overview : null;
  const readingLoading = isReading && (!readingLookup || readingLookup.skillId !== skillId);

  const isSelected = useMemo(() => {
    if (!skillId) return false;
    if (bootstrap?.today?.skillId === skillId) return true;
    return Boolean(bootstrap?.skills?.some((s) => s.id === skillId && s.isSelected));
  }, [bootstrap, skillId]);

  const makeFocus = async () => {
    if (!skillId || focusBusy || isSelected) return;
    setActionError(null);
    setFocusBusy(true);
    try {
      await selectSkill(skillId);
      await refreshBootstrap();
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setFocusBusy(false);
    }
  };

  const openPlan = () => {
    if (!overview) return;
    /* Prefer the latest bootstrap plan so a schedule Ollie just changed in chat is what the
       edit sheet opens with, even before this screen refetches. */
    const latestPlan =
      bootstrap?.skills?.find((s) => s.id === overview.skill.id)?.plan ?? overview.plan;
    setDraftPlan(cleanPlan(latestPlan));
    setPlanError(null);
    setPlanNotice(null);
    setPlanOpen(true);
  };

  const savePlan = async () => {
    if (!overview || planSaving) return;
    const draft = cleanPlan(draftPlan);
    if (draft.daysOfWeek.filter(Boolean).length < 2) {
      setPlanError('Pick at least 2 practice days.');
      return;
    }
    setPlanSaving(true);
    setPlanError(null);
    try {
      const res = await updatePlan({
        skillId: overview.skill.id,
        daysOfWeek: draft.daysOfWeek,
        minutesTarget: draft.minutesTarget,
        preferredTime: draft.preferredTime,
        ifThenText: buildIfThenText(overview.skill.name, draft),
      });
      /* Reflect the saved plan immediately from the PATCH response so the summary never
         flashes the old schedule (e.g. missing a newly enabled day) while the refetch runs. */
      if (res?.plan) {
        setOverview((prev) => (prev ? { ...prev, plan: res.plan } : prev));
      }
      setPlanOpen(false);
      setPlanSaving(false);
      setPlanNotice('Plan updated — it applies from the next Proof Day.');
      await load();
      await refreshBootstrap();
    } catch (err) {
      setPlanError(errorMessage(err));
      setPlanSaving(false);
    }
  };

  const openFocus = () => {
    if (!overview) return;
    setDraftFocus(overview.skill.focusMilestone);
    setFocusError(null);
    setFocusIdeas([]);
    setFocusIdeasError(null);
    setFocusIdeasBusy(false);
    setFocusOpen(true);
  };

  const saveFocus = async () => {
    if (!overview || focusSaving) return;
    const nextFocus = draftFocus.trim().replace(/\s+/g, ' ');
    if (nextFocus.length < 1) {
      setFocusError('Write your focus — even a few words is enough.');
      return;
    }
    if (nextFocus.length > 300) {
      setFocusError('Keep your focus to 300 characters or fewer.');
      return;
    }
    setFocusSaving(true);
    setFocusError(null);
    const previousFocus = overview.skill.focusMilestone;
    try {
      const updated = await updateSkillFocus({ skillId: overview.skill.id, focusMilestone: nextFocus });
      const savedFocus = updated?.skill?.focusMilestone?.trim() || nextFocus;
      setOverview((prev) => {
        if (!prev || prev.skill.id !== overview.skill.id) return prev;
        /* Optimistically refresh YOUR FOCUS and the "Short on time? 2 minutes" card together so
           the card never shows the old focus while the follow-up load() is in flight. */
        const next = {
          ...prev,
          skill: { ...prev.skill, focusMilestone: savedFocus },
          twoMinPlan: rebaseTwoMinPlan(prev.twoMinPlan, previousFocus, savedFocus),
        };
        overviewCache.set(skillId, next);
        return next;
      });
      setDraftFocus(savedFocus);
      setFocusOpen(false);
      setFocusSaving(false);
      await load();
      await refreshBootstrap();
    } catch (err) {
      setFocusError(errorMessage(err));
      setFocusSaving(false);
    }
  };

  const askOllieForFocusIdeas = async () => {
    if (!overview || focusIdeasBusy) return;
    setFocusIdeasError(null);
    setFocusIdeas([]);
    setFocusIdeasBusy(true);
    const skillForIdeas = overview.skill;
    const canDos = skillForIdeas.ladder.levels.flatMap((level) => level.canDo);
    try {
      const res = await ollieChat({
        surface: 'coach',
        skillId: skillForIdeas.id,
        skipAudio: true,
        messages: [{ role: 'user', content: focusIdeasPrompt(skillForIdeas.name) }],
      });
      const ideas = extractFocusIdeas(res.reply, res.suggestions, canDos, skillForIdeas.focusMilestone);
      setFocusIdeas(ideas);
      if (ideas.length === 0) {
        setFocusIdeasError("Ollie didn't share ideas just now — try again, or write your own.");
      }
    } catch (err) {
      // Keep the sheet useful offline: varied ladder picks (never the current focus) instead of a dead end.
      const fallback = extractFocusIdeas('', [], canDos, skillForIdeas.focusMilestone);
      setFocusIdeas(fallback);
      setFocusIdeasError(
        fallback.length > 0
          ? `Ollie couldn't reach the coach just now — here are some varied picks instead. (${errorMessage(err)})`
          : errorMessage(err),
      );
    } finally {
      setFocusIdeasBusy(false);
    }
  };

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
            backgroundColor: heroVisual.bg,
            borderRadius: morphRadius.interpolate({
              inputRange: [0, 1],
              outputRange: [origin.radius ?? 18, 24],
            }),
            transform: [
              { translateX: morph.interpolate({ inputRange: [0, 1], outputRange: [tx0, 0] }) },
              { translateY: morph.interpolate({ inputRange: [0, 1], outputRange: [ty0, 0] }) },
              { scaleX: morph.interpolate({ inputRange: [0, 1], outputRange: [sx, 1] }) },
              { scaleY: morph.interpolate({ inputRange: [0, 1], outputRange: [sy, 1] }) },
            ],
          },
        ]}
      >
        {/* Text fades in as the panel grows (and out early on Back) so the non-uniform
            scaleX/scaleY stretch isn't readable. JS driver only — same node graph as the ghost. */}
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
    );
  })();

  /* First frame after a push: real hero (from the bootstrap shelf) + painted skeleton cards,
     so the screen never looks blank while /api/skill/overview loads. */
  if (!overview && loadState !== 'error') {
    const shelfName = shelfSkill?.name ?? '';
    return (
      <View style={styles.morphRoot} {...edgeSwipeProps}>
        <Screen bottomPad={48} entrance={false}>
          <SkillDetailSkeleton
            name={shelfName || 'Your skill'}
            declaredLevel={shelfSkill?.declaredLevel}
            themeKey={shelfSkill?.themeKey}
            icon={shelfSkill?.icon ?? (shelfName ? skillVisualFor(shelfName).icon : 'custom')}
            focus={shelfSkill?.focusMilestone ?? ''}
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
              <Txt variant="label" color={colors.indigoDeep} style={{ textDecorationLine: 'underline' }}>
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
  /* bootstrap is refreshed whenever Ollie applies a chat action, so its plan (minutes, schedule,
     adapted if-then sentence) updates this screen immediately. */
  const bootstrapSkill = bootstrap?.skills?.find((s) => s.id === skill.id);
  const plan = bootstrapSkill?.plan ?? overview.plan;
  const stats = overview.stats;
  const v = skillTheme(bootstrapSkill?.themeKey);
  const skillIcon = bootstrapSkill?.icon ?? skillVisualFor(skill.name).icon;
  const canDos = skill.ladder.levels.flatMap((level) => level.canDo);
  const hasQualityStats =
    stats.proofQuality != null || stats.consistency != null || stats.growthIndex != null;
  const trimmedDraftFocus = draftFocus.trim().replace(/\s+/g, ' ');
  const focusUnchanged = trimmedDraftFocus === skill.focusMilestone.trim();
  const elo = overview.elo;
  const eloValue = eloRatingOrStart(elo?.rating);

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
                <Txt variant="title" color={v.ink} style={{ marginTop: 2 }}>
                  {skill.name}
                </Txt>
              </View>
            </View>
            <Animated.View
              style={{
                height: heroCollapse.interpolate({
                  inputRange: [0, 1],
                  outputRange: [heroBodyH, 0],
                }),
                opacity: heroCollapse.interpolate({
                  inputRange: [0, 0.55, 1],
                  outputRange: [1, 0.25, 0],
                }),
                overflow: 'hidden',
              }}
            >
            <View
              style={styles.heroBody}
              onLayout={(event) => {
                const next = Math.round(event.nativeEvent.layout.height);
                if (next > 0) setHeroBodyH((prev) => (Math.abs(prev - next) > 0.5 ? next : prev));
              }}
            >
              <View style={styles.focusPanel} testID="skill-focus-panel">
                <View style={styles.rowBetween}>
                  <View style={styles.focusEyebrowRow}>
                    <Text style={styles.focusStar}>✦</Text>
                    <Txt variant="eyebrow" style={styles.focusEyebrow}>
                      YOUR FOCUS
                    </Txt>
                  </View>
                  <Pressable onPress={openFocus} hitSlop={14} accessibilityRole="button" testID="skill-focus-change">
                    <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                      Change
                    </Txt>
                  </Pressable>
                </View>
                <Reveal key={skill.focusMilestone || 'empty-focus'} y={6} duration={300}>
                  <Text style={styles.focusStatement}>
                    {skill.focusMilestone || 'Write your own focus or pick one from your ladder.'}
                  </Text>
                </Reveal>
              </View>

              <View style={styles.focusRow}>
                {isSelected ? (
                  <View style={styles.selectedRow}>
                    <CheckIcon size={15} color={colors.leafDeep} />
                    <Text style={styles.selectedText}>Today&apos;s focus</Text>
                  </View>
                ) : (
                  <Btn
                    label={focusBusy ? 'Focusing…' : "Make this Today's focus"}
                    variant="indigo"
                    size="md"
                    loading={focusBusy}
                    onPress={() => void makeFocus()}
                    style={{ flexGrow: 1 }}
                  />
                )}
              </View>
              {/* Ollie is the coach for this skill: a quiet inline action, not a second boxed button. */}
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
                hitSlop={12}
              >
                <MicIcon size={18} color={colors.indigo} />
                <Text style={styles.askOllieText}>Ask Ollie about this skill</Text>
              </Pressable>
              {actionError ? (
                <View style={{ marginTop: 10 }}>
                  <ErrorBanner message={actionError} />
                </View>
              ) : null}
            </View>
            </Animated.View>
          </Card>
        </View>

        <Animated.View style={settleMotion}>
        {/* Two-minute plan */}
        <Card tone="mintSoft" style={{ marginTop: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <LeafCheck size={20} />
            <Txt variant="label">Short on time? {overview.twoMinPlan.minutes} minutes</Txt>
          </View>
          <Txt variant="body" style={{ marginTop: 6 }}>
            {overview.twoMinPlan.action}
          </Txt>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push(
                `/log?skillId=${encodeURIComponent(skill.id)}${isSelected ? '&rescue=1' : ''}` as never,
              )
            }
            style={{ marginTop: 8, alignSelf: 'flex-start' }}
            hitSlop={14}
          >
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              Log this short practice
            </Txt>
          </Pressable>
        </Card>

        {/* Stats grid — 3 × 2 inside the gutters; before the first proof show only the 3 real tiles */}
        <View style={styles.statsGrid} testID="skill-stats-grid">
          {hasQualityStats ? (
            <>
              <StatPill label="Proof quality" value={stats.proofQuality != null ? stats.proofQuality.toFixed(1) : '—'} />
              <StatPill
                label="Consistency"
                value={stats.consistency != null ? `${Math.round(stats.consistency * 100)}%` : '—'}
              />
              <StatPill
                label="Growth"
                value={stats.growthIndex != null ? `${Math.round(stats.growthIndex * 100)}%` : '—'}
              />
            </>
          ) : null}
          <StatPill label="Streak" value={`${stats.currentStreak}d`} />
          <StatPill label="Total time" value={formatMinutes(stats.totalMinutes)} />
          <StatPill label="Full proofs" value={`${stats.proofsFull}`} />
        </View>
        {!hasQualityStats ? (
          <Text style={styles.statsEmptyCaption}>
            Quality, consistency and growth appear after your first proof.
          </Text>
        ) : null}

        {/* Plan */}
        <SectionHeader
          title="Your plan"
          right={
            <Pressable onPress={openPlan} hitSlop={14} accessibilityRole="button">
              <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                Edit plan
              </Txt>
            </Pressable>
          }
        />
        {planNotice ? <NoticeBanner tone="success" message={planNotice} /> : null}
        <Card tone="cream">
          <Txt variant="subhead">{formatScheduleSummary(plan)}</Txt>
          {plan.ifThenText?.trim() ? (
            <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 5 }}>
              {plan.ifThenText.trim()}
            </Txt>
          ) : null}
          <Txt variant="tiny" style={{ marginTop: 8 }}>
            Plan edits apply from the next Proof Day.
          </Txt>
        </Card>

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
                  : `Unranked · starts at ${ELO_START_RATING}. Submit a scored proof to join the ladder.`}
              </Txt>
            </View>
            <Seal label="Elo" tone="indigo" size={46} />
          </View>
          <Txt variant="tiny" style={{ marginTop: 8 }}>
            Everyone starts at {ELO_START_RATING} Elo · par {ELO_PAR_RATING} · K=32. Baseline and Rescue
            count; bonus practice doesn&apos;t.
          </Txt>
          <Btn
            label="View global ladder"
            variant="secondary"
            size="md"
            onPress={() => void openLadder()}
            style={{ marginTop: 12 }}
          />
        </Card>

        {/* Ladder */}
        <SectionHeader title="Your ladder" caption="Five levels, three can-do statements each" />
        {skill.ladder.levels.map((level) => (
          <Card key={level.n} tone="cream" style={styles.ladderCard}>
            <View style={styles.ladderHead}>
              <Seal label={String(level.n)} tone={level.n === 1 ? 'marigold' : 'indigo'} size={32} />
              <Txt variant="subhead" style={styles.flex}>
                {level.title}
              </Txt>
            </View>
            <View style={{ marginTop: 8, gap: 6 }}>
              {level.canDo.map((statement) => {
                const current = statement === skill.focusMilestone;
                return (
                  <View key={statement} style={[styles.canDoRow, current && styles.canDoRowCurrent]}>
                    <View style={[styles.bullet, current && { backgroundColor: colors.ink }]} />
                    <Txt variant={current ? 'bodyMedium' : 'small'} style={styles.flex}>
                      {statement}
                    </Txt>
                    {current ? <Text style={styles.focusTagText}>FOCUS</Text> : null}
                  </View>
                );
              })}
            </View>
            {level.exampleProof ? (
              <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 8, fontStyle: 'italic' }}>
                Example proof: {level.exampleProof}
              </Txt>
            ) : null}
          </Card>
        ))}
        {skill.ladder.starterTask || skill.ladder.firstWeekPlan ? (
          <Card tone="paper" style={{ marginTop: 2 }}>
            {skill.ladder.starterTask ? (
              <>
                <Txt variant="eyebrow">Starter task</Txt>
                <Txt variant="body" style={{ marginTop: 4 }}>
                  {skill.ladder.starterTask}
                </Txt>
              </>
            ) : null}
            {skill.ladder.firstWeekPlan ? (
              <>
                <Txt variant="eyebrow" style={{ marginTop: 12 }}>
                  First week
                </Txt>
                <Txt variant="small" style={{ marginTop: 4 }}>
                  {skill.ladder.firstWeekPlan}
                </Txt>
              </>
            ) : null}
          </Card>
        ) : null}

        {/* Reading */}
        {isReading ? (
          <>
            <SectionHeader title="Reading" caption="Books inside this skill" />
            <Card tone="leafSoft">
              {readingLoading && !reading ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={colors.indigo} />
                  <Txt variant="small">Loading your reading…</Txt>
                </View>
              ) : reading?.current ? (
                <>
                  <Txt variant="eyebrow">Currently reading</Txt>
                  <Txt variant="heading" style={{ marginTop: 3 }} numberOfLines={2}>
                    {reading.current.title}
                  </Txt>
                  {reading.current.authors.length > 0 ? (
                    <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 2 }}>
                      {reading.current.authors.join(', ')}
                    </Txt>
                  ) : null}
                  {reading.current.progressPct != null ? (
                    <View style={{ marginTop: 10 }}>
                      <ProgressBar value={reading.current.progressPct / 100} color={colors.leaf} height={10} />
                      <Txt variant="tiny" style={{ marginTop: 4 }}>
                        {Math.round(reading.current.progressPct)}% read
                      </Txt>
                    </View>
                  ) : null}
                </>
              ) : (
                <Txt variant="bodyMedium">No book on the go yet.</Txt>
              )}
              {reading ? (
                <Txt variant="small" style={{ marginTop: 10 }}>
                  {reading.pagesThisWeek} pages this week · {reading.pagesPerDay7d.toFixed(1)} pages/day ·{' '}
                  {reading.finishedCount} finished
                </Txt>
              ) : null}
              <Btn
                label="Open Reading"
                variant="leaf"
                size="md"
                onPress={() => router.push(`/reading/${encodeURIComponent(skill.id)}` as never)}
                style={{ marginTop: 12 }}
              />
            </Card>
          </>
        ) : null}

        {/* Practice log */}
        <SectionHeader
          title="Practice log"
          caption={overview.practiceLog.length > 0 ? 'Tap a scored day to reopen its card' : undefined}
        />
        {overview.practiceLog.length === 0 ? (
          <Card tone="paper">
            <Txt variant="bodyMedium">No practice logged for {skill.name} yet.</Txt>
            <Txt variant="small" style={{ marginTop: 3 }}>
              Log your first practice from Today and it will show up here.
            </Txt>
          </Card>
        ) : (
          <Card padded={false} style={{ overflow: 'hidden' }}>
            {overview.practiceLog.slice(0, 12).map((entry, index, list) => {
              const badgeLabel =
                entry.proofScore != null
                  ? entry.proofScore.toFixed(1)
                  : entry.dayStatus === 'logged'
                    ? 'Logged'
                    : practiceStatusLabel(entry.dayStatus);
              const row = (
                <View style={[styles.logRow, index < list.length - 1 && styles.logRowBorder]}>
                  <View style={styles.logDate}>
                    <Txt variant="label">{formatProofDate(entry.proofDate)}</Txt>
                    <Txt variant="tiny">{eventLabel(entry.event)}</Txt>
                  </View>
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium" numberOfLines={1}>
                      {entry.loggedMinutes != null ? `${entry.loggedMinutes} min` : practiceStatusLabel(entry.dayStatus)}
                      {entry.isBonus ? ' · Bonus' : ''}
                      {entry.isRescue ? ' · Rescue' : ''}
                      {entry.isBaseline ? ' · Baseline' : ''}
                    </Txt>
                    <Txt variant="small" numberOfLines={1}>
                      {entry.note?.trim() || practiceStatusLabel(entry.dayStatus)}
                    </Txt>
                  </View>
                  <Badge label={badgeLabel} tone={statusTone(entry.proofScore != null ? 'scored' : entry.dayStatus)} />
                </View>
              );
              return entry.proofId ? (
                <Pressable
                  key={entry.proofId}
                  accessibilityRole="button"
                  onPress={() => router.push(`/receipt/${encodeURIComponent(entry.proofId as string)}` as never)}
                >
                  {row}
                </Pressable>
              ) : (
                <View key={`${entry.proofDate}-${index}`}>{row}</View>
              );
            })}
          </Card>
        )}

        {/* Notebook */}
        {overview.notebook.length > 0 ? (
          <>
            <SectionHeader title="Notebook" caption="Things Ollie has filed away from your proofs" />
            <Card tone="cream" style={{ paddingVertical: 4 }}>
              {overview.notebook.slice(0, 8).map((note, index, list) => (
                <View key={note.id} style={[styles.noteRow, index < list.length - 1 && styles.logRowBorder]}>
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium">{note.title}</Txt>
                    <Txt variant="tiny" style={{ marginTop: 2 }}>
                      {eventLabel(note.event)} · {formatProofDate(note.proofDate)}
                    </Txt>
                  </View>
                  <Badge
                    label={note.status === 'learned' ? 'Learned' : note.status === 'retained' ? 'Retained' : 'Relearn'}
                    tone={note.status === 'retained' ? 'leaf' : note.status === 'learned' ? 'marigold' : 'vermilion'}
                  />
                </View>
              ))}
            </Card>
          </>
        ) : null}
        </Animated.View>
      </Animated.View>

      {/* Plan edit sheet */}
      <Sheet
        visible={planOpen}
        onClose={() => {
          if (!planSaving) setPlanOpen(false);
        }}
        title={`${skill.name} plan`}
        footer={
          <>
            {planError ? <ErrorBanner message={planError} /> : null}
            <Btn
              testID="skill-plan-save"
              label={planSaving ? 'Saving your plan…' : 'Save plan'}
              onPress={() => void savePlan()}
              loading={planSaving}
              disabled={draftPlan.daysOfWeek.filter(Boolean).length < 2}
            />
          </>
        }
      >
        <PlanEditorFields plan={draftPlan} onChange={setDraftPlan} skillName={skill.name} />
        <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 12 }}>
          {buildIfThenText(skill.name, draftPlan)}
        </Txt>
      </Sheet>

      {/* Focus sheet — free-text focus + Ollie ideas + ladder quick picks */}
      <Sheet
        visible={focusOpen}
        onClose={() => {
          if (!focusSaving) setFocusOpen(false);
        }}
        title="Choose a focus"
        footer={
          <>
            {focusError ? <ErrorBanner message={focusError} /> : null}
            <Btn
              testID="skill-focus-save"
              label={focusSaving ? 'Saving focus…' : 'Save focus'}
              onPress={() => void saveFocus()}
              loading={focusSaving}
              disabled={!trimmedDraftFocus || trimmedDraftFocus.length > 300 || focusUnchanged}
            />
          </>
        }
      >
        <Txt variant="small" style={{ marginBottom: 10 }}>
          Make it personal — write your own focus, ask Ollie for ideas, or pick a quick option from
          your ladder. Today&apos;s prompt, brief and 2-minute version use it.
        </Txt>
        <Field
          testID="skill-focus-input"
          label="Write my own focus"
          value={draftFocus}
          onChangeText={(text) => {
            setDraftFocus(text);
            if (focusError) setFocusError(null);
          }}
          placeholder="e.g. Play one full song without stopping"
          multiline
          maxLength={300}
          hint={`${draftFocus.trim().length}/300 characters`}
          editable={!focusSaving}
          inputStyle={styles.focusInput}
        />

        <Pressable
          testID="skill-focus-ideas"
          accessibilityRole="button"
          accessibilityLabel="Ask Ollie for focus ideas"
          onPress={() => void askOllieForFocusIdeas()}
          disabled={focusIdeasBusy}
          style={({ pressed }) => [styles.ideasBtn, pressed && { opacity: 0.88 }]}
        >
          <View style={styles.ideasOrb}>
            <OllieStamp size={27} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.ideasBtnTitle}>
              {focusIdeasBusy ? 'Asking Ollie…' : 'Ask Ollie for ideas'}
            </Text>
            <Text style={styles.ideasBtnSub} numberOfLines={1}>
              Three fresh angles for {skill.name} — tap one to use it
            </Text>
          </View>
          {focusIdeasBusy ? (
            <ThinkingOrbit size={24} color={colors.vermilion} accent={colors.marigold} />
          ) : (
            <Text style={styles.ideasSpark}>✦</Text>
          )}
        </Pressable>
        {focusIdeasBusy ? (
          <View style={styles.ideasLoading} testID="skill-focus-ideas-loading">
            <View style={styles.ideasLoadingHead}>
              <ThinkingOrbit size={22} color={colors.vermilion} accent={colors.marigold} />
              <View style={styles.flex}>
                <Text style={styles.ideasLoadingTitle}>Ollie is drafting three fresh ideas…</Text>
                <Text style={styles.ideasLoadingSub}>New angles — not your current focus or ladder picks</Text>
              </View>
              <FluidBars
                active
                bars={8}
                height={18}
                barWidth={2.5}
                gap={2}
                color={colors.inkMuted}
                activeColor={colors.vermilion}
                seed={11}
              />
            </View>
            <SkeletonPulse style={styles.ideasSkeletonWrap}>
              <View style={[styles.ideaSkeleton, { width: '94%' }]} />
              <View style={[styles.ideaSkeleton, { width: '86%' }]} />
              <View style={[styles.ideaSkeleton, { width: '90%' }]} />
            </SkeletonPulse>
          </View>
        ) : null}
        {focusIdeasError ? (
          <Txt variant="small" color={colors.vermilionDeep} style={{ marginTop: 6 }}>
            {focusIdeasError}
          </Txt>
        ) : null}
        {focusIdeas.length > 0 ? (
          <View style={styles.ideasList} testID="skill-focus-ideas-list">
            <Txt variant="eyebrow" style={{ marginBottom: 6 }}>
              Ollie&apos;s ideas · tap to use
            </Txt>
            {focusIdeas.map((idea, index) => {
              const selected = trimmedDraftFocus === idea;
              return (
                <Reveal key={`${idea}-${index}`} delay={index * 70} y={8}>
                  <Pressable
                    testID={`skill-focus-idea-${index}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setDraftFocus(idea);
                      if (focusError) setFocusError(null);
                    }}
                    style={[styles.ideaCard, selected && styles.ideaCardOn]}
                  >
                    <View style={styles.ideaNum}>
                      <Text style={styles.ideaNumText}>{index + 1}</Text>
                    </View>
                    <Txt variant={selected ? 'bodyMedium' : 'small'} style={styles.flex}>
                      {idea}
                    </Txt>
                    {selected ? <CheckIcon size={16} /> : <Text style={styles.ideaPlus}>+</Text>}
                  </Pressable>
                </Reveal>
              );
            })}
          </View>
        ) : null}

        <View style={styles.ladderDivider}>
          <View style={styles.ladderLine} />
          <Txt variant="eyebrow">From your ladder · quick picks</Txt>
          <View style={styles.ladderLine} />
        </View>
        {skill.ladder.levels.map((level) => (
          <View key={level.n} style={{ marginBottom: 12 }}>
            <Txt variant="eyebrow" style={{ marginBottom: 6 }}>
              Level {level.n} · {level.title}
            </Txt>
            {level.canDo.map((statement) => {
              const selected = draftFocus === statement;
              return (
                <Pressable
                  key={statement}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setDraftFocus(statement);
                    setFocusError(null);
                  }}
                  style={[styles.focusOption, selected && styles.focusOptionOn]}
                >
                  <Txt variant={selected ? 'bodyMedium' : 'small'} style={styles.flex}>
                    {statement}
                  </Txt>
                  {selected ? <CheckIcon size={17} /> : null}
                </Pressable>
              );
            })}
          </View>
        ))}
        {canDos.length === 0 ? (
          <Txt variant="body">No ladder statements available yet for this skill.</Txt>
        ) : null}
        {/* Keep the last ladder quick pick clear of the pinned Save footer. */}
        <View style={{ height: 28 }} />
      </Sheet>

      {/* Global ladder sheet */}
      <Sheet
        visible={lbOpen}
        onClose={() => setLbOpen(false)}
        title={`${skill.name} ladder`}
        footer={
          <Btn
            label="Close"
            variant="secondary"
            size="md"
            onPress={() => setLbOpen(false)}
          />
        }
      >
        {lbLoading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.indigo} />
            <Txt variant="small">Loading the global ladder…</Txt>
          </View>
        ) : lbError ? (
          <ErrorBanner message={lbError} onRetry={() => void openLadder()} />
        ) : lbData ? (
          <>
            <Txt variant="small" style={{ marginBottom: 10 }}>
              {lbData.totalPlayers} {lbData.totalPlayers === 1 ? 'player' : 'players'} rated in {lbData.skillName}.
              {lbData.myRank != null
                ? ` You are #${lbData.myRank} with ${eloRatingOrStart(lbData.myRating)} Elo.`
                : ` You are not on the board yet — you start at ${eloRatingOrStart(lbData.myRating)} Elo.`}
            </Txt>
            {lbData.entries.length === 0 ? (
              <Card tone="paper">
                <Txt variant="bodyMedium">No ranked proofs yet.</Txt>
                <Txt variant="small" style={{ marginTop: 3 }}>
                  Everyone starts at {ELO_START_RATING} Elo. Be the first on the {lbData.skillName} ladder
                  with a scored proof.
                </Txt>
              </Card>
            ) : (
              lbData.entries.map((entry) => (
                <View
                  key={`${entry.rank}-${entry.displayName}`}
                  style={[styles.lbRow, entry.isMe && { backgroundColor: colors.marigoldSoft }]}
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
            <Txt variant="tiny" style={{ marginTop: 12 }}>
              Elo-style rating from scored proofs: everyone starts at {ELO_START_RATING}, par{' '}
              {ELO_PAR_RATING}, K=32. Baseline and Rescue (capped) count; bonus practice and
              practice-only logs don&apos;t.
            </Txt>
          </>
        ) : null}
      </Sheet>
    </Screen>
    {ghostOverlay}
    </View>
  );
}

/**
 * Instant pushed-screen placeholder: shows the real hero (name, level, glyph, theme, current
 * focus) straight from the bootstrap shelf, with painted skeleton cards for the data still
 * loading — no blank cream "Loading your skill…" screen.
 */
function SkillDetailSkeleton({
  name,
  declaredLevel,
  themeKey,
  icon,
  focus,
  onBack,
  heroBandRef,
  onHeroBandLayout,
  hideHeroBand,
}: {
  name: string;
  declaredLevel?: DeclaredLevel;
  themeKey?: SkillThemeKey;
  icon: SkillIconKey;
  focus: string;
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
            <View style={styles.focusPanel}>
              <View style={styles.rowBetween}>
                <View style={styles.focusEyebrowRow}>
                  <Text style={styles.focusStar}>✦</Text>
                  <Txt variant="eyebrow" style={styles.focusEyebrow}>
                    YOUR FOCUS
                  </Txt>
                </View>
              </View>
              {focus.trim() ? (
                <Text style={styles.focusStatement}>{focus}</Text>
              ) : (
                <SkeletonPulse style={{ marginTop: 8, gap: 6 }}>
                  <View style={[styles.skelBar, { width: '86%' }]} />
                  <View style={[styles.skelBar, { width: '58%' }]} />
                </SkeletonPulse>
              )}
            </View>
            <SkeletonPulse style={{ marginTop: 12 }}>
              <View style={[styles.skelBar, { height: 44, borderRadius: 14 }]} />
            </SkeletonPulse>
          </View>
        </Card>
      </View>

      <SkeletonPulse style={{ marginTop: 16 }}>
        <View style={styles.skelCard}>
          <View style={[styles.skelBar, { width: '46%', height: 14 }]} />
          <View style={[styles.skelBar, { width: '92%', marginTop: 10 }]} />
          <View style={[styles.skelBar, { width: '66%', marginTop: 6 }]} />
        </View>
        {[0, 1].map((row) => (
          <View key={row} style={styles.skelStatRow}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={styles.skelStat}>
                <View style={[styles.skelBar, { width: 34, height: 18 }]} />
                <View style={[styles.skelBar, { width: 46, height: 8, marginTop: 7 }]} />
              </View>
            ))}
          </View>
        ))}
        <View style={styles.skelCard}>
          <View style={[styles.skelBar, { width: '36%', height: 16 }]} />
          <View style={[styles.skelBar, { width: '62%', marginTop: 10 }]} />
          <View style={[styles.skelBar, { width: '84%', marginTop: 6 }]} />
        </View>
      </SkeletonPulse>
      <Txt variant="tiny" color={colors.inkSoft} style={{ marginTop: 14, textAlign: 'center' }}>
        Opening {name}…
      </Txt>
    </View>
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

const styles = StyleSheet.create({
  flex: { flex: 1 },
  morphRoot: { flex: 1, backgroundColor: colors.cream },
  morphGhost: {
    position: 'absolute',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: colors.hairline,
    zIndex: 40,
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
    backgroundColor: 'rgba(255,253,249,0.72)',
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
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  heroWrap: { marginHorizontal: -space.xl, paddingHorizontal: space.xl },
  /* Pastel hero card: soft shadow, 24 radius, calm white body. */
  heroCard: {
    overflow: 'hidden',
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.hairline,
    ...shadows.hero,
  },
  heroBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(39,40,56,0.10)',
  },
  heroTile: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: 'rgba(255,253,249,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroEmoji: { fontSize: 26, lineHeight: 31 },
  heroBody: { padding: 16 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  /* YOUR FOCUS is a labeled block inside the hero card — no nested box/outline. */
  focusPanel: { paddingHorizontal: 0, paddingVertical: 0 },
  focusEyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  focusStar: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 14, color: colors.vermilionDeep },
  focusEyebrow: { letterSpacing: 0.8 },
  focusStatement: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 20,
    lineHeight: 25,
    color: colors.ink,
    marginTop: 5,
  },
  focusRow: { flexDirection: 'row', marginTop: 10, alignItems: 'center' },
  selectedRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  selectedText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.leafDeep },
  askOllieRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 10,
    paddingTop: 9,
    borderTopWidth: 1,
    borderTopColor: colors.hairline,
  },
  askOllieText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.indigoDeep },
  /* 3 × 2 grid inside the screen gutters (no clipped edge tiles). */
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
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    paddingVertical: 10,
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
  ladderCard: { marginBottom: 10, padding: 14 },
  ladderHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  canDoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 5,
  },
  canDoRowCurrent: {
    backgroundColor: colors.marigoldSoft,
    borderRadius: 8,
    paddingHorizontal: 8,
  },
  focusTagText: { fontFamily: fonts.bold, fontSize: 9.5, letterSpacing: 0.6, color: colors.vermilionDeep },
  bullet: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.inkMuted,
    marginTop: 6,
  },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  logRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.hairline },
  logDate: { width: 78, gap: 1 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  focusInput: { minHeight: 78, backgroundColor: colors.white },
  ideasBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 16,
    backgroundColor: colors.butterSoft,
    paddingHorizontal: 10,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  ideasOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.butter,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ideasBtnTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 15.5, lineHeight: 20, color: colors.ink },
  ideasBtnSub: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft, marginTop: 1 },
  ideasSpark: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 24, color: colors.vermilionDeep },
  ideasList: { marginTop: 10, marginBottom: 2, marginLeft: 8, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: colors.butter },
  ideaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 6,
  },
  ideaCardOn: { backgroundColor: colors.leafSoft, borderColor: 'rgba(47,107,82,0.28)' },
  ideaNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ideaNumText: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 13, color: colors.white },
  ideaPlus: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 20, color: colors.indigoDeep },
  ladderDivider: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, marginBottom: 10 },
  ladderLine: { flex: 1, height: 1, backgroundColor: colors.hairline },
  focusOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 6,
  },
  focusOptionOn: { backgroundColor: colors.butterSoft, borderColor: 'rgba(232,180,92,0.45)' },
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

  /* Push skeleton */
  skelBar: { height: 12, borderRadius: 6, backgroundColor: 'rgba(27,26,47,0.14)' },
  skelCard: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 16,
    backgroundColor: colors.white,
    padding: 14,
    marginBottom: 12,
  },
  skelStatRow: { flexDirection: 'row', gap: 10, marginBottom: 12 },
  skelStat: {
    flex: 1,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    backgroundColor: colors.white,
    paddingVertical: 12,
  },

  /* Ask Ollie for ideas loading state */
  ideasLoading: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    backgroundColor: colors.paper,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  ideasLoadingHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  ideasLoadingTitle: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 17, color: colors.ink },
  ideasLoadingSub: { fontFamily: fonts.medium, fontSize: 11, lineHeight: 15, color: colors.inkSoft, marginTop: 1 },
  ideasSkeletonWrap: { marginTop: 10, gap: 6 },
  ideaSkeleton: { height: 34, borderRadius: 11, backgroundColor: 'rgba(27,26,47,0.12)' },
});
