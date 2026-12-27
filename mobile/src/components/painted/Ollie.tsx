import React, { useId } from 'react';
import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path, Rect } from 'react-native-svg';

/**
 * Ollie the Owl — original Painted League mascot, ported from the web owl symbol set
 * (components/brand/Owl.tsx / design/sketch-board.html). Gouache-and-ink fills, hand-inked
 * outlines, three variants sharing the same anatomy: hero, listener, stamp.
 */

const INK = '#1B1A2F';
const INDIGO = '#1E2A78';
const INDIGO_DEEP = '#141D56';
const INDIGO_SOFT = '#3244A6';
const CREAM = '#FBF1DE';
const BUTTER = '#F6CE5A';
const BUTTER_LIGHT = '#FCE085';
const MARIGOLD = '#F6A723';
const MARIGOLD_LIGHT = '#FFC64B';
const VERMILION = '#E4472B';
const VERMILION_DEEP = '#C7361C';
const LEAF = '#1E7A52';
const LEAF_DEEP = '#155C3D';
const LEAF_LIGHT = '#A9C862';
const BROWN = '#7A4B2A';
const BROWN_LIGHT = '#A66D3F';

interface SizeProps {
  size?: number;
}

function ButterBackdrop({ w, h }: { w: number; h: number }) {
  return (
    <>
      <Rect x={0} y={0} width={w} height={h} fill={BUTTER} />
      <Ellipse cx={w / 2} cy={h * 0.54} rx={w * 0.4} ry={h * 0.385} fill={BUTTER_LIGHT} opacity={0.68} />
    </>
  );
}

/**
 * The hero owl body (branch, leaves, wings, headphones, body, face, feet) in a 280 × 272
 * coordinate space. Exported as a plain group so scenes (e.g. OwlArch) can embed it in their own Svg.
 */
