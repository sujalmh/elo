// Shared language metadata + local (no-network) Indic script detection.
//
// Elo has ONE language setting (stored on `profiles.ollie_lang` for backward compatibility):
// it localizes the app UI and is Ollie's fallback language. Ollie's chat replies follow the
// language of the learner's latest message (Gemini-style), detected from the message / reply script.

import {
  DEFAULT_OLLIE_LANG,
  OLLIE_LANGUAGES,
  OLLIE_LANG_CODES,
  isOllieLang,
  type OllieLang,
} from './types';

export type AppLanguage = OllieLang;
export type LanguageScript = (typeof OLLIE_LANGUAGES)[number]['script'];

export const APP_LANGUAGES = OLLIE_LANGUAGES;
export const APP_LANGUAGE_CODES = OLLIE_LANG_CODES;
export const DEFAULT_APP_LANGUAGE: AppLanguage = DEFAULT_OLLIE_LANG;
export const APP_LANGUAGE_COOKIE = 'elo_app_lang';
export const APP_LANGUAGE_STORAGE_KEY = 'elo-app-language';

export interface AppLanguageMeta {
  code: AppLanguage;
  /** English label. */
  label: string;
  /** Name written in the language itself (always shown untranslated). */
  nativeName: string;
  script: LanguageScript;
}

export function appLanguageMeta(code: AppLanguage): AppLanguageMeta {
  return APP_LANGUAGES.find((language) => language.code === code) ?? APP_LANGUAGES[0];
}

export function appLanguageNativeName(code: AppLanguage): string {
  return appLanguageMeta(code).nativeName;
}

export function normalizeAppLanguage(value: unknown): AppLanguage {
  return isOllieLang(value) ? value : DEFAULT_APP_LANGUAGE;
}

const SCRIPT_RANGES: Array<{ script: LanguageScript; test: (codePoint: number) => boolean }> = [
  { script: 'devanagari', test: (cp) => cp >= 0x0900 && cp <= 0x097f },
  { script: 'bengali', test: (cp) => cp >= 0x0980 && cp <= 0x09ff },
  { script: 'gurmukhi', test: (cp) => cp >= 0x0a00 && cp <= 0x0a7f },
  { script: 'gujarati', test: (cp) => cp >= 0x0a80 && cp <= 0x0aff },
  { script: 'odia', test: (cp) => cp >= 0x0b00 && cp <= 0x0b7f },
  { script: 'tamil', test: (cp) => cp >= 0x0b80 && cp <= 0x0bff },
  { script: 'telugu', test: (cp) => cp >= 0x0c00 && cp <= 0x0c7f },
  { script: 'kannada', test: (cp) => cp >= 0x0c80 && cp <= 0x0cff },
  { script: 'malayalam', test: (cp) => cp >= 0x0d00 && cp <= 0x0d7f },
  {
    script: 'latin',
    test: (cp) => (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a),
  },
];

/** Dominant script in a string, or null when it has no letters. */
export function dominantScript(text: string): LanguageScript | null {
  const counts = new Map<LanguageScript, number>();
  for (const char of String(text ?? '')) {
    const cp = char.codePointAt(0) ?? 0;
    for (const range of SCRIPT_RANGES) {
      if (range.test(cp)) {
        counts.set(range.script, (counts.get(range.script) ?? 0) + 1);
        break;
      }
    }
  }
  let best: LanguageScript | null = null;
  let bestCount = 0;
  for (const [script, count] of counts) {
    if (count > bestCount) {
      best = script;
      bestCount = count;
    }
  }
  return best;
}

const MARATHI_MARKERS = /(आहे|नाही|माझ|तुम्ह|मी\s|करत|केला|केली|सराव|शिकत|चांगल|लागत)/;

function languageForScript(script: LanguageScript | null, fallback: AppLanguage, text = ''): AppLanguage {
  switch (script) {
    case 'devanagari':
      // Devanagari is shared by Hindi and Marathi; use common Marathi markers, else fallback.
      if (MARATHI_MARKERS.test(text)) return 'mr-IN';
      return fallback === 'mr-IN' ? 'mr-IN' : 'hi-IN';
    case 'bengali':
      return 'bn-IN';
    case 'gujarati':
      return 'gu-IN';
    case 'kannada':
      return 'kn-IN';
    case 'malayalam':
      return 'ml-IN';
    case 'odia':
      return 'od-IN';
    case 'gurmukhi':
      return 'pa-IN';
    case 'tamil':
      return 'ta-IN';
    case 'telugu':
      return 'te-IN';
    case 'latin':
      return 'en-IN';
    default:
      return fallback;
  }
}

/**
 * Language of a text based on its script. Latin text maps to English; texts with no letters
 * (numbers/emoji/short symbols) use `fallback`.
 */
export function languageForText(text: string, fallback: AppLanguage = DEFAULT_APP_LANGUAGE): AppLanguage {
  const script = dominantScript(text);
  if (!script) return fallback;
  return languageForScript(script, fallback, text);
}

/** Language of Ollie's spoken reply: follow the reply script, then the learner's latest message. */
export function replyLanguageFor(
  reply: string,
  messages: ReadonlyArray<{ role: string; content: string }> = [],
  fallback: AppLanguage = DEFAULT_APP_LANGUAGE,
): AppLanguage {
  const replyScript = dominantScript(reply);
  if (replyScript === 'latin') return 'en-IN';
  if (replyScript) return languageForScript(replyScript, fallback, reply);
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (message.role !== 'user') continue;
    const script = dominantScript(message.content);
    if (script === 'latin') return 'en-IN';
    if (script) return languageForScript(script, fallback, message.content);
  }
  return fallback;
}

/** True when text contains letters from any supported Indic script (not Latin). */
export function hasIndicScript(text: string): boolean {
  const script = dominantScript(text);
  return script !== null && script !== 'latin';
}
