import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEASON_ANCHOR,
  addDays,
  cutoffAt,
  dayOfWeekFor,
  daysBetween,
  eventForIssueNo,
  eventForProofDate,
  isProofDateClosed,
  isScheduledOn,
  isValidProofDate,
  issueDateFor,
  issueNoFor,
  proofDateFor,
  proofDayStartAt,
  resolveSeasonAnchor,
  seasonClockFor,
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

describe('per-user Season anchor (new learner starts at Day 1)', () => {
  const anchor = '2027-01-10';

  it('Day 1..5 → Teach It, Tricky Bit, From Memory, Remix, Before & After, then Season 2 Day 1', () => {
    const days = [0, 1, 2, 3, 4].map((i) => addDays(anchor, i));
    expect(days.map((d) => issueNoFor(anchor, d))).toEqual([1, 2, 3, 4, 5]);
    expect(days.map((d) => eventForProofDate(anchor, d))).toEqual([
      'teach_it',
      'tricky_bit',
      'from_memory',
      'remix',
      'before_after',
    ]);
    expect(days.map((d) => seasonNoFor(issueNoFor(anchor, d)))).toEqual([1, 1, 1, 1, 1]);
    expect(days.map((d) => seasonDayFor(issueNoFor(anchor, d)))).toEqual([1, 2, 3, 4, 5]);

    const season2Day1 = addDays(anchor, 5);
    expect(issueNoFor(anchor, season2Day1)).toBe(6);
    expect(seasonNoFor(6)).toBe(2);
    expect(seasonDayFor(6)).toBe(1);
    expect(eventForProofDate(anchor, season2Day1)).toBe('teach_it');
    expect(issueDateFor(anchor, 6)).toBe(season2Day1);
    expect(seasonProofDatesFor(anchor, season2Day1)).toEqual(
      [0, 1, 2, 3, 4].map((i) => addDays(season2Day1, i)),
    );
    expect(seasonProofDatesFor(anchor, addDays(anchor, 11))).toEqual(
      [0, 1, 2, 3, 4].map((i) => addDays(anchor, 10 + i)),
    );
  });

  it('keeps days 1..5 in the anchored Season and starts Season 2 on day 6', () => {
    expect(seasonProofDatesFor(anchor, anchor)).toEqual([0, 1, 2, 3, 4].map((i) => addDays(anchor, i)));
    expect(seasonProofDatesFor(anchor, addDays(anchor, 4))).toEqual(
      [0, 1, 2, 3, 4].map((i) => addDays(anchor, i)),
    );
    expect(seasonNoFor(issueNoFor(anchor, addDays(anchor, 4)))).toBe(1);
    expect(seasonNoFor(issueNoFor(anchor, addDays(anchor, 5)))).toBe(2);
  });

  it('clamps days before the anchor to Issue 1 / Season 1 defensively', () => {
    const before = addDays(anchor, -3);
    expect(issueNoFor(anchor, before)).toBe(1);
    expect(seasonDayFor(issueNoFor(anchor, before))).toBe(1);
    expect(eventForProofDate(anchor, before)).toBe('teach_it');
    expect(seasonProofDatesFor(anchor, before)).toEqual([0, 1, 2, 3, 4].map((i) => addDays(anchor, i)));
  });

  it('seasonClockFor gives a brand-new learner Day 1 (Issue 1, Season 1, Teach It) and keeps demo users on Dec 25', () => {
    expect(seasonClockFor(anchor, anchor)).toEqual({
      anchor,
      issueNo: 1,
      seasonNo: 1,
      seasonDay: 1,
      event: 'teach_it',
    });
    expect(seasonClockFor(anchor, addDays(anchor, 2))).toMatchObject({
      issueNo: 3,
      seasonNo: 1,
      seasonDay: 3,
      event: 'from_memory',
    });
    expect(seasonClockFor(anchor, addDays(anchor, 5))).toMatchObject({
      issueNo: 6,
      seasonNo: 2,
      seasonDay: 1,
      event: 'teach_it',
    });
    // Demo users stay anchored at 2026-12-25 (worked example: 27 Dec = Day 3 From Memory).
    expect(seasonClockFor('2026-12-25', '2026-12-27')).toMatchObject({
      issueNo: 3,
      seasonNo: 1,
      seasonDay: 3,
      event: 'from_memory',
    });
    // Legacy one-argument signatures still default to 2026-12-25.
    expect(issueNoFor('2026-12-27')).toBe(3);
    expect(eventForProofDate('2026-12-27')).toBe('from_memory');
    expect(seasonProofDatesFor('2026-12-27')).toEqual([...S1]);
  });

  it('resolveSeasonAnchor falls back to the legacy anchor for missing or malformed values', () => {
    expect(resolveSeasonAnchor(anchor)).toBe(anchor);
    expect(resolveSeasonAnchor(null)).toBe(DEFAULT_SEASON_ANCHOR);
    expect(resolveSeasonAnchor(undefined)).toBe(DEFAULT_SEASON_ANCHOR);
    expect(resolveSeasonAnchor('')).toBe(DEFAULT_SEASON_ANCHOR);
    expect(resolveSeasonAnchor('2027-02-30')).toBe(DEFAULT_SEASON_ANCHOR);
    expect(resolveSeasonAnchor('not-a-date')).toBe(DEFAULT_SEASON_ANCHOR);
    expect(isValidProofDate('2027-01-10')).toBe(true);
    expect(isValidProofDate('2027-13-01')).toBe(false);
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
