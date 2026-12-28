import React from 'react';
import {
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { colors, fonts } from '@/theme/tokens';

/**
 * Elo wordmark: lowercase Fraunces "elo" with the marigold sun dot.
 * Use cream on indigo/vermilion/leaf fields, ink on cream/paper.
 */
export function Wordmark({
  size = 34,
  color = colors.cream,
  dot = colors.marigold,
}: {
  size?: number;
  color?: string;
  dot?: string;
}) {
  const dotSize = Math.round(size * 0.24);
  return (
    <View style={styles.row} accessibilityRole="header" accessibilityLabel="Elo">
      <Text
        allowFontScaling={false}
        style={{
          fontFamily: fonts.display,
          fontWeight: '700',
          fontSize: size,
          lineHeight: Math.round(size * 1.04),
          letterSpacing: -size * 0.035,
          color,
        }}
      >
        elo
      </Text>
      <View
        style={{
          width: dotSize,
          height: dotSize,
          borderRadius: dotSize / 2,
          backgroundColor: dot,
          marginLeft: Math.max(1, size * 0.04),
          marginBottom: Math.round(size * 0.1),
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end' },
});
