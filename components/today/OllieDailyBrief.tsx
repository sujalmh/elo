'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  API,
  EVENT_LABEL,
  type OllieBriefResponse,
  type TodayState,
} from '@/lib/contracts';
import { Owl } from '@/components/brand/Owl';
import styles from './OllieDailyBrief.module.css';

function fallbackBrief(displayName: string, today: TodayState, skillName: string | null): string {
  const firstName = displayName.trim().split(/\s+/)[0] || 'there';
  const streak = today.streak?.current ?? 0;
  const event = EVENT_LABEL[today.event] ?? 'Practice';
  const skill = skillName?.trim() ? ` Today: ${skillName.trim()}.` : '';
  const streakLine = streak > 0 ? ` ${streak}-day streak.` : ' Fresh start today.';
  const stateLine =
    today.cta === 'rest'
      ? ' Rest day — rest well, or log bonus practice.'
      : today.proof?.proofScore != null
        ? ` Today's proof is in — ${today.proof.proofScore.toFixed(1)}/10.`
        : ' Ready — log practice and tell me about it.';
  return `Hi ${firstName}. Season ${today.seasonNo}, day ${today.seasonDay} — ${event}.${skill}${streakLine}${stateLine}`;
}

export interface OllieDailyBriefProps {
  displayName: string;
  today: TodayState;
  skillName: string | null;
  preview?: boolean;
}

/**
 * Ollie's spoken daily brief on the web Today screen: GET /api/ollie/brief → native/English
 * text + "Hear Ollie" audio (Bulbul), with a deterministic local line when the endpoint is
 * unavailable. Re-fetches whenever today's state moves (CTA, proof, check-in, streak, skill).
 */
export function OllieDailyBrief({ displayName, today, skillName, preview = false }: OllieDailyBriefProps) {
  const fallback = fallbackBrief(displayName, today, skillName);
  const [brief, setBrief] = useState<{ text: string; alt: string | null; audioUrl: string | null }>(
    preview ? { text: fallback, alt: null, audioUrl: null } : { text: '', alt: null, audioUrl: null },
  );
  const [loading, setLoading] = useState(!preview);
  const [playing, setPlaying] = useState(false);
  const [audioNote, setAudioNote] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const refreshKey = [
    today.cta,
    today.proof?.id ?? '',
    today.proof?.status ?? '',
    today.checkin?.id ?? '',
    today.seasonDay,
    today.streak?.current ?? 0,
    today.skillId ?? '',
    skillName ?? '',
  ].join('|');

  useEffect(() => {
    if (preview) return undefined;
    let cancelled = false;
    setLoading(true);
    setAudioNote(null);
    (async () => {
      try {
        const res = await fetch(API.ollie.brief, {
          credentials: 'same-origin',
          headers: { Accept: 'application/json' },
        });
        const data = (await res.json().catch(() => null)) as Partial<OllieBriefResponse> | null;
        const english = typeof data?.text === 'string' ? data.text.trim() : '';
        const native =
          typeof data?.textNative === 'string' && data.textNative.trim() ? data.textNative.trim() : '';
        if (!cancelled && res.ok && (english || native)) {
          setBrief({
            text: native || english,
            alt: native && english ? english : null,
            audioUrl: typeof data?.audioUrl === 'string' && data.audioUrl ? data.audioUrl : null,
          });
          setLoading(false);
          return;
        }
      } catch {
        // Endpoint unavailable — fall through to the deterministic local line.
      }
      if (cancelled) return;
      setBrief({ text: fallback, alt: null, audioUrl: null });
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [preview, refreshKey, fallback]);

  // Stop any playing clip when the audio URL changes or the screen unmounts.
  useEffect(
    () => () => {
      audioRef.current?.pause();
      audioRef.current = null;
    },
    [brief.audioUrl],
  );

  const togglePlay = useCallback(() => {
    const url = brief.audioUrl;
    if (!url) return;
    if (playing) {
      audioRef.current?.pause();
      audioRef.current = null;
      setPlaying(false);
      return;
    }
    setAudioNote(null);
    try {
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        setPlaying(false);
        audioRef.current = null;
      };
      audio.onerror = () => {
        setPlaying(false);
        audioRef.current = null;
        setAudioNote("Ollie's voice couldn't play just now — his line is above.");
      };
      setPlaying(true);
      void audio.play().catch(() => {
        setPlaying(false);
        audioRef.current = null;
        setAudioNote("Ollie's voice couldn't play just now — his line is above.");
      });
    } catch {
      setPlaying(false);
      setAudioNote("Ollie's voice couldn't play just now — his line is above.");
    }
  }, [brief.audioUrl, playing]);

  const shownText = brief.text || (loading ? 'Ollie is thinking…' : fallback);

  return (
    <section className={styles.card} data-testid="today-ollie-brief" aria-label="Ollie's daily brief">
      <div className={styles.head}>
        <span className={styles.owlWrap} aria-hidden="true">
          <Owl variant="stamp" title="" className={styles.owl} />
        </span>
        <div className={styles.headCopy}>
          <p className={styles.kicker}>Ollie says…</p>
          <p className={styles.sub}>
            {playing
              ? 'Ollie is speaking…'
              : loading
                ? 'Ollie is thinking…'
                : 'Your daily brief · Bulbul voice'}
          </p>
        </div>
        {brief.audioUrl ? (
          <button
            type="button"
            className={styles.hearBtn}
            data-testid="today-ollie-brief-play"
            onClick={togglePlay}
            aria-pressed={playing}
            aria-label={playing ? "Stop Ollie's brief" : "Hear Ollie's brief"}
          >
            <span aria-hidden="true">{playing ? '■' : '▶'}</span>
            <span>{playing ? 'Stop' : 'Hear Ollie'}</span>
          </button>
        ) : null}
      </div>
      <p className={styles.text}>{shownText}</p>
      {brief.alt ? <p className={styles.alt}>{brief.alt}</p> : null}
      {audioNote ? (
        <p className={styles.note} role="status">
          {audioNote}
        </p>
      ) : null}
      {!loading && !preview && !brief.audioUrl ? (
        <p className={styles.note}>Ollie&apos;s voice is unavailable right now — his line is above.</p>
      ) : null}
      <p className={styles.sarvam}>
        Powered by Sarvam — Saaras hears · 105B thinks · Prism scores · Bulbul speaks
      </p>
    </section>
  );
}
