import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from '@/i18n/AppText';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSkillOverview } from '@/state/skillOverview';
import { useOllieChat } from '@/state/ollieChat';
import { getReadingOverview } from '@/api/endpoints';
import type { ReadingOverviewResponse } from '@/api/contracts';
import { isReadingSkillName } from '@/theme/skillTheme';
import { colors, fonts, layout } from '@/theme/tokens';
import {
  Badge,
  Btn,
  Card,
  ErrorState,
  ProgressBar,
  Screen,
  SectionHeader,
  TopBar,
  Txt,
} from '@/components/ui';
import { MicIcon } from '@/components/icons';
import {
  eventLabel,
  formatProofDate,
  practiceStatusLabel,
} from '@/lib/format';

/** Painted photo frame for a practice-log entry; hides itself quietly if the URL fails. */
function LogPhotoFrame({ uri, testID }: { uri: string; testID: string }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (failedUrl === uri) return null;
  return (
    <View style={styles.logPhotoFrame} testID={testID}>
      <Image
        source={{ uri }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
        onError={() => setFailedUrl(uri)}
      />
    </View>
  );
}

function statusTone(status: string): 'leaf' | 'marigold' | 'vermilion' | 'neutral' | 'sky' {
  if (status === 'scored') return 'leaf';
  if (status === 'needs_witness' || status === 'pending' || status === 'technical_pending') return 'marigold';
  if (status === 'rejected' || status === 'void' || status === 'missed') return 'vermilion';
  if (status === 'logged') return 'sky';
  return 'neutral';
}

export default function SkillLogsScreen() {
  const params = useLocalSearchParams<{ id?: string }>();
  const skillId = typeof params.id === 'string' ? params.id : '';
  const { openOllie } = useOllieChat();
  const { overview, loadState, setLoadState, loadError, setLoadError, load } =
    useSkillOverview(skillId);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace(`/skill/${encodeURIComponent(skillId)}` as never);
  }, [skillId]);

  const skillName = overview?.skill.name;
  const isReading = isReadingSkillName(skillName);

  const [readingLookup, setReadingLookup] = useState<{
    skillId: string;
    overview: ReadingOverviewResponse | null;
  } | null>(null);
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

  if (!overview && loadState !== 'error') {
    return (
      <Screen bottomPad={layout.pushedBottomPad}>
        <TopBar title="Practice log" onBack={goBack} />
        <View style={styles.centerBox}>
          <ActivityIndicator size="small" color={colors.indigo} />
        </View>
      </Screen>
    );
  }

  if (loadState === 'error' || !overview) {
    return (
      <Screen bottomPad={layout.pushedBottomPad}>
        <TopBar title="Practice log" onBack={goBack} />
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

  return (
    <Screen bottomPad={layout.pushedBottomPad}>
      <TopBar title="Practice log" onBack={goBack} />

      {/* Practice log */}
      {overview.practiceLog.length === 0 ? (
        <Card tone="paper" style={{ marginTop: 8 }}>
          <Txt variant="bodyMedium">No practice logged yet.</Txt>
        </Card>
      ) : (
        <Card padded={false} style={{ overflow: 'hidden', marginTop: 8 }}>
          {overview.practiceLog.slice(0, 20).map((entry, index, list) => {
            const badgeLabel =
              entry.proofScore != null
                ? entry.proofScore.toFixed(1)
                : entry.dayStatus === 'logged'
                  ? 'Logged'
                  : practiceStatusLabel(entry.dayStatus);
            const photoUrl = entry.photoUrl?.trim() || null;
            const row = (
              <View style={index < list.length - 1 ? styles.logRowBorder : undefined}>
                <View style={styles.logRow}>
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
                {photoUrl ? (
                  <LogPhotoFrame uri={photoUrl} testID={`skill-log-photo-${entry.proofDate}`} />
                ) : null}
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

      {/* Reading */}
      {isReading ? (
        <>
          <SectionHeader title="Reading" />
          <Card tone="leafSoft">
            {readingLoading && !reading ? (
              <View style={styles.loadingRow}>
                <ActivityIndicator size="small" color={colors.indigo} />
                <Txt variant="small">Loading…</Txt>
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

      {/* Notebook */}
      {overview.notebook.length > 0 ? (
        <>
          <SectionHeader title="Notebook" />
          <Card tone="cream" style={{ paddingVertical: 4 }}>
            {overview.notebook.slice(0, 12).map((note, index, list) => (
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

      <Pressable
        testID="skill-ask-ollie-logs"
        accessibilityRole="button"
        accessibilityLabel={`Ask Ollie about ${skill.name}`}
        onPress={() =>
          openOllie({
            surface: 'progress',
            skillId: skill.id,
            skillName: skill.name,
            intro: `Ask Ollie about ${skill.name}`,
          })
        }
        style={({ pressed }) => [styles.askOllieRow, pressed && { opacity: 0.7 }]}
        hitSlop={10}
      >
        <MicIcon size={18} color={colors.indigo} />
        <Text style={styles.askOllieText}>Ask Ollie about this skill</Text>
      </Pressable>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  logRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: layout.cardPad, paddingVertical: 12 },
  logRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.hairline },
  logDate: { width: 78, gap: 1 },
  logPhotoFrame: {
    marginHorizontal: layout.cardPad,
    marginTop: 2,
    marginBottom: 12,
    height: 148,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    overflow: 'hidden',
  },
  noteRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: layout.cardPad, paddingVertical: 12 },
  askOllieRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 6,
    marginTop: 16,
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  askOllieText: { fontFamily: fonts.semibold, fontSize: 13.5, color: colors.indigoDeep },
});
