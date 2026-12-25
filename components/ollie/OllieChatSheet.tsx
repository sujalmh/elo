'use client';

import { useEffect, useId, useRef, type MouseEvent as ReactMouseEvent, type SyntheticEvent } from 'react';
import { Owl } from '@/components/brand/Owl';
import { OllieComposer } from './OllieComposer';
import { MuteToggle, OllieThread } from './OllieThread';
import type { OllieAudioApi } from './useOllieAudio';
import type { OllieThreadApi } from './useOllieThread';
import styles from './OllieChatSheet.module.css';
import sharedStyles from './OllieChat.module.css';

export type OllieChatSurface = 'coach' | 'progress';

export const OLLIE_GREETINGS: Record<OllieChatSurface, string> = {
  coach:
    "Hi, I'm Ollie. Want to log some practice, tweak your plan, or add a skill? Tell me in your own words.",
  progress:
    "Want my take? Ask me to read your practice log and I'll tell you what's working and what needs a nudge.",
};

export const OLLIE_INITIAL_SUGGESTIONS: Record<OllieChatSurface, string[]> = {
  coach: ['Log 20 minutes of practice', 'Change my practice days', 'Add a new skill'],
  progress: ["Hear Ollie's take", 'What should I focus on?', 'How did my week go?'],
};

export interface OllieChatSheetProps {
  open: boolean;
  surface: OllieChatSurface;
  intro?: string;
  languageCode?: string;
  thread: OllieThreadApi;
  audio: OllieAudioApi;
  onClose: () => void;
}

const TITLES: Record<OllieChatSurface, string> = {
  coach: 'Ask Ollie',
  progress: "Ollie's take",
};

const SUBTITLES: Record<OllieChatSurface, string> = {
  coach: 'Your practice coach',
  progress: 'Reading your practice log',
};

/**
 * Global Ollie chat sheet: native <dialog> bottom sheet on mobile, centred
 * card ≥600px. Cream paper, Ollie medallion, shared thread + composer.
 */
export function OllieChatSheet({
  open,
  surface,
  intro,
  languageCode,
  thread,
  audio,
  onClose,
}: OllieChatSheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const titleId = useId();

  /* Dialog lifecycle: showModal, scroll lock, heading focus, focus restore. */
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open && !dialog.open) {
      restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      headingRef.current?.focus({ preventScroll: true });
      return () => {
        document.body.style.overflow = previousOverflow;
      };
    }

    if (!open && dialog.open) {
      dialog.close();
      const target = restoreRef.current;
      restoreRef.current = null;
      target?.focus({ preventScroll: true });
    }

    return undefined;
  }, [open]);

  /* Stop any playing audio whenever the sheet closes; also on unmount. */
  useEffect(() => {
    if (!open) audio.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault();
    onClose();
  };

  const handleDialogClick = (event: ReactMouseEvent<HTMLDialogElement>) => {
    if (event.target === dialogRef.current) onClose();
  };

  const requestClose = () => {
    audio.stop();
    onClose();
  };

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      aria-labelledby={titleId}
      aria-modal="true"
      data-testid="ollie-chat-sheet"
      onCancel={handleCancel}
      onClick={handleDialogClick}
    >
      <div className={styles.sheet}>
        <span className={styles.tape} aria-hidden="true" />

        <header className={styles.header}>
          <span className={styles.medallion} aria-hidden="true">
            <Owl variant="stamp" title="" className={styles.medallionOwl} />
          </span>
          <div className={styles.headerText}>
            <h2 ref={headingRef} id={titleId} className={styles.title} tabIndex={-1}>
              {TITLES[surface]}
            </h2>
            <p className={styles.subtitle}>{SUBTITLES[surface]}</p>
          </div>
          <MuteToggle
            muted={audio.muted}
            onToggle={audio.toggleMute}
            testId="ollie-chat-mute"
            className={sharedStyles.muteBtn}
          />
          <button
            type="button"
            className={styles.closeBtn}
            data-testid="ollie-chat-close"
            aria-label="Close chat"
            title="Close chat"
            onClick={requestClose}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.8"
              strokeLinecap="round"
              aria-hidden="true"
              focusable="false"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </header>

        {intro ? (
          <p className={styles.introBanner} role="note">
            {intro}
          </p>
        ) : null}

        <div className={styles.threadArea}>
          <OllieThread
            greeting={OLLIE_GREETINGS[surface]}
            messages={thread.messages}
            suggestions={thread.suggestions}
            sending={thread.sending}
            onSuggestion={(text) => void thread.sendMessage(text)}
            audio={audio}
            intro={intro}
            suggestionTestId="ollie-chat-suggestion"
            introTestId="ollie-chat-suggestion"
            scrollable
          />
        </div>

        <div className={styles.composerWrap}>
          {open ? (
            <OllieComposer
              onSend={(text) => void thread.sendMessage(text)}
              sending={thread.sending}
              languageCode={languageCode ?? 'en-IN'}
              ids={{ input: 'ollie-chat-input', send: 'ollie-chat-send', mic: 'ollie-chat-mic' }}
              placeholder="Ask Ollie anything…"
              inputAriaLabel="Message Ollie"
            />
          ) : null}
        </div>
      </div>
    </dialog>
  );
}
