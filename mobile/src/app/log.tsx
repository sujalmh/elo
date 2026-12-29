import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { deriveSkills, useAuth } from '@/state/auth';
import { invalidateCrewOverview } from '@/state/crewOverview';
import { errorMessage } from '@/api/client';
import { createCheckin, getReadingOverview, transcribeVoice, uploadCheckinPhoto } from '@/api/endpoints';
import { useOllieMic, type OllieMicClip } from '@/components/ollie/useOllieMic';
import { skillVisualFor, skillTheme, isReadingSkillName } from '@/theme/skillTheme';
import { colors, layout, shadows } from '@/theme/tokens';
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
import { CameraIcon, CheckIcon, LeafCheck, MicIcon } from '@/components/icons';
import { SkillGlyph } from '@/components/painted/Glyphs';
import { FluidBars } from '@/components/painted/Motion';
import { LaunchScreen } from '@/components/LaunchScreen';
import { useT } from '@/i18n/I18nProvider';
import { formatMinutes, formatTimeLabel } from '@/lib/format';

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
const NOTE_MAX_CHARS = 280;

const NOTE_MIC_MESSAGES = {
  denied: 'Microphone is blocked. Allow microphone access in Settings, or type your note instead.',
  startFailed: 'Microphone could not start. Tap the mic again, or type your note instead.',
  saveFailed: "That recording didn't save. Tap the mic and try again, or type your note instead.",
  tooShort: 'That clip was too short. Tap the mic and speak your note, then tap again.',
};

function formatMicClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `0:${String(total).padStart(2, '0')}`;
}

