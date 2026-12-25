import { describe, expect, it } from 'vitest';
import {
  ICS_BYDAY,
  REMINDER_FILENAME,
  buildReminderIcs,
  escapeIcsText,
  foldIcsLine,
  formatIcsUtc,
  nextReminderOccurrence,
  reminderUid,
  rruleByDay,
  type ReminderIcsInput,
} from '@/lib/services/ics';

const IST_OFFSET_MS = 330 * 60_000;
const MON_FRI = [false, true, true, true, true, true, false];
const ALL_DAYS = [true, true, true, true, true, true, true];
const SUNDAY_ONLY = [true, false, false, false, false, false, false];
const SATURDAY_ONLY = [false, false, false, false, false, false, true];

/** Build a UTC instant from an Asia/Kolkata wall-clock time (fixed +05:30). */
function ist(year: number, month: number, day: number, hour: number, minute: number, second = 0): Date {
  return new Date(Date.UTC(year, month - 1, day, hour, minute, second) - IST_OFFSET_MS);
}

function baseInput(overrides: Partial<ReminderIcsInput> = {}): ReminderIcsInput {
  return {
    userId: 'user-1',
    skillId: 'skill-1',
    skillName: 'Guitar',
    daysOfWeek: MON_FRI,
    minutesTarget: 20,
    preferredTime: '07:00',
    appUrl: 'https://elo.example',
    now: ist(2026, 12, 25, 6, 30), // Friday 06:30 IST, before 07:00
    ...overrides,
  };
}

/** Unfold an iCalendar content line (CRLF + single space → nothing). */
function unfold(ics: string): string[] {
  return ics.replace(/\r\n[ \t]/g, '').split('\r\n').filter((line) => line !== '');
}

describe('formatIcsUtc', () => {
  it('formats UTC date-times as YYYYMMDDTHHMMSSZ', () => {
    expect(formatIcsUtc(new Date('2026-12-25T04:30:05Z'))).toBe('20261225T043005Z');
    expect(formatIcsUtc(new Date('2027-01-02T00:00:00Z'))).toBe('20270102T000000Z');
  });
});

describe('escapeIcsText (RFC 5545 §3.3.11)', () => {
  it('escapes backslash, semicolon, comma and newlines', () => {
    expect(escapeIcsText('a\\b;c,d')).toBe('a\\\\b\\;c\\,d');
    expect(escapeIcsText('line1\nline2')).toBe('line1\\nline2');
    expect(escapeIcsText('line1\r\nline2\rline3')).toBe('line1\\nline2\\nline3');
    expect(escapeIcsText('plain text')).toBe('plain text');
  });

  it('does not double-escape the backslash it introduces for newlines', () => {
    expect(escapeIcsText('a\\b\nc')).toBe('a\\\\b\\nc');
  });
});

describe('foldIcsLine (RFC 5545 §3.1)', () => {
  it('leaves lines of 75 octets or fewer untouched', () => {
    const line = 'SUMMARY:' + 'a'.repeat(67); // 75 bytes
    expect(Buffer.byteLength(line, 'utf8')).toBe(75);
    expect(foldIcsLine(line)).toBe(line);
  });

  it('folds longer lines at 75 octets with CRLF + space continuation', () => {
    const line = 'SUMMARY:' + 'a'.repeat(100); // 108 bytes
    const folded = foldIcsLine(line);
    const physical = folded.split('\r\n');
    expect(physical.length).toBe(2);
    // First line: exactly 75 octets; continuation line starts with a space and is <= 75 octets.
    expect(Buffer.byteLength(physical[0], 'utf8')).toBe(75);
    expect(physical[1].startsWith(' ')).toBe(true);
    expect(Buffer.byteLength(physical[1], 'utf8')).toBeLessThanOrEqual(75);
    // Unfolding (CRLF + single space → nothing) restores the original content line.
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });

  it('never splits a multi-byte UTF-8 character across lines', () => {
    const line = 'SUMMARY:' + 'ಕನ್ನಡ ಅಭ್ಯಾಸ '.repeat(10); // 3-byte code points
    const folded = foldIcsLine(line);
    const physical = folded.split('\r\n');
    expect(physical.length).toBeGreaterThan(1);
    for (const segment of physical) {
      expect(Buffer.byteLength(segment, 'utf8')).toBeLessThanOrEqual(75);
      // Round-trips cleanly: no replacement character from a cut sequence.
      expect(Buffer.from(segment, 'utf8').toString('utf8')).toBe(segment);
      expect(segment).not.toContain('\uFFFD');
    }
    expect(folded.replace(/\r\n /g, '')).toBe(line);
  });

  it('handles exactly one octet past the limit', () => {
    const line = 'x'.repeat(76);
    const physical = foldIcsLine(line).split('\r\n');
    expect(physical).toEqual(['x'.repeat(75), ' x']);
  });
});

