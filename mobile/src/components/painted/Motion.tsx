import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
  type AccessibilityState,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { useFocusEffect } from 'expo-router';
import { DUR, EASE_OUT } from '@/theme/motion';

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
  y = 12,
  duration = 300,
  style,
  onLayout,
}: {
  children: React.ReactNode;
  delay?: number;
  y?: number;
  duration?: number;
  style?: StyleProp<ViewStyle>;
  /** Optional layout callback (e.g. to record a chat bubble's y position in the thread). */
  onLayout?: (event: LayoutChangeEvent) => void;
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
      easing: EASE_OUT,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [reduced, delay, duration, progress]);
  return (
    <Animated.View
      onLayout={onLayout}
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
  from = 0.94,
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
      Animated.timing(opacity, { toValue: 1, duration: DUR.state, delay, easing: EASE_OUT, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 220, delay, easing: EASE_OUT, useNativeDriver: true }),
    ]);
    anim.start();
    return () => anim.stop();
  }, [reduced, delay, from, scale, opacity]);
  return <Animated.View style={[style, { opacity, transform: [{ scale }] }]}>{children}</Animated.View>;
}

/**
 * Gentle opacity pulse for skeleton placeholders (skill detail on push, calling settings,
 * focused-idea loading). Collapses to a calm static opacity with Reduce Motion.
 */
export function SkeletonPulse({
  children,
  style,
  testID,
  delay = 0,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  /** Optional startup delay (ms) so sibling skeleton regions shimmer slightly out of phase. */
  delay?: number;
}) {
  const reduced = useReducedMotion();
  const [opacity] = useState(() => new Animated.Value(0.62));
  useEffect(() => {
    if (reduced) {
      opacity.setValue(0.72);
      return undefined;
    }
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.96, duration: 640, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.5, duration: 640, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    const run = delay > 0 ? Animated.sequence([Animated.delay(delay), pulse]) : pulse;
    run.start();
    return () => run.stop();
  }, [reduced, opacity, delay]);
  return (
    <Animated.View testID={testID} style={[style, { opacity }]}>
      {children}
    </Animated.View>
  );
}

/**
 * Per-tab content entrance: whenever a tab gains focus its content glides up + fades in,
 * layered under the navigator's scene shift so tab switches read as fluid movement (not a
 * hard cut). Driven by useFocusEffect (React Navigation focus events), which reliably fires
 * for every tab scene inside expo-router/js-tabs. Keeps the outgoing screen static during the
 * scene transition and collapses to static under Reduce Motion.
 */
