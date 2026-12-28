import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useReducedMotion } from '@/components/painted/Motion';
import { Star4 } from '@/components/painted/Motifs';
import { colors } from '@/theme/tokens';
import { EASE_OUT } from '@/theme/motion';

/** Page gutter the deck bleeds over (Screen's 20pt horizontal padding). */
const PAGE_GUTTER = 20;
const FLING_DURATION = 220;
const SETTLE_DURATION = 240;
const HEIGHT_DURATION = 200;

export interface PlayingCardDeckProps<T> {
  data: T[];
  keyExtractor: (item: T, index: number) => string;
  cardWidth: number;
  renderCard: (item: T, index: number) => React.ReactNode;
  /** Fired whenever the front card index changes (after a swipe, bead jump or reset). */
  onIndexChange?: (index: number) => void;
  testID?: string;
  /** Every card wrapper gets `${cardTestIDPrefix}-${key}` (all cards, including behind). */
  cardTestIDPrefix: string;
  /** Every bead Pressable gets `${beadTestIDPrefix}-${i}` when provided. */
  beadTestIDPrefix?: string;
  /** Changing this resets the deck to card 0 without animation. */
  resetKey?: string | number | null;
  style?: StyleProp<ViewStyle>;
}

/**
 * Stacked playing-card deck with swipe-left-to-reveal. One Animated drag value drives the top
 * card follow + the next card scaling up to front; behind cards stay mounted (so heights are
 * measured) at low depth with pointerEvents off. Cyclic order, painted beads, reduced motion
 * swaps instantly without a fling.
 */
