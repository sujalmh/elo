'use client';

import { useEffect, useRef, useState } from 'react';
import { Owl } from '@/components/brand/Owl';
import { SkillGlyph } from '@/components/skills/SkillGlyph';
import { fallbackSkillLook, skillTheme } from '@/components/skills/skillTheme';
import { KaraokeText } from './KaraokeText';
import type { OllieAudioApi } from './useOllieAudio';
import type { ThreadMessage } from './useOllieThread';
import styles from './OllieChat.module.css';

function SpeakerIcon({ muted = false }: { muted?: boolean }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M4 9.5h3.5L12 5.5v13L7.5 14.5H4z" fill="currentColor" stroke="currentColor" />
      {muted ? (
        <path d="M16 9.5l4.5 5M20.5 9.5l-4.5 5" />
      ) : (
        <>
          <path d="M15.5 9a4.2 4.2 0 0 1 0 6" />
          <path d="M18 6.6a7.6 7.6 0 0 1 0 10.8" />
        </>
      )}
    </svg>
  );
}

export function MuteToggle({
  muted,
  onToggle,
  testId,
  className,
}: {
  muted: boolean;
  onToggle: () => void;
  testId?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className ?? styles.muteBtn}
      data-testid={testId}
      aria-pressed={muted}
      aria-label={muted ? "Unmute Ollie's voice" : "Mute Ollie's voice"}
      title={muted ? "Unmute Ollie's voice" : "Mute Ollie's voice"}
      onClick={onToggle}
    >
      <SpeakerIcon muted={muted} />
      <span className={styles.muteLabel}>{muted ? 'Sound off' : 'Sound on'}</span>
    </button>
  );
}

export interface OllieThreadProps {
  /** Client-side greeting shown as Ollie's first bubble. */
  greeting: string;
  messages: ThreadMessage[];
  suggestions: string[];
  sending: boolean;
  onSuggestion: (text: string) => void;
  audio: OllieAudioApi;
  /** Optional context line shown as a quick-reply chip until the user speaks. */
  intro?: string | null;
  suggestionTestId?: string;
  introTestId?: string;
  /** Render its own scroll container (sheet) instead of letting the page scroll. */
  scrollable?: boolean;
  /** Optional label for the polite live region summarising status. */
  statusId?: string;
  /** Show painted skill glyphs on suggestion chips that name a known skill. */
  suggestionGlyphs?: boolean;
}

/**
 * Shared Ollie conversation thread: greeting, user/assistant bubbles, reply
 * audio Play/Replay, "Ollie is thinking…" and quick-reply suggestions.
 */