export function TabFocusFade({
  children,
  style,
  distance = 10,
  duration = DUR.enter,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  distance?: number;
  duration?: number;
}) {
  const reduced = useReducedMotion();
  const [progress] = useState(() => new Animated.Value(0));
  useFocusEffect(
    useCallback(() => {
      if (reduced) {
        progress.setValue(1);
        return undefined;
      }
      progress.setValue(0);
      const anim = Animated.timing(progress, {
        toValue: 1,
        duration,
        easing: EASE_OUT,
        useNativeDriver: true,
      });
      anim.start();
      return () => anim.stop();
    }, [reduced, progress, duration]),
  );
  if (reduced) {
    return <View style={style}>{children}</View>;
  }
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: progress,
          transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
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
        easing: EASE_OUT,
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
  /* Only re-render when the rounded readout actually changes (skips per-frame setState churn). */
  const lastShownRef = useRef((0).toFixed(decimals));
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
      const text = next.toFixed(decimals);
      if (text !== lastShownRef.current) {
        lastShownRef.current = text;
        setDisplay(next);
      }
    });
    const run = Animated.timing(anim, {
      toValue: 1,
      duration,
      delay,
      easing: EASE_OUT,
      useNativeDriver: false,
    });
    run.start(({ finished }) => {
      if (finished) {
        current.current = value;
        const text = value.toFixed(decimals);
        if (text !== lastShownRef.current) lastShownRef.current = text;
        setDisplay(value);
      }
    });
    return () => {
      anim.removeListener(id);
      run.stop();
    };
  }, [value, duration, delay, reduced, anim, decimals]);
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
  scaleTo = 0.97,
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
  const animate = useCallback(
    (toValue: number, duration: number) => {
      if (reduced) return;
      Animated.timing(scale, { toValue, duration, easing: EASE_OUT, useNativeDriver: true }).start();
    },
    [reduced, scale],
  );
  return (
    <Pressable
      testID={testID}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityState={accessibilityState}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressIn={() => animate(scaleTo, DUR.press)}
      onPressOut={() => animate(1, 140)}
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
/* Fluid bars — live mic meter or organic voice wave                    */
/* ------------------------------------------------------------------ */

/**
 * Fluid waveform bars — always alive while `active`.
 * - An organic multi-phase wave loop runs the whole time the bars are active (so a silent
 *   microphone / iOS simulator never freezes the waveform into flat dashes).
 * - `level` 0..1 (from expo-audio metering) is layered ON TOP as a per-bar amplitude boost,
 *   so speaking visibly drives the bars higher while near-silence keeps the organic motion.
 * - `level == null` (Bulbul speech / transcribing) simply uses the organic wave.
 * - inactive or Reduce Motion: calm static bars.
 */
export function FluidBars({
  active = false,
  level = null,
  bars = 20,
  height = 30,
  barWidth = 3,
  gap = 3,
  color = '#1B1A2F',
  activeColor,
  seed = 5,
}: {
  active?: boolean;
  level?: number | null;
  bars?: number;
  height?: number;
  barWidth?: number;
  gap?: number;
  color?: string;
  activeColor?: string;
  seed?: number;
}) {
  const reduced = useReducedMotion();
  const boosts = useMemo(() => Array.from({ length: bars }, () => new Animated.Value(0)), [bars]);
  const [loops] = useState(() => [
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
    new Animated.Value(0),
  ]);

  const items = useMemo(
    () =>
      Array.from({ length: bars }).map((_, i) => {
        const p = pseudo(seed + i * 1.37);
        const p2 = pseudo(seed * 2.1 + i * 2.61);
        const centerBias = bars > 1 ? 1 - Math.abs(i - (bars - 1) / 2) / ((bars - 1) / 2) : 1;
        const shape = 0.34 + 0.66 * centerBias;
        return {
          h: Math.max(4, Math.round(height * shape * (0.72 + 0.28 * p2))),
          shape,
          p,
          p2,
          loop: i % 4,
        };
      }),
    [bars, height, seed],
  );

  // Organic wave loop: runs for as long as the bars are active, meter or no meter.
  useEffect(() => {
    if (!active || reduced) {
      return undefined;
    }
    const anims = loops.map((value, i) => {
      const up = 420 + i * 90;
      const down = 520 + (3 - i) * 80;
      return Animated.loop(
        Animated.sequence([
          Animated.delay(i * 100),
          Animated.timing(value, { toValue: 1, duration: up, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
          Animated.timing(value, { toValue: 0, duration: down, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        ]),
      );
    });
    anims.forEach((a) => a.start());
    return () => {
      anims.forEach((a) => a.stop());
      loops.forEach((value) => value.setValue(0));
    };
  }, [active, reduced, loops]);

  // Live meter boost layered on the organic wave (near-silence contributes nothing).
  useEffect(() => {
    if (!active || reduced) return undefined;
    const clamped = level == null ? 0 : Math.max(0, Math.min(1, level));
    const lively = clamped < 0.06 ? 0 : clamped;
    const anims = boosts
      .map((value, i) => {
        const item = items[i];
        if (!item) return null;
        const wobble = 0.72 + 0.42 * pseudo(seed + i * 3.1 + clamped * 9.2);
        const target = Math.min(0.3, lively * (0.2 + 0.52 * item.shape) * wobble);
        return Animated.timing(value, {
          toValue: target,
          duration: 120 + (i % 4) * 30,
          easing: EASE_OUT,
          useNativeDriver: true,
        });
      })
      .filter((anim): anim is Animated.CompositeAnimation => Boolean(anim));
    Animated.parallel(anims).start();
    return () => {
      anims.forEach((anim) => anim.stop());
    };
  }, [active, reduced, level, boosts, items, seed]);

  // Quiet/reset boosts when inactive or reduced.
  useEffect(() => {
    if (active && !reduced) return;
    boosts.forEach((value) => {
      value.stopAnimation();
      value.setValue(0);
    });
  }, [active, reduced, boosts]);

  const moving = active && !reduced;
  const fill = active && activeColor ? activeColor : color;

  return (
    <View style={[styles.fluidRow, { height, gap }]} testID="fluid-bars">
      {items.map((item, i) => {
        if (moving) {
          const organic = loops[item.loop].interpolate({
            inputRange: [0, 1],
            outputRange: [0.18 + item.p2 * 0.12, 0.62 + item.p * 0.26],
          });
          const scaleY = Animated.add(organic, boosts[i]);
          return (
            <Animated.View
              key={i}
              style={{
                width: barWidth,
                height: item.h,
                borderRadius: barWidth / 2,
                backgroundColor: i % 5 === 0 ? activeColor ?? color : fill,
                opacity: 0.92,
                transform: [{ scaleY }],
              }}
            />
          );
        }
        return (
          <View
            key={i}
            style={{
              width: barWidth,
              height: Math.max(3, Math.round(item.h * (active ? 0.78 : 0.5))),
              borderRadius: barWidth / 2,
              backgroundColor: fill,
              opacity: active ? 0.9 : 0.42,
            }}
          />
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Thinking orbit                                                       */
/* ------------------------------------------------------------------ */

/** Orbit of painted dots around a breathing centre — used while Ollie is thinking. */
export function ThinkingOrbit({
  size = 24,
  color = '#E4472B',
  accent = '#F6A723',
  style,
}: {
  size?: number;
  color?: string;
  accent?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [spin] = useState(() => new Animated.Value(0));
  const [pulse] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) {
      spin.setValue(0);
      pulse.setValue(0);
      return undefined;
    }
    const a = Animated.loop(
      Animated.timing(spin, { toValue: 1, duration: 1200, easing: Easing.linear, useNativeDriver: true }),
    );
    const b = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 520, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    a.start();
    b.start();
    return () => {
      a.stop();
      b.stop();
    };
  }, [reduced, spin, pulse]);

  const r = size / 2 - 3;
  const dotSize = Math.max(3.5, size * 0.18);
  const dots = [0, 120, 240].map((deg, i) => {
    const rad = (deg * Math.PI) / 180;
    return {
      key: deg,
      x: size / 2 + Math.cos(rad) * r - dotSize / 2,
      y: size / 2 + Math.sin(rad) * r - dotSize / 2,
      bg: i === 0 ? color : i === 1 ? accent : '#1E2A78',
    };
  });
  if (reduced) {
    return (
      <View style={[{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }, style]}>
        <View style={{ width: size * 0.36, height: size * 0.36, borderRadius: size * 0.18, backgroundColor: accent, borderWidth: 1.5, borderColor: '#1B1A2F' }} />
      </View>
    );
  }
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const centerScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.78, 1.14] });
  const centerOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.62, 1] });
  return (
    <View style={[{ width: size, height: size }, style]}>
      <Animated.View
        style={{
          position: 'absolute',
          left: size / 2 - size * 0.17,
          top: size / 2 - size * 0.17,
          width: size * 0.34,
          height: size * 0.34,
          borderRadius: size * 0.17,
          backgroundColor: accent,
          borderWidth: 1.6,
          borderColor: '#1B1A2F',
          opacity: centerOpacity,
          transform: [{ scale: centerScale }],
        }}
      />
      <Animated.View style={[StyleSheet.absoluteFill, { transform: [{ rotate }] }]}>
        {dots.map((dot) => (
          <View
            key={dot.key}
            style={{
              position: 'absolute',
              left: dot.x,
              top: dot.y,
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              backgroundColor: dot.bg,
              borderWidth: 1,
              borderColor: '#1B1A2F',
            }}
          />
        ))}
      </Animated.View>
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
      easing: EASE_OUT,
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
  fluidRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  pulseWrap: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  pulseRing: { position: 'absolute', borderWidth: 2.5 },
  confettiWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
