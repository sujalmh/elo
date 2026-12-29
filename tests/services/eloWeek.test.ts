import { describe, expect, it } from 'vitest';
import { buildEloWeek } from '@/lib/services/eloWeek';

const MON_FRI = [false, true, true, true, true, true, false];

describe('buildEloWeek', () => {
  it('maps signed ledger deltas to Mon..Sun days and marks the reference day', () => {
    const week = buildEloWeek('2026-12-29', MON_FRI, {
      '2026-12-28': 15,
      '2026-12-29': 25,
    });
    expect(week).not.toBeNull();
    expect(week!.map((day) => day.state)).toEqual([
      'rated',
      'rated',
      'upcoming',
      'upcoming',
      'upcoming',
      'rest',
      'rest',
    ]);
    expect(week![0]).toMatchObject({ dayIndex: 0, state: 'rated', delta: 15 });
    expect(week![1]).toMatchObject({ dayIndex: 1, state: 'rated', delta: 25, today: true });
    expect(week![2].delta).toBeNull();
  });

  it('keeps negative proof deltas and sums multiple rows for the same day', () => {
    const week = buildEloWeek(
      '2026-12-31',
      [true, true, true, true, true, true, true],
      {
        '2026-12-28': 11,
        '2026-12-29': 1,
        '2026-12-30': -5,
        '2026-12-31': -10,
      },
      { markToday: true },
    );
    expect(week!.slice(0, 4).map((day) => day.delta)).toEqual([11, 1, -5, -10]);
    expect(week![3]).toMatchObject({ state: 'rated', delta: -10, today: true });
    expect(week![4]).toMatchObject({ state: 'upcoming', delta: null });

    const summed = buildEloWeek('2026-12-29', MON_FRI, {
      '2026-12-29': 18,
    });
    expect(summed![1].delta).toBe(18);
  });

  it('separates missed scheduled days, rest days and today without proof', () => {
    const week = buildEloWeek('2026-12-29', MON_FRI, {}, { markToday: true });
    expect(week!.map((day) => day.state)).toEqual([
      'missed',
      'today',
      'upcoming',
      'upcoming',
      'upcoming',
      'rest',
      'rest',
    ]);
    const cardStyle = buildEloWeek('2026-12-29', MON_FRI, {});
    expect(cardStyle![1]).toMatchObject({ state: 'flat', delta: null, today: true });
  });

  it('returns null for invalid dates or schedules', () => {
    expect(buildEloWeek('not-a-date', MON_FRI, {})).toBeNull();
    expect(buildEloWeek('2026-12-29', [true, false], {})).toBeNull();
    expect(buildEloWeek('2026-12-29', null, {})).toBeNull();
  });
});
