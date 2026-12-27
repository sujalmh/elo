import React, { useEffect, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, shadows } from '@/theme/tokens';
import { CheckIcon, CloseIcon } from '@/components/icons';
import { ThinkingOrbit, useReducedMotion } from '@/components/painted/Motion';
import type { OllieChatActionState } from '@/state/ollieChat';

/**
 * Action chip under an Ollie reply: shows the server action working (orbit spinner + drifting
 * progress bar), then springs into a Done state (leaf check pop + "Done" pill) once bootstrap
 * refresh completes. Errors settle straight into a vermilion failed state.
 */
export function OllieActionChip({ action }: { action: OllieChatActionState }) {
  const reduced = useReducedMotion();
  const done = action.state === 'done';
  const failed = done && action.error === true;
  const [check] = useState(() => new Animated.Value(done ? 1 : 0));
  const [shimmer] = useState(() => new Animated.Value(0));
  const [enter] = useState(() => new Animated.Value(reduced ? 1 : 0));

  useEffect(() => {
    if (reduced) {
      enter.setValue(1);
      return undefined;
    }
    const anim = Animated.spring(enter, {
      toValue: 1,
      useNativeDriver: true,
      friction: 7.5,
      tension: 90,
    });
    anim.start();
    return () => anim.stop();
  }, [reduced, enter]);

  useEffect(() => {
    if (!done) return undefined;
    if (reduced) {
      check.setValue(1);
      return undefined;
    }
    const anim = Animated.spring(check, {
      toValue: 1,
      useNativeDriver: true,
      friction: 4.5,
      tension: 130,
    });
    anim.start();
    return () => anim.stop();
  }, [done, reduced, check]);

  useEffect(() => {
    if (done || reduced) {
      shimmer.setValue(0);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmer, {
          toValue: 1,
          duration: 900,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(shimmer, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [done, reduced, shimmer]);

  const cardStyle = failed ? styles.cardError : done ? styles.cardDone : styles.cardWorking;
  const checkStyle = failed ? styles.checkError : styles.checkDone;
  const shimmerX = shimmer.interpolate({ inputRange: [0, 1], outputRange: [-58, 250] });
  const doneScale = check.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.4, 1.14, 1] });

  return (
    <Animated.View
      testID="ollie-action-chip"
      accessibilityLiveRegion="polite"
      style={[
        styles.card,
        cardStyle,
        reduced
          ? null
          : {
              opacity: enter,
              transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
            },
      ]}
    >
      <View style={styles.row}>
        {done ? (
          <Animated.View
            testID="ollie-action-done"
            style={[styles.iconWrap, checkStyle, reduced ? null : { transform: [{ scale: doneScale }] }]}
          >
            {failed ? (
              <CloseIcon size={15} color={colors.white} strokeWidth={3} />
            ) : (
              <CheckIcon size={16} color={colors.white} strokeWidth={3.2} />
            )}
          </Animated.View>
        ) : (
          <View style={styles.iconWrap}>
            <ThinkingOrbit size={24} color={colors.vermilion} accent={colors.marigold} />
          </View>
        )}
        <View style={styles.copy}>
          <Text style={styles.kicker}>
            {failed ? "OLLIE COULDN'T APPLY THAT" : done ? 'OLLIE APPLIED IT' : 'OLLIE IS APPLYING…'}
          </Text>
          <Text style={styles.detail} numberOfLines={3}>
            {action.detail}
          </Text>
        </View>
        {done && !failed ? (
          <Animated.View
            style={[
              styles.donePill,
              reduced ? null : { opacity: check, transform: [{ scale: doneScale }] },
            ]}
          >
            <Text style={styles.donePillText}>Done</Text>
          </Animated.View>
        ) : null}
      </View>
      {!done ? (
        <View style={styles.track} pointerEvents="none">
          {reduced ? (
            <View style={styles.trackFillReduced} />
          ) : (
            <Animated.View
              style={[styles.trackBlob, { transform: [{ translateX: shimmerX }] }]}
            />
          )}
        </View>
      ) : (
        <View style={[styles.track, styles.trackDone, failed && styles.trackError]} />
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    ...shadows.cardSmall,
  },
  cardWorking: { backgroundColor: colors.marigoldSoft },
  cardDone: { backgroundColor: colors.leafSoft },
  cardError: { backgroundColor: colors.vermilionSoft },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconWrap: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  checkDone: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.leaf,
    backgroundColor: colors.leaf,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkError: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.vermilionDeep,
    backgroundColor: colors.vermilionDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: { flex: 1, minWidth: 0 },
  kicker: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    lineHeight: 12,
    letterSpacing: 0.9,
    color: colors.vermilionDeep,
  },
  detail: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 17, color: colors.ink, marginTop: 1 },
  donePill: {
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 999,
    backgroundColor: colors.white,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
  },
  donePillText: { fontFamily: fonts.bold, fontSize: 10.5, lineHeight: 13, color: colors.ink },
  track: {
    height: 5,
    marginTop: 7,
    borderRadius: 3,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.paper,
    overflow: 'hidden',
  },
  trackDone: { backgroundColor: colors.leaf, borderColor: colors.leaf },
  trackError: { backgroundColor: colors.vermilionDeep },
  trackFillReduced: { height: '100%', width: '46%', backgroundColor: colors.marigold },
  trackBlob: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 52,
    borderRadius: 2,
    backgroundColor: colors.marigold,
  },
});
