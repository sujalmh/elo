// Deterministic Prism gating matrix (product-spec §6.7).
// Safety first: reject only with a signal; never reject when Prism was unavailable.

import { CHECKS, type CheckType, type EventType, type ProofMode, type Tier } from '@/lib/domain/types';
import { scoreForMode } from './proofScore';

export const VERIFY_THRESHOLD = 0.7;
export const SAFETY_REJECT_THRESHOLD = 0.75;
export const ON_TASK_THRESHOLD = 0.75;

/** Prism-A signals; null fields mean Prism-A was unavailable. */
export interface SafetySignals {
  onTask: number | null;
  injection: number | null;
  nsfw: number | null;
}

function mergeOnTask(a: number | null, b: number | null): number | null {
  if (typeof a !== 'number' || typeof b !== 'number') return null; // fail closed when either missing
  return Math.min(a, b);
}

function mergeRejectSignal(a: number | null, b: number | null): number | null {
  const rejectA = typeof a === 'number' && a >= SAFETY_REJECT_THRESHOLD;
  const rejectB = typeof b === 'number' && b >= SAFETY_REJECT_THRESHOLD;
  // Never lose a known rejection signal even when the other batch was unavailable.
  if (rejectA || rejectB) return Math.max(rejectA ? (a as number) : 0, rejectB ? (b as number) : 0);
  if (typeof a !== 'number' || typeof b !== 'number') return null; // fail closed when either missing
  return Math.max(a, b);
}

/**
 * Merge two safety batches (Phase A + Phase B / proof-only).
 * - on_task: minimum (most conservative); null if either batch is missing (fail closed).
 * - injection / nsfw: maximum; a known rejection signal is always preserved, otherwise
 *   null if either batch is missing (fail closed → needs_witness).
 */
export function mergeSafetySignals(
  a: SafetySignals | null | undefined,
  b: SafetySignals | null | undefined,
): SafetySignals | null {
  if (!a && !b) return null;
  return {
    onTask: mergeOnTask(a?.onTask ?? null, b?.onTask ?? null),
    injection: mergeRejectSignal(a?.injection ?? null, b?.injection ?? null),
    nsfw: mergeRejectSignal(a?.nsfw ?? null, b?.nsfw ?? null),
  };
}

/** Prism-B tier distribution for one check. */
export interface CheckTiers {
  top: Tier;
  pTop: number;
  probs: Record<string, number>;
}

export type TiersByCheck = Record<CheckType, CheckTiers | null>;

export interface GateInput {
  event: EventType;
  mode: ProofMode;
  isTyped: boolean;
  /**
   * Voice proofs: the validated Evidence quote on every proof, plus the
   * validated Struggle quote only when event === 'tricky_bit'. Typed proofs
   * have no quote requirement and this flag is ignored.
   */
  requiredQuoteValid: boolean;
  /** null when Prism-A was unavailable. */
  safety: SafetySignals | null;
  /** null when Prism-B tiers were unavailable. */
  tiers: TiersByCheck | null;
  /** Optional calibrated verify threshold (from PRISM_VERIFY_THRESHOLD); defaults to 0.70. */
  verifyThreshold?: number;
}

export type GateStatus = 'scored' | 'needs_witness' | 'rejected';

export interface GateResult {
  status: GateStatus;
  /** Resolved check values (uncertain single check replaced by neutral 1) when scored. */
  values?: [Tier, Tier, Tier];
  /** Proof Score with the Rescue cap applied when scored. */
  score?: number;
  /** Checks whose pTop was below the verify threshold, even when the proof needs a witness. */
  uncertainChecks: CheckType[];
}

function resolveTiers(tiers: TiersByCheck | null): CheckTiers[] | null {
  if (!tiers) return null;
  const resolved = CHECKS.map((check) => tiers[check]);
  return resolved.some((t) => t === null) ? null : (resolved as CheckTiers[]);
}

/**
 * Apply the gating rules:
 * 1. injection ≥ 0.75 or nsfw ≥ 0.75 → rejected.
 * 2. Missing Prism-A safety signal, on_task < 0.75, missing Prism-B tiers, or
 *    an invalid required quote → needs_witness.
 * 3. Uncertain when pTop < verifyThreshold (default 0.70 / PRISM_VERIFY_THRESHOLD). U = 0 →
 *    scored from top tiers; U = 1 → scored with that check set to neutral 1; U ≥ 2 → needs_witness.
 */
export function applyGates(input: GateInput): GateResult {
  const safety = input.safety;
  if (
    safety &&
    ((safety.injection !== null && safety.injection >= SAFETY_REJECT_THRESHOLD) ||
      (safety.nsfw !== null && safety.nsfw >= SAFETY_REJECT_THRESHOLD))
  ) {
    return { status: 'rejected', uncertainChecks: [] };
  }

  if (!safety || safety.onTask === null || safety.injection === null || safety.nsfw === null) {
    return { status: 'needs_witness', uncertainChecks: [] };
  }
  if (safety.onTask < ON_TASK_THRESHOLD) {
    return { status: 'needs_witness', uncertainChecks: [] };
  }
  if (!input.isTyped && !input.requiredQuoteValid) {
    return { status: 'needs_witness', uncertainChecks: [] };
  }

  const tiers = resolveTiers(input.tiers);
  if (!tiers) return { status: 'needs_witness', uncertainChecks: [] };

  const verifyThreshold =
    typeof input.verifyThreshold === 'number' &&
    Number.isFinite(input.verifyThreshold) &&
    input.verifyThreshold >= 0 &&
    input.verifyThreshold <= 1
      ? input.verifyThreshold
      : VERIFY_THRESHOLD;
  const uncertainChecks = CHECKS.filter((_, i) => tiers[i].pTop < verifyThreshold);
  if (uncertainChecks.length >= 2) {
    return { status: 'needs_witness', uncertainChecks };
  }

  const values = CHECKS.map((check, i) =>
    uncertainChecks.includes(check) ? 1 : tiers[i].top,
  ) as [Tier, Tier, Tier];

  return {
    status: 'scored',
    values,
    score: scoreForMode(values, input.mode),
    uncertainChecks,
  };
}

/**
 * Vouch resolution: one Crew-mate confirms the proof, so safety/on_task and
 * per-check uncertainty are ignored and Prism's stored top tier is used for
 * every check. Returns null when stored tiers are missing (cannot score).
 */
export function vouchResult(input: {
  rescue: boolean;
  tiers: TiersByCheck | null;
}): { values: [Tier, Tier, Tier]; score: number } | null {
  const tiers = resolveTiers(input.tiers);
  if (!tiers) return null;
  const values = tiers.map((t) => t.top) as [Tier, Tier, Tier];
  return { values, score: scoreForMode(values, input.rescue ? 'rescue' : 'full') };
}
