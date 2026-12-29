'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { API } from '@/lib/contracts';
import { useClipRecorder } from './useClipRecorder';
import { extensionForAudioMime } from '@/components/recorder/audioMime';

export type VoiceCaptureStatus = 'idle' | 'requesting' | 'recording' | 'transcribing';

export interface UseVoiceCaptureOptions {
  /** Optional BCP-47 hint; omitted so Saaras auto-detects the spoken language. */
  languageCode?: string;
  maxSeconds?: number;
  onText: (text: string) => void;
  onError?: (message: string) => void;
  /** Override for the friendly unavailable/permission message. */
  unavailableMessage?: string;
}

export interface VoiceCaptureApi {
  status: VoiceCaptureStatus;
  elapsedMs: number;
  error: string | null;
  start: () => void;
  stop: () => void;
  cancel: () => void;
  clearError: () => void;
}

const FRIENDLY_VOICE_ERROR = "Voice input isn't ready yet. Type below instead.";

/**
 * Mic → MediaRecorder (≤20s, auto-stop) → POST `/api/voice/transcribe` → text.
 * Any failure (missing MediaRecorder, denied permission, 404/500, network)
 * surfaces a warm inline message and returns to idle; callers keep the typed
 * composer usable.
 */
export function useVoiceCapture({
  languageCode,
  maxSeconds = 20,
  onText,
  onError,
  unavailableMessage,
}: UseVoiceCaptureOptions): VoiceCaptureApi {
  const recorder = useClipRecorder({ maxSeconds, unavailableMessage });
  const [transcribing, setTranscribing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const onTextRef = useRef(onText);
  const onErrorRef = useRef(onError);
  const languageRef = useRef(languageCode);
  const uploadedUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  /** Incremented on every start/cancel/unmount so a late transcript cannot land in a stale capture. */
  const captureEpochRef = useRef(0);
  const resetRef = useRef(recorder.reset);

  onTextRef.current = onText;
  onErrorRef.current = onError;
  languageRef.current = languageCode;
  resetRef.current = recorder.reset;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      captureEpochRef.current += 1;
    };
  }, []);

  const fail = useCallback((message: string) => {
    if (mountedRef.current) setUploadError(message);
    onErrorRef.current?.(message);
  }, []);

  const { status: recorderStatus, clip } = recorder;

  useEffect(() => {
    if (recorderStatus !== 'ready' || !clip) return undefined;
    if (uploadedUrlRef.current === clip.url) return undefined;
    uploadedUrlRef.current = clip.url;

    let cancelled = false;
    const epoch = captureEpochRef.current;
    void (async () => {
      if (mountedRef.current) {
        setTranscribing(true);
        setUploadError(null);
      }
      let text = '';
      let ok = false;
      let serverError: string | null = null;
      try {
        const form = new FormData();
        form.append('audio', clip.blob, `ollie${extensionForAudioMime(clip.mime)}`);
        form.append('durationMs', String(Math.max(0, Math.round(clip.durationMs))));
        if (languageRef.current && languageRef.current !== 'auto') {
          form.append('languageCode', languageRef.current);
        }
        const res = await fetch(API.voice.transcribe, {
          method: 'POST',
          credentials: 'same-origin',
          body: form,
        });
        let body: unknown = null;
        try {
          body = await res.json();
        } catch {
          body = null;
        }
        if (!res.ok && body && typeof body === 'object') {
          const error = (body as { error?: unknown }).error;
          if (error && typeof error === 'object') {
            const message = (error as { message?: unknown }).message;
            if (typeof message === 'string' && message.trim() !== '') {
              serverError = message.trim();
            }
          }
        }
        if (res.ok && body && typeof body === 'object') {
          const candidate = (body as { text?: unknown }).text;
          if (typeof candidate === 'string' && candidate.trim() !== '') {
            text = candidate.trim();
            ok = true;
          }
        }
      } catch {
        ok = false;
      }
      if (cancelled || !mountedRef.current || captureEpochRef.current !== epoch) return;
      if (ok) {
        onTextRef.current(text);
      } else {
        fail(serverError ?? FRIENDLY_VOICE_ERROR);
      }
      // Release the clip (and revoke its object URL) after the upload settles.
      // reset() is cleared only if no upload error was recorded — so keep errors in uploadError.
      if (mountedRef.current) setTranscribing(false);
      resetRef.current();
    })();

    return () => {
      cancelled = true;
    };
  }, [recorderStatus, clip, fail]);

  const clearError = useCallback(() => {
    setUploadError(null);
    recorder.clearError();
  }, [recorder]);

  const start = useCallback(() => {
    captureEpochRef.current += 1;
    setUploadError(null);
    recorder.clearError();
    recorder.start();
  }, [recorder]);

  const stop = useCallback(() => {
    recorder.stop();
  }, [recorder]);

  const cancel = useCallback(() => {
    // Invalidate any in-flight transcript before tearing the recorder down.
    captureEpochRef.current += 1;
    recorder.reset();
    setUploadError(null);
    setTranscribing(false);
  }, [recorder]);

  const status: VoiceCaptureStatus =
    recorderStatus === 'requesting'
      ? 'requesting'
      : recorderStatus === 'recording'
        ? 'recording'
        : transcribing || recorderStatus === 'ready'
          ? 'transcribing'
          : 'idle';

  return {
    status,
    elapsedMs: recorder.elapsedMs,
    error: uploadError ?? recorder.error,
    start,
    stop,
    cancel,
    clearError,
  };
}
