import { describe, expect, it } from 'vitest';
import type { ProofMode, ProofStatus } from '@/lib/domain/types';
import {
  countsForStreak,
  crewStreakThreshold,
  evaluateCrewStreak,
  evaluateUserStreakState,
  uTurnUsedForSeason,
  type CrewStreakMemberInput,
  type StreakDayInput,
  type UserStreakInput,
} from '@/lib/scoring/streak';

const EVERY_DAY = [true, true, true, true, true, true, true];
/** 0 = Sunday … 6 = Saturday. */
const MON_FRI = [false, true, true, true, true, true, false];
const MON_THU = [false, true, false, false, true, false, false];
const MON_TUE_THU_FRI = [false, true, true, false, true, true, false];

const utc = (iso: string) => new Date(iso);
const valid = (proofDate: string): StreakDayInput => ({ proofDate, validProof: true });
const pending = (proofDate: string): StreakDayInput => ({
  proofDate,
  validProof: false,
  technicalPending: true,
});

function userStreak(
  days: readonly StreakDayInput[],
  nowIso: string,
  daysOfWeek: readonly boolean[] = EVERY_DAY,
) {
  const input: UserStreakInput = { now: utc(nowIso), plan: { daysOfWeek }, days };
  return { input, result: evaluateUserStreakState(input) };
}

describe('User streak: per-user Season anchor', () => {
  it('charges a U-turn to the learner’s own Season window', () => {
    const days = [valid('2027-01-10'), valid('2027-01-11'), valid('2027-01-12'), valid('2027-01-14')];
    const now = utc('2027-01-14T06:30:00.000Z'); // 12:00 IST on 14 Jan 2027
    const anchored = evaluateUserStreakState({
      now,
      plan: { daysOfWeek: EVERY_DAY },
      days,
      anchor: '2027-01-10',
    });
    expect(anchored.currentStreak).toBe(4);
    expect(anchored.uTurnBySeason).toEqual({ 1: true });
    expect(anchored.uTurnUsed).toBe(true);
    expect(anchored.uTurnSeason).toBe(1);

    // With the legacy 25 Dec anchor the same missed day (13 Jan) falls in Season 4, not today's Season 5.
    const legacy = evaluateUserStreakState({ now, plan: { daysOfWeek: EVERY_DAY }, days });
    expect(legacy.currentStreak).toBe(4);
    expect(legacy.uTurnBySeason).toEqual({ 4: true });
    expect(legacy.uTurnUsed).toBe(false);
    expect(legacy.uTurnSeason).toBe(4);
  });
});

describe('User streak: scheduled days, rest days and cutoff', () => {
  it('a missed scheduled day pauses after its 04:00 IST cutoff, not before', () => {
    const days = [valid('2026-12-28')];
    // 03:59:59 IST on 30 Dec = 22:29:59 UTC on 29 Dec: 29 Dec is still open → active.
    expect(userStreak(days, '2026-12-29T21:59:59.000Z').result).toMatchObject({
      currentStreak: 1,
      state: 'active',
      uTurnUsed: false,
      uTurnSeason: null,
      comeback: false,
      lastCompletedDate: '2026-12-28',
    });
    // 04:00:00 IST on 30 Dec = 22:30:00 UTC on 29 Dec: 29 Dec closed without proof → paused.
    expect(userStreak(days, '2026-12-29T22:30:00.000Z').result).toMatchObject({
      currentStreak: 1,
      state: 'paused',
      lastCompletedDate: '2026-12-28',
    });
  });

  it('unscheduled weekdays / planned rest days are skipped, not broken', () => {
    const days = [valid('2026-12-25')]; // Friday
    // Sunday 27 Dec while Sat 26 + Sun 27 are rest days for a Mon–Fri plan.
    expect(userStreak(days, '2026-12-27T06:00:00.000Z', MON_FRI).result).toMatchObject({
      currentStreak: 1,
      state: 'active',
    });
    // Monday 28 Dec is open and not yet complete → still active.
    expect(userStreak(days, '2026-12-28T06:00:00.000Z', MON_FRI).result).toMatchObject({
      currentStreak: 1,
      state: 'active',
    });
    // Monday 28 Dec closed with no proof → paused.
    expect(userStreak(days, '2026-12-28T22:30:00.000Z', MON_FRI).result).toMatchObject({
      currentStreak: 1,
      state: 'paused',
    });
  });

  it('consecutive scheduled days increment; first proof starts at 1 with no Comeback despite earlier misses', () => {
    const scheduled = [valid('2026-12-25'), valid('2026-12-28'), valid('2026-12-29')];
    // 04:00 IST on Wed 30 Dec: Mon–Fri plan, 30 Dec is open and not yet complete → still active.
    expect(userStreak(scheduled, '2026-12-29T22:30:00.000Z', MON_FRI).result).toMatchObject({
      currentStreak: 3,
      state: 'active',
      lastCompletedDate: '2026-12-29',
    });
    // 04:00 IST on Thu 31 Dec: Wed 30 Dec closed with no proof → paused.
    expect(userStreak(scheduled, '2026-12-30T22:30:00.000Z', MON_FRI).result).toMatchObject({
      currentStreak: 3,
      state: 'paused',
      lastCompletedDate: '2026-12-29',
    });
    // Only the first proof on 29 Dec: earlier scheduled days never formed a streak.
    const firstLate = userStreak([valid('2026-12-29')], '2026-12-29T06:00:00.000Z', EVERY_DAY).result;
    expect(firstLate).toMatchObject({
      currentStreak: 1,
      state: 'active',
      comeback: false,
      uTurnUsed: false,
    });
    expect(firstLate.uTurnBySeason).toEqual({});
  });
});

