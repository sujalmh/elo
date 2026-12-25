'use client';

import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useVoiceCapture } from './useVoiceCapture';
import { formatClock } from './useClipRecorder';
import styles from './OllieChat.module.css';

function MicIcon() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0" />
      <path d="M12 17.5V21" />
      <path d="M8.5 21h7" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="5" y="5" width="14" height="14" rx="3" fill="currentColor" />
    </svg>
  );
}

export interface OllieComposerIds {
  input: string;
  send: string;
  mic: string;
}

export interface OllieComposerProps {
  /** Send a user message (typed or transcribed). */
  onSend: (text: string) => void;
  /** True while Ollie is thinking — disables Send and quick sends. */
  sending: boolean;
  languageCode?: string;
  ids: OllieComposerIds;
  placeholder?: string;
  inputAriaLabel?: string;
  /** Auto-focus the textarea (sheet open). */
  autoFocus?: boolean;
  voiceUnavailableMessage?: string;
  /** Dev preview: keep the mic button visible but never call the STT API. */
  voiceDisabled?: boolean;
  /**
   * 'primary' = filled marigold Send (sheet). 'quiet' = paper Send so another
   * filled primary on the page (e.g. onboarding's Start practising) stays unique.
   */
  sendTone?: 'primary' | 'quiet';
}

/**
 * Shared composer: textarea + Send + Mic. Voice runs MediaRecorder (auto-stop
 * at 20s) → `/api/voice/transcribe` → text placed in the box and auto-sent.
 * Any voice failure shows a friendly inline line and keeps the composer usable.
 */
export function OllieComposer({
  onSend,
  sending,
  languageCode = 'en-IN',
  ids,
  placeholder = 'Type a message…',
  inputAriaLabel = 'Message Ollie',
  autoFocus = false,
  voiceUnavailableMessage,
  voiceDisabled = false,
  sendTone = 'primary',
}: OllieComposerProps) {
  const [value, setValue] = useState('');
  const [localVoiceError, setLocalVoiceError] = useState<string | null>(null);
  const statusId = useId();
  const errorId = useId();

  const voice = useVoiceCapture({
    languageCode,
    unavailableMessage: voiceUnavailableMessage,
    onText: (text) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      setValue(trimmed);
      onSend(trimmed);
      setValue('');
    },
  });

  const canSend = value.trim().length > 0 && !sending && voice.status !== 'recording' && voice.status !== 'requesting';
  const recording = voice.status === 'recording';
  const micBusy = voice.status === 'requesting' || voice.status === 'transcribing';

  const submit = () => {
    const text = value.trim();
    if (!text || sending) return;
    setValue('');
    onSend(text);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const handleMic = () => {
    if (voiceDisabled) {
      setLocalVoiceError(voiceUnavailableMessage ?? "Voice input isn't ready yet. Type below instead.");
      return;
    }
    if (voice.status === 'idle') {
      voice.start();
      return;
    }
    if (voice.status === 'recording') {
      voice.stop();
    }
  };

  const shownVoiceError = localVoiceError ?? voice.error;

  let micLabel = 'Voice input';
  if (voice.status === 'requesting') micLabel = 'Opening microphone';
  else if (voice.status === 'recording') micLabel = 'Stop recording';
  else if (voice.status === 'transcribing') micLabel = 'Transcribing your voice';

  let voiceStatusText = '';
  if (voice.status === 'requesting') voiceStatusText = 'Opening the microphone…';
  else if (recording) voiceStatusText = `Listening… ${formatClock(voice.elapsedMs)}`;
  else if (voice.status === 'transcribing') voiceStatusText = 'Turning your voice into text…';

  return (
    <form className={styles.composer} onSubmit={handleSubmit} noValidate>
      <div className={styles.voiceStatus} aria-live="polite" id={statusId}>
        {recording ? <span className={styles.recDot} aria-hidden="true" /> : null}
        {voiceStatusText ? <span>{voiceStatusText}</span> : null}
      </div>

      {shownVoiceError ? (
        <p className={styles.voiceError} role="alert" id={errorId}>
          {shownVoiceError}
        </p>
      ) : null}

      <div className={styles.composerRow}>
        <textarea
          className={styles.input}
          data-testid={ids.input}
          value={value}
          onChange={(event) => {
            setValue(event.target.value.slice(0, 500));
            if (localVoiceError) setLocalVoiceError(null);
            if (voice.error) voice.clearError();
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={inputAriaLabel}
          rows={1}
          maxLength={500}
          autoFocus={autoFocus}
          aria-describedby={shownVoiceError ? errorId : undefined}
        />

        <button
          type="button"
          className={styles.micBtn}
          data-testid={ids.mic}
          data-recording={recording ? 'true' : 'false'}
          aria-label={micLabel}
          aria-pressed={recording}
          title={micLabel}
          onClick={handleMic}
          disabled={voiceDisabled ? false : micBusy || sending}
        >
          {recording ? <StopIcon /> : <MicIcon />}
        </button>

        <button
          type="submit"
          className={`${styles.sendBtn} ${sendTone === 'quiet' ? styles.sendBtnQuiet : ''}`}
          data-testid={ids.send}
          disabled={!canSend}
        >
          Send
        </button>
      </div>
    </form>
  );
}
