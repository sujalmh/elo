import { describe, expect, it } from 'vitest';
import {
  addDays,
  cutoffAt,
  dayOfWeekFor,
  daysBetween,
  eventForIssueNo,
  eventForProofDate,
  isProofDateClosed,
  isScheduledOn,
  issueDateFor,
  issueNoFor,
  proofDateFor,
  proofDayStartAt,
  seasonDayFor,
  seasonNoFor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import { EVERY_DAY, MON_FRI, S1, S2 } from './helpers';

const at = (iso: string) => new Date(iso);

describe('Proof Day boundary (04:00 IST = 22:30 UTC previous day)', () => {
  it('03:59:59 IST still belongs to the previous Proof Day', () => {
    expect(proofDateFor(at('2026-12-24T22:29:59.000Z'))).toBe('2026-12-24');
    expect(proofDateFor(at('2026-12-24T22:29:59.999Z'))).toBe('2026-12-24');
    expect(proofDateFor(at('2026-12-25T22:29:59.000Z'))).toBe('2026-12-25');
  });

  it('04:00:00 IST starts the new Proof Day', () => {
    expect(proofDateFor(at('2026-12-24T22:30:00.000Z'))).toBe('2026-12-25');
    expect(proofDateFor(at('2026-12-25T22:30:00.000Z'))).toBe('2026-12-26');
    expect(proofDateFor(at('2026-12-28T22:30:00.000Z'))).toBe('2026-12-29');
  });

  it('a late proof after 04:00 IST rolls to the next Proof Day / Issue', () => {
    const before = at('2026-12-29T22:29:59.000Z'); // 03:59:59 IST on 30 Dec
    const after = at('2026-12-29T22:30:00.000Z'); // 04:00:00 IST on 30 Dec
    expect(proofDateFor(before)).toBe('2026-12-29');
    expect(issueNoFor(proofDateFor(before))).toBe(5);
    expect(proofDateFor(after)).toBe('2026-12-30');
    expect(issueNoFor(proofDateFor(after))).toBe(6);
    expect(eventForProofDate(proofDateFor(after))).toBe('teach_it');
  });

  it('cutoff and start instants', () => {
    expect(proofDayStartAt('2026-12-25').toISOString()).toBe('2026-12-24T22:30:00.000Z');
    expect(cutoffAt('2026-12-25').toISOString()).toBe('2026-12-25T22:30:00.000Z');
    expect(cutoffAt('2026-12-29').toISOString()).toBe('2026-12-29T22:30:00.000Z');
  });

  it('isProofDateClosed is false at 03:59:59 IST and true at 04:00:00 IST', () => {
    const date = '2026-12-25';
    expect(isProofDateClosed(date, at('2026-12-25T22:29:59.000Z'))).toBe(false);
    expect(isProofDateClosed(date, at('2026-12-25T22:29:59.999Z'))).toBe(false);
    expect(isProofDateClosed(date, at('2026-12-25T22:30:00.000Z'))).toBe(true);
    expect(isProofDateClosed(date, at('2026-12-26T10:00:00.000Z'))).toBe(true);
  });
});

describe('Issues, Seasons and events', () => {
  it('Issue #1 = 25 Dec 2026 and increments daily across the new year', () => {
    expect(issueNoFor('2026-12-25')).toBe(1);
    expect(issueNoFor('2026-12-26')).toBe(2);
    expect(issueNoFor('2026-12-29')).toBe(5);
    expect(issueNoFor('2026-12-30')).toBe(6);
    expect(issueNoFor('2026-12-31')).toBe(7);
    expect(issueNoFor('2027-01-01')).toBe(8);
    expect(issueNoFor('2027-01-03')).toBe(10);
    expect(issueNoFor('2027-01-04')).toBe(11);
    expect(issueDateFor(1)).toBe('2026-12-25');
    expect(issueDateFor(6)).toBe('2026-12-30');
  });

  it('5-day Seasons: Season 1 = Issues 1–5, Season 2 = Issues 6–10, Season 3 starts at Issue 11', () => {
    expect([1, 2, 3, 4, 5].map(seasonNoFor)).toEqual([1, 1, 1, 1, 1]);
    expect([6, 7, 8, 9, 10].map(seasonNoFor)).toEqual([2, 2, 2, 2, 2]);
    expect(seasonNoFor(11)).toBe(3);
    expect([1, 2, 3, 4, 5, 6, 7, 10].map(seasonDayFor)).toEqual([1, 2, 3, 4, 5, 1, 2, 5]);
  });

  it('event by Season day: Teach It, Tricky Bit, From Memory, Remix, Before & After', () => {
    expect(S1.map(eventForProofDate)).toEqual([
      'teach_it',
      'tricky_bit',
      'from_memory',
      'remix',
      'before_after',
    ]);
    expect(S2.map(eventForProofDate)).toEqual([
      'teach_it',
      'tricky_bit',
      'from_memory',
      'remix',
      'before_after',
    ]);
    expect(eventForIssueNo(8)).toBe('from_memory');
    expect(eventForIssueNo(11)).toBe('teach_it');
  });

  it('seasonProofDatesFor returns the five Proof Dates of the containing Season', () => {
    expect(seasonProofDatesFor('2026-12-25')).toEqual([...S1]);
    expect(seasonProofDatesFor('2026-12-29')).toEqual([...S1]);
    expect(seasonProofDatesFor('2026-12-30')).toEqual([...S2]);
    expect(seasonProofDatesFor('2027-01-01')).toEqual([...S2]);
  });

  it('date arithmetic crosses month and year boundaries', () => {
    expect(addDays('2026-12-29', 1)).toBe('2026-12-30');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(daysBetween('2026-12-25', '2026-12-29')).toBe(4);
    expect(daysBetween('2026-12-29', '2026-12-30')).toBe(1);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
  });
});

describe('weekday helper (0 = Sunday … 6 = Saturday)', () => {
  it('matches JS getUTCDay for the Proof Dates', () => {
    expect(S1.map(dayOfWeekFor)).toEqual([5, 6, 0, 1, 2]); // Fri, Sat, Sun, Mon, Tue
    expect(dayOfWeekFor('2026-12-30')).toBe(3); // Wed
    expect(dayOfWeekFor('2027-01-01')).toBe(5); // Fri
  });

  it('Mon–Fri plan schedules Fri 25 and Mon 28, not Sat 26 / Sun 27', () => {
    expect(isScheduledOn('2026-12-25', MON_FRI)).toBe(true);
    expect(isScheduledOn('2026-12-26', MON_FRI)).toBe(false);
    expect(isScheduledOn('2026-12-27', MON_FRI)).toBe(false);
    expect(isScheduledOn('2026-12-28', MON_FRI)).toBe(true);
    expect(isScheduledOn('2026-12-29', MON_FRI)).toBe(true);
    expect(isScheduledOn('2026-12-27', EVERY_DAY)).toBe(true);
  });
});
