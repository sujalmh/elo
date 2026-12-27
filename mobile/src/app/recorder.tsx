import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { router, useLocalSearchParams } from 'expo-router';
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioPlayer,
  useAudioPlayerStatus,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useAuth } from '@/state/auth';
import { errorMessage, isApiError } from '@/api/client';
import { getCheckinContext, getRecallQuestions, speakOllie, submitProof } from '@/api/endpoints';
import {
  TYPED_PROOF_MIN_WORDS,
  type CheckinContextResponse,
  type EventType,
  type ProofMode,
  type ProofSubmitResponse,
  type RecallQuestion,
  type RecallQuestionsResponse,
} from '@/api/contracts';
import { skillVisualFor } from '@/theme/skillTheme';
import { colors, fonts, shadows } from '@/theme/tokens';
import { Btn, Card, ErrorBanner, ErrorState, Field, NoticeBanner, Ribbon, Screen, Txt, TopBar } from '@/components/ui';
import { CheckIcon, VolumeIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { VintageMic, SkillGlyph } from '@/components/painted/Glyphs';
import { OllieStamp } from '@/components/painted/Ollie';
import { FieldDecor } from '@/components/painted/Scenes';
import { FluidBars, PulseRings, WaveBars } from '@/components/painted/Motion';
import { useOllieVoice } from '@/state/ollieVoice';
import { recorderPromptFor } from '@/lib/ollie';
import { METERED_RECORDING_OPTIONS, normaliseMicLevel } from '@/lib/micLevel';
import { countWords, eventLabel } from '@/lib/format';

/* Bulbul voice cache for the recorder prompt, keyed per event + mode + Ollie language. */
const promptAudioCache = new Map<string, string | null>();
const promptAudioPending = new Map<string, Promise<string | null>>();
function getRecorderPromptAudio(key: string, text: string, languageCode: string): Promise<string | null> {
  if (promptAudioCache.has(key)) return Promise.resolve(promptAudioCache.get(key) ?? null);
  const pending = promptAudioPending.get(key);
  if (pending) return pending;
  const request = speakOllie(text, languageCode)
    .then((res) => {
      const url = res?.audioUrl ?? null;
      promptAudioCache.set(key, url);
      promptAudioPending.delete(key);
      return url;
    })
    .catch(() => {
      promptAudioPending.delete(key);
      return null;
    });
  promptAudioPending.set(key, request);
  return request;
}

type Phase =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'stopping'
  | 'take'
  | 'permission-denied'
  | 'failed';

const CUES: Record<EventType, readonly [string, string, string]> = {
  teach_it: ['What clicked today', 'One example or analogy', 'Say it simply'],
  tricky_bit: ["What's still tricky", 'The exact mix-up', 'One small fix to try'],
  remix: ['A new way to use it', 'Apply it to your skill', 'One example'],
  before_after: ['Your Day 1 idea, redone', 'What you can do now', 'What changed'],
  from_memory: ['Question one', 'Question two', 'Answer both in one take'],
};

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function friendlySubmitError(err: unknown): string {
  if (isApiError(err)) {
    switch (err.code) {
      case 'upload_cap_reached':
        return "You've used all 3 takes for today. Come back tomorrow.";
      case 'duplicate_audio':
        return 'That sounds like a take you already sent. Record something new.';
      case 'asr_unclear':
        return "Ollie couldn't hear enough words. Record again a little closer to the mic, or type it instead.";
      case 'audio_too_long':
      case 'audio_too_short':
        return 'Record again within the time limit.';
      case 'credits_exhausted':
        return "Ollie's voice credits are exhausted right now. Your take is still here — try again later or type it.";
      case 'proof_state_invalid':
        /* Show the server's specific reason (expired recall questions, ranked slot taken,
           re-record used, …). Only fall back when the server sent no message at all. */
        return err.message || "This proof can't be sent right now. Head back to Today and check what's still needed.";
      default:
        return err.message || 'Something went wrong sending your proof. Please try again.';
    }
  }
  return errorMessage(err);
}

/** Small player for reviewing a saved take before upload. */
function TakePlayback({ uri }: { uri: string }) {
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const toggle = async () => {
    try {
      if (status.playing) {
        player.pause();
        return;
      }
      if (status.didJustFinish || status.currentTime >= (status.duration || 0) - 0.05) {
        await player.seekTo(0);
      }
      player.play();
    } catch {
      // playback failure just leaves the take ready to send
    }
  };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={status.playing ? 'Pause take' : 'Play take'}
      onPress={() => void toggle()}
      style={({ pressed }) => [styles.playBtn, pressed && { opacity: 0.85 }]}
    >
      <VolumeIcon size={20} />
      <Txt variant="label">{status.playing ? 'Pause take' : 'Play take'}</Txt>
    </Pressable>
  );
}

