import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTranslator } from '../../mobile/src/i18n/translate';

const DIR = path.join(process.cwd(), 'mobile', 'src', 'i18n', 'translations');
const FILES = fs
  .readdirSync(DIR)
  .filter((name) => name.endsWith('.json'))
  .sort();
const DICTS = new Map(FILES.map((file) => [file, JSON.parse(fs.readFileSync(path.join(DIR, file), 'utf8')) as Record<string, string>]));

const placeholders = (text: string) => [...text.matchAll(/\{\d+\}/g)].map((match) => match[0]).sort();
const nonLatinCount = (values: string[]) => values.filter((value) => !/^[\x00-\x7F]*$/.test(value)).length;

describe('mobile translation dictionaries', () => {
  it('ships all 10 Indian language dictionaries with identical, non-empty keys', () => {
    expect(FILES).toHaveLength(10);
    const base = DICTS.get('hi-IN.json')!;
    const baseKeys = Object.keys(base).sort();
    expect(baseKeys.length).toBeGreaterThan(900);

    for (const [file, dict] of DICTS) {
      expect(Object.keys(dict).sort(), file).toEqual(baseKeys);
      for (const [key, value] of Object.entries(dict)) {
        expect(typeof value, `${file}: ${key}`).toBe('string');
        expect(value.trim().length, `${file}: ${key}`).toBeGreaterThan(0);
        expect(placeholders(value), `${file}: ${key}`).toEqual(placeholders(key));
      }
      expect(nonLatinCount(Object.values(dict)), `${file} is mostly translated`).toBeGreaterThan(baseKeys.length * 0.7);
      expect(JSON.stringify(dict), `${file} has no leaked protect tokens`).not.toMatch(/__\d|QZX|XZQ/);
    }
  });

  it('matches direct strings and interpolated templates without network calls', () => {
    const hi = DICTS.get('hi-IN.json')!;
    const translator = createTranslator('hi-IN', hi);
    expect(translator.translate('Today')).toBe(hi.Today);
    expect(translator.translate('Unmapped developer string')).toBe('Unmapped developer string');

    const templated = createTranslator('hi-IN', {
      'Day {0} of {1}': 'दिन {0} / {1}',
      '{0} of {1} members': '{0} में से {1} सदस्य',
    });
    expect(templated.translate('Day 3 of 10')).toBe('दिन 3 / 10');
    expect(templated.translate('3 of 8 members')).toBe('3 में से 8 सदस्य');
    expect(templated.translate('Day 3 of 10  ')).toBe('दिन 3 / 10');
  });
});
