import React from 'react';
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from 'react-native-svg';
import type { SkillIconKey } from '@/api/contracts';

/**
 * Painted League skill & studio glyphs — custom flat gouache icons with ink outlines
 * (guitar, laptop, scroll, pan, dumbbell, speech bubbles, note, palette, book, star)
 * replacing emoji in the painted UI. viewBox 48 × 48.
 */

const INK = '#1B1A2F';
const CREAM = '#FBF1DE';
const MARIGOLD = '#F6A723';
const MARIGOLD_LIGHT = '#FFC64B';
const VERMILION = '#E4472B';
const LEAF = '#1E7A52';
const LEAF_DEEP = '#155C3D';
const INDIGO = '#1E2A78';
const INDIGO_SOFT = '#3244A6';
const SKY = '#2F6F9F';
const ROSE = '#B34262';
const BROWN = '#7A4B2A';

function Guitar() {
  return (
    <>
      <G transform="rotate(-32 24 24)">
        <Rect x={21.4} y={4} width={5.2} height={21} rx={1.6} fill={BROWN} stroke={INK} strokeWidth={2.4} />
        <Rect x={19.6} y={2.6} width={8.8} height={7} rx={2} fill={MARIGOLD} stroke={INK} strokeWidth={2.4} />
        <Circle cx={17.2} cy={12} r={2} fill={CREAM} stroke={INK} strokeWidth={1.6} />
        <Circle cx={30.8} cy={12} r={2} fill={CREAM} stroke={INK} strokeWidth={1.6} />
        <Path
          d="M24 21 C17 21 15.5 26 17.2 29.4 C14 31.8 13.8 39 18.6 42.2 C20.8 43.7 22.4 43 24 43 C25.6 43 27.2 43.7 29.4 42.2 C34.2 39 34 31.8 30.8 29.4 C32.5 26 31 21 24 21 Z"
          fill={MARIGOLD} stroke={INK} strokeWidth={2.5} strokeLinejoin="round"
        />
        <Circle cx={24} cy={32} r={4.6} fill={INDIGO} stroke={INK} strokeWidth={2.2} />
        <Circle cx={24} cy={32} r={1.8} fill={MARIGOLD_LIGHT} />
        <Rect x={19.4} y={39.6} width={9.2} height={2.6} rx={1.3} fill={INDIGO} stroke={INK} strokeWidth={1.6} />
      </G>
    </>
  );
}

function Laptop() {
  return (
    <>
      <Rect x={8} y={10} width={32} height={22} rx={3.4} fill={INDIGO} stroke={INK} strokeWidth={2.6} />
      <Rect x={11.5} y={13.5} width={25} height={15} rx={1.6} fill={INDIGO_SOFT} />
      <Path d="M18 17.5 L14.6 21 L18 24.5" fill="none" stroke={CREAM} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M30 17.5 L33.4 21 L30 24.5" fill="none" stroke={CREAM} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
      <Line x1={26} y1={17} x2={22} y2={25} stroke={MARIGOLD_LIGHT} strokeWidth={2.2} strokeLinecap="round" />
      <Path d="M5 33 L43 33 L40 39.4 C39.4 40.6 38.4 41.2 37 41.2 L11 41.2 C9.6 41.2 8.6 40.6 8 39.4 Z" fill={MARIGOLD} stroke={INK} strokeWidth={2.6} strokeLinejoin="round" />
      <Rect x={19} y={35.4} width={10} height={2.4} rx={1.2} fill={INK} opacity={0.35} />
    </>
  );
}

