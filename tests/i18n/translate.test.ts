import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createTranslator } from '@/lib/i18n/translate';
import { APP_LANGUAGES, type AppLanguage } from '@/lib/domain/languages';

const TRANSLATIONS_DIR = path.resolve(process.cwd(), 'lib', 'i18n', 'translations');
const TARGET_LANGUAGES = APP_LANGUAGES.map((l) => l.code).filter((code) => code !== 'en-IN');
const SCRIPT_BY_LANG: Record<string, RegExp> = {
  'hi-IN': /[\u0900-\u097f]/,
  'mr-IN': /[\u0900-\u097f]/,
  'bn-IN': /[\u0980-\u09ff]/,
  'gu-IN': /[\u0a80-\u0aff]/,
  'kn-IN': /[\u0c80-\u0cff]/,
  'ml-IN': /[\u0d00-\u0d7f]/,
  'od-IN': /[\u0b00-\u0b7f]/,
  'pa-IN': /[\u0a00-\u0a7f]/,
  'ta-IN': /[\u0b80-\u0bff]/,
  'te-IN': /[\u0c00-\u0c7f]/,
};

function readDict(lang: AppLanguage): Record<string, string> {
  return JSON.parse(
    fs.readFileSync(path.join(TRANSLATIONS_DIR, `${lang}.json`), 'utf8').replace(/^\uFEFF/, ''),
  ) as Record<string, string>;
}

describe('translation engine', () => {
  const translator = createTranslator('hi-IN', {
    Today: 'आज',
    'Save profile': 'प्रोफ़ाइल सेव करें',
    'Reminder at {0} on {1}.': 'रिमाइंडर {1} को {0} बजे।',
  });

  it('translates exact dictionary keys with whitespace normalization', () => {
    expect(translator.translate('Today')).toBe('आज');
    expect(translator.translate('  Save   profile  ')).toBe('प्रोफ़ाइल सेव करें');
    expect(translator.translatePreservingWhitespace('  Today\n')).toBe('  आज\n');
  });

  it('matches templates and respects reordered placeholders', () => {
    expect(translator.translate('Reminder at 19:30 on Monday.')).toBe('रिमाइंडर Monday को 19:30 बजे।');
  });

  it('leaves user content, skill names and unknown text untouched', () => {
    expect(translator.translate('Python')).toBe('Python');
    expect(translator.translate('मेरा नाम रिया है')).toBe('मेरा नाम रिया है');
    expect(translator.translate('')).toBe('');
  });
});

describe('generated Indian-language dictionaries', () => {
  const requiredKeys = [
    'Today',
    'Crew',
    'Skill',
    'Settings',
    'Welcome to Elo',
    'Create account',
    'Sign in',
    'Continue with Google',
    'Your daily proof, rated.',
    'Loading…',
  ];
  const dicts = new Map<AppLanguage, Record<string, string>>();
  for (const lang of TARGET_LANGUAGES) dicts.set(lang, readDict(lang));

  it('ships a non-trivial dictionary for every supported Indian language', () => {
    for (const lang of TARGET_LANGUAGES) {
      const dict = dicts.get(lang)!;
      expect(Object.keys(dict).length, `${lang} dictionary size`).toBeGreaterThan(1000);
      const script = SCRIPT_BY_LANG[lang];
      expect(script, `${lang} script`).toBeTruthy();
      const nativeEntries = Object.values(dict).filter((value) => script.test(value));
      expect(nativeEntries.length, `${lang} native-script entries`).toBeGreaterThan(900);
    }
  });

  it('covers core UI labels in every language', () => {
    for (const lang of TARGET_LANGUAGES) {
      const dict = dicts.get(lang)!;
      for (const key of requiredKeys) {
        expect(dict[key], `${lang}: ${key}`).toBeTruthy();
        if (key !== 'Loading…') {
          expect(dict[key], `${lang}: ${key} should be translated`).not.toBe(key);
        }
      }
    }
  });

  it('preserves template placeholders and never leaks protected brand tokens', () => {
    for (const lang of TARGET_LANGUAGES) {
      const dict = dicts.get(lang)!;
      for (const [key, value] of Object.entries(dict)) {
        const sourcePlaceholders = [...key.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();
        const targetPlaceholders = [...value.matchAll(/\{\d+\}/g)].map((m) => m[0]).sort();
        expect(targetPlaceholders, `${lang} placeholders for: ${key}`).toEqual(sourcePlaceholders);
        expect(value, `${lang} leaked placeholder token`).not.toMatch(/__\d+__/);
      }
    }
  });

  it('keeps brand/proper tokens intact when protected in the source', () => {
    const dict = dicts.get('hi-IN')!;
    expect(dict['Continue with Google']).toContain('Google');
    expect(dict['Welcome to Elo']).toContain('Elo');
  });
});
