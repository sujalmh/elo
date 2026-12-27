import { useCallback, useEffect, useRef, useState } from 'react';
import { getOllieBrief, speakOllie } from '@/api/endpoints';
import type { OllieLang } from '@/api/contracts';
import { hasPlayedBrief, markBriefPlayed } from '@/lib/ollieBriefStore';
import { useOllieVoice } from '@/state/ollieVoice';

export interface OllieBriefState {
  /** Line shown beside Ollie: native-script brief when present, else English (or the local fallback). */
  text: string;
  /** English line when `text` is the native-script version (null otherwise) — handy as a subtitle. */
  textAlt: string | null;
  /** Bulbul MP3 for the line (null when TTS is unavailable — text still shows). */
  audioUrl: string | null;
  /** True until the brief (or fallback) for this day is ready. */
  loading: boolean;
  /** True when the server brief was unavailable and the deterministic local line is used. */
  fallback: boolean;
  /** True while THIS brief is the clip Ollie is currently speaking. */
  speaking: boolean;
  /** Replay (or stop) Ollie's daily brief. */
  play: () => void;
}

interface LoadedBrief {
  dayKey: string;
  text: string;
  textNative: string | null;
  audioUrl: string | null;
  fallback: boolean;
}

/**
 * Ollie's spoken daily brief for Today.
 * - GET /api/ollie/brief returns { text (English), textNative? (ollieLang script), audioUrl, languageCode, date };
 *   the spoken line is `textNative ?? text`.
 * - When the endpoint is unavailable (older backend / offline) it falls back to a deterministic local
 *   line voiced via POST /api/ollie/speak.
 * - Auto-plays once per Proof Day (persisted); replay stays available. Re-fetches whenever
 *   `refreshKey` changes (proof logged, plan changed, check-in state moved) while keeping the day's
 *   once-per-day auto-play guarantee.
 */
export function useOllieBrief({
  dayKey,
  refreshKey = '',
  fallbackText,
  languageCode,
}: {
  dayKey: string;
  /** Any string that changes when the day's state changes (cta, proof, streak…). */
  refreshKey?: string;
  fallbackText: string;
  languageCode?: OllieLang;
}): OllieBriefState {
  const voice = useOllieVoice();
  const [brief, setBrief] = useState<LoadedBrief | null>(null);
  const seqRef = useRef(0);
  const autoRef = useRef<string | null>(null);
  const fallbackRef = useRef(fallbackText);
  const langRef = useRef<OllieLang | undefined>(languageCode);

  // Keep the latest fallback copy / language in refs without touching them during render.
  useEffect(() => {
    fallbackRef.current = fallbackText;
  }, [fallbackText]);
  useEffect(() => {
    langRef.current = languageCode;
  }, [languageCode]);

  useEffect(() => {
    if (!dayKey) return undefined;
    const seq = seqRef.current + 1;
    seqRef.current = seq;
    (async () => {
      try {
        const res = await getOllieBrief();
        if (seqRef.current !== seq) return;
        const text = typeof res?.text === 'string' ? res.text.trim() : '';
        const textNative = typeof res?.textNative === 'string' && res.textNative.trim() ? res.textNative.trim() : null;
        if (text || textNative) {
          setBrief({
            dayKey,
            text,
            textNative,
            audioUrl: typeof res.audioUrl === 'string' && res.audioUrl ? res.audioUrl : null,
            fallback: false,
          });
          return;
        }
      } catch {
        // Endpoint not live yet / offline: use the deterministic fallback line below.
      }
      if (seqRef.current !== seq) return;
      let audioUrl: string | null = null;
      try {
        const spoken = await speakOllie(fallbackRef.current, langRef.current);
        if (seqRef.current !== seq) return;
        audioUrl = spoken?.audioUrl ?? null;
      } catch {
        audioUrl = null;
      }
      if (seqRef.current !== seq) return;
      setBrief({ dayKey, text: fallbackRef.current, textNative: null, audioUrl, fallback: true });
    })();
    return undefined;
  }, [dayKey, refreshKey]);

  // Auto-play once per Proof Day (best-effort; replay stays available).
  useEffect(() => {
    if (!brief || brief.dayKey !== dayKey || !brief.audioUrl) return undefined;
    if (autoRef.current === dayKey) return undefined;
    autoRef.current = dayKey;
    let cancelled = false;
    const url = brief.audioUrl;
    (async () => {
      const played = await hasPlayedBrief(dayKey);
      if (cancelled || played) return;
      voice.play(url);
      void markBriefPlayed(dayKey);
    })();
    return () => {
      cancelled = true;
    };
  }, [brief, dayKey, voice]);

  const current = brief && brief.dayKey === dayKey ? brief : null;
  const loading = !current;
  const shown = current ? current.textNative ?? current.text : fallbackText;
  const textAlt = current && current.textNative && current.text ? current.text : null;
  const audioUrl = current?.audioUrl ?? null;
  const speaking = Boolean(audioUrl && voice.currentUrl === audioUrl && voice.speaking);

  const play = useCallback(() => {
    if (!audioUrl) return;
    if (speaking) voice.stop();
    else voice.play(audioUrl);
  }, [audioUrl, speaking, voice]);

  return {
    text: shown,
    textAlt,
    audioUrl,
    loading,
    fallback: current?.fallback ?? false,
    speaking,
    play,
  };
}
