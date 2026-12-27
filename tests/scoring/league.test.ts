import { describe, expect, it } from 'vitest';
import type { Tier } from '@/lib/domain/types';
import {
  beatForMember,
  computeSeasonLeague,
  type LeagueMemberInput,
  type LeagueProofInput,
} from '@/lib/scoring/league';
import { issueNoFor, seasonNoFor } from '@/lib/scoring/calendar';
import {
  EVERY_DAY,
  MON_FRI,
  S1,
  expectClose,
  makeMember,
  makeProof,
  memberResult,
  runSeason,
} from './helpers';

type Checks = readonly [Tier, Tier, Tier];

/** Member with one full proof per S1 day; default target 30 min. */
function member(
  id: string,
  scores: readonly number[],
  options: {
    minutes?: readonly number[];
    checks?: readonly Checks[];
    target?: number;
    days?: readonly boolean[];
    statuses?: readonly LeagueProofInput['status'][];
    modes?: readonly LeagueProofInput['mode'][];
    dates?: readonly string[];
  } = {},
): LeagueMemberInput {
  const dates = options.dates ?? S1;
  const proofs = scores.map((score, i) =>
    makeProof({
      id: `${id}-d${i + 1}`,
      proofDate: dates[i],
      score,
      minutes: options.minutes?.[i] ?? options.target ?? 30,
      checks: options.checks?.[i],
      status: options.statuses?.[i] ?? 'scored',
      mode: options.modes?.[i] ?? 'full',
    }),
  );
  return makeMember(id, proofs, {
    daysOfWeek: options.days ?? EVERY_DAY,
    minutesTarget: options.target ?? 30,
  });
}

describe('Season League worked example (spec §6.5)', () => {
  // 5 planned days each (target 30). Rohan & You: 3 full-target + 2 half-target days → Consistency 0.80.
  const aisha = member('aisha', [5.0, 6.7, 8.3, 8.3, 8.3], {
    checks: [[1, 1, 1], [2, 1, 1], [2, 2, 1], [2, 2, 1], [2, 2, 1]],
  });
  const rohan = member('rohan', [6.7, 8.3, 8.3, 8.3, 8.3], {
    minutes: [30, 30, 30, 15, 15],
    checks: [[2, 1, 1], [2, 2, 1], [2, 2, 1], [2, 2, 1], [2, 1, 2]],
  });
  const tanvi = member('tanvi', [5.0, 5.0, 5.0, 6.7, 6.7], {
    checks: [[1, 1, 1], [1, 1, 1], [1, 1, 1], [2, 1, 1], [1, 1, 2]],
  });
  const you = member('you', [5.0, 6.7, 6.7, 5.0, 8.3], {
    minutes: [30, 30, 30, 15, 15],
    checks: [[1, 1, 1], [2, 1, 1], [2, 1, 1], [1, 1, 1], [1, 2, 2]],
  });
  const result = runSeason([aisha, rohan, tanvi, you], '2026-12-29', true);

  it('League Scores / ranks: Aisha 85.3, Rohan 78.5, Tanvi 75.3, You 69.5', () => {
    const a = memberResult(result, 'aisha');
    const r = memberResult(result, 'rohan');
    const t = memberResult(result, 'tanvi');
    const y = memberResult(result, 'you');

    expect([a.leagueScore, r.leagueScore, t.leagueScore, y.leagueScore]).toEqual([
      85.3, 78.5, 75.3, 69.5,
    ]);
    expect([a.rank, r.rank, t.rank, y.rank]).toEqual([1, 2, 3, 4]);
    expect(result.members.every((m) => m.eligible)).toBe(true);
    expect(result.asOf).toBe('2026-12-29');
    expect(result.seasonNo).toBe(1);
  });

  it('Aisha: Anchor 6.1667, Growth 1.00 (clamped), Quality 0.732, Consistency 1.00; 5.00 + 40.26 + 40.00', () => {
    const a = memberResult(result, 'aisha');
    expectClose(a.baselineScore, 5.0);
    expectClose(a.anchor, (5.0 + 6.7 + 8.3) / 3 - 0.5);
    expect(a.growthIndex).toBe(1);
    expectClose(a.quality, 0.732);
    expect(a.consistency).toBe(1);
    expectClose(a.points.growth, 5.0);
    expectClose(a.points.quality, 40.26);
    expectClose(a.points.consistency, 40.0);
    expectClose(a.leagueRaw, 85.26);
    expect(a.leagueScore).toBe(85.3);
  });

  it('Rohan: highest Quality 0.798, Growth 0.5167, Consistency 0.80 from 3 full + 2 half-target days', () => {
    const r = memberResult(result, 'rohan');
    expectClose(r.anchor, (6.7 + 8.3 + 8.3) / 3 - 0.5);
    expectClose(r.growthIndex, 0.5166666667, 8);
    expectClose(r.quality, 0.798);
    expect(r.consistency).toBeCloseTo(0.8, 12);
    expectClose(r.points.growth, 2.5833333333, 8);
    expectClose(r.points.quality, 43.89);
    expectClose(r.points.consistency, 32.0);
    expect(r.leagueScore).toBe(78.5);
  });

  it('Tanvi: Anchor 4.50, Growth 0.8167, Quality 0.568, Consistency 1.00', () => {
    const t = memberResult(result, 'tanvi');
    expectClose(t.anchor, 4.5);
    expectClose(t.growthIndex, 0.8166666667, 8);
    expectClose(t.quality, 0.568);
    expect(t.consistency).toBe(1);
    expect(t.leagueScore).toBe(75.3);
  });

  it('You: Anchor 5.6333, Growth 0.5167, Quality 0.634, Consistency 0.80', () => {
    const y = memberResult(result, 'you');
    expectClose(y.anchor, (5.0 + 6.7 + 6.7) / 3 - 0.5);
    expectClose(y.growthIndex, 0.5166666667, 8);
    expectClose(y.quality, 0.634);
    expect(y.consistency).toBeCloseTo(0.8, 12);
    expectClose(y.leagueRaw, 69.4533333333, 8);
    expect(y.leagueScore).toBe(69.5);
  });

  it('Aisha is Most Improved (largest Growth Index among eligible members)', () => {
    expect(result.mostImprovedUserIds).toEqual(['aisha']);
    expect(result.members.filter((m) => m.mostImproved).map((m) => m.memberId)).toEqual(['aisha']);
    expect(result.members.every((m) => m.mostImprovedEligible)).toBe(true);
  });

  it("Daily board on Day 5: Aisha 8.3 > You 8.3 (Explain 2 > 1) > Rohan 8.3 > Tanvi 6.7", () => {
    expect(result.dailyBoard.entries.map((e) => e.memberId)).toEqual([
      'aisha',
      'you',
      'rohan',
      'tanvi',
    ]);
    expect(result.dailyBoard.entries.map((e) => e.rank)).toEqual([1, 2, 3, 4]);
    expect(result.dailyBoard.dailyChampIds).toEqual(['aisha']);
  });
});

