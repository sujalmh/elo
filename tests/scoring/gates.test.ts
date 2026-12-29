import { describe, expect, it } from 'vitest';
import type { EventType, Tier } from '@/lib/domain/types';
import {
  ON_TASK_THRESHOLD,
  SAFETY_REJECT_THRESHOLD,
  VERIFY_THRESHOLD,
  applyGates,
  mergeSafetySignals,
  vouchResult,
  type GateInput,
  type GateResult,
  type TiersByCheck,
} from '@/lib/scoring/gates';

const tick = (top: Tier, pTop = 0.9) => ({ top, pTop, probs: { [`${top}`]: pTop } });

function tiersOf(
  tops: [Tier, Tier, Tier],
  pTops: [number, number, number] = [0.9, 0.9, 0.9],
): TiersByCheck {
  return {
    evidence: tick(tops[0], pTops[0]),
    explain: tick(tops[1], pTops[1]),
    struggle: tick(tops[2], pTops[2]),
  };
}

const SAFE = { onTask: 0.95, injection: 0.05, nsfw: 0.05 };

function gate(overrides: Partial<GateInput> = {}): GateResult {
  return applyGates({
    event: 'teach_it',
    mode: 'full',
    isTyped: false,
    requiredQuoteValid: true,
    safety: SAFE,
    tiers: tiersOf([2, 2, 1]),
    ...overrides,
  });
}

