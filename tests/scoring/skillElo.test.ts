import { describe, expect, it } from 'vitest';
import {
  ELO_BASE_RATING,
  ELO_FLOOR_RATING,
  ELO_K_FACTOR,
  ELO_START_RATING,
  calculateEloChange,
  eloPerformance,
  expectedEloScore,
  isRatedProof,
} from '@/lib/scoring/skillElo';

describe('Elo-style skill rating formula', () => {
  it('has locked start/anchor/K/floor constants', () => {
    expect(ELO_START_RATING).toBe(400);
    expect(ELO_BASE_RATING).toBe(1000);
    expect(ELO_K_FACTOR).toBe(32);
    expect(ELO_FLOOR_RATING).toBe(100);
  });

  it('new players start at 400: a perfect first proof rises to 431.02', () => {
    const first = calculateEloChange(ELO_START_RATING, 10);
    expect(first.ratingBefore).toBe(400);
    expect(first.performance).toBe(1);
    expect(first.expected).toBe(0.0307);
    expect(first.ratingAfter).toBe(431.02);
    expect(first.delta).toBe(31.02);

    const zero = calculateEloChange(ELO_START_RATING, 0);
    expect(zero.ratingBefore).toBe(400);
    expect(zero.ratingAfter).toBe(399.02);
    expect(zero.ratingAfter).toBeCloseTo(400 - 32 * expectedEloScore(400), 2);
    expect(zero.delta).toBe(-0.98);

    const rescue = calculateEloChange(ELO_START_RATING, 6);
    expect(rescue.performance).toBe(0.6);
    expect(rescue.ratingAfter).toBe(418.22);
    expect(rescue.delta).toBe(18.22);
  });

  it('uses the 400 starting rating when ratingBefore is not finite', () => {
    expect(calculateEloChange(Number.NaN, 10)).toEqual(calculateEloChange(ELO_START_RATING, 10));
    expect(calculateEloChange(Number.POSITIVE_INFINITY, 10).ratingBefore).toBe(400);
  });

  it('anchor 1000: perfect proof gains 16, zero proof loses 16, half score is neutral', () => {
    const perfect = calculateEloChange(1000, 10);
    expect(perfect.ratingBefore).toBe(1000);
    expect(perfect.expected).toBe(0.5);
    expect(perfect.performance).toBe(1);
    expect(perfect.ratingAfter).toBe(1016);
    expect(perfect.delta).toBe(16);

    const zero = calculateEloChange(1000, 0);
    expect(zero.performance).toBe(0);
    expect(zero.ratingAfter).toBe(984);
    expect(zero.delta).toBe(-16);

    const half = calculateEloChange(1000, 5);
    expect(half.ratingAfter).toBe(1000);
    expect(half.delta).toBe(0);
  });

  it('Rescue proof score is already capped ≤6.0 and maps to S = score/10', () => {
    const rescue = calculateEloChange(1000, 6);
    expect(rescue.performance).toBe(0.6);
    expect(rescue.ratingAfter).toBe(1003.2);
    expect(rescue.delta).toBe(3.2);
    // 6.7 (8.3/10 = 0.83) beats a Rescue 6.0.
    expect(calculateEloChange(1000, 6.7).ratingAfter).toBeGreaterThan(rescue.ratingAfter);
  });

  it('clamps scores to 0–10 and rounds rating/delta to 2 decimals', () => {
    expect(eloPerformance(15)).toBe(1);
    expect(eloPerformance(-4)).toBe(0);
    expect(calculateEloChange(1000, 15)).toEqual(calculateEloChange(1000, 10));
    expect(calculateEloChange(1000, -3)).toEqual(calculateEloChange(1000, 0));

    const change = calculateEloChange(1037.5, 6.7);
    expect(Number.isInteger(Math.round(change.ratingAfter * 100))).toBe(true);
    expect(Math.round(change.ratingAfter * 100) / 100).toBe(change.ratingAfter);
    expect(change.delta).toBeCloseTo(change.ratingAfter - change.ratingBefore, 10);
  });

  it('higher-rated players gain less for the same proof and lose more on a poor one', () => {
    const high = calculateEloChange(1200, 10);
    const low = calculateEloChange(800, 10);
    expect(high.expected).toBeGreaterThan(0.5);
    expect(low.expected).toBeLessThan(0.5);
    expect(high.delta).toBeGreaterThan(0);
    expect(high.delta).toBeLessThan(low.delta);
    expect(high.ratingAfter).toBeGreaterThan(1200);

    expect(calculateEloChange(1200, 0).delta).toBeLessThan(calculateEloChange(800, 0).delta);
  });

  it('never drops below the 100 floor', () => {
    expect(calculateEloChange(100, 0).ratingAfter).toBe(100);
    expect(calculateEloChange(100, 0).delta).toBe(0);
    expect(calculateEloChange(105, 0).ratingAfter).toBeGreaterThanOrEqual(100);
    expect(calculateEloChange(100, 10).ratingAfter).toBeGreaterThan(100);
  });

  it('expected score is 0.5 at the 1000 anchor and matches the 400-point scale', () => {
    expect(expectedEloScore(1000)).toBe(0.5);
    expect(expectedEloScore(400)).toBeCloseTo(1 / (1 + 10 ** 1.5), 10);
    expect(expectedEloScore(1400)).toBeCloseTo(10 / 11, 8);
    expect(expectedEloScore(600)).toBeCloseTo(1 / 11, 8);
  });

  it('rated proofs are scored non-Bonus proofs only', () => {
    expect(isRatedProof({ status: 'scored', is_bonus: false })).toBe(true);
    expect(isRatedProof({ status: 'scored', is_bonus: null })).toBe(true);
    expect(isRatedProof({ status: 'scored', is_bonus: true })).toBe(false);
    expect(isRatedProof({ status: 'needs_witness', is_bonus: false })).toBe(false);
    expect(isRatedProof({ status: 'void', is_bonus: false })).toBe(false);
    expect(isRatedProof({ status: 'rejected', is_bonus: false })).toBe(false);
    expect(isRatedProof({ status: 'failed', is_bonus: false })).toBe(false);
    expect(isRatedProof({ status: 'awaiting_answer', is_bonus: false })).toBe(false);
  });
});
