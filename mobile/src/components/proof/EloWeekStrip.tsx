import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import type { EloWeekDay, EloWeekState } from '@/api/contracts';
import { Text } from '@/i18n/AppText';
import { colors, fonts } from '@/theme/tokens';

const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

const STATE_LABELS: Record<EloWeekState, string> = {
  rated: 'Elo change',
  flat: 'no Elo change',
  today: 'today, no proof yet',
  missed: 'missed',
  rest: 'rest',
  upcoming: 'upcoming',
};

export function formatEloDelta(delta: number): string {
  const rounded = Math.round(delta);
  if (rounded === 0) return '0';
  return rounded > 0 ? `+${rounded}` : `\u2212${Math.abs(rounded)}`;
}

function formatRating(rating: number): string {
  return Math.round(rating).toLocaleString('en-US');
}

function cellText(day: EloWeekDay): string {
  if (day.state === 'rated') return day.delta != null ? formatEloDelta(day.delta) : '0';
  if (day.state === 'flat') return '0';
  if (day.state === 'today') return 'today';
  if (day.state === 'missed') return 'miss';
  if (day.state === 'rest') return 'rest';
  return '\u00b7';
}

function cellTone(day: EloWeekDay): 'up' | 'down' | 'flat' {
  if (day.state !== 'rated' || day.delta == null) return 'flat';
  const rounded = Math.round(day.delta);
  if (rounded > 0) return 'up';
  if (rounded < 0) return 'down';
  return 'flat';
}

function cellAria(day: EloWeekDay): string {
  const label = DAY_LABELS[day.dayIndex] ?? '';
  if (day.state === 'rated' && day.delta != null) {
    return `${label} ${formatEloDelta(day.delta)} Elo`;
  }
  return `${label} ${STATE_LABELS[day.state]}`;
}

