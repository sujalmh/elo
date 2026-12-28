import React, { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { colors, fonts, shadows } from '@/theme/tokens';
import { DUR, EASE_OUT } from '@/theme/motion';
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
    const anim = Animated.timing(enter, {
      toValue: 1,
      useNativeDriver: true,
      duration: DUR.enter,
      easing: EASE_OUT,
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
    const anim = Animated.timing(check, {
      toValue: 1,
      useNativeDriver: true,
      duration: 220,
      easing: EASE_OUT,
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
              <CloseIcon size={15} color={colors.ink} strokeWidth={3} />
            ) : (
              <CheckIcon size={16} color={colors.ink} strokeWidth={3.2} />
            )}
          </Animated.View>
        ) : (
          <View style={styles.iconWrap}>
            <ThinkingOrbit size={24} color={colors.vermilion} accent={colors.marigold} />
          </View>
        )}
        <View style={styles.copy}>
          <Text style={[styles.kicker, done && !failed && styles.kickerDone]}>
            {failed ? "Couldn't apply" : done ? 'Applied' : 'Applying…'}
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
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 14,
    ...shadows.cardSmall,
  },
  cardWorking: { backgroundColor: colors.butter },
  cardDone: { backgroundColor: colors.mint },
  cardError: { backgroundColor: colors.peach },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconWrap: { width: 26, height: 26, alignItems: 'center', justifyContent: 'center' },
  checkDone: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.mint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkError: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.peach,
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
  kickerDone: { color: colors.leafDeep },
  detail: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 17, color: colors.ink, marginTop: 1 },
  donePill: {
    borderWidth: 1.5,
    borderColor: colors.ink,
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
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
  },
  trackDone: { backgroundColor: colors.leaf, borderColor: colors.leaf },
  trackError: { backgroundColor: colors.vermilionDeep },
  trackFillReduced: { height: '100%', width: '46%', backgroundColor: colors.marigoldLight },
  trackBlob: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 52,
    borderRadius: 2,
    backgroundColor: colors.marigoldLight,
  },
});
