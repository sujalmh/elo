import React, { useCallback, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { addSkill } from '@/api/endpoints';
import { LEVEL_LABELS } from '@/api/contracts';
import { QUICK_SKILLS, skillTheme } from '@/theme/skillTheme';
import { colors, fonts, shadows } from '@/theme/tokens';
import { Btn, Card, Chip, ErrorBanner, Field, Screen, Sheet, Txt } from '@/components/ui';
import { CheckIcon, ChevronRightIcon, PlusIcon } from '@/components/icons';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { PressBounce, Reveal, TabFocusFade } from '@/components/painted/Motion';
import { Wordmark } from '@/components/painted/Wordmark';
import { formatMinutes, formatScheduleSummary } from '@/lib/format';
import { eloRatingOrStart } from '@/lib/elo';
import { rememberSkillOrigin } from '@/state/skillMorph';

export default function SkillsScreen() {
  const { bootstrap, refreshBootstrap } = useAuth();
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);

  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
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
          rememberSkillOrigin(skillId, { x, y, width, height, radius: 18 });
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
    <Screen bottomPad={56}>
      <TabFocusFade>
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
      <Text style={styles.subtitle}>Each skill has its own ladder and plan.</Text>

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
        skills.map((skill, index) => {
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
            <Reveal key={skill.id} delay={index * 60} y={14}>
              <View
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
                        <View style={styles.focusMark} testID={`skill-focus-mark-${skill.id}`}>
                          <CheckIcon size={9} color={colors.white} strokeWidth={3.2} />
                        </View>
                      ) : null}
                    </View>
                    <Text style={[styles.skillSub, { color: v.ink }]} numberOfLines={2}>
                      {LEVEL_LABELS[skill.declaredLevel]} · {formatScheduleSummary(skill.plan)}
                    </Text>
                  </View>
                  <ChevronRightIcon size={22} color={v.ink} />
                </View>

                {/* Cream body: week progress + three big stats */}
                <View style={styles.skillBody}>
                  <View style={styles.weekRow}>
                    <Text style={styles.weekText} numberOfLines={1}>
                      {formatMinutes(skill.minutesThisWeek)} of {formatMinutes(skill.weeklyTargetMinutes)} this week
                    </Text>
                    <Text style={[styles.weekDays, { color: stateColor }]} numberOfLines={1}>
                      {stateLabel} · {skill.daysThisWeek} {skill.daysThisWeek === 1 ? 'day' : 'days'}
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
                        {skill.lastProofScore != null ? skill.lastProofScore.toFixed(1) : '—'}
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
            </Reveal>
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
      </TabFocusFade>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  title: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 38,
    lineHeight: 42,
    letterSpacing: -0.8,
    color: colors.ink,
    marginTop: 14,
  },
  subtitle: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.inkSoft, marginTop: 2, marginBottom: 16 },

  skillCard: {
    backgroundColor: colors.white,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.hairline,
    overflow: 'hidden',
    marginBottom: 14,
    ...shadows.cardSmall,
  },
  skillHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(39,40,56,0.08)',
  },
  glyphPlate: {
    width: 46,
    height: 46,
    borderRadius: 13,
    backgroundColor: 'rgba(255,253,249,0.68)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  skillName: { flexShrink: 1, fontFamily: fonts.display, fontWeight: '700', fontSize: 23, lineHeight: 27 },
  focusMark: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillSub: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, opacity: 0.9, marginTop: 1 },

  skillBody: { paddingHorizontal: 13, paddingTop: 11, paddingBottom: 12 },
  weekRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  weekText: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 18, color: colors.ink, flexShrink: 1 },
  weekDays: { fontFamily: fonts.bold, fontSize: 12.5, lineHeight: 17 },
  track: {
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(27,26,47,0.22)',
    backgroundColor: colors.paper,
    overflow: 'hidden',
    marginTop: 7,
  },
  fill: { height: '100%', borderRadius: 2 },

  statRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12 },
  stat: { flex: 1, alignItems: 'center' },
  statDivider: { width: 1.5, height: 30, backgroundColor: 'rgba(27,26,47,0.16)' },
  statValue: { fontFamily: fonts.display, fontWeight: '700', fontSize: 22, lineHeight: 25, color: colors.indigo },
  statLabel: { fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft, marginTop: 1 },

  suggestWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
