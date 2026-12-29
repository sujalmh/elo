import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { router, useFocusEffect } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { addSkill } from '@/api/endpoints';
import { LEVEL_LABELS, type DeclaredLevel } from '@/api/contracts';
import { QUICK_SKILLS, skillTheme } from '@/theme/skillTheme';
import { colors, fonts, layout, shadows } from '@/theme/tokens';
import { Btn, Card, Chip, ErrorBanner, Field, Screen, Sheet, Txt } from '@/components/ui';
import { CheckIcon, ChevronRightIcon, PlusIcon } from '@/components/icons';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { PressBounce, Reveal } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { useT } from '@/i18n/I18nProvider';
import { formatMinutes, formatScheduleSummary } from '@/lib/format';
import { eloRatingOrStart } from '@/lib/elo';
import { rememberSkillOrigin } from '@/state/skillMorph';

type DaysPresetKey = 'every' | 'weekdays' | 'weekends';

const LEVEL_CHOICES: { key: DeclaredLevel; label: string }[] = [
  { key: 'new', label: 'New' },
  { key: 'some', label: 'Know a little' },
  { key: 'comfortable', label: 'Confident' },
];

const DAYS_CHOICES: { key: DaysPresetKey; label: string }[] = [
  { key: 'every', label: 'Every day' },
  { key: 'weekdays', label: 'Weekdays' },
  { key: 'weekends', label: 'Weekends' },
];

const DAYS_PRESETS: Record<DaysPresetKey, boolean[]> = {
  every: [true, true, true, true, true, true, true],
  weekdays: [false, true, true, true, true, true, false],
  weekends: [true, false, false, false, false, false, true],
};

const MINUTES_CHOICES = [10, 20, 30, 45, 60];