describe('Eligibility and Baseline rules', () => {
  it('Baseline alone: not eligible, Baseline is included in Quality', () => {
    const only = member('m', [8.3]);
    const result = runSeason([only], S1[0], true);
    const m = memberResult(result, 'm');
    expect(m.baselineProofId).toBe('m-d1');
    expect(m.status).toBe('baseline_set');
    expect(m.eligible).toBe(false);
    expect(m.rank).toBeNull();
    expect(m.mostImprovedEligible).toBe(false);
    expect(m.mostImproved).toBe(false);
    expect(m.rankedFullCount).toBe(0);
    expect(m.quality).toBeCloseTo(0.83, 12); // 8.3 / 10
    expect(m.consistency).toBe(1);
    expect(m.growthIndex).toBe(0); // no scored proofs after Baseline
    expect(m.anchor).toBe(8.3);
  });

  it('requires Baseline + ≥1 ranked full proof for League; Most Improved needs Baseline + ≥2 ranked full', () => {
    const oneRanked = member('one', [8.3, 8.3]);
    const twoRanked = member('two', [5.0, 5.0, 5.0]);
    const result = runSeason([oneRanked, twoRanked], S1[2], true);
    const one = memberResult(result, 'one');
    const two = memberResult(result, 'two');
    expect(one.eligible).toBe(true);
    expect(one.mostImprovedEligible).toBe(false);
    expect(one.mostImproved).toBe(false);
    expect(two.mostImprovedEligible).toBe(true);
    expect(two.mostImproved).toBe(true);
    expect(result.mostImprovedUserIds).toEqual(['two']);
    expect([one.rank, two.rank]).toEqual([1, 2]);
  });

  it('a Rescue never becomes Baseline; only Rescues → unplaced, no Anchor/Growth', () => {
    const m = makeMember('rescuer', [
      makeProof({ id: 'r1', proofDate: S1[0], score: 8.3, mode: 'rescue', minutes: 2 }),
      makeProof({ id: 'r2', proofDate: S1[1], score: 6.7, mode: 'rescue', minutes: 2 }),
    ]);
    const result = runSeason([m], S1[1], true);
    const r = memberResult(result, 'rescuer');
    expect(r.baselineProofId).toBeNull();
    expect(r.status).toBe('unplaced');
    expect(r.eligible).toBe(false);
    expect(r.anchor).toBeNull();
    expect(r.growthIndex).toBe(0);
    expect(r.rankedFullCount).toBe(0);
    expectClose(r.quality, (6.0 + 6.0) / 2 / 10); // capped at 6.0 each
    expect(r.consistency).toBe(0.5);
    expect(r.rank).toBeNull();
    expect(r.growthTiles).toEqual({ r1: 1, r2: 1 });
  });

  it('a Rescue before the first full proof is pre-Baseline: no Quality, Anchor or Growth credit', () => {
    const m = makeMember('m', [
      makeProof({ id: 'r1', proofDate: S1[0], score: 8.3, mode: 'rescue', minutes: 2 }),
      makeProof({ id: 'p2', proofDate: S1[1], score: 5.0, mode: 'full', minutes: 30 }),
      makeProof({ id: 'p3', proofDate: S1[2], score: 8.3, mode: 'full', minutes: 30 }),
    ]);
    const result = runSeason([m], S1[2], true);
    const r = memberResult(result, 'm');
    expect(r.baselineProofId).toBe('p2'); // first full, not the earlier Rescue
    // Proof Quality counts Baseline + ranked full + Rescues at/after Baseline; the
    // pre-Baseline Rescue is excluded so early Rescues cannot break monotonicity.
    expectClose(r.quality, (5.0 + 8.3) / 2 / 10);
    // Anchor uses Baseline + first proof after Baseline only; the pre-Baseline Rescue is ignored.
    expectClose(r.anchor, (5.0 + 8.3) / 2 - 0.5);
    expect(r.growthIndex).toBe(1); // (8.3 − 6.15) / 2 = 1.075 → clamp
    expect(r.consistency).toBeCloseTo((0.5 + 1 + 1) / 3, 12); // Rescue still earns 0.5 Consistency
    expect(r.growthTiles).toEqual({ r1: 1, p2: 1, p3: 2 });
  });
});

