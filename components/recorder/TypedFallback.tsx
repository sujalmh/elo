'use client';

import { Button } from '@/components/ui/Button';
import { TYPED_PROOF_MIN_WORDS } from '@/lib/contracts';
import styles from './Recorder.module.css';

/** Count words the same way the submit validation does. */
export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export interface TypedFallbackProps {
  value: string;
  onChange: (text: string) => void;
  onSubmit: () => void;
  onBack: () => void;
  /** Preview mode: never simulate upload; the send CTA becomes a plain note. */
  preview?: boolean;
  submitting?: boolean;
  error?: string | null;
}

/**
 * Typed proof fallback — cream ruled paper, ink text, live word count.
 * Used when the mic is blocked, unavailable, or by choice ("Type instead").
 */
export function TypedFallback({
  value,
  onChange,
  onSubmit,
  onBack,
  preview = false,
  submitting = false,
  error = null,
}: TypedFallbackProps) {
  const words = countWords(value);
  const enoughWords = words >= TYPED_PROOF_MIN_WORDS;

  return (
    <section className={styles.typedSection} aria-label="Type your proof">
      <label className={styles.typedLabel} htmlFor="typed-proof">
        Type your proof
      </label>
      <textarea
        id="typed-proof"
        className={styles.typedArea}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={8}
        spellCheck
        autoCapitalize="sentences"
        aria-describedby="typed-proof-help typed-proof-count"
        autoFocus
      />
      <div className={styles.typedMeta}>
        <span id="typed-proof-help" className={styles.typedHelp}>
          At least {TYPED_PROOF_MIN_WORDS} words.
        </span>
        <span
          id="typed-proof-count"
          className={styles.typedCount}
          aria-live="polite"
        >
          {words} / {TYPED_PROOF_MIN_WORDS} words
        </span>
      </div>

      {error ? (
        <p className={styles.errorStrip} role="alert">
          {error}
        </p>
      ) : null}

      <div className={styles.typedActions}>
        {preview ? (
          <p className={styles.previewNote}>
            Preview mode. Sending to Ollie turns on when sign-in is connected.
          </p>
        ) : (
          <Button
            variant="primary"
            size="lg"
            full
            onClick={onSubmit}
            disabled={!enoughWords || submitting}
          >
            {submitting ? 'Sending to Ollie…' : 'Use typed proof'}
          </Button>
        )}
        <Button
          variant="underline"
          className={styles.linkOnField}
          onClick={onBack}
          disabled={submitting}
        >
          Back to recording
        </Button>
      </div>
    </section>
  );
}
