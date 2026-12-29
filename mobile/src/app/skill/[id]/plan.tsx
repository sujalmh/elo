import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/state/auth';
import { useSkillOverview } from '@/state/skillOverview';
import { useT } from '@/i18n/I18nProvider';
import { errorMessage } from '@/api/client';
import { updatePlan } from '@/api/endpoints';
import { colors, fonts, layout } from '@/theme/tokens';
import {
  Btn,
  Card,
  ErrorBanner,
  ErrorState,
  NoticeBanner,
  Screen,
  Sheet,
  TopBar,
  Txt,
} from '@/components/ui';
import { LeafCheck } from '@/components/icons';
import { PlanEditorFields } from '@/components/PlanEditor';
import {
  buildIfThenText,
  cleanPlan,
  DAY_TOGGLES,
  formatScheduleSummary,
  type SkillPlan,
} from '@/lib/format';

export default function SkillPlanScreen() {
  const t = useT();
  const params = useLocalSearchParams<{ id?: string }>();
  const skillId = typeof params.id === 'string' ? params.id : '';
  const { bootstrap, refreshBootstrap } = useAuth();
  const { overview, updateOverview, loadState, setLoadState, loadError, setLoadError, load } =
    useSkillOverview(skillId);

  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [draftPlan, setDraftPlan] = useState<SkillPlan>(cleanPlan(null));
  const [planSaving, setPlanSaving] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(`/skill/${encodeURIComponent(skillId)}` as never);
  }, [skillId]);

  const openPlan = () => {
    if (!overview) return;
    /* Prefer the latest bootstrap plan so a schedule Ollie just changed in chat is what the
       edit sheet opens with, even before this screen refetches. */
    const latestPlan =
      bootstrap?.skills?.find((s) => s.id === overview.skill.id)?.plan ?? overview.plan;
    setDraftPlan(cleanPlan(latestPlan));
    setPlanError(null);
    setPlanNotice(null);
    setPlanOpen(true);
  };

  const savePlan = async () => {
    if (!overview || planSaving) return;
    const draft = cleanPlan(draftPlan);
    if (draft.daysOfWeek.filter(Boolean).length < 2) {
      setPlanError('Pick at least 2 practice days.');
      return;
    }
    setPlanSaving(true);
    setPlanError(null);
    try {
      const res = await updatePlan({
        skillId: overview.skill.id,
        daysOfWeek: draft.daysOfWeek,
        minutesTarget: draft.minutesTarget,
        preferredTime: draft.preferredTime,
        ifThenText: buildIfThenText(overview.skill.name, draft),
      });
      /* Reflect the saved plan immediately from the PATCH response so the summary never
         flashes the old schedule (e.g. missing a newly enabled day) while the refetch runs. */
      if (res?.plan) {
        updateOverview((prev) => (prev ? { ...prev, plan: res.plan } : prev));
      }
      setPlanOpen(false);
      setPlanSaving(false);
      setPlanNotice('Plan updated.');
      await load();
      await refreshBootstrap();
    } catch (err) {
      setPlanError(errorMessage(err));
      setPlanSaving(false);
    }
  };

  if (!overview && loadState !== 'error') {
    return (
      <Screen bottomPad={layout.pushedBottomPad}>
        <TopBar title="Plan" onBack={goBack} />
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.indigo} />
        </View>
      </Screen>
    );
  }

  if (loadState === 'error' || !overview) {
    return (
      <Screen bottomPad={layout.pushedBottomPad}>
        <TopBar title="Plan" onBack={goBack} />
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
  const shelfSkill = bootstrap?.skills?.find((s) => s.id === skill.id);
  const rawPlan = shelfSkill?.plan ?? overview.plan;
  const plan = cleanPlan(rawPlan);
  const ifThen = rawPlan.ifThenText?.trim() || buildIfThenText(skill.name, plan);
  const practiceDays = DAY_TOGGLES.filter((day) => plan.daysOfWeek[day.index] === true).length;
  const isTodayFocus =
    bootstrap?.today?.skillId === skill.id || shelfSkill?.isSelected === true;
  const twoMinFocus = (overview.twoMinPlan.focusMilestone || skill.focusMilestone || '').trim();
  const twoMinTitle =
    overview.twoMinPlan.minutes === 2
      ? t('Two minutes')
      : t(`${overview.twoMinPlan.minutes} minutes`);
  const twoMinLine = twoMinFocus ? `${twoMinTitle}: ${twoMinFocus}` : twoMinTitle;

  return (
    <Screen bottomPad={layout.pushedBottomPad}>
      <TopBar title="Plan" onBack={goBack} />

      {planNotice ? <NoticeBanner tone="success" message={planNotice} /> : null}

      <Card tone="cream" style={{ marginTop: 8 }}>
        <View style={styles.planHead}>
          <View style={styles.flex}>
            <Txt variant="eyebrow">SCHEDULE</Txt>
            <Txt variant="subhead" style={{ marginTop: 3 }}>
              {formatScheduleSummary(plan, t)}
            </Txt>
          </View>
          <Pressable
            onPress={openPlan}
            hitSlop={14}
            accessibilityRole="button"
            testID="skill-plan-edit"
            style={styles.editLink}
          >
            <Txt variant="label" color={colors.indigoDeep} style={{ textDecorationLine: 'underline' }}>
              Edit plan
            </Txt>
          </Pressable>
        </View>
        {ifThen ? (
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 10, fontStyle: 'italic' }}>
            {ifThen}
          </Txt>
        ) : null}
      </Card>

      <View testID="skill-plan-week">
        <Card tone="cream" style={{ marginTop: layout.cardGap }}>
          <View style={styles.weekHead}>
            <Txt variant="eyebrow">THIS WEEK</Txt>
            <Txt variant="small">
              {practiceDays} {practiceDays === 1 ? 'practice day' : 'practice days'}
            </Txt>
          </View>
          <View style={styles.weekRow}>
            {DAY_TOGGLES.map((day) => {
              const on = plan.daysOfWeek[day.index] === true;
              return (
                <View
                  key={day.index}
                  testID={`skill-plan-day-${day.index}`}
                  accessible
                  accessibilityRole="text"
                  accessibilityLabel={`${t(day.long)}: ${on ? t('practice day') : t('rest day')}`}
                  style={styles.dayCol}
                >
                  <Txt variant="tiny" style={[styles.dayLabel, on && styles.dayLabelOn]}>
                    {day.short}
                  </Txt>
                  <View style={[styles.dayToken, on ? styles.dayTokenOn : styles.dayTokenOff]}>
                    {on ? <View style={styles.dayDot} /> : <View style={styles.dayRestDash} />}
                  </View>
                </View>
              );
            })}
          </View>
        </Card>
      </View>

      <View testID="skill-plan-2min">
        <Card tone="mintSoft" style={{ marginTop: layout.cardGap }}>
          <View style={styles.twoMinRow}>
            <LeafCheck size={20} />
            <Txt variant="label" style={styles.flex}>
              {twoMinLine}
            </Txt>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              router.push(
                `/log?skillId=${encodeURIComponent(skill.id)}${isTodayFocus ? '&rescue=1' : ''}` as never,
              )
            }
            style={styles.twoMinLink}
            hitSlop={12}
          >
            <Txt variant="label" color={colors.indigoDeep} style={{ textDecorationLine: 'underline' }}>
              Log 2-minute practice
            </Txt>
          </Pressable>
        </Card>
      </View>

      {/* Plan edit sheet */}
      <Sheet
        visible={planOpen}
        onClose={() => {
          if (!planSaving) setPlanOpen(false);
        }}
        title={`${skill.name} plan`}
        footer={
          <>
            {planError ? <ErrorBanner message={planError} /> : null}
            <Btn
              testID="skill-plan-save"
              label={planSaving ? 'Saving your plan…' : 'Save plan'}
              onPress={() => void savePlan()}
              loading={planSaving}
              disabled={draftPlan.daysOfWeek.filter(Boolean).length < 2}
            />
          </>
        }
      >
        <PlanEditorFields plan={draftPlan} onChange={setDraftPlan} />
        <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 12 }}>
          {buildIfThenText(skill.name, draftPlan)}
        </Txt>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  planHead: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  editLink: { paddingVertical: 2, paddingHorizontal: 2 },
  weekHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  weekRow: { flexDirection: 'row', marginTop: 12 },
  dayCol: { flex: 1, alignItems: 'center' },
  dayLabel: { fontFamily: fonts.semibold, fontSize: 10.5, lineHeight: 14, color: colors.inkSoft },
  dayLabelOn: { fontFamily: fonts.bold, color: colors.ink },
  dayToken: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  dayTokenOn: {
    backgroundColor: colors.butter,
    borderColor: colors.ink,
    boxShadow: '1.5px 1.5px 0px #272838',
  },
  dayTokenOff: { backgroundColor: colors.cream, borderColor: 'rgba(39,40,56,0.24)' },
  dayDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.ink },
  dayRestDash: { width: 8, height: 2, borderRadius: 1, backgroundColor: 'rgba(39,40,56,0.32)' },
  twoMinRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  twoMinLink: { marginTop: 8, alignSelf: 'flex-start', paddingVertical: 2 },
});