export function HeroOwlBody() {
  return (
    <>
      {/* Leaf sprig behind the branch */}
      <G transform="translate(226, 206) rotate(-14)">
        <Path d="M-10 18 Q2 4 14 -12" fill="none" stroke={LEAF_DEEP} strokeWidth={3} strokeLinecap="round" />
        <Path d="M2 6 C-12 0 -14 14 -2 18 C4 14 6 9 2 6 Z" fill={LEAF} stroke={INK} strokeWidth={2} />
        <Path d="M8 -2 C20 -6 22 8 10 12 C4 8 4 2 8 -2 Z" fill={LEAF} stroke={INK} strokeWidth={2} />
      </G>

      {/* Painted branch perch */}
      <Path
        d="M36 228 Q138 214 246 226 Q252 233 242 239 Q140 227 38 240 Q28 235 36 228 Z"
        fill={BROWN}
        stroke={INK}
        strokeWidth={3}
        strokeLinejoin="round"
      />
      <Path d="M62 231 Q136 222 216 229" fill="none" stroke={BROWN_LIGHT} strokeWidth={3} strokeLinecap="round" opacity={0.8} />
      <Path d="M52 225 C34 210 38 192 56 202 C60 212 58 221 52 225 Z" fill={LEAF} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      <Path d="M68 222 C74 202 92 204 86 220 C80 224 72 224 68 222 Z" fill={LEAF_DEEP} stroke={INK} strokeWidth={2.2} strokeLinejoin="round" />
      <Ellipse cx={140} cy={224} rx={48} ry={6} fill={INK} opacity={0.22} />

      {/* Left wing, raised cheerfully */}
      <G transform="translate(86, 146) rotate(-18)">
        <Path
          d="M6 -20 C-22 -14 -34 16 -22 44 C-14 58 4 56 14 40 C22 24 20 -10 6 -20 Z"
          fill={INDIGO_DEEP}
          stroke={INK}
          strokeWidth={3.2}
          strokeLinejoin="round"
        />
        <Path d="M4 -12 C-16 -6 -24 14 -16 34 C-9 44 2 42 8 30 C13 18 12 -4 4 -12 Z" fill={INDIGO} />
        <Path d="M-16 14 Q-6 20 2 12" fill="none" stroke={CREAM} strokeWidth={2.2} strokeLinecap="round" opacity={0.72} />
        <Path d="M-14 28 Q-4 34 4 26" fill="none" stroke={MARIGOLD_LIGHT} strokeWidth={2.2} strokeLinecap="round" opacity={0.85} />
        <Path d="M-9 40 Q-1 45 5 39" fill="none" stroke={CREAM} strokeWidth={2} strokeLinecap="round" opacity={0.68} />
      </G>

      {/* Right wing, tucked cozy */}
      <G transform="translate(194, 152) rotate(12)">
        <Path
          d="M-4 -18 C22 -10 34 20 22 48 C14 60 -4 56 -12 38 C-18 22 -16 -8 -4 -18 Z"
          fill={INDIGO_DEEP}
          stroke={INK}
          strokeWidth={3.2}
          strokeLinejoin="round"
        />
        <Path d="M-2 -10 C16 -4 24 18 15 36 C8 46 -2 44 -8 30 C-12 18 -10 -2 -2 -10 Z" fill={INDIGO} />
        <Path d="M16 16 Q6 22 -2 14" fill="none" stroke={CREAM} strokeWidth={2.2} strokeLinecap="round" opacity={0.72} />
        <Path d="M14 30 Q4 36 -4 28" fill="none" stroke={MARIGOLD_LIGHT} strokeWidth={2.2} strokeLinecap="round" opacity={0.85} />
      </G>

      {/* Headphone band arching over the head */}
      <Path d="M74 114 C72 44 208 44 206 114" fill="none" stroke={INK} strokeWidth={15} strokeLinecap="round" />
      <Path d="M74 114 C72 44 208 44 206 114" fill="none" stroke={INDIGO} strokeWidth={9} strokeLinecap="round" />
      <Path d="M84 96 C94 56 186 56 196 96" fill="none" stroke={CREAM} strokeWidth={2.4} strokeLinecap="round" opacity={0.55} />

      {/* Feathered ear tufts */}
      <Path d="M98 76 L80 48 L114 64 Z" fill={INDIGO} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <Path d="M98 70 L88 56 L106 64 Z" fill={MARIGOLD} />
      <Path d="M182 76 L200 48 L166 64 Z" fill={INDIGO} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <Path d="M182 70 L192 56 L174 64 Z" fill={MARIGOLD} />

      {/* Round body */}
      <Path
        d="M140 62 C92 62 68 96 68 144 C68 196 96 222 140 222 C184 222 212 196 212 144 C212 96 188 62 140 62 Z"
        fill={INDIGO}
        stroke={INK}
        strokeWidth={3.4}
        strokeLinejoin="round"
      />
      <Ellipse cx={140} cy={76} rx={34} ry={9} fill={INDIGO_SOFT} opacity={0.65} />

      {/* Marigold belly */}
      <Path
        d="M140 144 C102 144 88 168 92 196 C96 214 114 221 140 221 C166 221 184 214 188 196 C192 168 178 144 140 144 Z"
        fill={MARIGOLD}
        stroke={INK}
        strokeWidth={2.6}
      />
      <Ellipse cx={140} cy={186} rx={38} ry={28} fill={MARIGOLD_LIGHT} opacity={0.65} />

      {/* Scalloped belly feathers */}
      <Path d="M108 174 Q118 184 128 174 Q138 184 148 174 Q158 184 168 174" fill="none" stroke={INK} strokeWidth={2.3} strokeLinecap="round" />
      <Path d="M116 190 Q128 200 140 190 Q152 200 164 190" fill="none" stroke={VERMILION_DEEP} strokeWidth={2.4} strokeLinecap="round" />
      <Path d="M122 206 Q131 214 140 206 Q149 214 158 206" fill="none" stroke={CREAM} strokeWidth={2.4} strokeLinecap="round" />

      {/* Tiny folk star on chest */}
      <Path
        d="M140 149 L142.8 156.2 L150 159 L142.8 161.8 L140 169 L137.2 161.8 L130 159 L137.2 156.2 Z"
        fill={CREAM}
        stroke={INK}
        strokeWidth={2}
        strokeLinejoin="round"
      />

      {/* Cream heart-shaped facial disc */}
      <Path
        d="M140 94 C132 80 100 78 88 96 C78 112 86 142 114 148 C126 150 135 147 140 142 C145 147 154 150 166 148 C194 142 202 112 192 96 C180 78 148 80 140 94 Z"
        fill={CREAM}
        stroke={INK}
        strokeWidth={2.8}
        strokeLinejoin="round"
      />
      <Path d="M98 93 Q112 84 128 94" fill="none" stroke={MARIGOLD} strokeWidth={3} strokeLinecap="round" />
      <Path d="M152 94 Q168 84 182 93" fill="none" stroke={MARIGOLD} strokeWidth={3} strokeLinecap="round" />

      {/* Big expressive eyes */}
      <Circle cx={114} cy={116} r={19} fill="#FFFFFF" stroke={INK} strokeWidth={3} />
      <Circle cx={116} cy={117} r={11} fill={INK} />
      <Circle cx={116} cy={117} r={11} fill="none" stroke={INDIGO} strokeWidth={2.4} />
      <Circle cx={111.5} cy={112} r={4.2} fill="#FFFFFF" />
      <Circle cx={121} cy={121} r={2} fill={CREAM} />

      <Circle cx={166} cy={116} r={19} fill="#FFFFFF" stroke={INK} strokeWidth={3} />
      <Circle cx={164} cy={117} r={11} fill={INK} />
      <Circle cx={164} cy={117} r={11} fill="none" stroke={INDIGO} strokeWidth={2.4} />
      <Circle cx={159.5} cy={112} r={4.2} fill="#FFFFFF" />
      <Circle cx={169} cy={121} r={2} fill={CREAM} />

      {/* Rosy folk cheeks */}
      <Ellipse cx={96} cy={133} rx={6} ry={3.5} fill={VERMILION} opacity={0.34} />
      <Ellipse cx={184} cy={133} rx={6} ry={3.5} fill={VERMILION} opacity={0.34} />

      {/* Vermilion diamond beak */}
      <Path d="M140 120 L150 130 L140 142 L130 130 Z" fill={VERMILION} stroke={INK} strokeWidth={2.6} strokeLinejoin="round" />
      <Path d="M140 120 L149 130 L140 131 Z" fill={MARIGOLD} opacity={0.55} />

      {/* Oversized marigold ear cups */}
      <G transform="translate(68, 118)">
        <Rect x={-12} y={-22} width={24} height={44} rx={12} fill={MARIGOLD} stroke={INK} strokeWidth={3.2} />
        <Rect x={-6} y={-15} width={12} height={30} rx={6} fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={1.8} />
        <Circle cx={0} cy={0} r={3} fill={INDIGO} />
      </G>
      <G transform="translate(212, 118)">
        <Rect x={-12} y={-22} width={24} height={44} rx={12} fill={MARIGOLD} stroke={INK} strokeWidth={3.2} />
        <Rect x={-6} y={-15} width={12} height={30} rx={6} fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={1.8} />
        <Circle cx={0} cy={0} r={3} fill={INDIGO} />
      </G>

      {/* Tiny curved boom mic sweeping toward the beak */}
      <Path d="M206 136 Q192 154 156 144" fill="none" stroke={INK} strokeWidth={4.2} strokeLinecap="round" />
      <Path d="M206 136 Q192 154 156 144" fill="none" stroke={CREAM} strokeWidth={1.6} strokeLinecap="round" />
      <Ellipse cx={154} cy={143} rx={6} ry={4.5} transform="rotate(-14 154 143)" fill={VERMILION_DEEP} stroke={INK} strokeWidth={2.2} />

      {/* Perched feet */}
      <G fill={VERMILION} stroke={INK} strokeWidth={2.4} strokeLinejoin="round">
        <Path d="M114 218 Q112 228 117 228 Q121 228 121 219 Z" />
        <Path d="M123 218 Q122 229 127 229 Q131 229 130 218 Z" />
        <Path d="M150 218 Q149 229 154 229 Q158 229 157 218 Z" />
        <Path d="M159 218 Q159 228 164 228 Q168 228 166 218 Z" />
      </G>
    </>
  );
}

