import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { errorMessage, isApiError } from '@/api/client';
import { answerProof, getProofQuestion } from '@/api/endpoints';
import {
  ANSWER_MIN_SECONDS,
  ANSWER_MAX_SECONDS,
  ANSWER_MIN_WORDS,
  type ProofQuestionResponse,
} from '@/api/contracts';
import { colors, fonts, radii, shadows } from '@/theme/tokens';
import {
  Btn,
  Card,
  Chip,
  ErrorBanner,
  ErrorState,
  Field,
  ProgressBar,
  Screen,
  Txt,
  TopBar,
} from '@/components/ui';
import { MicIcon, OwlMark, VolumeIcon } from '@/components/icons';
import { countWords } from '@/lib/format';

const MIN_MS = ANSWER_MIN_SECONDS * 1000;
const MAX_MS = ANSWER_MAX_SECONDS * 1000;

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `0:${String(total).padStart(2, '0')}`;
}

function QuestionAudio({ url }: { url: string | null }) {
  const player = useAudioPlayer(url ? { uri: url } : null);
  const status = useAudioPlayerStatus(player);
  const [failed, setFailed] = useState(false);

  if (!url) {
    return (
      <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 10 }}>
        Ollie&apos;s voice isn&apos;t available for this question — read it above.
      </Txt>
    );
  }

  const toggle = async () => {
    setFailed(false);
    try {
      if (status.playing) {
        player.pause();
        return;
      }
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) {
        await player.seekTo(0);
      }
      player.play();
    } catch {
      setFailed(true);
    }
  };

  const playedOnce = status.currentTime > 0.05 || status.didJustFinish;
  return (
    <View style={{ marginTop: 12 }}>
      <Btn
        testID="ollie-question-play"
        label={status.playing ? 'Pause Ollie' : playedOnce ? 'Play question again' : "Hear Ollie's question"}
        variant="secondary"
        size="md"
        full={false}
        onPress={() => void toggle()}
        icon={<VolumeIcon size={19} />}
      />
      {failed ? (
        <Txt variant="small" color={colors.vermilionDeep} style={{ marginTop: 6 }}>
          Ollie&apos;s voice couldn&apos;t play just now. You can still read the question above.
        </Txt>
      ) : null}
    </View>
  );
}

function AnswerPlayback({ uri }: { uri: string }) {
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const toggle = async () => {
    try {
      if (status.playing) {
        player.pause();
        return;
      }
      if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) {
        await player.seekTo(0);
      }
      player.play();
    } catch {
      // ignore; take can still be sent
    }
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={status.playing ? 'Pause answer' : 'Play answer'}
      onPress={() => void toggle()}
      style={styles.playBtn}
    >
      <VolumeIcon size={18} />
      <Txt variant="label">{status.playing ? 'Pause answer' : 'Play answer'}</Txt>
    </Pressable>
  );
}

type Mode = 'voice' | 'typed';
type RecPhase = 'idle' | 'requesting' | 'recording' | 'stopping' | 'take' | 'permission-denied' | 'failed';