describe('Rescue cap in Quality, Growth and Anchor; Consistency edge cases', () => {
  it('Rescues count at capped 6.0 in Quality, Anchor and Growth', () => {
    const m = makeMember('m', [
      makeProof({ id: 'p1', proofDate: S1[0], score: 8.3, mode: 'full', minutes: 30 }),
      makeProof({ id: 'r2', proofDate: S1[1], score: 10.0, mode: 'rescue', minutes: 2 }),
      makeProof({ id: 'p3', proofDate: S1[2], score: 8.3, mode: 'full', minutes: 30 }),
      makeProof({ id: 'r4', proofDate: S1[3], score: 8.3, mode: 'rescue', minutes: 2 }),
      makeProof({ id: 'p5', proofDate: S1[4], score: 10.0, mode: 'full', minutes: 30 }),
    ]);
    const result = runSeason([m], S1[4], true);
    const r = memberResult(result, 'm');
    const capped = [8.3, 6.0, 8.3, 6.0, 10.0];
    expectClose(r.quality, capped.reduce((a, b) => a + b, 0) / 5 / 10);
    // Anchor = mean(Baseline 8.3, first two after Baseline at cap [6.0, 8.3]) − 0.5
    expectClose(r.anchor, (8.3 + 6.0 + 8.3) / 3 - 0.5);
    // Latest up to 3 after Baseline = [8.3, 6.0, 10.0]
    expectClose(r.growthIndex, ((8.3 + 6.0 + 10.0) / 3 - ((8.3 + 6.0 + 8.3) / 3 - 0.5)) / 2);
    // Full days 1, full half? Rescue days 0.5; full days 1.
    expect(r.consistency).toBeCloseTo((1 + 0.5 + 1 + 0.5 + 1) / 5, 12);
    expectClose(
      r.leagueRaw,
      100 * (0.05 * r.growthIndex + 0.55 * r.quality + 0.4 * r.consistency),
    );
    expect(r.growthTiles).toMatchObject({ p1: 1, r2: 0, p3: 2, r4: 0, p5: 2 });
  });

  it('full proof with half-target minutes gets min(1, minutes/target) credit (consistency 0.80)', () => {
    const m = member('m', [5.0, 6.7, 6.7, 5.0, 8.3], {
      minutes: [30, 30, 30, 15, 15],
      target: 30,
    });
    const r = memberResult(runSeason([m], S1[4], true), 'm');
    expect(r.consistency).toBeCloseTo(0.8, 12);
  });

  it('planned rest days are excluded from Consistency; unplanned weekdays are not counted', () => {
    // Mon–Fri plan over Season 1: scheduled Fri 25 Dec, Mon 28, Tue 29 (Sat/Sun rest).
    const proofs = [
      makeProof({ id: 'p1', proofDate: '2026-12-25', score: 5.0, minutes: 30 }),
      makeProof({ id: 'p2', proofDate: '2026-12-28', score: 6.7, minutes: 15 }), // half target
      makeProof({ id: 'p3', proofDate: '2026-12-29', score: 8.3, minutes: 30 }),
    ];
    const r = memberResult(
      runSeason([makeMember('m', proofs, { daysOfWeek: MON_FRI, minutesTarget: 30 })], S1[4], true),
      'm',
    );
    expect(r.consistency).toBeCloseTo((1 + 0.5 + 1) / 3, 12);
    // Rest-day proofs only count as Bonus (excluded); a missing planned day is 0.
    const missing = proofs.slice(0, 2);
    const r2 = memberResult(
      runSeason(
        [makeMember('m', missing, { daysOfWeek: MON_FRI, minutesTarget: 30 })],
        S1[4],
        true,
      ),
      'm',
    );
    expect(r2.consistency).toBeCloseTo((1 + 0.5) / 3, 12);
  });

  it('includeAsOfDay false excludes today from ended planned days', () => {
    const m = member('m', [8.3, 8.3, 8.3, 8.3]); // no proof on Day 5
    const inclusive = memberResult(runSeason([m], S1[4], true), 'm');
    const exclusive = memberResult(runSeason([m], S1[4], false), 'm');
    expect(inclusive.consistency).toBeCloseTo(4 / 5, 12);
    expect(exclusive.consistency).toBe(1);
  });
});