/**
 * Hero Ollie: perched on a painted branch, wings up, headphones on, looking curious.
 * viewBox 280 × 272. Pass backdrop={false} for a transparent scene.
 */
export function OllieHero({ size = 240, backdrop = true }: SizeProps & { backdrop?: boolean }) {
  return (
    <Svg width={size} height={(size * 272) / 280} viewBox="0 0 280 272">
      {backdrop ? (
        <>
          <ButterBackdrop w={280} h={272} />
          <Path d="M22 196 Q54 176 80 186 Q60 218 28 220 Z" fill={LEAF_LIGHT} opacity={0.48} />
          <Path d="M214 78 Q242 54 268 74 Q256 108 224 102 Z" fill={LEAF_LIGHT} opacity={0.45} />
          <Path
            d="M46 56 L49 64 L57 67 L49 70 L46 78 L43 70 L35 67 L43 64 Z"
            fill={CREAM}
            stroke={INK}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          <Path
            d="M232 48 L234.5 54 L240.5 56.5 L234.5 59 L232 65 L229.5 59 L223.5 56.5 L229.5 54 Z"
            fill={CREAM}
            stroke={INK}
            strokeWidth={1.6}
            strokeLinejoin="round"
          />
          <Circle cx={52} cy={112} r={4} fill={MARIGOLD} opacity={0.8} />
          <Circle cx={230} cy={166} r={4.5} fill={VERMILION} opacity={0.72} />
          <Circle cx={212} cy={36} r={3} fill={LEAF} opacity={0.7} />
        </>
      ) : null}
      <HeroOwlBody />
    </Svg>
  );
}