describe('rruleByDay', () => {
  it('uses 0 = Sunday … 6 = Saturday and canonical SU..SA order', () => {
    expect(ICS_BYDAY).toEqual(['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']);
    expect(rruleByDay([false, true, true, true, true, true, false])).toBe('MO,TU,WE,TH,FR');
    expect(rruleByDay([true, true, true, true, true, true, true])).toBe('SU,MO,TU,WE,TH,FR,SA');
    expect(rruleByDay([true, false, false, false, false, false, true])).toBe('SU,SA');
    expect(rruleByDay([false, false, false, false, false, false, true])).toBe('SA');
    expect(rruleByDay([false, false, true, false, false, false, false])).toBe('TU');
  });
});

describe('nextReminderOccurrence', () => {
  it('picks today when today is scheduled and IST time is before preferred time', () => {
    const occ = nextReminderOccurrence(MON_FRI, '07:00', ist(2026, 12, 25, 6, 59, 59)); // Friday
    expect(occ.startIstDate).toBe('2026-12-25');
    expect(occ.weekday).toBe(5);
    expect(occ.startLocal).toBe('20261225T070000');
    expect(occ.startUtc.toISOString()).toBe('2026-12-25T01:30:00.000Z'); // 07:00 IST = 01:30 UTC
  });

  it('treats the exact preferred time as already passed (→ next scheduled day)', () => {
    const occ = nextReminderOccurrence(MON_FRI, '07:00', ist(2026, 12, 25, 7, 0, 0)); // Friday 07:00:00
    expect(occ.startIstDate).toBe('2026-12-28'); // Monday
    expect(occ.weekday).toBe(1);
    expect(occ.startLocal).toBe('20261228T070000');
    expect(occ.startUtc.toISOString()).toBe('2026-12-28T01:30:00.000Z');
  });

  it('wraps to Monday after preferred time on Friday', () => {
    const occ = nextReminderOccurrence(MON_FRI, '07:00', ist(2026, 12, 25, 10, 0));
    expect(occ.startIstDate).toBe('2026-12-28');
    expect(occ.startLocal).toBe('20261228T070000');
  });

  it('skips rest days (Saturday → Monday for a Mon–Fri plan)', () => {
    const occ = nextReminderOccurrence(MON_FRI, '07:00', ist(2026, 12, 26, 8, 0)); // Saturday
    expect(occ.weekday).toBe(1);
    expect(occ.startIstDate).toBe('2026-12-28');
  });

  it('treats index 0 as Sunday', () => {
    // Friday 10:00 → next scheduled Sunday is 2026-12-27
    const fromFriday = nextReminderOccurrence(SUNDAY_ONLY, '07:00', ist(2026, 12, 25, 10, 0));
    expect(fromFriday.weekday).toBe(0);
    expect(fromFriday.startIstDate).toBe('2026-12-27');
    expect(fromFriday.startLocal).toBe('20261227T070000');

    // Sunday 06:00 → today
    const sundayMorning = nextReminderOccurrence(SUNDAY_ONLY, '07:00', ist(2026, 12, 27, 6, 0));
    expect(sundayMorning.startIstDate).toBe('2026-12-27');

    // Sunday 08:00 → next Sunday (full week wrap)
    const sundayEvening = nextReminderOccurrence(SUNDAY_ONLY, '07:00', ist(2026, 12, 27, 8, 0));
    expect(sundayEvening.startIstDate).toBe('2027-01-03');
    expect(sundayEvening.startLocal).toBe('20270103T070000');
    expect(sundayEvening.startUtc.toISOString()).toBe('2027-01-03T01:30:00.000Z');
  });

  it('wraps a full week for a Saturday-only plan', () => {
    const occ = nextReminderOccurrence(SATURDAY_ONLY, '20:15', ist(2026, 12, 26, 20, 15));
    expect(occ.startIstDate).toBe('2027-01-02');
    expect(occ.weekday).toBe(6);
    expect(occ.startLocal).toBe('20270102T201500');
    expect(occ.startUtc.toISOString()).toBe('2027-01-02T14:45:00.000Z'); // 20:15 IST = 14:45 UTC
  });

  it('handles all 7 days: same day before preferred time, next day after', () => {
    const before = nextReminderOccurrence(ALL_DAYS, '07:00', ist(2026, 12, 25, 6, 0));
    expect(before.startIstDate).toBe('2026-12-25');
    const after = nextReminderOccurrence(ALL_DAYS, '07:00', ist(2026, 12, 25, 7, 0, 1));
    expect(after.startIstDate).toBe('2026-12-26');
    expect(after.weekday).toBe(6);
    // Sunday after time → Monday (week index wraps 6 → 0 → 1)
    const sundayAfter = nextReminderOccurrence(ALL_DAYS, '07:00', ist(2026, 12, 27, 12, 0));
    expect(sundayAfter.startIstDate).toBe('2026-12-28');
    expect(sundayAfter.weekday).toBe(1);
  });

  it('uses IST, not UTC, to decide the day and time', () => {
    // 2026-12-25T01:00:00Z is 06:30 IST on Friday (still before 07:00 Friday).
    const occ = nextReminderOccurrence(MON_FRI, '07:00', new Date('2026-12-25T01:00:00Z'));
    expect(occ.startIstDate).toBe('2026-12-25');
    expect(occ.startLocal).toBe('20261225T070000');

    // 2026-12-25T20:00:00Z is 01:30 IST on Saturday → next scheduled is Monday.
    const lateUtc = nextReminderOccurrence(MON_FRI, '07:00', new Date('2026-12-25T20:00:00Z'));
    expect(lateUtc.startIstDate).toBe('2026-12-28');
  });

  it('respects minutes in preferredTime', () => {
    const occ = nextReminderOccurrence(ALL_DAYS, '21:59', ist(2026, 12, 25, 21, 58));
    expect(occ.startLocal).toBe('20261225T215900');
    expect(occ.startUtc.toISOString()).toBe('2026-12-25T16:29:00.000Z');
    const next = nextReminderOccurrence(ALL_DAYS, '21:59', ist(2026, 12, 25, 21, 59));
    expect(next.startIstDate).toBe('2026-12-26');
    expect(next.startLocal).toBe('20261226T215900');
  });

  it('rejects unusable plans', () => {
    const now = ist(2026, 12, 25, 6, 0);
    expect(() => nextReminderOccurrence([false, false, false, false, false, false, false], '07:00', now)).toThrow(RangeError);
    expect(() => nextReminderOccurrence([false, true, true], '07:00', now)).toThrow(RangeError);
    expect(() => nextReminderOccurrence(MON_FRI, '7:00', now)).toThrow(RangeError);
    expect(() => nextReminderOccurrence(MON_FRI, '24:00', now)).toThrow(RangeError);
    expect(() => nextReminderOccurrence(MON_FRI, '07:60', now)).toThrow(RangeError);
  });
});