export interface EloWeekStripProps {
  week?: EloWeekDay[] | null;
  rating?: number | null;
  todayDelta?: number | null;
  label?: string;
  tint?: string;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * Daily Elo strip for mobile: signed rating changes Mon to Sun.
 * Card variant adds the Elo rating and today's change; compact variant replaces the
 * Today skill card's week status strip.
 */
export function EloWeekStrip({
  week,
  rating = null,
  todayDelta = null,
  label = 'Daily Elo',
  tint,
  compact = false,
  style,
  testID = 'elo-week-strip',
}: EloWeekStripProps) {
  if (!Array.isArray(week) || week.length === 0) return null;
  const cells = new Map<number, EloWeekDay>();
  for (const entry of week) {
    if (!entry) continue;
    const index = Number(entry.dayIndex);
    if (!Number.isInteger(index) || index < 0 || index > 6) continue;
    if (!cells.has(index)) cells.set(index, { ...entry, dayIndex: index });
  }
  const days = [...cells.values()].sort((a, b) => a.dayIndex - b.dayIndex);
  if (days.length === 0) return null;

  const showHead = !compact && rating != null && Number.isFinite(rating);
  const todayTone =
    todayDelta == null || Math.round(todayDelta) === 0
      ? 'flat'
      : todayDelta > 0
        ? 'up'
        : 'down';

  return (
    <View
      testID={testID}
      accessible={false}
      accessibilityLabel={label}
      style={[
        styles.wrap,
        compact ? styles.compact : null,
        tint ? { backgroundColor: tint } : null,
        style,
      ]}
    >
      {showHead ? (
        <View style={styles.head}>
          <View style={styles.ratingBlock}>
            <Text style={styles.ratingLabel}>Elo rating</Text>
            <View style={styles.ratingRow}>
              <Text style={styles.ratingValue}>{formatRating(rating as number)}</Text>
              {todayDelta != null && Number.isFinite(todayDelta) ? (
                <View
                  style={[
                    styles.todayPill,
                    todayTone === 'down'
                      ? styles.todayPillDown
                      : todayTone === 'flat'
                        ? styles.todayPillFlat
                        : null,
                  ]}
                >
                  <Text
                    style={[
                      styles.todayPillText,
                      todayTone === 'flat' ? styles.todayPillTextFlat : null,
                    ]}
                    numberOfLines={1}
                  >
                    {formatEloDelta(todayDelta)} today
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
          <Text style={styles.headHint}>Daily Elo</Text>
        </View>
      ) : null}
      <View style={styles.row} testID={`${testID}-row`}>
        {days.map((day) => {
          const dayLabel = DAY_LABELS[day.dayIndex] ?? '';
          const tone = cellTone(day);
          return (
            <View key={day.dayIndex} style={styles.day}>
              <Text
                style={[styles.dayLabel, day.today ? styles.dayLabelToday : null]}
                numberOfLines={1}
              >
                {dayLabel}
              </Text>
              <View
                testID={`${testID}-${day.dayIndex}`}
                accessible
                accessibilityRole="text"
                accessibilityLabel={cellAria(day)}
                style={[
                  styles.chip,
                  compact ? styles.chipCompact : null,
                  day.state === 'upcoming' ? styles.chipUpcoming : null,
                  day.state === 'rest' ? styles.chipRest : null,
                  day.state === 'missed' ? styles.chipMissed : null,
                  tone === 'up' ? styles.chipUp : null,
                  tone === 'down' ? styles.chipDown : null,
                  day.today ? styles.chipToday : null,
                ]}
              >
                <Text
                  style={[
                    styles.chipText,
                    compact ? styles.chipTextCompact : null,
                    tone === 'up' ? styles.chipTextUp : null,
                    tone === 'down' ? styles.chipTextDown : null,
                    day.state === 'flat' || day.state === 'rest' ? styles.chipTextMuted : null,
                    day.state === 'upcoming' ? styles.chipTextUpcoming : null,
                    day.state === 'missed' ? styles.chipTextDown : null,
                    day.state === 'missed' ? styles.chipTextSmall : null,
                    day.today ? styles.chipTextToday : null,
                  ]}
                  numberOfLines={1}
                >
                  {cellText(day)}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginTop: 10,
    gap: 6,
    paddingHorizontal: 8,
    paddingTop: 8,
    paddingBottom: 7,
    backgroundColor: colors.paper,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 10,
  },
  compact: {
    marginTop: 0,
    gap: 0,
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 9,
    backgroundColor: colors.cream,
    borderWidth: 0,
    borderRadius: 0,
    borderBottomWidth: 2,
    borderBottomColor: colors.ink,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  ratingBlock: { gap: 1, flexShrink: 1 },
  ratingLabel: {
    fontFamily: fonts.bold,
    fontSize: 8,
    lineHeight: 10,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.leafDeep,
  },
  ratingRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  ratingValue: {
    fontFamily: fonts.display,
    fontSize: 20,
    lineHeight: 22,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  todayPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.leaf,
  },
  todayPillDown: { backgroundColor: colors.vermilion },
  todayPillFlat: { backgroundColor: colors.paper },
  todayPillText: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    lineHeight: 12,
    color: colors.cream,
    fontVariant: ['tabular-nums'],
  },
  todayPillTextFlat: { color: colors.ink },
  headHint: {
    fontFamily: fonts.bold,
    fontSize: 8,
    lineHeight: 10,
    color: colors.inkSoft,
  },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 3 },
  day: { flex: 1, alignItems: 'center', gap: 2 },
  dayLabel: {
    fontFamily: fonts.semibold,
    fontSize: 8,
    lineHeight: 10,
    color: colors.inkSoft,
  },
  dayLabelToday: { fontFamily: fonts.bold, color: colors.ink },
  chip: {
    width: '100%',
    height: 22,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 2,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
  },
  chipCompact: { height: 24, borderRadius: 7 },
  chipUp: { backgroundColor: colors.leafSoft, borderColor: colors.leafDeep },
  chipDown: { backgroundColor: colors.vermilionSoft, borderColor: colors.vermilionDeep },
  chipMissed: { backgroundColor: colors.vermilionSoft, borderColor: colors.vermilionDeep },
  chipRest: { backgroundColor: colors.cream, borderColor: 'rgba(39,40,56,0.35)' },
  chipUpcoming: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: 'rgba(39,40,56,0.45)' },
  chipToday: { backgroundColor: colors.marigold, borderColor: colors.ink, borderStyle: 'solid' },
  chipText: {
    fontFamily: fonts.bold,
    fontSize: 9.5,
    lineHeight: 12,
    color: colors.ink,
    fontVariant: ['tabular-nums'],
  },
  chipTextCompact: { fontSize: 10.5 },
  chipTextUp: { color: colors.leafDeep },
  chipTextDown: { color: colors.vermilionDeep },
  chipTextMuted: { color: colors.inkSoft },
  chipTextUpcoming: { color: colors.inkMuted },
  chipTextSmall: { fontSize: 8.5 },
  chipTextToday: { color: colors.ink },
});
