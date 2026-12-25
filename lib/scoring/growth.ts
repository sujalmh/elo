// Derived Growth tile (display feedback only, never enters the League).
// Recomputed on read from chronological scored proofs so a late Vouch that
// turns an earlier proof into the Baseline automatically re-references later tiles.

import type { ProofMode, ProofStatus, Tier } from '@/lib/domain/types';
import { applyRescueCap } from './proofScore';

export interface GrowthProofInput {
  id: string;
  proofDate: string;
  /** Creation order within a day; lower comes first. */
  sequence?: number;
  status: ProofStatus;
  mode: ProofMode;
  /** Raw Proof Score as stored on the proof row; Rescue is capped here. */
  score: number;
}

export interface GrowthTileResult {
  proofId: string;
  growthTile: Tier;
  /** Rolling reference compared against (null for the Baseline and pre-Baseline Rescues). */
  reference: number | null;
}

const EPSILON = 1e-9;

function effectiveScore(proof: Pick<GrowthProofInput, 'mode' | 'score'>): number {
  return proof.mode === 'rescue' ? applyRescueCap(proof.score) : proof.score;
}

/** 2 if score ≥ ref + 1.0; 0 if score ≤ ref − 1.0; otherwise 1. */
export function growthTileFor(score: number, reference: number): Tier {
  if (score >= reference + 1 - EPSILON) return 2;
  if (score <= reference - 1 + EPSILON) return 0;
  return 1;
}

/**
 * One result per scored, non-Bonus proof in chronological order.
 * - Baseline (first full scored proof) → tile 1.
 * - Rescues before any Baseline → tile 1, no reference (not ranked).
 * - Every scored proof after Baseline (full or Rescue capped, including
 *   Baseline? no): reference = mean of the previous up to 3 scored proofs
 *   after Baseline, or the Baseline score when there are none.
 * Needs Witness / void / rejected / failed proofs are excluded by status,
 * so vouching one later simply includes it and recomputes everything.
 */
export function deriveGrowthTiles(proofs: readonly GrowthProofInput[]): GrowthTileResult[] {
  const ordered = proofs
    .map((proof, index) => ({ proof, index }))
    .filter(({ proof }) => proof.status === 'scored' && proof.mode !== 'bonus')
    .sort(
      (a, b) =>
        a.proof.proofDate.localeCompare(b.proof.proofDate) ||
        (a.proof.sequence ?? 0) - (b.proof.sequence ?? 0) ||
        a.index - b.index,
    )
    .map(({ proof }) => proof);

  const results: GrowthTileResult[] = [];
  let baselineScore: number | null = null;
  const afterBaseline: number[] = [];

  for (const proof of ordered) {
    const score = effectiveScore(proof);

    if (baselineScore === null) {
      if (proof.mode === 'full') {
        baselineScore = score;
        results.push({ proofId: proof.id, growthTile: 1, reference: null });
      } else {
        results.push({ proofId: proof.id, growthTile: 1, reference: null });
      }
      continue;
    }

    const reference =
      afterBaseline.length === 0
        ? baselineScore
        : afterBaseline.slice(-3).reduce((sum, value) => sum + value, 0) /
          Math.min(3, afterBaseline.length);
    results.push({ proofId: proof.id, growthTile: growthTileFor(score, reference), reference });
    afterBaseline.push(score);
  }

  return results;
}