describe('Bonus, unvouched Needs Witness, Vouch and Void recompute', () => {
  it('Bonus is excluded from Quality, Consistency, Growth and the Daily board', () => {
    // Sunday 27 Dec is the member's planned rest day; Bonus practice happens then.
    const restOnSunday = [false, true, true, true, true, true, true]; // 0 = Sunday
    const proofs = [
      makeProof({ id: 'p1', proofDate: S1[0], score: 5.0, minutes: 30 }),
      makeProof({ id: 'p2', proofDate: S1[1], score: 8.3, minutes: 30 }),
      makeProof({ id: 'bonus', proofDate: S1[2], score: 10.0, mode: 'bonus', minutes: 30 }),
    ];
    const result = runSeason([makeMember('m', proofs, { daysOfWeek: restOnSunday, minutesTarget: 30 })], S1[2], true);
    const m = memberResult(result, 'm');
    expect(m.proofCount).toBe(2);
    expectClose(m.quality, (5.0 + 8.3) / 2 / 10);
    expectClose(m.anchor, (5.0 + 8.3) / 2 - 0.5);
    expect(m.consistency).toBe(1); // Sun rest excluded; planned days 25, 26 both completed
    expect(m.growthTiles).not.toHaveProperty('bonus');
    expect(result.dailyBoard.entries).toEqual([]);
    expect(result.dailyBoard.dailyChampIds).toEqual([]);
  });

  it('Bonus on a planned day still earns nothing (not scored for League/Consistency)', () => {
    const m = makeMember('m', [
      makeProof({ id: 'p1', proofDate: S1[0], score: 8.3, minutes: 30 }),
      makeProof({ id: 'p2', proofDate: S1[1], score: 8.3, minutes: 30 }),
      makeProof({ id: 'bonus', proofDate: S1[2], score: 10.0, mode: 'bonus', minutes: 30 }),
    ]);
    const r = memberResult(runSeason([m], S1[2], true), 'm');
    expectClose(r.quality, 0.83);
    expect(r.consistency).toBeCloseTo(2 / 3, 12);
    expect(r.proofCount).toBe(2);
  });

  it('unvouched Needs Witness is excluded everywhere, then Vouch recomputes it as an earlier Baseline', () => {
    const pending: LeagueMemberInput = member('m', [5.0, 8.3, 8.3], {
      statuses: ['needs_witness', 'scored', 'scored'],
    });
    const before = memberResult(runSeason([pending], S1[2], true), 'm');
    expect(before.baselineProofId).toBe('m-d2'); // D1 pending excluded
    expect(before.proofCount).toBe(2);
    expectClose(before.quality, 0.83);
    expect(before.consistency).toBeCloseTo(2 / 3, 12);
    expectClose(before.anchor, 7.8);
    expectClose(before.growthIndex, 0.25);
    expect(before.leagueScore).toBe(73.6); // 1.25 + 45.65 + 26.6667 = 73.5667
    expect(before.eligible).toBe(true);
    expect(before.mostImprovedEligible).toBe(false);

    const vouched: LeagueMemberInput = member('m', [5.0, 8.3, 8.3]);
    const after = memberResult(runSeason([vouched], S1[2], true), 'm');
    expect(after.baselineProofId).toBe('m-d1');
    expect(after.proofCount).toBe(3);
    expectClose(after.quality, 0.72);
    expect(after.consistency).toBe(1);
    expectClose(after.anchor, 6.7);
    expectClose(after.growthIndex, 0.8);
    expectClose(after.leagueRaw, 83.6);
    expect(after.leagueScore).toBe(83.6);
    expect(after.mostImprovedEligible).toBe(true);
    expect(after.mostImproved).toBe(true);
    expect(after.growthTiles).toEqual({
      'm-d1': 1,
      'm-d2': 2, // 8.3 ≥ 5.0 + 1.0 (reference = Baseline 5.0)
      'm-d3': 1, // 8.3 vs reference mean([8.3]) = 8.3
    });
    expect(before.mostImproved).toBe(false);
  });

  it('voiding a scored proof removes Quality/Growth/Anchor/Consistency/board credit and recomputes', () => {
    const m = member('m', [5.0, 8.3, 8.3], { statuses: ['scored', 'void', 'scored'] });
    const result = runSeason([m], S1[2], true);
    const r = memberResult(result, 'm');
    expect(r.baselineProofId).toBe('m-d1');
    expect(r.proofCount).toBe(2); // D2 void excluded
    expect(r.rankedFullCount).toBe(1); // only D3 ranked
    expectClose(r.quality, (5.0 + 8.3) / 2 / 10);
    expectClose(r.consistency, 2 / 3);
    expectClose(r.anchor, (5.0 + 8.3) / 2 - 0.5);
    expect(r.growthIndex).toBe(1); // latest [8.3] vs Anchor 6.15 → 1.075 → clamp
    expectClose(r.leagueRaw, 100 * (0.05 + 0.55 * 0.665 + 0.4 * (2 / 3)));
    expect(r.leagueScore).toBe(68.2);
    expect(r.eligible).toBe(true);
    expect(r.mostImprovedEligible).toBe(false);
    expect(r.growthTiles).not.toHaveProperty('m-d2');
    expect(result.dailyBoard.entries.map((e) => [e.memberId, e.proofId, e.rank])).toEqual([
      ['m', 'm-d3', 1],
    ]); // today's D3 full ranked proof is the only Daily board entry
  });
});

