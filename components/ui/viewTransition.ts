/** Lightweight View Transition helper for shared-element navigation where supported. */

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Run a navigation update through the browser View Transition API when available
 * (same-document crossfade + shared view-transition-name morphs). Falls back to a
 * plain synchronous call when unsupported or when reduced motion is requested.
 */
export function runViewTransition(update: () => void): void {
  if (
    typeof document === 'undefined' ||
    prefersReducedMotion() ||
    typeof document.startViewTransition !== 'function'
  ) {
    update();
    return;
  }
  try {
    const transition = document.startViewTransition(() => {
      update();
    });
    transition.finished.catch(() => undefined);
  } catch {
    update();
  }
}
