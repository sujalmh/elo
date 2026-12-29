import { describe, expect, it } from 'vitest';
import {
  buildShareWeek,
  parseProofDateMs,
  weekRangeForProofDate,
} from '@/lib/services/shareWeek';

// 0 = Sunday ... 6 = Saturday matches HabitPlan.daysOfWeek.
const MON_TO_SAT: boolean[] = [false, true, true, true, true, true, true];

describe('share card week strip', () => {
  it('finds the Monday to Sunday range for a proof date', () => {
    expect(weekRangeForProofDate('2026-12-26')).toEqual({
      start: '2026-12-21',
      end: '2026-12-27',
      proofMs: Date.UTC(2026, 11, 26),
    });
    expect(weekRangeForProofDate('2026-12-21')?.start).toBe('2026-12-21');
    expect(weekRangeForProofDate('2026-12-27')?.start).toBe('2026-12-21');
    expect(weekRangeForProofDate('not-a-date')).toBeNull();
    expect(parseProofDateMs('2026-02-30')).toBeNull();
  });

  it('marks practised, missed, rest and upcoming days around the proof day', () => {
    // Week of Mon 21 Dec 2026. Scheduled Tue..Sat (Monday is a rest day).
    const days = [false, false, true, true, true, true, true];
    const week = buildShareWeek('2026-12-26', days, {
      '2026-12-23': 30,
      '2026-12-24': 15,
      '2026-12-25': 30,
    });
    expect(week).toEqual([
      { dayIndex: 0, state: 'rest' }, // Mon 21, unscheduled
      { dayIndex: 1, state: 'missed' }, // Tue 22, scheduled, no minutes
      { dayIndex: 2, state: 'practised' }, // Wed 23
      { dayIndex: 3, state: 'practised' }, // Thu 24
      { dayIndex: 4, state: 'practised' }, // Fri 25
      { dayIndex: 5, state: 'practised' }, // Sat 26, proof day
      { dayIndex: 6, state: 'upcoming' }, // Sun 27
    ]);
  });

  it('counts the proof day as practised even when minutes are missing', () => {
    const week = buildShareWeek('2026-12-26', MON_TO_SAT, new Map());
    expect(week?.map((cell) => cell.state)).toEqual([
      'missed',
      'missed',
      'missed',
      'missed',
      'missed',
      'practised',
      'upcoming',
    ]);
  });

  it('marks unscheduled past days as rest and day after as upcoming on Monday proofs', () => {
    const days = [false, true, false, false, true, true, false]; // Mon, Thu, Fri only
    const week = buildShareWeek('2026-12-21', days, { '2026-12-21': 20 });
    expect(week?.map((cell) => cell.state)).toEqual([
      'practised',
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
    const laterWeek = buildShareWeek('2026-12-27', days, { '2026-12-21': 20 });
    expect(laterWeek?.map((cell) => cell.state)).toEqual([
      'practised',
      'rest',
      'rest',
      'missed',
      'missed',
      'rest',
      'practised',
    ]);
  });

  it('returns null when the plan or proof date is malformed', () => {
    expect(buildShareWeek('2026-12-26', [], {})).toBeNull();
    expect(buildShareWeek('bad', MON_TO_SAT, {})).toBeNull();
  });
});
