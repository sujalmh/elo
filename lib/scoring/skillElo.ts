// Elo-style skill rating formula (pure; no I/O). Anchor/par 1000, new start 400, K=32, floor 100.
// Proof performance S = clamp(proofScore, 0, 10) / 10.
// Expected E = 1 / (1 + 10^((1000 - R) / 400)); R' = max(100, R + 32 * (S - E)).
// Rated proofs = status 'scored' AND is_bonus !== true (full, Baseline, Rescue capped, Vouched).

export const ELO_BASE_RATING = 1000;
export const ELO_START_RATING = 400;
export const ELO_K_FACTOR = 32;
export const ELO_FLOOR_RATING = 100;
export const ELO_MAX_SCORE = 10;
const ELO_SCALE = 400;

export interface EloChange {
  ratingBefore: number;
  ratingAfter: number;
  delta: number;
  expected: number;
  performance: number;
  kFactor: number;
}

export interface RatedProofLike {
  status: string;
  is_bonus?: boolean | null;
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Expected score of a player rated `rating` against the 1000 anchor/par rating. */
export function expectedEloScore(rating: number, opponentRating: number = ELO_BASE_RATING): number {
  return 1 / (1 + 10 ** ((opponentRating - rating) / ELO_SCALE));
}

/** Performance S in [0, 1] from a proof score 0–10 (Rescue scores are already capped ≤6). */
export function eloPerformance(proofScore: number): number {
  const score = Number.isFinite(proofScore) ? proofScore : 0;
  return clamp(score, 0, ELO_MAX_SCORE) / ELO_MAX_SCORE;
}

/** One rated proof applied to a rating (returns rounded values suitable for storage). */
export function calculateEloChange(
  ratingBefore: number,
  proofScore: number,
  kFactor: number = ELO_K_FACTOR,
  opponentRating: number = ELO_BASE_RATING,
): EloChange {
  const before = clamp(
    Number.isFinite(ratingBefore) ? roundTo(ratingBefore, 2) : ELO_START_RATING,
    ELO_FLOOR_RATING,
    Number.MAX_SAFE_INTEGER,
  );
  const expectedRaw = expectedEloScore(before, opponentRating);
  const performanceRaw = eloPerformance(proofScore);
  const rawAfter = before + kFactor * (performanceRaw - expectedRaw);
  const after = Math.max(ELO_FLOOR_RATING, roundTo(rawAfter, 2));
  return {
    ratingBefore: before,
    ratingAfter: after,
    delta: roundTo(after - before, 2),
    expected: roundTo(expectedRaw, 4),
    performance: roundTo(performanceRaw, 4),
    kFactor: roundTo(kFactor, 2),
  };
}

/** Rated = scored AND not Bonus (includes Baseline, full ranked and capped Rescue; Vouch-scored too). */
export function isRatedProof(proof: RatedProofLike): boolean {
  return proof.status === 'scored' && proof.is_bonus !== true;
}
