'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

const MIME_CANDIDATES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'] as const;

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const candidate of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      // try the next candidate
    }
  }
  return '';
}

export type ClipStatus = 'idle' | 'requesting' | 'recording' | 'ready';

export interface RecordedClip {
  blob: Blob;
  mime: string;
  durationMs: number;
  /** Object URL for preview playback; revoked by the hook on reset/unmount. */
  url: string;
}

export interface UseClipRecorderOptions {
  /** Auto-stop after this many seconds (default 20). */
  maxSeconds?: number;
  /** Friendly message shown when the mic or MediaRecorder is unavailable. */
  unavailableMessage?: string;
  /** Friendly message shown when microphone permission is denied. */
  deniedMessage?: string;
}

export interface ClipRecorderApi {
  status: ClipStatus;
  elapsedMs: number;
  clip: RecordedClip | null;
  error: string | null;
  start: () => void;
  stop: () => void;
  /** Discard the recording/clip and return to idle. */
  reset: () => void;
  clearError: () => void;
}

const DEFAULT_UNAVAILABLE = "Voice input isn't ready yet. Type below instead.";
const DEFAULT_DENIED = "I couldn't reach your microphone. Check permission or type below instead.";

/**
 * One-shot microphone clip recorder (≤20s by default) with live elapsed time.
 * Releases every track on stop, cancel, reset and unmount; revokes the object
 * URL of the recorded clip. getUserMedia is only called on an explicit start().
 */
export function useClipRecorder(options: UseClipRecorderOptions = {}): ClipRecorderApi {
  const maxSeconds = options.maxSeconds ?? 20;
  const unavailableMessage = options.unavailableMessage ?? DEFAULT_UNAVAILABLE;
  const deniedMessage = options.deniedMessage ?? DEFAULT_DENIED;

  const [status, setStatus] = useState<ClipStatus>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [clip, setClip] = useState<RecordedClip | null>(null);
  const [error, setError] = useState<string | null>(null);

  const statusRef = useRef<ClipStatus>('idle');
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const tickRef = useRef<number | null>(null);
  const autoStopRef = useRef<number | null>(null);
  const startAtRef = useRef(0);
  const cancelRef = useRef(false);
  const mountedRef = useRef(true);
  const clipUrlRef = useRef<string | null>(null);
  const maxSecondsRef = useRef(maxSeconds);

  useEffect(() => {
    maxSecondsRef.current = maxSeconds;
  }, [maxSeconds]);

  const setStatusSafe = useCallback((next: ClipStatus) => {
    statusRef.current = next;
    if (mountedRef.current) setStatus(next);
  }, []);

  const releaseStream = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore track teardown errors
        }
      }
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (tickRef.current !== null) {
      window.clearInterval(tickRef.current);
      tickRef.current = null;
    }
    if (autoStopRef.current !== null) {
      window.clearTimeout(autoStopRef.current);
      autoStopRef.current = null;
    }
  }, []);

  const revokeClipUrl = useCallback(() => {
    const url = clipUrlRef.current;
    clipUrlRef.current = null;
    if (url) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
  }, []);

  const stop = useCallback(() => {
    if (statusRef.current !== 'recording') return;
    clearTimers();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        releaseStream();
        setStatusSafe('idle');
      }
    }
  }, [clearTimers, releaseStream, setStatusSafe]);

  const reset = useCallback(() => {
    cancelRef.current = true;
    clearTimers();
    releaseStream();
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder) {
      // Detach handlers first so a late `onstop` from this discarded take can
      // never publish a clip after the next take has started.
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // ignore
        }
      }
    }
    chunksRef.current = [];
    revokeClipUrl();
    if (mountedRef.current) {
      setClip(null);
      setElapsedMs(0);
      setError(null);
    }
    setStatusSafe('idle');
  }, [clearTimers, releaseStream, revokeClipUrl, setStatusSafe]);

  const start = useCallback(() => {
    if (statusRef.current === 'requesting' || statusRef.current === 'recording') return;

    // Fresh start: drop any previous clip.
    revokeClipUrl();
    if (mountedRef.current) {
      setClip(null);
      setElapsedMs(0);
      setError(null);
    }
    cancelRef.current = false;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setError(unavailableMessage);
      setStatusSafe('idle');
      return;
    }

    setStatusSafe('requesting');
    void (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (err) {
        if (!mountedRef.current) return;
        const name = err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name) : '';
        setError(name === 'NotAllowedError' || name === 'SecurityError' ? deniedMessage : unavailableMessage);
        setStatusSafe('idle');
        return;
      }
      if (cancelRef.current || !mountedRef.current) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            // ignore
          }
        }
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      let recorder: MediaRecorder;
      try {
        const mime = pickMime();
        recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      } catch {
        try {
          recorder = new MediaRecorder(stream);
        } catch {
          releaseStream();
          setError(unavailableMessage);
          setStatusSafe('idle');
          return;
        }
      }
      recorderRef.current = recorder;

      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        clearTimers();
        releaseStream();
        recorderRef.current = null;
        if (mountedRef.current) setError(unavailableMessage);
        setStatusSafe('idle');
      };
      recorder.onstop = () => {
        clearTimers();
        releaseStream();
        recorderRef.current = null;
        const durationMs = Math.max(0, Math.round(performance.now() - startAtRef.current));
        const chunks = chunksRef.current;
        chunksRef.current = [];
        if (cancelRef.current || !mountedRef.current) return;
        const mime = recorder.mimeType || 'audio/webm';
        const blob = new Blob(chunks, { type: mime });
        const url = URL.createObjectURL(blob);
        clipUrlRef.current = url;
        setClip({ blob, mime, durationMs, url });
        setElapsedMs(Math.min(durationMs, maxSecondsRef.current * 1000));
        setStatusSafe('ready');
      };

      try {
        recorder.start();
      } catch {
        releaseStream();
        recorderRef.current = null;
        setError(unavailableMessage);
        setStatusSafe('idle');
        return;
      }

      startAtRef.current = performance.now();
      setStatusSafe('recording');
      setElapsedMs(0);
      const limitMs = maxSecondsRef.current * 1000;
      tickRef.current = window.setInterval(() => {
        const elapsed = performance.now() - startAtRef.current;
        if (mountedRef.current) setElapsedMs(Math.min(limitMs, Math.max(0, elapsed)));
      }, 150);
      autoStopRef.current = window.setTimeout(() => {
        stop();
      }, limitMs);
    })();
  }, [clearTimers, deniedMessage, releaseStream, revokeClipUrl, setStatusSafe, stop, unavailableMessage]);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelRef.current = true;
      clearTimers();
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        recorder.onerror = null;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {
            // ignore
          }
        }
      }
      releaseStream();
      revokeClipUrl();
    };
  }, [clearTimers, releaseStream, revokeClipUrl]);

  return { status, elapsedMs, clip, error, start, stop, reset, clearError };
}

/** Format milliseconds as m:ss for recording timers. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds < 10 ? '0' : ''}${seconds}`;
}