export function PlayingCardDeck<T>({
  data,
  keyExtractor,
  cardWidth,
  renderCard,
  onIndexChange,
  testID,
  cardTestIDPrefix,
  beadTestIDPrefix,
  resetKey,
  style,
}: PlayingCardDeckProps<T>) {
  const reduced = useReducedMotion();
  const count = data.length;
  const [dragX] = useState(() => new Animated.Value(0));
  const [stageHeight] = useState(() => new Animated.Value(0));
  const [heights, setHeights] = useState<Record<string, number>>({});
  const [indexState, setIndexState] = useState<{
    resetKey: string | number | null | undefined;
    index: number;
  }>(() => ({ resetKey, index: 0 }));
  const [animating, setAnimating] = useState(false);

  const rawIndex = indexState.resetKey === resetKey ? indexState.index : 0;
  const activeIndex = count > 0 ? Math.min(rawIndex, count - 1) : 0;
  const activeKey = count > 0 ? keyExtractor(data[activeIndex], activeIndex) : '';

  const onIndexChangeRef = useRef(onIndexChange);
  useEffect(() => {
    onIndexChangeRef.current = onIndexChange;
  });
  useEffect(() => {
    onIndexChangeRef.current?.(activeIndex);
  }, [activeIndex]);

  const setActive = (next: number) => {
    if (count <= 0) {
      setIndexState({ resetKey, index: 0 });
      return;
    }
    const wrapped = ((next % count) + count) % count;
    setIndexState({ resetKey, index: wrapped });
  };

  // Reset to card 0 (no fling) when the caller changes resetKey.
  useEffect(() => {
    dragX.stopAnimation();
    dragX.setValue(0);
  }, [resetKey, dragX]);

  const handleCardLayout = useCallback((key: string, height: number) => {
    if (!(height > 0)) return;
    setHeights((prev) => {
      const previous = prev[key] ?? 0;
      if (Math.abs(previous - height) < 0.5) return prev;
      return { ...prev, [key]: height };
    });
  }, []);

  // Container height follows the current front card (all cards stay measured behind it).
  const frontHeight = heights[activeKey] ?? 0;
  const lastHeightRef = useRef(0);
  useEffect(() => {
    if (frontHeight <= 0) return;
    const previous = lastHeightRef.current;
    lastHeightRef.current = frontHeight;
    if (reduced || previous === 0) {
      stageHeight.setValue(frontHeight);
      return;
    }
    Animated.timing(stageHeight, {
      toValue: frontHeight,
      duration: HEIGHT_DURATION,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start();
  }, [frontHeight, reduced, stageHeight]);

  const settleBack = () => {
    if (reduced) {
      setAnimating(false);
      dragX.stopAnimation();
      dragX.setValue(0);
      return;
    }
    setAnimating(true);
    Animated.timing(dragX, {
      toValue: 0,
      duration: SETTLE_DURATION,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start(() => {
      setAnimating(false);
    });
  };

  const finishDrag = (dx: number, vx: number) => {
    if (count <= 1) {
      settleBack();
      return;
    }
    const width = cardWidth || 1;
    const leftDx = dx < 0 ? dx : 0;
    const progress = Math.min(1, Math.max(0, -leftDx / width));
    const advance = progress > 0.28 || vx < -0.45;
    if (!advance) {
      settleBack();
      return;
    }
    const nextIndex = (activeIndex + 1) % count;
    if (reduced) {
      setAnimating(false);
      dragX.stopAnimation();
      dragX.setValue(0);
      setActive(nextIndex);
      return;
    }
    setAnimating(true);
    Animated.timing(dragX, {
      toValue: -width * 1.35,
      duration: FLING_DURATION,
      easing: EASE_OUT,
      useNativeDriver: false,
    }).start(({ finished }) => {
      setAnimating(false);
      if (!finished) {
        dragX.setValue(0);
        return;
      }
      setActive(nextIndex);
      dragX.setValue(0);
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

  const jumpTo = (index: number) => {
    if (count <= 1) return;
    setAnimating(false);
    dragX.stopAnimation();
    dragX.setValue(0);
    setActive(index);
  };

  if (count === 0) {
    return <View testID={testID} style={style} />;
  }

  const progress = dragX.interpolate({
    inputRange: [-cardWidth, 0],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const cards = data.map((item, index) => {
    const key = keyExtractor(item, index);
    /* Cyclic offset 0 = front, 1 = next card, count - 1 = the most recently swiped card
       (always the visible back layer). Offsets in between are hidden but remain mounted for
       height measurement. */
    const offset = (index - activeIndex + count) % count;
    const layer =
      offset === 0 ? 0 : offset === 1 ? 1 : count >= 3 && offset === count - 1 ? 2 : 3;
    const isFront = layer === 0;
    let transform: Animated.WithAnimatedValue<ViewStyle>['transform'];
    let opacity: Animated.WithAnimatedValue<number> | number;

    if (layer === 0) {
      transform = [
        { translateX: dragX },
        {
          translateY: dragX.interpolate({
            inputRange: [-cardWidth, 0],
            outputRange: [Math.max(8, Math.round(cardWidth * 0.04)), 0],
            extrapolate: 'clamp',
          }),
        },
        {
          rotate: dragX.interpolate({
            inputRange: [-cardWidth * 0.8, 0, 90],
            outputRange: ['-12deg', '0deg', '4deg'],
            extrapolate: 'clamp',
          }),
        },
      ];
      opacity = dragX.interpolate({
        inputRange: [-cardWidth * 1.35, -cardWidth * 0.95, 0],
        outputRange: [0.25, 0.8, 1],
        extrapolate: 'clamp',
      });
    } else if (layer === 1) {
      transform = [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) },
        { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['1.5deg', '0deg'] }) },
      ];
      opacity = 1;
    } else if (layer === 2) {
      transform = [
        { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [30, 16] }) },
        { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [0.92, 0.96] }) },
        { rotate: progress.interpolate({ inputRange: [0, 1], outputRange: ['-1.5deg', '1.5deg'] }) },
      ];
      opacity = 1;
    } else {
      transform = [{ translateY: 38 }, { scale: 0.88 }, { rotate: '0deg' }];
      opacity = 0;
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
          { width: cardWidth, zIndex: count - layer, opacity },
          { transform },
        ]}
      >
        {isFront ? (
          /* Front card: natural height, unclipped painted face. */
          <View
            collapsable={false}
            onLayout={(event) => handleCardLayout(key, event.nativeEvent.layout.height)}
            style={styles.cardContent}
          >
            {renderCard(item, index)}
          </View>
        ) : (
          /* Back layers: clipped to the current front height so taller hidden content can
             never peek below the front card; inner content still lays out full for measuring. */
          <Animated.View style={[styles.backFace, { height: stageHeight }]}>
            <View
              collapsable={false}
              onLayout={(event) => handleCardLayout(key, event.nativeEvent.layout.height)}
              style={styles.cardContentBack}
            >
              {renderCard(item, index)}
            </View>
            {/* Painted card back: hides back-layer content. Layer 1 (next) fades with drag
                progress so its face is revealed as it scales to front; layer 2 (last swiped)
                keeps an opaque card back; hidden layers need no cover. */}
            {layer < 3 ? (
              <Animated.View
                pointerEvents="none"
                style={[
                  styles.backCover,
                  layer === 1
                    ? { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }
                    : null,
                ]}
              >
                <View style={styles.backCoverInner} />
                <View style={styles.backMedallion}>
                  <Star4 size={15} color={colors.butter} stroke={colors.ink} strokeWidth={1.4} />
                </View>
              </Animated.View>
            ) : null}
          </Animated.View>
        )}
      </Animated.View>
    );
  });

  return (
    <View testID={testID} style={[styles.root, style]}>
      <Animated.View style={[styles.stage, { height: stageHeight }]}>
        {/* Extra pile edge behind the last layer (also visible on a single-card deck). */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.backingCard,
            {
              width: cardWidth,
              height: stageHeight,
              transform: [{ translateY: 46 }, { scale: 0.88 }, { rotate: '1.2deg' }],
            },
          ]}
        />
        {cards}
      </Animated.View>
      {count > 1 ? (
        <View style={styles.beadsRow}>
          {data.map((item, index) => {
            const active = index === activeIndex;
            const key = keyExtractor(item, index);
            return (
              <Pressable
                key={key}
                testID={beadTestIDPrefix ? `${beadTestIDPrefix}-${index}` : undefined}
                accessibilityRole="button"
                accessibilityLabel={`Card ${index + 1} of ${count}`}
                accessibilityState={{ selected: active }}
                onPress={() => jumpTo(index)}
                hitSlop={6}
                style={styles.beadHit}
              >
                <View style={[styles.bead, active && styles.beadActive]} />
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { marginHorizontal: -PAGE_GUTTER, overflow: 'visible' },
  stage: { position: 'relative', width: '100%' },
  card: { position: 'absolute', left: PAGE_GUTTER, top: 0 },
  cardContent: { alignSelf: 'stretch' },
  cardContentBack: { position: 'absolute', top: 0, left: 0, right: 0 },
  backFace: {
    width: '100%',
    overflow: 'hidden',
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.ink,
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
  backingCard: {
    position: 'absolute',
    left: PAGE_GUTTER,
    top: 0,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
  beadsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 36,
  },
  beadHit: {
    paddingHorizontal: 2,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bead: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  beadActive: {
    width: 18,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.butter,
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
});
