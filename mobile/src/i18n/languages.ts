import { OLLIE_LANG_LABELS, OLLIE_LANGS } from '@/api/contracts';
import type { AppLanguage } from './types';

export type { AppLanguage } from './types';

export const APP_LANGUAGE_CODES: readonly AppLanguage[] = OLLIE_LANGS;
export const DEFAULT_APP_LANGUAGE: AppLanguage = 'en-IN';

export interface AppLanguageMeta {
  code: AppLanguage;
  label: string;
  nativeName: string;
}

const NATIVE_NAMES: Record<AppLanguage, string> = {
  'en-IN': 'English',
  'hi-IN': 'हिन्दी',
  'bn-IN': 'বাংলা',
  'gu-IN': 'ગુજરાતી',
  'kn-IN': 'ಕನ್ನಡ',
  'ml-IN': 'മലയാളം',
  'mr-IN': 'मराठी',
  'od-IN': 'ଓଡ଼ିଆ',
  'pa-IN': 'ਪੰਜਾਬੀ',
  'ta-IN': 'தமிழ்',
  'te-IN': 'తెలుగు',
};

export const APP_LANGUAGES: readonly AppLanguageMeta[] = OLLIE_LANGS.map((code) => ({
  code,
  label: OLLIE_LANG_LABELS[code],
  nativeName: NATIVE_NAMES[code],
}));

export function isAppLanguage(value: unknown): value is AppLanguage {
  return typeof value === 'string' && (OLLIE_LANGS as readonly string[]).includes(value);
}

export function normalizeAppLanguage(value: unknown): AppLanguage {
  return isAppLanguage(value) ? value : DEFAULT_APP_LANGUAGE;
}

export function appLanguageOptionLabel(code: AppLanguage): string {
  return code === 'en-IN' ? 'English' : `${NATIVE_NAMES[code]} (${OLLIE_LANG_LABELS[code]})`;
}
