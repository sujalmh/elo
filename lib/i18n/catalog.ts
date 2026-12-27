// Lazy per-language translation catalogs. Each non-English dictionary is a separate JSON
// chunk loaded on demand, so only the active language ships to the browser.

import type { AppLanguage } from '@/lib/domain/languages';
import { createTranslator, emptyTranslator, type TranslationMap, type Translator } from './translate';

type NonEnglishLanguage = Exclude<AppLanguage, 'en-IN'>;

const LOADERS: Record<NonEnglishLanguage, () => Promise<{ default: TranslationMap }>> = {
  'hi-IN': () => import('./translations/hi-IN.json'),
  'bn-IN': () => import('./translations/bn-IN.json'),
  'gu-IN': () => import('./translations/gu-IN.json'),
  'kn-IN': () => import('./translations/kn-IN.json'),
  'ml-IN': () => import('./translations/ml-IN.json'),
  'mr-IN': () => import('./translations/mr-IN.json'),
  'od-IN': () => import('./translations/od-IN.json'),
  'pa-IN': () => import('./translations/pa-IN.json'),
  'ta-IN': () => import('./translations/ta-IN.json'),
  'te-IN': () => import('./translations/te-IN.json'),
};

const cache = new Map<AppLanguage, Promise<Translator>>();

export function loadTranslator(language: AppLanguage): Promise<Translator> {
  if (language === 'en-IN') return Promise.resolve(emptyTranslator('en-IN'));
  const cached = cache.get(language);
  if (cached) return cached;
  const loader = LOADERS[language as NonEnglishLanguage];
  if (!loader) return Promise.resolve(emptyTranslator(language));
  const pending = loader()
    .then((module) => createTranslator(language, module.default ?? (module as unknown as TranslationMap)))
    .catch((error) => {
      console.error('[i18n] failed to load translations', { language, error: error instanceof Error ? error.name : 'unknown' });
      return emptyTranslator(language);
    });
  cache.set(language, pending);
  return pending;
}

export async function loadTranslationMap(language: AppLanguage): Promise<TranslationMap> {
  if (language === 'en-IN') return {};
  const loader = LOADERS[language as NonEnglishLanguage];
  if (!loader) return {};
  const module = await loader();
  return module.default ?? (module as unknown as TranslationMap);
}