function Scroll() {
  return (
    <>
      <Rect x={13} y={8} width={22} height={32} rx={2.6} fill={CREAM} stroke={INK} strokeWidth={2.6} />
      <Path d="M13 10.5 C9 10.5 7.6 13.4 9 16 C10 17.8 12 18 13 18 Z" fill={MARIGOLD} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      <Path d="M35 37.5 C39 37.5 40.4 34.6 39 32 C38 30.2 36 30 35 30 Z" fill={MARIGOLD} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      <Line x1={18} y1={16} x2={30} y2={16} stroke={VERMILION} strokeWidth={2.6} strokeLinecap="round" />
      <Line x1={18} y1={22} x2={30} y2={22} stroke={INK} strokeWidth={2.2} strokeLinecap="round" opacity={0.7} />
      <Line x1={18} y1={27} x2={30} y2={27} stroke={INK} strokeWidth={2.2} strokeLinecap="round" opacity={0.7} />
      <Line x1={18} y1={32} x2={25.5} y2={32} stroke={INK} strokeWidth={2.2} strokeLinecap="round" opacity={0.7} />
    </>
  );
}

function Pan() {
  return (
    <>
      <Line x1={31} y1={29} x2={43} y2={17} stroke={INK} strokeWidth={6.4} strokeLinecap="round" />
      <Line x1={31} y1={29} x2={43} y2={17} stroke={BROWN} strokeWidth={2.6} strokeLinecap="round" />
      <Circle cx={20} cy={30} r={15} fill={LEAF} stroke={INK} strokeWidth={2.8} />
      <Circle cx={20} cy={30} r={11.2} fill={LEAF_DEEP} />
      <Ellipse cx={20} cy={30} rx={7.6} ry={6} fill={CREAM} stroke={INK} strokeWidth={2} />
      <Circle cx={21.6} cy={30.2} r={3.1} fill={MARIGOLD} stroke={INK} strokeWidth={1.6} />
      <Path d="M13 12 Q11 8 14 5" fill="none" stroke={CREAM} strokeWidth={2.2} strokeLinecap="round" opacity={0.85} />
      <Path d="M20 10 Q18 6 21 3" fill="none" stroke={CREAM} strokeWidth={2.2} strokeLinecap="round" opacity={0.85} />
    </>
  );
}

function Dumbbell() {
  return (
    <>
      <G transform="rotate(-28 24 24)">
        <Rect x={15} y={21.4} width={18} height={5.2} rx={2} fill={CREAM} stroke={INK} strokeWidth={2.4} />
        <Rect x={8} y={14} width={7.4} height={20} rx={2.6} fill={SKY} stroke={INK} strokeWidth={2.5} />
        <Rect x={32.6} y={14} width={7.4} height={20} rx={2.6} fill={SKY} stroke={INK} strokeWidth={2.5} />
        <Rect x={4} y={18} width={4.4} height={12} rx={2} fill={INDIGO_SOFT} stroke={INK} strokeWidth={2.2} />
        <Rect x={39.6} y={18} width={4.4} height={12} rx={2} fill={INDIGO_SOFT} stroke={INK} strokeWidth={2.2} />
      </G>
    </>
  );
}

function Talk() {
  return (
    <>
      <Path
        d="M6 12 C6 8.8 8.6 6.4 12 6.4 L27 6.4 C30.4 6.4 33 8.8 33 12 L33 23 C33 26.2 30.4 28.6 27 28.6 L17 28.6 L10.6 34.4 L11.4 28.4 C8.2 28 6 25.6 6 22.6 Z"
        fill={CREAM} stroke={INK} strokeWidth={2.6} strokeLinejoin="round"
      />
      <Circle cx={13.4} cy={17.4} r={2.1} fill={ROSE} />
      <Circle cx={19.6} cy={17.4} r={2.1} fill={INDIGO} />
      <Circle cx={25.8} cy={17.4} r={2.1} fill={MARIGOLD} />
      <Path
        d="M20 29.5 C20 26.8 22.2 24.8 25 24.8 L36 24.8 C38.8 24.8 41 26.8 41 29.5 L41 37.4 C41 40.1 38.8 42.1 36 42.1 L31 42.1 L25.4 46 L26 41.8 C22.6 41.6 20 39.8 20 37.4 Z"
        fill={MARIGOLD} stroke={INK} strokeWidth={2.4} strokeLinejoin="round"
      />
      <Line x1={26} y1={33.4} x2={35} y2={33.4} stroke={INK} strokeWidth={2.2} strokeLinecap="round" />
    </>
  );
}

