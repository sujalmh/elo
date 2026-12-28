import React, { useEffect, useId, useState } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import { colors, fonts, shadows } from '@/theme/tokens';
import { DUR, EASE_OUT } from '@/theme/motion';
import { MicIcon } from '@/components/icons';
import { OllieStamp } from '@/components/painted/Ollie';
import { PulseRings, useReducedMotion } from '@/components/painted/Motion';

/**
 * Inviting Ollie assistant entry pill (Today hero): painted radial-gradient owl orb with a
 * living breathing halo + slowly breathing orb, a soft glow behind the pill, spring press and
 * a mic badge that lights up while Ollie is listening/speaking/reading a proof.
 */
export function OllieAssistantPill({
  tone,
  onPress,
  pulsing = false,
  testID = 'today-ollie-tone',
  accessibilityLabel,
}: {
  tone: string;
  onPress: () => void;
  pulsing?: boolean;
  testID?: string;
  accessibilityLabel?: string;
}) {
  const reduced = useReducedMotion();
  const rawId = useId();
  const gradId = `olliePill${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [scale] = useState(() => new Animated.Value(1));
  const [breath] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) {
      breath.setValue(0);
      return undefined;
    }
    const half = pulsing ? 760 : 1700;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breath, {
          toValue: 1,
          duration: half,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(breath, {
          toValue: 0,
          duration: half,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [reduced, pulsing, breath]);

  const pressTo = (value: number) => {
    if (reduced) return;
    Animated.timing(scale, {
      toValue: value,
      duration: value < 1 ? DUR.press : 140,
      easing: EASE_OUT,
      useNativeDriver: true,
    }).start();
  };

  const glowOpacity = breath.interpolate({
    inputRange: [0, 1],
    outputRange: pulsing ? [0.42, 0.86] : [0.22, 0.6],
  });
  const glowScale = breath.interpolate({
    inputRange: [0, 1],
    outputRange: pulsing ? [1.01, 1.11] : [0.98, 1.1],
  });
  const orbScale = breath.interpolate({
    inputRange: [0, 1],
    outputRange: pulsing ? [0.96, 1.12] : [0.93, 1.1],
  });
  const orbSize = 26;
  const owlSize = 15;

  return (
    <Animated.View style={[styles.wrap, { transform: [{ scale }] }]}>
      <Animated.View
        pointerEvents="none"
        style={[
          styles.glow,
          {
            opacity: reduced ? 0.32 : glowOpacity,
            transform: reduced ? [] : [{ scale: glowScale }],
          },
        ]}
      />
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? `${tone} Talk to Ollie`}
        onPress={onPress}
        onPressIn={() => pressTo(0.95)}
        onPressOut={() => pressTo(1)}
        hitSlop={10}
        style={styles.pill}
      >
        <View style={styles.orbWrap}>
          {pulsing && !reduced ? (
            <View style={styles.orbRings} pointerEvents="none">
              <PulseRings active size={42} color={colors.marigoldLight} />
            </View>
          ) : null}
          <Animated.View
            style={[
              styles.orb,
              {
                width: orbSize,
                height: orbSize,
                borderRadius: orbSize / 2,
                transform: reduced ? [] : [{ scale: orbScale }],
              },
            ]}
          >
            <Svg width={orbSize} height={orbSize} style={StyleSheet.absoluteFill}>
              <Defs>
                <RadialGradient id={gradId} cx="34%" cy="28%" r="84%">
                  <Stop offset="0" stopColor={colors.butterSoft} />
                  <Stop offset="0.5" stopColor={colors.butter} />
                  <Stop offset="1" stopColor={colors.marigoldLight} />
                </RadialGradient>
              </Defs>
              <Circle cx={orbSize / 2} cy={orbSize / 2} r={orbSize / 2 - 1.2} fill={`url(#${gradId})`} />
            </Svg>
            <View style={[styles.orbOwl, { width: owlSize, height: owlSize }]}>
              <OllieStamp size={owlSize} />
            </View>
          </Animated.View>
        </View>
        <Text style={styles.toneText} numberOfLines={1}>
          {tone}
        </Text>
        <View style={[styles.micBadge, pulsing && styles.micBadgeLive]}>
          <MicIcon size={10} color={pulsing ? colors.ink : colors.cream} />
        </View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'flex-start', maxWidth: '100%', marginBottom: 2 },
  glow: {
    position: 'absolute',
    left: 1,
    right: 1,
    top: 1,
    bottom: 1,
    borderRadius: 999,
    backgroundColor: colors.marigoldLight,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    maxWidth: '100%',
    paddingLeft: 5,
    paddingRight: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 999,
    backgroundColor: colors.cream,
    ...shadows.cardSmall,
  },
  orbWrap: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  orbRings: { position: 'absolute', left: -8, top: -8, width: 42, height: 42 },
  orb: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: colors.ink,
  },
  orbOwl: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 8 },
  toneText: {
    flexShrink: 1,
    fontFamily: fonts.bold,
    fontSize: 11.5,
    color: colors.ink,
    letterSpacing: 0.1,
  },
  micBadge: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBadgeLive: { backgroundColor: colors.butter, borderColor: colors.ink },
});
