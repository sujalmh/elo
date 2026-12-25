'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Twenty cream waveform bars, matching the sketch-board Recorder. */
export const WAVE_BAR_COUNT = 20;

/** Preferred MediaRecorder MIME types, best first across Chrome/Safari/Firefox. */
export const MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
] as const;

/**
 * Pick the first supported MediaRecorder MIME type. Returns `''` to let the
 * browser choose its default when `isTypeSupported` is missing, or `null`
 * when MediaRecorder itself is unavailable.
 */
export function pickRecorderMime(): string | null {
  if (typeof MediaRecorder === 'undefined') return null;
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const candidate of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) return candidate;
    } catch {
      /* keep trying the remaining candidates */
    }
  }
  return '';
}

/** Upload file extension from the recorded MIME type. */
export function extensionFromMime(mime: string): string {
  const lower = (mime || '').toLowerCase();
  if (lower.includes('mp4') || lower.includes('m4a') || lower.includes('aac')) return '.m4a';
  if (lower.includes('ogg')) return '.ogg';
  if (lower.includes('wav')) return '.wav';
  return '.webm';
}

export type RecorderStatus =
  | 'idle'
  | 'requesting'
  | 'recording'
  | 'stopping'
  | 'take'
  | 'permission-denied'
  | 'unavailable';

export interface RecordedTake {
  blob: Blob;
  mime: string;
  durationMs: number;
  /** Object URL for playback; revoked by the hook on reset/unmount. */
  url: string;
}

export interface UseRecorderOptions {
  minMs: number;
  maxMs: number;
  /** Called once when a take is finalized (manual stop or auto-stop at max). */
  onTake?: (take: RecordedTake) => void;
}

export interface UseRecorderApi {
  status: RecorderStatus;
  elapsedMs: number;
  levels: number[];
  take: RecordedTake | null;
  /** True once the minimum duration has elapsed while recording. */
  canStop: boolean;
  start: () => void;
  stop: () => void;
  /** Discard the take / cancel recording and return to idle. */
  reset: () => void;
  /** Restore a take from a saved draft (creates a fresh object URL). */
  resumeTake: (blob: Blob, mime: string, durationMs: number) => void;
}

