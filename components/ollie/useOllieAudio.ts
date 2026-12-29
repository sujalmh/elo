'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export const OLLIE_MUTED_KEY = 'elo-ollie-muted';

export interface OllieAudioProgress {
  position: number;
  duration: number;
  progress: number;
}

export interface OllieAudioApi {
  /** True when Ollie's voice is muted (persisted in localStorage). */
  muted: boolean;
  /** Flip mute; muting stops any audio that is currently playing. */
  toggleMute: () => void;
  /** Play a URL; respects mute unless `force` is true (explicit Play button). */
  play: (url: string | null | undefined, opts?: { force?: boolean }) => void;
  /** Stop any playing audio. */
  stop: () => void;
  /** URL currently playing, or null. */
  playingUrl: string | null;
  /** Playback head in seconds while speaking (0 otherwise). */
  position: number;
  /** Clip duration in seconds (0 until known). */
  duration: number;
  /** Clamped playback progress 0..1 while speaking (0 otherwise). */
  progress: number;
}

const EMPTY_PROGRESS: OllieAudioProgress = { position: 0, duration: 0, progress: 0 };
const PROGRESS_TICK_MS = 100;

/**
 * Shared Ollie audio player: one `new Audio(url)` at a time, mute persisted
 * under `elo-ollie-muted` ('1' = muted, default unmuted). Autoplay rejections
 * and missing URLs fail silently so text is always enough. Exposes a 10 Hz
 * playback clock for karaoke reply highlighting.
 */
export function useOllieAudio(): OllieAudioApi {
  const [muted, setMuted] = useState(false);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const [clock, setClock] = useState<OllieAudioProgress>(EMPTY_PROGRESS);
  const mutedRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const clockTimerRef = useRef<number | null>(null);

  // Read the persisted mute once on mount (keeps SSR markup stable).
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(OLLIE_MUTED_KEY);
      const next = stored === '1';
      mutedRef.current = next;
      setMuted(next);
    } catch {
      // Storage unavailable (private mode), stay unmuted.
    }
  }, []);

  const clearClock = useCallback(() => {
    if (clockTimerRef.current !== null) {
      window.clearInterval(clockTimerRef.current);
      clockTimerRef.current = null;
    }
  }, []);

  const stop = useCallback(() => {
    clearClock();
    const current = audioRef.current;
    audioRef.current = null;
    if (current) {
      try {
        current.pause();
        current.removeAttribute('src');
        current.load();
      } catch {
        // Ignore teardown errors from the media element.
      }
    }
    setPlayingUrl(null);
    setClock(EMPTY_PROGRESS);
  }, [clearClock]);

  const play = useCallback(
    (url: string | null | undefined, opts?: { force?: boolean }) => {
      if (!url) return;
      if (!opts?.force && mutedRef.current) return;
      stop();
      try {
        const audio = new Audio(url);
        audioRef.current = audio;
        setClock(EMPTY_PROGRESS);
        const clear = () => {
          if (audioRef.current === audio) {
            clearClock();
            audioRef.current = null;
            setPlayingUrl(null);
            setClock(EMPTY_PROGRESS);
          }
        };
        audio.onended = clear;
        audio.onerror = clear;
        setPlayingUrl(url);
        void audio.play().then(
          () => {
            if (audioRef.current !== audio) return;
            clearClock();
            clockTimerRef.current = window.setInterval(() => {
              if (audioRef.current !== audio) return;
              const duration =
                Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
              const position = Number.isFinite(audio.currentTime)
                ? Math.max(0, audio.currentTime)
                : 0;
              const progress = duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;
              setClock({ position, duration, progress });
            }, PROGRESS_TICK_MS);
          },
          () => clear(),
        );
      } catch {
        setPlayingUrl(null);
        setClock(EMPTY_PROGRESS);
      }
    },
    [clearClock, stop],
  );

  const toggleMute = useCallback(() => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    try {
      window.localStorage.setItem(OLLIE_MUTED_KEY, next ? '1' : '0');
    } catch {
      // Ignore storage errors.
    }
    if (next) stop();
  }, [stop]);

  useEffect(() => stop, [stop]);

  return {
    muted,
    toggleMute,
    play,
    stop,
    playingUrl,
    position: clock.position,
    duration: clock.duration,
    progress: clock.progress,
  };
}
