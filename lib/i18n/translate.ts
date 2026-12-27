// Pure translation catalog compiler + text matcher (no DOM, safe for unit tests).
// Dictionary keys are English UI strings; entries containing `{0}`, `{1}` are templates
// extracted from JSX/TS template literals with interpolated values.

import type { AppLanguage } from '@/lib/domain/languages';

export type TranslationMap = Record<string, string>;

export interface CompiledTemplate {
  key: string;
  regex: RegExp;
  order: number[];
  translation: string;
}

export interface Translator {
  language: AppLanguage;
  /** Translated normalized string, or the input unchanged when no entry exists. */
  translate(text: string): string;
  /** Preserves leading/trailing whitespace of a DOM text node while translating its content. */
  translatePreservingWhitespace(text: string): string;
  size: number;
}

export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function firstWordOf(key: string): string {
  const match = /[A-Za-z]{2,}/.exec(key.replace(/\{\d+\}/g, ' '));
  return match ? match[0].toLowerCase() : '';
}

function compileTemplate(key: string, translation: string): CompiledTemplate {
  const parts = key.split(/(\{\d+\})/g);
  let pattern = '^';
  const order: number[] = [];
  for (const part of parts) {
    const placeholder = /^\{(\d+)\}$/.exec(part);
    if (placeholder) {
      pattern += '(.+?)';
      order.push(Number(placeholder[1]));
    } else {
      pattern += escapeRegExp(part);
    }
  }
  pattern += '$';
  return { key, regex: new RegExp(pattern), order, translation, };
}

export function createTranslator(language: AppLanguage, rawMap: TranslationMap): Translator {
  const map = new Map<string, string>();
  const templatesByWord = new Map<string, CompiledTemplate[]>();
  const genericTemplates: CompiledTemplate[] = [];

  for (const [rawKey, rawValue] of Object.entries(rawMap ?? {})) {
    if (typeof rawKey !== 'string' || typeof rawValue !== 'string') continue;
    const key = normalizeText(rawKey);
    const value = rawValue.trim();
    if (!key || !value || key === value) continue;
    if (/\{\d+\}/.test(key)) {
      const compiled = compileTemplate(key, value);
      const word = firstWordOf(key);
      if (word) {
        const list = templatesByWord.get(word) ?? [];
        list.push(compiled);
        templatesByWord.set(word, list);
      } else {
        genericTemplates.push(compiled);
      }
      continue;
    }
    map.set(key, value);
  }

  function translate(text: string): string {
    const normalized = normalizeText(text);
    if (!normalized) return text;
    const direct = map.get(normalized);
    if (direct !== undefined) return direct;

    const firstWord = /[A-Za-z]{2,}/.exec(normalized)?.[0]?.toLowerCase() ?? '';
    const candidates = [
      ...(firstWord ? templatesByWord.get(firstWord) ?? [] : []),
      ...genericTemplates,
    ];
    for (const template of candidates) {
      const match = template.regex.exec(normalized);
      if (!match) continue;
      const captures = match.slice(1);
      return template.translation.replace(/\{(\d+)\}/g, (whole, index: string) => {
        const position = template.order.indexOf(Number(index));
        return position >= 0 ? captures[position] ?? '' : whole;
      });
    }
    return text;
  }

  return {
    language,
    translate,
    translatePreservingWhitespace(text: string): string {
      const leading = text.match(/^\s*/)?.[0] ?? '';
      const trailing = text.match(/\s*$/)?.[0] ?? '';
      const core = text.slice(leading.length, text.length - trailing.length);
      if (!core) return text;
      const translated = translate(core);
      if (translated === core) return text;
      return `${leading}${translated}${trailing}`;
    },
    size: map.size + templatesByWord.size,
  };
}

const EMPTY_CACHE = new Map<AppLanguage, Translator>();

export function emptyTranslator(language: AppLanguage): Translator {
  const existing = EMPTY_CACHE.get(language);
  if (existing) return existing;
  const translator = createTranslator(language, {});
  EMPTY_CACHE.set(language, translator);
  return translator;
}
