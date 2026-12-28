import React from 'react';
import {
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import Svg, { Circle, G, Line, Path, Rect } from 'react-native-svg';
import { colors, fonts } from '@/theme/tokens';

/**
 * Painted League folk motifs: painted stars, marigold rosettes, patang kites, leaf sprigs,
 * scalloped wax seals, sunburst stickers, octagonal gem tokens, flame and barcode marks.
 * Flat gouache fills + 2px ink outlines, no gradients or glows.
 */

const INK = colors.ink;
const CREAM = colors.cream;
const MARIGOLD = colors.marigold;
const MARIGOLD_LIGHT = colors.marigoldLight;
const VERMILION = colors.vermilion;
const VERMILION_DEEP = colors.vermilionDeep;
const LEAF = colors.leaf;
const LEAF_DEEP = colors.leafDeep;

/* ------------------------------------------------------------------ */
/* Small painted marks                                                  */
/* ------------------------------------------------------------------ */

export function Star4({
  size = 22,
  color = MARIGOLD_LIGHT,
  stroke = INK,
  strokeWidth = 2.2,
}: {
  size?: number;
  color?: string;
  stroke?: string;
  strokeWidth?: number;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Path
        d="M16 2 L19.5 12.5 L30 16 L19.5 19.5 L16 30 L12.5 19.5 L2 16 L12.5 12.5 Z"
        fill={color}
        stroke={stroke}
        strokeWidth={strokeWidth}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Small four-point sparkle without an outline (for fields with many tiny stars). */
export function Sparkle({ size = 14, color = CREAM, opacity = 0.9 }: { size?: number; color?: string; opacity?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32" opacity={opacity}>
      <Path d="M16 1 L19.5 12.5 L31 16 L19.5 19.5 L16 31 L12.5 19.5 L1 16 L12.5 12.5 Z" fill={color} />
    </Svg>
  );
}

/** Marigold rosette: five petals around a vermilion-deep centre. */
export function Marigold({ size = 30 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <Circle cx={20} cy={9} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2} />
      <Circle cx={30.5} cy={16.5} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2} />
      <Circle cx={26.5} cy={28.5} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2} />
      <Circle cx={13.5} cy={28.5} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2} />
      <Circle cx={9.5} cy={16.5} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2} />
      <Circle cx={20} cy={20} r={6} fill={VERMILION_DEEP} stroke={INK} strokeWidth={2} />
    </Svg>
  );
}

/** Patang kite — vermilion with a marigold half and a cream tail. */
export function Kite({ size = 34 }: { size?: number }) {
  return (
    <Svg width={size} height={size * 1.45} viewBox="0 0 58 84">
      <G transform="translate(26, 6) rotate(18)">
        <Path d="M0 0 L15 17 L0 36 L-15 17 Z" fill={VERMILION} stroke={INK} strokeWidth={2.2} strokeLinejoin="round" />
        <Path d="M0 0 L15 17 L0 17 Z" fill={MARIGOLD} />
        <Line x1={0} y1={0} x2={0} y2={36} stroke={INK} strokeWidth={1.6} />
        <Path d="M-15 17 Q0 10 15 17" fill="none" stroke={INK} strokeWidth={1.6} />
        <Path d="M0 36 L-6 45 L6 45 Z" fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={1.8} strokeLinejoin="round" />
        <Path d="M0 45 Q-10 58 4 70" fill="none" stroke={CREAM} strokeWidth={1.8} strokeLinecap="round" />
      </G>
    </Svg>
  );
}

/** Small painted leaf sprig for quiet corners. */
export function LeafSprig({ size = 28 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 44 44">
      <Path d="M8 38 Q18 24 36 8" fill="none" stroke={LEAF_DEEP} strokeWidth={3} strokeLinecap="round" />
      <Path d="M16 28 C6 24 4 34 12 38 C17 36 19 32 16 28 Z" fill={LEAF} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      <Path d="M24 18 C30 8 40 12 36 22 C31 26 25 24 24 18 Z" fill={LEAF} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
    </Svg>
  );
}

