import { describe, expect, it } from 'vitest';
import { buildTwoMinPlan } from '@/lib/services/plan';

const PLAN = { minutesTarget: 30 };

describe('buildTwoMinPlan punctuation', () => {
  it('strips trailing sentence punctuation from the focus before joining the action', () => {
    const focus = 'I can hold the guitar correctly and name its parts.';
    const out = buildTwoMinPlan({ name: 'Guitar', focusMilestone: focus }, PLAN);
    expect(out.action).toBe(
      'Try I can hold the guitar correctly and name its parts for 2 minutes.',
    );
    expect(out.focusMilestone).toBe(focus);
    expect(out.action).not.toContain('.,');
  });

  it.each([
    ['Play one full song without stopping!', 'Play one full song without stopping'],
    ['Name every open string?', 'Name every open string'],
    ['Hold the barre chord cleanly…', 'Hold the barre chord cleanly'],
  ])('trims trailing %s punctuation but keeps the focus field verbatim', (focus, trimmed) => {
    const out = buildTwoMinPlan({ name: 'Guitar', focusMilestone: focus }, PLAN);
    expect(out.focusMilestone).toBe(focus);
    expect(out.action).toBe(`Try ${trimmed} for 2 minutes.`);
    expect(out.action).not.toMatch(/[.!?…](\.,|\.\.)/);
  });

  it('keeps clean punctuation with the latest proof struggle sentence', () => {
    const focus = 'Name the parts of the guitar.';
    const out = buildTwoMinPlan({ name: 'Guitar', focusMilestone: focus }, PLAN, {
      feedback: { perCheck: { struggle: 'You paused before naming the bridge.' } },
    });
    expect(out.action).toBe(
      'Try Name the parts of the guitar for 2 minutes. Then fix: You paused before naming the bridge.',
    );
    expect(out.focusMilestone).toBe(focus);
  });

  it('appends the latest Ollie line after the two-minute action', () => {
    const out = buildTwoMinPlan({ name: 'Guitar', focusMilestone: 'Name the parts of the guitar.' }, PLAN, {
      feedback: { ollieLine: 'Say the bridge name out loud before you play.' },
    });
    expect(out.action).toBe(
      'Try Name the parts of the guitar for 2 minutes. Say the bridge name out loud before you play.',
    );
  });

  it('uses a verified quote as a speak-it-like line', () => {
    const out = buildTwoMinPlan({ name: 'Guitar', focusMilestone: 'Name the parts of the guitar.' }, PLAN, {
      quote: 'Slow and steady on the bridge.',
    });
    expect(out.action).toBe(
      'Try Name the parts of the guitar for 2 minutes. Say it like "Slow and steady on the bridge.".',
    );
  });

  it('uses the fallback focus and keeps a clean join when focus is empty', () => {
    const out = buildTwoMinPlan({ name: 'Guitar', focusMilestone: '   ' }, PLAN);
    expect(out.focusMilestone).toBe("Guitar: one small step from today's ladder");
    expect(out.action).toBe(
      "Try Guitar: one small step from today's ladder for 2 minutes.",
    );
  });
});
