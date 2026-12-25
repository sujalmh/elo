'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import styles from './CopyInviteButton.module.css';

export interface CopyInviteButtonProps {
  url: string;
}

/** Tiny client control for the Crew invite: copies the real invite URL to the clipboard. */
export function CopyInviteButton({ url }: CopyInviteButtonProps) {
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function handleCopy() {
    setError(null);
    try {
      if (
        typeof navigator === 'undefined' ||
        !navigator.clipboard ||
        typeof navigator.clipboard.writeText !== 'function'
      ) {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
      setError("Couldn't copy the link. Share the code instead.");
    }
  }

  return (
    <div className={styles.wrap}>
      <div className={styles.row}>
        <Button type="button" variant="secondary" size="md" onClick={handleCopy}>
          Copy invite link
        </Button>
        <span role="status" className={styles.status}>
          {copied ? (
            <>
              <svg
                viewBox="0 0 20 20"
                width="16"
                height="16"
                aria-hidden="true"
                focusable="false"
              >
                <path
                  d="M4 10.5 L8.4 15 L16 5.5"
                  fill="none"
                  stroke="#FFC64B"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>Copied</span>
            </>
          ) : null}
        </span>
      </div>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
