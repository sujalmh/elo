import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useAuth } from '@/state/auth';
import { useOllieChat } from '@/state/ollieChat';
import { errorMessage } from '@/api/client';
import {
  getLeaderboard,
  getReadingOverview,
  getSkillOverview,
  selectSkill,
  updatePlan,
  updateSkillFocus,
} from '@/api/endpoints';
import {
  LEVEL_LABELS,
  type GlobalLeaderboardResponse,
  type ReadingOverviewResponse,
  type SkillOverviewResponse,
} from '@/api/contracts';
import { isReadingSkillName, skillTheme, skillVisualFor } from '@/theme/skillTheme';
import { colors, fonts, shadows, space } from '@/theme/tokens';
import {
  Badge,
  Btn,
  Card,
  ErrorBanner,
  ErrorState,
  NoticeBanner,
  ProgressBar,
  Screen,
  Seal,
  SectionHeader,
  Sheet,
  Txt,
} from '@/components/ui';
import { CheckIcon, LeafCheck, MicIcon } from '@/components/icons';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { PlanEditorFields } from '@/components/PlanEditor';
import {
  buildIfThenText,
  cleanPlan,
  eventLabel,
  formatMinutes,
  formatProofDate,
  formatScheduleSummary,
  practiceStatusLabel,
  type SkillPlan,
} from '@/lib/format';

function statusTone(status: string): 'leaf' | 'marigold' | 'vermilion' | 'neutral' | 'sky' {
  if (status === 'scored') return 'leaf';
  if (status === 'needs_witness' || status === 'pending' || status === 'technical_pending') return 'marigold';
  if (status === 'rejected' || status === 'void' || status === 'missed') return 'vermilion';
  if (status === 'logged') return 'sky';
  return 'neutral';
}

