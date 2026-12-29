import { describe, expect, it } from 'vitest';
import { applyGates, mergeSafetySignals } from '@/lib/scoring/gates';
import { buildStandardPrismJson } from '@/lib/services/proofs';

const tier = (top: 0 | 1 | 2, pTop = 0.9) => ({ top, pTop, probs: { [String(top)]: pTop } });
const TIERS = { evidence: tier(2), explain: tier(2), struggle: tier(1) };

describe('standard proof prism_json persistence + merged safety gating', () => {
  it('persists phaseA, phaseB, merged safety and both raw payloads at top level and nested', () => {
    const phaseARaw = { answers: { on_task: { noul: 0.9 } } };
    const phaseBRaw = { answers: { on_task: { noul: 0.8 }, evidence: { type: 'choice' } } };
    const phaseASafety = { onTask: 0.9, injection: 0.1, nsfw: 0.05 };
    const phaseBSafety = { onTask: 0.8, injection: 0.2, nsfw: 0.05 };
    const merged = mergeSafetySignals(phaseASafety, phaseBSafety);
    const prism = buildStandardPrismJson({
      promptVersion: 'batch25-v1',
      phaseASafety,
      phaseARaw,
      phaseB: { tiers: TIERS, safety: phaseBSafety, raw: phaseBRaw },
      mergedSafety: merged,
    });
    expect(prism).toMatchObject({
      prompt_version: 'batch25-v1',
      tiers: TIERS,
      raw: phaseBRaw,
      merged_safety: { onTask: 0.8, injection: 0.2, nsfw: 0.05 },
      safety: {
        signals: { onTask: 0.8, injection: 0.2, nsfw: 0.05 },
        raw: phaseBRaw,
        available: true,
      },
      phaseA: { safety: phaseASafety, raw: phaseARaw, available: true },
      phaseB: { tiers: TIERS, safety: phaseBSafety, raw: phaseBRaw, available: true },
    });
  });

  it('rejects toxic/injection signals merged from Phase A + Phase B, including when one noul is missing', () => {
    const base = { onTask: 0.95, injection: 0.05, nsfw: 0.05 };
    const toxicPhaseB = { onTask: 0.95, injection: 0.1, nsfw: 0.92 };
    expect(
      applyGates({
        event: 'teach_it',
        mode: 'full',
        isTyped: false,
        requiredQuoteValid: true,
        safety: mergeSafetySignals(base, toxicPhaseB),
        tiers: TIERS,
      }).status,
    ).toBe('rejected');

    const injectionPhaseB = { onTask: 0.95, injection: 0.95, nsfw: 0.05 };
    expect(
      applyGates({
        event: 'teach_it',
        mode: 'full',
        isTyped: false,
        requiredQuoteValid: true,
        safety: mergeSafetySignals(base, injectionPhaseB),
        tiers: TIERS,
      }).status,
    ).toBe('rejected');

    // Phase B missing safety nouls → fail closed to needs_witness, never scored.
    const missingSafety = { onTask: 0.95, injection: 0.05, nsfw: null };
    expect(
      applyGates({
        event: 'teach_it',
        mode: 'full',
        isTyped: true,
        requiredQuoteValid: true,
        safety: mergeSafetySignals(base, missingSafety),
        tiers: TIERS,
      }).status,
    ).toBe('needs_witness');

    // Missing tiers → needs_witness even with safe merged safety.
    expect(
      applyGates({
        event: 'teach_it',
        mode: 'full',
        isTyped: true,
        requiredQuoteValid: true,
        safety: mergeSafetySignals(base, base),
        tiers: null,
      }).status,
    ).toBe('needs_witness');

    // Safe merged safety + valid tiers → scored.
    expect(
      applyGates({
        event: 'teach_it',
        mode: 'full',
        isTyped: true,
        requiredQuoteValid: true,
        safety: mergeSafetySignals(base, base),
        tiers: TIERS,
      }).status,
    ).toBe('scored');
  });

  it('keeps top-level tiers null/raw phase A when no Phase B exists yet (awaiting answer)', () => {
    const phaseARaw = { answers: { on_task: { noul: 0.9 } } };
    const prism = buildStandardPrismJson({
      promptVersion: 'batch25-v1',
      phaseASafety: { onTask: 0.9, injection: 0.1, nsfw: 0.05 },
      phaseARaw,
      phaseB: null,
      mergedSafety: { onTask: 0.9, injection: 0.1, nsfw: 0.05 },
    });
    expect(prism).toMatchObject({
      tiers: null,
      raw: phaseARaw,
      phaseB: null,
      phaseA: { raw: phaseARaw, available: true },
    });
  });
});
