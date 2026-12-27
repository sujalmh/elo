import React, { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { createActivity, getContact } from '@/api/endpoints';
import type { ActivityKind, CreateActivityRequest } from '@/api/contracts';
import { skillTheme } from '@/theme/skillTheme';
import { colors, shadows } from '@/theme/tokens';
import {
  Btn,
  Card,
  Chip,
  ErrorBanner,
  Field,
  Screen,
  ToggleRow,
  Txt,
  TopBar,
} from '@/components/ui';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { formatTimeLabel } from '@/lib/format';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface DayOption {
  key: string;
  weekday: string;
  dayNum: number;
  month: string;
  offset: number;
}

function istDayOptions(count = 10): DayOption[] {
  const shiftedNow = Date.now() + 5.5 * 3_600_000;
  const out: DayOption[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    const d = new Date(shiftedNow + offset * 86_400_000);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    out.push({
      key: `${y}-${m}-${day}`,
      weekday: WEEKDAYS[d.getUTCDay()],
      dayNum: d.getUTCDate(),
      month: MONTHS[d.getUTCMonth()],
      offset,
    });
  }
  return out;
}

function timeOptions(): string[] {
  const out: string[] = [];
  for (let mins = 6 * 60; mins <= 21 * 60 + 45; mins += 15) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    out.push(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  }
  return out;
}

function istNowMinutes(): number {
  const shifted = new Date(Date.now() + 5.5 * 3_600_000);
  return shifted.getUTCHours() * 60 + shifted.getUTCMinutes();
}

/** Pick a sensible default day + time: preferred time if still ahead today, else next slot. */
function initialSchedule(preferred: string, options: string[]): { day: number; time: string } {
  const now = istNowMinutes();
  const pref = options.includes(preferred) ? preferred : options[0];
  const prefMins = Number(pref.slice(0, 2)) * 60 + Number(pref.slice(3, 5));
  if (prefMins >= now + 20) return { day: 0, time: pref };
  const next = options.find((value) => {
    const mins = Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
    return mins >= now + 30;
  });
  if (next) return { day: 0, time: next };
  return { day: 1, time: options[0] };
}

export default function ActivityNewScreen() {
  const params = useLocalSearchParams<{ kind?: string; skillId?: string }>();
  const { bootstrap } = useAuth();
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);
  const times = useMemo(() => timeOptions(), []);
  const days = useMemo(() => istDayOptions(10), []);

  const initialKind: ActivityKind = params.kind === 'group' ? 'group' : 'skill';
  const initialSkill =
    skills.find((s) => s.id === params.skillId) ??
    skills.find((s) => s.id === bootstrap?.today?.skillId) ??
    skills.find((s) => s.isSelected) ??
    skills[0] ??
    null;

  const [kind, setKind] = useState<ActivityKind>(initialKind);
  const [skillId, setSkillId] = useState<string>(initialSkill?.id ?? '');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [dayIndex, setDayIndex] = useState<number>(() => {
    const pref = initialKind === 'skill' ? initialSkill?.plan.preferredTime ?? '19:00' : '19:00';
    return initialSchedule(pref, times).day;
  });
  const [time, setTime] = useState<string>(() => {
    const pref = initialKind === 'skill' ? initialSkill?.plan.preferredTime ?? '19:00' : '19:00';
    return initialSchedule(pref, times).time;
  });
  const [duration, setDuration] = useState(20);
  const [callReminder, setCallReminder] = useState(false);
  const [leadMinutes, setLeadMinutes] = useState<0 | 10 | 30>(30);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** null = still checking; true only when a callable phone + consent + reminders are saved in You. */
  const [callReady, setCallReady] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    getContact()
      .then((res) => {
        if (alive) setCallReady(res.contact.callable === true);
      })
      .catch(() => {
        if (alive) setCallReady(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const canCall = callReady === true;
  /* Call reminders stay off until a phone + consent exist; the switch is disabled until then. */
  const wantsCall = callReminder && canCall;

  const chosenSkill = skills.find((s) => s.id === skillId) ?? initialSkill;
  const selectedDay = days[dayIndex] ?? days[0];
  const timeIdx = Math.max(0, times.indexOf(time));

  const stepTime = (dir: 1 | -1) => {
    const next = Math.min(times.length - 1, Math.max(0, timeIdx + dir));
    setTime(times[next]);
    if (error) setError(null);
  };

  const stepDuration = (dir: 1 | -1) => {
    setDuration((d) => Math.min(120, Math.max(5, d + dir * 5)));
  };

  const switchKind = (next: ActivityKind) => {
    if (busy || next === kind) return;
    setKind(next);
    setError(null);
  };

  const submit = async () => {
    if (busy) return;
    setError(null);
    const cleanTitle = title.trim().replace(/\s+/g, ' ');
    if (kind === 'group' && cleanTitle.length < 1) {
      setError('Add a short title for the Crew activity.');
      return;
    }
    if (kind === 'skill' && !chosenSkill) {
      setError('Pick a skill for this activity.');
      return;
    }
    if (!selectedDay) {
      setError('Pick a day.');
      return;
    }
    const startsAt = `${selectedDay.key}T${time}:00+05:30`;
    if (new Date(startsAt).getTime() <= Date.now()) {
      setError('Pick a time in the future.');
      return;
    }
    const body: CreateActivityRequest = {
      kind,
      startsAt,
      durationMinutes: duration,
      callReminder: wantsCall,
      ...(cleanTitle ? { title: cleanTitle } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(kind === 'skill' && chosenSkill ? { skillId: chosenSkill.id } : {}),
      ...(wantsCall ? { callLeadMinutes: kind === 'group' ? leadMinutes : 0 } : {}),
    };
    setBusy(true);
    try {
      await createActivity(body);
      if (router.canGoBack()) router.back();
      else router.replace(kind === 'group' ? ('/crew' as never) : ('/' as never));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  const v = chosenSkill ? skillTheme(chosenSkill.themeKey) : null;

  return (
    <Screen scroll={false} contentStyle={{ paddingHorizontal: 0 }}>
      <TopBar title="Plan an activity" />
      {/* Edge-to-edge Android doesn't resize for the keyboard, so pad on both platforms. */}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <Txt variant="title">What are you planning?</Txt>
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 4 }}>
            One-off sessions nudge you at the right time. Crew activities let everyone say if they&apos;re in.
          </Txt>

          <View style={styles.kindRow}>
            <Chip
              label="Skill session"
              selected={kind === 'skill'}
              onPress={() => switchKind('skill')}
              tone="marigold"
              style={{ flex: 1, justifyContent: 'center' }}
            />
            <Chip
              label="Crew activity"
              selected={kind === 'group'}
              onPress={() => switchKind('group')}
              tone="marigold"
              style={{ flex: 1, justifyContent: 'center' }}
            />
          </View>

          {error ? <ErrorBanner message={error} /> : null}

          {kind === 'skill' ? (
            <View style={{ marginBottom: 14 }}>
              <Txt variant="label" style={{ marginBottom: 8 }}>
                Skill
              </Txt>
              {chosenSkill && v ? (
                <View style={[styles.skillPreview, { backgroundColor: v.soft }]}>
                  <View style={[styles.skillTile, { backgroundColor: v.bg }]}>
                    <SkillGlyph icon={chosenSkill.icon} size={26} />
                  </View>
                  <View style={styles.flex}>
                    <Txt variant="subhead">{chosenSkill.name}</Txt>
                    <Txt variant="small" color={colors.inkSoft}>
                      Planned at {formatTimeLabel(chosenSkill.plan.preferredTime)} · {chosenSkill.plan.minutesTarget} min
                    </Txt>
                  </View>
                </View>
              ) : null}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.skillChips}>
                {skills.map((s) => {
                  const active = s.id === chosenSkill?.id;
                  const sv = skillTheme(s.themeKey);
                  return (
                    <Pressable
                      key={s.id}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        setSkillId(s.id);
                        if (error) setError(null);
                      }}
                      style={[
                        styles.skillChip,
                        active ? { backgroundColor: sv.bg } : { backgroundColor: colors.cream },
                      ]}
                    >
                      <View style={styles.skillOptionGlyph}>
                        <SkillGlyph icon={s.icon} size={20} />
                      </View>
                      <Txt variant="label" color={active ? sv.ink : colors.ink} numberOfLines={1}>
                        {s.name}
                      </Txt>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          <Field
            label={kind === 'group' ? 'Activity title' : 'Title (optional)'}
            value={title}
            onChangeText={(text) => {
              setTitle(text);
              if (error) setError(null);
            }}
            placeholder={kind === 'group' ? 'e.g. Sunday guitar jam' : `e.g. ${chosenSkill?.name ?? 'Skill'} practice`}
            maxLength={60}
            editable={!busy}
            hint={
              kind === 'group'
                ? 'Your Crew sees this on their Today and Crew tabs.'
                : `Leave blank to call it “${chosenSkill?.name ?? 'Skill'} practice”.`
            }
          />

          <Field
            label="Note (optional)"
            value={note}
            onChangeText={setNote}
            placeholder="What will you work on together?"
            multiline
            maxLength={240}
            editable={!busy}
            inputStyle={{ minHeight: 80 }}
          />

          {/* Day */}
          <Txt variant="label" style={{ marginBottom: 8 }}>
            Day
          </Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dayRow}>
            {days.map((day, index) => {
              const active = index === dayIndex;
              return (
                <Pressable
                  key={day.key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    setDayIndex(index);
                    if (error) setError(null);
                  }}
                  style={[styles.dayCard, active && styles.dayCardOn]}
                >
                  <Txt variant="tiny" color={active ? colors.cream : colors.inkSoft}>
                    {day.offset === 0 ? 'Today' : day.offset === 1 ? 'Tomorrow' : day.weekday}
                  </Txt>
                  <Txt variant="subhead" color={active ? colors.cream : colors.ink} style={{ marginTop: 2 }}>
                    {day.dayNum}
                  </Txt>
                  <Txt variant="tiny" color={active ? colors.cream : colors.inkSoft}>
                    {day.offset === 0 || day.offset === 1 ? `${day.weekday} · ${day.month}` : day.month}
                  </Txt>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Time + duration */}
          <View style={styles.twoCol}>
            <View style={styles.col}>
              <Txt variant="label" style={{ marginBottom: 8 }}>
                Start time (IST)
              </Txt>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Earlier time"
                  onPress={() => stepTime(-1)}
                  disabled={timeIdx <= 0}
                  style={[styles.stepBtn, timeIdx <= 0 && { opacity: 0.35 }]}
                >
                  <Txt variant="subhead" style={styles.stepGlyph}>
                    −
                  </Txt>
                </Pressable>
                <Txt variant="bodyMedium" style={styles.stepValue}>
                  {formatTimeLabel(time)}
                </Txt>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Later time"
                  onPress={() => stepTime(1)}
                  disabled={timeIdx >= times.length - 1}
                  style={[styles.stepBtn, timeIdx >= times.length - 1 && { opacity: 0.35 }]}
                >
                  <Txt variant="subhead" style={styles.stepGlyph}>
                    +
                  </Txt>
                </Pressable>
              </View>
            </View>
            <View style={styles.col}>
              <Txt variant="label" style={{ marginBottom: 8 }}>
                Duration
              </Txt>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Shorter"
                  onPress={() => stepDuration(-1)}
                  disabled={duration <= 5}
                  style={[styles.stepBtn, duration <= 5 && { opacity: 0.35 }]}
                >
                  <Txt variant="subhead" style={styles.stepGlyph}>
                    −
                  </Txt>
                </Pressable>
                <Txt variant="bodyMedium" style={styles.stepValue}>
                  {duration} min
                </Txt>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Longer"
                  onPress={() => stepDuration(1)}
                  disabled={duration >= 120}
                  style={[styles.stepBtn, duration >= 120 && { opacity: 0.35 }]}
                >
                  <Txt variant="subhead" style={styles.stepGlyph}>
                    +
                  </Txt>
                </Pressable>
              </View>
            </View>
          </View>

          {/* Call reminder */}
          <Card tone="cream" style={{ marginTop: 18, paddingVertical: 4, paddingHorizontal: 14 }}>
            <ToggleRow
              title={kind === 'group' ? 'Call me before this activity' : 'Call me when it starts'}
              subtitle={
                !canCall
                  ? 'Add a phone number and call consent in You to turn on call reminders.'
                  : kind === 'group'
                    ? 'Uses your saved phone, consent and call reminders setting.'
                    : 'A quick nudge so you start on time.'
              }
              value={wantsCall}
              onValueChange={(next) => {
                if (!canCall) return;
                setCallReminder(next);
                if (error) setError(null);
              }}
              disabled={busy || !canCall}
            />
            {kind === 'group' && wantsCall ? (
              <View style={styles.leadRow}>
                <Txt variant="small" color={colors.inkSoft} style={{ marginRight: 4 }}>
                  Call
                </Txt>
                {([0, 10, 30] as const).map((lead) => (
                  <Chip
                    key={lead}
                    label={lead === 0 ? 'At start' : `${lead} min before`}
                    selected={leadMinutes === lead}
                    onPress={() => setLeadMinutes(lead)}
                    tone="marigold"
                    small
                  />
                ))}
              </View>
            ) : null}
          </Card>
          {wantsCall ? (
            <Txt variant="tiny" style={{ marginTop: 8 }}>
              Calls need a phone number, consent and &apos;Call reminders on&apos; in You. Calls only happen between 8:00
              am and 9:30 pm IST.
            </Txt>
          ) : null}

          <Btn
            testID="activity-save"
            label={busy ? 'Saving activity…' : 'Save activity'}
            onPress={() => void submit()}
            loading={busy}
            style={{ marginTop: 22 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { paddingHorizontal: 20, paddingBottom: 48 },
  kindRow: { flexDirection: 'row', gap: 8, marginTop: 16, marginBottom: 16 },
  skillPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 14,
    padding: 10,
    ...shadows.cardSmall,
  },
  skillTile: {
    width: 38,
    height: 38,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillEmoji: { fontSize: 18, lineHeight: 22 },
  skillOptionGlyph: { width: 22, alignItems: 'center', justifyContent: 'center' },
  skillChips: { gap: 8, paddingTop: 10, paddingBottom: 2 },
  skillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: 11,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.hairline,
    ...shadows.cardSmall,
  },
  dayRow: { gap: 8, paddingBottom: 4 },
  dayCard: {
    width: 82,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.white,
    paddingVertical: 8,
    alignItems: 'center',
    ...shadows.cardSmall,
  },
  dayCardOn: { backgroundColor: colors.ink, borderColor: colors.ink },
  twoCol: { flexDirection: 'row', gap: 12, marginTop: 16 },
  col: { flex: 1 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    backgroundColor: colors.white,
    paddingHorizontal: 4,
    height: 46,
  },
  stepBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  stepGlyph: { fontSize: 19, lineHeight: 21 },
  stepValue: { fontSize: 13.5 },
  leadRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, paddingBottom: 10 },
});