/** Listener owl body in a 260 × 280 coordinate space (close-up, leaning in, wing raised). */
export function ListenerOwlBody() {
  return (
    <G transform="translate(132, 166) rotate(-5)">
      {/* Headphone band */}
      <Path d="M-84 -24 C-86 -112 86 -112 84 -24" fill="none" stroke={INK} strokeWidth={19} strokeLinecap="round" />
      <Path d="M-84 -24 C-86 -112 86 -112 84 -24" fill="none" stroke={INDIGO} strokeWidth={11.5} strokeLinecap="round" />
      <Path d="M-72 -48 C-58 -96 58 -96 72 -48" fill="none" stroke={CREAM} strokeWidth={2.8} strokeLinecap="round" opacity={0.58} />

      {/* Ear tufts */}
      <Path d="M-50 -64 L-76 -102 L-28 -80 Z" fill={INDIGO} stroke={INK} strokeWidth={3.4} strokeLinejoin="round" />
      <Path d="M-48 -72 L-64 -92 L-38 -80 Z" fill={MARIGOLD} />
      <Path d="M50 -64 L76 -102 L28 -80 Z" fill={INDIGO} stroke={INK} strokeWidth={3.4} strokeLinejoin="round" />
      <Path d="M48 -72 L64 -92 L38 -80 Z" fill={MARIGOLD} />

      {/* Head and upper torso */}
      <Path
        d="M0 -84 C-60 -84 -86 -44 -86 16 C-86 80 -58 128 0 128 C58 128 86 80 86 16 C86 -44 60 -84 0 -84 Z"
        fill={INDIGO}
        stroke={INK}
        strokeWidth={3.8}
        strokeLinejoin="round"
      />
      <Ellipse cx={0} cy={-68} rx={40} ry={11} fill={INDIGO_SOFT} opacity={0.65} />

      {/* Marigold belly peeking at bottom */}
      <Path
        d="M0 32 C-48 32 -66 64 -62 114 C-46 126 -24 128 0 128 C24 128 46 126 62 114 C66 64 48 32 0 32 Z"
        fill={MARIGOLD}
        stroke={INK}
        strokeWidth={3}
      />
      <Path d="M-36 74 Q-20 88 -4 74 Q12 88 28 74" fill="none" stroke={INK} strokeWidth={2.6} strokeLinecap="round" />
      <Path d="M-28 96 Q-10 108 8 96 Q24 106 36 96" fill="none" stroke={VERMILION_DEEP} strokeWidth={2.6} strokeLinecap="round" />
      <Path
        d="M0 39 L3.2 47.2 L11.5 50.5 L3.2 53.8 L0 62 L-3.2 53.8 L-11.5 50.5 L-3.2 47.2 Z"
        fill={CREAM}
        stroke={INK}
        strokeWidth={2.2}
        strokeLinejoin="round"
      />

      {/* Facial disc */}
      <Path
        d="M0 -36 C-12 -54 -52 -56 -66 -32 C-80 -8 -68 28 -32 34 C-18 36 -7 33 0 26 C7 33 18 36 32 34 C68 28 80 -8 66 -32 C52 -56 12 -54 0 -36 Z"
        fill={CREAM}
        stroke={INK}
        strokeWidth={3.2}
        strokeLinejoin="round"
      />
      <Path d="M-54 -36 Q-34 -50 -14 -36" fill="none" stroke={MARIGOLD} strokeWidth={3.6} strokeLinecap="round" />
      <Path d="M14 -40 Q34 -54 54 -38" fill="none" stroke={MARIGOLD} strokeWidth={3.6} strokeLinecap="round" />

      {/* Curious eyes */}
      <Circle cx={-32} cy={-8} r={24} fill="#FFFFFF" stroke={INK} strokeWidth={3.4} />
      <Circle cx={-35} cy={-4} r={14} fill={INK} />
      <Circle cx={-35} cy={-4} r={14} fill="none" stroke={INDIGO} strokeWidth={2.8} />
      <Circle cx={-41} cy={-10} r={5.2} fill="#FFFFFF" />
      <Circle cx={-28} cy={2} r={2.4} fill={CREAM} />

      <Circle cx={32} cy={-8} r={24} fill="#FFFFFF" stroke={INK} strokeWidth={3.4} />
      <Circle cx={29} cy={-4} r={14} fill={INK} />
      <Circle cx={29} cy={-4} r={14} fill="none" stroke={INDIGO} strokeWidth={2.8} />
      <Circle cx={23} cy={-10} r={5.2} fill="#FFFFFF" />
      <Circle cx={36} cy={2} r={2.4} fill={CREAM} />

      {/* Rosy cheeks */}
      <Ellipse cx={-54} cy={14} rx={7.5} ry={4} fill={VERMILION} opacity={0.34} />
      <Ellipse cx={54} cy={14} rx={7.5} ry={4} fill={VERMILION} opacity={0.34} />

      {/* Vermilion beak */}
      <Path d="M0 -3 L12 10 L0 26 L-12 10 Z" fill={VERMILION} stroke={INK} strokeWidth={3} strokeLinejoin="round" />
      <Path d="M0 -3 L11 10 L0 11 Z" fill={MARIGOLD} opacity={0.55} />

      {/* Ear cups */}
      <G transform="translate(-88, -12)">
        <Rect x={-15} y={-28} width={30} height={56} rx={14} fill={MARIGOLD} stroke={INK} strokeWidth={3.6} />
        <Rect x={-8} y={-19} width={16} height={38} rx={8} fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={2} />
        <Circle cx={0} cy={0} r={3.6} fill={INDIGO} />
      </G>
      <G transform="translate(88, -12)">
        <Rect x={-15} y={-28} width={30} height={56} rx={14} fill={MARIGOLD} stroke={INK} strokeWidth={3.6} />
        <Rect x={-8} y={-19} width={16} height={38} rx={8} fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={2} />
        <Circle cx={0} cy={0} r={3.6} fill={INDIGO} />
      </G>

      {/* Raised listening wing */}
      <G transform="translate(74, 34) rotate(-26)">
        <Path
          d="M0 -24 C28 -18 42 14 26 42 C16 54 -4 48 -10 30 C-16 14 -12 -14 0 -24 Z"
          fill={INDIGO_DEEP}
          stroke={INK}
          strokeWidth={3.6}
          strokeLinejoin="round"
        />
        <Path d="M2 -14 C20 -8 30 14 18 32 C10 40 -2 36 -6 22 C-10 10 -6 -6 2 -14 Z" fill={INDIGO} />
        <Path d="M20 8 Q8 16 -1 8" fill="none" stroke={CREAM} strokeWidth={2.4} strokeLinecap="round" opacity={0.78} />
        <Path d="M18 22 Q7 29 -2 22" fill="none" stroke={MARIGOLD_LIGHT} strokeWidth={2.4} strokeLinecap="round" opacity={0.88} />
      </G>

      {/* Boom mic */}
      <Path d="M-82 14 Q-64 38 -20 26" fill="none" stroke={INK} strokeWidth={4.8} strokeLinecap="round" />
      <Path d="M-82 14 Q-64 38 -20 26" fill="none" stroke={CREAM} strokeWidth={1.8} strokeLinecap="round" />
      <Ellipse cx={-18} cy={25} rx={7} ry={5} transform="rotate(14 -18 25)" fill={VERMILION_DEEP} stroke={INK} strokeWidth={2.4} />
    </G>
  );
}

