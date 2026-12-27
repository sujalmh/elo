// Deterministic "Today's 2-min plan" builder (product-spec F2 / Today).
// Pure: one small action from the focus milestone + the latest scored proof's feedback/quote.

import type { HabitPlan, Skill, TwoMinPlan } from '@/lib/contracts';

export interface TwoMinLatestProof {
  feedback?: {
    ollieLine?: string | null;
    perCheck?: { evidence?: string | null; explain?: string | null; struggle?: string | null } | null;
  } | null;
  quote?: string | null;
}

function firstSentence(value: string | null | undefined): string | null {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!text) return null;
  const match = /^(.{1,120}?[.!?])(?:\s|$)/.exec(text);
  return (match ? match[1] : text.slice(0, 120)).trim();
}

/**
 * Same deterministic logic for Today, bootstrap and Skill tab:
 * 2 minutes on the current focus milestone, plus the smallest next step from the
 * latest scored proof (feedback struggle line → Ollie line → verified quote).
 */
export function buildTwoMinPlan(
  skill: Pick<Skill, 'name' | 'focusMilestone'>,
  _plan: Pick<HabitPlan, 'minutesTarget'>,
  latest?: TwoMinLatestProof | null,
): TwoMinPlan {
  const focusMilestone =
    skill.focusMilestone.trim() ||
    `${skill.name.trim() || 'your skill'}: one small step from today's ladder`;
  /* Join focus into a sentence without doubling punctuation ("parts.,"): strip trailing
     sentence punctuation for the action copy only — the returned focusMilestone stays verbatim. */
  const focusInAction = focusMilestone.replace(/[\s.!?…]+$/, '') || focusMilestone;

  const struggle = firstSentence(latest?.feedback?.perCheck?.struggle);
  const ollie = firstSentence(latest?.feedback?.ollieLine);
  const quote = firstSentence(latest?.quote);

  let action: string;
  if (struggle) {
    action = `Spend 2 minutes on ${focusInAction}. Then try one small fix: ${struggle}`;
  } else if (ollie) {
    action = `Spend 2 minutes on ${focusInAction}. ${ollie}`;
  } else if (quote) {
    action = `Spend 2 minutes on ${focusInAction}, then say one line like “${quote}” out loud.`;
  } else {
    action = `Spend 2 minutes on ${focusInAction}, then say one thing you noticed out loud.`;
  }

  return { minutes: 2, action: action.slice(0, 320), focusMilestone };
}
