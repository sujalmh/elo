'use client';

import { useEffect, type RefObject } from 'react';

/**
 * Native bottom-sheet dialog lifecycle: modal open/close, scroll lock and
 * focus restoration. Mirrors the LogPracticeSheet pattern (read-only).
 */
export function useReadingDialog(
  dialogRef: RefObject<HTMLDialogElement | null>,
  open: boolean,
): void {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;

    if (open && !dialog.open) {
      const restore = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      try {
        if (typeof dialog.showModal === 'function') dialog.showModal();
        else dialog.setAttribute('open', '');
      } catch {
        dialog.setAttribute('open', '');
      }
      const previousOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      const focusTarget = dialog.querySelector<HTMLElement>('[data-autofocus="true"]');
      focusTarget?.focus({ preventScroll: true });
      return () => {
        document.body.style.overflow = previousOverflow;
        restore?.focus({ preventScroll: true });
      };
    }

    if (!open && dialog.open) {
      try {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
      } catch {
        dialog.removeAttribute('open');
      }
    }

    return undefined;
  }, [dialogRef, open]);
}