describe('Prism gating matrix', () => {
  it('thresholds match the locked seam values', () => {
    expect(VERIFY_THRESHOLD).toBe(0.7);
    expect(SAFETY_REJECT_THRESHOLD).toBe(0.75);
    expect(ON_TASK_THRESHOLD).toBe(0.75);
  });

  it('U = 0: scored from Prism top tiers (pTop ≥ 0.70 verified)', () => {
    const result = gate({ tiers: tiersOf([2, 2, 1], [0.7, 0.9, 0.7001]) });
    expect(result.status).toBe('scored');
    expect(result.values).toEqual([2, 2, 1]);
    expect(result.score).toBe(8.3);
    expect(result.uncertainChecks).toEqual([]);
  });

  it('U = 1: scored with the uncertain check set to neutral 1 and flagged', () => {
    const result = gate({ tiers: tiersOf([2, 2, 1], [0.9, 0.6999, 0.9]) });
    expect(result.status).toBe('scored');
    expect(result.values).toEqual([2, 1, 1]);
    expect(result.score).toBe(6.7); // 10 × 4 / 6
    expect(result.uncertainChecks).toEqual(['explain']);
  });

  it('U = 1 in a Rescue keeps the Rescue cap', () => {
    const result = gate({
      mode: 'rescue',
      tiers: tiersOf([2, 2, 2], [0.9, 0.9, 0.5]),
    });
    expect(result.status).toBe('scored');
    expect(result.values).toEqual([2, 2, 1]);
    expect(result.score).toBe(6.0); // raw 8.3 capped
  });

  it('U ≥ 2: needs_witness (no values, no score) and lists the uncertain checks', () => {
    const two = gate({ tiers: tiersOf([2, 2, 1], [0.5, 0.9, 0.6]) });
    expect(two.status).toBe('needs_witness');
    expect(two.values).toBeUndefined();
    expect(two.score).toBeUndefined();
    expect(two.uncertainChecks).toEqual(['evidence', 'struggle']);

    const three = gate({ tiers: tiersOf([2, 2, 1], [0.1, 0.2, 0.3]) });
    expect(three.status).toBe('needs_witness');
    expect(three.uncertainChecks).toEqual(['evidence', 'explain', 'struggle']);
  });

  it('invalid/missing required quote on a voice proof → needs_witness even with U = 0', () => {
    const result = gate({ requiredQuoteValid: false, tiers: tiersOf([2, 2, 2]) });
    expect(result.status).toBe('needs_witness');
    expect(result.values).toBeUndefined();
    expect(result.score).toBeUndefined();
  });

  it('U = 1 plus quote failure never takes the neutral-1 path', () => {
    const result = gate({
      requiredQuoteValid: false,
      tiers: tiersOf([2, 2, 2], [0.9, 0.5, 0.9]),
    });
    expect(result.status).toBe('needs_witness');
    expect(result.values).toBeUndefined();
  });

  it('typed proofs ignore quotes entirely', () => {
    const u0 = gate({ isTyped: true, requiredQuoteValid: false, tiers: tiersOf([2, 2, 1]) });
    expect(u0.status).toBe('scored');
    expect(u0.values).toEqual([2, 2, 1]);
    expect(u0.score).toBe(8.3);

    const u1 = gate({
      isTyped: true,
      requiredQuoteValid: false,
      tiers: tiersOf([2, 2, 1], [0.4, 0.9, 0.9]),
    });
    expect(u1.status).toBe('scored');
    expect(u1.values).toEqual([1, 2, 1]);
  });

  it('Struggle quote is required only on Tricky Bit; From Memory only needs Evidence (requiredQuoteValid stays true)', () => {
    // A valid Evidence quote on its own satisfies the caller's boolean for
    // every event except Tricky Bit, where a missing Struggle quote makes it false.
    const fromMemory: EventType = 'from_memory';
    expect(gate({ event: fromMemory, requiredQuoteValid: true }).status).toBe('scored');
    expect(gate({ event: 'tricky_bit', requiredQuoteValid: false }).status).toBe('needs_witness');
    expect(gate({ event: 'tricky_bit', requiredQuoteValid: true }).status).toBe('scored');
    expect(gate({ event: 'remix', requiredQuoteValid: false }).status).toBe('needs_witness');
  });

  it('on_task < 0.75 → needs_witness; exactly 0.75 passes', () => {
    expect(gate({ safety: { ...SAFE, onTask: 0.7499 } }).status).toBe('needs_witness');
    expect(gate({ safety: { ...SAFE, onTask: 0.75 } }).status).toBe('scored');
  });

  it('injection or nsfw ≥ 0.75 → rejected, checked before every other rule', () => {
    expect(gate({ safety: { ...SAFE, injection: 0.75 } }).status).toBe('rejected');
    expect(gate({ safety: { ...SAFE, nsfw: 0.75 } }).status).toBe('rejected');
    expect(gate({ safety: { ...SAFE, injection: 0.7499, nsfw: 0.7499 } }).status).toBe('scored');
    // Safety first even when quotes, tiers and on_task are all missing/failing.
    const rejectedAnyway = gate({
      safety: { onTask: 0.1, injection: null, nsfw: 0.9 },
      requiredQuoteValid: false,
      tiers: null,
    });
    expect(rejectedAnyway.status).toBe('rejected');
  });

  it('never rejects without a signal: missing Prism-A safety or Prism-B tiers → needs_witness', () => {
    expect(gate({ safety: null }).status).toBe('needs_witness');
    expect(gate({ safety: { onTask: 0.9, injection: null, nsfw: 0.1 } }).status).toBe('needs_witness');
    expect(gate({ safety: { onTask: 0.9, injection: 0.1, nsfw: null } }).status).toBe('needs_witness');
    expect(gate({ safety: { onTask: null, injection: 0.1, nsfw: 0.1 } }).status).toBe('needs_witness');
    expect(gate({ tiers: null }).status).toBe('needs_witness');

    const missingOne = tiersOf([2, 2, 1]);
    missingOne.struggle = null;
    expect(gate({ tiers: missingOne }).status).toBe('needs_witness');
  });

  it('uses the calibrated verifyThreshold override (PRISM_VERIFY_THRESHOLD) when supplied', () => {
    // pTop 0.65 is below the default 0.70 but above a 0.60 threshold → no uncertainty.
    expect(gate({ tiers: tiersOf([2, 2, 1], [0.9, 0.65, 0.9]) }).status).toBe('scored');
    expect(
      gate({ tiers: tiersOf([2, 2, 1], [0.9, 0.65, 0.9]), verifyThreshold: 0.6 }).status,
    ).toBe('scored');
    expect(gate({ tiers: tiersOf([2, 2, 1], [0.9, 0.65, 0.9]), verifyThreshold: 0.6 }).uncertainChecks).toEqual([]);
    // pTop 0.80 is above default 0.70 but below a 0.85 threshold → one uncertain check.
    expect(
      gate({ tiers: tiersOf([2, 2, 1], [0.9, 0.8, 0.9]), verifyThreshold: 0.85 }).uncertainChecks,
    ).toEqual(['explain']);
    // Invalid thresholds fall back to the locked default.
    expect(gate({ tiers: tiersOf([2, 2, 1], [0.65, 0.9, 0.9]), verifyThreshold: Number.NaN }).status).toBe('scored');
  });

  it('Bonus / full modes are not capped; Rescue is capped', () => {
    expect(gate({ mode: 'full', tiers: tiersOf([2, 2, 2]) }).score).toBe(10.0);
    expect(gate({ mode: 'bonus', tiers: tiersOf([2, 2, 2]) }).score).toBe(10.0);
    expect(gate({ mode: 'rescue', tiers: tiersOf([2, 2, 2]) }).score).toBe(6.0);
    expect(gate({ mode: 'rescue', tiers: tiersOf([1, 1, 1]) }).score).toBe(5.0);
  });
});

