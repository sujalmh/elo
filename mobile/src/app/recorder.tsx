import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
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
import { useAuth } from '@/state/auth';
import { errorMessage, isApiError } from '@/api/client';
import { getCheckinContext, getRecallQuestions, submitProof } from '@/api/endpoints';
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
import { colors, fonts, radii, shadows } from '@/theme/tokens';
import { Btn, Card, ErrorBanner, ErrorState, Field, NoticeBanner, ProgressBar, Ribbon, Screen, Txt, TopBar } from '@/components/ui';
import { CheckIcon, MicIcon, skillEmoji, VolumeIcon } from '@/components/icons';
import { LaunchScreen } from '@/components/LaunchScreen';
import { countWords, eventLabel } from '@/lib/format';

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

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder, 100);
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
  const visual = { bg: look.bg, soft: look.soft, ink: look.ink, accent: look.accent };
  const event = context.event;
  const cues = CUES[event];
  const progress = maxMs > 0 ? Math.min(1, elapsedMs / maxMs) : 0;
  const showCueProgress = phase === 'recording' || phase === 'stopping' || phase === 'take';
  const activeCue = showCueProgress ? Math.min(2, Math.floor(progress * 3)) : 0;
  const recording = phase === 'recording';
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

  return (
    <Screen
      keyboard
      bottomPad={typedMode && !showRecall ? 28 : 44}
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
      <TopBar title="Record your proof" />

      <Card tone="cream" style={styles.contextCard}>
        <View style={[styles.skillTile, { backgroundColor: visual.bg }]}>
          <Txt style={styles.skillEmoji}>{skillEmoji(look.icon)}</Txt>
        </View>
        <View style={styles.flex}>
          <Txt variant="subhead">{context.skill.name}</Txt>
          <Txt variant="small" color={colors.inkSoft}>
            {context.checkin.loggedMinutes} min logged · Issue {context.issueNo}
          </Txt>
        </View>
        <Ribbon tone={mode === 'rescue' ? 'vermilion' : mode === 'bonus' ? 'leaf' : 'indigo'}>
          {modeLabel}
        </Ribbon>
      </Card>

      <Txt variant="title" style={{ marginTop: 16 }}>
        {eventLabel(event)}
      </Txt>
      <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 4 }}>
        {mode === 'rescue'
          ? 'A short rescue proof — one honest update is enough.'
          : mode === 'bonus'
            ? 'Bonus practice still gets Ollie feedback. It doesn’t count for the League or streak.'
            : event === 'from_memory'
              ? 'Answer both of Ollie’s questions in one proof — speak or type it.'
              : 'Tell Ollie what you practised and one concrete example.'}
      </Txt>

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
            <Card tone="vermilionSoft" style={{ marginTop: 16 }}>
              <Txt variant="subhead">We couldn’t load your From Memory questions</Txt>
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
              <Txt variant="eyebrow" style={{ marginTop: 18 }}>
                Before you record
              </Txt>
              <Txt variant="title" style={{ marginTop: 4 }}>
                Ollie’s two questions
              </Txt>
              <Txt variant="body" color={colors.inkSoft} style={{ marginTop: 4 }}>
                Read or hear both first. Then answer both in one proof — a voice take or a typed proof.
              </Txt>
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
              <Txt variant="tiny" color={colors.inkSoft} style={{ textAlign: 'center', marginTop: 8 }}>
                These questions last 15 minutes. If they expire, Ollie will pick two fresh ones.
              </Txt>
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
          <Card tone="cream" style={{ marginTop: 16 }}>
            <Txt variant="heading">Type your proof</Txt>
            <Txt variant="small" style={{ marginTop: 4, marginBottom: 10 }}>
              Write at least {TYPED_PROOF_MIN_WORDS} words: what you worked on, and one example from it.
            </Txt>
            <Field
              testID="recorder-typed-input"
              value={typedText}
              onChangeText={(text) => {
                setTypedText(text);
                if (submitError) setSubmitError(null);
              }}
              placeholder="Today I worked on… One example is…"
              multiline
              maxLength={4000}
              editable={!submitting}
              inputStyle={{ minHeight: 132 }}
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
      ) : (
        <>
          {/* The three cues, with live highlight while recording */}
          <View style={styles.cues}>
            {cues.map((cue, index) => {
              const active = index === activeCue && showCueProgress;
              return (
                <View key={cue} style={[styles.cueRow, active && styles.cueRowActive]}>
                  <View style={[styles.cueNum, active && { backgroundColor: colors.ink }]}>
                    <Txt variant="label" color={active ? colors.cream : colors.ink} style={{ fontSize: 12 }}>
                      {index + 1}
                    </Txt>
                  </View>
                  <Txt variant={active ? 'bodyMedium' : 'body'} style={styles.flex}>
                    {cue}
                  </Txt>
                  {active ? <CheckIcon size={16} color={colors.ink} /> : null}
                </View>
              );
            })}
          </View>

          {phase === 'permission-denied' ? (
            <Card tone="vermilionSoft" style={{ marginTop: 16 }}>
              <Txt variant="subhead">Microphone is blocked</Txt>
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

          {phase === 'take' && take ? (
            <Card tone="marigoldSoft" style={{ marginTop: 16 }}>
              <Txt variant="eyebrow">Take saved</Txt>
              <Txt variant="title" style={{ marginTop: 2 }}>
                {formatClock(take.durationMs)}
              </Txt>
              <Txt variant="small" style={{ marginTop: 2 }}>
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
                style={{ marginTop: 12 }}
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
              <Txt variant="eyebrow" style={{ textAlign: 'center', marginTop: 18 }}>
                {recording || stopping ? 'Recording' : 'Ready when you are'}
              </Txt>
              <Txt style={styles.clock}>{formatClock(elapsedMs)}</Txt>
              <Txt variant="small" color={colors.inkSoft} style={{ textAlign: 'center', marginBottom: 10 }}>
                {bounds.min}–{bounds.max} seconds · {mode === 'rescue' ? 'rescue' : mode === 'bonus' ? 'bonus' : 'full'} proof
              </Txt>
              <ProgressBar
                value={progress}
                height={14}
                color={elapsedSec >= bounds.min ? colors.leaf : colors.marigold}
              />
              <Txt variant="small" color={colors.inkSoft} style={{ textAlign: 'center', marginTop: 8 }}>
                {requesting
                  ? 'Opening the microphone…'
                  : recording
                    ? canStop
                      ? 'You can stop now, or keep going up to the limit.'
                      : `Keep going — ${remainingToMin} more second${remainingToMin === 1 ? '' : 's'} to the minimum.`
                    : stopping
                      ? 'Saving your take…'
                      : phase === 'failed'
                        ? 'Try recording again, or type your proof instead.'
                        : 'Tap the microphone and speak naturally.'}
              </Txt>

              {recordError ? (
                <View style={{ marginTop: 12 }}>
                  <ErrorBanner message={recordError} />
                </View>
              ) : null}

              <View style={styles.recordBtnWrap}>
                <Pressable
                  testID={recording ? 'recorder-stop' : 'recorder-start'}
                  accessibilityRole="button"
                  accessibilityLabel={recording ? 'Stop recording' : 'Start recording'}
                  accessibilityState={{ disabled: requesting || stopping || !voiceAllowed || (recording && !canStop) }}
                  disabled={requesting || stopping || !voiceAllowed || (recording && !canStop)}
                  onPress={() => {
                    if (recording) void stopTake();
                    else void startRecording();
                  }}
                  style={({ pressed }) => [
                    styles.recordBtn,
                    recording && styles.recordBtnRecording,
                    (requesting || stopping || !voiceAllowed || (recording && !canStop)) && { opacity: 0.5 },
                    pressed && styles.recordBtnPressed,
                  ]}
                >
                  {requesting || stopping ? (
                    <ActivityIndicator size="large" color={colors.cream} />
                  ) : recording ? (
                    <View style={styles.stopSquare} />
                  ) : (
                    <MicIcon size={42} color={colors.cream} />
                  )}
                </Pressable>
                <Txt variant="label" style={{ marginTop: 12 }}>
                  {requesting
                    ? 'Opening microphone…'
                    : recording
                      ? canStop
                        ? 'Tap to stop'
                        : 'Keep going…'
                      : 'Start recording'}
                </Txt>
              </View>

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
                  <Txt variant="label" color={colors.indigo} style={{ textDecorationLine: 'underline' }}>
                    Type it instead
                  </Txt>
                </Pressable>
              ) : null}
            </View>
          )}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centerBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 64 },
  contextCard: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4, padding: 12, paddingRight: 14 },
  skillTile: {
    width: 40,
    height: 40,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skillEmoji: { fontSize: 19, lineHeight: 23 },
  cues: { marginTop: 16, gap: 8 },
  cueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 2,
    borderColor: 'rgba(27,26,47,0.28)',
    borderRadius: 12,
    backgroundColor: colors.cream,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  cueRowActive: {
    borderColor: colors.ink,
    backgroundColor: colors.marigold,
  },
  cueNum: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.ink,
    backgroundColor: colors.cream,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordArea: { marginTop: 14 },
  clock: {
    fontFamily: fonts.display,
    fontSize: 58,
    lineHeight: 64,
    color: colors.ink,
    textAlign: 'center',
    marginTop: 2,
    marginBottom: 2,
    letterSpacing: 1,
  },
  recordBtnWrap: { alignItems: 'center', marginTop: 18 },
  recordBtn: {
    width: 112,
    height: 112,
    borderRadius: 56,
    backgroundColor: colors.vermilion,
    borderWidth: 4,
    borderColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '4px 5px 0px #1b1a2f',
  },
  recordBtnRecording: { backgroundColor: colors.vermilionDeep },
  recordBtnPressed: { transform: [{ translateX: 2 }, { translateY: 3 }], boxShadow: '2px 2px 0px #1b1a2f' },
  stopSquare: {
    width: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: colors.cream,
  },
  linkBtn: { alignSelf: 'center', marginTop: 14, paddingVertical: 6, paddingHorizontal: 10 },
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
  recallWrap: { marginTop: 2 },
  recallQHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  recallNum: {
    width: 28,
    height: 28,
    borderRadius: 14,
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
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: radii.pill,
    backgroundColor: colors.paper,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginTop: 10,
    ...shadows.cardSmall,
  },
});