function Note() {
  return (
    <>
      <Path d="M18 34 L18 12 L38 8 L38 29" fill="none" stroke={INK} strokeWidth={2.8} strokeLinejoin="round" />
      <Path d="M18 12 L38 8 L38 15 L18 19 Z" fill={VERMILION} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      <Ellipse cx={13.4} cy={34.6} rx={6} ry={4.6} transform="rotate(-18 13.4 34.6)" fill={MARIGOLD} stroke={INK} strokeWidth={2.5} />
      <Ellipse cx={33.4} cy={30} rx={6} ry={4.6} transform="rotate(-18 33.4 30)" fill={MARIGOLD} stroke={INK} strokeWidth={2.5} />
    </>
  );
}

function Palette() {
  return (
    <>
      <Path
        d="M24 6 C13 6 5.6 14.2 5.6 24.4 C5.6 34.6 13.4 42.4 22.6 42.4 C26 42.4 27.4 40 26.4 37.6 C25.4 35.2 27 33 29.8 33 L34.6 33 C38.8 33 42.4 30 42.4 25.4 C42.4 14.6 34 6 24 6 Z"
        fill={CREAM} stroke={INK} strokeWidth={2.7} strokeLinejoin="round"
      />
      <Circle cx={14.6} cy={19} r={3.2} fill={VERMILION} stroke={INK} strokeWidth={1.8} />
      <Circle cx={23} cy={13.4} r={3.2} fill={MARIGOLD} stroke={INK} strokeWidth={1.8} />
      <Circle cx={32.2} cy={17} r={3.2} fill={LEAF} stroke={INK} strokeWidth={1.8} />
      <Circle cx={34.6} cy={25} r={3.2} fill={INDIGO_SOFT} stroke={INK} strokeWidth={1.8} />
      <Circle cx={14.6} cy={29} r={3.4} fill={ROSE} stroke={INK} strokeWidth={1.8} />
    </>
  );
}

function Book() {
  return (
    <>
      <Path d="M24 12.6 C19.4 9.4 12.6 8.8 6.4 10.6 L6.4 37.6 C12.6 35.8 19.4 36.4 24 39.6 Z" fill={CREAM} stroke={INK} strokeWidth={2.7} strokeLinejoin="round" />
      <Path d="M24 12.6 C28.6 9.4 35.4 8.8 41.6 10.6 L41.6 37.6 C35.4 35.8 28.6 36.4 24 39.6 Z" fill={CREAM} stroke={INK} strokeWidth={2.7} strokeLinejoin="round" />
      <Path d="M9.6 15.6 C13.6 14.8 17.8 15.2 21 16.8" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.55} />
      <Path d="M9.6 21.4 C13.6 20.6 17.8 21 21 22.6" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.55} />
      <Path d="M9.6 27.2 C13.6 26.4 17.8 26.8 21 28.4" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.55} />
      <Path d="M27 16.8 C30.2 15.2 34.4 14.8 38.4 15.6" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.55} />
      <Path d="M27 22.6 C30.2 21 34.4 20.6 38.4 21.4" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.55} />
      <Path d="M27 28.4 C30.2 26.8 34.4 26.4 38.4 27.2" fill="none" stroke={INK} strokeWidth={2} strokeLinecap="round" opacity={0.55} />
      <Path d="M24 13 L24 39" stroke={INK} strokeWidth={2.4} strokeLinecap="round" />
      <Path d="M31 9.4 L31 18 L33.8 15.8 L36.6 18 L36.6 9.2 Z" fill={VERMILION} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
    </>
  );
}

function Spark() {
  return (
    <>
      <Path
        d="M24 5 L28.6 17.6 L41 14 L31.8 24 L41 34 L28.6 30.4 L24 43 L19.4 30.4 L7 34 L16.2 24 L7 14 L19.4 17.6 Z"
        fill={MARIGOLD} stroke={INK} strokeWidth={2.7} strokeLinejoin="round"
      />
      <Circle cx={24} cy={24} r={4.6} fill={VERMILION} stroke={INK} strokeWidth={2.2} />
    </>
  );
}