/**
 * Listener Ollie: close-up, leaning in, one wing raised, mic boom sweeps across.
 * viewBox 260 × 280.
 */
export function OllieListener({ size = 240, backdrop = true }: SizeProps & { backdrop?: boolean }) {
  return (
    <Svg width={size} height={(size * 280) / 260} viewBox="0 0 260 280">
      {backdrop ? (
        <>
          <ButterBackdrop w={260} h={280} />
          <Path d="M-8 66 Q32 48 56 76 Q30 100 -8 92 Z" fill={LEAF_LIGHT} opacity={0.45} />
          <Path d="M214 20 Q254 2 272 34 Q244 64 208 48 Z" fill={LEAF_LIGHT} opacity={0.45} />
          <Path
            d="M36 38 L39 45 L46 48 L39 51 L36 58 L33 51 L26 48 L33 45 Z"
            fill={CREAM}
            stroke={INK}
            strokeWidth={1.8}
            strokeLinejoin="round"
          />
          <Circle cx={222} cy={82} r={4} fill={VERMILION} opacity={0.68} />
        </>
      ) : null}
      <ListenerOwlBody />
    </Svg>
  );
}

/** Stamp Ollie: tiny face emblem used on Proof Cards and footers. viewBox 80 × 80. */
export function OllieStamp({ size = 44 }: SizeProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 80 80">
      <Circle cx={40} cy={40} r={40} fill={BUTTER} />
      <Path d="M15 39 C15 12 65 12 65 39" fill="none" stroke={INK} strokeWidth={6.5} strokeLinecap="round" />
      <Path d="M15 39 C15 12 65 12 65 39" fill="none" stroke={INDIGO} strokeWidth={3.4} strokeLinecap="round" />
      <Path d="M24 26 L16 14 L32 22 Z" fill={INDIGO} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      <Path d="M56 26 L64 14 L48 22 Z" fill={INDIGO} stroke={INK} strokeWidth={2.4} strokeLinejoin="round" />
      <Circle cx={40} cy={45} r={24} fill={INDIGO} stroke={INK} strokeWidth={2.8} />
      <Path
        d="M40 31 C36 25 22 25 18 35 C15 44 20 56 32 58 C36 59 38 57 40 55 C42 57 44 59 48 58 C60 56 65 44 62 35 C58 25 44 25 40 31 Z"
        fill={CREAM}
        stroke={INK}
        strokeWidth={2.2}
      />
      <Circle cx={30} cy={42} r={8} fill="#FFFFFF" stroke={INK} strokeWidth={2.2} />
      <Circle cx={31} cy={42.5} r={4.5} fill={INK} />
      <Circle cx={29} cy={40.5} r={1.8} fill="#FFFFFF" />
      <Circle cx={50} cy={42} r={8} fill="#FFFFFF" stroke={INK} strokeWidth={2.2} />
      <Circle cx={49} cy={42.5} r={4.5} fill={INK} />
      <Circle cx={47} cy={40.5} r={1.8} fill="#FFFFFF" />
      <Path d="M40 46 L45 52 L40 58 L35 52 Z" fill={VERMILION} stroke={INK} strokeWidth={2} strokeLinejoin="round" />
      <Rect x={9} y={33} width={11} height={20} rx={5.5} fill={MARIGOLD} stroke={INK} strokeWidth={2.4} />
      <Rect x={60} y={33} width={11} height={20} rx={5.5} fill={MARIGOLD} stroke={INK} strokeWidth={2.4} />
    </Svg>
  );
}