export default function OllieAsksScreen() {
  const params = useLocalSearchParams<{ proofId?: string }>();
  const proofId = typeof params.proofId === 'string' ? params.proofId : '';

  const [data, setData] = useState<ProofQuestionResponse | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(proofId ? 'loading' : 'error');
  const [loadError, setLoadError] = useState<string | null>(proofId ? null : 'We could not find this proof.');
  const [reloadKey, setReloadKey] = useState(0);

  const [mode, setMode] = useState<Mode>('voice');
  const [typedText, setTypedText] = useState('');
  const [phase, setPhase] = useState<RecPhase>('idle');
  const [take, setTake] = useState<{ uri: string; durationMs: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [recError, setRecError] = useState<string | null>(null);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 100);
  const stoppingRef = useRef(false);

  useEffect(() => {
    if (!proofId) return undefined;
    let alive = true;
    getProofQuestion(proofId)
      .then((res) => {
        if (!alive) return;
        if (res.proof?.status && res.proof.status !== 'awaiting_answer') {
          router.replace(`/receipt/${encodeURIComponent(proofId)}` as never);
          return;
        }
        setData(res);
        setLoadState('ready');
      })
      .catch((err) => {
        if (!alive) return;
        if (isApiError(err) && (err.status === 404 || err.status === 409)) {
          router.replace(`/receipt/${encodeURIComponent(proofId)}` as never);
          return;
        }
        setLoadError(errorMessage(err));
        setLoadState('error');
      });
    return () => {
      alive = false;
    };
  }, [proofId, reloadKey]);

  useEffect(
    () => () => {
      try {
        void recorder.stop().catch(() => {});
      } catch {
        // not prepared
      }
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    },
    [recorder],
  );

  const stopTake = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setPhase('stopping');
    try {
      const measured =
        recorderState.durationMillis > 0 ? recorderState.durationMillis : Math.round(recorder.currentTime * 1000);
      const elapsed = Math.min(MAX_MS, Math.max(0, measured));
      await recorder.stop();
      const uri = recorder.uri;
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      if (!uri) {
        setRecError('That answer did not save. Try again, or type your answer instead.');
        setPhase('failed');
        return;
      }
      if (elapsed < MIN_MS) {
        setRecError(`Answers need at least ${ANSWER_MIN_SECONDS} seconds. Try again, or type it instead.`);
        setPhase('idle');
        return;
      }
      setTake({ uri, durationMs: elapsed });
      setPhase('take');
    } catch {
      setRecError("That answer didn't record. Try again, or type your answer instead.");
      setPhase('failed');
    } finally {
      stoppingRef.current = false;
    }
  }, [recorder, recorderState.durationMillis]);

  const elapsedMs =
    phase === 'recording' || phase === 'stopping'
      ? Math.min(MAX_MS, Math.max(0, recorderState.durationMillis))
      : take
        ? take.durationMs
        : 0;

  useEffect(() => {
    if (phase !== 'recording' || recorderState.durationMillis < MAX_MS) return undefined;
    const timer = setTimeout(() => {
      void stopTake();
    }, 0);
    return () => clearTimeout(timer);
  }, [phase, recorderState.durationMillis, stopTake]);

  const startRecording = async () => {
    if (phase === 'requesting' || phase === 'recording' || phase === 'stopping' || submitting) return;
    setRecError(null);
    setSubmitError(null);
    setTake(null);
    setPhase('requesting');
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setPhase('permission-denied');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setPhase('recording');
    } catch {
      setRecError('Microphone could not start. Try again, or type your answer instead.');
      setPhase('failed');
    }
  };

  const finish = () => {
    router.replace(`/receipt/${encodeURIComponent(proofId)}` as never);
  };

  const handleAnswerError = (err: unknown) => {
    if (isApiError(err) && (err.status === 404 || err.status === 409)) {
      finish();
      return;
    }
    setSubmitError(errorMessage(err));
    setSubmitting(false);
  };

  const submitVoice = async () => {
    if (!take || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      await answerProof(proofId, {
        kind: 'audio',
        audio: { uri: take.uri, durationMs: Math.round(take.durationMs) },
      });
      finish();
    } catch (err) {
      handleAnswerError(err);
    }
  };

  const typedWords = countWords(typedText);
  const submitTyped = async () => {
    if (submitting) return;
    if (typedWords < ANSWER_MIN_WORDS) {
      setSubmitError(`Ollie needs a few more words — at least ${ANSWER_MIN_WORDS} (${typedWords} so far).`);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      await answerProof(proofId, { kind: 'typed', typedText });
      finish();
    } catch (err) {
      handleAnswerError(err);
    }
  };

  const submitSkip = () => {
    if (submitting) return;
    Alert.alert(
      'Skip Ollie’s question?',
      'Ollie will score your proof without an answer. You can still see your card after.',
      [
        { text: 'Keep answering', style: 'cancel' },
        {
          text: 'Skip question',
          style: 'destructive',
          onPress: () => {
            setSubmitting(true);
            setSubmitError(null);
            answerProof(proofId, { kind: 'skip' })
              .then(() => finish())
              .catch((err) => handleAnswerError(err));
          },
        },
      ],
    );
  };

  if (loadState === 'loading') {
    return (
      <Screen>
        <TopBar title="Ollie asks" onBack={() => router.dismissTo('/' as never)} />
        <View style={styles.centerBox}>
          <OwlMark size={84} />
          <ActivityIndicator size="small" color={colors.indigo} style={{ marginTop: 16 }} />
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 10 }}>
            Ollie is reading your proof…
          </Txt>
        </View>
      </Screen>
    );
  }

  if (loadState === 'error' || !data) {
    return (
      <Screen>
        <TopBar title="Ollie asks" onBack={() => router.dismissTo('/' as never)} />
        <ErrorState
          title="Ollie couldn't read your proof just now"
          message={loadError ?? 'Check your connection and try again.'}
          onRetry={() => {
            setLoadState('loading');
            setLoadError(null);
            setReloadKey((k) => k + 1);
          }}
        />
        <Btn
          label="Back to Today"
          variant="secondary"
          size="md"
          onPress={() => router.dismissTo('/' as never)}
          style={{ marginTop: 12 }}
        />
      </Screen>
    );
  }

  const question = data.question;
  const showNative = question.textNative && question.textNative.trim() !== question.text.trim();
  const recording = phase === 'recording';
  const stopping = phase === 'stopping';
  const requesting = phase === 'requesting';
  const canStop = recording && elapsedMs >= MIN_MS;
  const progress = Math.min(1, elapsedMs / MAX_MS);
  const elapsedSec = Math.floor(elapsedMs / 1000);
  const remainingToMin = Math.max(0, ANSWER_MIN_SECONDS - elapsedSec);

  return (
    <Screen
      keyboard
      bottomPad={mode === 'typed' ? 28 : 48}
      footer={
        mode === 'typed' ? (
          <Btn
            testID="ollie-typed-submit"
            label={submitting ? 'Sending your answer…' : 'Send answer'}
            onPress={() => void submitTyped()}
            loading={submitting}
          />
        ) : undefined
      }
    >
      <TopBar title="Ollie asks" onBack={() => router.dismissTo('/' as never)} />

      <View style={styles.owlHead}>
        <OwlMark size={64} />
        <View style={styles.flex}>
          <Txt variant="eyebrow">One follow-up</Txt>
          <Txt variant="subhead" style={{ marginTop: 2 }}>
            {data.skillName ? `${data.skillName} · ` : ''}Ollie has a question
          </Txt>
        </View>
      </View>

      <Card tone="cream" style={{ marginTop: 12 }}>
        <Txt variant="heading" style={{ fontSize: 22, lineHeight: 29 }}>
          {question.text}
        </Txt>
        {showNative ? (
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 8 }}>
            {question.textNative}
          </Txt>
        ) : null}
        <QuestionAudio url={question.audioUrl} />
      </Card>

      <Txt variant="label" style={{ marginTop: 18, marginBottom: 8 }}>
        Your answer
      </Txt>
      <View style={styles.modeRow}>
        <Chip
          label="Speak answer"
          selected={mode === 'voice'}
          onPress={() => {
            if (submitting) return;
            setMode('voice');
            setSubmitError(null);
          }}
          tone="marigold"
          style={{ flex: 1, justifyContent: 'center' }}
        />
        <Chip
          label="Type answer"
          selected={mode === 'typed'}
          onPress={() => {
            if (submitting) return;
            setMode('typed');
            setSubmitError(null);
          }}
          tone="marigold"
          style={{ flex: 1, justifyContent: 'center' }}
        />
      </View>

      {mode === 'typed' ? (
        <Card tone="cream" style={{ marginTop: 4 }}>
          <Field
            testID="ollie-typed-input"
            value={typedText}
            onChangeText={(text) => {
              setTypedText(text);
              if (submitError) setSubmitError(null);
            }}
            placeholder="Answer Ollie in a sentence or two…"
            multiline
            maxLength={1500}
            editable={!submitting}
            inputStyle={{ minHeight: 116 }}
            hint={`${typedWords}/${ANSWER_MIN_WORDS} words minimum`}
          />
          {submitError ? <ErrorBanner message={submitError} /> : null}
          {submitting ? (
            <Txt variant="small" style={{ textAlign: 'center', marginTop: 4 }}>
              Ollie is scoring your proof. This can take a few seconds.
            </Txt>
          ) : null}
        </Card>
      ) : (
        <View>
          {phase === 'permission-denied' ? (
            <Card tone="vermilionSoft" style={{ marginTop: 4 }}>
              <Txt variant="subhead">Microphone is blocked</Txt>
              <Txt variant="small" style={{ marginTop: 4 }}>
                Allow microphone access for Expo Go in Settings, or type your answer instead.
              </Txt>
              <Btn
                label="Type my answer"
                variant="indigo"
                size="md"
                onPress={() => {
                  setMode('typed');
                  setPhase('idle');
                  setRecError(null);
                }}
                style={{ marginTop: 12 }}
              />
              <Pressable onPress={() => void startRecording()} style={styles.linkBtn} hitSlop={8}>
                <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                  Try the microphone again
                </Txt>
              </Pressable>
            </Card>
          ) : null}

          {phase === 'take' && take ? (
            <Card tone="marigoldSoft" style={{ marginTop: 4 }}>
              <Txt variant="eyebrow">Answer recorded</Txt>
              <Txt variant="title" style={{ marginTop: 2 }}>
                {formatClock(take.durationMs)}
              </Txt>
              <Txt variant="small" style={{ marginTop: 2 }}>
                {ANSWER_MIN_SECONDS}–{ANSWER_MAX_SECONDS} seconds is the sweet spot. Listen once, then send it.
              </Txt>
              <View style={{ marginTop: 12 }}>
                <AnswerPlayback uri={take.uri} />
              </View>
              {submitError ? (
                <View style={{ marginTop: 12 }}>
                  <ErrorBanner message={submitError} />
                </View>
              ) : null}
              <Btn
                testID="ollie-voice-send"
                label={submitting ? 'Sending your answer…' : 'Send answer to Ollie'}
                onPress={() => void submitVoice()}
                loading={submitting}
                style={{ marginTop: 12 }}
              />
              {submitting ? (
                <Txt variant="small" style={{ textAlign: 'center', marginTop: 8 }}>
                  Ollie is scoring your proof. This can take a few seconds.
                </Txt>
              ) : (
                <View style={styles.takeActions}>
                  <Btn
                    label="Record again"
                    variant="secondary"
                    size="md"
                    full={false}
                    onPress={() => {
                      setTake(null);
                      setSubmitError(null);
                      setRecError(null);
                      setPhase('idle');
                    }}
                    style={{ flexGrow: 1 }}
                  />
                  <Btn
                    label="Type instead"
                    variant="ghost"
                    size="md"
                    full={false}
                    onPress={() => {
                      setTake(null);
                      setSubmitError(null);
                      setMode('typed');
                      setPhase('idle');
                    }}
                    style={{ flexGrow: 1 }}
                  />
                </View>
              )}
            </Card>
          ) : (
            <Card tone="cream" style={{ marginTop: 4 }}>
              <Txt variant="small" color={colors.inkSoft} style={{ marginBottom: 8 }}>
                {ANSWER_MIN_SECONDS}–{ANSWER_MAX_SECONDS} seconds. Answer in your own words — a specific example helps.
              </Txt>
              <ProgressBar
                value={progress}
                height={12}
                color={elapsedSec >= ANSWER_MIN_SECONDS ? colors.leaf : colors.marigold}
              />
              <Txt style={styles.answerClock}>{formatClock(elapsedMs)}</Txt>
              <Txt variant="small" color={colors.inkSoft} style={{ textAlign: 'center', minHeight: 20 }}>
                {requesting
                  ? 'Opening the microphone…'
                  : recording
                    ? canStop
                      ? 'You can stop now, or keep going up to 20 seconds.'
                      : `Keep going — ${remainingToMin} more second${remainingToMin === 1 ? '' : 's'} to the minimum.`
                    : stopping
                      ? 'Saving your answer…'
                      : phase === 'failed'
                        ? 'Try recording again, or type your answer instead.'
                        : 'Tap the microphone when you are ready to answer.'}
              </Txt>
              {recError ? (
                <View style={{ marginTop: 10 }}>
                  <ErrorBanner message={recError} />
                </View>
              ) : null}
              <View style={styles.recordWrap}>
                <Pressable
                  testID={recording ? 'ollie-answer-stop' : 'ollie-answer-start'}
                  accessibilityRole="button"
                  accessibilityLabel={recording ? 'Stop recording answer' : 'Start recording answer'}
                  disabled={requesting || stopping || (recording && !canStop) || submitting}
                  onPress={() => {
                    if (recording) void stopTake();
                    else void startRecording();
                  }}
                  style={({ pressed }) => [
                    styles.recordBtn,
                    recording && { backgroundColor: colors.vermilionDeep },
                    (requesting || stopping || (recording && !canStop)) && { opacity: 0.5 },
                    pressed && styles.recordBtnPressed,
                  ]}
                >
                  {requesting || stopping ? (
                    <ActivityIndicator size="large" color={colors.cream} />
                  ) : recording ? (
                    <View style={styles.stopSquare} />
                  ) : (
                    <MicIcon size={34} color={colors.cream} />
                  )}
                </Pressable>
                <Txt variant="label" style={{ marginTop: 10 }}>
                  {requesting
                    ? 'Opening microphone…'
                    : recording
                      ? canStop
                        ? 'Tap to stop'
                        : 'Keep going…'
                      : 'Start answer'}
                </Txt>
              </View>
            </Card>
          )}
        </View>
      )}

      <Pressable
        accessibilityRole="button"
        onPress={submitSkip}
        disabled={submitting}
        style={styles.skipBtn}
        hitSlop={8}
      >
        <Txt variant="label" color={colors.inkSoft} style={{ textDecorationLine: 'underline' }}>
          Skip this question
        </Txt>
      </Pressable>
      <Txt variant="tiny" style={{ textAlign: 'center', marginTop: 6 }}>
        Skipping still scores your proof — Ollie just won&apos;t use a follow-up answer.
      </Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  owlHead: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 4 },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  answerClock: {
    fontFamily: fonts.display,
    fontSize: 40,
    lineHeight: 46,
    textAlign: 'center',
    color: colors.ink,
    marginTop: 8,
    marginBottom: 2,
  },
  recordWrap: { alignItems: 'center', marginTop: 12 },
  recordBtn: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: colors.vermilion,
    borderWidth: 3.5,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '3px 4px 0px #1b1a2f',
  },
  recordBtnPressed: { transform: [{ translateX: 2 }, { translateY: 2 }], boxShadow: '1px 2px 0px #1b1a2f' },
  stopSquare: { width: 24, height: 24, borderRadius: 5, backgroundColor: colors.cream },
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.pill,
    backgroundColor: colors.cream,
    paddingHorizontal: 14,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },
  takeActions: { flexDirection: 'row', gap: 8, marginTop: 12, alignItems: 'center' },
  linkBtn: { alignSelf: 'center', marginTop: 12, paddingVertical: 6, paddingHorizontal: 10 },
  skipBtn: { alignSelf: 'center', marginTop: 22, paddingVertical: 6, paddingHorizontal: 10 },
});