/** Small audio toggle for one recall question (signed Bulbul URL). */
function RecallAudioButton({ audioUrl, index }: { audioUrl: string; index: number }) {
  const player = useAudioPlayer({ uri: audioUrl });
  const status = useAudioPlayerStatus(player);
  const [audioError, setAudioError] = useState(false);
  const toggle = async () => {
    try {
      setAudioError(false);
      if (status.playing) {
        player.pause();
        return;
      }
      if (status.didJustFinish || status.currentTime >= (status.duration || 0) - 0.05) {
        await player.seekTo(0);
      }
      player.play();
    } catch {
      setAudioError(true);
    }
  };
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={status.playing ? `Pause question ${index + 1}` : `Hear question ${index + 1}`}
        onPress={() => void toggle()}
        style={({ pressed }) => [styles.hearBtn, pressed && { opacity: 0.85 }]}
      >
        <VolumeIcon size={18} />
        <Txt variant="label">{status.playing ? 'Pause' : `Hear question ${index + 1}`}</Txt>
      </Pressable>
      {audioError ? (
        <Txt variant="tiny" color={colors.vermilionDeep} style={{ marginTop: 6 }}>
          Couldn’t play the audio. Read the question above.
        </Txt>
      ) : null}
    </>
  );
}

/** One Cold Recall question from Ollie (native + English, optional audio). */
function RecallQuestionCard({ index, question }: { index: number; question: RecallQuestion }) {
  const native = (question.textNative ?? '').trim();
  const english = (question.textEn ?? '').trim();
  const hasNative = native.length > 0 && native !== english;
  const primary = hasNative ? native : english;
  return (
    <View testID={`recall-question-${index}`}>
      <Card tone="cream">
        <View style={styles.recallQHead}>
          <View style={styles.recallNum}>
            <Txt variant="label" style={{ fontSize: 13 }}>
              {index + 1}
            </Txt>
          </View>
          <Txt variant="eyebrow" style={{ flex: 1 }}>
            Question {index + 1}
          </Txt>
        </View>
        <Txt variant="heading" style={{ marginTop: 8 }}>
          {primary}
        </Txt>
        {hasNative && english ? (
          <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 6 }}>
            {english}
          </Txt>
        ) : null}
        {question.audioUrl ? (
          <RecallAudioButton audioUrl={question.audioUrl} index={index} />
        ) : (
          <Txt variant="tiny" color={colors.inkSoft} style={{ marginTop: 8 }}>
            Audio isn’t available for this question — read it above.
          </Txt>
        )}
      </Card>
    </View>
  );
}

