// Deterministic receipt feedback (no LLM arithmetic, no invented quotes).
// Stored feedback_json from the pipeline is preferred; this is the safe fallback.

import type { CheckKey, EventType, ProofMode, ReceiptFeedback, Tile } from '@/lib/contracts';
import type { CheckValues } from '@/lib/scoring/proofScore';

export interface FallbackFeedbackMeta {
  event: EventType;
  mode: ProofMode;
  skillName: string;
  beforeAfterNote?: string | null;
}

const EVIDENCE_LINES = [
  'Name one concrete thing you practised or noticed next time.',
  'One concrete detail from today’s practice. Add a real example next time.',
  'Concrete example from today’s practice, tied to the task.',
] as const;

const EXPLAIN_LINES = [
  'Answer Ollie’s question with one clear reason next time.',
  'Part of an answer — add the reason or example next time.',
  'Clear answer to Ollie’s question, with a reason in your own words.',
] as const;

const EXPLAIN_REASON_LINES = [
  'Say why it works in one line next time.',
  'You touched on why it works — make the reason clearer next time.',
  'Explained why it works, with a reason or example.',
] as const;

const STRUGGLE_LINES = [
  'Name one thing that still feels tricky next time.',
  'You named a difficulty — add what you tried next.',
  'Specific current limit named, with a next attempt to try.',
] as const;

function lineFor(lines: readonly [string, string, string], value: Tile): string {
  return lines[value] ?? lines[0];
}

/** Deterministic fallback from resolved check values (0–2). Never invents a quote. */
export function fallbackFeedback(
  checks: Partial<Record<CheckKey, { value: Tile }>> | null,
  meta: FallbackFeedbackMeta,
): ReceiptFeedback {
  const evidence: Tile = checks?.evidence?.value ?? 0;
  const explain: Tile = checks?.explain?.value ?? 0;
  const struggle: Tile = checks?.struggle?.value ?? 0;
  const perCheck: Record<CheckKey, string> = {
    evidence: lineFor(EVIDENCE_LINES, evidence),
    explain:
      meta.mode === 'full' && meta.event !== 'from_memory'
        ? lineFor(EXPLAIN_LINES, explain)
        : lineFor(EXPLAIN_REASON_LINES, explain),
    struggle: lineFor(STRUGGLE_LINES, struggle),
  };
  const total = evidence + explain + struggle;
  const skill = meta.skillName.trim() || 'your skill';
  const ollieLine =
    total >= 5
      ? `Strong proof on ${skill}. Keep that detail and prove it again tomorrow!`
      : total >= 3
        ? `A real start on ${skill}. Add one concrete detail tomorrow.`
        : `Thanks for showing up for ${skill}. One small specific detail tomorrow.`;
  return { ollieLine, perCheck, beforeAfterNote: meta.beforeAfterNote ?? null };
}

export interface FeedbackInput extends FallbackFeedbackMeta {
  values: CheckValues;
}

export function buildFeedback(input: FeedbackInput): ReceiptFeedback {
  const [evidence, explain, struggle] = input.values;
  return fallbackFeedback({ evidence: { value: evidence }, explain: { value: explain }, struggle: { value: struggle } }, input);
}

/* ------------------------------------------------------------------ */
/* Scored-proof feedback builder (used by proofs finalisation)          */
/* ------------------------------------------------------------------ */

export interface FeedbackLinesInput {
  event: EventType;
  mode: ProofMode;
  /** Resolved check values: Evidence, Explain, Struggle (0–2). */
  values: readonly [Tile, Tile, Tile];
  /** Checks whose Prism tier was uncertain and set to neutral 1. */
  uncertainChecks?: readonly CheckKey[];
  displayName?: string;
  skillName: string;
  focusMilestone?: string | null;
  quotes?: { evidence: string | null; struggle: string | null };
  /** "Then → Now" line; shown only on Before & After. */
  comparisonNote?: string | null;
}

/**
 * Deterministic receipt feedback built from the resolved checks + mode.
 * Warm plain English, no clinical claims, no invented quotes, same input → same output.
 */
export function buildFeedbackLines(input: FeedbackLinesInput): ReceiptFeedback {
  const [evidence, explain, struggle] = input.values;
  const name = (input.displayName ?? '').trim();
  const skill = input.skillName.trim() || 'your skill';
  const uncertain = new Set(input.uncertainChecks ?? []);
  const withUncertain = (key: CheckKey, line: string): string =>
    uncertain.has(key) ? `${line} Prism wasn't sure on this one, so it stayed neutral.` : line;

  const perCheck: Record<CheckKey, string> = {
    evidence: withUncertain('evidence', lineFor(EVIDENCE_LINES, evidence)),
    explain: withUncertain(
      'explain',
      input.mode === 'full' && input.event !== 'from_memory'
        ? lineFor(EXPLAIN_LINES, explain)
        : lineFor(EXPLAIN_REASON_LINES, explain),
    ),
    struggle: withUncertain('struggle', lineFor(STRUGGLE_LINES, struggle)),
  };

  const total = evidence + explain + struggle;
  const who = name ? `, ${name}` : '';
  let ollieLine: string;
  if (input.mode === 'bonus') {
    ollieLine =
      total >= 5
        ? `Strong bonus proof${who}! That ${skill} detail is worth keeping — do it again on your next rest day.`
        : `Bonus practice logged${who}! A little ${skill} today still counts — name one thing that clicked next time.`;
  } else if (input.mode === 'rescue') {
    ollieLine =
      total >= 4
        ? `Short and honest${who}. Your ${skill} micro-proof counts, capped at 6.0 — add one tricky bit next time.`
        : `Short and honest${who}. That ${skill} micro-proof still counts — name one tricky bit next time.`;
  } else if (total >= 5) {
    ollieLine = `Strong proof${who}! Your ${skill} practice came through with real detail — do it again tomorrow.`;
  } else if (total >= 3) {
    ollieLine = `Solid step${who}. Your ${skill} proof has real detail — add one specific example tomorrow.`;
  } else {
    ollieLine = `Thanks for showing up${who}. Give your ${skill} proof one concrete detail tomorrow.`;
  }

  const note =
    input.event === 'before_after' && typeof input.comparisonNote === 'string' && input.comparisonNote.trim()
      ? input.comparisonNote.trim()
      : null;

  return { ollieLine, perCheck, beforeAfterNote: note };
}
