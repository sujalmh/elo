import { describe, expect, it } from 'vitest';
import {
  parseProofDateUtcMs,
  weekStatusCells,
  type WeekStatusSkill,
} from '@/components/today/weekStatus';
import {
  weekStatusCells as mobileWeekStatusCells,
  type WeekStatusSkill as MobileWeekStatusSkill,
} from '../../mobile/src/lib/weekStatus';

/* Mon..Fri schedule, Sat/Sun off (index 0 = Sunday). */
const WEEKDAY_PLAN = [false, true, true, true, true, true, false];

function skill(overrides: Partial<WeekStatusSkill> = {}): WeekStatusSkill {
  return {
    plan: {
      daysOfWeek: WEEKDAY_PLAN,
      minutesTarget: 20,
      preferredTime: '19:30',
    } as WeekStatusSkill['plan'],
    weekMinutes: [0, 0, 0, 0, 0, 0, 0],
    todayCheckinId: null,
    todayHasProof: false,
    ...overrides,
  };
}

describe('web weekStatusCells (Today week strip)', () => {
  it('parses strict YYYY-MM-DD dates to UTC midnight', () => {
    expect(parseProofDateUtcMs('2026-12-28')).toBe(Date.UTC(2026, 11, 28));
    expect(parseProofDateUtcMs('2026-02-30')).toBeNull();
    expect(parseProofDateUtcMs('not-a-date')).toBeNull();
    expect(parseProofDateUtcMs(null)).toBeNull();
  });

  it('anchors the strip on the Monday to Sunday week containing proofDate', () => {
    const cells = weekStatusCells(skill(), '2026-12-28');
    expect(cells).toHaveLength(7);
    expect(cells.map((cell) => cell.weekday)).toEqual([1, 2, 3, 4, 5, 6, 0]);
    expect(cells[0].dayIndex).toBe(0);
    expect(cells[6].dayIndex).toBe(6);
  });

  it('marks today, done, missed, rest and upcoming days', () => {
    const wednesday = skill({ weekMinutes: [0, 0, 0, 0, 30, 0, 0], todayHasProof: true });
    const cells = weekStatusCells(wednesday, '2026-12-30');
    expect(cells.map((cell) => cell.state)).toEqual([
      'done',
      'missed',
      'today-done',
      'upcoming',
      'upcoming',
      'rest',
      'rest',
    ]);
    expect(cells[0].minutes).toBe(30);
    expect(cells[1].minutes).toBe(0);
  });

  it('counts a check-in or proof today as today-done even before minutes sync', () => {
    expect(weekStatusCells(skill({ todayCheckinId: 'checkin-1' }), '2026-12-28')[0].state).toBe(
      'today-done',
    );
    expect(weekStatusCells(skill({ todayHasProof: true }), '2026-12-28')[0].state).toBe('today-done');
  });

  it('treats today as rest when unscheduled, and keeps rest days as rest', () => {
    expect(weekStatusCells(skill(), '2027-01-02')[5].state).toBe('rest');
    const satOn = skill({
      plan: {
        daysOfWeek: [false, true, true, true, true, true, true],
        minutesTarget: 20,
        preferredTime: '19:30',
      } as WeekStatusSkill['plan'],
    });
    expect(weekStatusCells(satOn, '2027-01-02')[5].state).toBe('today');
  });

  it('stays in lockstep with the shared mobile helper across sample weeks', () => {
    const samples = [
      skill(),
      skill({ todayCheckinId: 'c1', weekMinutes: [0, 0, 0, 0, 0, 0, 20] }),
      skill({ weekMinutes: [10, 0, 25, 0, 0, 5, 0], todayHasProof: true }),
    ];
    for (const sample of samples) {
      for (const date of ['2026-12-28', '2026-12-30', '2027-01-02', '2027-01-03']) {
        expect(weekStatusCells(sample, date)).toEqual(
          mobileWeekStatusCells(sample as unknown as MobileWeekStatusSkill, date),
        );
      }
    }
  });
});
