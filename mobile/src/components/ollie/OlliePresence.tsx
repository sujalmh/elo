import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts, shadows } from '@/theme/tokens';
import { OllieListener } from '@/components/painted/Ollie';
import { PulseRings, WaveBars } from '@/components/painted/Motion';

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
 * Painted Ollie presence used across the app (chat sheet, onboarding, Today hero).
 * Shows the listening owl inside a butter plate with pulse rings while listening/speaking,
 * a waveform while his Bulbul voice is playing, and a live tone label underneath.
 */
export function OlliePresence({
  state,
  size = 104,
  label,
  caption,
  dark = false,
  testID = 'ollie-presence',
}: {
  state: OllieState;
  size?: number;
  /** Override the tone label (defaults to "Ollie is listening…" etc.). */
  label?: string;
  /** Optional second line, e.g. the skill context. */
  caption?: string;
  dark?: boolean;
  testID?: string;
}) {
  const tone = label ?? STATE_LABELS[state];
  const active = state === 'listening' || state === 'speaking';
  const ringSize = size + 44;
  return (
    <View style={styles.wrap} testID={testID} accessibilityLabel={`${tone}${caption ? `. ${caption}` : ''}`}>
      <View style={[styles.stage, { width: ringSize, height: ringSize }]}>
        <View style={styles.rings} pointerEvents="none">
          <PulseRings active={active} size={ringSize} color={state === 'listening' ? colors.vermilion : colors.marigold} />
        </View>
        <View style={[styles.plate, { width: size, height: size, borderRadius: size / 2 }]}>
          <OllieListener size={size * 0.86} backdrop={false} />
        </View>
      </View>
      <View style={styles.labelRow}>
        <View style={[styles.dot, { backgroundColor: state === 'idle' ? colors.leaf : colors.vermilion }]} />
        <Text style={[styles.label, dark ? styles.labelDark : null]} numberOfLines={1}>
          {tone}
        </Text>
        {state === 'speaking' ? (
          <WaveBars active bars={9} height={16} barWidth={3} gap={2.5} color={dark ? 'rgba(251,241,222,0.6)' : colors.inkMuted} activeColor={colors.marigold} />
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

const styles = StyleSheet.create({
  wrap: { alignItems: 'center' },
  stage: { alignItems: 'center', justifyContent: 'center' },
  rings: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  plate: {
    backgroundColor: colors.butter,
    borderWidth: 2.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    ...shadows.card,
  },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  dot: { width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: colors.ink },
  label: { fontFamily: fonts.bold, fontSize: 13, color: colors.ink, letterSpacing: 0.2 },
  labelDark: { color: colors.cream },
  caption: { fontFamily: fonts.medium, fontSize: 12, color: colors.inkSoft, marginTop: 2 },
  captionDark: { color: 'rgba(251,241,222,0.82)' },
});
