import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { addSkill } from '@/api/endpoints';
import { LEVEL_LABELS } from '@/api/contracts';
import { QUICK_SKILLS, skillTheme } from '@/theme/skillTheme';
import { colors, shadows } from '@/theme/tokens';
import {
  Badge,
  Btn,
  Card,
  Chip,
  ErrorBanner,
  Field,
  ProgressBar,
  Screen,
  Sheet,
  Txt,
} from '@/components/ui';
import { ChevronRightIcon, PlusIcon, skillEmoji } from '@/components/icons';
import { formatMinutes, formatScheduleSummary } from '@/lib/format';

export default function SkillsScreen() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [addBusy, setAddBusy] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const todaySkillId = bootstrap?.today?.skillId;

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

  const openAdd = () => {
    setNewName('');
    setAddError(null);
    setAddOpen(true);
  };

  const submitAdd = async () => {
    if (addBusy) return;
    const name = newName.trim().replace(/\s+/g, ' ');
    if (name.length < 2) {
      setAddError('Name a skill with at least 2 characters.');
      return;
    }
    if (skills.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      setAddError(`“${name}” is already on your shelf.`);
      return;
    }
    setAddError(null);
    setAddBusy(true);
    try {
      await addSkill({ name });
      await refreshBootstrap();
      setAddBusy(false);
      setAddOpen(false);
      setNewName('');
    } catch (err) {
      setAddError(errorMessage(err));
      setAddBusy(false);
    }
  };

  const existingNames = new Set(skills.map((s) => s.name.toLowerCase()));
  const suggestions = QUICK_SKILLS.filter((name) => !existingNames.has(name.toLowerCase()));

  return (
    <Screen bottomPad={32}>
      <View style={styles.headerRow}>
        <View style={styles.flex}>
          <Txt variant="eyebrow">Your shelf</Txt>
          <Txt variant="hero" style={{ marginTop: 2 }}>
            Skills
          </Txt>
          <Txt variant="body" color={colors.inkSoft}>
            Each skill has its own ladder, plan and proof log.
          </Txt>
        </View>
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

      {refreshError ? <ErrorBanner message={refreshError} onRetry={() => void refreshBootstrap()} /> : null}

      {skills.length === 0 ? (
        <Card tone="marigoldSoft" style={{ marginTop: 18 }}>
          <Txt variant="heading">Your shelf is empty</Txt>
          <Txt variant="body" style={{ marginTop: 6 }}>
            Add a skill to build a ladder and start practising.
          </Txt>
          <Btn label="Add a skill" onPress={openAdd} style={{ marginTop: 14 }} />
        </Card>
      ) : (
        skills.map((skill) => {
          const v = skillTheme(skill.themeKey);
          const isFocus = todaySkillId ? skill.id === todaySkillId : skill.isSelected;
          const weeklyTarget = Math.max(1, skill.weeklyTargetMinutes);
          const weekProgress = skill.minutesThisWeek / weeklyTarget;
          return (
            <Pressable
              key={skill.id}
              accessibilityRole="button"
              accessibilityLabel={`Open ${skill.name} details`}
              onPress={() => router.push(`/skill/${encodeURIComponent(skill.id)}` as never)}
              style={({ pressed }) => [styles.cardPress, pressed && styles.cardPressed]}
            >
              <Card tone="cream" style={styles.skillCard}>
                <View style={styles.cardTop}>
                  <View style={[styles.tile, { backgroundColor: v.bg }]}>
                    <Txt style={styles.tileEmoji}>{skillEmoji(skill.icon)}</Txt>
                  </View>
                  <View style={styles.flex}>
                    <Txt variant="heading" numberOfLines={1}>
                      {skill.name}
                    </Txt>
                    <Txt variant="small" color={colors.inkSoft} numberOfLines={1}>
                      {LEVEL_LABELS[skill.declaredLevel]} · {formatScheduleSummary(skill.plan)}
                    </Txt>
                  </View>
                  <ChevronRightIcon size={22} />
                </View>

                <View style={styles.badgeRow}>
                  {isFocus ? <Badge label="Focus today" tone="marigold" /> : null}
                  {skill.todayHasProof ? (
                    <Badge label="Proof in" tone="leaf" />
                  ) : skill.todayCheckinId ? (
                    <Badge label="Logged" tone="sky" />
                  ) : !skill.scheduledToday ? (
                    <Badge label="Rest day" tone="neutral" />
                  ) : (
                    <Badge label="Scheduled today" tone="neutral" />
                  )}
                  {skill.elo?.rating != null ? (
                    <Badge label={`${Math.round(skill.elo.rating)} Elo`} tone="indigo" />
                  ) : null}
                </View>

                <View style={styles.weekRow}>
                  <Txt variant="tiny">
                    This week: {formatMinutes(skill.minutesThisWeek)} of {formatMinutes(skill.weeklyTargetMinutes)}
                  </Txt>
                  <Txt variant="tiny" style={{ fontFamily: 'InstrumentSans_700Bold', color: colors.ink }}>
                    {skill.daysThisWeek} {skill.daysThisWeek === 1 ? 'day' : 'days'}
                  </Txt>
                </View>
                <ProgressBar value={weekProgress} color={v.bg} height={10} />

                <View style={styles.statRow}>
                  <View style={styles.stat}>
                    <Txt variant="tiny">Elo rank</Txt>
                    <Txt variant="bodyMedium">
                      {skill.elo?.rating != null
                        ? skill.elo.rank != null
                          ? `#${skill.elo.rank}`
                          : 'Unranked'
                        : 'Unranked'}
                    </Txt>
                  </View>
                  <View style={styles.stat}>
                    <Txt variant="tiny">Last proof</Txt>
                    <Txt variant="bodyMedium">
                      {skill.lastProofScore != null ? skill.lastProofScore.toFixed(1) : '—'}
                    </Txt>
                  </View>
                  <View style={styles.stat}>
                    <Txt variant="tiny">Total proofs</Txt>
                    <Txt variant="bodyMedium">{skill.totalProofs}</Txt>
                  </View>
                </View>
              </Card>
            </Pressable>
          );
        })
      )}

      <Sheet
        visible={addOpen}
        onClose={() => {
          if (!addBusy) setAddOpen(false);
        }}
        title="Add a skill"
        footer={
          <Btn
            testID="skills-add-submit"
            label={addBusy ? 'Building its ladder…' : 'Add skill'}
            onPress={() => void submitAdd()}
            loading={addBusy}
            disabled={newName.trim().length < 2}
          />
        }
      >
        <Txt variant="small" style={{ marginBottom: 12 }}>
          Ollie builds a 5-level ladder for the skill. Reading adds a books section inside that skill.
        </Txt>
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
        <Txt variant="tiny" style={{ marginTop: 14 }}>
          New skills start with their own default plan (Mon–Fri, 20 min, 7:30 pm IST). You can edit it in the skill.
        </Txt>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 16, marginBottom: 16 },
  cardPress: { marginBottom: 14 },
  cardPressed: { transform: [{ translateX: 1 }, { translateY: 1 }], opacity: 0.96 },
  skillCard: { padding: 14 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  tile: {
    width: 52,
    height: 52,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },
  tileEmoji: { fontSize: 25, lineHeight: 30 },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  weekRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 12, marginBottom: 5 },
  statRow: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 2,
    borderTopColor: 'rgba(27,26,47,0.10)',
  },
  stat: { flex: 1, gap: 1 },
  suggestWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
