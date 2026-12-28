/**
 * Pure helpers for optimistically refreshing the "Short on time? 2 minutes" card when a learner
 * saves a new focus, before the follow-up GET /api/skill/overview reconciles with the server.
 */

export interface TwoMinPlanLike {
  minutes: number;
  action: string;
  focusMilestone: string;
}

const NEW_PREFIX = 'Try ';
const NEW_SUFFIX = ' for 2 minutes';
const LEGACY_PREFIXES = ['Spend 2 minutes on ', 'Spend 2 minutes: '] as const;

/** Focus text prepared for a sentence: single-spaced, trailing sentence punctuation removed. */
export function focusForSentence(focus: string | null | undefined): string {
  const clean = String(focus ?? '').replace(/\s+/g, ' ').trim();
  return clean.replace(/[\s.!?\u2026\u0964]+$/u, '') || clean;
}

function cleanPunctuation(action: string): string {
  /* Never double sentence punctuation at the join ("parts.."). */
  return action.replace(/([.!?\u2026\u0964])[.!?\u2026]+/g, '$1').replace(/([.!?\u2026]),/g, '$1');
}

/**
 * Rewrites the two-minute action so it references the newly saved focus instead of the
 * previous one, keeping any proof-derived suffix (struggle / Ollie line / quote).
 * Current format: "Try {focus} for 2 minutes." plus an optional tail.
 * The returned `focusMilestone` is the new focus verbatim (server parity).
 */
export function rebaseTwoMinPlan<T extends TwoMinPlanLike>(
  plan: T,
  oldFocus: string | null | undefined,
  newFocus: string,
): T {
  const newClean = focusForSentence(newFocus);
  const newSafe = newClean || String(newFocus ?? '').trim();
  const oldClean = focusForSentence(oldFocus);
  const action = String(plan.action ?? '');
  let next: string | null = null;

  if (action.startsWith(NEW_PREFIX)) {
    const suffixAt = action.indexOf(NEW_SUFFIX);
    if (suffixAt > NEW_PREFIX.length) {
      const tail = action.slice(suffixAt + NEW_SUFFIX.length);
      next = `${NEW_PREFIX}${newSafe}${NEW_SUFFIX}${tail}`;
    }
  }

  if (next == null) {
    for (const legacy of LEGACY_PREFIXES) {
      if (!action.startsWith(legacy)) continue;
      const rest = action.slice(legacy.length);
      let tail = '';
      if (oldClean && rest.toLowerCase().startsWith(oldClean.toLowerCase())) {
        tail = rest.slice(oldClean.length).replace(/^([.!?\u2026]+)([,;])/, '$2');
      } else {
        const sep = rest.search(/[,.;:]/);
        tail = sep >= 0 ? rest.slice(sep).replace(/^([.!?\u2026]+)([,;])/, '$2') : '.';
      }
      next = `${NEW_PREFIX}${newSafe}${NEW_SUFFIX}${tail}`;
      break;
    }
  }

  if (next == null) {
    if (oldClean && action.includes(oldClean)) {
      next = action.replace(oldClean, newSafe);
    } else {
      next = `${NEW_PREFIX}${newSafe}${NEW_SUFFIX}.`;
    }
  }

  /* Collapse a duplicated period right after the suffix and any legacy double punctuation. */
  next = cleanPunctuation(next).replace(/(2 minutes)\.\.+/g, '$1.');

  return { ...plan, action: next, focusMilestone: newFocus };
}
