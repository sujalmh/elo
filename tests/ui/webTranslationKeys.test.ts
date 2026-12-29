import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const DIR = path.resolve(process.cwd(), 'lib', 'i18n', 'translations');
const FILES = fs
  .readdirSync(DIR)
  .filter((name) => name.endsWith('.json'))
  .sort();

/** New web-parity strings that must exist in every Indian-language dictionary. */
const REQUIRED_WEB_KEYS = [
  'Couldn\'t save language. Try again.',
  'Share image',
  'Download image',
  'Sharing…',
  'Image shared.',
  'Image downloaded.',
  'Couldn\'t share the image. Try again.',
  'Couldn\'t save the image. Try again.',
  'Proof Card preview',
  'Elo #{0}',
  '{0}\'s Day {1}',
  '{0}\'s Proof Card',
  'Issued to {0}',
  'No. {0}',
  'Beat {0} of {1}',
  '{0} day streak',
  '{0} days streak',
  'Max 6.0',
  'Previous card',
  'Next card',
  'Previous skill',
  'Next skill',
  'Previous update',
  'Next update',
  'Previous stories',
  'Next stories',
  'Open {0} details',
  'Main',
  'Skills',
  'Ollie',
  'Crew updates',
  'Open Crew',
  'Update',
  'In progress',
  'Pending',
  'Log practice',
  'See bonus card',
  'STREAK',
  'ELO',
  'Last proof',
  'day',
  'days',
  'Fake',
  'Irrelevant',
  'Unsafe',
  'Other',
  'Vouch',
  'Flag',
  'Sending…',
  'Vouched by {0}',
  'You vouched for this proof.',
  'Cheer {0}',
  '{0} cheer',
  '{0} cheers',
  'You cheered',
  'Logged {0} min',
  'Invite a Crewmate to see updates.',
  'No updates yet today.',
  'Day {0} done',
  'Day {0} missed',
  'Day {0} done today',
  'Day {0} today',
  'Day {0} rest day',
  'Day {0} upcoming',
  'Mon practised',
  'Tue missed',
  'Wed rest',
  'Thu upcoming',
  'Sun upcoming',
] as const;

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
}

describe('web parity translation coverage', () => {
  const dicts = new Map(
    FILES.map((file) => [
      file,
      JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8').replace(/^\uFEFF/, '')) as Record<
        string,
        string
      >,
    ]),
  );

  it('ships all ten dictionaries at identical key counts', () => {
    expect(FILES).toHaveLength(10);
    const counts = new Set([...dicts.values()].map((dict) => Object.keys(dict).length));
    expect(counts.size).toBe(1);
  });

  it('contains every new web-parity string with matching template placeholders', () => {
    for (const [file, dict] of dicts) {
      for (const key of REQUIRED_WEB_KEYS) {
        const value = dict[key];
        expect(typeof value, `${file}: ${key}`).toBe('string');
        expect(value.trim().length, `${file}: ${key}`).toBeGreaterThan(0);
        expect(placeholders(value), `${file}: ${key}`).toEqual(placeholders(key));
      }
    }
  });
});