describe('Ranking ties and Most Improved tie-breaks', () => {
  it('shared ranks use competition order and shared Most Improved ribbon on exact ties', () => {
    const tied = ['a', 'b', 'c'].map((id) => member(id, [5.0, 6.7, 8.3, 8.3, 8.3]));
    const lower = member('d', [5.0, 5.0, 5.0, 5.0, 5.0]);
    const result = runSeason([...tied, lower], S1[4], true);
    const ranks = ['a', 'b', 'c', 'd'].map((id) => memberResult(result, id).rank);
    expect(ranks).toEqual([1, 1, 1, 4]); // 1, 1, 1, 4 competition ranking
    const a = memberResult(result, 'a');
    const b = memberResult(result, 'b');
    expect(a.leagueRaw).toBe(b.leagueRaw);
    expect(a.leagueScore).toBe(85.3); // 5.00 + 40.26 + 40.00
    expect([...result.mostImprovedUserIds].sort()).toEqual(['a', 'b', 'c']);
    expect(memberResult(result, 'd').mostImproved).toBe(false);
  });

  it('Most Improved ties break on higher League, then higher Quality, then share', () => {
    // Both clamp Growth Index to 1.00; A has full consistency, B half-target days.
    const a = member('a', [5.0, 10.0, 10.0, 10.0, 10.0], { minutes: [30, 30, 30, 30, 30] });
    const b = member('b', [5.0, 10.0, 10.0, 10.0, 10.0], { minutes: [30, 15, 15, 15, 15] });
    const result = runSeason([a, b], S1[4], true);
    const ra = memberResult(result, 'a');
    const rb = memberResult(result, 'b');
    expect(ra.growthIndex).toBe(1);
    expect(rb.growthIndex).toBe(1);
    expect(ra.mostImprovedEligible && rb.mostImprovedEligible).toBe(true);
    expect(ra.leagueRaw).toBeGreaterThan(rb.leagueRaw);
    expect(result.mostImprovedUserIds).toEqual(['a']);
    expect([ra.rank, rb.rank]).toEqual([1, 2]);
  });

  it('Most Improved eligibility rejects Baseline + only 1 ranked full proof even with Growth 1.00', () => {
    const highGrowthIneligible = member('high', [5.0, 10.0]); // Baseline + 1 ranked full
    const eligible = member('steady', [5.0, 5.0, 5.0]);
    const result = runSeason([highGrowthIneligible, eligible], S1[2], true);
    const high = memberResult(result, 'high');
    expect(high.growthIndex).toBe(1);
    expect(high.mostImprovedEligible).toBe(false);
    expect(high.mostImproved).toBe(false);
    expect(high.eligible).toBe(true); // still League-eligible
    expect(result.mostImprovedUserIds).toEqual(['steady']);
  });
});