export default function SkillDetailScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const skillId = typeof params.id === 'string' ? params.id : '';
  const { bootstrap, refreshBootstrap } = useAuth();
  const { openOllie } = useOllieChat();

  const [overview, setOverview] = useState<SkillOverviewResponse | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(
    skillId ? 'loading' : 'error',
  );
  const [loadError, setLoadError] = useState<string | null>(
    skillId ? null : 'We could not find that skill.',
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [focusBusy, setFocusBusy] = useState(false);
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  const [planOpen, setPlanOpen] = useState(false);
  const [draftPlan, setDraftPlan] = useState<SkillPlan>(cleanPlan(null));
  const [planSaving, setPlanSaving] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);

  const [focusOpen, setFocusOpen] = useState(false);
  const [draftFocus, setDraftFocus] = useState('');
  const [focusSaving, setFocusSaving] = useState(false);
  const [focusError, setFocusError] = useState<string | null>(null);

  const [lbOpen, setLbOpen] = useState(false);
  const [lbData, setLbData] = useState<GlobalLeaderboardResponse | null>(null);
  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);

  const [readingLookup, setReadingLookup] = useState<{
    skillId: string;
    overview: ReadingOverviewResponse | null;
  } | null>(null);

  const load = useCallback(async () => {
    if (!skillId) {
      return;
    }
    try {
      const res = await getSkillOverview(skillId);
      setOverview(res);
      setLoadError(null);
      setLoadState('ready');
    } catch (err) {
      setLoadError(errorMessage(err));
      setLoadState('error');
    }
  }, [skillId]);

  useFocusEffect(
    useCallback(() => {
      void load();
      void refreshBootstrap();
    }, [load, refreshBootstrap]),
  );

  const skillName = overview?.skill.name;
  const isReading = isReadingSkillName(skillName);

  // Quietly load (and refresh on focus) the Reading summary for a Reading skill.
  const readingSkillKey = isReading && skillId ? skillId : '';
  useFocusEffect(
    useCallback(() => {
      if (!readingSkillKey) return undefined;
      let alive = true;
      getReadingOverview(readingSkillKey)
        .then((res) => {
          if (alive) setReadingLookup({ skillId: readingSkillKey, overview: res });
        })
        .catch(() => {
          if (alive) {
            setReadingLookup((prev) =>
              prev && prev.skillId === readingSkillKey ? prev : { skillId: readingSkillKey, overview: null },
            );
          }
        });
      return () => {
        alive = false;
      };
    }, [readingSkillKey]),
  );

  const reading = readingLookup && readingLookup.skillId === skillId ? readingLookup.overview : null;
  const readingLoading = isReading && (!readingLookup || readingLookup.skillId !== skillId);

  const isSelected = useMemo(() => {
    if (!skillId) return false;
    if (bootstrap?.today?.skillId === skillId) return true;
    return Boolean(bootstrap?.skills?.some((s) => s.id === skillId && s.isSelected));
  }, [bootstrap, skillId]);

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
        setOverview((prev) => (prev ? { ...prev, plan: res.plan } : prev));
      }
      setPlanOpen(false);
      setPlanSaving(false);
      setPlanNotice('Plan updated — it applies from the next Proof Day.');
      await load();
      await refreshBootstrap();
    } catch (err) {
      setPlanError(errorMessage(err));
      setPlanSaving(false);
    }
  };

  const openFocus = () => {
    if (!overview) return;
    setDraftFocus(overview.skill.focusMilestone);
    setFocusError(null);
    setFocusOpen(true);
  };

  const saveFocus = async () => {
    if (!overview || focusSaving) return;
    if (!draftFocus.trim()) {
      setFocusError('Pick a focus from your ladder.');
      return;
    }
    setFocusSaving(true);
    setFocusError(null);
    try {
      await updateSkillFocus({ skillId: overview.skill.id, focusMilestone: draftFocus });
      setFocusOpen(false);
      setFocusSaving(false);
      await load();
      await refreshBootstrap();
    } catch (err) {
      setFocusError(errorMessage(err));
      setFocusSaving(false);
    }
  };

  const openLadder = async () => {
    if (!overview) return;
    setLbOpen(true);
    setLbLoading(true);
    setLbError(null);
    try {
      const res = await getLeaderboard(overview.skill.name);
      setLbData(res);
    } catch (err) {
      setLbError(errorMessage(err));
      setLbData(null);
    } finally {
      setLbLoading(false);
    }
  };

  if (loadState === 'loading' && !overview) {
    return (
      <Screen>
        <View style={styles.topPad}>
          <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              ‹ Back
            </Txt>
          </Pressable>
        </View>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.indigo} />
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 12 }}>
            Loading your skill…
          </Txt>
        </View>
      </Screen>
    );
  }

  if (loadState === 'error' || !overview) {
    return (
      <Screen>
        <View style={styles.topPad}>
          <Pressable onPress={() => router.back()} hitSlop={8} accessibilityRole="button">
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              ‹ Back
            </Txt>
          </Pressable>
        </View>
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
  /* bootstrap is refreshed whenever Ollie applies a chat action, so its plan (minutes, schedule,
     adapted if-then sentence) updates this screen immediately. */
  const bootstrapSkill = bootstrap?.skills?.find((s) => s.id === skill.id);
  const plan = bootstrapSkill?.plan ?? overview.plan;
  const stats = overview.stats;
  const v = skillTheme(bootstrapSkill?.themeKey);
  const skillIcon = bootstrapSkill?.icon ?? skillVisualFor(skill.name).icon;
  const canDos = skill.ladder.levels.flatMap((level) => level.canDo);
  const focusUnchanged = draftFocus === skill.focusMilestone;
  const elo = overview.elo;

  return (
    <Screen bottomPad={48}>
      {/* Hero */}
      <View style={styles.heroWrap}>
          <View style={styles.topPad}>
            <Pressable
              onPress={() => {
                if (router.canGoBack()) router.back();
                else router.replace('/skills' as never);
              }}
              hitSlop={10}
              accessibilityRole="button"
              style={styles.backPill}
            >
              <Txt variant="label" color={colors.ink}>
                ‹ Back
              </Txt>
            </Pressable>
          </View>

          <Card padded={false} style={styles.heroCard}>
            <View style={[styles.heroBand, { backgroundColor: v.bg }]}>
              <View style={styles.heroTile}>
                <SkillGlyph icon={skillIcon} size={36} />
              </View>
              <View style={styles.flex}>
                <Txt variant="eyebrow" color={v.ink} style={{ opacity: 0.85 }}>
                  {LEVEL_LABELS[skill.declaredLevel]}
                </Txt>
                <Txt variant="title" color={v.ink} style={{ marginTop: 2 }}>
                  {skill.name}
                </Txt>
              </View>
            </View>
            <View style={styles.heroBody}>
              <View style={styles.rowBetween}>
                <Txt variant="eyebrow">Current focus</Txt>
                <Pressable onPress={openFocus} hitSlop={8} accessibilityRole="button">
                  <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                    Change
                  </Txt>
                </Pressable>
              </View>
              <Txt variant="bodyMedium" style={{ marginTop: 4 }}>
                {skill.focusMilestone || 'Pick a focus from your ladder.'}
              </Txt>

              <View style={styles.focusRow}>
                {isSelected ? (
                  <Badge label="Selected for Today" tone="marigold" />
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
              {/* Ollie is the coach for this skill: talk to him about the log, plan or focus. */}
              <Btn
                testID="skill-ask-ollie"
                label="Ask Ollie about this skill"
                variant="secondary"
                size="md"
                icon={<MicIcon size={20} color={colors.ink} />}
                onPress={() =>
                  openOllie({
                    surface: 'progress',
                    skillId: skill.id,
                    skillName: skill.name,
                    intro: `Ask Ollie about ${skill.name}`,
                  })
                }
                style={{ marginTop: 10 }}
              />
              {actionError ? (
                <View style={{ marginTop: 10 }}>
                  <ErrorBanner message={actionError} />
                </View>
              ) : null}
            </View>
          </Card>
        </View>

        {/* Two-minute plan */}
        <Card tone="marigoldSoft" style={{ marginTop: 16 }}>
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
            hitSlop={8}
          >
            <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
              Log this short practice
            </Txt>
          </Pressable>
        </Card>

        {/* Stats strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.statsStrip}
          style={{ marginHorizontal: -space.xl }}
        >
          <StatPill label="Proof quality" value={stats.proofQuality != null ? stats.proofQuality.toFixed(1) : '—'} />
          <StatPill
            label="Consistency"
            value={stats.consistency != null ? `${Math.round(stats.consistency * 100)}%` : '—'}
          />
          <StatPill
            label="Growth"
            value={stats.growthIndex != null ? `${Math.round(stats.growthIndex * 100)}%` : '—'}
          />
          <StatPill label="Streak" value={`${stats.currentStreak}d`} />
          <StatPill label="Total time" value={formatMinutes(stats.totalMinutes)} />
          <StatPill label="Full proofs" value={`${stats.proofsFull}`} />
        </ScrollView>

        {/* Plan */}
        <SectionHeader
          title="Your plan"
          right={
            <Pressable onPress={openPlan} hitSlop={8} accessibilityRole="button">
              <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                Edit plan
              </Txt>
            </Pressable>
          }
        />
        {planNotice ? <NoticeBanner tone="success" message={planNotice} /> : null}
        <Card tone="cream">
          <Txt variant="subhead">{formatScheduleSummary(plan)}</Txt>
          {plan.ifThenText?.trim() ? (
            <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 5 }}>
              {plan.ifThenText.trim()}
            </Txt>
          ) : null}
          <Txt variant="tiny" style={{ marginTop: 8 }}>
            Plan edits apply from the next Proof Day.
          </Txt>
        </Card>

        {/* Elo rating */}
        <SectionHeader title="Elo rating" />
        <Card tone="cream">
          <View style={styles.eloRow}>
            <View style={styles.flex}>
              <Txt variant="eyebrow">Rating</Txt>
              <Txt style={styles.eloRating}>{elo?.rating != null ? Math.round(elo.rating) : '—'}</Txt>
              <Txt variant="small" color={colors.inkSoft}>
                {elo?.rating != null
                  ? `${elo.rank != null ? `#${elo.rank} globally` : 'Unranked'}${elo.delta != null ? ` · ${elo.delta >= 0 ? '+' : ''}${elo.delta} last proof` : ''}`
                  : 'Submit a rated proof to join the ladder.'}
              </Txt>
            </View>
            <Seal label="Elo" tone="indigo" size={46} />
          </View>
          <Btn
            label="View global ladder"
            variant="secondary"
            size="md"
            onPress={() => void openLadder()}
            style={{ marginTop: 12 }}
          />
        </Card>

        {/* Ladder */}
        <SectionHeader title="Your ladder" caption="Five levels, three can-do statements each" />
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
                    {current ? <Badge label="Focus" tone="marigold" /> : null}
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

        {/* Reading */}
        {isReading ? (
          <>
            <SectionHeader title="Reading" caption="Books inside this skill" />
            <Card tone="leafSoft">
              {readingLoading && !reading ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator size="small" color={colors.indigo} />
                  <Txt variant="small">Loading your reading…</Txt>
                </View>
              ) : reading?.current ? (
                <>
                  <Txt variant="eyebrow">Currently reading</Txt>
                  <Txt variant="heading" style={{ marginTop: 3 }} numberOfLines={2}>
                    {reading.current.title}
                  </Txt>
                  {reading.current.authors.length > 0 ? (
                    <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 2 }}>
                      {reading.current.authors.join(', ')}
                    </Txt>
                  ) : null}
                  {reading.current.progressPct != null ? (
                    <View style={{ marginTop: 10 }}>
                      <ProgressBar value={reading.current.progressPct / 100} color={colors.leaf} height={10} />
                      <Txt variant="tiny" style={{ marginTop: 4 }}>
                        {Math.round(reading.current.progressPct)}% read
                      </Txt>
                    </View>
                  ) : null}
                </>
              ) : (
                <Txt variant="bodyMedium">No book on the go yet.</Txt>
              )}
              {reading ? (
                <Txt variant="small" style={{ marginTop: 10 }}>
                  {reading.pagesThisWeek} pages this week · {reading.pagesPerDay7d.toFixed(1)} pages/day ·{' '}
                  {reading.finishedCount} finished
                </Txt>
              ) : null}
              <Btn
                label="Open Reading"
                variant="leaf"
                size="md"
                onPress={() => router.push(`/reading/${encodeURIComponent(skill.id)}` as never)}
                style={{ marginTop: 12 }}
              />
            </Card>
          </>
        ) : null}

        {/* Practice log */}
        <SectionHeader
          title="Practice log"
          caption={overview.practiceLog.length > 0 ? 'Tap a scored day to reopen its card' : undefined}
        />
        {overview.practiceLog.length === 0 ? (
          <Card tone="paper">
            <Txt variant="bodyMedium">No practice logged for {skill.name} yet.</Txt>
            <Txt variant="small" style={{ marginTop: 3 }}>
              Log your first practice from Today and it will show up here.
            </Txt>
          </Card>
        ) : (
          <Card padded={false} style={{ overflow: 'hidden' }}>
            {overview.practiceLog.slice(0, 12).map((entry, index, list) => {
              const badgeLabel =
                entry.proofScore != null
                  ? entry.proofScore.toFixed(1)
                  : entry.dayStatus === 'logged'
                    ? 'Logged'
                    : practiceStatusLabel(entry.dayStatus);
              const row = (
                <View style={[styles.logRow, index < list.length - 1 && styles.logRowBorder]}>
                  <View style={styles.logDate}>
                    <Txt variant="label">{formatProofDate(entry.proofDate)}</Txt>
                    <Txt variant="tiny">{eventLabel(entry.event)}</Txt>
                  </View>
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium" numberOfLines={1}>
                      {entry.loggedMinutes != null ? `${entry.loggedMinutes} min` : practiceStatusLabel(entry.dayStatus)}
                      {entry.isBonus ? ' · Bonus' : ''}
                      {entry.isRescue ? ' · Rescue' : ''}
                      {entry.isBaseline ? ' · Baseline' : ''}
                    </Txt>
                    <Txt variant="small" numberOfLines={1}>
                      {entry.note?.trim() || practiceStatusLabel(entry.dayStatus)}
                    </Txt>
                  </View>
                  <Badge label={badgeLabel} tone={statusTone(entry.proofScore != null ? 'scored' : entry.dayStatus)} />
                </View>
              );
              return entry.proofId ? (
                <Pressable
                  key={entry.proofId}
                  accessibilityRole="button"
                  onPress={() => router.push(`/receipt/${encodeURIComponent(entry.proofId as string)}` as never)}
                >
                  {row}
                </Pressable>
              ) : (
                <View key={`${entry.proofDate}-${index}`}>{row}</View>
              );
            })}
          </Card>
        )}

        {/* Notebook */}
        {overview.notebook.length > 0 ? (
          <>
            <SectionHeader title="Notebook" caption="Things Ollie has filed away from your proofs" />
            <Card tone="cream" style={{ paddingVertical: 4 }}>
              {overview.notebook.slice(0, 8).map((note, index, list) => (
                <View key={note.id} style={[styles.noteRow, index < list.length - 1 && styles.logRowBorder]}>
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium">{note.title}</Txt>
                    <Txt variant="tiny" style={{ marginTop: 2 }}>
                      {eventLabel(note.event)} · {formatProofDate(note.proofDate)}
                    </Txt>
                  </View>
                  <Badge
                    label={note.status === 'learned' ? 'Learned' : note.status === 'retained' ? 'Retained' : 'Relearn'}
                    tone={note.status === 'retained' ? 'leaf' : note.status === 'learned' ? 'marigold' : 'vermilion'}
                  />
                </View>
              ))}
            </Card>
          </>
        ) : null}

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
        <PlanEditorFields plan={draftPlan} onChange={setDraftPlan} skillName={skill.name} />
        <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 12 }}>
          {buildIfThenText(skill.name, draftPlan)}
        </Txt>
      </Sheet>

      {/* Focus sheet */}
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
              label={focusSaving ? 'Saving focus…' : 'Save focus'}
              onPress={() => void saveFocus()}
              loading={focusSaving}
              disabled={!draftFocus.trim() || focusUnchanged}
            />
          </>
        }
      >
        <Txt variant="small" style={{ marginBottom: 12 }}>
          Pick one can-do statement from your ladder. Today&apos;s prompt and 2-minute version use it.
        </Txt>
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
      </Sheet>

      {/* Global ladder sheet */}
      <Sheet
        visible={lbOpen}
        onClose={() => setLbOpen(false)}
        title={`${skill.name} ladder`}
        footer={
          <Btn
            label="Close"
            variant="secondary"
            size="md"
            onPress={() => setLbOpen(false)}
          />
        }
      >
        {lbLoading ? (
          <View style={styles.loadingRow}>
            <ActivityIndicator size="small" color={colors.indigo} />
            <Txt variant="small">Loading the global ladder…</Txt>
          </View>
        ) : lbError ? (
          <ErrorBanner message={lbError} onRetry={() => void openLadder()} />
        ) : lbData ? (
          <>
            <Txt variant="small" style={{ marginBottom: 10 }}>
              {lbData.totalPlayers} {lbData.totalPlayers === 1 ? 'player' : 'players'} rated in {lbData.skillName}.
              {lbData.myRank != null
                ? ` You are #${lbData.myRank} with ${Math.round(lbData.myRating ?? 0)} Elo.`
                : ' You are not on the board yet.'}
            </Txt>
            {lbData.entries.length === 0 ? (
              <Card tone="paper">
                <Txt variant="bodyMedium">No ranked proofs yet.</Txt>
                <Txt variant="small" style={{ marginTop: 3 }}>
                  Be the first on the {lbData.skillName} ladder with a scored proof.
                </Txt>
              </Card>
            ) : (
              lbData.entries.map((entry) => (
                <View
                  key={`${entry.rank}-${entry.displayName}`}
                  style={[styles.lbRow, entry.isMe && { backgroundColor: colors.marigoldSoft }]}
                >
                  <Txt style={styles.lbRank}>{entry.rank}</Txt>
                  <View style={styles.flex}>
                    <Txt variant="bodyMedium" numberOfLines={1}>
                      {entry.displayName}
                      {entry.isMe ? ' (you)' : ''}
                    </Txt>
                    {entry.proofsRated != null ? (
                      <Txt variant="tiny">
                        {entry.proofsRated} rated {entry.proofsRated === 1 ? 'proof' : 'proofs'}
                      </Txt>
                    ) : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Txt variant="bodyMedium">{Math.round(entry.rating)}</Txt>
                    {entry.delta != null ? (
                      <Txt variant="tiny" color={entry.delta >= 0 ? colors.leaf : colors.vermilionDeep}>
                        {entry.delta >= 0 ? '+' : ''}
                        {entry.delta}
                      </Txt>
                    ) : null}
                  </View>
                </View>
              ))
            )}
          </>
        ) : null}
      </Sheet>
    </Screen>
  );
}