const GLYPHS: Record<SkillIconKey, () => React.JSX.Element> = {
  guitar: Guitar,
  python: Laptop,
  upsc: Scroll,
  cooking: Pan,
  fitness: Dumbbell,
  tamil: Talk,
  music: Note,
  art: Palette,
  book: Book,
  custom: Spark,
};

/** Custom painted skill icon. */
export function SkillGlyph({ icon, size = 30 }: { icon: SkillIconKey | null | undefined; size?: number }) {
  const Shape = GLYPHS[icon ?? 'custom'] ?? Spark;
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Shape />
    </Svg>
  );
}

/** Painted vintage studio microphone for the Recorder medallion. viewBox 100 × 100. */
export function VintageMic({ size = 96 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      {/* capsule */}
      <Rect x={34} y={12} width={32} height={46} rx={16} fill={CREAM} stroke={INK} strokeWidth={3.6} />
      <Line x1={36} y1={24} x2={64} y2={24} stroke={INK} strokeWidth={2.4} />
      <Line x1={34} y1={32} x2={66} y2={32} stroke={INK} strokeWidth={2.4} />
      <Line x1={36} y1={40} x2={64} y2={40} stroke={INK} strokeWidth={2.4} />
      <Line x1={39} y1={48} x2={61} y2={48} stroke={INK} strokeWidth={2.4} />
      <Rect x={42} y={14.5} width={7} height={20} rx={3.5} fill="#FFFFFF" opacity={0.55} />
      {/* yoke */}
      <Path d="M24 40 C24 62 36 72 50 72 C64 72 76 62 76 40" fill="none" stroke={INK} strokeWidth={5.4} strokeLinecap="round" />
      <Path d="M24 40 C24 62 36 72 50 72 C64 72 76 62 76 40" fill="none" stroke={MARIGOLD} strokeWidth={2.4} strokeLinecap="round" />
      <Circle cx={24} cy={40} r={4.6} fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={2.6} />
      <Circle cx={76} cy={40} r={4.6} fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={2.6} />
      {/* stem + base */}
      <Rect x={46} y={72} width={8} height={14} rx={3} fill={MARIGOLD} stroke={INK} strokeWidth={3} />
      <Rect x={30} y={83} width={40} height={8} rx={4} fill={INK} />
      <Rect x={35} y={84.6} width={30} height={2.6} rx={1.3} fill={MARIGOLD_LIGHT} opacity={0.7} />
    </Svg>
  );
}

/** Painted gold trophy for the Crew Ladder summit. viewBox 64 × 64. */
export function Trophy({ size = 44 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Path d="M18 10 L10 12 C10 22 14 28 22 29" fill="none" stroke={INK} strokeWidth={4.4} strokeLinecap="round" />
      <Path d="M46 10 L54 12 C54 22 50 28 42 29" fill="none" stroke={INK} strokeWidth={4.4} strokeLinecap="round" />
      <Path d="M18 8 L46 8 L44 28 C42 36 36 40 32 40 C28 40 22 36 20 28 Z" fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={3.4} strokeLinejoin="round" />
      <Path d="M22 12 L26 12 L27 26 C27 30 28 33 30 36 C25 34 22 29 22 24 Z" fill={CREAM} opacity={0.6} />
      <Rect x={28} y={40} width={8} height={8} fill={MARIGOLD} stroke={INK} strokeWidth={3} />
      <Rect x={19} y={48} width={26} height={8} rx={2.6} fill={MARIGOLD} stroke={INK} strokeWidth={3.2} />
      <Path d="M32 15 L33.6 19 L37.6 19.6 L34.6 22.4 L35.4 26.4 L32 24.4 L28.6 26.4 L29.4 22.4 L26.4 19.6 L30.4 19 Z" fill={VERMILION} stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
    </Svg>
  );
}

export { Star4 as StarSmall } from './Motifs';
