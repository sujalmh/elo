import React, { useEffect, useState } from 'react';
import {
  Animated,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import Svg, { Line } from 'react-native-svg';
import type { SeasonDayState } from '@/api/contracts';
import { colors, fonts } from '@/theme/tokens';
import { EASE_OUT } from '@/theme/motion';
import { CheckIcon, CloseIcon } from '@/components/icons';
import { Flame, Kite, LeafSprig, Marigold, Sparkle, Star4 } from './Motifs';
import { useReducedMotion } from './Motion';

/**
 * Painted scene helpers: decorative field marks that give coloured screens depth without
 * clutter, and the five-token Season Trail that replaces pill rows on Today.
 */

/** A few quiet painted stars/marigolds/kites for full-bleed colour fields. */
export function FieldDecor({
  tone = 'indigo',
  withStars = true,
  style,
}: {
  tone?: 'indigo' | 'vermilion' | 'butter' | 'leaf' | 'cream';
  withStars?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  /* Painted accents on pastel fields: butter/white star marks and soft dots, never loud. */
  const starColor = tone === 'cream' ? colors.marigold : tone === 'indigo' ? colors.butter : colors.white;
  const softColor = tone === 'cream' ? 'rgba(39,40,56,0.08)' : 'rgba(255,253,249,0.55)';
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      {withStars ? (
        <>
          <View style={styles.fd1}>
            <Sparkle size={16} color={starColor} opacity={0.9} />
          </View>
          <View style={styles.fd2}>
            <Sparkle size={10} color={starColor} opacity={0.55} />
          </View>
          <View style={styles.fd3}>
            <Sparkle size={12} color={starColor} opacity={0.4} />
          </View>
          <View style={styles.fd4}>
            <Sparkle size={8} color={starColor} opacity={0.45} />
          </View>
        </>
      ) : null}
      {tone === 'indigo' ? (
        <>
          <View style={styles.fdKite}>
            <Kite size={30} />
          </View>
          <View style={styles.fdMarigold}>
            <Marigold size={26} />
          </View>
        </>
      ) : null}
      {tone === 'vermilion' ? (
        <>
          <View style={styles.fdLeaf}>
            <LeafSprig size={34} />
          </View>
          <View style={styles.fdStar}>
            <Star4 size={20} color={colors.marigoldLight} stroke={colors.ink} />
          </View>
        </>
      ) : null}
      {tone === 'butter' ? (
        <>
          <View style={styles.fdLeafDark}>
            <LeafSprig size={34} />
          </View>
          <View style={styles.fdStar}>
            <Star4 size={20} color={colors.cream} stroke={colors.ink} />
          </View>
        </>
      ) : null}
      {tone === 'leaf' ? (
        <>
          <View style={styles.fdMarigold}>
            <Marigold size={24} />
          </View>
          <View style={styles.fd2}>
            <Sparkle size={12} color={starColor} opacity={0.5} />
          </View>
        </>
      ) : null}
      <View style={[styles.fdDotA, { backgroundColor: softColor }]} />
      <View style={[styles.fdDotB, { backgroundColor: softColor }]} />
    </View>
  );
}

/**
 * Painted foot for sparse colour fields: a cropped marigold, a kite and a leaf sprig along
 * the bottom edge so a short screen still feels like a finished gouache page.
 */
export function FieldFoot({ tone = 'indigo' }: { tone?: 'indigo' | 'leaf' }) {
  const starColor = tone === 'indigo' ? colors.butter : colors.white;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={styles.ffMarigold}>
        <Marigold size={118} />
      </View>
      <View style={styles.ffLeaf}>
        <LeafSprig size={64} />
      </View>
      <View style={styles.ffKite}>
        <Kite size={38} />
      </View>
      <View style={styles.ffSpark1}>
        <Sparkle size={14} color={starColor} opacity={0.85} />
      </View>
      <View style={styles.ffSpark2}>
        <Sparkle size={10} color={starColor} opacity={0.6} />
      </View>
      <View style={styles.ffDot} />
    </View>
  );
}

/**
 * Season Trail — five tokens on a dotted path: done leaf checks, today's marigold flame,
 * upcoming dashed circles, missed vermilion crosses. Draws itself in with a short reveal.
 */
