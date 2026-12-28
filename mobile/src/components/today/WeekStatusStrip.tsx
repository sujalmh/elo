import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { SkillSummary } from '@/api/contracts';
import { Text } from '@/i18n/AppText';
import { CheckIcon, CloseIcon } from '@/components/icons';
import { Star4 } from '@/components/painted/Motifs';
import { colors, fonts } from '@/theme/tokens';
import { DAY_TOGGLES } from '@/lib/format';
import { parseProofDateUtcMs, weekStatusCells, type WeekDayState } from '@/lib/weekStatus';

const STATE_A11Y: Record<WeekDayState, string> = {
  done: 'done',
  missed: 'missed',
  'today-done': 'done today',
  today: 'today',
  rest: 'rest day',
  upcoming: 'upcoming',
};

/**
 * Painted Monday→Sunday week strip for a skill card: leaf checks for practised days,
 * vermilion crosses for missed scheduled days, butter star + ink halo for today, faint dash
 * for rest days and outlined cream tokens for upcoming scheduled days.
 */
export function WeekStatusStrip({
  skill,
  proofDate,
  tint,
}: {
  skill: SkillSummary;
  proofDate: string | null | undefined;
  /** Optional soft pastel strip background (skill theme soft tint). */
  tint?: string;
}) {
  const cells = weekStatusCells(skill, proofDate);
  const proofMs = parseProofDateUtcMs(proofDate);
  return (
    <View
      style={[styles.strip, tint ? { backgroundColor: tint } : null]}
      testID={`today-week-${skill.id}`}
    >
      <View style={styles.row} testID={`today-skill-days-${skill.id}`}>
        {cells.map((cell) => {
          const day = DAY_TOGGLES[cell.dayIndex];
          const label = day?.short ?? '';
          const isTodayCol = proofMs != null && cell.dateMs === proofMs;
          const isRest = cell.state === 'rest';
          const isTodayState = cell.state === 'today' || cell.state === 'today-done';
          return (
            <View key={cell.dayIndex} style={styles.col}>
              <Text
                style={[
                  styles.label,
                  isTodayCol && styles.labelToday,
                  isRest && !isTodayCol && styles.labelRest,
                ]}
                numberOfLines={1}
              >
                {label}
              </Text>
              <View
                testID={`today-week-${skill.id}-${cell.dayIndex}`}
                accessible
                accessibilityRole="text"
                accessibilityLabel={`${label} ${STATE_A11Y[cell.state]}`}
                style={styles.slot}
              >
                {isTodayState ? <View pointerEvents="none" style={styles.halo} /> : null}
                {cell.state === 'rest' ? (
                  <View style={styles.tokenRest}>
                    <View style={styles.restDash} />
                  </View>
                ) : cell.state === 'done' || cell.state === 'today-done' ? (
                  <View style={[styles.token, styles.tokenDone, styles.tokenShadow]}>
                    <CheckIcon size={13} color={colors.cream} strokeWidth={3.2} />
                  </View>
                ) : cell.state === 'missed' ? (
                  <View style={[styles.token, styles.tokenMissed, styles.tokenShadow]}>
                    <CloseIcon size={12} color={colors.vermilionDeep} strokeWidth={3.2} />
                  </View>
                ) : cell.state === 'today' ? (
                  <View style={[styles.token, styles.tokenToday, styles.tokenShadow]}>
                    <Star4 size={12} color={colors.cream} stroke={colors.ink} strokeWidth={2} />
                  </View>
                ) : (
                  <View style={[styles.token, styles.tokenUpcoming]} />
                )}
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  strip: {
    backgroundColor: colors.cream,
    borderBottomWidth: 2,
    borderBottomColor: colors.ink,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 9,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  col: { flex: 1, alignItems: 'center' },
  label: {
    fontFamily: fonts.semibold,
    fontSize: 9.5,
    lineHeight: 12,
    letterSpacing: 0.2,
    color: colors.inkSoft,
  },
  labelToday: { fontFamily: fonts.bold, color: colors.ink },
  labelRest: { color: colors.inkMuted },
  slot: {
    width: 32,
    height: 32,
    marginTop: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  halo: {
    position: 'absolute',
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2.5,
    borderColor: colors.ink,
  },
  token: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tokenShadow: { boxShadow: '1.5px 1.5px 0px #272838' },
  tokenDone: { backgroundColor: colors.leaf, borderWidth: 2 },
  tokenMissed: { backgroundColor: colors.vermilionSoft },
  tokenToday: { backgroundColor: colors.butter, borderWidth: 2 },
  tokenUpcoming: { backgroundColor: colors.cream, borderColor: colors.inkSoft },
  tokenRest: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: 'rgba(39,40,56,0.24)',
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  restDash: {
    width: 8,
    height: 2,
    borderRadius: 1,
    backgroundColor: 'rgba(39,40,56,0.32)',
  },
});