/** Append a spoken dictation to whatever the learner already typed, preserving their text. */
function appendSpokenNote(previous: string, spoken: string): string {
  if (!previous) return spoken.slice(0, NOTE_MAX_CHARS);
  const separator = /\s$/.test(previous) ? '' : ' ';
  const room = NOTE_MAX_CHARS - previous.length - separator.length;
  if (room <= 0) return previous;
  return `${previous}${separator}${spoken.slice(0, room)}`;
}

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
  const lockedSkill = typeof params.skillId === 'string' && params.skillId.length > 0;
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
    if (params.rescue === '1') return Math.max(2, today?.twoMinPlan.minutes ?? 2);
    const initialScheduled = initialSkill
      ? isScheduledToday(initialSkill, today?.skillId, today?.isScheduled ?? true)
      : true;
    if (!initialScheduled) return initialSkill?.plan.minutesTarget ?? 20;
    return initialSkill?.plan.minutesTarget ?? 20;
  });
  const [note, setNote] = useState('');
  const [noteVoiceError, setNoteVoiceError] = useState<string | null>(null);
  const [transcribingNote, setTranscribingNote] = useState(false);
  const noteVoiceSeqRef = useRef(0);
  const t = useT();
  const [photo, setPhoto] = useState<PickedPhoto | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [pickerBusy, setPickerBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ minutes: number; skillName: string; photoWarning?: string | null } | null>(null);
  const [readingLookup, setReadingLookup] = useState<{ skillId: string; entryId: string | null } | null>(null);

  const transcribeNoteClip = useCallback(async (clip: OllieMicClip) => {
    const seq = noteVoiceSeqRef.current + 1;
    noteVoiceSeqRef.current = seq;
    setTranscribingNote(true);
    setNoteVoiceError(null);
    try {
      const res = await transcribeVoice({ uri: clip.uri, durationMs: clip.durationMs });
      if (noteVoiceSeqRef.current !== seq) return;
      const text = (res.text ?? '').trim();
      if (!text) {
        setNoteVoiceError("Didn't catch that. Try again or type your note.");
        return;
      }
      setNote((previous) => appendSpokenNote(previous, text));
    } catch (err) {
      if (noteVoiceSeqRef.current !== seq) return;
      setNoteVoiceError(errorMessage(err));
    } finally {
      if (noteVoiceSeqRef.current === seq) setTranscribingNote(false);
    }
  }, []);

  const handleNoteRecorded = useCallback(
    (clip: OllieMicClip) => {
      void transcribeNoteClip(clip);
    },
    [transcribeNoteClip],
  );

  const mic = useOllieMic({ onRecorded: handleNoteRecorded, messages: NOTE_MIC_MESSAGES });

  useEffect(
    () => () => {
      noteVoiceSeqRef.current += 1;
    },
    [],
  );
  const noteSaveBlocked = transcribingNote || mic.phase !== 'idle';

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
      <Screen bottomPad={layout.pushedBottomPad}>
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
        setPhotoError("Couldn't read that photo. Try another.");
        return;
      }
      try {
        const normalized = await normalizePickedPhoto(asset);
        if (normalized.fileSize != null && normalized.fileSize > MAX_PHOTO_BYTES) {
          setPhotoError('Photo is over 4 MB. Pick a smaller one.');
          return;
        }
        setPhoto(normalized);
      } catch {
        setPhotoError("Couldn't prepare that photo. Try JPEG or PNG.");
      }
    } catch {
      setPhotoError("Couldn't open your photo library.");
    } finally {
      setPickerBusy(false);
    }
  };

  const submit = async () => {
    if (busy || noteSaveBlocked) return;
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
      invalidateCrewOverview();
      let photoWarning: string | null = null;
      if (photo) {
        try {
          const uploaded = await uploadCheckinPhoto(res.checkinId, {
            uri: photo.uri,
            mimeType: photo.mimeType,
            fileName: photo.fileName,
          });
          if (!uploaded?.photoUrl) {
            photoWarning = 'Saved, but the photo didn’t upload.';
          }
        } catch (err) {
          // Never lose the practice log over a photo — but tell the learner it didn't attach.
          photoWarning = `Saved, but the photo didn’t upload (${errorMessage(err)}).`;
        }
      }
      /* Include the signed practice photo in the refreshed Crew practice feed. */
      invalidateCrewOverview();
      const skillName = res.skillName?.trim() || chosen.name;
      if (res.isExtraPractice) {
        noteVoiceSeqRef.current += 1;
        void mic.cancel();
        setTranscribingNote(false);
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

  const noteListening = mic.phase === 'recording' || mic.phase === 'stopping';
  const noteRequesting = mic.phase === 'requesting';
  const noteMicNotice = mic.error ?? noteVoiceError;
  const noteMicDisabled = busy || transcribingNote || noteRequesting || mic.phase === 'stopping';
  const noteMicWorking = transcribingNote || noteRequesting || mic.phase === 'stopping';

  const handleNoteMicPress = () => {
    if (noteMicDisabled) return;
    setNoteVoiceError(null);
    if (mic.phase === 'recording') {
      void mic.stop();
      return;
    }
    if (mic.phase !== 'idle') return;
    mic.clearError();
    void mic.start();
  };

  if (done) {
    return (
      <Screen bottomPad={layout.pushedBottomPad}>
        <TopBar title="Log practice" />
        <Card tone="leafSoft" style={{ alignItems: 'center', paddingVertical: 24, marginTop: 8 }}>
          <View style={styles.doneSeal}>
            <CheckIcon size={28} color={colors.white} strokeWidth={3} />
          </View>
          <Txt variant="heading" style={{ marginTop: 12, textAlign: 'center' }}>
            Practice logged
          </Txt>
          <Txt variant="body" style={{ marginTop: 6, textAlign: 'center' }}>
            {done.minutes} min of {done.skillName} added to your week.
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
            style={{ marginTop: 16 }}
            testID="log-done"
          />
        </Card>
      </Screen>
    );
  }

  const heading =
    mode === 'rescue' ? 'Rescue practice' : mode === 'bonus' ? 'Bonus practice' : 'Practice details';
  const subline = mode === 'rescue' ? `Log ${rescueMinutes} minutes.` : null;

  return (
    <Screen scroll={false} contentStyle={{ paddingHorizontal: 0 }}>
      <View style={styles.topBarWrap}>
        <TopBar title="Log practice" />
      </View>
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
                {t(`${formatMinutes(chosen.plan.minutesTarget, t)} target · ${formatTimeLabel(chosen.plan.preferredTime, t)} IST`)}
              </Txt>
            </View>
            {chosen.todayHasProof ? (
              <Txt variant="tiny" color={colors.inkSoft}>
                Proof in today
              </Txt>
            ) : null}
          </View>

          {!lockedSkill && skills.length > 1 ? (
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

          <Txt variant="title" style={{ marginTop: 16 }}>
            {heading}
          </Txt>
          {subline ? (
            <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 4 }}>
              {subline}
            </Txt>
          ) : null}

          <Card tone="cream" style={{ marginTop: layout.cardGap }}>
            <Txt variant="label" style={{ marginBottom: 8 }}>
              {mode === 'rescue' ? 'Rescue minutes' : 'Minutes practised'}
            </Txt>
            {mode === 'rescue' ? (
              <View style={styles.rescueBox}>
                <LeafCheck size={20} />
                <Txt variant="bodyMedium">{t(`${rescueMinutes} min rescue`)}</Txt>
              </View>
            ) : (
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Fewer minutes"
                  accessibilityState={{ disabled: minutes <= MIN_MINUTES }}
                  onPress={() => adjustMinutes(-1)}
                  disabled={minutes <= MIN_MINUTES}
                  style={[styles.stepBtn, minutes <= MIN_MINUTES && styles.stepBtnDisabled]}
                >
                  <Txt
                    variant="subhead"
                    color={minutes <= MIN_MINUTES ? colors.inkSoft : colors.ink}
                    style={styles.stepGlyph}
                  >
                    −
                  </Txt>
                </Pressable>
                <Txt variant="heading" style={styles.stepValue}>
                  {minutes} min
                </Txt>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="More minutes"
                  accessibilityState={{ disabled: minutes >= MAX_MINUTES }}
                  onPress={() => adjustMinutes(1)}
                  disabled={minutes >= MAX_MINUTES}
                  style={[styles.stepBtn, minutes >= MAX_MINUTES && styles.stepBtnDisabled]}
                >
                  <Txt
                    variant="subhead"
                    color={minutes >= MAX_MINUTES ? colors.inkSoft : colors.ink}
                    style={styles.stepGlyph}
                  >
                    +
                  </Txt>
                </Pressable>
              </View>
            )}
          </Card>

          <View style={{ marginTop: layout.cardGap }}>
            <View style={styles.noteLabelRow}>
              <Txt variant="label" style={styles.flex}>
                Note (optional)
              </Txt>
              <Pressable
                testID={noteListening ? 'log-note-listening' : 'log-note-mic'}
                accessibilityRole="button"
                accessibilityLabel={t(
                  transcribingNote
                    ? 'Writing your note'
                    : noteListening
                      ? 'Stop dictating note'
                      : 'Dictate note',
                )}
                accessibilityState={{ disabled: noteMicDisabled, busy: noteMicWorking }}
                onPress={handleNoteMicPress}
                disabled={noteMicDisabled}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.noteMicBtn,
                  noteListening && styles.noteMicBtnLive,
                  noteMicDisabled && !noteListening && styles.noteMicBtnMuted,
                  pressed && { opacity: 0.85 },
                ]}
              >
                {noteMicWorking ? (
                  <ActivityIndicator size="small" color={noteListening ? colors.cream : colors.indigoDeep} />
                ) : (
                  <MicIcon size={16} color={noteListening ? colors.cream : colors.ink} />
                )}
                <Txt variant="label" color={noteListening ? colors.cream : colors.indigoDeep}>
                  {transcribingNote ? 'Writing…' : noteListening ? 'Stop' : 'Dictate note'}
                </Txt>
              </Pressable>
            </View>
            <View style={styles.noteVoiceStatus}>
              {mic.phase === 'recording' ? (
                <>
                  <View style={styles.noteRecDot} />
                  <Txt variant="tiny" color={colors.inkSoft} style={styles.flex}>
                    Listening… tap to stop
                  </Txt>
                  <Txt variant="tiny" color={colors.inkSoft}>
                    {formatMicClock(mic.elapsedMs)} / 0:20
                  </Txt>
                  <FluidBars
                    active
                    level={mic.level}
                    bars={10}
                    height={16}
                    barWidth={2}
                    gap={2}
                    color={colors.inkMuted}
                    activeColor={colors.vermilion}
                  />
                </>
              ) : null}
            </View>
            <Field
              value={note}
              onChangeText={(text) => {
                setNote(text);
                if (noteVoiceError) setNoteVoiceError(null);
                if (mic.error) mic.clearError();
              }}
              placeholder="What did you practise?"
              multiline
              maxLength={NOTE_MAX_CHARS}
              editable={!busy}
              testID="log-note"
            />
            {noteMicNotice ? (
              <Txt
                variant="small"
                color={colors.vermilionDeep}
                style={{ marginTop: 6 }}
                accessibilityRole="alert"
              >
                {noteMicNotice}
              </Txt>
            ) : null}
          </View>

          <Txt variant="label" style={{ marginBottom: 8 }}>
            Photo (optional)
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
              JPEG, PNG or WebP, up to 4 MB.
            </Txt>
          )}

          {error ? (
            <View style={{ marginTop: layout.cardGap }}>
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
            disabled={noteSaveBlocked}
            style={{ marginTop: 16 }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topBarWrap: { paddingHorizontal: layout.gutter },
  scrollContent: { paddingHorizontal: layout.gutter, paddingBottom: layout.pushedBottomPad },
  skillBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    borderRadius: layout.cardRadius,
    padding: 14,
    ...shadows.card,
  },
  skillTile: {
    width: 44,
    height: 44,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillChips: { gap: 8, paddingTop: 12, paddingBottom: 2 },
  skillChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 40,
    paddingHorizontal: 12,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.ink,
    ...shadows.cardSmall,
  },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1.5,
    borderColor: colors.ink,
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
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.butter,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnDisabled: {
    backgroundColor: colors.paper,
    borderColor: colors.inkSoft,
  },
  stepGlyph: { fontSize: 22, lineHeight: 24 },
  stepValue: { fontSize: 24, lineHeight: 28 },
  rescueBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: colors.ink,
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
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
  },
  photoActions: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  noteLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noteVoiceStatus: {
    minHeight: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    marginTop: 2,
    marginBottom: 4,
  },
  noteRecDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.vermilion,
    borderWidth: 1,
    borderColor: colors.ink,
  },
  noteMicBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: 17,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.butterSoft,
    ...shadows.cardSmall,
  },
  noteMicBtnLive: { backgroundColor: colors.vermilion },
  noteMicBtnMuted: { opacity: 0.7 },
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