describe('Daily board: full ranked proofs only, ties Explain → Evidence → shared rank', () => {
  const baseline = (id: string) => makeProof({ id: `${id}-base`, proofDate: S1[0], score: 5.0, minutes: 30 });
  const today = (
    id: string,
    score: number,
    checks: Checks,
    extra: Partial<LeagueProofInput> = {},
  ) =>
    makeProof({
      id: `${id}-today`,
      proofDate: S1[1],
      score,
      checks,
      ...extra,
    });

  it('sorts by score, then Explain, then Evidence', () => {
    const members = [
      makeMember('m1', [baseline('m1'), today('m1', 8.3, [2, 1, 2])]), // Explain 1, Evidence 2
      makeMember('m2', [baseline('m2'), today('m2', 8.3, [1, 2, 2])]), // Explain 2, Evidence 1
      makeMember('m3', [baseline('m3'), today('m3', 8.3, [2, 2, 1])]), // Explain 2, Evidence 2
      makeMember('m4', [baseline('m4'), today('m4', 6.7, [2, 1, 1])]),
    ];
    const result = runSeason(members, S1[1], true);
    const board = result.dailyBoard;
    expect(board.entries.map((e) => [e.memberId, e.rank])).toEqual([
      ['m3', 1],
      ['m2', 2],
      ['m1', 3],
      ['m4', 4],
    ]);
    expect(board.dailyChampIds).toEqual(['m3']);
    expect(board.entries.map((e) => e.isDailyChamp)).toEqual([true, false, false, false]);
    expect(beatForMember(board, 'm3', 4)).toEqual({ k: 3, of: 3 });
    expect(beatForMember(board, 'm1', 4)).toEqual({ k: 1, of: 3 });
    expect(beatForMember(board, 'm4', 4)).toEqual({ k: 0, of: 3 });
  });

  it('exact ties after all tie-breaks share rank and Daily Champ; ties do not count as beaten', () => {
    const members = [
      makeMember('m1', [baseline('m1'), today('m1', 8.3, [2, 2, 1])]),
      makeMember('m2', [baseline('m2'), today('m2', 8.3, [1, 2, 2])]),
      makeMember('m3', [baseline('m3'), today('m3', 8.3, [2, 2, 1])]),
      makeMember('m4', [baseline('m4'), today('m4', 6.7, [2, 1, 1])]),
    ];
    const board = runSeason(members, S1[1], true).dailyBoard;
    const byId = Object.fromEntries(board.entries.map((e) => [e.memberId, e]));
    expect(byId.m1.rank).toBe(1);
    expect(byId.m3.rank).toBe(1);
    expect(byId.m2.rank).toBe(3);
    expect(byId.m4.rank).toBe(4);
    expect([...board.dailyChampIds].sort()).toEqual(['m1', 'm3']);
    expect(byId.m1.isDailyChamp && byId.m3.isDailyChamp).toBe(true);
    // m1 & m3 tied: neither counts the other as beaten; m2 (rank 3) and m4 (rank 4) are below.
    expect(beatForMember(board, 'm1', 4)).toEqual({ k: 2, of: 3 });
    expect(beatForMember(board, 'm3', 4)).toEqual({ k: 2, of: 3 });
    expect(beatForMember(board, 'm2', 4)).toEqual({ k: 1, of: 3 });
    expect(beatForMember(board, 'm4', 4)).toEqual({ k: 0, of: 3 });
  });

  it('excludes Baseline-today, Rescue, Bonus, Needs Witness, void and missing proofs', () => {
    const members = [
      makeMember('ranked', [
        makeProof({ id: 'ranked-base', proofDate: S1[0], score: 5.0, minutes: 30 }),
        makeProof({ id: 'ranked-today', proofDate: S1[1], score: 8.3, minutes: 30 }),
      ]),
      // First full proof is today → Baseline today, not ranked.
      makeMember('baselineToday', [
        makeProof({ id: 'bt-today', proofDate: S1[1], score: 10.0, minutes: 30 }),
      ]),
      // Rescue today (capped) → never on the board.
      makeMember('rescueToday', [
        makeProof({ id: 'rt-base', proofDate: S1[0], score: 5.0, minutes: 30 }),
        makeProof({ id: 'rt-today', proofDate: S1[1], score: 10.0, mode: 'rescue', minutes: 2 }),
      ]),
      // Bonus today → never on the board.
      makeMember('bonusToday', [
        makeProof({ id: 'bo-base', proofDate: S1[0], score: 5.0, minutes: 30 }),
        makeProof({ id: 'bo-today', proofDate: S1[1], score: 10.0, mode: 'bonus', minutes: 30 }),
      ]),
      // Unvouched Needs Witness today → excluded until Vouched.
      makeMember('pendingToday', [
        makeProof({ id: 'pt-base', proofDate: S1[0], score: 5.0, minutes: 30 }),
        makeProof({
          id: 'pt-today',
          proofDate: S1[1],
          score: 10.0,
          status: 'needs_witness',
          minutes: 30,
        }),
      ]),
      // Voided today → excluded.
      makeMember('voidToday', [
        makeProof({ id: 'vt-base', proofDate: S1[0], score: 5.0, minutes: 30 }),
        makeProof({ id: 'vt-today', proofDate: S1[1], score: 10.0, status: 'void', minutes: 30 }),
      ]),
      // No proof yet today.
      makeMember('pending', [
        makeProof({ id: 'p-base', proofDate: S1[0], score: 5.0, minutes: 30 }),
      ]),
    ];
    const board = runSeason(members, S1[1], true).dailyBoard;
    expect(board.entries.map((e) => e.memberId)).toEqual(['ranked']);
    expect(board.dailyChampIds).toEqual(['ranked']);
    expect(beatForMember(board, 'ranked', 7)).toEqual({ k: 0, of: 6 });
    expect(beatForMember(board, 'pending', 7)).toBeNull();
  });

  it('a member with a ranked proof on another day is not on today’s board', () => {
    const m = member('m', [5.0, 8.3, 8.3]); // ranked D2 and D3; today is D1
    const board = runSeason([m], S1[0], true).dailyBoard;
    expect(board.entries).toEqual([]);
    expect(board.dailyChampIds).toEqual([]);
  });
});