/** Painted flame for streak marks. */
export function Flame({ size = 16, color = MARIGOLD, inner = MARIGOLD_LIGHT }: { size?: number; color?: string; inner?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12.6 1.6 C13.6 6 18.4 8.2 18.4 14 C18.4 18.4 15.6 22 12 22 C8.4 22 5.6 18.6 5.6 14.4 C5.6 11.2 7.6 9.4 8.6 6.6 C10 7.4 10.8 8.6 11 10.2 C12.2 7.6 13 4.8 12.6 1.6 Z"
        fill={color}
        stroke={INK}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <Path
        d="M12 12.2 C13.6 13.8 15 15.4 15 17.2 C15 19 13.7 20.4 12 20.4 C10.3 20.4 9 19 9 17.2 C9 15.6 10.4 14.2 12 12.2 Z"
        fill={inner}
      />
    </Svg>
  );
}

/** Hand-drawn barcode made of deterministic ink bars from a seed string. */
export function Barcode({ width = 86, height = 30, seed = 'elo' }: { width?: number; height?: number; seed?: string }) {
  const bars: { x: number; w: number }[] = [];
  let cursor = 0;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  let state = hash || 7;
  while (cursor < width - 3) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const w = 1 + (state % 3);
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const gap = 1 + (state % 3);
    bars.push({ x: cursor, w });
    cursor += w + gap;
  }
  return (
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {bars.map((b, i) => (
        <Rect key={i} x={b.x} y={0} width={Math.min(b.w, width - b.x)} height={height} fill={INK} />
      ))}
    </Svg>
  );
}

/* ------------------------------------------------------------------ */
/* Scalloped wax seal                                                   */
/* ------------------------------------------------------------------ */

const SEAL_TONES: Record<string, { bg: string; fg: string; ring: string }> = {
  vermilion: { bg: VERMILION, fg: CREAM, ring: CREAM },
  marigold: { bg: MARIGOLD, fg: INK, ring: INK },
  indigo: { bg: colors.indigo, fg: CREAM, ring: CREAM },
  leaf: { bg: LEAF, fg: CREAM, ring: CREAM },
  cream: { bg: CREAM, fg: INK, ring: INK },
};

/**
 * Scalloped wax seal with a dashed inner ring, a small star and a stamped label.
 * Used for CHECKED / NEEDS A CREWMATE / baseline marks on the Proof Card and stickers.
 */