export default function RecorderScreen() {
  const params = useLocalSearchParams<{ checkinId?: string; mode?: string; photoWarning?: string }>();
  const checkinId = typeof params.checkinId === 'string' && params.checkinId ? params.checkinId : undefined;
  const photoWarning =
    typeof params.photoWarning === 'string' && params.photoWarning ? params.photoWarning : null;
  const paramMode: ProofMode =
    params.mode === 'rescue' ? 'rescue' : params.mode === 'bonus' ? 'bonus' : 'full';

  const { bootstrap } = useAuth();
  const voice = useOllieVoice();
  const [context, setContext] = useState<CheckinContextResponse | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>(checkinId ? 'loading' : 'error');
  const [loadError, setLoadError] = useState<string | null>(
    checkinId ? null : 'No practice log found. Log your practice first.',
  );
  const [reloadKey, setReloadKey] = useState(0);

  const [phase, setPhase] = useState<Phase>('idle');
  const [take, setTake] = useState<{ uri: string; durationMs: number } | null>(null);
  const [typedMode, setTypedMode] = useState(false);
  const [typedText, setTypedText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [recordError, setRecordError] = useState<string | null>(null);
  // Cold Recall ("From Memory") pre-step state ('idle' = not fetched yet / loading).
  const [recall, setRecall] = useState<RecallQuestionsResponse | null>(null);
  const [recallState, setRecallState] = useState<'idle' | 'ready' | 'error'>('idle');
  const [recallNonce, setRecallNonce] = useState(0);
  const [recallError, setRecallError] = useState<string | null>(null);
  const [recallNotice, setRecallNotice] = useState<string | null>(null);
  const [recallAcked, setRecallAcked] = useState(false);
  // Ollie's spoken prompt for this event (Bulbul, cached per event + mode + language).
  const [promptAudioUrl, setPromptAudioUrl] = useState<string | null>(null);
  const promptPlayedRef = useRef(false);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);

  const recorder = useAudioRecorder(METERED_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 80);
  const stoppingRef = useRef(false);

  const mode = context?.mode ?? paramMode;
  const bounds = mode === 'rescue' ? { min: 8, max: 15 } : { min: 10, max: 28 };
  const minMs = bounds.min * 1000;
  const maxMs = bounds.max * 1000;
  /* Cold Recall applies only to a full, non-bonus check-in on a From Memory day. */
  const recallRequired =
    Boolean(context) &&
    context?.event === 'from_memory' &&
    mode === 'full' &&
    context?.checkin.isBonus !== true &&
    !context?.existingProof;
  const showRecall = recallRequired && !recallAcked;
  const compactTyped = typedMode && !showRecall;

  /* Typed mode: keep the proof textarea visible above the pinned footer while the keyboard is up. */
  useEffect(() => {
    if (!compactTyped) return undefined;
    const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 160);
    return () => clearTimeout(timer);
  }, [compactTyped]);
  useEffect(() => {
    if (!compactTyped) return undefined;
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      const timer = setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);
      return () => clearTimeout(timer);
    });
    return () => sub.remove();
  }, [compactTyped]);

  // Load check-in context (skill, mode, event) for the recorder.
  useEffect(() => {
    if (!checkinId) return undefined;
    let alive = true;
    getCheckinContext(checkinId)
      .then((ctx) => {
        if (!alive) return;
        setContext(ctx);
        setLoadState('ready');
      })
      .catch((err) => {
        if (!alive) return;
        setLoadError(errorMessage(err));
        setLoadState('error');
      });
    return () => {
      alive = false;
    };
  }, [checkinId, reloadKey]);

  // Clean up the microphone and audio route when leaving the recorder.
  useEffect(
    () => () => {
      try {
        void recorder.stop().catch(() => {});
      } catch {
        // recorder may not be prepared
      }
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    },
    [recorder],
  );

  // Resume an existing proof: awaiting answer -> Ollie; scored/processing -> receipt.
  const existing = context?.existingProof ?? null;
  const existingRedirect = useMemo(() => {
    if (!existing || existing.status === 'rejected') return null;
    if (existing.status === 'awaiting_answer') return `/ollie/${existing.id}`;
    return `/receipt/${existing.id}`;
  }, [existing]);

  useEffect(() => {
    if (loadState === 'ready' && existingRedirect) {
      router.replace(existingRedirect as never);
    }
  }, [loadState, existingRedirect]);

  // Fetch Ollie's two From Memory questions before the recorder opens (full, non-bonus only).
  // State stays 'idle' while the request is in flight (the pre-step renders its loading card),
  // and the sequence ref ignores stale responses across retries / expiry refetches.
  const recallSeqRef = useRef(0);
  useEffect(() => {
    if (loadState !== 'ready' || !recallRequired || recallState !== 'idle' || !checkinId) return;
    const seq = recallSeqRef.current + 1;
    recallSeqRef.current = seq;
    getRecallQuestions(checkinId)
      .then((res) => {
        if (recallSeqRef.current !== seq) return;
        if (
          !res ||
          typeof res.promptId !== 'string' ||
          !Array.isArray(res.questions) ||
          res.questions.length < 2
        ) {
          setRecallError('Ollie couldn’t pick your From Memory questions just now. Try again.');
          setRecallState('error');
          return;
        }
        setRecall(res);
        setRecallState('ready');
      })
      .catch((err) => {
        if (recallSeqRef.current !== seq) return;
        setRecallError(errorMessage(err));
        setRecallState('error');
      });
  }, [loadState, recallRequired, recallState, checkinId, recallNonce]);

  /* Prompt expired / consumed: fetch two fresh questions and return to the pre-step,
     keeping the typed draft or recorded take so nothing the learner wrote is lost. */
  const restartRecall = (message: string) => {
    setSubmitError(null);
    setRecall(null);
    setRecallError(null);
    setRecallAcked(false);
    setRecallNotice(message);
    setRecallState('idle');
    setRecallNonce((n) => n + 1);
  };

  const handleSubmitError = (err: unknown) => {
    if (
      isApiError(err) &&
      err.code === 'proof_state_invalid' &&
      recallRequired &&
      /from memory|expired|start again|recall/i.test(err.message ?? '')
    ) {
      restartRecall('Those questions expired. Here are two fresh ones — start again.');
      return;
    }
    setSubmitError(friendlySubmitError(err));
  };

  /* Ollie speaks the event prompt aloud (via /api/ollie/speak, cached per event + mode + lang). */
  const ollieLang = bootstrap?.profile.ollieLang ?? 'en-IN';
  const promptCacheKey = context ? `${context.event}|${mode}|${ollieLang}` : '';
  useEffect(() => {
    if (loadState !== 'ready' || !context || !promptCacheKey) return undefined;
    let alive = true;
    const text = recorderPromptFor(context.event, mode, context.skill.name);
    getRecorderPromptAudio(promptCacheKey, text, ollieLang).then((url) => {
      if (alive) setPromptAudioUrl(url);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadState, promptCacheKey]);

  // Auto-play the prompt once when the recorder is actually on screen (not behind the recall pre-step).
  useEffect(() => {
    if (!promptAudioUrl || showRecall || loadState !== 'ready' || promptPlayedRef.current) return;
    promptPlayedRef.current = true;
    voice.play(promptAudioUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promptAudioUrl, showRecall, loadState]);

  const stopTake = useCallback(async () => {
    if (stoppingRef.current) return;
    stoppingRef.current = true;
    setPhase('stopping');
    try {
      const measured =
        recorderState.durationMillis > 0 ? recorderState.durationMillis : Math.round(recorder.currentTime * 1000);
      const elapsed = Math.min(maxMs, Math.max(0, measured));
      await recorder.stop();
      const uri = recorder.uri;
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      if (!uri) {
        setRecordError('That take did not save. Try again, or type your proof instead.');
        setPhase('failed');
        return;
      }
      if (elapsed < minMs) {
        setRecordError(`That take was too short. Aim for at least ${bounds.min} seconds.`);
        setPhase('idle');
        return;
      }
      setTake({ uri, durationMs: elapsed });
      setPhase('take');
    } catch {
      setRecordError('That take did not record. Try again, or type your proof instead.');
      setPhase('failed');
    } finally {
      stoppingRef.current = false;
    }
  }, [recorder, recorderState.durationMillis, maxMs, minMs, bounds.min]);

  const elapsedMs =
    phase === 'recording' || phase === 'stopping'
      ? Math.min(maxMs, Math.max(0, recorderState.durationMillis))
      : take
        ? take.durationMs
        : 0;

  // Auto-stop at the mode's maximum duration.
  useEffect(() => {
    if (phase !== 'recording' || recorderState.durationMillis < maxMs) return undefined;
    const timer = setTimeout(() => {
      void stopTake();
    }, 0);
    return () => clearTimeout(timer);
  }, [phase, recorderState.durationMillis, maxMs, stopTake]);

  const startRecording = async () => {
    if (phase === 'requesting' || phase === 'recording' || phase === 'stopping') return;
    setRecordError(null);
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
      setRecordError('Microphone could not start. Try again, or type your proof instead.');
      setPhase('failed');
    }
  };

  const discardTake = () => {
    if (submitting) return;
    setTake(null);
    setSubmitError(null);
    setRecordError(null);
    setPhase('idle');
  };

  const routeAfterSubmit = (res: ProofSubmitResponse) => {
    if (res.outcome === 'awaiting_answer') {
      router.replace(`/ollie/${encodeURIComponent(res.proof.id)}` as never);
    } else {
      router.replace(`/receipt/${encodeURIComponent(res.receipt.proof.id)}` as never);
    }
  };

  const submitVoice = async () => {
    if (!checkinId || !take || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await submitProof({
        checkinId,
        audio: { uri: take.uri, durationMs: Math.round(take.durationMs) },
        discardProofId: existing?.status === 'rejected' ? existing.id : undefined,
        recallPromptId: recallRequired && recall ? recall.promptId : undefined,
      });
      routeAfterSubmit(res);
    } catch (err) {
      handleSubmitError(err);
      setSubmitting(false);
    }
  };

  const typedWords = countWords(typedText);
  const submitTyped = async () => {
    if (!checkinId || submitting) return;
    if (typedWords < TYPED_PROOF_MIN_WORDS) {
      setSubmitError(`Add a little more — at least ${TYPED_PROOF_MIN_WORDS} words (${typedWords} so far).`);
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await submitProof({
        checkinId,
        typedText,
        discardProofId: existing?.status === 'rejected' ? existing.id : undefined,
        recallPromptId: recallRequired && recall ? recall.promptId : undefined,
      });
      routeAfterSubmit(res);
    } catch (err) {
      handleSubmitError(err);
      setSubmitting(false);
    }
  };

  if (loadState === 'loading') {
    return (
      <Screen>
        <TopBar title="Record your proof" />
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.indigo} />
          <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 12 }}>
            Loading your practice…
          </Txt>
        </View>
      </Screen>
    );
  }

  if (loadState === 'error' || !context) {
    return (
      <Screen>
        <TopBar title="Record your proof" />
        <ErrorState
          title="We couldn't open this practice log"
          message={loadError ?? 'Something went wrong.'}
          onRetry={
            checkinId
              ? () => {
                  setLoadState('loading');
                  setLoadError(null);
                  setReloadKey((k) => k + 1);
                }
              : undefined
          }
          retryLabel="Try again"
        />
        {!checkinId ? (
          <Btn
            label="Log practice first"
            onPress={() => router.replace('/log' as never)}
            style={{ marginTop: 14 }}
          />
        ) : null}
      </Screen>
    );
  }

  if (existingRedirect) {
    return <LaunchScreen label="Opening your proof…" />;
  }

  const look = skillVisualFor(context.skill.name);
  const event = context.event;
  const cues = CUES[event];
  const progress = maxMs > 0 ? Math.min(1, elapsedMs / maxMs) : 0;
  const showCueProgress = phase === 'recording' || phase === 'stopping' || phase === 'take';
  const activeCue = showCueProgress ? Math.min(2, Math.floor(progress * 3)) : 0;
  const recording = phase === 'recording';
  const micLevel = recording ? normaliseMicLevel(recorderState.metering) : null;
  const stopping = phase === 'stopping';
  const requesting = phase === 'requesting';
  const canStop = recording && elapsedMs >= minMs;
  const uploadsRemaining = bootstrap?.today?.uploadsRemaining;
  const isReRecord = existing?.status === 'rejected';
  const voiceAllowed = isReRecord || uploadsRemaining === undefined || uploadsRemaining > 0;
  const modeLabel =
    mode === 'rescue' ? 'Rescue proof · scores up to 6.0' : mode === 'bonus' ? 'Bonus proof' : 'Full proof';
  const elapsedSec = Math.floor(elapsedMs / 1000);
  const remainingToMin = Math.max(0, bounds.min - elapsedSec);
  const olliePromptText = recorderPromptFor(event, mode, context.skill.name);
  const promptSpeaking = Boolean(promptAudioUrl && voice.currentUrl === promptAudioUrl && voice.speaking);

  const totalText = formatClock(bounds.max * 1000);
  const statusText = requesting
    ? 'Opening the microphone…'
    : recording
      ? canStop
        ? 'You can stop now, or keep going up to the limit.'
        : `Keep going — ${remainingToMin} more second${remainingToMin === 1 ? '' : 's'} to the minimum.`
      : stopping
        ? 'Saving your take…'
        : phase === 'failed'
          ? 'Try recording again, or type your proof instead.'
          : 'Tap the microphone and speak naturally.';

  return (
    <Screen
      keyboard
      scrollRef={scrollRef}
      bottomPad={compactTyped ? 20 : 44}
      background={colors.vermilion}
      lightStatusBar
      decor={<FieldDecor tone="vermilion" />}
      contentStyle={styles.screenContent}
      footer={
        typedMode && !showRecall ? (
          <Btn
            testID="recorder-typed-submit"
            label={submitting ? 'Sending to Ollie…' : 'Send typed proof to Ollie'}
            onPress={() => void submitTyped()}
            loading={submitting}
          />
        ) : undefined
      }
    >
      <TopBar
        title="Record your proof"
        tone="light"
        onBack={() => {
          if (router.canGoBack()) router.back();
          else router.replace('/' as never);
        }}
      />

      {/* Context strip: painted skill glyph, skill name, mode ribbon */}
      <View style={styles.contextRow}>
        <View style={styles.glyphPlate}>
          <SkillGlyph icon={look.icon} size={26} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.skillName} numberOfLines={1}>
            {context.skill.name}
          </Text>
          <Text style={styles.skillMeta} numberOfLines={1}>
            {context.checkin.loggedMinutes} min logged · Issue {String(context.issueNo).padStart(2, '0')}
          </Text>
        </View>
        <Ribbon tone={mode === 'rescue' ? 'indigo' : mode === 'bonus' ? 'leaf' : 'cream'} textStyle={{ fontSize: 12.5, paddingLeft: 9, paddingRight: 17 }}>
          {modeLabel}
        </Ribbon>
      </View>

      {/* Big painted event title (compact in typed mode so the textarea stays in view) */}
      <Text style={[styles.eventTitle, compactTyped && styles.eventTitleCompact]}>{eventLabel(event)}.</Text>
      {compactTyped ? null : (
        <Text style={styles.eventSub}>
          {mode === 'rescue'
            ? 'A short rescue proof — one honest update is enough.'
            : mode === 'bonus'
              ? 'Bonus practice still gets Ollie feedback. It doesn’t count for the League or streak.'
              : event === 'from_memory'
                ? 'Answer both of Ollie’s questions in one proof — speak or type it.'
                : 'Tell Ollie what you practised and one concrete example.'}
        </Text>
      )}

      {/* Ollie speaks the event prompt aloud; the owl shows when he is speaking or listening.
          In typed mode the prompt moves into the proof card as a compact line. */}
      {!showRecall && !compactTyped ? (
        <View style={styles.olliePromptCard} testID="recorder-ollie-prompt">
          <View style={styles.olliePromptOwl}>
            <OllieStamp size={36} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.olliePromptKicker}>
              {recording ? 'OLLIE IS LISTENING…' : promptSpeaking ? 'OLLIE IS SPEAKING…' : 'OLLIE SAYS…'}
            </Text>
            <Text style={styles.olliePromptText}>{olliePromptText}</Text>
          </View>
          {promptAudioUrl ? (
            <Pressable
              testID="recorder-ollie-prompt-hear"
              accessibilityRole="button"
              accessibilityLabel={promptSpeaking ? 'Stop Ollie’s prompt' : 'Hear Ollie’s prompt again'}
              onPress={() => {
                if (promptSpeaking) voice.stop();
                else voice.play(promptAudioUrl);
              }}
              style={styles.ollieHearBtn}
              hitSlop={6}
            >
              {promptSpeaking ? (
                <WaveBars active bars={4} height={14} barWidth={2.5} gap={2} color={colors.ink} activeColor={colors.vermilion} />
              ) : (
                <VolumeIcon size={18} />
              )}
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {photoWarning ? (
        <View style={{ marginTop: 12 }}>
          <NoticeBanner tone="warn" message={photoWarning} />
        </View>
      ) : null}

      {existing?.status === 'rejected' ? (
        <View style={{ marginTop: 12 }}>
          <NoticeBanner
            tone="warn"
            message="Your last take wasn't used. You have one clean re-record left today."
          />
        </View>
      ) : null}

      {!typedMode && !showRecall && uploadsRemaining === 0 && !isReRecord ? (
        <View style={{ marginTop: 12 }}>
          <NoticeBanner
            tone="warn"
            message="You've used all voice takes for today. You can still type your proof."
          />
        </View>
      ) : null}

      {showRecall ? (
        <View style={styles.recallWrap} testID="recall-prestep">
          {recallState === 'error' ? (
            <Card tone="cream" style={{ marginTop: 16 }}>
              <Text style={styles.cardHeading}>We couldn’t load your From Memory questions</Text>
              <Txt variant="small" style={{ marginTop: 4 }}>
                {recallError ?? 'Something went wrong picking your questions. Try again.'}
              </Txt>
              <Btn
                testID="recall-retry"
                label="Try again"
                size="md"
                onPress={() => {
                  setRecallNotice(null);
                  setRecallError(null);
                  setRecallState('idle');
                  setRecallNonce((n) => n + 1);
                }}
                style={{ marginTop: 12 }}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => router.replace('/' as never)}
                style={styles.linkBtn}
                hitSlop={8}
              >
                <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                  Back to Today
                </Txt>
              </Pressable>
            </Card>
          ) : recallState === 'ready' && recall ? (
            <>
              <Text style={styles.recallKicker}>Before you record</Text>
              <Text style={styles.recallTitle}>Ollie’s two questions</Text>
              <Text style={styles.recallSub}>
                Read or hear both first. Then answer both in one proof — a voice take or a typed proof.
              </Text>
              {recallNotice ? (
                <View style={{ marginTop: 12 }} testID="recall-notice">
                  <NoticeBanner tone="warn" message={recallNotice} />
                </View>
              ) : null}
              <View style={{ marginTop: 14, gap: 12 }}>
                {recall.questions.slice(0, 2).map((question, index) => (
                  <RecallQuestionCard
                    key={`${recall.promptId}-${index}`}
                    index={index}
                    question={question}
                  />
                ))}
              </View>
              <Btn
                testID="recall-start"
                label="I’ve got the questions — start"
                onPress={() => {
                  setRecallNotice(null);
                  setRecallAcked(true);
                }}
                style={{ marginTop: 16 }}
              />
              <Text style={styles.recallFine}>
                These questions last 15 minutes. If they expire, Ollie will pick two fresh ones.
              </Text>
            </>
          ) : (
            <Card tone="cream" style={{ marginTop: 16, alignItems: 'center', paddingVertical: 24 }}>
              <ActivityIndicator size="large" color={colors.indigo} />
              <Txt variant="subhead" style={{ marginTop: 12, textAlign: 'center' }}>
                Ollie is picking your two questions…
              </Txt>
              <Txt variant="small" color={colors.inkSoft} style={{ marginTop: 4, textAlign: 'center' }}>
                They come from what you proved earlier this season.
              </Txt>
            </Card>
          )}
        </View>
      ) : typedMode ? (
        <>
          <Card tone="cream" style={[styles.typedCard, compactTyped && styles.typedCardCompact]}>
            <View style={styles.typedPromptRow} testID="recorder-typed-prompt">
              <View style={styles.typedPromptOwl}>
                <OllieStamp size={28} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.typedPromptKicker}>OLLIE SAYS…</Text>
                <Text style={styles.typedPromptText} numberOfLines={2}>
                  {olliePromptText}
                </Text>
              </View>
              {promptAudioUrl ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={promptSpeaking ? 'Stop Ollie’s prompt' : 'Hear Ollie’s prompt again'}
                  onPress={() => {
                    if (promptSpeaking) voice.stop();
                    else voice.play(promptAudioUrl);
                  }}
                  style={styles.typedHearBtn}
                  hitSlop={6}
                >
                  <VolumeIcon size={16} />
                </Pressable>
              ) : null}
            </View>
            <Txt variant="heading" style={{ marginTop: 10 }}>
              Type your proof
            </Txt>
            <Txt variant="small" style={{ marginTop: 2, marginBottom: 8 }}>
              Write at least {TYPED_PROOF_MIN_WORDS} words: what you worked on, and one example from it.
            </Txt>
            <Field
              testID="recorder-typed-input"
              value={typedText}
              onChangeText={(text) => {
                setTypedText(text);
                if (submitError) setSubmitError(null);
              }}
              onFocus={() => {
                setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 280);
              }}
              placeholder="Today I worked on… One example is…"
              multiline
              maxLength={4000}
              editable={!submitting}
              inputStyle={{ minHeight: 120, backgroundColor: '#FFF9EE' }}
              hint={`${typedWords}/${TYPED_PROOF_MIN_WORDS} words minimum`}
            />
            {submitError ? <ErrorBanner message={submitError} /> : null}
            {submitting ? (
              <Txt variant="small" style={{ textAlign: 'center', marginTop: 4 }}>
                Ollie is reading and picking a follow-up question. This can take a few seconds.
              </Txt>
            ) : null}
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (submitting) return;
                setTypedMode(false);
                setSubmitError(null);
              }}
              style={styles.linkBtn}
              hitSlop={8}
            >
              <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                Use voice instead
              </Txt>
            </Pressable>
          </Card>
        </>
      ) : phase === 'take' && take ? (
        <Card tone="cream" style={{ marginTop: 18, padding: 18 }}>
          <Text style={styles.takeKicker}>Take saved</Text>
          <Text style={styles.takeClock}>
            {formatClock(take.durationMs)}
            <Text style={styles.takeClockTotal}> / {totalText}</Text>
          </Text>
          <Txt variant="small" style={{ marginTop: 4 }}>
            Within the {bounds.min}–{bounds.max} second range. Give it a listen, then send it to Ollie.
          </Txt>
          <View style={{ marginTop: 12 }}>
            <TakePlayback uri={take.uri} />
          </View>
          {submitError ? (
            <View style={{ marginTop: 12 }}>
              <ErrorBanner message={submitError} />
            </View>
          ) : null}
          <Btn
            testID="recorder-send"
            label={submitting ? 'Sending to Ollie…' : 'Send to Ollie'}
            onPress={() => void submitVoice()}
            loading={submitting}
            style={{ marginTop: 14 }}
          />
          {submitting ? (
            <Txt variant="small" style={{ textAlign: 'center', marginTop: 8 }}>
              Uploading your take and listening for what you said. This can take a few seconds.
            </Txt>
          ) : (
            <View style={styles.takeActions}>
              <Btn
                label="Record again"
                variant="secondary"
                size="md"
                full={false}
                onPress={discardTake}
                style={{ flexGrow: 1 }}
              />
              <Btn
                label="Type it instead"
                variant="ghost"
                size="md"
                full={false}
                onPress={() => {
                  discardTake();
                  setTypedMode(true);
                }}
                style={{ flexGrow: 1 }}
              />
            </View>
          )}
        </Card>
      ) : (
        <View style={styles.recordArea}>
          {/* Studio dial: 28-tick marigold progress ring around the painted mic */}
          <View style={styles.dialBox}>
            <PulseRings active={recording} size={DIAL_RING} color={colors.cream} />
            <StudioDial
              size={DIAL_SIZE}
              progress={progress}
              active={recording}
              busy={requesting || stopping}
              disabled={requesting || stopping || !voiceAllowed || (recording && !canStop)}
              onPress={() => {
                if (recording) void stopTake();
                else void startRecording();
              }}
              testID={recording ? 'recorder-stop' : 'recorder-start'}
              accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
              accessibilityState={{
                disabled: requesting || stopping || !voiceAllowed || (recording && !canStop),
              }}
            />
          </View>

          <Text style={styles.clock}>
            {formatClock(elapsedMs)}
            <Text style={styles.clockTotal}> / {totalText}</Text>
          </Text>
          <Text style={styles.statusLine}>{statusText}</Text>

          {recordError ? (
            <View style={{ marginTop: 12 }}>
              <ErrorBanner message={recordError} />
            </View>
          ) : null}

          {/* Cue slip: three friendly lines, the live one highlighted */}
          <View style={styles.cuesCard}>
            {cues.map((cue, index) => {
              const active = index === activeCue && showCueProgress;
              return (
                <View key={cue} style={[styles.cueRow, active && styles.cueRowActive]}>
                  <View style={[styles.cueDot, active && styles.cueDotActive]}>
                    <Text style={[styles.cueDotText, active && styles.cueDotTextActive]}>{index + 1}</Text>
                  </View>
                  <Text style={[styles.cueText, active && styles.cueTextActive]} numberOfLines={2}>
                    {cue}
                  </Text>
                  {active ? <CheckIcon size={17} color={colors.ink} /> : null}
                </View>
              );
            })}
          </View>

          <View style={styles.waveWrap}>
            <FluidBars
              active={recording}
              level={recording ? micLevel : null}
              bars={26}
              height={36}
              barWidth={4}
              gap={4}
              color="rgba(251,241,222,0.78)"
              activeColor={colors.marigoldLight}
              seed={5}
            />
          </View>

          {recording ? <Text style={styles.tapHint}>{canStop ? 'Tap to stop' : 'Keep going…'}</Text> : null}

          {!recording && !stopping && !requesting ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setTypedMode(true);
                setSubmitError(null);
                setRecordError(null);
              }}
              style={styles.linkBtn}
              hitSlop={8}
            >
              <Text style={styles.lightLink}>Type it instead</Text>
            </Pressable>
          ) : null}

          {phase === 'permission-denied' ? (
            <Card tone="cream" style={{ marginTop: 16 }}>
              <Text style={styles.cardHeading}>Microphone is blocked</Text>
              <Txt variant="small" style={{ marginTop: 4 }}>
                Allow microphone access for Expo Go in Settings to record, or type your proof instead.
              </Txt>
              <Btn
                label="Type my proof instead"
                variant="indigo"
                size="md"
                onPress={() => {
                  setTypedMode(true);
                  setSubmitError(null);
                  setRecordError(null);
                  setPhase('idle');
                }}
                style={{ marginTop: 12 }}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => void startRecording()}
                style={styles.linkBtn}
                hitSlop={8}
              >
                <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                  Try the microphone again
                </Txt>
              </Pressable>
            </Card>
          ) : null}
        </View>
      )}
    </Screen>
  );
}