describe('Spec §6.4 worked monotonicity checks (all full proofs, Consistency 1.00)', () => {
  const scoreFor = (scores: number[]) => {
    const result = runSeason([member('m', scores)], S1[4], true);
    return memberResult(result, 'm');
  };

  it('all-8.3 = 86.9 (1.25 + 45.65 + 40)', () => {
    const m = scoreFor([8.3, 8.3, 8.3, 8.3, 8.3]);
    expect(m.growthIndex).toBe(0.25);
    expect(m.quality).toBeCloseTo(0.83, 12);
    expect(m.consistency).toBe(1);
    expect(m.leagueRaw).toBeCloseTo(86.9, 9);
    expect(m.leagueScore).toBe(86.9);
  });

  it('sandbag baseline 6.7 + first ranked 6.7 + 8.3×3 = 86.0 (3.9167 + 42.13 + 40)', () => {
    const m = scoreFor([6.7, 6.7, 8.3, 8.3, 8.3]);
    expect(m.points.growth).toBeCloseTo(3.9166666667, 8);
    expect(m.points.quality).toBeCloseTo(42.13, 8);
    expect(m.leagueScore).toBe(86.0);
  });

  it('baseline 5.0 + 8.3×4 = 86.0 (4.00 + 42.02 + 40)', () => {
    const m = scoreFor([5.0, 8.3, 8.3, 8.3, 8.3]);
    expect(m.points.growth).toBeCloseTo(4.0, 9);
    expect(m.points.quality).toBeCloseTo(42.02, 8);
    expect(m.leagueScore).toBe(86.0);
  });

  it('all-10 = 96.3 (1.25 + 55 + 40)', () => {
    const m = scoreFor([10, 10, 10, 10, 10]);
    expect(m.leagueRaw).toBeCloseTo(96.25, 9);
    expect(m.leagueScore).toBe(96.3);
  });

  it('8.3 then 6.7 then 10×3 = 94.5 vs 10 then 6.7 then 10×3 = 95.4', () => {
    const sandbag = scoreFor([8.3, 6.7, 10, 10, 10]);
    expect(sandbag.growthIndex).toBe(1);
    expect(sandbag.points.growth).toBeCloseTo(5.0, 9);
    expect(sandbag.points.quality).toBeCloseTo(49.5, 9);
    expect(sandbag.leagueScore).toBe(94.5);

    const honest = scoreFor([10, 6.7, 10, 10, 10]);
    expect(honest.growthIndex).toBeCloseTo(0.8, 9);
    expect(honest.points.growth).toBeCloseTo(4.0, 9);
    expect(honest.points.quality).toBeCloseTo(51.37, 8);
    expect(honest.leagueScore).toBe(95.4);
  });
});

/*
 * Exhaustive monotonicity over every valid 5-day proof sequence.
 * Each day is either a full proof with one of the 7 valid scores, or a Rescue
 * with one of the 5 valid capped scores → 12^5 = 248,832 sequences (which
 * includes all 7^5 = 16,807 all-full sequences). For every sequence we check
 * that raising any single proof to any higher valid score of the same mode
 * never lowers the raw League Score. All sequences are evaluated once and the
 * raised variants are looked up in the same table.
 */
const FULL_VALUES = [0, 1.7, 3.3, 5.0, 6.7, 8.3, 10.0] as const;
const RESCUE_VALUES = [0, 1.7, 3.3, 5.0, 6.0] as const;
// Digit 0–6 = full with FULL_VALUES[digit]; digit 7–11 = rescue with RESCUE_VALUES[digit − 7].
const OPTIONS: { mode: 'full' | 'rescue'; score: number; values: readonly number[] }[] = [
  ...FULL_VALUES.map((score) => ({ mode: 'full' as const, score, values: FULL_VALUES })),
  ...RESCUE_VALUES.map((score) => ({ mode: 'rescue' as const, score, values: RESCUE_VALUES })),
];
const POW12 = [1, 12, 144, 1728, 20736] as const; // day 0 is the least significant digit
const TOTAL = 12 ** 5; // 248,832

