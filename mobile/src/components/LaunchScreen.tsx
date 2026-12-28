import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, fonts } from '@/theme/tokens';
import { OwlArch } from './painted/Ollie';
import { FieldDecor } from './painted/Scenes';
import { PopIn, Reveal } from './painted/Motion';
import { Wordmark } from './painted/Wordmark';

/** Branded boot state: painted butter field, Ollie in his arch and the elo wordmark. */
export function LaunchScreen({ label = 'Opening Elo…' }: { label?: string }) {
  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      <FieldDecor tone="butter" />
      <View style={styles.center}>
        <Reveal delay={20} y={10}>
          <Wordmark size={44} color={colors.ink} dot={colors.vermilion} />
        </Reveal>
        <PopIn delay={80} from={0.86} style={{ marginTop: 6 }}>
          <OwlArch width={250} />
        </PopIn>
        <Reveal delay={220} y={8}>
          <Text style={styles.tagline}>Your daily proof, rated.</Text>
        </Reveal>
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.ink} size="small" />
          <Text style={styles.label}>{label}</Text>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F6CE5A' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 28 },
  tagline: {
    fontFamily: fonts.displayItalic,
    fontSize: 19,
    lineHeight: 25,
    color: colors.ink,
    marginTop: 8,
    textAlign: 'center',
  },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 20 },
  label: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.ink, opacity: 0.8 },
});