/**
 * Painted arch scene: a butter arch with a marigold ring holding Ollie, with a kite, a
 * marigold rosette and painted stars around it. The dominant hero object of Today / Ollie asks.
 * viewBox 320 × 312 (aspect preserved by width).
 */
const ARCH_PATH = 'M14 298 L14 154 A144 144 0 0 1 302 154 L302 298 Z';

export function OwlArch({
  width = 280,
  variant = 'hero',
  children,
}: {
  width?: number;
  variant?: 'hero' | 'listener';
  children?: React.ReactNode;
}) {
  const rawId = useId();
  const clipId = `arch${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const height = Math.round((width * 312) / 320);
  return (
    <Svg width={width} height={height} viewBox="0 0 320 312">
      <Defs>
        <ClipPath id={clipId}>
          <Path d={ARCH_PATH} />
        </ClipPath>
      </Defs>

      {/* Soft offset shadow card behind the arch */}
      <Path d="M24 304 L24 160 A144 144 0 0 1 312 160 L312 304 Z" fill={INK} opacity={0.32} />

      {/* Everything painted inside the arch */}
      <G clipPath={`url(#${clipId})`}>
        <Path d={ARCH_PATH} fill={BUTTER} />
        <Circle cx={158} cy={162} r={116} fill={BUTTER_LIGHT} opacity={0.72} />
        <Path d="M32 238 Q58 214 86 228 Q64 262 34 262 Z" fill={LEAF_LIGHT} opacity={0.5} />
        <Path d="M240 108 Q266 84 292 104 Q278 136 246 130 Z" fill={LEAF_LIGHT} opacity={0.48} />
        {variant === 'listener' ? (
          <G transform="translate(30, 44) scale(0.92)">
            <ListenerOwlBody />
          </G>
        ) : (
          <G transform="translate(25, 34) scale(0.965)">
            <HeroOwlBody />
          </G>
        )}
      </G>

      {/* Painted arch frame */}
      <Path d={ARCH_PATH} fill="none" stroke={MARIGOLD} strokeWidth={8} />
      <Path d={ARCH_PATH} fill="none" stroke={INK} strokeWidth={4.5} strokeLinejoin="round" />
      <Path d="M28 290 L28 156 A130 130 0 0 1 288 156 L288 290" fill="none" stroke={CREAM} strokeWidth={2.2} opacity={0.75} />

      {/* Kite top-right */}
      <G transform="translate(286, 30) rotate(14)">
        <Path d="M0 -14 L14 4 L0 24 L-14 4 Z" fill={VERMILION} stroke={INK} strokeWidth={2.2} strokeLinejoin="round" />
        <Path d="M0 -14 L14 4 L0 4 Z" fill={MARIGOLD} />
        <Path d="M-14 4 Q0 -2 14 4" fill="none" stroke={INK} strokeWidth={1.6} />
        <Path d="M0 24 Q8 34 -2 42" fill="none" stroke={CREAM} strokeWidth={2} strokeLinecap="round" />
      </G>

      {/* Marigold rosette on the left edge */}
      <G transform="translate(20, 92)">
        <Circle cx={0} cy={-9} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2.2} />
        <Circle cx={8.5} cy={-2.5} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2.2} />
        <Circle cx={5} cy={7.5} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2.2} />
        <Circle cx={-5} cy={7.5} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2.2} />
        <Circle cx={-8.5} cy={-2.5} r={7} fill={MARIGOLD} stroke={INK} strokeWidth={2.2} />
        <Circle cx={0} cy={1} r={5.2} fill={VERMILION_DEEP} stroke={INK} strokeWidth={2.2} />
      </G>

      {/* Painted stars */}
      <G transform="translate(44, 34)">
        <Path d="M0 -12 L3 -3.5 L11.5 0 L3 3.5 L0 12 L-3 3.5 L-11.5 0 L-3 -3.5 Z" fill={CREAM} stroke={INK} strokeWidth={1.8} strokeLinejoin="round" />
      </G>
      <G transform="translate(304, 140)">
        <Path d="M0 -9 L2.2 -2.6 L8.5 0 L2.2 2.6 L0 9 L-2.2 2.6 L-8.5 0 L-2.2 -2.6 Z" fill={MARIGOLD_LIGHT} stroke={INK} strokeWidth={1.6} strokeLinejoin="round" />
      </G>
      <Circle cx={296} cy={68} r={4} fill={CREAM} opacity={0.85} />
      <Circle cx={34} cy={150} r={3.5} fill={CREAM} opacity={0.8} />
      <Circle cx={120} cy={-2} r={3.5} fill={VERMILION} opacity={0.85} />
      {children}
    </Svg>
  );
}