export default function SkillsScreen() {
  const t = useT();
  const { bootstrap, refreshBootstrap } = useAuth();
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newLevel, setNewLevel] = useState<DeclaredLevel>('some');
  const [newDays, setNewDays] = useState<DaysPresetKey>('every');
  const [newMinutes, setNewMinutes] = useState(20);
  const [addError, setAddError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const todaySkillId = bootstrap?.today?.skillId;
  const cardRefs = useRef<Record<string, React.ComponentRef<typeof View> | null>>({});

  const openSkill = (skillId: string) => {
    const open = () => router.push(`/skill/${encodeURIComponent(skillId)}` as never);
    const node = cardRefs.current[skillId];
    if (node?.measureInWindow) {
      node.measureInWindow((x, y, width, height) => {
        if (width > 0 && height > 0) {
          rememberSkillOrigin(skillId, { x, y, width, height, radius: layout.cardRadius });
        }
        open();
      });
    } else {
      open();
    }
  };

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      refreshBootstrap()
        .then((res) => {
          if (alive) setRefreshError(res ? null : null);
        })
        .catch((err) => {
          if (alive) setRefreshError(errorMessage(err));
        });
      return () => {
        alive = false;
      };
    }, [refreshBootstrap]),
  );

  const resetAddForm = () => {
    setNewName('');
    setNewLevel('some');
    setNewDays('every');
    setNewMinutes(20);
  };

  const openAdd = () => {
    resetAddForm();
    setAddError(null);
    setAddOpen(true);
  };

  const submitAdd = async () => {
    if (addBusy) return;
    const name = newName.trim().replace(/\s+/g, ' ');
    if (name.length < 2) {
      setAddError('Enter at least 2 characters.');
      return;
    }
    if (skills.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      setAddError(`Already on your shelf.`);
      return;
    }
    setAddError(null);
    setAddBusy(true);
    try {
      await addSkill({
        name,
        declaredLevel: newLevel,
        plan: {
          daysOfWeek: DAYS_PRESETS[newDays],
          minutesTarget: newMinutes,
          preferredTime: '19:30',
          cueAfter: '',
          cuePlace: '',
        },
      });
      await refreshBootstrap();
      setAddBusy(false);
      setAddOpen(false);
      resetAddForm();
    } catch (err) {
      setAddError(errorMessage(err));
      setAddBusy(false);
    }
  };

  const existingNames = new Set(skills.map((s) => s.name.toLowerCase()));
  const suggestions = QUICK_SKILLS.filter((name) => !existingNames.has(name.toLowerCase()));

  return (
    <Screen bottomPad={layout.dockBottomPad}>
      <View style={styles.topRow}>
        <Wordmark size={30} color={colors.ink} dot={colors.vermilion} />
        <Btn
          label="Add skill"
          variant="secondary"
          size="sm"
          full={false}
          icon={<PlusIcon size={16} />}
          onPress={openAdd}
          testID="skills-add"
        />
      </View>

      <Text style={styles.title}>Your shelf.</Text>

      {refreshError ? <ErrorBanner message={refreshError} onRetry={() => void refreshBootstrap()} /> : null}

      {skills.length === 0 ? (
        <Card tone="butter" hero>
          <Txt variant="heading">No skills yet</Txt>
          <Btn label="Add a skill" onPress={openAdd} style={{ marginTop: layout.cardGap }} />
        </Card>
      ) : (
        <Reveal y={12}>
          {skills.map((skill) => {
            const v = skillTheme(skill.themeKey);
          const isFocus = todaySkillId ? skill.id === todaySkillId : skill.isSelected;
          const weeklyTarget = Math.max(1, skill.weeklyTargetMinutes);
          const weekProgress = Math.max(0, Math.min(1, skill.minutesThisWeek / weeklyTarget));
          const stateLabel = skill.todayHasProof
            ? 'Proof in'
            : skill.todayCheckinId
              ? 'Logged today'
              : skill.scheduledToday
                ? 'Today'
                : 'Rest day';
          const stateColor = skill.todayHasProof ? colors.leaf : skill.todayCheckinId ? colors.indigo : colors.inkSoft;
            return (
              <View
                key={skill.id}
                ref={(node) => {
                  cardRefs.current[skill.id] = node;
                }}
                collapsable={false}
              >
              <PressBounce
                accessibilityRole="button"
                accessibilityLabel={`Open ${skill.name} details${isFocus ? ", Today's focus" : ''}`}
                onPress={() => openSkill(skill.id)}
                scaleTo={0.975}
                style={styles.skillCard}
              >
                {/* Painted skill-colour header */}
                <View style={[styles.skillHead, { backgroundColor: v.bg }]}>
                  <View style={styles.glyphPlate}>
                    <SkillGlyph icon={skill.icon} size={30} />
                  </View>
                  <View style={styles.flex}>
                    <View style={styles.skillNameRow}>
                      <Text style={[styles.skillName, { color: v.ink }]} numberOfLines={1}>
                        {skill.name}
                      </Text>
                      {isFocus ? (
                        <View style={styles.focusMark} testID={`skill-today-mark-${skill.id}`}>
                          <CheckIcon size={9} color={colors.white} strokeWidth={3.2} />
                        </View>
                      ) : null}
                    </View>
                    <Text style={[styles.skillSub, { color: v.ink }]} numberOfLines={2}>
                      {`${t(LEVEL_LABELS[skill.declaredLevel])} · ${formatScheduleSummary(skill.plan, t)}`}
                    </Text>
                  </View>
                  <ChevronRightIcon size={22} color={v.ink} />
                </View>

                {/* Cream body: week progress + three big stats */}
                <View style={styles.skillBody}>
                  <View style={styles.weekRow}>
                    <Text style={styles.weekText} numberOfLines={1}>
                      {t(
                        `${formatMinutes(skill.minutesThisWeek, t)} of ${formatMinutes(skill.weeklyTargetMinutes, t)} this week`,
                      )}
                    </Text>
                    <Text style={[styles.weekDays, { color: stateColor }]} numberOfLines={1}>
                      {t(stateLabel)} · {t(`${skill.daysThisWeek} ${skill.daysThisWeek === 1 ? 'day' : 'days'}`)}
                    </Text>
                  </View>
                  <View style={styles.track}>
                    <View style={[styles.fill, { width: `${Math.round(weekProgress * 100)}%`, backgroundColor: v.bg }]} />
                  </View>

                  <View style={styles.statRow}>
                    <View style={styles.stat}>
                      <Text style={styles.statValue} numberOfLines={1}>
                        {eloRatingOrStart(skill.elo?.rating)}
                      </Text>
                      <Text style={styles.statLabel} numberOfLines={1}>
                        {skill.elo?.rank != null ? `Elo · #${skill.elo.rank}` : 'Elo · Unranked'}
                      </Text>
                    </View>
                    <View style={styles.statDivider} />
                    <View style={styles.stat}>
                      <Text style={styles.statValue} numberOfLines={1}>
                        {skill.lastProofScore != null ? skill.lastProofScore.toFixed(1) : '-'}
                      </Text>
                      <Text style={styles.statLabel} numberOfLines={1}>
                        Last proof
                      </Text>
                    </View>
                    <View style={styles.statDivider} />
                    <View style={styles.stat}>
                      <Text style={styles.statValue} numberOfLines={1}>
                        {skill.totalProofs}
                      </Text>
                      <Text style={styles.statLabel} numberOfLines={1}>
                        Proofs
                      </Text>
                    </View>
                  </View>
                </View>
              </PressBounce>
              </View>
            );
          })}
        </Reveal>
      )}

      <Sheet
        visible={addOpen}
        fit
        onClose={() => {
          if (!addBusy) {
            setAddOpen(false);
            resetAddForm();
          }
        }}
        title="Add a skill"
        footer={
          <Btn
            testID="skills-add-submit"
            label={addBusy ? 'Building ladder…' : 'Add skill'}
            onPress={() => void submitAdd()}
            loading={addBusy}
            disabled={newName.trim().length < 2}
          />
        }
      >
        {addError ? <ErrorBanner message={addError} /> : null}
        <Field
          testID="skills-add-name"
          label="Skill name"
          value={newName}
          onChangeText={(text) => {
            setNewName(text);
            if (addError) setAddError(null);
          }}
          placeholder="e.g. Public Speaking"
          maxLength={40}
          editable={!addBusy}
          returnKeyType="done"
          onSubmitEditing={() => void submitAdd()}
        />
        {suggestions.length > 0 ? (
          <>
            <Txt variant="label" style={{ marginTop: 4, marginBottom: 8 }}>
              Quick picks
            </Txt>
            <View style={styles.suggestWrap}>
              {suggestions.map((name) => (
                <Chip
                  key={name}
                  label={name}
                  selected={newName.trim().toLowerCase() === name.toLowerCase()}
                  onPress={() => {
                    setNewName(name);
                    setAddError(null);
                  }}
                  tone="marigold"
                  small
                />
              ))}
            </View>
          </>
        ) : null}
        <Txt variant="label" style={{ marginTop: 14, marginBottom: 8 }}>
          Level
        </Txt>
        <View style={styles.suggestWrap}>
          {LEVEL_CHOICES.map((choice) => (
            <Chip
              key={choice.key}
              label={choice.label}
              selected={newLevel === choice.key}
              onPress={() => setNewLevel(choice.key)}
              tone="marigold"
              small
            />
          ))}
        </View>
        <Txt variant="label" style={{ marginTop: 14, marginBottom: 8 }}>
          Days
        </Txt>
        <View style={styles.suggestWrap}>
          {DAYS_CHOICES.map((choice) => (
            <Chip
              key={choice.key}
              label={choice.label}
              selected={newDays === choice.key}
              onPress={() => setNewDays(choice.key)}
              tone="leaf"
              small
            />
          ))}
        </View>
        <Txt variant="label" style={{ marginTop: 14, marginBottom: 8 }}>
          Minutes
        </Txt>
        <View style={styles.suggestWrap}>
          {MINUTES_CHOICES.map((minutes) => (
            <Chip
              key={minutes}
              label={String(minutes)}
              selected={newMinutes === minutes}
              onPress={() => setNewMinutes(minutes)}
              tone="indigo"
              small
            />
          ))}
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, marginBottom: 12 },
  title: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -0.8,
    color: colors.ink,
    marginBottom: layout.cardGap,
  },
  skillCard: {
    backgroundColor: colors.cream,
    borderRadius: layout.cardRadius,
    borderWidth: 2,
    borderColor: colors.ink,
    overflow: 'hidden',
    marginBottom: layout.cardGap,
    ...shadows.card,
  },
  skillHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: layout.cardPad,
    paddingVertical: 12,
    borderBottomWidth: 1.5,
    borderBottomColor: colors.ink,
  },
  glyphPlate: {
    width: 46,
    height: 46,
    borderRadius: 13,
    backgroundColor: colors.cream,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  skillName: { flexShrink: 1, fontFamily: fonts.display, fontWeight: '700', fontSize: 23, lineHeight: 27 },
  focusMark: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.25,
    borderColor: colors.ink,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillSub: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, opacity: 0.9, marginTop: 1 },

  skillBody: { paddingHorizontal: layout.cardPad, paddingTop: 12, paddingBottom: layout.cardPad },
  weekRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  weekText: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.ink, flexShrink: 1 },
  weekDays: { fontFamily: fonts.bold, fontSize: 12.5, lineHeight: 17 },
  track: {
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
    marginTop: 7,
  },
  fill: { height: '100%', borderRadius: 2 },

  statRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  stat: { flex: 1, alignItems: 'center' },
  statDivider: { width: 1.5, height: 30, backgroundColor: 'rgba(39,40,56,0.2)' },
  statValue: { fontFamily: fonts.display, fontWeight: '700', fontSize: 22, lineHeight: 25, color: colors.indigoDeep },
  statLabel: { fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft, marginTop: 1 },

  suggestWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
