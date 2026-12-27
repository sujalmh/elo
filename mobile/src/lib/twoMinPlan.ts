/**
 * Pure helpers for optimistically refreshing the "Short on time? 2 minutes" card when a learner
 * saves a new focus, before the follow-up GET /api/skill/overview reconciles with the server.
 */

export interface TwoMinPlanLike {
  minutes: number;
  action: string;
  focusMilestone: string;
}

/** Focus text prepared for a sentence: single-spaced, trailing sentence punctuation removed. */
export function focusForSentence(focus: string | null | undefined): string {
  const clean = String(focus ?? '').replace(/\s+/g, ' ').trim();
  return clean.replace(/[\s.!?…।]+$/u, '') || clean;
}

/**
 * Rewrites the server-built two-minute action so it references the newly saved focus instead of
 * the previous one, keeping any proof-derived suffix (struggle / Ollie line / quote). The returned
 * `focusMilestone` is the new focus verbatim (server parity).
 */
export function rebaseTwoMinPlan<T extends TwoMinPlanLike>(
  plan: T,
  oldFocus: string | null | undefined,
  newFocus: string,
): T {
  const prefix = 'Spend 2 minutes on ';
  const newClean = focusForSentence(newFocus);
  const newSafe = newClean || String(newFocus ?? '').trim();
  const oldClean = focusForSentence(oldFocus);
  let action = plan.action;

  if (oldClean && action.startsWith(`${prefix}${oldClean}`)) {
    let tail = action.slice((prefix + oldClean).length);
    /* A pre-fix server string could be "focus., then": keep the comma separator, drop the stray stop. */
    tail = tail.replace(/^([.!?…]+)([,;])/, '$2');
    action = `${prefix}${newSafe}${tail}`;
  } else if (oldClean && action.includes(oldClean)) {
    action = action.replace(oldClean, newSafe);
  } else if (action.startsWith(prefix)) {
    const rest = action.slice(prefix.length);
    const sep = rest.search(/[,.;:]/);
    const tail = sep >= 0 ? rest.slice(sep) : ', then say one thing you noticed out loud.';
    action = `${prefix}${newSafe}${tail.replace(/^([.!?…]+)([,;])/, '$2')}`;
  } else {
    action = `${prefix}${newSafe}, then say one thing you noticed out loud.`;
  }

  /* Never double sentence punctuation at the join ("parts.."). */
  action = action
    .replace(/([.!?…।])[.!?…]+/g, '$1')
    .replace(/([.!?…]),/g, '$1');

  return { ...plan, action, focusMilestone: newFocus };
}
