import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { colors } from '@/theme/tokens';
import {
  DAY_TOGGLES,
  MAX_MINUTES,
  MIN_MINUTES,
  MINUTE_STEP,
  buildTimeOptions,
  formatTimeLabel,
  type SkillPlan,
} from '@/lib/format';
import { Txt } from './ui';

/** Editable per-skill schedule controls used in the Skill plan sheet. */
export function PlanEditorFields({
  plan,
  onChange,
  skillName,
}: {
  plan: SkillPlan;
  onChange: (next: SkillPlan) => void;
  skillName?: string;
}) {
  const [dayWarning, setDayWarning] = useState(false);

  const toggleDay = (dayIndex: number) => {
    const next = [...plan.daysOfWeek];
    const wasOn = next[dayIndex];
    const count = next.filter(Boolean).length;
    if (wasOn && count <= 2) {
      setDayWarning(true);
      return;
    }
    setDayWarning(false);
    next[dayIndex] = !wasOn;
    onChange({ ...plan, daysOfWeek: next });
  };

  const stepMinutes = (dir: 1 | -1) => {
    const next = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, plan.minutesTarget + dir * MINUTE_STEP));
    onChange({ ...plan, minutesTarget: next });
  };

  const stepTime = (dir: 1 | -1) => {
    const options = buildTimeOptions(plan.preferredTime).map((o) => o.value);
    const index = options.indexOf(plan.preferredTime);
    const nextIndex = Math.min(options.length - 1, Math.max(0, (index === -1 ? 0 : index) + dir));
    onChange({ ...plan, preferredTime: options[nextIndex] });
  };

  return (
    <View>
      <Txt variant="label" style={styles.label}>
        Practice days
      </Txt>
      <View style={styles.daysRow}>
        {DAY_TOGGLES.map((day) => {
          const on = plan.daysOfWeek[day.index] === true;
          return (
            <Pressable
              key={day.index}
              accessibilityRole="button"
              accessibilityLabel={day.long}
              accessibilityState={{ selected: on }}
              onPress={() => toggleDay(day.index)}
              style={[styles.dayBtn, on && styles.dayBtnOn]}
            >
              <Txt variant="label" color={on ? colors.ink : colors.inkSoft}>
                {day.short[0]}
              </Txt>
            </Pressable>
          );
        })}
      </View>
      {dayWarning ? (
        <Txt variant="small" color={colors.vermilionDeep} style={{ marginTop: 6 }}>
          Keep at least 2 practice days.
        </Txt>
      ) : null}

      <View style={styles.split}>
        <View style={styles.col}>
          <Txt variant="label" style={styles.label}>
            Minutes
          </Txt>
          <View style={styles.stepper}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fewer minutes"
              onPress={() => stepMinutes(-1)}
              disabled={plan.minutesTarget <= MIN_MINUTES}
              style={[styles.stepBtn, plan.minutesTarget <= MIN_MINUTES && { opacity: 0.35 }]}
            >
              <Txt variant="subhead" style={styles.stepGlyph}>
                −
              </Txt>
            </Pressable>
            <Txt variant="bodyMedium" style={styles.stepValue}>
              {plan.minutesTarget} min
            </Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="More minutes"
              onPress={() => stepMinutes(1)}
              disabled={plan.minutesTarget >= MAX_MINUTES}
              style={[styles.stepBtn, plan.minutesTarget >= MAX_MINUTES && { opacity: 0.35 }]}
            >
              <Txt variant="subhead" style={styles.stepGlyph}>
                +
              </Txt>
            </Pressable>
          </View>
        </View>
        <View style={styles.col}>
          <Txt variant="label" style={styles.label}>
            Time (IST)
          </Txt>
          <View style={styles.stepper}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Earlier time"
              onPress={() => stepTime(-1)}
              style={styles.stepBtn}
            >
              <Txt variant="subhead" style={styles.stepGlyph}>
                −
              </Txt>
            </Pressable>
            <Txt variant="bodyMedium" style={styles.stepValue}>
              {formatTimeLabel(plan.preferredTime)}
            </Txt>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Later time"
              onPress={() => stepTime(1)}
              style={styles.stepBtn}
            >
              <Txt variant="subhead" style={styles.stepGlyph}>
                +
              </Txt>
            </Pressable>
          </View>
        </View>
      </View>

      <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 12 }}>
        Changes apply from the next Proof Day
        {skillName ? ` for ${skillName}` : ''}.
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: 6 },
  daysRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 5 },
  dayBtn: {
    flex: 1,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBtnOn: { backgroundColor: colors.marigold },
  split: { flexDirection: 'row', gap: 12, marginTop: 14 },
  col: { flex: 1 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 4,
    height: 46,
  },
  stepBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  stepGlyph: { fontSize: 19, lineHeight: 21 },
  stepValue: { fontSize: 13.5 },
});
