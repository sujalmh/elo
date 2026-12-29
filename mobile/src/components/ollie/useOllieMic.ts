import { useCallback, useEffect, useRef, useState } from 'react';
import {
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { METERED_RECORDING_OPTIONS, normaliseMicLevel } from '@/lib/micLevel';

export type OllieMicPhase = 'idle' | 'requesting' | 'recording' | 'stopping';

export interface OllieMicClip {
  uri: string;
  durationMs: number;
}

const MAX_CLIP_MS = 20_000;
const MIN_CLIP_MS = 500;

export interface OllieMicMessages {
  denied?: string;
  startFailed?: string;
  saveFailed?: string;
  tooShort?: string;
}

const DEFAULT_MIC_MESSAGES: Required<OllieMicMessages> = {
  denied: 'Microphone is blocked. Allow Expo Go to use the mic in Settings, or type to Ollie instead.',
  startFailed: 'Microphone could not start. Tap the mic again, or type to Ollie instead.',
  saveFailed: "That clip didn't save. Tap the mic and try again, or type to Ollie.",
  tooShort: 'That clip was too short. Tap the mic and say your question, then tap again.',
};

/**
 * Short voice-note recorder for talking to Ollie (expo-audio -> AAC .m4a, auto-stop at 20s).
 * The clip is transcribed by Saaras via POST /api/voice/transcribe by the caller.
 * Optional `messages` lets other screens (e.g. practice note dictation) use their own copy.
 */
export function useOllieMic({
  onRecorded,
  messages,
}: {
  onRecorded: (clip: OllieMicClip) => void;
  messages?: OllieMicMessages;
}) {
  const recorder = useAudioRecorder(METERED_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 80);
  const [phase, setPhase] = useState<OllieMicPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const phaseRef = useRef<OllieMicPhase>('idle');
  /** False once the component unmounts, so in-flight permission/prepare/stop never touch a dead mic. */
  const aliveRef = useRef(true);
  const deniedMessage = messages?.denied ?? DEFAULT_MIC_MESSAGES.denied;
  const startFailedMessage = messages?.startFailed ?? DEFAULT_MIC_MESSAGES.startFailed;
  const saveFailedMessage = messages?.saveFailed ?? DEFAULT_MIC_MESSAGES.saveFailed;
  const tooShortMessage = messages?.tooShort ?? DEFAULT_MIC_MESSAGES.tooShort;

  const clearError = useCallback(() => setError(null), []);

  // Release the microphone when the sheet closes / unmounts (including while still requesting).
  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      try {
        if (phaseRef.current === 'recording' || phaseRef.current === 'stopping') {
          void recorder.stop().catch(() => {});
        }
      } catch {
        // recorder may not be prepared
      }
      phaseRef.current = 'idle';
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    };
  }, [recorder]);

  const start = useCallback(async () => {
    if (phaseRef.current === 'requesting' || phaseRef.current === 'recording' || phaseRef.current === 'stopping') {
      return;
    }
    setError(null);
    phaseRef.current = 'requesting';
    setPhase('requesting');
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!aliveRef.current) {
        phaseRef.current = 'idle';
        return;
      }
      if (!perm.granted) {
        setError(deniedMessage);
        phaseRef.current = 'idle';
        setPhase('idle');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      if (!aliveRef.current) {
        phaseRef.current = 'idle';
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        return;
      }
      await recorder.prepareToRecordAsync();
      if (!aliveRef.current) {
        phaseRef.current = 'idle';
        void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        return;
      }
      recorder.record();
      if (!aliveRef.current) {
        // Unmounted in the tiny window between prepare and record: stop immediately.
        void recorder.stop().catch(() => {});
        phaseRef.current = 'idle';
        return;
      }
      phaseRef.current = 'recording';
      setPhase('recording');
    } catch {
      phaseRef.current = 'idle';
      if (aliveRef.current) {
        setError(startFailedMessage);
        setPhase('idle');
      }
    }
  }, [deniedMessage, recorder, startFailedMessage]);

  const stop = useCallback(async () => {
    if (phaseRef.current !== 'recording') return;
    phaseRef.current = 'stopping';
    setPhase('stopping');
    try {
      const measured =
        recorderState.durationMillis > 0 ? recorderState.durationMillis : Math.round(recorder.currentTime * 1000);
      const elapsed = Math.min(MAX_CLIP_MS, Math.max(0, measured));
      await recorder.stop();
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      const uri = recorder.uri;
      phaseRef.current = 'idle';
      if (!aliveRef.current) return;
      setPhase('idle');
      if (!uri) {
        setError(saveFailedMessage);
        return;
      }
      if (elapsed < MIN_CLIP_MS) {
        setError(tooShortMessage);
        return;
      }
      onRecorded({ uri, durationMs: elapsed });
    } catch {
      phaseRef.current = 'idle';
      if (aliveRef.current) {
        setPhase('idle');
        setError(saveFailedMessage);
      }
    }
  }, [onRecorded, recorder, recorderState.durationMillis, saveFailedMessage, tooShortMessage]);

  const cancel = useCallback(async () => {
    const wasActive = phaseRef.current === 'recording' || phaseRef.current === 'stopping';
    phaseRef.current = 'idle';
    if (wasActive) {
      try {
        await recorder.stop();
      } catch {
        // ignore
      }
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
    if (aliveRef.current) {
      setPhase('idle');
      setError(null);
    }
  }, [recorder]);

  // Auto-stop at the maximum clip length.
  useEffect(() => {
    if (phase !== 'recording' || recorderState.durationMillis < MAX_CLIP_MS) return undefined;
    const timer = setTimeout(() => {
      void stop();
    }, 0);
    return () => clearTimeout(timer);
  }, [phase, recorderState.durationMillis, stop]);

  const elapsedMs =
    phase === 'recording' || phase === 'stopping' ? Math.min(MAX_CLIP_MS, Math.max(0, recorderState.durationMillis)) : 0;
  /* Real microphone level (0..1) while recording; null when metering isn't available. */
  const level = phase === 'recording' ? normaliseMicLevel(recorderState.metering) : null;

  return { phase, elapsedMs, level, maxMs: MAX_CLIP_MS, error, start, stop, cancel, clearError };
}