function StatPill({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.statPill}>
      <Txt style={styles.statValue} numberOfLines={1}>
        {value}
      </Txt>
      <Txt variant="tiny" numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topPad: { paddingTop: 8, paddingBottom: 8 },
  backPill: {
    alignSelf: 'flex-start',
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.cream,
  },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  heroWrap: { marginHorizontal: -space.xl, paddingHorizontal: space.xl },
  heroCard: { overflow: 'hidden' },
  heroBand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
    borderBottomWidth: 2,
    borderBottomColor: colors.ink,
  },
  heroTile: {
    width: 54,
    height: 54,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: 'rgba(251,241,222,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroEmoji: { fontSize: 26, lineHeight: 31 },
  heroBody: { padding: 14 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  focusRow: { flexDirection: 'row', marginTop: 12, alignItems: 'center' },
  statsStrip: { paddingHorizontal: space.xl, gap: 10, paddingBottom: 4 },
  statPill: {
    width: 112,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.cream,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...shadows.cardSmall,
  },
  statValue: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: colors.ink },
  eloRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  eloRating: { fontFamily: fonts.display, fontSize: 40, lineHeight: 44, color: colors.ink, marginTop: 1 },
  ladderCard: { marginBottom: 10, padding: 14 },
  ladderHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  canDoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    paddingVertical: 5,
  },
  canDoRowCurrent: {
    backgroundColor: colors.marigoldSoft,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.ink,
    paddingHorizontal: 8,
  },
  bullet: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.inkMuted,
    marginTop: 6,
  },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  logRowBorder: { borderBottomWidth: 1.5, borderBottomColor: 'rgba(27,26,47,0.10)' },
  logDate: { width: 78, gap: 1 },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 11 },
  focusOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    backgroundColor: colors.cream,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 6,
  },
  focusOptionOn: { backgroundColor: colors.marigoldSoft },
  lbRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 12,
    borderBottomWidth: 1.5,
    borderBottomColor: 'rgba(27,26,47,0.08)',
  },
  lbRank: { fontFamily: fonts.display, fontSize: 20, width: 32, color: colors.ink },
});