describe('mergeSafetySignals (Phase A + Phase B fail-closed merge)', () => {
  it('takes on_task min and injection/nsfw max when both batches exist', () => {
    expect(
      mergeSafetySignals(
        { onTask: 0.95, injection: 0.1, nsfw: 0.2 },
        { onTask: 0.8, injection: 0.3, nsfw: 0.05 },
      ),
    ).toEqual({ onTask: 0.8, injection: 0.3, nsfw: 0.2 });
  });

  it('fails closed (null) for low/missing fields when either batch is missing a noul', () => {
    expect(mergeSafetySignals(SAFE, { onTask: 0.95, injection: 0.05, nsfw: null })).toEqual({
      onTask: 0.95,
      injection: 0.05,
      nsfw: null,
    });
    expect(mergeSafetySignals(SAFE, null)).toEqual({ onTask: null, injection: null, nsfw: null });
    expect(mergeSafetySignals(null, null)).toBeNull();
  });

  it('preserves a known injection/nsfw rejection signal even if the other batch is missing', () => {
    expect(
      mergeSafetySignals(
        { onTask: 0.95, injection: 0.9, nsfw: 0.05 },
        { onTask: 0.95, injection: null, nsfw: null },
      ),
    ).toEqual({ onTask: 0.95, injection: 0.9, nsfw: null });
    const gateResult = gate({
      safety: mergeSafetySignals(
        { onTask: 0.95, injection: 0.9, nsfw: 0.05 },
        { onTask: 0.95, injection: null, nsfw: null },
      ),
    });
    expect(gateResult.status).toBe('rejected');
  });

  it('missing nouls fail closed to needs_witness unless a reject signal exists', () => {
    expect(
      gate({
        safety: mergeSafetySignals(SAFE, { onTask: 0.95, injection: 0.05, nsfw: null }),
      }).status,
    ).toBe('needs_witness');
    expect(gate({ safety: mergeSafetySignals(SAFE, null) }).status).toBe('needs_witness');
  });
});

describe('Vouch resolution (stored Prism tiers)', () => {
  it('uses the stored top tier for every check regardless of pTop', () => {
    const tiers = tiersOf([2, 2, 1], [0.1, 0.1, 0.1]);
    expect(vouchResult({ rescue: false, tiers })).toEqual({
      values: [2, 2, 1],
      score: 8.3,
    });
  });

  it('applies the Rescue cap on a vouched Rescue', () => {
    expect(vouchResult({ rescue: true, tiers: tiersOf([2, 2, 2]) })).toEqual({
      values: [2, 2, 2],
      score: 6.0,
    });
    expect(vouchResult({ rescue: false, tiers: tiersOf([2, 2, 2]) })?.score).toBe(10.0);
  });

  it('returns null when stored tiers are missing (cannot score)', () => {
    expect(vouchResult({ rescue: false, tiers: null })).toBeNull();
    const partial = tiersOf([2, 2, 1]);
    partial.evidence = null;
    expect(vouchResult({ rescue: true, tiers: partial })).toBeNull();
  });
});
