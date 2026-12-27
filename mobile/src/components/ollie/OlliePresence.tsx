import React, { useEffect, useId, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { colors, fonts, shadows } from '@/theme/tokens';
import { OllieListener } from '@/components/painted/Ollie';
import { FluidBars, PulseRings, ThinkingOrbit, useReducedMotion } from '@/components/painted/Motion';

export type OllieState = 'idle' | 'listening' | 'thinking' | 'speaking';

const STATE_LABELS: Record<OllieState, string> = {
  idle: 'Ollie is here',
  listening: 'Ollie is listening…',
  thinking: 'Ollie is thinking…',
  speaking: 'Ollie is speaking…',
};

export function ollieStateLabel(state: OllieState): string {
  return STATE_LABELS[state];
}

/**
 * Living painted Ollie presence used across the app (chat sheet, onboarding):
 * - a painted radial-gradient butter→marigold orb that breathes even at rest;
 * - pulse rings while listening / speaking, an orbiting trio of dots while thinking;
 * - the owl plate gently swells with the real microphone level while the learner speaks;
 * - the tone row carries a fluid live waveform (meter-driven when recording, organic for
 *   Bulbul speech / transcribing) or the orbit dots while thinking.
 * Respects Reduce Motion (static plate + label, no loops).
 */
export function OlliePresence({
  state,
  size = 104,
  label,
  caption,
  dark = false,
  level = null,
  testID = 'ollie-presence',
}: {
  state: OllieState;
  size?: number;
  /** Override the tone label (defaults to "Ollie is listening…" etc.). */
  label?: string;
  /** Optional second line, e.g. the skill context. */
  caption?: string;
  dark?: boolean;
  /** Live microphone level 0..1 while the learner is recording (null when unavailable). */
  level?: number | null;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const rawId = useId();
  const gradId = `olliePresence${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const tone = label ?? STATE_LABELS[state];
  const activeRing = state === 'listening' || state === 'speaking';
  const ringSize = size + 52;
  const orbSize = size + 16;

  const [breath] = useState(() => new Animated.Value(0));
  const [micScale] = useState(() => new Animated.Value(1));
  const [dotPulse] = useState(() => new Animated.Value(0));

  // Gentle breathing loop (calmer at rest, livelier while thinking/speaking).
  useEffect(() => {
    if (reduced) {
      breath.setValue(0);
      return undefined;
    }
    const duration =
      state === 'idle' ? 2600 : state === 'thinking' ? 900 : state === 'speaking' ? 740 : 1150;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: 1,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(breath, {
          toValue: 0,
          duration,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, state, breath]);

  // Small status-dot heartbeat.
  useEffect(() => {
    if (reduced) {
      dotPulse.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(dotPulse, { toValue: 1, duration: 620, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(dotPulse, { toValue: 0, duration: 620, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, dotPulse]);

  // While listening with a live meter, the owl plate gently swells with the learner's voice.
  useEffect(() => {
    if (reduced) {
      micScale.setValue(1);
      return;
    }
    if (state === 'listening' && level != null) {
      Animated.timing(micScale, {
        toValue: 1 + Math.max(0, Math.min(1, level)) * 0.085,
        duration: 140,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start();
      return;
    }
    micScale.setValue(1);
  }, [reduced, state, level, micScale]);

  const haloScale = breath.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1.08] });
  const haloOpacity = breath.interpolate({
    inputRange: [0, 1],
    outputRange: state === 'idle' ? [0.32, 0.58] : [0.42, 0.82],
  });
  const plateBreath = breath.interpolate({
    inputRange: [0, 1],
    outputRange: state === 'idle' ? [1, 1.028] : state === 'thinking' ? [0.985, 1.03] : [1, 1.045],
  });
  const plateScale = Animated.multiply(plateBreath, micScale);
  const dotScale = dotPulse.interpolate({ inputRange: [0, 1], outputRange: [0.82, 1.25] });
  const dotOpacity = dotPulse.interpolate({ inputRange: [0, 1], outputRange: [0.55, 1] });
  const haloColor =
    state === 'listening' ? colors.vermilionSoft : state === 'thinking' ? colors.marigoldSoft : colors.marigoldLight;

  return (
    <View style={styles.wrap} testID={testID} accessibilityLabel={`${tone}${caption ? `. ${caption}` : ''}`}>
      <View style={[styles.stage, { width: ringSize, height: ringSize }]}>
        {/* Living painted halo */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.halo,
            {
              width: ringSize - 4,
              height: ringSize - 4,
              borderRadius: (ringSize - 4) / 2,
              backgroundColor: dark ? 'rgba(255,198,75,0.34)' : haloColor,
              opacity: reduced ? 0.55 : haloOpacity,
              transform: reduced ? [] : [{ scale: haloScale }],
            },
          ]}
        />
        {activeRing ? (
          <View style={styles.rings} pointerEvents="none">
            <PulseRings
              active
              size={ringSize}
              color={state === 'listening' ? colors.vermilion : colors.marigold}
            />
          </View>
        ) : null}
        {state === 'thinking' && !reduced ? (
          <View style={styles.orbitWrap} pointerEvents="none">
            <ThinkingOrbit size={ringSize - 4} />
          </View>
        ) : null}
        <Animated.View
          style={[
            styles.orbFrame,
            {
              width: orbSize,
              height: orbSize,
              borderRadius: orbSize / 2,
              transform: reduced ? [] : [{ scale: plateScale }],
            },
          ]}
        >
          <Svg width={orbSize} height={orbSize} style={StyleSheet.absoluteFill}>
            <Defs>
              <RadialGradient id={gradId} cx="34%" cy="28%" r="82%">
                <Stop offset="0" stopColor={colors.butterSoft} />
                <Stop offset="0.45" stopColor={colors.butter} />
                <Stop offset="1" stopColor={colors.marigoldLight} />
              </RadialGradient>
            </Defs>
            <Circle cx={orbSize / 2} cy={orbSize / 2} r={orbSize / 2 - 1.4} fill={`url(#${gradId})`} />
          </Svg>
          <View style={[styles.plate, { width: size, height: size, borderRadius: size / 2 }]}>
            <OllieListener size={size * 0.86} backdrop={false} />
          </View>
        </Animated.View>
      </View>

      <View style={styles.labelRow}>
        <Animated.View
          style={[
            styles.dot,
            { backgroundColor: state === 'idle' ? colors.leaf : state === 'thinking' ? colors.marigold : colors.vermilion },
            state !== 'idle' && !reduced ? { transform: [{ scale: dotScale }], opacity: dotOpacity } : null,
          ]}
        />
        <Text style={[styles.label, dark ? styles.labelDark : null]} numberOfLines={1}>
          {tone}
        </Text>
        {state === 'listening' ? (
          <FluidBars
            active
            level={level}
            bars={12}
            height={18}
            barWidth={2.5}
            gap={2}
            color={dark ? 'rgba(251,241,222,0.55)' : colors.inkMuted}
            activeColor={colors.vermilion}
          />
        ) : state === 'speaking' ? (
          <FluidBars
            active
            level={null}
            bars={12}
            height={18}
            barWidth={2.5}
            gap={2}
            color={dark ? 'rgba(251,241,222,0.55)' : colors.inkMuted}
            activeColor={colors.marigold}
          />
        ) : state === 'thinking' ? (
          <ThinkingOrbit size={18} />
        ) : null}
      </View>
      {caption ? (
        <Text style={[styles.caption, dark ? styles.captionDark : null]} numberOfLines={1}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * Compact horizontal Ollie presence for the chat footer once the conversation has started:
 * small breathing owl orb + live state label + waveform (listening/speaking) or orbit
 * (thinking). Stays pinned above the composer/keyboard while the thread scrolls.
 */
export function OlliePresenceBar({
  state,
  label,
  level = null,
  testID = 'ollie-presence-bar',
}: {
  state: OllieState;
  label?: string;
  level?: number | null;
  testID?: string;
}) {
  const reduced = useReducedMotion();
  const rawId = useId();
  const gradId = `olliePresenceBar${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const tone = label ?? STATE_LABELS[state];
  const [breath] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) {
      breath.setValue(0);
      return undefined;
    }
    const duration = state === 'idle' ? 2200 : state === 'thinking' ? 880 : state === 'speaking' ? 740 : 1000;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(breath, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, state, breath]);

  const haloColor =
    state === 'listening' ? colors.vermilionSoft : state === 'thinking' ? colors.marigoldSoft : colors.marigoldLight;
  const haloScale = breath.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.14] });
  const haloOpacity = breath.interpolate({
    inputRange: [0, 1],
    outputRange: state === 'idle' ? [0.4, 0.7] : [0.45, 0.9],
  });
  const orbScale = breath.interpolate({
    inputRange: [0, 1],
    outputRange: state === 'idle' ? [1, 1.03] : [0.97, 1.06],
  });

  return (
    <View style={styles.barRow} testID={testID} accessibilityLabel={tone}>
      <View style={styles.barOrbWrap}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.barHalo,
            {
              backgroundColor: haloColor,
              opacity: reduced ? 0.6 : haloOpacity,
              transform: reduced ? [] : [{ scale: haloScale }],
            },
          ]}
        />
        <Animated.View style={[styles.barOrbFrame, { transform: reduced ? [] : [{ scale: orbScale }] }]}>
          <Svg width={36} height={36} style={StyleSheet.absoluteFill}>
            <Defs>
              <RadialGradient id={gradId} cx="34%" cy="28%" r="82%">
                <Stop offset="0" stopColor={colors.butterSoft} />
                <Stop offset="0.45" stopColor={colors.butter} />
                <Stop offset="1" stopColor={colors.marigoldLight} />
              </RadialGradient>
            </Defs>
            <Circle cx={18} cy={18} r={16.6} fill={`url(#${gradId})`} />
          </Svg>
          <OllieListener size={27} backdrop={false} />
        </Animated.View>
      </View>
      <Text style={styles.barLabel} numberOfLines={1}>
        {tone}
      </Text>
      <View style={styles.barWave}>
        {state === 'listening' ? (
          <FluidBars
            active
            level={level}
            bars={12}
            height={23}
            barWidth={3.5}
            gap={2.5}
            color={colors.inkMuted}
            activeColor={colors.vermilion}
            seed={9}
          />
        ) : state === 'speaking' ? (
          <FluidBars
            active
            level={null}
            bars={12}
            height={23}
            barWidth={3.5}
            gap={2.5}
            color={colors.inkMuted}
            activeColor={colors.marigold}
            seed={13}
          />
        ) : state === 'thinking' ? (
          <ThinkingOrbit size={22} color={colors.vermilion} accent={colors.marigold} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  stage: { alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute' },
  rings: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  orbitWrap: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  orbFrame: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 2,
    borderColor: colors.white,
    ...shadows.card,
  },
  plate: { alignItems: 'center', justifyContent: 'center' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8, minHeight: 20 },
  dot: { width: 7, height: 7, borderRadius: 4, borderWidth: 1, borderColor: colors.hairline },
  label: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink, letterSpacing: 0.2 },
  labelDark: { color: colors.cream },
  caption: { fontFamily: fonts.medium, fontSize: 12, color: colors.inkSoft, marginTop: 2 },
  captionDark: { color: 'rgba(251,241,222,0.82)' },

  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, marginBottom: 6 },
  barOrbWrap: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  barHalo: { position: 'absolute', width: 40, height: 40, borderRadius: 20 },
  barOrbFrame: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: colors.butter,
  },
  barLabel: { flex: 1, fontFamily: fonts.bold, fontSize: 13, color: colors.ink, letterSpacing: 0.2 },
  barWave: { width: 76, alignItems: 'flex-end', justifyContent: 'center' },
});
