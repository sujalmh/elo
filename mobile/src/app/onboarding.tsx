import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Redirect, router } from 'expo-router';
import { useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { completeOnboarding, updatePlan } from '@/api/endpoints';
import {
  LEVEL_LABELS,
  OLLIE_LANG_LABELS,
  OLLIE_LANGS,
  type DeclaredLevel,
  type OllieLang,
  type OnboardingCompleteRequest,
} from '@/api/contracts';
import { QUICK_SKILLS, skillVisualFor } from '@/theme/skillTheme';
import { colors, fonts, shadows } from '@/theme/tokens';
import {
  Btn,
  Card,
  Chip,
  ErrorBanner,
  Field,
  Screen,
  Sheet,
  Txt,
} from '@/components/ui';
import { CheckIcon, ChevronRightIcon, CloseIcon } from '@/components/icons';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { Star4 } from '@/components/painted/Motifs';
import { PressBounce, Reveal } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import {
  DAY_TOGGLES,
  MAX_MINUTES,
  MIN_MINUTES,
  MINUTE_STEP,
  buildTimeOptions,
  defaultSkillPlan,
  formatDaysLabel,
  formatScheduleSummary,
  formatTimeLabel,
  planInputFrom,
  type SkillPlan,
} from '@/lib/format';
import { LaunchScreen } from '@/components/LaunchScreen';

const MAX_SKILLS = 5;
const LEVELS: DeclaredLevel[] = ['new', 'some', 'comfortable'];

interface DraftSkill {
  key: string;
  name: string;
  declaredLevel: DeclaredLevel;
  plan: SkillPlan;
}

function makeDraft(name: string): DraftSkill {
  return {
    key: `${name.toLowerCase()}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim(),
    declaredLevel: 'new',
    plan: defaultSkillPlan(),
  };
}

function plansEqual(a: SkillPlan, b: SkillPlan): boolean {
  if (a.minutesTarget !== b.minutesTarget) return false;
  if (a.preferredTime !== b.preferredTime) return false;
  for (let i = 0; i < 7; i += 1) {
    if (Boolean(a.daysOfWeek[i]) !== Boolean(b.daysOfWeek[i])) return false;
  }
  return true;
}

export default function OnboardingScreen() {
  const { bootstrap, refreshBootstrap, signOut } = useAuth();
  const [skills, setSkills] = useState<DraftSkill[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [customName, setCustomName] = useState('');
  const [ollieLang, setOllieLang] = useState<OllieLang>(bootstrap?.profile.ollieLang ?? 'en-IN');
  const [langOpen, setLangOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warnKey, setWarnKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const ollieLanguage = useMemo(() => OLLIE_LANG_LABELS[ollieLang] ?? 'English', [ollieLang]);

  if (!bootstrap) return <LaunchScreen label="Loading your shelf…" />;
  if (!bootstrap.crew) return <Redirect href="/gate" />;
  if (!bootstrap.needsOnboarding && !busy) return <Redirect href="/" />;

  const hasSkill = (name: string) => skills.some((s) => s.name.toLowerCase() === name.trim().toLowerCase());

  const addSkill = (rawName: string) => {
    const name = rawName.trim().replace(/\s+/g, ' ');
    if (error) setError(null);
    if (name.length < 2) {
      setError('Name a skill with at least 2 characters.');
      return;
    }
    if (hasSkill(name)) {
      setError(`“${name}” is already on your shelf.`);
      return;
    }
    if (skills.length >= MAX_SKILLS) {
      setError(`Start with up to ${MAX_SKILLS} skills. You can add more later from Skills.`);
      return;
    }
    const draft = makeDraft(name);
    setSkills((prev) => [...prev, draft]);
    setExpanded((prev) => ({ ...prev, [draft.key]: true }));
    setCustomName('');
  };

  const removeSkill = (key: string) => {
    setSkills((prev) => prev.filter((s) => s.key !== key));
    setError(null);
  };

  const patchSkill = (key: string, updater: (draft: DraftSkill) => DraftSkill) => {
    setSkills((prev) => prev.map((s) => (s.key === key ? updater(s) : s)));
  };

  const toggleQuick = (name: string) => {
    const existing = skills.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      removeSkill(existing.key);
    } else {
      addSkill(name);
    }
  };

  const toggleDay = (key: string, dayIndex: number) => {
    patchSkill(key, (draft) => {
      const next = [...draft.plan.daysOfWeek];
      const wasOn = next[dayIndex];
      const count = next.filter(Boolean).length;
      if (wasOn && count <= 2) {
        setWarnKey(key);
        return draft;
      }
      next[dayIndex] = !wasOn;
      setWarnKey(null);
      return { ...draft, plan: { ...draft.plan, daysOfWeek: next } };
    });
  };

  const stepMinutes = (key: string, dir: 1 | -1) => {
    patchSkill(key, (draft) => {
      const next = Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, draft.plan.minutesTarget + dir * MINUTE_STEP));
      return { ...draft, plan: { ...draft.plan, minutesTarget: next } };
    });
  };

  const stepTime = (key: string, dir: 1 | -1) => {
    patchSkill(key, (draft) => {
      const options = buildTimeOptions(draft.plan.preferredTime).map((o) => o.value);
      const index = options.indexOf(draft.plan.preferredTime);
      const nextIndex = Math.min(options.length - 1, Math.max(0, (index === -1 ? 0 : index) + dir));
      return { ...draft, plan: { ...draft.plan, preferredTime: options[nextIndex] } };
    });
  };

  const start = async () => {
    if (busy) return;
    if (skills.length === 0) {
      setError('Add at least one skill to build your shelf.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const firstPlan = planInputFrom(skills[0].plan);
      const payload: OnboardingCompleteRequest = {
        skills: skills.map((s) => ({
          name: s.name,
          declaredLevel: s.declaredLevel,
          plan: planInputFrom(s.plan),
        })),
        plan: firstPlan,
        ollieLang,
      };
      const res = await completeOnboarding(payload);

      // Persist per-skill schedule overrides that differ from the first skill's shared plan.
      const differing = skills.filter((s, i) => i > 0 && !plansEqual(s.plan, skills[0].plan));
      if (differing.length > 0) {
        const idByName = new Map<string, string>();
        for (const entry of res.skills ?? []) idByName.set(entry.name.toLowerCase(), entry.id);
        if (differing.some((s) => !idByName.has(s.name.toLowerCase()))) {
          const fresh = await refreshBootstrap();
          for (const s of fresh?.skills ?? []) idByName.set(s.name.toLowerCase(), s.id);
        }
        for (const s of differing) {
          const id = idByName.get(s.name.toLowerCase());
          if (!id) continue;
          try {
            await updatePlan({ skillId: id, ...planInputFrom(s.plan) });
          } catch {
            // The skill still exists with the default/first plan; user can edit later in Skills.
          }
        }
      }
      await refreshBootstrap();
      router.replace('/');
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Screen keyboard bottomPad={54}>
      <View style={styles.topRow}>
        <Wordmark size={30} color={colors.ink} dot={colors.vermilion} />
        <Pressable accessibilityRole="button" onPress={() => void signOut()} hitSlop={8}>
          <Text style={styles.signOut}>Sign out</Text>
        </Pressable>
      </View>

      <View style={styles.titleRow}>
        <Star4 size={22} color={colors.marigold} />
        <Text style={styles.title}>Build your shelf.</Text>
      </View>
      <Text style={styles.lead}>
        What do you want to get better at? Pick up to {MAX_SKILLS} — each gets its own schedule.
      </Text>

      {/* Painted skill tiles (the board's skill picker) */}
      <View style={styles.quickWrap}>
        {QUICK_SKILLS.map((name, index) => {
          const selected = hasSkill(name);
          const visual = skillVisualFor(name);
          return (
            <Reveal key={name} delay={40 + index * 40} y={12} style={styles.tileReveal}>
              <PressBounce
                accessibilityRole="button"
                accessibilityLabel={name}
                accessibilityState={{ selected }}
                onPress={() => toggleQuick(name)}
                scaleTo={0.95}
                style={[
                  styles.pickTile,
                  { backgroundColor: visual.bg },
                  selected ? styles.pickTileOn : null,
                ]}
              >
                <View style={styles.pickGlyphPlate}>
                  <SkillGlyph icon={visual.icon} size={26} />
                </View>
                <Text style={[styles.pickName, { color: visual.ink }]} numberOfLines={1}>
                  {name}
                </Text>
                {selected ? (
                  <View style={styles.pickCheck}>
                    <CheckIcon size={13} color={colors.ink} strokeWidth={3.2} />
                  </View>
                ) : null}
              </PressBounce>
            </Reveal>
          );
        })}
      </View>

      <View style={styles.customRow}>
        <Field
          style={styles.customField}
          value={customName}
          onChangeText={(text) => {
            setCustomName(text);
            if (error) setError(null);
          }}
          placeholder="Another skill (e.g. Public Speaking)"
          maxLength={40}
          returnKeyType="done"
          onSubmitEditing={() => addSkill(customName)}
          editable={!busy}
          testID="onboarding-custom-skill"
        />
        <Btn
          label="Add"
          size="md"
          variant="secondary"
          full={false}
          onPress={() => addSkill(customName)}
          disabled={busy || customName.trim().length < 2}
          style={{ marginBottom: 12 }}
        />
      </View>

      {error ? <ErrorBanner message={error} /> : null}

      {skills.length === 0 ? (
        <Card tone="marigoldSoft" style={{ marginTop: 4 }}>
          <Txt variant="subhead">Pick a skill to begin</Txt>
          <Txt variant="small" style={{ marginTop: 4 }}>
            Tap a suggestion above or type your own. Reading unlocks the books section inside Skills.
          </Txt>
        </Card>
      ) : null}

      {skills.map((skill, index) => {
        const visual = skillVisualFor(skill.name);
        const isOpen = Boolean(expanded[skill.key]);
        const selectedDays = skill.plan.daysOfWeek.filter(Boolean).length;
        return (
          <Card key={skill.key} tone="cream" style={styles.skillCard}>
            <View style={styles.skillHead}>
              <View style={[styles.skillTile, { backgroundColor: visual.bg }]}>
                <SkillGlyph icon={visual.icon} size={28} />
              </View>
              <View style={styles.flex}>
                <Txt variant="heading" numberOfLines={1}>
                  {skill.name}
                </Txt>
                <Txt variant="small" color={colors.inkSoft} numberOfLines={1}>
                  {formatScheduleSummary(skill.plan)}
                </Txt>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove ${skill.name}`}
                onPress={() => removeSkill(skill.key)}
                style={styles.removeBtn}
                hitSlop={6}
                disabled={busy}
              >
                <CloseIcon size={16} color={colors.ink} />
              </Pressable>
            </View>

            <View style={styles.levelRow}>
              {LEVELS.map((level) => (
                <Chip
                  key={level}
                  label={LEVEL_LABELS[level]}
                  selected={skill.declaredLevel === level}
                  onPress={() => patchSkill(skill.key, (d) => ({ ...d, declaredLevel: level }))}
                  small
                  tone="indigo"
                />
              ))}
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setExpanded((prev) => ({ ...prev, [skill.key]: !prev[skill.key] }))
              }
              style={styles.editToggle}
              hitSlop={6}
            >
              <Txt variant="label" color={colors.indigo}>
                {isOpen ? 'Hide schedule' : 'Edit schedule'}
              </Txt>
            </Pressable>

            {isOpen ? (
              <View style={styles.scheduleBox}>
                <Txt variant="label" style={styles.schedLabel}>
                  Practice days
                </Txt>
                <View style={styles.daysRow}>
                  {DAY_TOGGLES.map((day) => {
                    const on = skill.plan.daysOfWeek[day.index] === true;
                    return (
                      <Pressable
                        key={day.index}
                        accessibilityRole="button"
                        accessibilityLabel={day.long}
                        accessibilityState={{ selected: on }}
                        onPress={() => toggleDay(skill.key, day.index)}
                        style={[styles.dayBtn, on && styles.dayBtnOn]}
                      >
                        <Txt variant="label" style={{ color: on ? colors.ink : colors.inkSoft }}>
                          {day.short[0]}
                        </Txt>
                      </Pressable>
                    );
                  })}
                </View>
                {warnKey === skill.key ? (
                  <Txt variant="small" color={colors.vermilionDeep} style={{ marginTop: 6 }}>
                    Keep at least 2 practice days.
                  </Txt>
                ) : null}

                <View style={styles.schedSplit}>
                  <View style={styles.schedCol}>
                    <Txt variant="label" style={styles.schedLabel}>
                      Minutes
                    </Txt>
                    <View style={styles.stepper}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Fewer minutes"
                        onPress={() => stepMinutes(skill.key, -1)}
                        style={styles.stepBtn}
                      >
                        <Txt variant="subhead" style={styles.stepGlyph}>
                          −
                        </Txt>
                      </Pressable>
                      <Txt variant="bodyMedium" style={styles.stepValue}>
                        {skill.plan.minutesTarget}
                      </Txt>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="More minutes"
                        onPress={() => stepMinutes(skill.key, 1)}
                        style={styles.stepBtn}
                      >
                        <Txt variant="subhead" style={styles.stepGlyph}>
                          +
                        </Txt>
                      </Pressable>
                    </View>
                  </View>
                  <View style={styles.schedCol}>
                    <Txt variant="label" style={styles.schedLabel}>
                      Time (IST)
                    </Txt>
                    <View style={styles.stepper}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Earlier time"
                        onPress={() => stepTime(skill.key, -1)}
                        style={styles.stepBtn}
                      >
                        <Txt variant="subhead" style={styles.stepGlyph}>
                          −
                        </Txt>
                      </Pressable>
                      <Txt variant="bodyMedium" style={styles.stepValue}>
                        {formatTimeLabel(skill.plan.preferredTime)}
                      </Txt>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel="Later time"
                        onPress={() => stepTime(skill.key, 1)}
                        style={styles.stepBtn}
                      >
                        <Txt variant="subhead" style={styles.stepGlyph}>
                          +
                        </Txt>
                      </Pressable>
                    </View>
                  </View>
                </View>
                <Txt variant="tiny" style={{ marginTop: 8 }}>
                  {formatDaysLabel(skill.plan.daysOfWeek)} · {Math.max(2, selectedDays)} days a week. Changes apply from the next Proof Day.
                </Txt>
              </View>
            ) : null}
            {index === 0 && skills.length > 1 ? (
              <Txt variant="tiny" style={{ marginTop: 8 }}>
                Today&apos;s focus starts with {skills[0].name}.
              </Txt>
            ) : null}
          </Card>
        );
      })}

      <Card tone="cream" style={{ marginTop: 16, paddingVertical: 4, paddingHorizontal: 16 }}>
        <Pressable
          accessibilityRole="button"
          onPress={() => setLangOpen(true)}
          style={styles.langRow}
        >
          <View style={styles.flex}>
            <Txt variant="label">Ollie&apos;s language</Txt>
            <Txt variant="small" style={{ marginTop: 2 }}>
              Ollie speaks this language for questions and feedback.
            </Txt>
          </View>
          <Txt variant="bodyMedium">{ollieLanguage}</Txt>
          <ChevronRightIcon size={18} />
        </Pressable>
      </Card>

      <Btn
        testID="onboarding-start"
        label={busy ? 'Building your shelf…' : skills.length === 0 ? 'Add a skill to start' : 'Start practising'}
        onPress={() => void start()}
        loading={busy}
        disabled={skills.length === 0}
        style={{ marginTop: 22 }}
      />
      <Txt variant="tiny" style={{ textAlign: 'center', marginTop: 10 }}>
        You can change or add schedules any time in Skills.
      </Txt>

      <Sheet visible={langOpen} onClose={() => setLangOpen(false)} title="Ollie's language">
        {OLLIE_LANGS.map((lang) => {
          const selected = lang === ollieLang;
          return (
            <Pressable
              key={lang}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => {
                setOllieLang(lang);
                setLangOpen(false);
              }}
              style={[styles.langOption, selected && styles.langOptionOn]}
            >
              <Txt variant="bodyMedium" style={styles.flex}>
                {OLLIE_LANG_LABELS[lang]}
              </Txt>
              {selected ? <CheckIcon size={18} color={colors.ink} /> : null}
            </Pressable>
          );
        })}
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 4 },
  signOut: { fontFamily: fonts.semibold, fontSize: 14, color: colors.inkSoft, textDecorationLine: 'underline' },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 12 },
  title: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -0.7,
    color: colors.ink,
  },
  lead: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.inkSoft, marginTop: 4 },
  quickWrap: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12, marginTop: 18 },
  tileReveal: { width: '48.2%' },
  pickTile: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 72,
    borderRadius: 18,
    borderWidth: 2.4,
    borderColor: 'transparent',
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  pickTileOn: {
    borderColor: colors.ink,
    ...shadows.card,
  },
  pickGlyphPlate: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pickName: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, lineHeight: 22, flexShrink: 1 },
  pickCheck: {
    position: 'absolute',
    top: -8,
    right: -6,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.marigold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginTop: 14 },
  customField: { flex: 1, marginBottom: 0 },
  skillCard: { marginTop: 14 },
  skillHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  skillTile: {
    width: 46,
    height: 46,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },
  removeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  editToggle: { marginTop: 10, alignSelf: 'flex-start', paddingVertical: 4 },
  scheduleBox: { marginTop: 8, borderTopWidth: 2, borderTopColor: 'rgba(27,26,47,0.12)', paddingTop: 10 },
  schedLabel: { marginBottom: 6 },
  daysRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 5 },
  dayBtn: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayBtnOn: { backgroundColor: colors.marigold },
  schedSplit: { flexDirection: 'row', gap: 12, marginTop: 12 },
  schedCol: { flex: 1 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 4,
    height: 44,
  },
  stepBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  stepGlyph: { fontSize: 20, lineHeight: 22 },
  stepValue: { fontSize: 14.5 },
  langRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  langOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: 'transparent',
    marginBottom: 4,
  },
  langOptionOn: { backgroundColor: colors.marigoldSoft, borderColor: colors.ink },
});