describe('reminderUid', () => {
  it('is a stable 20-hex sha256 prefix + @elo', () => {
    const uid = reminderUid('user-1', 'skill-1', MON_FRI, '07:00');
    expect(uid).toMatch(/^[0-9a-f]{20}@elo$/);
    expect(reminderUid('user-1', 'skill-1', MON_FRI, '07:00')).toBe(uid);
  });

  it('changes when user, skill, days or time change', () => {
    const uid = reminderUid('user-1', 'skill-1', MON_FRI, '07:00');
    expect(reminderUid('user-2', 'skill-1', MON_FRI, '07:00')).not.toBe(uid);
    expect(reminderUid('user-1', 'skill-2', MON_FRI, '07:00')).not.toBe(uid);
    expect(reminderUid('user-1', 'skill-1', ALL_DAYS, '07:00')).not.toBe(uid);
    expect(reminderUid('user-1', 'skill-1', MON_FRI, '07:30')).not.toBe(uid);
  });
});

describe('buildReminderIcs', () => {
  it('builds a complete single-event VCALENDAR with CRLF endings and exact headers', () => {
    const { ics, filename } = buildReminderIcs(baseInput());
    expect(filename).toBe(REMINDER_FILENAME);
    expect(filename).toBe('elo-reminder.ics');

    const lines = ics.split('\r\n');
    expect(lines[lines.length - 1]).toBe(''); // trailing CRLF
    expect(ics.endsWith('\r\n')).toBe(true);
    // No bare LF or CR anywhere: every newline is part of CRLF.
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);

    const unfolded = unfold(ics);
    expect(unfolded[0]).toBe('BEGIN:VCALENDAR');
    expect(unfolded).toContain('PRODID:-//Elo//Reminder//EN');
    expect(unfolded).toContain('VERSION:2.0');
    expect(unfolded).toContain('CALSCALE:GREGORIAN');
    expect(unfolded).toContain('METHOD:PUBLISH');
    expect(unfolded).toContain('X-WR-CALNAME:Elo reminders');
    expect(unfolded).toContain('BEGIN:VEVENT');
    expect(unfolded).toContain('END:VEVENT');
    expect(unfolded[unfolded.length - 1]).toBe('END:VCALENDAR');

    expect(unfolded.filter((l) => l.startsWith('BEGIN:VEVENT'))).toHaveLength(1);
    expect(unfolded).toContain('UID:' + reminderUid('user-1', 'skill-1', MON_FRI, '07:00'));
    expect(unfolded.some((line) => /^UID:[0-9a-f]{20}@elo$/.test(line))).toBe(true);
    expect(unfolded).toContain('DTSTAMP:20261225T010000Z'); // 06:30 IST = 01:00 UTC
    expect(unfolded).toContain('DTSTART;TZID=Asia/Kolkata:20261225T070000');
    expect(unfolded).toContain('DURATION:PT10M');
    expect(unfolded).toContain('RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR');
    expect(unfolded).toContain('SUMMARY:Elo - 20 min Guitar');
    expect(unfolded).toContain('URL:https://elo.example/app/today');
  });

  it('keeps UID and DTSTART stable across re-downloads at different times before the occurrence', () => {
    const first = buildReminderIcs(baseInput({ now: ist(2026, 12, 24, 9, 0) })).ics;
    const second = buildReminderIcs(baseInput({ now: ist(2026, 12, 25, 5, 0) })).ics;
    const uidOf = (ics: string) => /^UID:(.*)$/m.exec(ics)?.[1];
    const dtstartOf = (ics: string) => /^DTSTART.*$/m.exec(ics)?.[0];
    expect(uidOf(first)).toBe(uidOf(second));
    expect(dtstartOf(first)).toBe('DTSTART;TZID=Asia/Kolkata:20261225T070000');
    expect(dtstartOf(second)).toBe(dtstartOf(first));
    // DTSTAMP changes with the request time.
    expect(first).toContain('DTSTAMP:20261224T033000Z');
    expect(second).toContain('DTSTAMP:20261224T233000Z');
  });

  it('changes the UID when the plan changes', () => {
    const a = buildReminderIcs(baseInput()).ics;
    const b = buildReminderIcs(baseInput({ preferredTime: '08:00' })).ics;
    const c = buildReminderIcs(baseInput({ daysOfWeek: ALL_DAYS })).ics;
    const uidOf = (ics: string) => /^UID:(.*)$/m.exec(ics)?.[1];
    expect(uidOf(a)).not.toBe(uidOf(b));
    expect(uidOf(a)).not.toBe(uidOf(c));
  });

  it('lists every scheduled day in BYDAY and picks the right next day', () => {
    const { ics } = buildReminderIcs(
      baseInput({ daysOfWeek: ALL_DAYS, preferredTime: '06:15', now: ist(2026, 12, 25, 10, 0) }),
    );
    const unfolded = unfold(ics);
    expect(unfolded).toContain('RRULE:FREQ=WEEKLY;BYDAY=SU,MO,TU,WE,TH,FR,SA');
    expect(unfolded).toContain('DTSTART;TZID=Asia/Kolkata:20261226T061500');
  });

  it('uses the Sunday=0 convention for DTSTART and BYDAY', () => {
    const { ics } = buildReminderIcs(
      baseInput({ daysOfWeek: SUNDAY_ONLY, preferredTime: '07:00', now: ist(2026, 12, 25, 10, 0) }),
    );
    const unfolded = unfold(ics);
    expect(unfolded).toContain('RRULE:FREQ=WEEKLY;BYDAY=SU');
    expect(unfolded).toContain('DTSTART;TZID=Asia/Kolkata:20261227T070000');
  });

  it('trims trailing slashes from appUrl for the URL line', () => {
    const { ics } = buildReminderIcs(baseInput({ appUrl: 'https://elo.example///' }));
    expect(unfold(ics)).toContain('URL:https://elo.example/app/today');
  });

  it('escapes TEXT in SUMMARY (backslash, semicolon, comma, newline)', () => {
    const { ics } = buildReminderIcs(
      baseInput({ skillName: 'Guitar; "C", scales\\practice\nnext', minutesTarget: 25 }),
    );
    const summary = unfold(ics).find((line) => line.startsWith('SUMMARY:'));
    expect(summary).toBe('SUMMARY:Elo - 25 min Guitar\\; "C"\\, scales\\\\practice\\nnext');
    // Escaped content is one content line; no raw newline leaked into the calendar.
    expect(ics.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('folds long SUMMARY lines at 75 octets and still unfolds to the full text', () => {
    const skillName = 'Advanced Spanish Subjunctive Mood Practice with Weekly Review';
    const { ics } = buildReminderIcs(baseInput({ skillName, minutesTarget: 45 }));
    expect(`SUMMARY:Elo - 45 min ${skillName}`.length).toBeGreaterThan(75);
    const rawLines = ics.split('\r\n').filter((l) => l !== '');
    for (const line of rawLines) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    const summaryIndex = rawLines.findIndex((l) => l.startsWith('SUMMARY:'));
    expect(summaryIndex).toBeGreaterThan(-1);
    expect(rawLines[summaryIndex + 1].startsWith(' ')).toBe(true);
    expect(unfold(ics)).toContain(`SUMMARY:Elo - 45 min ${skillName}`);
  });

  it('folds multi-byte skill names without corrupting UTF-8', () => {
    const skillName = 'ಕನ್ನಡ ಭಾಷೆ ಅಭ್ಯಾಸ ಮತ್ತು ಸಂವಾದ';
    const { ics } = buildReminderIcs(baseInput({ skillName, minutesTarget: 30 }));
    const rawLines = ics.split('\r\n').filter((l) => l !== '');
    for (const line of rawLines) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
      expect(line).not.toContain('\uFFFD');
    }
    expect(unfold(ics)).toContain(`SUMMARY:Elo - 30 min ${skillName}`);
  });

  it('validates its input', () => {
    expect(() => buildReminderIcs(baseInput({ daysOfWeek: [false, false, false, false, false, false, false] }))).toThrow(RangeError);
    expect(() => buildReminderIcs(baseInput({ preferredTime: '7am' }))).toThrow(RangeError);
    expect(() => buildReminderIcs(baseInput({ minutesTarget: 0 }))).toThrow(RangeError);
    expect(() => buildReminderIcs(baseInput({ minutesTarget: 2.5 }))).toThrow(RangeError);
    expect(() => buildReminderIcs(baseInput({ skillName: '   ' }))).toThrow(RangeError);
    expect(() => buildReminderIcs(baseInput({ now: new Date('nope') }))).toThrow(RangeError);
  });
});
