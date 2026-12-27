import React, { useEffect, useMemo, useState } from 'react';
import { Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { deriveSkills, useAuth } from '@/state/auth';
import { errorMessage } from '@/api/client';
import { createCheckin, getReadingOverview, uploadCheckinPhoto } from '@/api/endpoints';
import { skillVisualFor, skillTheme, isReadingSkillName } from '@/theme/skillTheme';
import { colors, shadows } from '@/theme/tokens';
import {
  Btn,
  Card,
  ErrorBanner,
  Field,
  NoticeBanner,
  Screen,
  Txt,
  TopBar,
} from '@/components/ui';
import { CameraIcon, CheckIcon, LeafCheck } from '@/components/icons';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { LaunchScreen } from '@/components/LaunchScreen';
import { formatMinutes } from '@/lib/format';

type LogMode = 'normal' | 'rescue' | 'bonus';

interface PickedPhoto {
  uri: string;
  mimeType: string;
  fileName: string | null;
  fileSize: number | null;
}

const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const MIN_MINUTES = 5;
const MAX_MINUTES = 120;
const STEP_MINUTES = 5;
const PHOTO_MAX_WIDTH = 1600;

/**
 * Re-encode the picked library asset to a JPEG in the cache directory.
 * iOS library picks can be HEIC/PNG (quality is ignored for PNGs), and the server only
 * accepts JPEG/PNG/WebP up to 4 MB — so normalise first, cap the width, then upload.
 */
async function normalizePickedPhoto(asset: ImagePicker.ImagePickerAsset): Promise<PickedPhoto> {
  const context = ImageManipulator.manipulate(asset.uri);
  if (asset.width && asset.width > PHOTO_MAX_WIDTH) {
    context.resize({ width: PHOTO_MAX_WIDTH });
  }
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({ compress: 0.72, format: SaveFormat.JPEG });
  const file = new File(saved.uri);
  if (!file.exists || file.size <= 0) {
    throw new Error('empty normalized photo');
  }
  return {
    uri: saved.uri,
    mimeType: 'image/jpeg',
    fileName: `practice-photo-${Date.now()}.jpg`,
    fileSize: file.size,
  };
}

function isScheduledToday(
  skill: { id: string; scheduledToday?: boolean },
  todaySkillId: string | undefined,
  todayIsScheduled: boolean,
): boolean {
  if (todaySkillId && skill.id === todaySkillId) return todayIsScheduled;
  return skill.scheduledToday !== false;
}

export default function LogPracticeScreen() {
  const params = useLocalSearchParams<{ skillId?: string; rescue?: string; bonus?: string }>();
  const { phase, bootstrap } = useAuth();
  const today = bootstrap?.today ?? null;
  const skills = useMemo(() => deriveSkills(bootstrap), [bootstrap]);

  const initialSkill =
    skills.find((s) => s.id === params.skillId) ??
    skills.find((s) => s.id === today?.skillId) ??
    skills.find((s) => s.isSelected) ??
    skills[0] ??
    null;

  const [chosenId, setChosenId] = useState<string>(initialSkill?.id ?? '');
  const [minutesTouched, setMinutesTouched] = useState(false);
  const [minutes, setMinutes] = useState<number>(() => {
    const initialScheduled = initialSkill
      ? isScheduledToday(initialSkill, today?.skillId, today?.isScheduled ?? true)
      : true;
    if (!initialScheduled) return initialSkill?.plan.minutesTarget ?? 20;
    if (params.rescue === '1') return Math.max(2, today?.twoMinPlan.minutes ?? 2);
    return initialSkill?.plan.minutesTarget ?? 20;
  });
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ minutes: number; skillName: string; photoWarning?: string | null } | null>(null);
  const [readingLookup, setReadingLookup] = useState<{ skillId: string; entryId: string | null } | null>(null);

  const chosen = skills.find((s) => s.id === chosenId) ?? initialSkill;
  const readingKey = chosen?.id ?? '';
  const readingName = chosen?.name ?? '';
  const readingEntryId =
    readingLookup && readingLookup.skillId === chosen?.id ? readingLookup.entryId : null;
  const scheduled = chosen
    ? isScheduledToday(chosen, today?.skillId, today?.isScheduled ?? true)
    : true;
  const mode: LogMode = !scheduled ? 'bonus' : params.rescue === '1' ? 'rescue' : 'normal';
  const rescueMinutes = Math.max(2, today?.twoMinPlan.minutes ?? 2);

  // Quietly attach the current Reading book when logging for a Reading skill.
  useEffect(() => {
    if (!readingKey || !isReadingSkillName(readingName)) return undefined;
    let cancelled = false;
    getReadingOverview(readingKey)
      .then((overview) => {
        if (!cancelled) setReadingLookup({ skillId: readingKey, entryId: overview.current?.id ?? null });
      })
      .catch(() => {
        if (!cancelled) setReadingLookup({ skillId: readingKey, entryId: null });
      });
    return () => {
      cancelled = true;
    };
  }, [readingKey, readingName]);

  if (phase === 'loading') return <LaunchScreen />;
  if (phase === 'signedOut') return <LaunchScreen label="Redirecting…" />;
  if (!bootstrap || !today || !chosen) {
    return (
      <Screen>
        <TopBar title="Log practice" />
        <Card tone="cream">
          <Txt variant="body">We couldn&apos;t load your shelf. Go back and try again.</Txt>
          <Btn label="Back" variant="secondary" size="md" onPress={() => router.back()} style={{ marginTop: 12 }} />
        </Card>
      </Screen>
    );
  }

  const visual = skillTheme(chosen.themeKey);
  const visualLook = skillVisualFor(chosen.name);
  const glyphIcon = chosen.icon ?? visualLook.icon;

  const chooseSkill = (id: string) => {
    if (busy || id === chosen.id) return;
    setChosenId(id);
    setError(null);
    if (!minutesTouched) {
      const next = skills.find((s) => s.id === id);
      if (next) setMinutes(Math.max(2, next.plan.minutesTarget));
    }
  };

  const adjustMinutes = (dir: 1 | -1) => {
    if (mode === 'rescue') return;
    setMinutesTouched(true);
    setMinutes((m) => Math.min(MAX_MINUTES, Math.max(MIN_MINUTES, m + dir * STEP_MINUTES)));
  };

  const pickPhoto = async () => {
    if (pickerBusy || busy) return;
    setPhotoError(null);
    setPickerBusy(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.7,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
      });
      if (result.canceled || !result.assets || result.assets.length === 0) return;
      const asset = result.assets[0];
      if (!asset?.uri) {
        setPhotoError('That photo couldn’t be read. Pick another one, or save without a photo.');
        return;
      }
      try {
        const normalized = await normalizePickedPhoto(asset);
        if (normalized.fileSize != null && normalized.fileSize > MAX_PHOTO_BYTES) {
          setPhotoError('That photo is over 4 MB even after resizing. Pick a smaller one, or save without a photo.');
          return;
        }
        setPhoto(normalized);
      } catch {
        setPhotoError('That photo couldn’t be prepared for upload. Pick a JPEG or PNG, or save without a photo.');
      }
    } catch {
      setPhotoError('Could not open your photo library. You can still save without a photo.');
    } finally {
      setPickerBusy(false);
    }
  };

  const submit = async () => {
    if (busy) return;
    setError(null);
    const finalMinutes = mode === 'rescue' ? rescueMinutes : minutes;
    setBusy(true);
    try {
      const res = await createCheckin({
        minutes: finalMinutes,
        note: note.trim() || undefined,
        skillId: chosen.id || undefined,
        rescue: mode === 'rescue' ? true : undefined,
        bonus: mode === 'bonus' ? true : undefined,
        readingEntryId: readingEntryId ?? undefined,
      });
      let photoWarning: string | null = null;
      if (photo) {
        try {
          const uploaded = await uploadCheckinPhoto(res.checkinId, {
            uri: photo.uri,
            mimeType: photo.mimeType,
            fileName: photo.fileName,
          });
          if (!uploaded?.photoUrl) {
            photoWarning = 'Your practice is saved, but your photo didn’t upload. You can add a photo next time.';
          }
        } catch (err) {
          // Never lose the practice log over a photo — but tell the learner it didn't attach.
          photoWarning = `Your practice is saved, but your photo didn’t upload (${errorMessage(err)}).`;
        }
      }
      const skillName = res.skillName?.trim() || chosen.name;
      if (res.isExtraPractice) {
        setDone({ minutes: finalMinutes, skillName, photoWarning });
        setBusy(false);
        return;
      }
      const nextMode = res.isBonus ? 'bonus' : res.mode === 'rescue' ? 'rescue' : 'full';
      router.replace(
        `/recorder?checkinId=${encodeURIComponent(res.checkinId)}&mode=${nextMode}${
          photoWarning ? `&photoWarning=${encodeURIComponent(photoWarning)}` : ''
        }`,
      );
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Screen>
        <TopBar title="Log practice" />
        <Card tone="leafSoft" style={{ alignItems: 'center', paddingVertical: 26, marginTop: 10 }}>
          <View style={styles.doneSeal}>
            <CheckIcon size={28} color={colors.white} strokeWidth={3} />
          </View>
          <Txt variant="heading" style={{ marginTop: 12, textAlign: 'center' }}>
            Practice logged
          </Txt>
          <Txt variant="body" style={{ marginTop: 6, textAlign: 'center' }}>
            {done.minutes} min of {done.skillName} added to your week.
          </Txt>
          <Txt variant="small" style={{ marginTop: 6, textAlign: 'center' }}>
            Today&apos;s ranked proof is already in, so this counts as extra practice.
          </Txt>
          {done.photoWarning ? (
            <View style={{ marginTop: 12, alignSelf: 'stretch' }}>
              <NoticeBanner tone="warn" message={done.photoWarning} />
            </View>
          ) : null}
          <Btn
            label="Back to Today"
            onPress={() => {
              if (router.canGoBack()) router.back();
              else router.replace('/');
            }}
            style={{ marginTop: 18 }}
            testID="log-done"
          />
        </Card>
      </Screen>
    );
  }

  const heading =
    mode === 'rescue' ? 'Short on time?' : mode === 'bonus' ? 'Bonus practice' : 'What did you do?';
  const subline =
    mode === 'rescue'
      ? `Log ${rescueMinutes} minutes for a rescue proof — it scores up to 6.0.`
      : mode === 'bonus'
        ? "Bonus practice is optional and doesn't count for the League or streak."
        : `Target for ${chosen.name}: ${chosen.plan.minutesTarget} min.`;

  return (
    <Screen scroll={false} contentStyle={{ paddingHorizontal: 0 }}>
      <TopBar title="Log practice" />
      {/* Edge-to-edge Android doesn't resize for the keyboard, so pad on both platforms. */}
      <KeyboardAvoidingView style={styles.flex} behavior="padding">
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={[styles.skillBanner, { backgroundColor: visual.soft }]}>
            <View style={[styles.skillTile, { backgroundColor: visual.bg }]}>
              <SkillGlyph icon={glyphIcon} size={30} />
            </View>
            <View style={styles.flex}>
              <Txt variant="subhead">{chosen.name}</Txt>
              <Txt variant="small" color={colors.inkSoft}>
                {formatMinutes(chosen.plan.minutesTarget)} target · {chosen.plan.preferredTime} IST
              </Txt>
            </View>
            {chosen.todayHasProof ? (
              <Txt variant="tiny" color={colors.inkSoft}>
                Proof in today
              </Txt>
            ) : null}
          </View>

          {skills.length > 1 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.skillChips}
            >
              {skills.map((s) => {
                const active = s.id === chosen.id;
                const v = skillTheme(s.themeKey);
                return (
                  <Pressable
                    key={s.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => chooseSkill(s.id)}
                    disabled={busy}
                    style={[
                      styles.skillChip,
                      active ? { backgroundColor: v.bg } : { backgroundColor: colors.cream },
                    ]}
                  >
                    <SkillGlyph icon={s.icon} size={20} />
                    <Txt
                      variant="label"
                      color={active ? v.ink : colors.ink}
                      numberOfLines={1}
                    >
                      {s.name}
                    </Txt>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          <Txt variant="title" style={{ marginTop: 18 }}>
            {heading}
          </Txt>
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 4 }}>
            {subline}
          </Txt>

          <Card tone="cream" style={{ marginTop: 16 }}>
            <Txt variant="label" style={{ marginBottom: 8 }}>
              {mode === 'rescue' ? 'Rescue minutes' : 'Minutes practised'}
            </Txt>
            {mode === 'rescue' ? (
              <View style={styles.rescueBox}>
                <LeafCheck size={20} />
                <Txt variant="bodyMedium">{rescueMinutes} min rescue</Txt>
              </View>
            ) : (
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fewer minutes"
                  onPress={() => adjustMinutes(-1)}
                  disabled={minutes <= MIN_MINUTES}
                  style={[styles.stepBtn, minutes <= MIN_MINUTES && { opacity: 0.35 }]}
                >
                  <Txt variant="subhead" style={styles.stepGlyph}>
                    −
                  </Txt>
                </Pressable>
                <Txt variant="heading" style={styles.stepValue}>
                  {minutes} min
                </Txt>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="More minutes"
                  onPress={() => adjustMinutes(1)}
                  disabled={minutes >= MAX_MINUTES}
                  style={[styles.stepBtn, minutes >= MAX_MINUTES && { opacity: 0.35 }]}
                >
                  <Txt variant="subhead" style={styles.stepGlyph}>
                    +
                  </Txt>
                </Pressable>
              </View>
            )}
            <Txt variant="small" style={{ marginTop: 8 }}>
              {mode === 'rescue'
                ? 'Rescue proofs use a shorter recording and have a 6.0 score cap.'
                : `${minutes} min of ${chosen.name} will be added to your week.`}
            </Txt>
          </Card>

          <Field
            label="What did you work on? (optional)"
            value={note}
            onChangeText={setNote}
            placeholder="e.g. Chord change from C to G, slowly"
            multiline
            maxLength={280}
            editable={!busy}
            style={{ marginTop: 16 }}
            testID="log-note"
          />

          <Txt variant="label" style={{ marginBottom: 8 }}>
            Add a practice photo (optional)
          </Txt>
          {photo ? (
            <View style={styles.photoWrap}>
              <Image source={{ uri: photo.uri }} style={styles.photoPreview} />
              <View style={styles.photoActions}>
                <Btn
                  label="Change photo"
                  variant="secondary"
                  size="sm"
                  full={false}
                  onPress={() => void pickPhoto()}
                  disabled={busy}
                />
                <Btn
                  label="Remove"
                  variant="ghost"
                  size="sm"
                  full={false}
                  onPress={() => {
                    setPhoto(null);
                    setPhotoError(null);
                  }}
                  disabled={busy}
                />
              </View>
            </View>
          ) : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add a practice photo from your library"
              onPress={() => void pickPhoto()}
              disabled={pickerBusy || busy}
              style={({ pressed }) => [styles.photoBtn, pressed && { opacity: 0.85 }]}
            >
              <CameraIcon size={22} />
              <Txt variant="bodyMedium">{pickerBusy ? 'Opening your photos…' : 'Choose from library'}</Txt>
            </Pressable>
          )}
          {photoError ? (
            <Txt variant="small" color={colors.vermilionDeep} style={{ marginTop: 6 }}>
              {photoError}
            </Txt>
          ) : (
            <Txt variant="tiny" style={{ marginTop: 6 }}>
              JPEG, PNG or WebP, up to 4 MB. Saved to today&apos;s practice log and proof card.
            </Txt>
          )}

          {error ? (
            <View style={{ marginTop: 16 }}>
              <ErrorBanner message={error} />
            </View>
          ) : null}

          <Btn
            testID="log-submit"
            label={
              busy
                ? 'Saving your practice…'
                : mode === 'rescue'
                  ? 'Save and start rescue proof'
                  : 'Save and start proof'
            }
            onPress={() => void submit()}
            loading={busy}
            style={{ marginTop: 22 }}
          />
          <Txt variant="tiny" style={{ textAlign: 'center', marginTop: 10 }}>
            Next you&apos;ll record a short spoken proof (or type it) for Ollie.
          </Txt>
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: { paddingHorizontal: 20, paddingBottom: 44 },
  skillBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 18,
    padding: 12,
    ...shadows.card,
  },
  skillTile: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.hairline,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillEmoji: { fontSize: 21, lineHeight: 25 },
  skillChips: { gap: 8, paddingTop: 12, paddingBottom: 2 },
  skillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.hairline,
    ...shadows.cardSmall,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 16,
    backgroundColor: colors.white,
    paddingHorizontal: 8,
    height: 58,
    ...shadows.cardSmall,
  },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.butter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepGlyph: { fontSize: 22, lineHeight: 24 },
  stepValue: { fontSize: 24, lineHeight: 28 },
  rescueBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    backgroundColor: colors.butterSoft,
    paddingHorizontal: 14,
    height: 52,
  },
  photoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 64,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(39,40,56,0.2)',
    borderRadius: 16,
    backgroundColor: colors.white,
  },
  photoWrap: { gap: 10 },
  photoPreview: {
    width: '100%',
    height: 190,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.hairline,
    backgroundColor: colors.paper,
  },
  photoActions: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  doneSeal: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.leaf,
    borderWidth: 1,
    borderColor: colors.leaf,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.cardSmall,
  },
});
