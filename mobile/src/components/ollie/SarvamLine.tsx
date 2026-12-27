import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '@/theme/tokens';
import { SARVAM_ATTRIBUTION } from '@/lib/ollie';

/**
 * Explicit Sarvam stack credit shown in Ollie surfaces (chat sheet, onboarding, receipt):
 * "Powered by Sarvam — Saaras hears · 105B thinks · Prism scores · Bulbul speaks".
 */
export function SarvamLine({ dark = false, testID = 'sarvam-line' }: { dark?: boolean; testID?: string }) {
  return (
    <View style={styles.wrap} testID={testID}>
      <Text style={[styles.text, dark ? styles.dark : null]} numberOfLines={2}>
        {SARVAM_ATTRIBUTION}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8 },
  text: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 15, color: colors.inkMuted, textAlign: 'center', letterSpacing: 0.1 },
  dark: { color: 'rgba(251,241,222,0.78)' },
});