export function WaxSeal({
  label,
  sub,
  size = 86,
  tone = 'vermilion',
  rotate = '-8deg',
  style,
}: {
  label: string;
  sub?: string;
  size?: number;
  tone?: 'vermilion' | 'marigold' | 'indigo' | 'leaf' | 'cream';
  rotate?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const t = SEAL_TONES[tone] ?? SEAL_TONES.vermilion;
  const petals = 14;
  const petalR = size * 0.075;
  const ringR = size * 0.39;
  const cx = size / 2;
  const words = label.trim().split(/\s+/);
  let lines: string[] = [label];
  if (label.length > 10 && words.length > 1) {
    let best = 1;
    let bestScore = Infinity;
    for (let i = 1; i < words.length; i += 1) {
      const score = Math.max(words.slice(0, i).join(' ').length, words.slice(i).join(' ').length);
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    }
    lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')];
  }
  const twoLines = lines.length > 1;
  return (
    <View style={[{ width: size, height: size, transform: [{ rotate }] }, style]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={StyleSheet.absoluteFill}>
        {/* scalloped outline */}
        {Array.from({ length: petals }).map((_, i) => {
          const angle = (i / petals) * Math.PI * 2;
          return (
            <Circle
              key={i}
              cx={cx + Math.cos(angle) * ringR}
              cy={cx + Math.sin(angle) * ringR}
              r={petalR + size * 0.018}
              fill={INK}
            />
          );
        })}
        <Circle cx={cx} cy={cx} r={ringR} fill={INK} />
        {/* coloured body */}
        {Array.from({ length: petals }).map((_, i) => {
          const angle = (i / petals) * Math.PI * 2;
          return (
            <Circle
              key={`f${i}`}
              cx={cx + Math.cos(angle) * ringR}
              cy={cx + Math.sin(angle) * ringR}
              r={petalR}
              fill={t.bg}
            />
          );
        })}
        <Circle cx={cx} cy={cx} r={ringR - size * 0.02} fill={t.bg} />
        {/* dashed inner ring */}
        <Circle
          cx={cx}
          cy={cx}
          r={size * 0.32}
          fill="none"
          stroke={t.ring}
          strokeWidth={Math.max(1.2, size * 0.018)}
          strokeDasharray={`${size * 0.035} ${size * 0.045}`}
          opacity={0.85}
        />
        {/* tiny star */}
        <G transform={`translate(${cx}, ${size * 0.2})`}>
          <Path d="M0 -6 L1.7 -1.7 L6 0 L1.7 1.7 L0 6 L-1.7 1.7 L-6 0 L-1.7 -1.7 Z" fill={t.fg} />
        </G>
      </Svg>
      <View style={styles.sealCenter} pointerEvents="none">
        {lines.map((line, idx) => (
          <Text
            key={idx}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={{
              fontFamily: fonts.display,
              fontWeight: '700',
              fontSize: size * (twoLines ? 0.155 : label.length > 6 ? 0.165 : 0.2),
              lineHeight: size * (twoLines ? 0.18 : 0.22),
              letterSpacing: twoLines ? 0.5 : 0.8,
              color: t.fg,
              textAlign: 'center',
            }}
          >
            {line}
          </Text>
        ))}
        {sub ? (
          <Text
            numberOfLines={1}
            style={{
              fontFamily: fonts.bold,
              fontSize: size * 0.1,
              letterSpacing: 0.6,
              color: t.fg,
              opacity: 0.9,
              marginTop: 1,
            }}
          >
            {sub}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Sunburst sticker                                                     */
/* ------------------------------------------------------------------ */

const BURST_POINTS = 12;

function burstPath(size: number, outer: number, inner: number): string {
  const c = size / 2;
  const pts: string[] = [];
  for (let i = 0; i < BURST_POINTS * 2; i += 1) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * i) / BURST_POINTS - Math.PI / 2;
    pts.push(`${i === 0 ? 'M' : 'L'}${(c + Math.cos(a) * r).toFixed(2)} ${(c + Math.sin(a) * r).toFixed(2)}`);
  }
  return `${pts.join(' ')} Z`;
}

/** Sunburst sticker — e.g. "Issue 03" or a small score burst. */
export function Sunburst({
  label,
  sub,
  size = 64,
  tone = 'marigold',
  rotate = '8deg',
  style,
}: {
  label: string;
  sub?: string;
  size?: number;
  tone?: 'marigold' | 'vermilion' | 'indigo' | 'cream';
  rotate?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const bg = tone === 'marigold' ? MARIGOLD_LIGHT : tone === 'vermilion' ? VERMILION : tone === 'indigo' ? colors.indigo : CREAM;
  const fg = tone === 'indigo' || tone === 'vermilion' ? CREAM : INK;
  const d = burstPath(size, size * 0.49, size * 0.37);
  return (
    <View style={[{ width: size, height: size, transform: [{ rotate }] }, style]}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={StyleSheet.absoluteFill}>
        <Path d={d} fill={bg} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      </Svg>
      <View style={styles.burstCenter} pointerEvents="none">
        {sub ? (
          <Text style={{ fontFamily: fonts.bold, fontSize: size * 0.16, color: fg, letterSpacing: 0.4, textTransform: 'uppercase' }}>
            {sub}
          </Text>
        ) : null}
        <Text
          numberOfLines={1}
          style={{ fontFamily: fonts.display, fontWeight: '700', fontSize: size * 0.3, lineHeight: size * 0.34, color: fg }}
        >
          {label}
        </Text>
      </View>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Octagonal gem token (Proof 5)                                        */
/* ------------------------------------------------------------------ */

const GEM_POINTS = 8;

function octagonPath(size: number, inset: number): string {
  const c = size / 2;
  const r = c - inset;
  const pts: string[] = [];
  for (let i = 0; i < GEM_POINTS; i += 1) {
    const a = (Math.PI * 2 * i) / GEM_POINTS + Math.PI / 8;
    pts.push(`${i === 0 ? 'M' : 'L'}${(c + Math.cos(a) * r).toFixed(2)} ${(c + Math.sin(a) * r).toFixed(2)}`);
  }
  return `${pts.join(' ')} Z`;
}

export type GemValue = 0 | 1 | 2 | '?' | '—' | null;

/**
 * Octagonal Proof 5 gem: leaf for 2, marigold for 1, cream for 0, hatched "?" for an
 * uncertain check, dashed placeholder for Needs a Crewmate.
 */
export function GemToken({
  value,
  label,
  size = 44,
  dim = false,
}: {
  value: GemValue;
  label?: string;
  size?: number;
  dim?: boolean;
}) {
  const empty = value === null || value === '—';
  const uncertain = value === '?';
  const bg = dim
    ? colors.paper
    : value === 2
      ? LEAF
      : value === 1
        ? MARIGOLD
        : uncertain
          ? CREAM
          : colors.paper;
  const fg = dim || value === 0 ? colors.inkSoft : value === 2 ? CREAM : INK;
  const tokenH = Math.round(size * 1.06);
  const outer = octagonPath(size, 1.5);
  const inner = octagonPath(size, size * 0.16);
  return (
    <View style={{ alignItems: 'center', width: size + 10 }}>
      <View style={{ width: size, height: tokenH }}>
        <Svg width={size} height={tokenH} viewBox={`0 0 ${size} ${tokenH}`} style={StyleSheet.absoluteFill}>
          <G transform={`translate(0, ${(tokenH - size) / 2})`}>
            {empty ? (
              <Path d={outer} fill="none" stroke={INK} strokeWidth={2} strokeDasharray="4 4" opacity={0.55} />
            ) : (
              <>
                {/* hard offset shadow */}
                <Path d={outer} fill={INK} opacity={0.9} transform="translate(2, 2.5)" />
                <Path d={outer} fill={bg} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
                <Path d={inner} fill="none" stroke={value === 2 || value === 1 ? CREAM : INK} strokeWidth={1.4} opacity={0.45} />
                {uncertain ? (
                  <>
                    <Line x1={size * 0.3} y1={size * 0.72} x2={size * 0.72} y2={size * 0.28} stroke={INK} strokeWidth={1.6} opacity={0.55} />
                  </>
                ) : null}
              </>
            )}
          </G>
        </Svg>
        {!empty ? (
          <View style={styles.gemCenter} pointerEvents="none">
            <Text
              style={{
                fontFamily: fonts.display,
                fontWeight: '700',
                fontSize: size * (uncertain ? 0.46 : 0.52),
                lineHeight: size * 0.62,
                color: fg,
              }}
            >
              {String(value)}
            </Text>
          </View>
        ) : null}
      </View>
      {label ? (
        <Text
          numberOfLines={1}
          style={{
            marginTop: 4,
            fontFamily: fonts.semibold,
            fontSize: 10.5,
            lineHeight: 13,
            color: dim ? 'rgba(251,241,222,0.9)' : colors.inkSoft,
            textAlign: 'center',
          }}
        >
          {label}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  sealCenter: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
  },
  burstCenter: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gemCenter: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