function zeroLevels(): number[] {
  return new Array<number>(WAVE_BAR_COUNT).fill(0);
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as typeof window & { webkitAudioContext?: typeof AudioContext };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * Real microphone recorder: getUserMedia is only requested on an explicit
 * tap; MediaRecorder picks the best supported MIME type; elapsed time comes
 * from performance.now(); an AnalyserNode drives the live waveform. Stops
 * all tracks and closes the AudioContext on stop, reset and unmount.
 */
export function useRecorder({ minMs, maxMs, onTake }: UseRecorderOptions): UseRecorderApi {
  const [status, setStatusState] = useState<RecorderStatus>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [levels, setLevels] = useState<number[]>(zeroLevels);
  const [take, setTake] = useState<RecordedTake | null>(null);

  const statusRef = useRef<RecorderStatus>('idle');
  const minRef = useRef(minMs);
  const maxRef = useRef(maxMs);
  const onTakeRef = useRef(onTake);
  const mountedRef = useRef(true);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const freqDataRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const rafRef = useRef<number | null>(null);
  const startTimeRef = useRef<number | null>(null);
  const stopAtRef = useRef<number | null>(null);
  const stoppingRef = useRef(false);
  const finalizedRef = useRef(false);
  const chosenMimeRef = useRef<string>('audio/webm');
  const takeRef = useRef<RecordedTake | null>(null);

  useEffect(() => {
    minRef.current = minMs;
  }, [minMs]);

  useEffect(() => {
    maxRef.current = maxMs;
  }, [maxMs]);

  useEffect(() => {
    onTakeRef.current = onTake;
  }, [onTake]);

  const setStatus = useCallback((next: RecorderStatus) => {
    statusRef.current = next;
    if (mountedRef.current) setStatusState(next);
  }, []);

  /** Stop mic tracks, tear down the analyser/callback handlers and the rAF loop. */
  const releaseMedia = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        /* already stopped */
      }
    }
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const track of stream.getTracks()) {
        try {
          track.stop();
        } catch {
          /* ignore */
        }
      }
    }
    const ctx = audioCtxRef.current;
    audioCtxRef.current = null;
    analyserRef.current = null;
    freqDataRef.current = null;
    if (ctx) {
      try {
        void ctx.close().catch(() => {});
      } catch {
        /* ignore */
      }
    }
    startTimeRef.current = null;
    stopAtRef.current = null;
    stoppingRef.current = false;
  }, []);

  const finalize = useCallback(
    (mimeFallback: string) => {
      if (finalizedRef.current) return;
      finalizedRef.current = true;
      const startedAt = startTimeRef.current;
      const stoppedAt = stopAtRef.current ?? performance.now();
      const durationMs =
        startedAt !== null
          ? Math.max(0, Math.min(stoppedAt - startedAt, maxRef.current))
          : 0;
      const recorderMime = recorderRef.current?.mimeType;
      const type = recorderMime || chosenMimeRef.current || mimeFallback || 'audio/webm';
      const chunks = chunksRef.current;
      chunksRef.current = [];

      releaseMedia();

      if (!mountedRef.current) return;

      if (chunks.length === 0) {
        setLevels(zeroLevels());
        setElapsedMs(0);
        setStatus('idle');
        return;
      }

      const blob = new Blob(chunks, { type });
      if (blob.size === 0) {
        setLevels(zeroLevels());
        setElapsedMs(0);
        setStatus('idle');
        return;
      }

      if (takeRef.current) {
        try {
          URL.revokeObjectURL(takeRef.current.url);
        } catch {
          /* ignore */
        }
      }
      const url = URL.createObjectURL(blob);
      const nextTake: RecordedTake = {
        blob,
        mime: type,
        durationMs: Math.max(0, Math.round(durationMs)),
        url,
      };
      takeRef.current = nextTake;
      setTake(nextTake);
      setElapsedMs(nextTake.durationMs);
      setLevels(zeroLevels());
      setStatus('take');
      onTakeRef.current?.(nextTake);
    },
    [releaseMedia, setStatus],
  );

  const stopInternal = useCallback(() => {
    if (statusRef.current !== 'recording' || stoppingRef.current) return;
    stoppingRef.current = true;
    const now = performance.now();
    stopAtRef.current = now;
    const startedAt = startTimeRef.current;
    if (startedAt !== null) {
      setElapsedMs(Math.min(Math.max(0, now - startedAt), maxRef.current));
    }
    setStatus('stopping');
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        finalize(chosenMimeRef.current);
      }
    } else {
      finalize(chosenMimeRef.current);
    }
  }, [finalize, setStatus]);

  const stop = useCallback(() => {
    if (statusRef.current !== 'recording') return;
    const startedAt = startTimeRef.current;
    const elapsed = startedAt !== null ? performance.now() - startedAt : 0;
    // Cannot stop before the minimum duration; auto-stop handles the max.
    if (elapsed < minRef.current) return;
    stopInternal();
  }, [stopInternal]);

  const start = useCallback(() => {
    if (statusRef.current === 'recording' || statusRef.current === 'requesting') return;
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      setStatus('unavailable');
      return;
    }
    const mime = pickRecorderMime();
    if (mime === null) {
      setStatus('unavailable');
      return;
    }

    // Clear any previous take and take state before asking for the mic.
    if (takeRef.current) {
      try {
        URL.revokeObjectURL(takeRef.current.url);
      } catch {
        /* ignore */
      }
      takeRef.current = null;
    }
    if (mountedRef.current) {
      setTake(null);
      setElapsedMs(0);
      setLevels(zeroLevels());
    }
    finalizedRef.current = false;
    stoppingRef.current = false;
    chunksRef.current = [];
    stopAtRef.current = null;
    startTimeRef.current = null;
    setStatus('requesting');

    void (async () => {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        });
      } catch (error) {
        if (!mountedRef.current) return;
        const name = (error as { name?: string } | null)?.name ?? '';
        if (
          name === 'NotAllowedError' ||
          name === 'SecurityError' ||
          name === 'PermissionDeniedError'
        ) {
          setStatus('permission-denied');
        } else {
          setStatus('unavailable');
        }
        return;
      }

      if (!mountedRef.current) {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            /* ignore */
          }
        }
        return;
      }

      if (typeof MediaRecorder === 'undefined') {
        for (const track of stream.getTracks()) {
          try {
            track.stop();
          } catch {
            /* ignore */
          }
        }
        setStatus('unavailable');
        return;
      }

      streamRef.current = stream;

      // Analyser for live bars — best effort; recording still works if it fails.
      try {
        const AudioCtor = getAudioContextCtor();
        if (AudioCtor) {
          const ctx = new AudioCtor();
          audioCtxRef.current = ctx;
          if (ctx.state === 'suspended') {
            void ctx.resume().catch(() => {});
          }
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          analyser.smoothingTimeConstant = 0.72;
          source.connect(analyser);
          analyserRef.current = analyser;
          freqDataRef.current = new Uint8Array(analyser.frequencyBinCount);
        }
      } catch {
        /* flat bars; recording proceeds */
      }

      let recorder: MediaRecorder;
      try {
        recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      } catch {
        try {
          recorder = new MediaRecorder(stream);
        } catch {
          releaseMedia();
          if (mountedRef.current) setStatus('unavailable');
          return;
        }
      }

      recorderRef.current = recorder;
      chosenMimeRef.current = recorder.mimeType || mime || 'audio/webm';
      recorder.ondataavailable = (event: BlobEvent) => {
        if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onstop = () => {
        finalize(chosenMimeRef.current);
      };
      recorder.onerror = () => {
        if (statusRef.current === 'recording') {
          stopAtRef.current = performance.now();
        }
        if (chunksRef.current.length > 0) {
          finalize(chosenMimeRef.current);
        } else {
          releaseMedia();
          if (mountedRef.current) {
            setLevels(zeroLevels());
            setElapsedMs(0);
            setStatus('idle');
          }
        }
      };

      try {
        recorder.start(250);
      } catch {
        releaseMedia();
        if (mountedRef.current) setStatus('unavailable');
        return;
      }

      startTimeRef.current = performance.now();
      setStatus('recording');

      let lastElapsedBucket = -1;
      let lastLevelsAt = 0;

      const loop = () => {
        if (statusRef.current !== 'recording') return;
        const startedAt = startTimeRef.current;
        if (startedAt === null) return;
        const now = performance.now();
        const rawElapsed = now - startedAt;
        const clamped = Math.min(rawElapsed, maxRef.current);

        const bucket = Math.floor(clamped / 100);
        if (bucket !== lastElapsedBucket) {
          lastElapsedBucket = bucket;
          setElapsedMs(clamped);
        }

        if (now - lastLevelsAt >= 50) {
          lastLevelsAt = now;
          const analyser = analyserRef.current;
          const data = freqDataRef.current;
          if (analyser && data) {
            try {
              analyser.getByteFrequencyData(data);
              const next = new Array<number>(WAVE_BAR_COUNT);
              const usable = Math.max(WAVE_BAR_COUNT, Math.floor(data.length * 0.72));
              for (let i = 0; i < WAVE_BAR_COUNT; i += 1) {
                const from = Math.floor((i / WAVE_BAR_COUNT) * usable);
                const to = Math.max(
                  from + 1,
                  Math.floor(((i + 1) / WAVE_BAR_COUNT) * usable),
                );
                let sum = 0;
                let count = 0;
                for (let j = from; j < to && j < data.length; j += 1) {
                  sum += data[j] ?? 0;
                  count += 1;
                }
                const avg = count > 0 ? sum / count / 255 : 0;
                next[i] = Math.min(1, Math.max(0, Math.pow(avg, 0.75)));
              }
              setLevels(next);
            } catch {
              /* keep the last bars */
            }
          }
        }

        if (rawElapsed >= maxRef.current) {
          stopInternal();
          return;
        }
        rafRef.current = requestAnimationFrame(loop);
      };

      rafRef.current = requestAnimationFrame(loop);
    })();
  }, [releaseMedia, setStatus, stopInternal]);

  const reset = useCallback(() => {
    releaseMedia();
    finalizedRef.current = false;
    stoppingRef.current = false;
    chunksRef.current = [];
    if (takeRef.current) {
      try {
        URL.revokeObjectURL(takeRef.current.url);
      } catch {
        /* ignore */
      }
      takeRef.current = null;
    }
    statusRef.current = 'idle';
    if (mountedRef.current) {
      setTake(null);
      setElapsedMs(0);
      setLevels(zeroLevels());
      setStatusState('idle');
    }
  }, [releaseMedia]);

  const resumeTake = useCallback(
    (blob: Blob, mime: string, durationMs: number) => {
      releaseMedia();
      finalizedRef.current = false;
      stoppingRef.current = false;
      chunksRef.current = [];
      if (takeRef.current) {
        try {
          URL.revokeObjectURL(takeRef.current.url);
        } catch {
          /* ignore */
        }
      }
      const url = URL.createObjectURL(blob);
      const nextTake: RecordedTake = {
        blob,
        mime: mime || 'audio/webm',
        durationMs: Math.max(0, Math.round(durationMs)),
        url,
      };
      takeRef.current = nextTake;
      if (mountedRef.current) {
        setTake(nextTake);
        setElapsedMs(nextTake.durationMs);
        setLevels(zeroLevels());
        setStatus('take');
      } else {
        statusRef.current = 'take';
      }
    },
    [releaseMedia, setStatus],
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      releaseMedia();
      if (takeRef.current) {
        try {
          URL.revokeObjectURL(takeRef.current.url);
        } catch {
          /* ignore */
        }
        takeRef.current = null;
      }
    };
  }, [releaseMedia]);

  const canStop = status === 'recording' && elapsedMs >= minMs;
  // `status` keeps the hook reactive for consumers reading canStop.
  void status;

  return {
    status,
    elapsedMs,
    levels,
    take,
    canStop,
    start,
    stop,
    reset,
    resumeTake,
  };
}
