// Deterministic Proof Score arithmetic: three 0–2 checks → the seven valid scores.

import { RESCUE_CAP, type ProofMode, type Tier, type ValidScore } from '@/lib/domain/types';

export type Tile = 0 | 1 | 2;

/** Evidence, Explain, Struggle. */
export type CheckValues = readonly [Tier, Tier, Tier];

export function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** round1(10 × (Evidence + Explain + Struggle) / 6) → one of the seven valid scores. */
export function proofScore(evidence: Tier, explain: Tier, struggle: Tier): ValidScore {
  return round1((10 * (evidence + explain + struggle)) / 6) as ValidScore;
}

/** Rescue proofs are capped at 6.0; every other mode keeps its score. */
export function applyRescueCap(score: number): number {
  return score > RESCUE_CAP ? RESCUE_CAP : score;
}

/** Proof Score for a resolved set of check values in the given mode. */
export function scoreForMode(values: CheckValues, mode: ProofMode): number {
  const score = proofScore(values[0], values[1], values[2]);
  return mode === 'rescue' ? applyRescueCap(score) : score;
}

/** Minutes below half the daily target (min 2) turn a normal check-in into a Rescue. */
export function fullThreshold(targetMinutes: number): number {
  return Math.max(2, Math.ceil(0.5 * targetMinutes));
}

/**
 * Mode of a check-in on a scheduled day. `rescueRequested` is the explicit
 * “Short on time? Try the 2-minute version” choice; minutes below the full
 * threshold auto-convert to Rescue.
 */
export function deriveCheckinMode(input: {
  minutes: number;
  targetMinutes: number;
  rescueRequested?: boolean;
}): 'full' | 'rescue' {
  if (input.rescueRequested) return 'rescue';
  return input.minutes < fullThreshold(input.targetMinutes) ? 'rescue' : 'full';
}

/**
 * Show Up tile: 2 = full proof with minutes ≥ target; 1 = full proof with
 * threshold ≤ minutes < target, or any Rescue; 0 = none. Bonus practice is
 * shown as 1 “bonus” on the receipt only, so it maps to 0 here.
 */
export function showUpTile(mode: ProofMode, minutes: number, targetMinutes: number): Tile {
  if (mode === 'bonus') return 0;
  if (mode === 'rescue') return 1;
  if (minutes >= targetMinutes) return 2;
  return minutes >= fullThreshold(targetMinutes) ? 1 : 0;
}

/**
 * Consistency credit for one planned day that has ended. Callers only pass
 * scored (or provisionally vouched) proofs; unvouched, missed, void and bonus
 * days earn 0 and must not call this with a proof.
 * - full: minutes ≥ fullThreshold → min(1, minutes / target); otherwise 0
 * - rescue: 0.5
 * - bonus: 0 (excluded from Consistency)
 */
export function consistencyCredit(mode: ProofMode, minutes: number, targetMinutes: number): number {
  if (mode === 'bonus') return 0;
  if (mode === 'rescue') return 0.5;
  if (minutes < fullThreshold(targetMinutes)) return 0;
  return Math.min(1, minutes / targetMinutes);
}