const DIAL_SIZE = 162;
const DIAL_RING = DIAL_SIZE + 36;

/** The Recorder's interactive studio dial: 28 marigold ticks that fill with time. */
function StudioDial({
  size,
  progress,
  active,
  busy,
  disabled,
  onPress,
  testID,
  accessibilityLabel,
  accessibilityState,
}: {
  size: number;
  progress: number;
  active: boolean;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
  testID: string;
  accessibilityLabel: string;
  accessibilityState: { disabled: boolean };
}) {
  const ring = size + 36;
  const c = ring / 2;
  const r = c - 8;
  const ticks = 28;
  return (
    <View style={{ width: ring, height: ring, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={ring} height={ring} viewBox={`0 0 ${ring} ${ring}`} style={StyleSheet.absoluteFill}>
        {Array.from({ length: ticks }).map((_, i) => {
          const lit = i / ticks < progress;
          return (
            <Line
              key={i}
              x1={c}
              y1={c - r}
              x2={c}
              y2={c - r + 12}
              stroke={lit ? colors.marigoldLight : 'rgba(251,241,222,0.42)'}
              strokeWidth={lit ? 5.4 : 4.4}
              strokeLinecap="round"
              transform={`rotate(${(i * 360) / ticks} ${c} ${c})`}
            />
          );
        })}
      </Svg>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={accessibilityState}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.dialBtn,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: active ? colors.ink : colors.indigo,
          },
          pressed && !disabled && { transform: [{ scale: 0.955 }] },
          disabled && { opacity: 0.74 },
        ]}
      >
        {busy ? (
          <ActivityIndicator size="large" color={colors.cream} />
        ) : active ? (
          <View style={styles.stopSquare} />
        ) : (
          <VintageMic size={Math.round(size * 0.56)} />
        )}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screenContent: { paddingHorizontal: 20 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },

  contextRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 2 },
  glyphPlate: {
    width: 42,
    height: 42,
    borderRadius: 13,
    borderWidth: 2.2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillName: { fontFamily: fonts.display, fontWeight: '700', fontSize: 18, lineHeight: 23, color: colors.cream },
  skillMeta: { fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17, color: 'rgba(251,241,222,0.86)', marginTop: 1 },

  eventTitle: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 36,
    lineHeight: 40,
    letterSpacing: -0.6,
    color: colors.cream,
    marginTop: 16,
  },
  eventTitleCompact: { fontSize: 30, lineHeight: 34, marginTop: 8 },
  eventSub: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    lineHeight: 20,
    color: 'rgba(251,241,222,0.9)',
    marginTop: 4,
    maxWidth: 330,
  },
  typedCard: { marginTop: 16 },
  typedCardCompact: { marginTop: 10, padding: 14 },
  typedPromptRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  typedPromptOwl: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.butter,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  typedPromptKicker: {
    fontFamily: fonts.bold,
    fontSize: 10,
    letterSpacing: 1.1,
    color: colors.vermilionDeep,
  },
  typedPromptText: {
    fontFamily: fonts.medium,
    fontSize: 12.5,
    lineHeight: 16,
    color: colors.ink,
    marginTop: 1,
  },
  typedHearBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.marigoldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Recall pre-step */
  recallWrap: { marginTop: 2 },
  recallKicker: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.marigoldLight,
    marginTop: 18,
  },
  recallTitle: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 28,
    lineHeight: 33,
    color: colors.cream,
    marginTop: 4,
  },
  recallSub: {
    fontFamily: fonts.medium,
    fontSize: 14.5,
    lineHeight: 20,
    color: 'rgba(251,241,222,0.9)',
    marginTop: 4,
  },
  recallFine: {
    fontFamily: fonts.medium,
    fontSize: 12,
    lineHeight: 17,
    color: 'rgba(251,241,222,0.8)',
    textAlign: 'center',
    marginTop: 8,
  },
  recallQHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  recallNum: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.marigold,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hearBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    marginTop: 10,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: colors.marigoldSoft,
  },

  cardHeading: { fontFamily: fonts.display, fontWeight: '700', fontSize: 20, lineHeight: 25, color: colors.ink },
  linkBtn: { alignSelf: 'center', marginTop: 14, paddingHorizontal: 8, paddingVertical: 2 },

  /* Take review */
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 14,
    backgroundColor: colors.marigoldSoft,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  takeActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  takeKicker: {
    fontFamily: fonts.bold,
    fontSize: 12.5,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: colors.vermilionDeep,
  },
  takeClock: { fontFamily: fonts.display, fontWeight: '700', fontSize: 42, lineHeight: 46, color: colors.ink, marginTop: 2 },
  takeClockTotal: { fontFamily: fonts.display, fontSize: 20, color: colors.inkSoft },

  /* Studio */
  recordArea: { marginTop: 10, alignItems: 'center' },
  dialBox: { width: DIAL_SIZE + 36, height: DIAL_SIZE + 36, alignItems: 'center', justifyContent: 'center', marginTop: 6 },
  dialBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3.5,
    borderColor: colors.ink,
    shadowColor: colors.ink,
    shadowOffset: { width: 3, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 0,
    elevation: 4,
  },
  stopSquare: { width: 44, height: 44, borderRadius: 11, backgroundColor: colors.cream },
  clock: {
    fontFamily: fonts.display,
    fontWeight: '700',
    fontSize: 52,
    lineHeight: 56,
    letterSpacing: -1,
    color: colors.cream,
    marginTop: 2,
  },
  clockTotal: { fontFamily: fonts.display, fontWeight: '700', fontSize: 24, color: 'rgba(251,241,222,0.75)', letterSpacing: 0 },
  statusLine: {
    fontFamily: fonts.medium,
    fontSize: 14,
    lineHeight: 19,
    color: 'rgba(251,241,222,0.92)',
    textAlign: 'center',
    marginTop: 4,
    maxWidth: 300,
  },

  cuesCard: {
    alignSelf: 'stretch',
    backgroundColor: colors.cream,
    borderRadius: 20,
    borderWidth: 2.4,
    borderColor: colors.ink,
    padding: 10,
    marginTop: 16,
    gap: 4,
    ...shadows.cardSmall,
  },
  cueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 13,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  cueRowActive: { backgroundColor: colors.marigold, borderColor: colors.ink },
  cueDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.paper,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cueDotActive: { backgroundColor: colors.ink },
  cueDotText: { fontFamily: fonts.bold, fontSize: 12, color: colors.ink },
  cueDotTextActive: { color: colors.cream },
  cueText: { flex: 1, fontFamily: fonts.body, fontSize: 15.5, lineHeight: 20, color: colors.ink },
  cueTextActive: { fontFamily: fonts.bold, color: colors.ink },

  waveWrap: { marginTop: 14, alignItems: 'center' },
  tapHint: { fontFamily: fonts.display, fontWeight: '700', fontSize: 16, color: colors.cream, marginTop: 8 },
  lightLink: {
    fontFamily: fonts.semibold,
    fontSize: 15,
    color: colors.cream,
    textDecorationLine: 'underline',
  },
  olliePromptCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 14,
    backgroundColor: colors.cream,
    borderWidth: 2.4,
    borderColor: colors.ink,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 10,
    ...shadows.cardSmall,
  },
  olliePromptOwl: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: colors.butter,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  olliePromptKicker: {
    fontFamily: fonts.bold,
    fontSize: 10.5,
    letterSpacing: 1.1,
    color: colors.vermilionDeep,
  },
  olliePromptText: {
    fontFamily: fonts.medium,
    fontSize: 13.5,
    lineHeight: 18,
    color: colors.ink,
    marginTop: 2,
  },
  ollieHearBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.marigoldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