describe('User streak: U-turn repair (once per Season, charged to missed day’s Season, 2 calendar days)', () => {
  it('a proof within 1 day repairs a single missed scheduled day, continues streak, no Comeback', () => {
    // 25 valid, 26 missed, 27 valid (Season 1).
    const days = [valid('2026-12-25'), valid('2026-12-27')];
    const { result } = userStreak(days, '2026-12-27T06:00:00.000Z', EVERY_DAY);
    expect(result).toMatchObject({
      currentStreak: 2,
      state: 'active',
      comeback: false,
      uTurnUsed: true,
      uTurnSeason: 1,
      lastCompletedDate: '2026-12-27',
    });
    expect(result.uTurnBySeason).toEqual({ 1: true });
  });

  it('a repair inside the 2-calendar-day window with a rest day in between works; gap 3 resets', () => {
    // Mon/Tue/Thu/Fri plan: Mon 28 Dec valid, Tue 29 missed, Wed 30 rest, Thu 31 valid → gap 2.
    const gapTwo = userStreak(
      [valid('2026-12-28'), valid('2026-12-31')],
      '2026-12-31T06:00:00.000Z',
      MON_TUE_THU_FRI,
    ).result;
    expect(gapTwo).toMatchObject({
      currentStreak: 2,
      state: 'active',
      comeback: false,
      lastCompletedDate: '2026-12-31',
    });
    expect(gapTwo.uTurnBySeason).toEqual({ 1: true }); // missed 29 Dec belongs to Season 1

    // Mon/Thu plan: Thu 31 Dec valid, Mon 4 Jan missed, Thu 7 Jan valid → gap 3 calendar days → reset.
    const gapThree = userStreak(
      [valid('2026-12-31'), valid('2027-01-07')],
      '2027-01-07T06:00:00.000Z',
      MON_THU,
    ).result;
    expect(gapThree).toMatchObject({
      currentStreak: 1,
      state: 'active',
      comeback: true,
      lastCompletedDate: '2027-01-07',
    });
    expect(gapThree.uTurnBySeason).toEqual({});
    expect(gapThree.uTurnUsed).toBe(false);
  });

  it('U-turn repairs do not award Comeback; the streak continues from the prior count', () => {
    const days = [valid('2026-12-25'), valid('2026-12-27'), valid('2026-12-28'), valid('2026-12-29')];
    const result = userStreak(days, '2026-12-29T06:00:00.000Z', EVERY_DAY).result;
    expect(result).toMatchObject({
      currentStreak: 4,
      state: 'active',
      comeback: false,
      uTurnUsed: true,
      uTurnSeason: 1,
    });
    expect(result.uTurnBySeason).toEqual({ 1: true });
  });

  it('only once per Season: a second miss in the same Season resets and awards Comeback', () => {
    // 25 valid, 26 missed → repaired on 27; 28 valid; 29 missed → 30 cannot use Season 1 again.
    const days = [valid('2026-12-25'), valid('2026-12-27'), valid('2026-12-28'), valid('2026-12-30')];
    const result = userStreak(days, '2026-12-30T06:00:00.000Z', EVERY_DAY).result;
    expect(result).toMatchObject({
      currentStreak: 1,
      state: 'active',
      comeback: true,
      lastCompletedDate: '2026-12-30',
      uTurnSeason: 1, // most recent U-turn charged to Season 1 (26 Dec)
    });
    expect(result.uTurnBySeason).toEqual({ 1: true });
  });

  it('charges the U-turn to the missed day’s Season, including cross-Season resolution; next Season keeps its own', () => {
    // 29 Dec (Season 1 Day 5) missed; 30 Dec (Season 2 Day 1) proof within 1 day repairs it → charged to Season 1.
    const crossSeason = userStreak(
      [valid('2026-12-28'), valid('2026-12-30')],
      '2026-12-30T06:00:00.000Z',
      EVERY_DAY,
    );
    expect(crossSeason.result).toMatchObject({
      currentStreak: 2,
      state: 'active',
      comeback: false,
      uTurnUsed: false, // Season 2 still has its own U-turn
      uTurnSeason: 1,
    });
    expect(crossSeason.result.uTurnBySeason).toEqual({ 1: true });
    expect(uTurnUsedForSeason(crossSeason.input, 1)).toBe(true);
    expect(uTurnUsedForSeason(crossSeason.input, 2)).toBe(false);

    // 29 Dec missed (repaired 30 Dec, Season 1); 31 Dec missed (repaired 1 Jan, Season 2) → both Seasons' U-turns used.
    const bothSeasons = userStreak(
      [valid('2026-12-28'), valid('2026-12-30'), valid('2027-01-01')],
      '2027-01-01T06:00:00.000Z',
      EVERY_DAY,
    );
    expect(bothSeasons.result).toMatchObject({
      currentStreak: 3,
      state: 'active',
      comeback: false,
      uTurnUsed: true,
      uTurnSeason: 2,
    });
    expect(bothSeasons.result.uTurnBySeason).toEqual({ 1: true, 2: true });
    expect(uTurnUsedForSeason(bothSeasons.input, 1)).toBe(true);
    expect(uTurnUsedForSeason(bothSeasons.input, 2)).toBe(true);
  });

  it('2+ missed scheduled days resets on the next proof with Comeback, even within 2 days of the first miss', () => {
    const days = [valid('2026-12-25'), valid('2026-12-26'), valid('2026-12-29')];
    // Before the proof on 29 Dec (today 28 Dec): 27 Dec closed missed → paused at streak 2.
    expect(userStreak(days, '2026-12-28T06:00:00.000Z', EVERY_DAY).result).toMatchObject({
      currentStreak: 2,
      state: 'paused',
      comeback: false,
      lastCompletedDate: '2026-12-26', // future 29 Dec row ignored as of 28 Dec
    });
    // 27 and 28 both missed → 29 Dec proof resets to 1 and earns Comeback.
    const result = userStreak(days, '2026-12-29T06:00:00.000Z', EVERY_DAY).result;
    expect(result).toMatchObject({
      currentStreak: 1,
      state: 'active',
      comeback: true,
      lastCompletedDate: '2026-12-29',
      uTurnUsed: false,
    });
    expect(result.uTurnBySeason).toEqual({});
  });

  it('the reset proof gets Comeback; subsequent normal proofs continue without it', () => {
    // 26 + 27 missed → 28 resets to 1 with Comeback; 29 continues to 2 with no Comeback.
    const atReset = userStreak(
      [valid('2026-12-25'), valid('2026-12-28')],
      '2026-12-28T06:00:00.000Z',
      EVERY_DAY,
    ).result;
    expect(atReset).toMatchObject({ currentStreak: 1, comeback: true, lastCompletedDate: '2026-12-28' });

    const nextDay = userStreak(
      [valid('2026-12-25'), valid('2026-12-28'), valid('2026-12-29')],
      '2026-12-29T06:00:00.000Z',
      EVERY_DAY,
    ).result;
    expect(nextDay).toMatchObject({
      currentStreak: 2,
      state: 'active',
      comeback: false,
      lastCompletedDate: '2026-12-29',
    });
  });
});

