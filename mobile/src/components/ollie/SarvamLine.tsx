import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '@/theme/tokens';
import { SARVAM_ATTRIBUTION } from '@/lib/ollie';

/**
 * Explicit Sarvam stack credit shown in Ollie surfaces (chat sheet, onboarding, receipt):
 * "Powered by Sarvam — Saaras hears · 105B thinks · Prism scores · Bulbul speaks".
 */
export function SarvamLine({ dark = false, testID = 'sarvam-line' }: { dark?: boolean; testID?: string }) {
  /* Two balanced lines: "Powered by Sarvam" on the lead line, the four steps on one compact
     line below — avoids the orphaned "Bulbul speaks" wrap on 360dp screens. */
  const [lead, ...rest] = SARVAM_ATTRIBUTION.split(' — ');
  const steps = rest.join(' — ');
  return (
    <View style={styles.wrap} testID={testID}>
      {steps ? (
        <>
          <Text style={[styles.lead, dark ? styles.dark : null]} numberOfLines={1}>
            {lead}
          </Text>
          <Text style={[styles.steps, dark ? styles.dark : null]} numberOfLines={2}>
            {steps}
          </Text>
        </>
      ) : (
        <Text style={[styles.steps, dark ? styles.dark : null]} numberOfLines={2}>
          {SARVAM_ATTRIBUTION}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: 5, paddingHorizontal: 6 },
  lead: {
    fontFamily: fonts.bold,
    fontSize: 10,
    lineHeight: 13,
    letterSpacing: 0.5,
    color: colors.inkSoft,
    textAlign: 'center',
  },
  steps: {
    fontFamily: fonts.semibold,
    fontSize: 10,
    lineHeight: 14,
    color: colors.inkSoft,
    textAlign: 'center',
  },
  dark: { color: 'rgba(251,241,222,0.86)' },
});