describe('Monotonicity: raising any proof score never lowers League Score', () => {
  it(`exhaustive over all ${TOTAL} valid 5-day full/Rescue sequences (includes all 7^5 all-full)`, () => {
    const rawScores = new Float64Array(TOTAL);
    const plan = { daysOfWeek: EVERY_DAY, minutesTarget: 30 };

    for (let index = 0; index < TOTAL; index += 1) {
      let rest = index;
      const proofs: LeagueProofInput[] = [];
      for (let day = 0; day < 5; day += 1) {
        const option = OPTIONS[rest % 12];
        rest = (rest - (rest % 12)) / 12;
        proofs.push({
          id: `d${day}`,
          proofDate: S1[day],
          status: 'scored',
          mode: option.mode,
          score: option.score,
          checks: [1, 1, 1],
          minutes: 30,
        });
      }
      const result = computeSeasonLeague({
        asOf: S1[4],
        includeAsOfDay: true,
        members: [{ id: 'm', plan, proofs }],
      });
      rawScores[index] = result.members[0].leagueRaw;
    }

    const EPSILON = 1e-9;
    let violations = 0;
    let comparisons = 0;
    for (let index = 0; index < TOTAL; index += 1) {
      const current = rawScores[index];
      let rest = index;
      for (let day = 0; day < 5; day += 1) {
        const digit = rest % 12;
        rest = (rest - digit) / 12;
        const values = OPTIONS[digit].values;
        const position = values.indexOf(OPTIONS[digit].score);
        for (let higher = position + 1; higher < values.length; higher += 1) {
          const raisedIndex = index + (higher - position) * POW12[day];
          comparisons += 1;
          if (rawScores[raisedIndex] < current - EPSILON) violations += 1;
        }
      }
    }

    expect(violations).toBe(0);
    expect(comparisons).toBeGreaterThan(0);
  }, 30_000);
});

describe('per-user Season anchors', () => {
  it("scores each member inside their own 5-day Season while today's Daily board stays by proofDate", () => {
    const asOf = '2027-01-14';
    const aisha: LeagueMemberInput = {
      id: 'aisha',
      anchor: '2027-01-10', // asOf = her Season 1 Day 5
      plan: { daysOfWeek: EVERY_DAY, minutesTarget: 30 },
      proofs: [
        makeProof({ id: 'a1', proofDate: '2027-01-10', score: 5 }),
        makeProof({ id: 'a2', proofDate: '2027-01-11', score: 8.3 }),
        makeProof({ id: 'a3', proofDate: '2027-01-12', score: 8.3 }),
        makeProof({ id: 'a4', proofDate: '2027-01-14', score: 10 }),
      ],
    };
    const rohan: LeagueMemberInput = {
      id: 'rohan',
      anchor: '2027-01-13', // asOf = his Season 1 Day 2; Day 1 was his Baseline
      plan: { daysOfWeek: EVERY_DAY, minutesTarget: 30 },
      proofs: [
        makeProof({ id: 'r1', proofDate: '2027-01-13', score: 6.7 }),
        makeProof({ id: 'r2', proofDate: '2027-01-14', score: 8.3 }),
      ],
    };

    const result = computeSeasonLeague({
      asOf,
      includeAsOfDay: true,
      anchor: '2027-01-10',
      members: [aisha, rohan],
    });
    expect(result.seasonNo).toBe(1);
    expect(result.seasonProofDates).toEqual(['2027-01-10', '2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14']);

    const a = memberResult(result, 'aisha');
    const r = memberResult(result, 'rohan');
    expect(a.status).toBe('ranked');
    expect(a.baselineProofId).toBe('a1');
    expect(a.proofCount).toBe(4);
    // Aisha: 4 of 5 planned days ended with a valid proof (13 Jan missed).
    expectClose(a.consistency, 4 / 5);

    expect(r.status).toBe('ranked');
    expect(r.baselineProofId).toBe('r1');
    expect(r.proofCount).toBe(2);
    // Rohan's Season window is 13–17 Jan, so only Day 1 and Day 2 have ended.
    expectClose(r.consistency, 1);

    // Daily board ranks both members' 14 Jan full ranked proofs by proofDate (score → explain → evidence).
    expect(result.dailyBoard.proofDate).toBe(asOf);
    expect(result.dailyBoard.entries.map((e) => e.proofId)).toEqual(['a4', 'r2']);
    expect(result.dailyBoard.entries.map((e) => e.rank)).toEqual([1, 2]);
    expect(result.dailyBoard.dailyChampIds).toEqual(['aisha']);

    // A member's current-Season number follows their own anchor.
    expect(issueNoFor('2027-01-13', '2027-01-14')).toBe(2);
    expect(seasonNoFor(issueNoFor('2027-01-13', '2027-01-14'))).toBe(1);
  });

  it('defaults to the legacy anchor when no anchors are passed (pure tests / demo data unchanged)', () => {
    const result = computeSeasonLeague({
      asOf: S1[4],
      members: [makeMember('solo', [makeProof({ id: 'p1', proofDate: S1[0], score: 5 }), makeProof({ id: 'p2', proofDate: S1[1], score: 8.3 })])],
    });
    expect(result.seasonNo).toBe(1);
    expect(result.seasonProofDates).toEqual([...S1]);
  });
});
