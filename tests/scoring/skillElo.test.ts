import { describe, expect, it } from 'vitest';
import {
  ELO_BASE_RATING,
  ELO_FLOOR_RATING,
  ELO_K_FACTOR,
  calculateEloChange,
  eloPerformance,
  expectedEloScore,
  isRatedProof,
} from '@/lib/scoring/skillElo';

describe('Elo-style skill rating formula', () => {
  it('has locked base/K/floor constants', () => {
    expect(ELO_BASE_RATING).toBe(1000);
    expect(ELO_K_FACTOR).toBe(32);
    expect(ELO_FLOOR_RATING).toBe(100);
  });

  it('base 1000: perfect proof gains 16, zero proof loses 16, half score is neutral', () => {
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

  it('expected score is 0.5 at equal rating and matches the 400-point scale', () => {
    expect(expectedEloScore(1000)).toBe(0.5);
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
