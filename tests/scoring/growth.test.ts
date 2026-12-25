import { describe, expect, it } from 'vitest';
import type { ProofMode, ProofStatus } from '@/lib/domain/types';
import { deriveGrowthTiles, growthTileFor, type GrowthProofInput } from '@/lib/scoring/growth';

function proof(
  id: string,
  proofDate: string,
  score: number,
  options: { mode?: ProofMode; status?: ProofStatus; sequence?: number } = {},
): GrowthProofInput {
  return {
    id,
    proofDate,
    score,
    mode: options.mode ?? 'full',
    status: options.status ?? 'scored',
    sequence: options.sequence,
  };
}

const D = ['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'];

describe('Growth tile derivation', () => {
  it('Baseline → tile 1; You Day-5 reference = mean previous 3 after Baseline = 6.13 → tile 2', () => {
    const proofs = [
      proof('p1', D[0], 5.0),
      proof('p2', D[1], 6.7),
      proof('p3', D[2], 6.7),
      proof('p4', D[3], 5.0),
      proof('p5', D[4], 8.3),
    ];
    const tiles = deriveGrowthTiles(proofs);
    expect(tiles.map((t) => t.proofId)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
    expect(tiles[0]).toEqual({ proofId: 'p1', growthTile: 1, reference: null });
    expect(tiles[1].growthTile).toBe(2); // 6.7 ≥ 5.0 + 1.0
    expect(tiles[1].reference).toBe(5.0);
    expect(tiles[2].growthTile).toBe(1); // 6.7 vs 6.7
    expect(tiles[2].reference).toBe(6.7);
    expect(tiles[3].growthTile).toBe(0); // 5.0 ≤ 6.7 − 1.0
    expect(tiles[4].growthTile).toBe(2); // 8.3 ≥ 6.1333 + 1.0
    expect(tiles[4].reference).toBeCloseTo((6.7 + 6.7 + 5.0) / 3, 12);
  });

  it('references only the previous up to 3 scored proofs after Baseline', () => {
    const proofs = [
      proof('p1', D[0], 5.0),
      proof('p2', D[1], 10.0),
      proof('p3', D[2], 0),
      proof('p4', D[3], 0),
      proof('p5', D[4], 0),
      proof('p6', '2026-12-30', 3.3),
    ];
    const tiles = deriveGrowthTiles(proofs);
    expect(tiles[1].reference).toBe(5.0); // first ranked proof: Baseline
    expect(tiles[4].reference).toBeCloseTo((10 + 0 + 0) / 3, 12);
    // Before p6: after-Baseline history [10, 0, 0, 0] → last 3 only = 0.
    expect(tiles[5].reference).toBe(0);
    expect(tiles[5].growthTile).toBe(2); // 3.3 ≥ 0 + 1.0 (all 4 would give ref 2.5 → tile 1)
  });

  it('tile boundaries: ≥ ref + 1.0 → 2, ≤ ref − 1.0 → 0, otherwise 1', () => {
    expect(growthTileFor(7.0, 6.0)).toBe(2); // exactly +1.0
    expect(growthTileFor(6.999, 6.0)).toBe(1);
    expect(growthTileFor(5.0, 6.0)).toBe(0); // exactly −1.0
    expect(growthTileFor(5.001, 6.0)).toBe(1);
    expect(growthTileFor(6.0, 6.0)).toBe(1);
    // With the valid score set:
    expect(growthTileFor(6.7, 5.0)).toBe(2);
    expect(growthTileFor(5.0, 6.7)).toBe(0);
    expect(growthTileFor(6.7, 6.7)).toBe(1);
  });

  it('Rescue proofs use their capped score in references and tiles', () => {
    const proofs = [
      proof('p1', D[0], 5.0),
      proof('p2', D[1], 10.0, { mode: 'rescue' }), // capped to 6.0
      proof('p3', D[2], 6.7),
    ];
    const tiles = deriveGrowthTiles(proofs);
    expect(tiles[1]).toEqual({ proofId: 'p2', growthTile: 2, reference: 5.0 }); // 6.0 ≥ 6.0
    // p3 reference is the capped 6.0, not raw 10.0.
    expect(tiles[2].reference).toBe(6.0);
    expect(tiles[2].growthTile).toBe(1); // 6.7 vs 6.0
  });

  it('Rescues before any Baseline are not ranked: tile 1 with no reference', () => {
    const beforeBaseline = deriveGrowthTiles([
      proof('r1', D[0], 10.0, { mode: 'rescue' }),
      proof('p1', D[1], 5.0),
      proof('p2', D[2], 8.3),
    ]);
    expect(beforeBaseline).toEqual([
      { proofId: 'r1', growthTile: 1, reference: null },
      { proofId: 'p1', growthTile: 1, reference: null },
      { proofId: 'p2', growthTile: 2, reference: 5.0 },
    ]);

    const onlyRescues = deriveGrowthTiles([
      proof('r1', D[0], 6.0, { mode: 'rescue' }),
      proof('r2', D[1], 5.0, { mode: 'rescue' }),
    ]);
    expect(onlyRescues.map((t) => t.growthTile)).toEqual([1, 1]);
    expect(onlyRescues.map((t) => t.reference)).toEqual([null, null]);
  });

  it('excludes Bonus, needs_witness, void and other non-scored proofs; sorts chronologically', () => {
    const proofs = [
      proof('p3', D[2], 8.3),
      proof('p1', D[0], 5.0),
      proof('bonus', D[1], 10.0, { mode: 'bonus' }), // never affects references
      proof('pending', D[1], 10.0, { status: 'needs_witness' }),
      proof('void', D[1], 10.0, { status: 'void' }),
      proof('p2', D[1], 6.7),
    ];
    const tiles = deriveGrowthTiles(proofs);
    expect(tiles.map((t) => t.proofId)).toEqual(['p1', 'p2', 'p3']);
    expect(tiles.map((t) => t.growthTile)).toEqual([1, 2, 2]); // p3 ref = 6.7 → 8.3 ≥ 7.7 → 2
  });
});

describe('Growth recompute after a late Vouch changes the Baseline', () => {
  it('including a formerly needs_witness earlier proof as Baseline recomputes every later tile/reference', () => {
    const pending = proof('p0', D[0], 8.3, { status: 'needs_witness' });
    const p1 = proof('p1', D[1], 5.0);
    const p2 = proof('p2', D[2], 8.3);

    // Unvouched: p0 excluded → p1 is Baseline, p2 references 5.0.
    const before = deriveGrowthTiles([pending, p1, p2]);
    expect(before).toEqual([
      { proofId: 'p1', growthTile: 1, reference: null },
      { proofId: 'p2', growthTile: 2, reference: 5.0 },
    ]);

    // Vouched: p0 becomes the Season's first full scored proof → Baseline.
    const after = deriveGrowthTiles([{ ...pending, status: 'scored' }, p1, p2]);
    expect(after).toEqual([
      { proofId: 'p0', growthTile: 1, reference: null },
      { proofId: 'p1', growthTile: 0, reference: 8.3 }, // 5.0 ≤ 8.3 − 1.0
      { proofId: 'p2', growthTile: 2, reference: 5.0 }, // reference now mean([p1]) = 5.0
    ]);
  });

  it('a late Vouch that changes the Baseline score shifts references of later proofs', () => {
    const pending = proof('p0', D[0], 10.0, { status: 'needs_witness' });
    const p1 = proof('p1', D[1], 5.0);
    const p2 = proof('p2', D[2], 6.7);
    const p3 = proof('p3', D[3], 8.3);

    const before = deriveGrowthTiles([pending, p1, p2, p3]);
    // p1 Baseline 5.0; p2 ref 5.0 → tile 2; p3 ref mean(5.0, 6.7) = 5.85 → tile 2.
    expect(before.map((t) => t.growthTile)).toEqual([1, 2, 2]);

    const after = deriveGrowthTiles([{ ...pending, status: 'scored' }, p1, p2, p3]);
    expect(after.map((t) => t.growthTile)).toEqual([1, 0, 2, 2]);
    expect(after[0].reference).toBeNull();
    expect(after[1].reference).toBe(10.0);
    expect(after[2].reference).toBe(5.0); // previous after-Baseline proof p1
    expect(after[3].reference).toBeCloseTo((5.0 + 6.7) / 2, 12);
  });
});
