import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';

/**
 * App-wide playback for Ollie's Bulbul voice (Ollie 105B / chat replies, the daily brief,
 * the recorder prompt and the receipt take). One player keeps playback mutually exclusive
 * and lets every screen know when Ollie is speaking.
 */
interface OllieVoiceValue {
  /** Play a signed Bulbul MP3 URL (replaces whatever Ollie was saying). */
  play: (url: string | null | undefined) => void;
  stop: () => void;
  /** True while any Ollie clip is playing. */
  speaking: boolean;
  /** URL currently loaded (or last requested), so screens can toggle play/stop. */
  currentUrl: string | null;
}

/** High-frequency playback clock, kept separate so only karaoke text re-renders every tick. */
interface OllieVoiceProgressValue {
  /** Playback head in seconds while speaking (0 otherwise). */
  position: number;
  /** Clip duration in seconds (0 until known). */
  duration: number;
  /** Clamped playback progress 0..1 while speaking (0 otherwise). */
  progress: number;
}

const OllieVoiceContext = createContext<OllieVoiceValue>({
  play: () => undefined,
  stop: () => undefined,
  speaking: false,
  currentUrl: null,
});

const OllieVoiceProgressContext = createContext<OllieVoiceProgressValue>({
  position: 0,
  duration: 0,
  progress: 0,
});

export function OllieVoiceProvider({ children }: { children: React.ReactNode }) {
  /* 100ms status updates give the karaoke word highlight a smooth, low-overhead clock. */
  const player = useAudioPlayer(null, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const [currentUrl, setCurrentUrl] = useState<string | null>(null);

  // Ollie should be audible even when the iPhone ringer switch is on silent.
  useEffect(() => {
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
  }, []);

  const play = useCallback(
    (url: string | null | undefined) => {
      const next = (url ?? '').trim();
      if (!next) return;
      try {
        player.replace({ uri: next });
        player.play();
        setCurrentUrl(next);
      } catch {
        // Playback failures stay silent; the text is always on screen.
      }
    },
    [player],
  );

  const stop = useCallback(() => {
    try {
      player.pause();
    } catch {
      // already stopped
    }
  }, [player]);

  const speaking = Boolean(status.playing);
  const value = useMemo<OllieVoiceValue>(
    () => ({ play, stop, speaking, currentUrl }),
    [play, stop, speaking, currentUrl],
  );

  const rawDuration = Number(status.duration) || 0;
  const rawPosition = Number(status.currentTime) || 0;
  const duration = rawDuration > 0 ? rawDuration : 0;
  const position = speaking ? Math.max(0, rawPosition) : 0;
  const progress = speaking && duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0;
  const progressValue = useMemo<OllieVoiceProgressValue>(
    () => ({ position, duration, progress }),
    [position, duration, progress],
  );

  return (
    <OllieVoiceContext.Provider value={value}>
      <OllieVoiceProgressContext.Provider value={progressValue}>
        {children}
      </OllieVoiceProgressContext.Provider>
    </OllieVoiceContext.Provider>
  );
}

export function useOllieVoice(): OllieVoiceValue {
  return useContext(OllieVoiceContext);
}

/** Subscribe only to the playback clock (used by KaraokeText). */
export function useOllieVoiceProgress(): OllieVoiceProgressValue {
  return useContext(OllieVoiceProgressContext);
}
