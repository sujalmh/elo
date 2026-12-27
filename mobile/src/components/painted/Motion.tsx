import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type AccessibilityState,
  type GestureResponderEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

/**
 * Painted League motion kit — built on React Native's Animated API (no extra dependencies).
 * Rules from design/ui-plan.md §8: motion only on entry, taps, score arrival and Vouch; no
 * infinite decorative loops; springs overshoot gently; everything collapses to a static
 * render when the system's Reduce Motion setting is on.
 */

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (mounted) setReduced(value);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => setReduced(value));
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return reduced;
}

/* ------------------------------------------------------------------ */
/* Entry: fade-up and spring pop                                        */
/* ------------------------------------------------------------------ */

export function Reveal({
  children,
  delay = 0,
  y = 16,
  duration = 420,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  y?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.timing(progress, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [reduced, delay, duration, progress]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: reduced ? 1 : progress,
          transform: reduced ? [] : [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [y, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

export function PopIn({
  children,
  delay = 0,
  from = 0.72,
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  from?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(from));
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      scale.setValue(1);
      opacity.setValue(1);
      return;
    }
    const anim = Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 180, delay, useNativeDriver: true }),
      Animated.spring(scale, {
        toValue: 1,
        delay,
        friction: 5.5,
        tension: 90,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reduced, delay, from, scale, opacity]);
  return <Animated.View style={[style, { opacity, transform: [{ scale }] }]}>{children}</Animated.View>;
}

/**
 * Stamp thump: presses down from oversized & tilted to its resting tilt with a small
 * overshoot — used for wax seals, sunburst stickers and big numbers arriving on a card.
 */
export function StampIn({
  children,
  delay = 120,
  fromScale = 1.6,
  restRotate = '-8deg',
  fromRotate = '-22deg',
  style,
}: {
  children: React.ReactNode;
  delay?: number;
  fromScale?: number;
  restRotate?: string;
  fromRotate?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      progress.setValue(1);
      return;
    }
    const anim = Animated.sequence([
      Animated.delay(delay),
      Animated.timing(progress, {
        toValue: 0.72,
        duration: 150,
        easing: Easing.in(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.spring(progress, {
        toValue: 1,
        friction: 4.5,
        tension: 120,
        useNativeDriver: true,
      }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reduced, delay, progress]);
  const scale = progress.interpolate({ inputRange: [0, 0.72, 1], outputRange: [fromScale, 0.92, 1] });
  const rotate = progress.interpolate({
    inputRange: [0, 0.72, 1],
    outputRange: [fromRotate, restRotate, restRotate],
  });
  const opacity = progress.interpolate({ inputRange: [0, 0.25, 1], outputRange: [0, 1, 1] });
  if (reduced) {
    return <View style={[{ transform: [{ rotate: restRotate }] }, style]}>{children}</View>;
  }
  return (
    <Animated.View style={[style, { opacity, transform: [{ scale }, { rotate }] }]}>{children}</Animated.View>
  );
}

/* ------------------------------------------------------------------ */
/* Count-up number                                                      */
/* ------------------------------------------------------------------ */

export function CountUp({
  value,
  decimals = 1,
  duration = 900,
  delay = 160,
  prefix = '',
  suffix = '',
  style,
}: {
  value: number;
  decimals?: number;
  duration?: number;
  delay?: number;
  prefix?: string;
  suffix?: string;
  style?: StyleProp<TextStyle>;
}) {
  const reduced = useReducedMotion();
  const [anim] = useState(() => new Animated.Value(0));
  const current = useRef(0);
  const [display, setDisplay] = useState(0);
  useEffect(() => {
    if (reduced) {
      current.current = value;
      return;
    }
    const start = current.current;
    anim.setValue(0);
    const id = anim.addListener(({ value: t }) => {
      const next = start + (value - start) * t;
      current.current = next;
      setDisplay(next);
    });
    const run = Animated.timing(anim, {
      toValue: 1,
      duration,
      delay,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: false,
    });
    run.start(({ finished }) => {
      if (finished) {
        current.current = value;
        setDisplay(value);
      }
    });
    return () => {
      anim.removeListener(id);
      run.stop();
    };
  }, [value, duration, delay, reduced, anim]);
  const shown = reduced ? value : display;
  return (
    <Text style={style} allowFontScaling={false}>
      {prefix}
      {shown.toFixed(decimals)}
      {suffix}
    </Text>
  );
}

/* ------------------------------------------------------------------ */
/* Press bounce                                                         */
/* ------------------------------------------------------------------ */

export function PressBounce({
  children,
  style,
  onPress,
  onLongPress,
  disabled = false,
  scaleTo = 0.96,
  accessibilityRole = 'button',
  accessibilityLabel,
  accessibilityState,
  testID,
  hitSlop,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: (event: GestureResponderEvent) => void;
  onLongPress?: (event: GestureResponderEvent) => void;
  disabled?: boolean;
  scaleTo?: number;
  accessibilityRole?: 'button' | 'link' | 'none';
  accessibilityLabel?: string;
  accessibilityState?: AccessibilityState;
  testID?: string;
  hitSlop?: number;
}) {
  const reduced = useReducedMotion();
  const [scale] = useState(() => new Animated.Value(1));
  const to = (value: number) => {
    if (reduced) return;
    Animated.spring(scale, {
      toValue: value,
      useNativeDriver: true,
      speed: 38,
      bounciness: 5,
    }).start();
  };
  return (
    <Pressable
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => to(scaleTo)}
      onPressOut={() => to(1)}
      hitSlop={hitSlop}
    >
      <Animated.View style={[style, { transform: [{ scale }] }]}>{children}</Animated.View>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Waveform bars                                                        */
/* ------------------------------------------------------------------ */

function pseudo(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Painted waveform: static bars at rest; while `active`, bars breathe via three shared
 * looped values (native-driver scaleY) to feel like a live recording.
 */
export function WaveBars({
  active = false,
  bars = 24,
  height = 44,
  barWidth = 4,
  gap = 4,
  color = '#1B1A2F',
  activeColor,
  progress,
  seed = 3,
}: {
  active?: boolean;
  bars?: number;
  height?: number;
  barWidth?: number;
  gap?: number;
  color?: string;
  activeColor?: string;
  /** 0..1 fraction played; bars before the cursor use activeColor. */
  progress?: number;
  seed?: number;
}) {
  const reduced = useReducedMotion();
  const [loops] = useState(() => [new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)]);
  useEffect(() => {
    if (!active || reduced) {
      loops.forEach((l) => l.setValue(0));
      return;
    }
    const anims = loops.map((value, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 90),
          Animated.timing(value, { toValue: 1, duration: 360 + i * 70, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(value, { toValue: 0, duration: 360 + i * 70, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        ]),
      ),
    );
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, [active, reduced, loops]);

  const items = useMemo(
    () =>
      Array.from({ length: bars }).map((_, i) => {
        const p = pseudo(seed + i * 1.7);
        const centerBias = 1 - Math.abs(i - (bars - 1) / 2) / ((bars - 1) / 2); // edges shorter
        const h = Math.max(6, Math.round(height * (0.22 + 0.62 * p * (0.55 + 0.45 * centerBias))));
        return { h, phase: i % 3 };
      }),
    [bars, height, seed],
  );

  return (
    <View style={[styles.waveRow, { height, gap }]}>
      {items.map((item, i) => {
        const played = progress !== undefined && i / bars <= progress;
        const fill = played ? activeColor ?? color : color;
        if (!active || reduced) {
          return (
            <View
              key={i}
              style={{ width: barWidth, height: item.h, borderRadius: barWidth / 2, backgroundColor: fill, opacity: active ? 1 : 0.9 }}
            />
          );
        }
        const loop = loops[item.phase];
        const scaleY = loop.interpolate({ inputRange: [0, 1], outputRange: [0.45 + (i % 4) * 0.1, 1.15] });
        return (
          <Animated.View
            key={i}
            style={{
              width: barWidth,
              height: item.h,
              borderRadius: barWidth / 2,
              backgroundColor: fill,
              transform: [{ scaleY }],
            }}
          />
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Pulse ring (recording halo)                                          */
/* ------------------------------------------------------------------ */

export function PulseRings({
  active = false,
  size = 132,
  color = '#FBF1DE',
}: {
  active?: boolean;
  size?: number;
  color?: string;
}) {
  const reduced = useReducedMotion();
  const [rings] = useState(() => [new Animated.Value(0), new Animated.Value(0)]);
  useEffect(() => {
    if (!active || reduced) {
      rings.forEach((r) => r.setValue(0));
      return;
    }
    const anims = rings.map((value, i) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(i * 620),
          Animated.timing(value, { toValue: 1, duration: 1300, easing: Easing.out(Easing.quad), useNativeDriver: true }),
          Animated.timing(value, { toValue: 0, duration: 0, useNativeDriver: true }),
        ]),
      ),
    );
    anims.forEach((a) => a.start());
    return () => anims.forEach((a) => a.stop());
  }, [active, reduced, rings]);
  if (!active || reduced) return null;
  return (
    <View pointerEvents="none" style={[styles.pulseWrap, { width: size, height: size }]}>
      {rings.map((value, i) => (
        <Animated.View
          key={i}
          style={[
            styles.pulseRing,
            {
              width: size,
              height: size,
              borderRadius: size / 2,
              borderColor: color,
              opacity: value.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.55, 0.45, 0] }),
              transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [1, 1.42] }) }],
            },
          ]}
        />
      ))}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* One-shot celebration burst                                           */
/* ------------------------------------------------------------------ */

const CONFETTI_COLORS = ['#FFC64B', '#E4472B', '#1E7A52', '#FBF1DE', '#F6A723'];

/**
 * One-shot paper confetti burst around a point. Increment `trigger` to fire again.
 * Purely decorative; skipped with Reduce Motion.
 */
export function ConfettiBurst({
  trigger,
  count = 12,
  spread = 128,
  size = 8,
}: {
  trigger: number;
  count?: number;
  spread?: number;
  size?: number;
}) {
  const reduced = useReducedMotion();
  const [anim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (trigger <= 0 || reduced) return undefined;
    anim.setValue(0);
    const run = Animated.timing(anim, {
      toValue: 1,
      duration: 950,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    });
    run.start();
    return () => run.stop();
  }, [trigger, reduced, anim]);

  const pieces = useMemo(
    () =>
      Array.from({ length: count }).map((_, i) => {
        const angle = (i / count) * Math.PI * 2 + (i % 2 ? 0.22 : -0.14);
        const dist = spread * (0.62 + pseudo(i + 7) * 0.5);
        return {
          dx: Math.cos(angle) * dist,
          dy: Math.sin(angle) * dist - 18,
          rot: (i % 2 ? 1 : -1) * (140 + (i % 3) * 90),
          color: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          round: i % 3 === 0,
          pieceSize: size * (0.7 + (i % 3) * 0.28),
        };
      }),
    [count, spread, size],
  );

  if (trigger <= 0 || reduced) return null;
  return (
    <View pointerEvents="none" style={styles.confettiWrap}>
      {pieces.map((p, i) => {
        const local = anim;
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              width: p.pieceSize,
              height: p.round ? p.pieceSize : p.pieceSize * 1.7,
              borderRadius: p.round ? p.pieceSize / 2 : 1.5,
              backgroundColor: p.color,
              opacity: anim.interpolate({ inputRange: [0, 0.08, 0.72, 1], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' }),
              transform: [
                { translateX: local.interpolate({ inputRange: [0, 1], outputRange: [0, p.dx] }) },
                {
                  translateY: local.interpolate({
                    inputRange: [0, 0.55, 1],
                    outputRange: [0, p.dy, p.dy + 46],
                  }),
                },
                { rotate: local.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${p.rot}deg`] }) },
                { scale: anim.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0.4, 1.05, 0.7], extrapolate: 'clamp' }) },
              ],
            }}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  waveRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  pulseWrap: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  pulseRing: { position: 'absolute', borderWidth: 2.5 },
  confettiWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
