import React from 'react';
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from 'react-native-svg';
import { colors } from '@/theme/tokens';

interface IconProps {
  size?: number;
  color?: string;
  strokeWidth?: number;
}

/** Ollie the Owl — original painted geometric mark (no AI face). */
export function OwlMark({ size = 64 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120">
      <Circle cx="60" cy="60" r="56" fill={colors.marigold} stroke={colors.ink} strokeWidth="4" />
      {/* headphones */}
      <Path d="M22 58 C22 22 98 22 98 58" fill="none" stroke={colors.ink} strokeWidth="10" strokeLinecap="round" />
      <Path d="M22 58 C22 28 98 28 98 58" fill="none" stroke={colors.indigo} strokeWidth="5.5" strokeLinecap="round" />
      <Rect x="14" y="52" width="16" height="24" rx="7" fill={colors.indigo} stroke={colors.ink} strokeWidth="3.5" />
      <Rect x="90" y="52" width="16" height="24" rx="7" fill={colors.indigo} stroke={colors.ink} strokeWidth="3.5" />
      {/* ear tufts */}
      <Path d="M30 42 L22 22 L44 32 Z" fill={colors.indigo} stroke={colors.ink} strokeWidth="3.5" strokeLinejoin="round" />
      <Path d="M90 42 L98 22 L76 32 Z" fill={colors.indigo} stroke={colors.ink} strokeWidth="3.5" strokeLinejoin="round" />
      {/* head/body */}
      <Path
        d="M60 30 C86 30 98 48 98 68 C98 90 82 104 60 104 C38 104 22 90 22 68 C22 48 34 30 60 30 Z"
        fill={colors.indigo}
        stroke={colors.ink}
        strokeWidth="4"
      />
      {/* belly */}
      <Path d="M60 78 C76 78 86 88 84 100 C78 104 70 105 60 105 C50 105 42 104 36 100 C34 88 44 78 60 78 Z" fill={colors.marigold} stroke={colors.ink} strokeWidth="3" />
      {/* eyes */}
      <Circle cx="45" cy="61" r="15" fill={colors.cream} stroke={colors.ink} strokeWidth="3.2" />
      <Circle cx="75" cy="61" r="15" fill={colors.cream} stroke={colors.ink} strokeWidth="3.2" />
      <Circle cx="47" cy="62" r="6" fill={colors.ink} />
      <Circle cx="73" cy="62" r="6" fill={colors.ink} />
      <Circle cx="49" cy="60" r="2" fill={colors.cream} />
      <Circle cx="75" cy="60" r="2" fill={colors.cream} />
      {/* beak */}
      <Path d="M60 68 L55 77 L60 82 L65 77 Z" fill={colors.vermilion} stroke={colors.ink} strokeWidth="2.6" strokeLinejoin="round" />
      {/* chest star */}
      <Path d="M60 86 L62 91 L67 91 L63 94 L65 99 L60 96 L55 99 L57 94 L53 91 L58 91 Z" fill={colors.cream} stroke={colors.ink} strokeWidth="1.6" strokeLinejoin="round" />
    </Svg>
  );
}

export function HomeIcon({ size = 24, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 11l9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill={colors.marigold} stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
      <Path d="M9 22v-7h6v7" fill={colors.cream} stroke={color} strokeWidth={strokeWidth} strokeLinejoin="round" />
    </Svg>
  );
}

export function CrewIcon({ size = 24, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="9" cy="8" r="3.4" fill={colors.cream} />
      <Path d="M3 20c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5" fill={colors.skySoft} />
      <Circle cx="17" cy="9" r="2.5" fill={colors.cream} />
      <Path d="M16 14.8c2.7.2 5 2 5 4.7" />
    </Svg>
  );
}

export function MicIcon({ size = 26, color = colors.cream, strokeWidth = 2.3 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="9" y="3" width="6" height="11" rx="3" fill={color} stroke="none" />
      <Path d="M5 11a7 7 0 0 0 14 0" />
      <Line x1="12" y1="18" x2="12" y2="21.5" />
      <Line x1="8.5" y1="21.5" x2="15.5" y2="21.5" />
    </Svg>
  );
}

export function SkillsIcon({ size = 24, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Rect x="4" y="4" width="7" height="16" rx="1.5" fill={colors.marigold} />
      <Rect x="13" y="7" width="7" height="13" rx="1.5" fill={colors.leafSoft} />
      <Line x1="13" y1="11" x2="20" y2="11" />
      <Line x1="13" y1="15" x2="20" y2="15" />
    </Svg>
  );
}

export function YouIcon({ size = 24, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Circle cx="12" cy="8" r="4" fill={colors.marigoldSoft} />
      <Path d="M4 21c0-4 3.6-6.5 8-6.5s8 2.5 8 6.5" fill={colors.vermilionSoft} />
    </Svg>
  );
}

export function BackIcon({ size = 22, color = colors.ink, strokeWidth = 2.6 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M15 5l-7 7 7 7" />
    </Svg>
  );
}

export function ChevronRightIcon({ size = 20, color = colors.ink, strokeWidth = 2.4 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M9 5l7 7-7 7" />
    </Svg>
  );
}

export function ClockIcon({ size = 20, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="8.5" fill={colors.cream} stroke={color} strokeWidth={strokeWidth} />
      <Path
        d="M12 7.5V12l3.2 2"
        fill="none"
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CheckIcon({ size = 18, color = colors.ink, strokeWidth = 3 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M5 12.5l4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function PlusIcon({ size = 20, color = colors.ink, strokeWidth = 2.6 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round">
      <Path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function CameraIcon({ size = 20, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" fill={colors.cream} />
      <Circle cx="12" cy="13" r="3.5" fill={colors.marigoldSoft} />
    </Svg>
  );
}

export function VolumeIcon({ size = 20, color = colors.ink, strokeWidth = 2.2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M4 9.5h4l5-4v13l-5-4H4z" fill={colors.marigold} />
      <Path d="M16 8.5a5 5 0 0 1 0 7" />
      <Path d="M18.5 6a8.5 8.5 0 0 1 0 12" />
    </Svg>
  );
}

export function CloseIcon({ size = 22, color = colors.ink, strokeWidth = 2.6 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={strokeWidth} strokeLinecap="round">
      <Path d="M6 6l12 12M18 6L6 18" />
    </Svg>
  );
}

/** Small painted rosette used as a decorative seal. */
export function Rosette({ size = 28, color = colors.marigold, center = colors.ink }: { size?: number; color?: string; center?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40">
      <G>
        <Path d="M20 3 L24 9 L31 8 L31 15 L37 20 L31 25 L31 32 L24 31 L20 37 L16 31 L9 32 L9 25 L3 20 L9 15 L9 8 L16 9 Z" fill={color} stroke={center} strokeWidth="2.4" strokeLinejoin="round" />
        <Circle cx="20" cy="20" r="5" fill={colors.cream} stroke={center} strokeWidth="2.2" />
      </G>
    </Svg>
  );
}

/** Painted leaf check for done days. */
export function LeafCheck({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      <Path d="M2.5 12.5 C2 6.5 6.5 2.5 17 2.5 C16.5 12 12 17 6 16.5 C4 16.3 2.8 14.8 2.5 12.5 Z" fill={colors.leaf} stroke={colors.ink} strokeWidth="2" strokeLinejoin="round" />
      <Path d="M6 10.2 L8.8 12.8 L13.4 6.8" fill="none" stroke={colors.cream} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export { Ellipse };
