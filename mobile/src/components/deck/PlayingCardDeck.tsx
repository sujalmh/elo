import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useReducedMotion } from '@/components/painted/Motion';
import { Star4 } from '@/components/painted/Motifs';
import { colors } from '@/theme/tokens';
import { EASE_OUT } from '@/theme/motion';
import {
  DECK_COVER_CLEAR,
  DECK_COVER_HOLD,
  deckDragEndpoints,
  deckFrontWrapTrack,
  deckRestPoseForLayer,
  deckRoleForIndex,
  deckWrapTrack,
} from './deckLayers';

/** Page gutter the deck bleeds over (Screen's 20pt horizontal padding). */
const PAGE_GUTTER = 20;
const SETTLE_DURATION = 250;
const FLING_DURATION = 220;
const WRAP_DURATION = 330;
const HEIGHT_DURATION = 200;
const FLING_X_FACTOR = 1.25;

type ResetKey = string | number | null | undefined;

export interface PlayingCardDeckProps<T> {
  data: T[];
  keyExtractor: (item: T, index: number) => string;
  cardWidth: number;
  renderCard: (item: T, index: number) => React.ReactNode;
  /** Fired whenever the front card index changes (after a swipe or reset). */
  onIndexChange?: (index: number) => void;
  testID?: string;
  /** Every card wrapper gets `${cardTestIDPrefix}-${key}` (all cards, including behind). */
  cardTestIDPrefix: string;
  /** Changing this resets the deck to card 0 without animation. */
  resetKey?: ResetKey;
  style?: StyleProp<ViewStyle>;
}

/**
 * Stacked playing-card deck with swipe-left-to-reveal.
 *
 * Animation phases (all driven by persistent Animated.Values, no per-frame setState):
 *   0. Drag: front follows the finger fully opaque (it only leaves the screen edge well
 *      after its content could ghost); next card scales up (card-back kept opaque until the
 *      leaving card is clear, then resolves to its face) and ends leaned slightly left.
 *   1. Fling: front leaves left while the next card reaches the open front pose.
 *   2. Wrap: the new front and layer 1 settle from the leaned/open poses to rest while the
 *      swiped card arcs in from the right behind them (waypoint track) and tucks to its exact
 *      rest pose on the back layer.
 *
 * Card content is never remounted: every card keeps the same wrappers for its whole life;
 * only clipping/cover styles and transforms change. Behind cards stay mounted (so heights are
 * measured) at low depth with pointerEvents off. Cyclic order, no page dots, reduced motion
 * swaps instantly without a fling or wrap-in.
 */
