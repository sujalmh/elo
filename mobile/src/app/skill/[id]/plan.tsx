import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/state/auth';
import { useSkillOverview } from '@/state/skillOverview';
import { errorMessage } from '@/api/client';
import { updatePlan } from '@/api/endpoints';
import { colors, layout } from '@/theme/tokens';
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
import { PlanEditorFields } from '@/components/PlanEditor';
import { buildIfThenText, cleanPlan, formatScheduleSummary, type SkillPlan } from '@/lib/format';

export default function SkillPlanScreen() {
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
  const plan = bootstrap?.skills?.find((s) => s.id === skill.id)?.plan ?? overview.plan;

  return (
    <Screen bottomPad={layout.pushedBottomPad}>
      <TopBar title="Plan" onBack={goBack} />

      {planNotice ? <NoticeBanner tone="success" message={planNotice} /> : null}

      <Card tone="cream" style={{ marginTop: 8 }}>
        <View style={styles.planHead}>
          <View style={styles.flex}>
            <Txt variant="eyebrow">SCHEDULE</Txt>
            <Txt variant="subhead" style={{ marginTop: 3 }}>
              {formatScheduleSummary(plan)}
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
        {plan.ifThenText?.trim() ? (
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 10, fontStyle: 'italic' }}>
            {plan.ifThenText.trim()}
          </Txt>
        ) : null}
      </Card>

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
});
