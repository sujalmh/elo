import type { AppLanguage } from './languages';
import { createTranslator, emptyTranslator, type TranslationMap, type Translator } from './translate';
import hi from './translations/hi-IN.json';
import bn from './translations/bn-IN.json';
import gu from './translations/gu-IN.json';
import kn from './translations/kn-IN.json';
import ml from './translations/ml-IN.json';
import mr from './translations/mr-IN.json';
import od from './translations/od-IN.json';
import pa from './translations/pa-IN.json';
import ta from './translations/ta-IN.json';
import te from './translations/te-IN.json';

const CATALOGS: Record<AppLanguage, TranslationMap> = {
  'en-IN': {},
  'hi-IN': hi as TranslationMap,
  'bn-IN': bn as TranslationMap,
  'gu-IN': gu as TranslationMap,
  'kn-IN': kn as TranslationMap,
  'ml-IN': ml as TranslationMap,
  'mr-IN': mr as TranslationMap,
  'od-IN': od as TranslationMap,
  'pa-IN': pa as TranslationMap,
  'ta-IN': ta as TranslationMap,
  'te-IN': te as TranslationMap,
};

const cache = new Map<AppLanguage, Translator>();

export function getTranslator(language: AppLanguage): Translator {
  const cached = cache.get(language);
  if (cached) return cached;
  const translator =
    language === 'en-IN' ? emptyTranslator(language) : createTranslator(language, CATALOGS[language] ?? {});
  cache.set(language, translator);
  return translator;
}
