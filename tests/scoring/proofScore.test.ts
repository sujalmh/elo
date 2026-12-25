import { describe, expect, it } from 'vitest';
import { RESCUE_CAP, RESCUE_SCORES, VALID_SCORES, type Tier } from '@/lib/domain/types';
import {
  applyRescueCap,
  consistencyCredit,
  deriveCheckinMode,
  fullThreshold,
  proofScore,
  round1,
  scoreForMode,
  showUpTile,
} from '@/lib/scoring/proofScore';

const SUM_TO_SCORE: Record<number, number> = {
  0: 0,
  1: 1.7,
  2: 3.3,
  3: 5.0,
  4: 6.7,
  5: 8.3,
  6: 10.0,
};

describe('proofScore', () => {
  it('all 27 check combinations map to the seven valid scores only', () => {
    const seen = new Set<number>();
    for (const evidence of [0, 1, 2] as Tier[]) {
      for (const explain of [0, 1, 2] as Tier[]) {
        for (const struggle of [0, 1, 2] as Tier[]) {
          const score = proofScore(evidence, explain, struggle);
          expect(score).toBe(SUM_TO_SCORE[evidence + explain + struggle]);
          expect(VALID_SCORES).toContain(score);
          expect(round1(10 * (evidence + explain + struggle) / 6)).toBe(score);
          seen.add(score);
        }
      }
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([...VALID_SCORES]);
  });
});

describe('Rescue cap', () => {
  it('caps only scores above 6.0 and leaves valid Rescue scores in the valid set', () => {
    expect(RESCUE_CAP).toBe(6.0);
    for (const raw of VALID_SCORES) {
      const capped = applyRescueCap(raw);
      if (raw > 6.0) expect(capped).toBe(6.0);
      else expect(capped).toBe(raw);
      expect(RESCUE_SCORES).toContain(capped);
    }
  });

  it('scoreForMode applies the cap to Rescue only', () => {
    expect(scoreForMode([2, 2, 1], 'full')).toBe(8.3);
    expect(scoreForMode([2, 2, 1], 'rescue')).toBe(6.0);
    expect(scoreForMode([2, 2, 2], 'rescue')).toBe(6.0);
    expect(scoreForMode([2, 2, 2], 'full')).toBe(10.0);
    expect(scoreForMode([2, 2, 2], 'bonus')).toBe(10.0);
    expect(scoreForMode([2, 1, 0], 'rescue')).toBe(5.0);
    expect(scoreForMode([2, 1, 1], 'rescue')).toBe(6.0);
    expect(scoreForMode([0, 0, 0], 'rescue')).toBe(0);
  });
});

describe('fullThreshold', () => {
  it('max(2, ceil(0.5 × target)): 5→3, 20→10, 60→30', () => {
    expect(fullThreshold(5)).toBe(3);
    expect(fullThreshold(20)).toBe(10);
    expect(fullThreshold(60)).toBe(30);
    expect(fullThreshold(10)).toBe(5);
    expect(fullThreshold(120)).toBe(60);
    expect(fullThreshold(7)).toBe(4);
    expect(fullThreshold(4)).toBe(2);
    expect(fullThreshold(1)).toBe(2);
  });
});

describe('deriveCheckinMode', () => {
  it('auto-converts minutes below the full threshold to Rescue', () => {
    expect(deriveCheckinMode({ minutes: 9, targetMinutes: 20 })).toBe('rescue');
    expect(deriveCheckinMode({ minutes: 10, targetMinutes: 20 })).toBe('full');
    expect(deriveCheckinMode({ minutes: 30, targetMinutes: 20 })).toBe('full');
    expect(deriveCheckinMode({ minutes: 2, targetMinutes: 5 })).toBe('rescue');
    expect(deriveCheckinMode({ minutes: 3, targetMinutes: 5 })).toBe('full');
  });

  it('explicit Rescue is allowed regardless of minutes', () => {
    expect(deriveCheckinMode({ minutes: 25, targetMinutes: 20, rescueRequested: true })).toBe(
      'rescue',
    );
    expect(deriveCheckinMode({ minutes: 30, targetMinutes: 20, rescueRequested: true })).toBe(
      'rescue',
    );
    expect(deriveCheckinMode({ minutes: 30, targetMinutes: 20, rescueRequested: false })).toBe(
      'full',
    );
  });
});

describe('showUpTile', () => {
  it('full proof: 2 at/above target, 1 from threshold up to target, 0 below threshold', () => {
    expect(showUpTile('full', 20, 20)).toBe(2);
    expect(showUpTile('full', 25, 20)).toBe(2);
    expect(showUpTile('full', 19, 20)).toBe(1);
    expect(showUpTile('full', 10, 20)).toBe(1);
    expect(showUpTile('full', 9, 20)).toBe(0);
  });

  it('any Rescue is 1; Bonus maps to 0 (shown as bonus only on the receipt)', () => {
    expect(showUpTile('rescue', 2, 20)).toBe(1);
    expect(showUpTile('rescue', 40, 20)).toBe(1);
    expect(showUpTile('bonus', 40, 20)).toBe(0);
  });
});

describe('consistencyCredit', () => {
  it('full proof with minutes ≥ threshold: min(1, minutes / target)', () => {
    expect(consistencyCredit('full', 30, 30)).toBe(1);
    expect(consistencyCredit('full', 45, 30)).toBe(1);
    expect(consistencyCredit('full', 20, 30)).toBeCloseTo(2 / 3, 12);
    expect(consistencyCredit('full', 15, 30)).toBe(0.5);
    expect(consistencyCredit('full', 14, 30)).toBe(0);
  });

  it('3 full-target + 2 half-target days = 0.80; Rescue 0.5; Bonus 0', () => {
    const credits = [30, 30, 30, 15, 15].map((minutes) => consistencyCredit('full', minutes, 30));
    expect(credits).toEqual([1, 1, 1, 0.5, 0.5]);
    expect(credits.reduce((a, b) => a + b, 0) / credits.length).toBe(0.8);
    expect(consistencyCredit('rescue', 15, 30)).toBe(0.5);
    expect(consistencyCredit('bonus', 30, 30)).toBe(0);
  });
});
