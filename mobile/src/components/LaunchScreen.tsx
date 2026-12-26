import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, fonts } from '@/theme/tokens';
import { OwlMark } from './icons';

/** Branded splash / boot state used while fonts and the session restore. */
export function LaunchScreen({ label = 'Opening Elo…' }: { label?: string }) {
  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.center}>
        <OwlMark size={108} />
        <Text style={styles.wordmark}>Elo</Text>
        <Text style={styles.tagline}>Your daily proof, rated.</Text>
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.indigo} size="small" />
          <Text style={styles.label}>{label}</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  wordmark: {
    fontFamily: fonts.display,
    fontSize: 48,
    lineHeight: 52,
    color: colors.ink,
    marginTop: 8,
  },
  tagline: {
    fontFamily: fonts.displayItalic,
    fontSize: 18,
    lineHeight: 24,
    color: colors.inkSoft,
    marginTop: 2,
  },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 30 },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.inkSoft },
});