describe('User streak: technical_pending and excluded proofs', () => {
  it('technical_pending is neutral: no break, no increment, no U-turn, not paused', () => {
    const days = [valid('2026-12-25'), valid('2026-12-26'), pending('2026-12-27'), valid('2026-12-28')];
    // As of 28 Dec with the 28 Dec proof omitted, the pending day keeps the streak intact.
    const before = userStreak(days.slice(0, 3), '2026-12-28T06:00:00.000Z', EVERY_DAY).result;
    expect(before).toMatchObject({
      currentStreak: 2,
      state: 'active',
      comeback: false,
      uTurnUsed: false,
      lastCompletedDate: '2026-12-26',
    });
    const after = userStreak(days, '2026-12-28T06:00:00.000Z', EVERY_DAY).result;
    expect(after).toMatchObject({
      currentStreak: 3,
      state: 'active',
      comeback: false,
      lastCompletedDate: '2026-12-28',
    });
    expect(after.uTurnBySeason).toEqual({});
  });

  it('Bonus never counts; a rest-day Bonus is neutral and a scheduled-day non-proof is a miss', () => {
    // Rest-day row (Sun 27 Dec) marked valid is ignored because the weekday is unscheduled.
    const restBonus = userStreak(
      [valid('2026-12-25'), valid('2026-12-27'), valid('2026-12-28')],
      '2026-12-29T06:00:00.000Z',
      MON_FRI,
    ).result;
    expect(restBonus).toMatchObject({ currentStreak: 2, state: 'active', lastCompletedDate: '2026-12-28' });

    // Scheduled day 26 Dec with no valid proof (e.g. only void/Bonus) → missed after cutoff.
    const onlyInvalid = userStreak(
      [valid('2026-12-25'), { proofDate: '2026-12-26', validProof: false }],
      '2026-12-27T06:00:00.000Z',
      EVERY_DAY,
    ).result;
    expect(onlyInvalid).toMatchObject({ currentStreak: 1, state: 'paused' });

    // A void/rejected day behaves as missed; a proof next day repairs it with the U-turn.
    const repaired = userStreak(
      [valid('2026-12-25'), valid('2026-12-27')],
      '2026-12-27T06:00:00.000Z',
      EVERY_DAY,
    ).result;
    expect(repaired).toMatchObject({ currentStreak: 2, state: 'active', comeback: false });
    expect(repaired.uTurnBySeason).toEqual({ 1: true });
  });

  it('countsForStreak: scored full/Rescue and needs_witness count; Bonus/void/rejected/failed do not', () => {
    const cases: [ProofStatus, ProofMode, boolean][] = [
      ['scored', 'full', true],
      ['scored', 'rescue', true],
      ['needs_witness', 'full', true],
      ['needs_witness', 'rescue', true],
      ['scored', 'bonus', false],
      ['needs_witness', 'bonus', false],
      ['void', 'full', false],
      ['rejected', 'full', false],
      ['failed', 'full', false],
      ['draft', 'full', false],
      ['uploaded', 'full', false],
      ['needs_witness', 'full', true],
    ];
    for (const [status, mode, expected] of cases) {
      expect(countsForStreak(status, mode), `${status}/${mode}`).toBe(expected);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Crew streak                                                          */
/* ------------------------------------------------------------------ */

function crewMember(
  id: string,
  validProofDates: readonly string[],
  daysOfWeek: readonly boolean[] = EVERY_DAY,
): CrewStreakMemberInput {
  return { id, daysOfWeek, validProofDates };
}

describe('Crew streak thresholds for 2–8 scheduled members', () => {
  it('ceil(0.6 × scheduledCount), min 1: 2→2, 3→2, 4→3, 5→3, 6→4, 7→5, 8→5', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(crewStreakThreshold)).toEqual([0, 1, 2, 2, 3, 3, 4, 5, 5]);
  });

  it('below threshold misses, at threshold meets, consecutive met days increment', () => {
    const now = utc('2026-12-29T06:00:00.000Z'); // today = 29 Dec (open)
    for (let size = 2; size <= 8; size += 1) {
      const threshold = crewStreakThreshold(size);
      const ids = Array.from({ length: size }, (_, i) => `m${i}`);
      const members = ids.map((id, index) => {
        const dates: string[] = [];
        if (index < threshold - 1) dates.push('2026-12-27'); // day 1 short by one
        if (index < threshold) dates.push('2026-12-28', '2026-12-29');
        return crewMember(id, dates);
      });
      const result = evaluateCrewStreak({ now, members });
      expect(result.days.map((d) => d.threshold), `size ${size}`).toEqual([threshold, threshold, threshold]);
      expect(result.days.map((d) => d.scheduledCount)).toEqual([size, size, size]);
      expect(result.days.map((d) => d.submittedCount)).toEqual([threshold - 1, threshold, threshold]);
      expect(result.days.map((d) => d.state)).toEqual(['missed', 'met', 'met']);
      expect(result.currentStreak).toBe(2);
    }
  });
});

describe('Crew streak evaluation', () => {
  it('an all-rest day (scheduledCount 0) is neutral: carries the streak, no increment or break', () => {
    const members = [
      crewMember('a', ['2026-12-25'], MON_FRI),
      crewMember('b', ['2026-12-25'], MON_FRI),
      crewMember('c', ['2026-12-25'], MON_FRI),
    ];
    // Fri 25 met; Sat 26 + Sun 27 all-rest neutral; Mon 28 open with no proof yet → pending.
    const open = evaluateCrewStreak({ now: utc('2026-12-28T06:00:00.000Z'), members, since: '2026-12-25' });
    expect(open.days.map((d) => [d.proofDate, d.state, d.threshold, d.streakAfter])).toEqual([
      ['2026-12-25', 'met', 2, 1],
      ['2026-12-26', 'neutral', 0, 1],
      ['2026-12-27', 'neutral', 0, 1],
      ['2026-12-28', 'pending', 2, 1],
    ]);
    expect(open.currentStreak).toBe(1);
    // Mon 28 closes without the threshold → missed → resets to 0.
    const closed = evaluateCrewStreak({
      now: utc('2026-12-28T22:30:00.000Z'), // 04:00 IST on 29 Dec
      members,
      since: '2026-12-25',
    });
    expect(closed.days.map((d) => d.state)).toEqual(['met', 'neutral', 'neutral', 'missed', 'pending']);
    expect(closed.currentStreak).toBe(0);
  });

  it('progressive day counts; today stays pending until met or closed', () => {
    const members = [
      crewMember('a', ['2026-12-27', '2026-12-28', '2026-12-29']),
      crewMember('b', ['2026-12-27', '2026-12-28']),
      crewMember('c', ['2026-12-28']), // only 1 submitted on 29th → below threshold 2, pending today
    ];
    const todayPending = evaluateCrewStreak({ now: utc('2026-12-29T06:00:00.000Z'), members });
    expect(todayPending.days.map((d) => [d.proofDate, d.submittedCount, d.state, d.streakAfter])).toEqual([
      ['2026-12-27', 2, 'met', 1],
      ['2026-12-28', 3, 'met', 2],
      ['2026-12-29', 1, 'pending', 2],
    ]);
    expect(todayPending.currentStreak).toBe(2);

    // Once today closes short of the threshold, it is missed and resets to 0.
    const todayMissed = evaluateCrewStreak({
      now: utc('2026-12-29T22:30:00.000Z'),
      members,
      since: '2026-12-27',
    });
    expect(todayMissed.days.map((d) => d.state)).toEqual(['met', 'met', 'missed', 'pending']);
    expect(todayMissed.currentStreak).toBe(0);
  });

  it('voided proofs are excluded; needs_witness counts provisionally; Bonus/rejected do not count', () => {
    type Row = { proofDate: string; status: ProofStatus; mode: ProofMode };
    const proofs: Record<string, Row[]> = {
      m1: [
        { proofDate: '2026-12-27', status: 'scored', mode: 'full' },
        { proofDate: '2026-12-28', status: 'scored', mode: 'full' },
      ],
      m2: [
        { proofDate: '2026-12-27', status: 'needs_witness', mode: 'full' }, // provisional counts
        { proofDate: '2026-12-28', status: 'void', mode: 'full' }, // excluded
      ],
      m3: [
        { proofDate: '2026-12-27', status: 'scored', mode: 'rescue' },
        { proofDate: '2026-12-28', status: 'scored', mode: 'bonus' }, // Bonus excluded
      ],
      m4: [
        { proofDate: '2026-12-27', status: 'rejected', mode: 'full' },
        { proofDate: '2026-12-28', status: 'rejected', mode: 'full' },
      ],
    };
    const members = Object.entries(proofs).map(([id, rows]) =>
      crewMember(
        id,
        rows.filter((row) => countsForStreak(row.status, row.mode)).map((row) => row.proofDate),
      ),
    );
    // 4 scheduled members → threshold 3. Day 1: m1 + m2 (needs_witness) + m3 (Rescue) = 3 → met.
    // Day 2: m1 only (m2 void, m3 Bonus, m4 rejected) = 1 → missed.
    const result = evaluateCrewStreak({
      now: utc('2026-12-29T06:00:00.000Z'), // today 29 Dec open; 28 Dec closed
      members,
      since: '2026-12-27',
    });
    expect(result.days.map((d) => [d.proofDate, d.threshold, d.submittedCount, d.state, d.streakAfter])).toEqual([
      ['2026-12-27', 3, 3, 'met', 1],
      ['2026-12-28', 3, 1, 'missed', 0],
      ['2026-12-29', 3, 0, 'pending', 0],
    ]);
    expect(result.days[0].submittedMemberIds).toEqual(['m1', 'm2', 'm3']);
    expect(result.days[1].submittedMemberIds).toEqual(['m1']);
    expect(result.currentStreak).toBe(0);
  });

  it('scheduled denominator excludes members on planned rest that weekday', () => {
    // 4 members: a, b on Mon–Fri; c, d every day. On Sat 26 Dec only c, d scheduled → threshold 2.
    const members = [
      crewMember('a', ['2026-12-28'], MON_FRI),
      crewMember('b', ['2026-12-28'], MON_FRI),
      crewMember('c', ['2026-12-26'], EVERY_DAY),
      crewMember('d', ['2026-12-26'], EVERY_DAY),
    ];
    const result = evaluateCrewStreak({
      now: utc('2026-12-28T06:00:00.000Z'),
      members,
      since: '2026-12-26',
    });
    expect(result.days.map((d) => [d.proofDate, d.scheduledCount, d.threshold, d.submittedCount, d.state])).toEqual([
      ['2026-12-26', 2, 2, 2, 'met'], // Sat: c,d scheduled; a,b on rest are excluded from the denominator
      ['2026-12-27', 2, 2, 0, 'missed'], // Sun: c,d scheduled, nobody submitted
      ['2026-12-28', 4, 3, 2, 'pending'], // Mon: all 4 scheduled, only a,b submitted today
    ]);
  });

  it('voiding a previously counted proof recomputes the Crew streak', () => {
    // 3 members, threshold 2. Day 1 met by m1,m2,m3. Day 2 met by m1,m2. Day 3 (today) met by m1,m2.
    const base = [
      crewMember('m1', ['2026-12-27', '2026-12-28', '2026-12-29']),
      crewMember('m2', ['2026-12-27', '2026-12-28', '2026-12-29']),
      crewMember('m3', ['2026-12-27']),
    ];
    const met = evaluateCrewStreak({ now: utc('2026-12-29T06:00:00.000Z'), members: base });
    expect(met.currentStreak).toBe(3);

    // m2's Day-2 proof (28 Dec) is voided → Day 2 has only m1 → missed → streak resets; Day 3 then goes 0 → 1.
    const afterVoid = base.map((m) =>
      m.id === 'm2'
        ? { ...m, validProofDates: m.validProofDates.filter((date) => date !== '2026-12-28') }
        : m,
    );
    const recomputed = evaluateCrewStreak({ now: utc('2026-12-29T06:00:00.000Z'), members: afterVoid });
    expect(recomputed.days.map((d) => d.state)).toEqual(['met', 'missed', 'met']);
    expect(recomputed.days.map((d) => d.streakAfter)).toEqual([1, 0, 1]);
    expect(recomputed.currentStreak).toBe(1);
  });

  it('empty Crew / no valid proofs yields a zero streak', () => {
    expect(evaluateCrewStreak({ now: utc('2026-12-29T06:00:00.000Z'), members: [] })).toEqual({
      currentStreak: 0,
      days: [],
    });
    const none = evaluateCrewStreak({
      now: utc('2026-12-29T06:00:00.000Z'),
      members: [crewMember('a', []), crewMember('b', [])],
    });
    expect(none).toEqual({ currentStreak: 0, days: [] });
  });
});
