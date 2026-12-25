'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export const OLLIE_MUTED_KEY = 'elo-ollie-muted';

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
}

/**
 * Shared Ollie audio player: one `new Audio(url)` at a time, mute persisted
 * under `elo-ollie-muted` ('1' = muted, default unmuted). Autoplay rejections
 * and missing URLs fail silently so text is always enough.
 */
export function useOllieAudio(): OllieAudioApi {
  const [muted, setMuted] = useState(false);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const mutedRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  // Read the persisted mute once on mount (keeps SSR markup stable).
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(OLLIE_MUTED_KEY);
      const next = stored === '1';
      mutedRef.current = next;
      setMuted(next);
    } catch {
      // Storage unavailable (private mode) — stay unmuted.
    }
  }, []);

  const stop = useCallback(() => {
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
  }, []);

  const play = useCallback(
    (url: string | null | undefined, opts?: { force?: boolean }) => {
      if (!url) return;
      if (!opts?.force && mutedRef.current) return;
      stop();
      try {
        const audio = new Audio(url);
        audioRef.current = audio;
        const clear = () => {
          if (audioRef.current === audio) {
            audioRef.current = null;
            setPlayingUrl(null);
          }
        };
        audio.onended = clear;
        audio.onerror = clear;
        setPlayingUrl(url);
        void audio.play().catch(clear);
      } catch {
        setPlayingUrl(null);
      }
    },
    [stop],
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

  return { muted, toggleMute, play, stop, playingUrl };
}