export function PlayingCardDeck<T>({
  data,
  keyExtractor,
  cardWidth,
  renderCard,
  onIndexChange,
  testID,
  cardTestIDPrefix,
  resetKey,
  style,
}: PlayingCardDeckProps<T>) {
  const reduced = useReducedMotion();
  const count = data.length;
  const width = Math.max(1, cardWidth);
  const [dragX] = useState(() => new Animated.Value(0));
  const [wrapProgress] = useState(() => new Animated.Value(1));
  const [stageHeight] = useState(() => new Animated.Value(0));
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [indexState, setIndexState] = useState<{ resetKey: ResetKey; index: number }>(() => ({
    resetKey,
    index: 0,
  }));
  /* Transient phase 2 target keyed to resetKey, so a reset ignores any in-flight wrap. */
  const [wrapState, setWrapState] = useState<{ resetKey: ResetKey; key: string } | null>(null);
  /* Gestures are ignored while settling, flinging or wrapping. Keyed so reset clears it. */
  const [busyState, setBusyState] = useState<{ resetKey: ResetKey; busy: boolean }>(() => ({
    resetKey,
    busy: false,
  }));

  const rawIndex = indexState.resetKey === resetKey ? indexState.index : 0;
  const activeIndex = count > 0 ? Math.min(rawIndex, count - 1) : 0;
  const activeKey = count > 0 ? keyExtractor(data[activeIndex], activeIndex) : '';
  const wrappingKey = wrapState && wrapState.resetKey === resetKey ? wrapState.key : null;
  const wrapping = wrappingKey !== null;
  const animating = busyState.resetKey === resetKey ? busyState.busy : false;

  const setBusy = useCallback(
    (busy: boolean) => {
      setBusyState((prev) =>
        prev.resetKey === resetKey
          ? prev.busy === busy
            ? prev
            : { resetKey, busy }
          : prev,
      );
    },
    [resetKey],
  );

  const onIndexChangeRef = useRef(onIndexChange);
  useEffect(() => {
    onIndexChangeRef.current = onIndexChange;
  });
  useEffect(() => {
    onIndexChangeRef.current?.(activeIndex);
  }, [activeIndex]);

  const handleCardLayout = useCallback((key: string, height: number) => {
    if (!(height > 0)) return;
    setHeights((prev) => {
      const previous = prev[key] ?? 0;
      if (Math.abs(previous - height) < 0.5) return prev;
      return { ...prev, [key]: height };
    });
  }, []);

  /* Container height follows the current front card (all cards stay measured behind it). */
  const frontHeight = heights[activeKey] ?? 0;
  const lastHeightRef = useRef(0);
  const lastResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (frontHeight <= 0) return;
    const previous = lastHeightRef.current;
    const resetChanged = lastResetKeyRef.current !== resetKey;
    lastHeightRef.current = frontHeight;
    lastResetKeyRef.current = resetKey;
    stageHeight.stopAnimation();
    if (reduced || previous === 0 || resetChanged) {
      stageHeight.setValue(frontHeight);
      return;
    }
    Animated.timing(stageHeight, {
      toValue: frontHeight,
      duration: HEIGHT_DURATION,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start();
  }, [frontHeight, reduced, resetKey, stageHeight]);

  /* Reset to card 0 with no animation: stop every transient animation and clear offsets. */
  useLayoutEffect(() => {
    dragX.stopAnimation();
    wrapProgress.stopAnimation();
    dragX.setValue(0);
    wrapProgress.setValue(0);
  }, [resetKey, dragX, wrapProgress]);

  /* A promoted card (or a clamped/reset index) always starts from rest. The layout effect
     runs before paint, so the new front card is never drawn with the old drag offset. */
  useLayoutEffect(() => {
    dragX.stopAnimation();
    dragX.setValue(0);
  }, [activeIndex, resetKey, dragX]);

  useEffect(
    () => () => {
      dragX.stopAnimation();
      wrapProgress.stopAnimation();
    },
    [dragX, wrapProgress],
  );

  /* Phase 2: animate the just-swiped card from the right edge into its back-layer rest. */
  useEffect(() => {
    if (!wrappingKey) return undefined;
    if (reduced) {
      wrapProgress.setValue(1);
      const frame = requestAnimationFrame(() => {
        setWrapState((prev) =>
          prev && prev.resetKey === resetKey && prev.key === wrappingKey ? null : prev,
        );
        setBusy(false);
      });
      return () => cancelAnimationFrame(frame);
    }
    /* The pose track carries the two-stage arc (enter -> visible peek/hold -> tuck); linear
       time keeps the peek/hold on screen for several 30fps frames before the final tuck. */
    const anim = Animated.timing(wrapProgress, {
      toValue: 1,
      duration: WRAP_DURATION,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start(({ finished }) => {
      if (!finished) return;
      setWrapState((prev) =>
        prev && prev.resetKey === resetKey && prev.key === wrappingKey ? null : prev,
      );
      setBusy(false);
    });
    return () => anim.stop();
  }, [wrappingKey, resetKey, reduced, wrapProgress, setBusy]);

  const settleBack = () => {
    if (reduced) {
      dragX.stopAnimation();
      dragX.setValue(0);
      setBusy(false);
      return;
    }
    setBusy(true);
    dragX.stopAnimation();
    Animated.timing(dragX, {
      toValue: 0,
      duration: SETTLE_DURATION,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start(() => {
      setBusy(false);
    });
  };

  const promote = (nextIndex: number, swipedKey: string) => {
    wrapProgress.setValue(0);
    setIndexState({ resetKey, index: nextIndex });
    setWrapState({ resetKey, key: swipedKey });
    setBusyState({ resetKey, busy: true });
  };

  const finishDrag = (dx: number, vx: number) => {
    if (count <= 1) {
      settleBack();
      return;
    }
    const leftDx = dx < 0 ? dx : 0;
    const progress = Math.min(1, Math.max(0, -leftDx / width));
    const advance = progress > 0.28 || vx < -0.45;
    if (!advance) {
      settleBack();
      return;
    }
    const nextIndex = (activeIndex + 1) % count;
    const swipedKey = activeKey;
    if (reduced) {
      dragX.stopAnimation();
      setIndexState({ resetKey, index: nextIndex });
      return;
    }
    setBusy(true);
    dragX.stopAnimation();
    Animated.timing(dragX, {
      toValue: -width * FLING_X_FACTOR,
      duration: FLING_DURATION,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (!finished) {
        setBusy(false);
        return;
      }
      promote(nextIndex, swipedKey);
    });
  };

  /* One stable PanResponder for the deck's lifetime: swapping handlers mid-gesture would reset
     PanResponder's gestureState. Latest values flow in through effect-synced refs. */
  const shouldClaimRef = useRef<(dx: number, dy: number) => boolean>(() => false);
  const onGrantRef = useRef<() => void>(() => {});
  const onMoveRef = useRef<(dx: number) => void>(() => {});
  const onReleaseRef = useRef<(dx: number, vx: number) => void>(() => {});
  const onTerminateRef = useRef<() => void>(() => {});
  useEffect(() => {
    shouldClaimRef.current = (dx, dy) =>
      !animating && count > 1 && Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy);
    onGrantRef.current = () => {
      dragX.stopAnimation();
    };
    onMoveRef.current = (dx) => {
      if (animating) return;
      // Left drag follows the finger; right drag has rubber-band resistance.
      dragX.setValue(dx < 0 ? dx : dx * 0.22);
    };
    onReleaseRef.current = (dx, vx) => {
      finishDrag(dx, vx);
    };
    onTerminateRef.current = () => {
      settleBack();
    };
  });
  // eslint-disable-next-line react-hooks/refs -- stable PanResponder reads latest refs at event time
  const [panResponder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      onMoveShouldSetPanResponder: (_event, gesture) => shouldClaimRef.current(gesture.dx, gesture.dy),
      onMoveShouldSetPanResponderCapture: (_event, gesture) =>
        shouldClaimRef.current(gesture.dx, gesture.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => onGrantRef.current(),
      onPanResponderMove: (_event, gesture) => onMoveRef.current(gesture.dx),
      onPanResponderRelease: (_event, gesture) => onReleaseRef.current(gesture.dx, gesture.vx),
      onPanResponderTerminate: () => onTerminateRef.current(),
    }),
  );
  const panHandlers = panResponder.panHandlers;

  if (count === 0) {
    return <View testID={testID} style={style} />;
  }

  const progress = dragX.interpolate({
    inputRange: [-width, 0],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });
  const frontDrop = Math.max(8, Math.round(cardWidth * 0.04));
  const frontRotate = dragX.interpolate({
    inputRange: [-width * FLING_X_FACTOR, -width, 0, 90],
    outputRange: ['-16deg', '-12deg', '0deg', '4deg'],
    extrapolate: 'clamp',
  });
  const frontTranslateY = dragX.interpolate({
    inputRange: [-width * FLING_X_FACTOR, 0],
    outputRange: [frontDrop, 0],
    extrapolate: 'clamp',
  });
  const frontWrapTrack = deckFrontWrapTrack(width);
  const frontWrapInput = [...frontWrapTrack.progress];
  const frontWrapRotate = frontWrapTrack.rotate.map((deg) => `${deg}deg`);

  const cards = data.map((item, index) => {
    const key = keyExtractor(item, index);
    const { role, layer, zIndex } = deckRoleForIndex(index, activeIndex, count, {
      phase: wrapping ? 'wrap' : 'drag',
      wrapped: wrapping && key === wrappingKey,
    });
    const isFront = role === 'front';

    let transform: Animated.WithAnimatedValue<ViewStyle>['transform'];
    let opacity: Animated.WithAnimatedValue<number> | number;
    let coverOpacity: Animated.WithAnimatedValue<number> | number = 1;

    if (isFront) {
      if (wrapping) {
        /* New front settles from the phase-1 open pose (leaned left) to centered rest while
           the wrapped card arcs in behind it. */
        transform = [
          {
            translateX: wrapProgress.interpolate({
              inputRange: frontWrapInput,
              outputRange: [...frontWrapTrack.translateX],
            }),
          },
          {
            translateY: wrapProgress.interpolate({
              inputRange: frontWrapInput,
              outputRange: [...frontWrapTrack.translateY],
            }),
          },
          {
            scale: wrapProgress.interpolate({
              inputRange: frontWrapInput,
              outputRange: [...frontWrapTrack.scale],
            }),
          },
          {
            rotate: wrapProgress.interpolate({
              inputRange: frontWrapInput,
              outputRange: frontWrapRotate,
            }),
          },
        ];
        opacity = wrapProgress.interpolate({
          inputRange: frontWrapInput,
          outputRange: [...frontWrapTrack.opacity],
        });
      } else {
        transform = [
          { translateX: dragX },
          { translateY: frontTranslateY },
          { rotate: frontRotate },
        ];
        /* Keep the leaving card fully opaque while any part of it is still on screen:
           it only clears the left edge at dragX < -(width + 20) and flings off at -1.25w.
           Fading it earlier would let the next card's content ghost through it. */
        opacity = 1;
      }
    } else if (role === 'wrapped') {
      const track = deckWrapTrack(layer, width);
      const trackInput = [...track.progress];
      transform = [
        {
          translateX: wrapProgress.interpolate({
            inputRange: trackInput,
            outputRange: [...track.translateX],
          }),
        },
        {
          translateY: wrapProgress.interpolate({
            inputRange: trackInput,
            outputRange: [...track.translateY],
          }),
        },
        {
          scale: wrapProgress.interpolate({
            inputRange: trackInput,
            outputRange: [...track.scale],
          }),
        },
        {
          rotate: wrapProgress.interpolate({
            inputRange: trackInput,
            outputRange: track.rotate.map((deg) => `${deg}deg`),
          }),
        },
      ];
      opacity = wrapProgress.interpolate({
        inputRange: trackInput,
        outputRange: [...track.opacity],
      });
      coverOpacity = 1;
    } else if (wrapping) {
      /* Non-wrapped cards sit at their new-order rest poses while the swiped card wraps in.
         Layer 1 also follows the front's horizontal track out of the open lean (so it stays
         out of the wrapped card's way and lands exactly on layer-1 rest at wrapProgress 1). */
      const rest = deckRestPoseForLayer(layer);
      transform =
        role === 'next'
          ? [
              {
                translateX: wrapProgress.interpolate({
                  inputRange: frontWrapInput,
                  outputRange: [...frontWrapTrack.translateX],
                }),
              },
              { translateY: rest.translateY },
              { scale: rest.scale },
              { rotate: `${rest.rotate}deg` },
            ]
          : [
              { translateY: rest.translateY },
              { scale: rest.scale },
              { rotate: `${rest.rotate}deg` },
            ];
      opacity = rest.opacity;
      coverOpacity = rest.coverOpacity;
    } else {
      /* Drag/fling interpolation: next -> open front pose, preLayer1 -> layer1,
         back -> layer1 (3-card decks) or fadingBack -> hidden (4+ card decks). */
      const { from, to } = deckDragEndpoints(role, width);
      transform = [
        {
          translateX: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [from.translateX, to.translateX],
          }),
        },
        {
          translateY: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [from.translateY, to.translateY],
          }),
        },
        {
          scale: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [from.scale, to.scale],
          }),
        },
        {
          rotate: progress.interpolate({
            inputRange: [0, 1],
            outputRange: [`${from.rotate}deg`, `${to.rotate}deg`],
          }),
        },
      ];
      opacity = progress.interpolate({
        inputRange: [0, 1],
        outputRange: [from.opacity, to.opacity],
      });
      coverOpacity =
        role === 'next'
          ? progress.interpolate({
              inputRange: [0, DECK_COVER_HOLD, DECK_COVER_CLEAR, 1],
              outputRange: [1, 1, 0, 0],
              extrapolate: 'clamp',
            })
          : progress.interpolate({
              inputRange: [0, 1],
              outputRange: [from.coverOpacity, to.coverOpacity],
            });
    }

    return (
      <Animated.View
        key={key}
        {...(isFront ? panHandlers : {})}
        testID={`${cardTestIDPrefix}-${key}`}
        collapsable={false}
        pointerEvents={isFront ? 'auto' : 'none'}
        style={[
          styles.card,
          { width: cardWidth, zIndex, opacity },
          { transform },
        ]}
      >
        {/* One persistent wrapper for the card's whole life: front and back roles only swap
            clipping/cover styles, never the child tree, so card content never remounts. */}
        <Animated.View
          collapsable={false}
          style={isFront ? styles.frontFace : [styles.backFace, { height: stageHeight }]}
        >
          <View
            collapsable={false}
            onLayout={(event) => handleCardLayout(key, event.nativeEvent.layout.height)}
            style={isFront ? styles.cardContent : styles.cardContentBack}
          >
            {renderCard(item, index)}
          </View>
          {!isFront ? (
            <>
              <Animated.View
                pointerEvents="none"
                style={[styles.backCover, { opacity: coverOpacity }]}
              >
                <View style={styles.backCoverInner} />
                <View style={styles.backMedallion}>
                  <Star4 size={15} color={colors.butter} stroke={colors.ink} strokeWidth={1.4} />
                </View>
              </Animated.View>
              <View pointerEvents="none" style={styles.backBorder} />
            </>
          ) : null}
        </Animated.View>
      </Animated.View>
    );
  });

  return (
    <View testID={testID} style={[styles.root, style]}>
      <Animated.View style={[styles.stage, { height: stageHeight }]}>{cards}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginHorizontal: -PAGE_GUTTER, overflow: 'visible' },
  stage: { position: 'relative', width: '100%' },
  card: { position: 'absolute', left: PAGE_GUTTER, top: 0 },
  frontFace: { alignSelf: 'stretch' },
  cardContent: { alignSelf: 'stretch' },
  cardContentBack: { position: 'absolute', top: 0, left: 0, right: 0 },
  backFace: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: 24,
    backgroundColor: colors.cream,
  },
  backCover: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backCoverInner: {
    position: 'absolute',
    top: 5,
    right: 5,
    bottom: 5,
    left: 5,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: 'rgba(39,40,56,0.22)',
  },
  backMedallion: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.butterSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backBorder: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.ink,
  },
});
