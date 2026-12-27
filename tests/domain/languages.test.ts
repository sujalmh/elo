import { describe, expect, it } from 'vitest';
import {
  APP_LANGUAGE_CODES,
  APP_LANGUAGES,
  DEFAULT_APP_LANGUAGE,
  hasIndicScript,
  languageForText,
  normalizeAppLanguage,
  replyLanguageFor,
} from '@/lib/domain/languages';

describe('app language catalog', () => {
  it('offers English plus 10 Indian languages (11 total)', () => {
    expect(APP_LANGUAGES).toHaveLength(11);
    expect(APP_LANGUAGE_CODES).toContain('en-IN');
    expect(DEFAULT_APP_LANGUAGE).toBe('en-IN');
    const nativeNames = APP_LANGUAGES.map((language) => language.nativeName);
    expect(new Set(nativeNames).size).toBe(11);
    expect(APP_LANGUAGES.map((language) => language.code).sort()).toEqual(
      [
        'bn-IN',
        'en-IN',
        'gu-IN',
        'hi-IN',
        'kn-IN',
        'ml-IN',
        'mr-IN',
        'od-IN',
        'pa-IN',
        'ta-IN',
        'te-IN',
      ].sort(),
    );
  });

  it('normalizes invalid language codes back to English', () => {
    expect(normalizeAppLanguage('hi-IN')).toBe('hi-IN');
    expect(normalizeAppLanguage('fr-FR')).toBe('en-IN');
    expect(normalizeAppLanguage(null)).toBe('en-IN');
  });
});

describe('local Indic script language detection', () => {
  it('detects each supported Indic script', () => {
    expect(languageForText('आज मैंने गिटार का अभ्यास किया')).toBe('hi-IN');
    expect(languageForText('আজ আমি গিটার অনুশীলন করেছি')).toBe('bn-IN');
    expect(languageForText('આજે મેં ગિટારનો અભ્યાસ કર્યો')).toBe('gu-IN');
    expect(languageForText('ಇಂದು ನಾನು ಗಿಟಾರ್ ಅಭ್ಯಾಸ ಮಾಡಿದೆ')).toBe('kn-IN');
    expect(languageForText('ഇന്ന് ഞാൻ ഗിറ്റാർ പരിശീലിച്ചു')).toBe('ml-IN');
    expect(languageForText('आज मी गिटारचा सराव केला')).toBe('mr-IN');
    expect(languageForText('ଆଜି ମୁଁ ଗିଟାର ଅଭ୍ୟାସ କଲି')).toBe('od-IN');
    expect(languageForText('ਅੱਜ ਮੈਂ ਗਿਟਾਰ ਦਾ ਅਭਿਆਸ ਕੀਤਾ')).toBe('pa-IN');
    expect(languageForText('இன்று நான் கிதார் பயிற்சி செய்தேன்')).toBe('ta-IN');
    expect(languageForText('నేను ఈరోజు గిటార్ సాధన చేశాను')).toBe('te-IN');
  });

  it('uses the fallback for shared Devanagari (Marathi) and letterless text', () => {
    expect(languageForText('आज मी सराव केला', 'mr-IN')).toBe('mr-IN');
    expect(languageForText('123 456', 'hi-IN')).toBe('hi-IN');
    expect(languageForText('👍', 'ta-IN')).toBe('ta-IN');
  });

  it('maps Latin text to English and flags Indic scripts', () => {
    expect(languageForText('Python practice today')).toBe('en-IN');
    expect(hasIndicScript('नमस्ते')).toBe(true);
    expect(hasIndicScript('Python')).toBe(false);
  });
});

describe('dynamic Ollie reply language', () => {
  it('follows the script of Ollie reply, then the learner message, then app language', () => {
    expect(replyLanguageFor('शाबाश! आज का अभ्यास अच्छा रहा।', [], 'en-IN')).toBe('hi-IN');
    expect(replyLanguageFor('Great work today!', [], 'hi-IN')).toBe('en-IN');
    expect(
      replyLanguageFor(
        '123',
        [
          { role: 'user', content: 'இன்று நான் நன்றாகப் பயிற்சி செய்தேன்' },
          { role: 'assistant', content: '...' },
        ],
        'en-IN',
      ),
    ).toBe('ta-IN');
    expect(replyLanguageFor('', [{ role: 'user', content: 'I practised Python' }], 'hi-IN')).toBe('en-IN');
    expect(replyLanguageFor('...', [], 'bn-IN')).toBe('bn-IN');
  });
});