export function SeasonTrail({
  seasonDay,
  days,
  seasonTotal = 5,
  onDark = true,
  streak,
  style,
}: {
  seasonDay: number;
  days?: SeasonDayState[];
  seasonTotal?: number;
  onDark?: boolean;
  /** Server streak protections: U-turn repair + Comeback after a reset streak. */
  streak?: { uTurnAvailable?: boolean; uTurnUsed?: boolean; comebackEarned?: boolean };
  style?: StyleProp<ViewStyle>;
}) {
  const reduced = useReducedMotion();
  const [width, setWidth] = useState(0);
  const [reveal] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (reduced) {
      reveal.setValue(1);
      return;
    }
    const run = Animated.timing(reveal, {
      toValue: 1,
      duration: 650,
      delay: 320,
      easing: EASE_OUT,
      useNativeDriver: false,
    });
    run.start();
    return () => run.stop();
  }, [reduced, reveal]);

  const count = seasonTotal;
  const token = 30;
  const activeToken = 36;
  const pad = 24;
  const byDay = new Map<number, SeasonDayState>();
  for (const d of days ?? []) byDay.set(d.day, d);

  const statusOf = (day: number): SeasonDayState['status'] => {
    const explicit = byDay.get(day)?.status;
    if (explicit) return explicit;
    if (day < seasonDay) return 'done';
    if (day === seasonDay) return 'today';
    return 'upcoming';
  };

  const trackColor = onDark ? 'rgba(255,253,249,0.55)' : 'rgba(39,40,56,0.2)';
  const solidColor = colors.marigold;
  const lineY = activeToken / 2;
  const innerW = Math.max(0, width - pad * 2);
  const xOf = (i: number) => {
    if (count <= 1) return pad;
    return pad + (i * innerW) / (count - 1);
  };

  const lastDoneIndex = (() => {
    let last = -1;
    for (let i = 0; i < count; i += 1) {
      const st = statusOf(i + 1);
      if (st === 'done' || st === 'today') last = i;
    }
    return last;
  })();

  return (
    <View style={[style, { alignSelf: 'stretch' }]} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {width > 0 ? (
        <View style={{ height: activeToken }}>
          <Svg width={width} height={activeToken} style={StyleSheet.absoluteFill}>
            <Line
              x1={xOf(0)}
              y1={lineY}
              x2={xOf(count - 1)}
              y2={lineY}
              stroke={trackColor}
              strokeWidth={2.4}
              strokeLinecap="round"
              strokeDasharray="1 7"
            />
            {lastDoneIndex > 0 ? (
              <Line
                x1={xOf(0)}
                y1={lineY}
                x2={xOf(lastDoneIndex)}
                y2={lineY}
                stroke={solidColor}
                strokeWidth={3.4}
                strokeLinecap="round"
              />
            ) : null}
          </Svg>
          {Array.from({ length: count }).map((_, i) => {
            const day = i + 1;
            const status = statusOf(day);
            const x = xOf(i);
            const done = status === 'done';
            const today = status === 'today';
            const missed = status === 'missed';
            const rest = status === 'rest' || status === 'paused';
            const size = today ? activeToken : token;
            const left = x - size / 2;
            const top = lineY - size / 2;
            const animStyle = reduced
              ? undefined
              : {
                  opacity: reveal,
                  transform: [
                    {
                      scale: reveal.interpolate({
                        inputRange: [0, 0.6, 1],
                        outputRange: [0.4, 1.12, 1],
                      }),
                    },
                  ],
                };

            if (today) {
              return (
                <Animated.View
                  key={day}
                  style={[
                    styles.trailToken,
                    {
                      left,
                      top,
                      width: size,
                      height: size,
                      borderRadius: size / 2,
                      backgroundColor: colors.marigoldLight,
                      borderWidth: 2,
                      borderColor: colors.ink,
                      boxShadow: '2px 2px 0px #272838',
                    },
                    animStyle,
                  ]}
                >
                  <Flame size={21} color={colors.vermilion} inner={colors.marigoldLight} />
                </Animated.View>
              );
            }
            if (done || status === 'uturn' || status === 'bonus' || status === 'technical_pending') {
              const uturn = status === 'uturn';
              const bonus = status === 'bonus';
              const pending = status === 'technical_pending';
              const tokenBg = bonus
                ? colors.marigold
                : pending
                  ? colors.white
                  : colors.leafDeep;
              const markColor = bonus || pending ? colors.ink : colors.white;
              return (
                <Animated.View
                  key={day}
                  style={[
                    styles.trailToken,
                    {
                      left,
                      top,
                      width: size,
                      height: size,
                      borderRadius: size / 2,
                      backgroundColor: tokenBg,
                      borderWidth: 2.2,
                      borderColor: pending ? colors.ink : onDark ? colors.cream : colors.ink,
                    },
                    animStyle,
                  ]}
                >
                  {pending ? (
                    <Text style={{ fontFamily: fonts.bold, fontSize: 15, color: colors.ink }}>!</Text>
                  ) : (
                    <CheckIcon size={15} color={markColor} strokeWidth={3.4} />
                  )}
                  {uturn ? (
                    <View style={[styles.uturnBadge, { backgroundColor: colors.white, borderColor: colors.hairline }]}>
                      <Text style={styles.uturnBadgeText}>↺</Text>
                    </View>
                  ) : null}
                </Animated.View>
              );
            }
            if (missed) {
              return (
                <Animated.View
                  key={day}
                  style={[
                    styles.trailToken,
                    {
                      left,
                      top,
                      width: size,
                      height: size,
                      borderRadius: size / 2,
                      backgroundColor: colors.vermilion,
                      borderWidth: 2.2,
                      borderColor: colors.ink,
                    },
                    animStyle,
                  ]}
                >
                  <CloseIcon size={13} color={colors.cream} strokeWidth={3.2} />
                </Animated.View>
              );
            }
            if (rest) {
              return (
                <Animated.View
                  key={day}
                  style={[
                    styles.trailToken,
                    {
                      left: x - 7,
                      top: lineY - 7,
                      width: 14,
                      height: 14,
                      borderRadius: 7,
                      backgroundColor: onDark ? 'rgba(251,241,222,0.75)' : colors.paperDeep,
                      borderWidth: 2,
                      borderColor: onDark ? 'rgba(251,241,222,0.75)' : colors.inkSoft,
                    },
                    animStyle,
                  ]}
                />
              );
            }
            // upcoming (or other non-terminal states): dashed outline circle with the day number
            return (
              <Animated.View
                key={day}
                style={[
                  styles.trailToken,
                  {
                    left,
                    top,
                    width: size,
                    height: size,
                    borderRadius: size / 2,
                    borderWidth: 2,
                    borderStyle: 'dashed',
                    borderColor: onDark ? 'rgba(251,241,222,0.62)' : 'rgba(27,26,47,0.4)',
                  },
                  animStyle,
                ]}
              >
                <Text
                  style={{
                    fontFamily: fonts.bold,
                    fontSize: 11.5,
                    color: onDark ? 'rgba(251,241,222,0.8)' : colors.inkSoft,
                  }}
                >
                  {day}
                </Text>
              </Animated.View>
            );
          })}
        </View>
      ) : (
        <View style={{ height: activeToken }} />
      )}
      <Text
        style={{
          marginTop: 4,
          textAlign: 'center',
          fontFamily: fonts.semibold,
          fontSize: 12.5,
          lineHeight: 17,
          color: onDark ? 'rgba(251,241,222,0.9)' : colors.inkSoft,
        }}
      >
        Day {Math.min(Math.max(seasonDay, 1), seasonTotal)} of {seasonTotal}
      </Text>
      {streak && (streak.comebackEarned || streak.uTurnAvailable || streak.uTurnUsed) ? (
        <View style={styles.streakBadgeRow}>
          {streak.comebackEarned ? (
            <View style={styles.streakBadge}>
              <Text style={styles.streakBadgeText}>Comeback earned</Text>
            </View>
          ) : null}
          {streak.uTurnAvailable ? (
            <View style={[styles.streakBadge, styles.streakBadgeMarigold]}>
              <Text style={styles.streakBadgeText}>U-turn ready</Text>
            </View>
          ) : streak.uTurnUsed ? (
            <View style={styles.streakBadge}>
              <Text style={styles.streakBadgeText}>U-turn used</Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** Small inline text + motif row used for section labels on coloured fields. */
export function FieldLabel({ children, color = 'rgba(251,241,222,0.88)' }: { children: React.ReactNode; color?: string }) {
  return (
    <Text style={{ fontFamily: fonts.bold, fontSize: 12.5, letterSpacing: 1.2, textTransform: 'uppercase', color }}>
      {children}
    </Text>
  );
}

const styles = StyleSheet.create({
  trailToken: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  uturnBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1.8,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uturnBadgeText: { fontFamily: fonts.bold, fontSize: 10, lineHeight: 12, color: colors.ink },
  streakBadgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
    marginTop: 5,
  },
  streakBadge: {
    borderWidth: 1.8,
    borderColor: colors.ink,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2.5,
    backgroundColor: colors.leafSoft,
  },
  streakBadgeMarigold: { backgroundColor: colors.marigoldSoft },
  streakBadgeText: { fontFamily: fonts.bold, fontSize: 10.5, lineHeight: 13.5, color: colors.ink },
  fd1: { position: 'absolute', top: 26, left: 30 },
  fd2: { position: 'absolute', top: 76, right: 34 },
  fd3: { position: 'absolute', top: 168, left: 22 },
  fd4: { position: 'absolute', top: 236, right: 20 },
  fdKite: { position: 'absolute', top: 10, right: 16, opacity: 0.95 },
  fdMarigold: { position: 'absolute', top: 214, left: 10, opacity: 0.95 },
  fdLeaf: { position: 'absolute', top: 20, left: 14, opacity: 0.85 },
  fdLeafDark: { position: 'absolute', top: 22, left: 14, opacity: 0.9 },
  fdStar: { position: 'absolute', top: 20, right: 18 },
  fdDotA: { position: 'absolute', top: 58, left: '38%', width: 6, height: 6, borderRadius: 3 },
  fdDotB: { position: 'absolute', top: 200, left: '12%', width: 5, height: 5, borderRadius: 2.5 },
  /* FieldFoot: painted motifs anchored along the bottom of a colour field. */
  ffMarigold: { position: 'absolute', bottom: -34, left: -30, opacity: 0.95 },
  ffLeaf: { position: 'absolute', bottom: 16, right: -10, opacity: 0.9, transform: [{ rotate: '-14deg' }] },
  ffKite: { position: 'absolute', bottom: 96, right: 34, opacity: 0.95, transform: [{ rotate: '10deg' }] },
  ffSpark1: { position: 'absolute', bottom: 208, right: 84 },
  ffSpark2: { position: 'absolute', bottom: 138, left: 118 },
  ffDot: {
    position: 'absolute',
    bottom: 84,
    left: '44%',
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: 'rgba(255,253,249,0.6)',
  },
});