export function OllieThread({
  greeting,
  messages,
  suggestions,
  sending,
  onSuggestion,
  audio,
  intro,
  suggestionTestId,
  introTestId,
  scrollable = false,
  statusId,
  suggestionGlyphs = false,
}: OllieThreadProps) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const [played, setPlayed] = useState<Record<string, boolean>>({});

  const hasUserMessage = messages.some((m) => m.role === 'user');
  const showIntroChip = Boolean(intro && !hasUserMessage);
  const chips: Array<{ text: string; intro: boolean }> = [];
  if (showIntroChip && intro) chips.push({ text: intro, intro: true });
  for (const text of suggestions) {
    if (chips.some((c) => c.text.toLowerCase() === text.toLowerCase())) continue;
    chips.push({ text, intro: false });
  }

  useEffect(() => {
    const container = scrollRef.current;
    if (scrollable && container) {
      container.scrollTop = container.scrollHeight;
      return;
    }
    // Don't yank the page on first paint when there is nothing to scroll to.
    if (messages.length === 0 && !sending) return;
    if (endRef.current) {
      try {
        endRef.current.scrollIntoView({ block: 'nearest' });
      } catch {
        // Older browsers: ignore.
      }
    }
  }, [messages, sending, scrollable]);

  const toggleAudio = (url: string) => {
    if (audio.playingUrl === url) {
      audio.stop();
      return;
    }
    setPlayed((prev) => (prev[url] ? prev : { ...prev, [url]: true }));
    audio.play(url, { force: true });
  };

  const content = (
    <div className={styles.thread}>
      <div className={`${styles.row} ${styles.rowAssistant}`}>
        <span className={styles.owlMark} aria-hidden="true">
          <Owl variant="stamp" title="" className={styles.miniOwl} />
        </span>
        <div className={`${styles.bubble} ${styles.bubbleAssistant}`}>
          <p className={styles.bubbleText}>
            <KaraokeText text={greeting} active={false} progress={0} />
          </p>
        </div>
      </div>

      {messages.map((message, index) => {
        const isUser = message.role === 'user';
        const url = !isUser && message.audioUrl ? message.audioUrl : null;
        const playing = Boolean(url && audio.playingUrl === url);
        const speakingHere = playing && !audio.muted;
        return (
          <div
            key={`${message.role}-${index}`}
            className={`${styles.row} ${isUser ? styles.rowUser : styles.rowAssistant}`}
          >
            {!isUser ? (
              <span className={styles.owlMark} aria-hidden="true">
                <Owl variant="stamp" title="" className={styles.miniOwl} />
              </span>
            ) : null}
            <div className={`${styles.bubble} ${isUser ? styles.bubbleUser : styles.bubbleAssistant}`}>
              <p className={styles.bubbleText}>
                <KaraokeText
                  text={message.content}
                  active={!isUser && speakingHere}
                  progress={!isUser && speakingHere ? audio.progress : 0}
                />
              </p>
              {url ? (
                <div className={styles.audioRow}>
                  <button
                    type="button"
                    className={styles.audioBtn}
                    data-playing={playing ? 'true' : 'false'}
                    onClick={() => toggleAudio(url)}
                    aria-label={
                      playing ? "Stop Ollie's voice" : played[url] ? "Replay Ollie's voice" : "Play Ollie's voice"
                    }
                  >
                    <SpeakerIcon muted={playing} />
                    <span>{playing ? 'Stop' : played[url] ? 'Replay' : 'Play'}</span>
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        );
      })}

      {sending ? (
        <div className={`${styles.row} ${styles.rowAssistant}`}>
          <span className={styles.owlMark} aria-hidden="true">
            <Owl variant="stamp" title="" className={styles.miniOwl} />
          </span>
          <div className={styles.typing}>
            <span className={styles.dots} aria-hidden="true">
              <span className={styles.dot} />
              <span className={styles.dot} />
              <span className={styles.dot} />
            </span>
            <span>Ollie is thinking…</span>
          </div>
        </div>
      ) : null}

      {chips.length > 0 ? (
        <div className={styles.suggestions}>
          {chips.map((chip) => {
            const look = suggestionGlyphs && !chip.intro ? fallbackSkillLook(chip.text) : null;
            const showGlyph = Boolean(look && look.icon !== 'custom');
            return (
              <button
                key={`${chip.intro ? 'intro' : 'sug'}-${chip.text}`}
                type="button"
                className={`${styles.suggestionBtn} ${chip.intro ? styles.suggestionIntro : ''}`}
                data-testid={chip.intro ? introTestId : suggestionTestId}
                disabled={sending}
                onClick={() => onSuggestion(chip.text)}
              >
                {showGlyph && look ? (
                  <span
                    className={styles.suggestionGlyph}
                    style={{ background: skillTheme(look.themeKey).soft }}
                    aria-hidden="true"
                  >
                    <SkillGlyph icon={look.icon} />
                  </span>
                ) : null}
                <span>{chip.text}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <div ref={endRef} aria-hidden="true" />
    </div>
  );

  return (
    <>
      <div className="sr-only" aria-live="polite" aria-atomic="true" id={statusId}>
        {sending ? 'Ollie is thinking…' : ''}
      </div>
      {scrollable ? (
        <div ref={scrollRef} className={styles.threadScroll}>
          {content}
        </div>
      ) : (
        content
      )}
    </>
  );
}
