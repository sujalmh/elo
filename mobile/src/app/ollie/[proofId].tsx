import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { router, useLocalSearchParams } from 'expo-router';
import {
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
import { colors, fonts, shadows } from '@/theme/tokens';
import { Btn, Card, ErrorBanner, ErrorState, Field, Screen, Txt, TopBar } from '@/components/ui';
import { MicIcon, OwlMark, VolumeIcon } from '@/components/icons';
import { OwlArch } from '@/components/painted/Ollie';
import { FieldDecor } from '@/components/painted/Scenes';
import { Star4 } from '@/components/painted/Motifs';
import { FluidBars, PopIn, PulseRings, Reveal } from '@/components/painted/Motion';
import { countWords } from '@/lib/format';
import { METERED_RECORDING_OPTIONS, normaliseMicLevel } from '@/lib/micLevel';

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

  const recorder = useAudioRecorder(METERED_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 80);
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
  const micLevel = recording ? normaliseMicLevel(recorderState.metering) : null;
  const stopping = phase === 'stopping';
  const requesting = phase === 'requesting';
  const canStop = recording && elapsedMs >= MIN_MS;
  const progress = Math.min(1, elapsedMs / MAX_MS);
  const elapsedSec = Math.floor(elapsedMs / 1000);
  const remainingToMin = Math.max(0, ANSWER_MIN_SECONDS - elapsedSec);

  const BUTTER_FIELD = '#F6CE5A';
  const totalText = formatClock(MAX_MS);
  const ringSize = 136;
  const ringR = 60;
  const circ = 2 * Math.PI * ringR;
  const statusLine = requesting
    ? 'Opening the microphone…'
    : recording
      ? canStop
        ? 'You can stop now, or keep going up to 20 seconds.'
        : `Keep going — ${remainingToMin} more second${remainingToMin === 1 ? '' : 's'} to the minimum.`
      : stopping
        ? 'Saving your answer…'
        : phase === 'failed'
          ? 'Try recording again, or type your answer instead.'
          : 'Tap the microphone when you are ready to answer.';
  const tokenLabel = requesting
    ? 'Opening microphone…'
    : recording
      ? canStop
        ? 'Tap to stop'
        : 'Keep going…'
      : 'Start answer';

  return (
    <Screen
      keyboard
      bottomPad={mode === 'typed' ? 28 : 42}
      background={BUTTER_FIELD}
      decor={<FieldDecor tone="butter" />}
      contentStyle={styles.screenContent}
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
      <TopBar
        title="Ollie asks"
        onBack={() => router.dismissTo('/' as never)}
        right={<Star4 size={20} color={colors.cream} />}
      />

      {/* Listener Ollie leaning in from his arch */}
      <View style={styles.heroWrap}>
        <PopIn delay={20} from={0.86}>
          <OwlArch width={214} variant="listener" />
        </PopIn>
      </View>

      {/* Parchment scroll: the one question + playback */}
      <Reveal delay={130} y={18}>
        <View style={styles.scrollCard}>
          <Text style={styles.scrollKicker}>
            {data.skillName ? `${data.skillName} · one follow-up` : 'One follow-up'}
          </Text>
          <Text style={styles.questionText}>{question.text}</Text>
          {showNative ? <Text style={styles.questionNative}>{question.textNative}</Text> : null}
          <QuestionAudio url={question.audioUrl} />
        </View>
      </Reveal>

      {/* Plain-text mode tabs with an ink underline */}
      <View style={styles.modeTabs}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: mode === 'voice' }}
          onPress={() => {
            if (submitting) return;
            setMode('voice');
            setSubmitError(null);
          }}
          hitSlop={8}
          style={styles.modeTab}
        >
          <Text style={[styles.modeTabText, mode === 'voice' && styles.modeTabTextActive]}>Speak answer</Text>
          <View style={[styles.modeTabLine, mode !== 'voice' && { opacity: 0 }]} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: mode === 'typed' }}
          onPress={() => {
            if (submitting) return;
            setMode('typed');
            setSubmitError(null);
          }}
          hitSlop={8}
          style={styles.modeTab}
        >
          <Text style={[styles.modeTabText, mode === 'typed' && styles.modeTabTextActive]}>Type answer</Text>
          <View style={[styles.modeTabLine, mode !== 'typed' && { opacity: 0 }]} />
        </Pressable>
      </View>

      {mode === 'typed' ? (
        <Card tone="cream" style={{ marginTop: 2 }}>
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
            inputStyle={{ minHeight: 116, backgroundColor: colors.white }}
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
        <View style={styles.voiceZone}>
          {phase === 'permission-denied' ? (
            <Card tone="cream" style={{ marginTop: 2 }}>
              <Text style={styles.cardHeading}>Microphone is blocked</Text>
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
          ) : phase === 'take' && take ? (
            <Card tone="cream" style={{ marginTop: 2, padding: 18 }}>
              <Text style={styles.takeKicker}>Answer recorded</Text>
              <Text style={styles.takeClock}>
                {formatClock(take.durationMs)}
                <Text style={styles.takeClockTotal}> / {totalText}</Text>
              </Text>
              <Txt variant="small" style={{ marginTop: 4 }}>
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
            <>
              <Text style={styles.clock}>
                {formatClock(elapsedMs)}
                <Text style={styles.clockTotal}> / {totalText}</Text>
              </Text>
              <Text style={styles.statusLine}>{statusLine}</Text>

              {recording ? (
                <View style={styles.liveWave} testID="ollie-answer-wave">
                  <FluidBars
                    active
                    level={micLevel}
                    bars={18}
                    height={22}
                    barWidth={3}
                    gap={3}
                    color={colors.inkMuted}
                    activeColor={colors.indigo}
                  />
                </View>
              ) : null}

              {recError ? (
                <View style={{ marginTop: 10, alignSelf: 'stretch' }}>
                  <ErrorBanner message={recError} />
                </View>
              ) : null}

              {/* Big indigo mic token with a 20-second ink progress ring */}
              <View style={styles.tokenWrap}>
                <PulseRings active={recording} size={ringSize} color={colors.indigo} />
                <Svg width={ringSize} height={ringSize} viewBox={`0 0 ${ringSize} ${ringSize}`} style={StyleSheet.absoluteFill}>
                  <Circle cx={ringSize / 2} cy={ringSize / 2} r={ringR} fill="none" stroke="rgba(27,26,47,0.18)" strokeWidth={7} />
                  <Circle
                    cx={ringSize / 2}
                    cy={ringSize / 2}
                    r={ringR}
                    fill="none"
                    stroke={colors.indigo}
                    strokeWidth={7}
                    strokeLinecap="round"
                    strokeDasharray={`${circ} ${circ}`}
                    strokeDashoffset={circ * (1 - progress)}
                    transform={`rotate(-90 ${ringSize / 2} ${ringSize / 2})`}
                  />
                </Svg>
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
                    styles.token,
                    recording && { backgroundColor: colors.vermilionDeep },
                    (requesting || stopping || (recording && !canStop)) && { opacity: 0.72 },
                    pressed && { transform: [{ scale: 0.95 }] },
                  ]}
                >
                  {requesting || stopping ? (
                    <ActivityIndicator size="large" color={colors.white} />
                  ) : recording ? (
                    <View style={styles.stopSquare} />
                  ) : (
                    <MicIcon size={38} color={colors.white} />
                  )}
                </Pressable>
              </View>
              <Text style={styles.tokenLabel}>{tokenLabel}</Text>
              <Text style={styles.helper}>10–20 seconds. Answer in your own words.</Text>
            </>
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
        <Text style={styles.skipLink}>Skip this question</Text>
      </Pressable>
      <Text style={styles.skipNote}>
        Skipping still scores your proof — Ollie just won&apos;t use a follow-up answer.
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenContent: { paddingHorizontal: 20 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },

  heroWrap: { alignItems: 'center', marginTop: 0 },
  scrollCard: {
    backgroundColor: colors.white,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.hairline,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 16,
    marginTop: -16,
    ...shadows.hero,
  },
  scrollKicker: {
    fontFamily: fonts.semibold,
    fontSize: 12.5,
    lineHeight: 17,
    color: colors.vermilionDeep,
    marginBottom: 4,
  },
  questionText: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 23,
    lineHeight: 29,
    color: colors.ink,
  },
  questionNative: {
    fontFamily: fonts.medium,
    fontSize: 15,
    lineHeight: 21,
    color: colors.inkSoft,
    marginTop: 6,
  },

  modeTabs: { flexDirection: 'row', justifyContent: 'center', gap: 26, marginTop: 16, marginBottom: 12 },
  modeTab: { alignItems: 'center', paddingHorizontal: 4, paddingTop: 4, paddingBottom: 6 },
  modeTabText: { fontFamily: fonts.semibold, fontSize: 15.5, color: 'rgba(27,26,47,0.62)' },
  modeTabTextActive: { fontFamily: fonts.bold, color: colors.ink },
  modeTabLine: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 3, borderRadius: 2, backgroundColor: colors.ink },

  voiceZone: { alignItems: 'center' },
  clock: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 42,
    lineHeight: 46,
    letterSpacing: -0.8,
    color: colors.ink,
    textAlign: 'center',
  },
  clockTotal: { fontFamily: fonts.display, fontWeight: '700', fontSize: 20, color: 'rgba(27,26,47,0.6)', letterSpacing: 0 },
  statusLine: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    color: 'rgba(27,26,47,0.78)',
    textAlign: 'center',
    marginTop: 2,
    maxWidth: 300,
  },
  liveWave: { marginTop: 8, height: 24, alignItems: 'center', justifyContent: 'center' },
  tokenWrap: { width: 136, height: 136, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  token: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: colors.indigoDeep,
    borderWidth: 3,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.primary,
  },
  stopSquare: { width: 26, height: 26, borderRadius: 6, backgroundColor: colors.white },
  tokenLabel: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 18,
    lineHeight: 23,
    color: colors.ink,
    marginTop: 8,
  },
  helper: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, color: 'rgba(27,26,47,0.7)', marginTop: 2 },

  cardHeading: { fontFamily: fonts.display, fontWeight: '700', fontSize: 20, lineHeight: 25, color: colors.ink },
  linkBtn: { alignSelf: 'center', marginTop: 12, paddingVertical: 6, paddingHorizontal: 10 },
  takeKicker: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.vermilionDeep,
  },
  takeClock: { fontFamily: fonts.display, fontWeight: '700', fontSize: 42, lineHeight: 46, color: colors.ink, marginTop: 2 },
  takeClockTotal: { fontFamily: fonts.display, fontSize: 20, color: colors.inkSoft },
  takeActions: { flexDirection: 'row', gap: 8, marginTop: 12, alignItems: 'center' },
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.hairline,
    borderRadius: 14,
    backgroundColor: colors.butterSoft,
    paddingHorizontal: 14,
    paddingVertical: 9,
    ...shadows.cardSmall,
  },

  skipBtn: { alignSelf: 'center', marginTop: 20, paddingVertical: 6, paddingHorizontal: 10 },
  skipLink: {
    fontFamily: fonts.semibold,
    fontSize: 14.5,
    color: 'rgba(27,26,47,0.78)',
    textDecorationLine: 'underline',
  },
  skipNote: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 17,
    color: 'rgba(27,26,47,0.68)',
    textAlign: 'center',
    marginTop: 2,
    paddingHorizontal: 10,
  },
});
