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

const OllieVoiceContext = createContext<OllieVoiceValue>({
  play: () => undefined,
  stop: () => undefined,
  speaking: false,
  currentUrl: null,
});

export function OllieVoiceProvider({ children }: { children: React.ReactNode }) {
  const player = useAudioPlayer(null);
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

  const value = useMemo<OllieVoiceValue>(
    () => ({ play, stop, speaking: Boolean(status.playing), currentUrl }),
    [play, stop, status.playing, currentUrl],
  );

  return <OllieVoiceContext.Provider value={value}>{children}</OllieVoiceContext.Provider>;
}

export function useOllieVoice(): OllieVoiceValue {
  return useContext(OllieVoiceContext);
}
