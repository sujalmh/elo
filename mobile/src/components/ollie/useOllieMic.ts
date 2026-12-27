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

/**
 * Short voice-note recorder for talking to Ollie (expo-audio -> AAC .m4a, auto-stop at 20s).
 * The clip is transcribed by Saaras via POST /api/voice/transcribe by the chat provider.
 */
export function useOllieMic({ onRecorded }: { onRecorded: (clip: OllieMicClip) => void }) {
  const recorder = useAudioRecorder(METERED_RECORDING_OPTIONS);
  const recorderState = useAudioRecorderState(recorder, 80);
  const [phase, setPhase] = useState<OllieMicPhase>('idle');
  const [error, setError] = useState<string | null>(null);
  const phaseRef = useRef<OllieMicPhase>('idle');

  const clearError = useCallback(() => setError(null), []);

  // Release the microphone when the sheet closes / unmounts.
  useEffect(
    () => () => {
      try {
        if (phaseRef.current === 'recording' || phaseRef.current === 'stopping') {
          void recorder.stop().catch(() => {});
        }
      } catch {
        // recorder may not be prepared
      }
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    },
    [recorder],
  );

  const start = useCallback(async () => {
    if (phaseRef.current === 'requesting' || phaseRef.current === 'recording' || phaseRef.current === 'stopping') {
      return;
    }
    setError(null);
    phaseRef.current = 'requesting';
    setPhase('requesting');
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setError('Microphone is blocked. Allow Expo Go to use the mic in Settings, or type to Ollie instead.');
        phaseRef.current = 'idle';
        setPhase('idle');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      phaseRef.current = 'recording';
      setPhase('recording');
    } catch {
      setError('Microphone could not start. Tap the mic again, or type to Ollie instead.');
      phaseRef.current = 'idle';
      setPhase('idle');
    }
  }, [recorder]);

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
      setPhase('idle');
      if (!uri) {
        setError("That clip didn't save. Tap the mic and try again, or type to Ollie.");
        return;
      }
      if (elapsed < MIN_CLIP_MS) {
        setError('That clip was too short. Tap the mic and say your question, then tap again.');
        return;
      }
      onRecorded({ uri, durationMs: elapsed });
    } catch {
      phaseRef.current = 'idle';
      setPhase('idle');
      setError("That recording didn't save. Tap the mic and try again, or type to Ollie.");
    }
  }, [onRecorded, recorder, recorderState.durationMillis]);

  const cancel = useCallback(async () => {
    if (phaseRef.current === 'recording') {
      try {
        await recorder.stop();
      } catch {
        // ignore
      }
      void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
    phaseRef.current = 'idle';
    setPhase('idle');
    setError(null);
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
