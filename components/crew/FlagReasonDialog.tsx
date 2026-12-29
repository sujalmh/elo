'use client';

import { useEffect, useId, useRef } from 'react';
import type { FlagReason } from '@/lib/contracts';
import styles from './FlagReasonDialog.module.css';

const REASONS: Array<{ reason: FlagReason; label: string }> = [
  { reason: 'fake', label: 'Fake' },
  { reason: 'irrelevant', label: 'Irrelevant' },
  { reason: 'unsafe', label: 'Unsafe' },
  { reason: 'other', label: 'Other' },
];

export interface FlagReasonDialogProps {
  open: boolean;
  busy?: boolean;
  onCancel: () => void;
  onPick: (reason: FlagReason) => void;
}

/**
 * Accessible flag confirmation dialog. Flags are for proofs that look fake,
 * off-topic or unsafe; enough flags void a proof. Choosing a reason submits it.
 */
export function FlagReasonDialog({
  open,
  busy = false,
  onCancel,
  onPick,
}: FlagReasonDialogProps) {
  const uid = useId();
  const titleId = `${uid}-flag-title`;
  const firstRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement as HTMLElement | null;
    const frame = window.requestAnimationFrame(() => firstRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('keydown', onKeyDown);
      if (previous && typeof previous.focus === 'function') previous.focus();
    };
  }, [busy, onCancel, open]);

  if (!open) return null;

  return (
    <div
      className={styles.overlay}
      data-testid="crew-flag-dialog"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <h2 id={titleId} className={styles.title}>
          Flag this proof
        </h2>
        <p className={styles.body}>
          Pick the reason that fits best. A Crewmate&apos;s proof is removed once enough Crewmates
          flag it.
        </p>
        <div className={styles.reasons}>
          {REASONS.map(({ reason, label }, index) => (
            <button
              key={reason}
              ref={index === 0 ? firstRef : undefined}
              type="button"
              className={styles.reasonBtn}
              data-reason={reason}
              data-testid={`crew-flag-reason-${reason}`}
              disabled={busy}
              onClick={() => onPick(reason)}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={styles.cancelBtn}
          data-testid="crew-flag-cancel"
          disabled={busy}
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
