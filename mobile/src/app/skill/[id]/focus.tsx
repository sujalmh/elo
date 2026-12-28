import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/state/auth';
import { useSkillOverview } from '@/state/skillOverview';
import { errorMessage } from '@/api/client';
import { ollieChat, selectSkill, updateSkillFocus } from '@/api/endpoints';
import { colors, fonts, shadows } from '@/theme/tokens';
import {
  Btn,
  Card,
  ErrorBanner,
  ErrorState,
  Field,
  Screen,
  Seal,
  SectionHeader,
  Sheet,
  TopBar,
  Txt,
} from '@/components/ui';
import { CheckIcon, LeafCheck } from '@/components/icons';
import { OllieStamp } from '@/components/painted/Ollie';
import { FluidBars, Reveal, SkeletonPulse, ThinkingOrbit } from '@/components/painted/Motion';
import { extractFocusIdeas, focusIdeasPrompt } from '@/lib/ollie';
import { rebaseTwoMinPlan } from '@/lib/twoMinPlan';

export default function SkillFocusScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const skillId = typeof params.id === 'string' ? params.id : '';
  const { bootstrap, refreshBootstrap } = useAuth();
  const { overview, updateOverview, loadState, setLoadState, loadError, setLoadError, load } =
    useSkillOverview(skillId);

  const [actionError, setActionError] = useState<string | null>(null);
  const [focusBusy, setFocusBusy] = useState(false);
  const [focusOpen, setFocusOpen] = useState(false);
  const [draftFocus, setDraftFocus] = useState('');
  const [focusSaving, setFocusSaving] = useState(false);
  const [focusError, setFocusError] = useState<string | null>(null);
  const [focusIdeas, setFocusIdeas] = useState<string[]>([]);
  const [focusIdeasBusy, setFocusIdeasBusy] = useState(false);
  const [focusIdeasError, setFocusIdeasError] = useState<string | null>(null);

  const isSelected = useMemo(() => {
    if (!skillId) return false;
    if (bootstrap?.today?.skillId === skillId) return true;
    return Boolean(bootstrap?.skills?.some((s) => s.id === skillId && s.isSelected));
  }, [bootstrap, skillId]);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(`/skill/${encodeURIComponent(skillId)}` as never);
  }, [skillId]);

  const makeFocus = async () => {
    if (!skillId || focusBusy || isSelected) return;
    setActionError(null);
    setFocusBusy(true);
    try {
      await selectSkill(skillId);
      await refreshBootstrap();
      await load();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setFocusBusy(false);
    }
  };

  const openFocus = () => {
    if (!overview) return;
    setDraftFocus(overview.skill.focusMilestone);
    setFocusError(null);
    setFocusIdeas([]);
    setFocusIdeasError(null);
    setFocusIdeasBusy(false);
    setFocusOpen(true);
  };

  const saveFocus = async () => {
    if (!overview || focusSaving) return;
    const nextFocus = draftFocus.trim().replace(/\s+/g, ' ');
    if (nextFocus.length < 1) {
      setFocusError('Write your focus.');
      return;
    }
    if (nextFocus.length > 300) {
      setFocusError('Keep your focus to 300 characters or fewer.');
      return;
    }
    setFocusSaving(true);
    setFocusError(null);
    const previousFocus = overview.skill.focusMilestone;
    try {
      const updated = await updateSkillFocus({ skillId: overview.skill.id, focusMilestone: nextFocus });
      const savedFocus = updated?.skill?.focusMilestone?.trim() || nextFocus;
      updateOverview((prev) => {
        if (!prev || prev.skill.id !== overview.skill.id) return prev;
        /* Optimistically refresh the focus and the 2-minute card together so neither shows the
           old focus while the follow-up load() is in flight. */
        return {
          ...prev,
          skill: { ...prev.skill, focusMilestone: savedFocus },
          twoMinPlan: rebaseTwoMinPlan(prev.twoMinPlan, previousFocus, savedFocus),
        };
      });
      setDraftFocus(savedFocus);
      setFocusOpen(false);
      setFocusSaving(false);
      await load();
      await refreshBootstrap();
    } catch (err) {
      setFocusError(errorMessage(err));
      setFocusSaving(false);
    }
  };

  const askOllieForFocusIdeas = async () => {
    if (!overview || focusIdeasBusy) return;
    setFocusIdeasError(null);
    setFocusIdeas([]);
    setFocusIdeasBusy(true);
    const skillForIdeas = overview.skill;
    const canDos = skillForIdeas.ladder.levels.flatMap((level) => level.canDo);
    try {
      const res = await ollieChat({
        surface: 'coach',
        skillId: skillForIdeas.id,
        skipAudio: true,
        messages: [{ role: 'user', content: focusIdeasPrompt(skillForIdeas.name) }],
      });
      const ideas = extractFocusIdeas(res.reply, res.suggestions, canDos, skillForIdeas.focusMilestone);
      setFocusIdeas(ideas);
      if (ideas.length === 0) {
        setFocusIdeasError("Couldn't load ideas. Try again.");
      }
    } catch (err) {
      // Keep the sheet useful offline: varied ladder picks (never the current focus) instead of a dead end.
      const fallback = extractFocusIdeas('', [], canDos, skillForIdeas.focusMilestone);
      setFocusIdeas(fallback);
      setFocusIdeasError(
        fallback.length > 0 ? `Offline. Showing ladder picks. (${errorMessage(err)})` : errorMessage(err),
      );
    } finally {
      setFocusIdeasBusy(false);
    }
  };

  if (!overview && loadState !== 'error') {
    return (
      <Screen>
        <TopBar title="Focus & ladder" onBack={goBack} />
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.indigo} />
        </View>
      </Screen>
    );
  }

  if (loadState === 'error' || !overview) {
    return (
      <Screen>
        <TopBar title="Focus & ladder" onBack={goBack} />
        <ErrorState
          title="We couldn't load this skill"
          message={loadError ?? 'Please try again.'}
          onRetry={() => {
            setLoadState('loading');
            setLoadError(null);
            void load();
          }}
        />
      </Screen>
    );
  }

  const skill = overview.skill;
  const canDos = skill.ladder.levels.flatMap((level) => level.canDo);
  const trimmedDraftFocus = draftFocus.trim().replace(/\s+/g, ' ');
  const focusUnchanged = trimmedDraftFocus === skill.focusMilestone.trim();

  return (
    <Screen bottomPad={48}>
      <TopBar title="Focus & ladder" onBack={goBack} />

      {/* Current focus */}
      <View testID="skill-focus-panel">
      <Card tone="cream" style={styles.focusCard}>
        <View style={styles.rowBetween}>
          <View style={styles.focusEyebrowRow}>
            <Text style={styles.focusStar}>✦</Text>
            <Txt variant="eyebrow" style={styles.focusEyebrow}>
              YOUR FOCUS
            </Txt>
          </View>
          <Pressable
            onPress={openFocus}
            hitSlop={14}
            accessibilityRole="button"
            testID="skill-focus-change"
            style={styles.changeBtn}
          >
            <Txt variant="label" color={colors.indigoDeep} style={{ textDecorationLine: 'underline' }}>
              Change focus
            </Txt>
          </Pressable>
        </View>
        <Reveal key={skill.focusMilestone || 'empty-focus'} y={6} duration={300}>
          <Text style={styles.focusStatement}>
            {skill.focusMilestone || 'No focus set yet.'}
          </Text>
        </Reveal>
        <View style={styles.focusRow}>
          {isSelected ? (
            <View style={styles.selectedRow}>
              <CheckIcon size={15} color={colors.leafDeep} />
              <Text style={styles.selectedText}>Today&apos;s focus</Text>
            </View>
          ) : (
            <Btn
              label={focusBusy ? 'Focusing…' : "Make this Today's focus"}
              variant="indigo"
              size="md"
              loading={focusBusy}
              onPress={() => void makeFocus()}
              style={{ flexGrow: 1 }}
            />
          )}
        </View>
        {actionError ? (
          <View style={{ marginTop: 10 }}>
            <ErrorBanner message={actionError} />
          </View>
        ) : null}
      </Card>
      </View>

      {/* Two-minute plan */}
      <Card tone="mintSoft" style={{ marginTop: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <LeafCheck size={20} />
          <Txt variant="label">Short on time? {overview.twoMinPlan.minutes} minutes</Txt>
        </View>
        <Txt variant="body" style={{ marginTop: 6 }}>
          {overview.twoMinPlan.action}
        </Txt>
        <Pressable
          accessibilityRole="button"
          onPress={() =>
            router.push(
              `/log?skillId=${encodeURIComponent(skill.id)}${isSelected ? '&rescue=1' : ''}` as never,
            )
          }
          style={{ marginTop: 8, alignSelf: 'flex-start' }}
          hitSlop={14}
        >
          <Txt variant="label" color={colors.indigoDeep} style={{ textDecorationLine: 'underline' }}>
            Log 2-minute practice
          </Txt>
        </Pressable>
      </Card>

      {/* Ladder */}
      <SectionHeader title="Your ladder" />
      {skill.ladder.levels.map((level) => (
        <Card key={level.n} tone="cream" style={styles.ladderCard}>
          <View style={styles.ladderHead}>
            <Seal label={String(level.n)} tone={level.n === 1 ? 'marigold' : 'indigo'} size={32} />
            <Txt variant="subhead" style={styles.flex}>
              {level.title}
            </Txt>
          </View>
          <View style={{ marginTop: 8, gap: 6 }}>
            {level.canDo.map((statement) => {
              const current = statement === skill.focusMilestone;
              return (
                <View key={statement} style={[styles.canDoRow, current && styles.canDoRowCurrent]}>
                  <View style={[styles.bullet, current && { backgroundColor: colors.ink }]} />
                  <Txt variant={current ? 'bodyMedium' : 'small'} style={styles.flex}>
                    {statement}
                  </Txt>
                  {current ? <Text style={styles.focusTagText}>FOCUS</Text> : null}
                </View>
              );
            })}
          </View>
          {level.exampleProof ? (
            <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 8, fontStyle: 'italic' }}>
              Example proof: {level.exampleProof}
            </Txt>
          ) : null}
        </Card>
      ))}
      {skill.ladder.starterTask || skill.ladder.firstWeekPlan ? (
        <Card tone="paper" style={{ marginTop: 2 }}>
          {skill.ladder.starterTask ? (
            <>
              <Txt variant="eyebrow">Starter task</Txt>
              <Txt variant="body" style={{ marginTop: 4 }}>
                {skill.ladder.starterTask}
              </Txt>
            </>
          ) : null}
          {skill.ladder.firstWeekPlan ? (
            <>
              <Txt variant="eyebrow" style={{ marginTop: 12 }}>
                First week
              </Txt>
              <Txt variant="small" style={{ marginTop: 4 }}>
                {skill.ladder.firstWeekPlan}
              </Txt>
            </>
          ) : null}
        </Card>
      ) : null}

      {/* Focus sheet — free-text focus + Ollie ideas + ladder quick picks */}
      <Sheet
        visible={focusOpen}
        onClose={() => {
          if (!focusSaving) setFocusOpen(false);
        }}
        title="Choose a focus"
        footer={
          <>
            {focusError ? <ErrorBanner message={focusError} /> : null}
            <Btn
              testID="skill-focus-save"
              label={focusSaving ? 'Saving focus…' : 'Save focus'}
              onPress={() => void saveFocus()}
              loading={focusSaving}
              disabled={!trimmedDraftFocus || trimmedDraftFocus.length > 300 || focusUnchanged}
            />
          </>
        }
      >
        <Txt variant="small" style={{ marginBottom: 10 }}>
          Write your own focus, or pick one below.
        </Txt>
        <Field
          testID="skill-focus-input"
          label="Write my own focus"
          value={draftFocus}
          onChangeText={(text) => {
            setDraftFocus(text);
            if (focusError) setFocusError(null);
          }}
          placeholder="e.g. Play one full song without stopping"
          multiline
          maxLength={300}
          hint={`${draftFocus.trim().length}/300 characters`}
          editable={!focusSaving}
          inputStyle={styles.focusInput}
        />

        <Pressable
          testID="skill-focus-ideas"
          accessibilityRole="button"
          accessibilityLabel="Ask Ollie for focus ideas"
          onPress={() => void askOllieForFocusIdeas()}
          disabled={focusIdeasBusy}
          style={({ pressed }) => [styles.ideasBtn, pressed && { opacity: 0.88 }]}
        >
          <View style={styles.ideasOrb}>
            <OllieStamp size={27} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.ideasBtnTitle}>
              {focusIdeasBusy ? 'Asking Ollie…' : 'Ask Ollie for ideas'}
            </Text>
            <Text style={styles.ideasBtnSub} numberOfLines={1}>
              {focusIdeasBusy ? 'Drafting three ideas…' : 'Tap one to use it'}
            </Text>
          </View>
          {focusIdeasBusy ? (
            <ThinkingOrbit size={24} color={colors.vermilion} accent={colors.marigold} />
          ) : (
            <Text style={styles.ideasSpark}>✦</Text>
          )}
        </Pressable>
        {focusIdeasBusy ? (
          <View style={styles.ideasLoading} testID="skill-focus-ideas-loading">
            <View style={styles.ideasLoadingHead}>
              <ThinkingOrbit size={22} color={colors.vermilion} accent={colors.marigold} />
              <View style={styles.flex}>
                <Text style={styles.ideasLoadingTitle}>Drafting three ideas…</Text>
              </View>
              <FluidBars
                active
                bars={8}
                height={18}
                barWidth={2.5}
                gap={2}
                color={colors.inkMuted}
                activeColor={colors.vermilion}
                seed={11}
              />
            </View>
            <SkeletonPulse style={styles.ideasSkeletonWrap}>
              <View style={[styles.ideaSkeleton, { width: '94%' }]} />
              <View style={[styles.ideaSkeleton, { width: '86%' }]} />
              <View style={[styles.ideaSkeleton, { width: '90%' }]} />
            </SkeletonPulse>
          </View>
        ) : null}
        {focusIdeasError ? (
          <Txt variant="small" color={colors.vermilionDeep} style={{ marginTop: 6 }}>
            {focusIdeasError}
          </Txt>
        ) : null}
        {focusIdeas.length > 0 ? (
          <View style={styles.ideasList} testID="skill-focus-ideas-list">
            <Txt variant="eyebrow" style={{ marginBottom: 6 }}>
              Ollie&apos;s ideas · tap to use
            </Txt>
            {focusIdeas.map((idea, index) => {
              const selected = trimmedDraftFocus === idea;
              return (
                <Reveal key={`${idea}-${index}`} delay={index * 70} y={8}>
                  <Pressable
                    testID={`skill-focus-idea-${index}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => {
                      setDraftFocus(idea);
                      if (focusError) setFocusError(null);
                    }}
                    style={[styles.ideaCard, selected && styles.ideaCardOn]}
                  >
                    <View style={styles.ideaNum}>
                      <Text style={styles.ideaNumText}>{index + 1}</Text>
                    </View>
                    <Txt variant={selected ? 'bodyMedium' : 'small'} style={styles.flex}>
                      {idea}
                    </Txt>
                    {selected ? <CheckIcon size={16} /> : <Text style={styles.ideaPlus}>+</Text>}
                  </Pressable>
                </Reveal>
              );
            })}
          </View>
        ) : null}

        <View style={styles.ladderDivider}>
          <View style={styles.ladderLine} />
          <Txt variant="eyebrow">From your ladder · quick picks</Txt>
          <View style={styles.ladderLine} />
        </View>
        {skill.ladder.levels.map((level) => (
          <View key={level.n} style={{ marginBottom: 12 }}>
            <Txt variant="eyebrow" style={{ marginBottom: 6 }}>
              Level {level.n} · {level.title}
            </Txt>
            {level.canDo.map((statement) => {
              const selected = draftFocus === statement;
              return (
                <Pressable
                  key={statement}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setDraftFocus(statement);
                    setFocusError(null);
                  }}
                  style={[styles.focusOption, selected && styles.focusOptionOn]}
                >
                  <Txt variant={selected ? 'bodyMedium' : 'small'} style={styles.flex}>
                    {statement}
                  </Txt>
                  {selected ? <CheckIcon size={17} /> : null}
                </Pressable>
              );
            })}
          </View>
        ))}
        {canDos.length === 0 ? (
          <Txt variant="body">No ladder statements available yet for this skill.</Txt>
        ) : null}
        {/* Keep the last ladder quick pick clear of the pinned Save footer. */}
        <View style={{ height: 28 }} />
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  focusCard: { marginTop: 8 },
  focusEyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  focusStar: { fontFamily: fonts.bold, fontSize: 12, lineHeight: 14, color: colors.vermilionDeep },
  focusEyebrow: { letterSpacing: 0.8 },
  changeBtn: { paddingVertical: 4, paddingLeft: 8 },
  focusStatement: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 22,
    lineHeight: 28,
    color: colors.ink,
    marginTop: 6,
  },
  focusRow: { flexDirection: 'row', marginTop: 12, alignItems: 'center' },
  selectedRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  selectedText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.leafDeep },
  ladderCard: { marginBottom: 12, padding: 14 },
  ladderHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  canDoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 5,
  },
  canDoRowCurrent: {
    backgroundColor: colors.butterSoft,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 8,
  },
  focusTagText: { fontFamily: fonts.bold, fontSize: 9.5, letterSpacing: 0.6, color: colors.vermilionDeep },
  bullet: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.inkMuted,
    marginTop: 6,
  },
  focusInput: { minHeight: 78, backgroundColor: colors.cream },
  ideasBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 16,
    backgroundColor: colors.butterSoft,
    paddingHorizontal: 10,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  ideasOrb: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.butter,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  ideasBtnTitle: { fontFamily: fonts.display, fontWeight: '700', fontSize: 15.5, lineHeight: 20, color: colors.ink },
  ideasBtnSub: { fontFamily: fonts.medium, fontSize: 11.5, lineHeight: 15, color: colors.inkSoft, marginTop: 1 },
  ideasSpark: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 24, color: colors.vermilionDeep },
  ideasList: { marginTop: 10, marginBottom: 2, marginLeft: 8, paddingLeft: 10, borderLeftWidth: 2, borderLeftColor: colors.butter },
  ideaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginBottom: 6,
  },
  ideaCardOn: { backgroundColor: colors.leafSoft },
  ideaNum: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.ink,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ideaNumText: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 13, color: colors.white },
  ideaPlus: { fontFamily: fonts.bold, fontSize: 18, lineHeight: 20, color: colors.indigoDeep },
  ladderDivider: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, marginBottom: 10 },
  ladderLine: { flex: 1, height: 1, backgroundColor: colors.hairline },
  focusOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.white,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 6,
  },
  focusOptionOn: { backgroundColor: colors.butterSoft },
  ideasLoading: {
    marginTop: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.paper,
    paddingHorizontal: 10,
    paddingVertical: 9,
  },
  ideasLoadingHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  ideasLoadingTitle: { fontFamily: fonts.bold, fontSize: 13, lineHeight: 17, color: colors.ink },
  ideasSkeletonWrap: { marginTop: 10, gap: 6 },
  ideaSkeleton: { height: 34, borderRadius: 11, backgroundColor: 'rgba(27,26,47,0.12)' },
});
