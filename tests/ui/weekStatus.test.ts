import { describe, expect, it } from 'vitest';
import { weekStatusCells, type WeekStatusSkill } from '../../mobile/src/lib/weekStatus';

/* Mon..Fri schedule, Sat/Sun off (index 0 = Sunday). */
const WEEKDAY_PLAN = [false, true, true, true, true, true, false];

function skill(overrides: Partial<WeekStatusSkill> & { weekMinutes?: number[] } = {}): WeekStatusSkill {
  return {
    plan: { daysOfWeek: WEEKDAY_PLAN, minutesTarget: 20, preferredTime: '19:30' } as WeekStatusSkill['plan'],
    weekMinutes: [0, 0, 0, 0, 0, 0, 0],
    todayCheckinId: null,
    todayHasProof: false,
    ...overrides,
  };
}

describe('weekStatusCells', () => {
  it('anchors the strip on the Monday..Sunday week containing proofDate', () => {
    /* Monday 2026-12-28: week = Mon 28 .. Sun Jan 3. */
    const cells = weekStatusCells(skill(), '2026-12-28');
    expect(cells).toHaveLength(7);
    expect(cells.map((c) => c.weekday)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(cells[0].dayIndex).toBe(0);
    expect(cells[6].dayIndex).toBe(6);
  });

  it('marks today pending as today, today logged as today-done, and future days upcoming/rest', () => {
    const pending = weekStatusCells(skill(), '2026-12-28');
    expect(pending.map((c) => c.state)).toEqual([
      'today',
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
      'rest',
      'rest',
    ]);

    const done = weekStatusCells(skill({ todayCheckinId: 'checkin-1' }), '2026-12-28');
    expect(done[0].state).toBe('today-done');

    const proofDone = weekStatusCells(skill({ todayHasProof: true }), '2026-12-28');
    expect(proofDone[0].state).toBe('today-done');
  });

  it('marks past scheduled days as done (minutes > 0) or missed (0 minutes) and off days as rest', () => {
    /* Wednesday 2026-12-30: weekMinutes index 6 = today (Wed), 5 = Tue, 4 = Mon. */
    const wednesday = skill({
      weekMinutes: [0, 0, 0, 0, 30, 0, 0],
      todayHasProof: true,
    });
    const cells = weekStatusCells(wednesday, '2026-12-30');
    expect(cells.map((c) => c.state)).toEqual([
      'done', // Mon 30 min
      'missed', // Tue scheduled, 0 min
      'today-done', // Wed proof today
      'upcoming', // Thu
      'upcoming', // Fri
      'rest', // Sat off
      'rest', // Sun off
    ]);
    expect(cells[0].minutes).toBe(30);
    expect(cells[1].minutes).toBe(0);
  });

  it('shows today as rest when not scheduled, or today pending when scheduled', () => {
    /* Saturday 2027-01-02: week = Mon Dec 28 .. Sun Jan 3; WEEKDAY_PLAN has Saturday off. */
    const satOff = skill({ weekMinutes: [0, 0, 0, 0, 0, 0, 0] });
    expect(weekStatusCells(satOff, '2027-01-02')[5].state).toBe('rest');

    const satOn = skill({
      plan: {
        daysOfWeek: [false, true, true, true, true, true, true],
        minutesTarget: 20,
        preferredTime: '19:30',
      } as WeekStatusSkill['plan'],
    });
    expect(weekStatusCells(satOn, '2027-01-02')[5].state).toBe('today');
  });

  it('ignores weekMinutes outside the trailing 7 proof days', () => {
    /* Monday 2026-12-28: earlier week days are future / rest, never done. */
    const cells = weekStatusCells(skill({ weekMinutes: [99, 99, 99, 99, 99, 99, 0] }), '2026-12-28');
    expect(cells[0].state).toBe('today');
    expect(cells[1].state).toBe('upcoming');
    expect(cells[5].state).toBe('rest');
  });
});
