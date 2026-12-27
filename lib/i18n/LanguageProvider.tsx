'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';
import {
  APP_LANGUAGE_COOKIE,
  APP_LANGUAGE_STORAGE_KEY,
  DEFAULT_APP_LANGUAGE,
  normalizeAppLanguage,
  type AppLanguage,
} from '@/lib/domain/languages';
import { loadTranslator } from './catalog';
import { emptyTranslator, type Translator } from './translate';

export interface AppLanguageContextValue {
  language: AppLanguage;
  setLanguage: (next: AppLanguage) => void;
  /** Clears the stored preference and returns to English (used on sign-out). */
  resetLanguage: () => void;
  translator: Translator;
}

const defaultValue: AppLanguageContextValue = {
  language: DEFAULT_APP_LANGUAGE,
  setLanguage: () => undefined,
  resetLanguage: () => undefined,
  translator: emptyTranslator(DEFAULT_APP_LANGUAGE),
};

const AppLanguageContext = createContext<AppLanguageContextValue>(defaultValue);

export function useAppLanguage(): AppLanguageContextValue {
  return useContext(AppLanguageContext);
}

/** Explicit translation helper for interpolated strings the DOM pass can't match. */
export function useT(): (text: string) => string {
  const { translator } = useAppLanguage();
  return useCallback((text: string) => translator.translate(text), [translator]);
}

/** Explicit template translation: `tf('{0} of {1} members', 4, 8)`. */
export function useTf(): (text: string, ...values: Array<string | number>) => string {
  const t = useT();
  return useCallback(
    (text: string, ...values: Array<string | number>) =>
      t(text).replace(/\{(\d+)\}/g, (whole, index: string) => {
        const value = values[Number(index)];
        return value === undefined ? whole : String(value);
      }),
    [t],
  );
}

/**
 * Keep the active UI language in sync with the signed-in profile's single language setting.
 * Only reacts when the profile prop itself changes (so saving a new language in Settings,
 * which updates the provider immediately, is never reverted by a stale profile prop).
 */
export function useProfileLanguage(language: unknown): void {
  const { language: current, setLanguage } = useAppLanguage();
  const currentRef = useRef(current);
  const appliedRef = useRef<string | null>(null);
  currentRef.current = current;
  useEffect(() => {
    if (typeof language !== 'string') return;
    const next = normalizeAppLanguage(language);
    if (appliedRef.current === next) return;
    appliedRef.current = next;
    if (next !== currentRef.current) setLanguage(next);
  }, [language, setLanguage]);
}

function writeStoredLanguage(language: AppLanguage): void {
  try {
    window.localStorage.setItem(APP_LANGUAGE_STORAGE_KEY, language);
  } catch {
    /* storage unavailable */
  }
  try {
    document.cookie = `${APP_LANGUAGE_COOKIE}=${encodeURIComponent(language)}; Path=/; Max-Age=31536000; SameSite=Lax`;
  } catch {
    /* cookies unavailable */
  }
}

function clearStoredLanguage(): void {
  try {
    window.localStorage.removeItem(APP_LANGUAGE_STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
  try {
    document.cookie = `${APP_LANGUAGE_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  } catch {
    /* cookies unavailable */
  }
}

const SKIP_SELECTOR = '[data-no-translate], script, style, noscript, textarea, code, pre, svg, math';
const TRANSLATE_ATTRIBUTES = ['placeholder', 'aria-label', 'title', 'alt', 'aria-placeholder'] as const;

interface OriginalStore {
  texts: WeakMap<Text, string>;
  attrs: WeakMap<Element, Map<string, string>>;
}

function closestSkipped(element: Element | null): Element | null {
  return element ? element.closest(SKIP_SELECTOR) : null;
}

/**
 * Client-side DOM translation pass. Every visible English string in the app (including
 * dynamically streamed server/client components) is translated by exact dictionary lookup
 * or template match, while user content, skills, code and proper nouns are preserved.
 */
function applyTranslationToDom(store: OriginalStore, translator: Translator): void {
  if (typeof document === 'undefined' || !document.body) return;

  const translateText = (node: Text) => {
    const parent = node.parentElement;
    if (!parent || closestSkipped(parent)) return;
    let source = store.texts.get(node);
    if (source === undefined) {
      source = node.nodeValue ?? '';
      store.texts.set(node, source);
    }
    const next = translator.translatePreservingWhitespace(source);
    if (node.nodeValue !== next) node.nodeValue = next;
  };

  const translateElementAttributes = (element: Element) => {
    if (closestSkipped(element)) return;
    for (const attr of TRANSLATE_ATTRIBUTES) {
      const current = element.getAttribute(attr);
      if (current === null || !current.trim()) continue;
      let originals = store.attrs.get(element);
      if (!originals) {
        originals = new Map();
        store.attrs.set(element, originals);
      }
      let source = originals.get(attr);
      if (source === undefined) {
        source = current;
        originals.set(attr, source);
      }
      const next = translator.translatePreservingWhitespace(source);
      if (next !== current) element.setAttribute(attr, next);
    }
  };

  const walk = (root: Node) => {
    if (root.nodeType === Node.TEXT_NODE) {
      translateText(root as Text);
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
    const element = root as Element;
    if (element.nodeType === Node.ELEMENT_NODE) {
      if (closestSkipped(element)) return;
      translateElementAttributes(element);
    }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE && closestSkipped(node as Element)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let current = walker.nextNode();
    while (current) {
      if (current.nodeType === Node.TEXT_NODE) translateText(current as Text);
      else translateElementAttributes(current as Element);
      current = walker.nextNode();
    }
  };

  walk(document.body);
}

export function AppLanguageProvider({
  initialLanguage,
  children,
}: {
  initialLanguage: AppLanguage;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [language, setLanguageState] = useState<AppLanguage>(normalizeAppLanguage(initialLanguage));
  const [translator, setTranslator] = useState<Translator>(() => emptyTranslator(initialLanguage));
  const originalRef = useRef<OriginalStore>({ texts: new WeakMap(), attrs: new WeakMap() });

  const setLanguage = useCallback((next: AppLanguage) => {
    const normalized = normalizeAppLanguage(next);
    setLanguageState(normalized);
    writeStoredLanguage(normalized);
  }, []);

  const resetLanguage = useCallback(() => {
    clearStoredLanguage();
    setLanguageState(DEFAULT_APP_LANGUAGE);
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = language;
    let cancelled = false;
    if (language === 'en-IN') {
      // The DOM pass restores stored English originals when the catalog is empty.
      setTranslator(emptyTranslator('en-IN'));
      return () => {
        cancelled = true;
      };
    }
    void loadTranslator(language).then((loaded) => {
      if (!cancelled) setTranslator(loaded);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  // Translate the document on language load and after every route change; observe DOM updates
  // (streamed server content, async data, dialogs, chat messages) for new strings.
  useEffect(() => {
    if (typeof document === 'undefined' || !document.body) return undefined;
    const root = document.body;
    const store = originalRef.current;

    const applyAll = () => {
      observer?.disconnect();
      applyTranslationToDom(store, translator);
      attachObserver();
    };

    const translateNode = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node as Text;
        store.texts.set(text, text.nodeValue ?? '');
        const parent = text.parentElement;
        if (!parent || closestSkipped(parent)) return;
        const next = translator.translatePreservingWhitespace(text.nodeValue ?? '');
        if (text.nodeValue !== next) text.nodeValue = next;
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const element = node as Element;
      if (closestSkipped(element)) return;
      // Translate attributes on the added root element itself, then walk its subtree.
      {
        const rootOriginals = new Map<string, string>();
        for (const attr of TRANSLATE_ATTRIBUTES) {
          const value = element.getAttribute(attr);
          if (value !== null && value.trim()) rootOriginals.set(attr, value);
        }
        if (rootOriginals.size > 0) {
          store.attrs.set(element, rootOriginals);
          for (const [attr, source] of rootOriginals) {
            const next = translator.translatePreservingWhitespace(source);
            if (next !== source) element.setAttribute(attr, next);
          }
        }
      }
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode(candidate) {
          if (candidate.nodeType === Node.ELEMENT_NODE && closestSkipped(candidate as Element)) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        },
      });
      let current: Node | null = walker.nextNode();
      while (current) {
        if (current.nodeType === Node.TEXT_NODE) {
          const text = current as Text;
          store.texts.set(text, text.nodeValue ?? '');
          const parent = text.parentElement;
          if (!parent || closestSkipped(parent)) {
            current = walker.nextNode();
            continue;
          }
          const next = translator.translatePreservingWhitespace(text.nodeValue ?? '');
          if (text.nodeValue !== next) text.nodeValue = next;
        } else {
          const el = current as Element;
          const originals = new Map<string, string>();
          for (const attr of TRANSLATE_ATTRIBUTES) {
            const value = el.getAttribute(attr);
            if (value !== null && value.trim()) originals.set(attr, value);
          }
          if (originals.size > 0) {
            store.attrs.set(el, originals);
            for (const [attr, source] of originals) {
              const next = translator.translatePreservingWhitespace(source);
              if (next !== source) el.setAttribute(attr, next);
            }
          }
        }
        current = walker.nextNode();
      }
    };

    const handleMutations = (mutations: MutationRecord[]) => {
      observer?.disconnect();
      for (const mutation of mutations) {
        if (mutation.type === 'characterData' && mutation.target.nodeType === Node.TEXT_NODE) {
          translateNode(mutation.target);
        } else if (mutation.type === 'childList') {
          for (const added of Array.from(mutation.addedNodes)) translateNode(added);
        } else if (mutation.type === 'attributes') {
          const target = mutation.target as Element;
          if (closestSkipped(target) || !mutation.attributeName) continue;
          const attr = mutation.attributeName;
          if (!(TRANSLATE_ATTRIBUTES as readonly string[]).includes(attr)) continue;
          const current = target.getAttribute(attr);
          if (current === null) continue;
          let originals = store.attrs.get(target);
          if (!originals) {
            originals = new Map();
            store.attrs.set(target, originals);
          }
          originals.set(attr, current);
          const next = translator.translatePreservingWhitespace(current);
          if (next !== current) target.setAttribute(attr, next);
        }
      }
      attachObserver();
    };

    let observer: MutationObserver | null = null;
    const attachObserver = () => {
      observer = new MutationObserver(handleMutations);
      observer.observe(root, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: [...TRANSLATE_ATTRIBUTES],
      });
    };

    applyAll();
    return () => {
      observer?.disconnect();
      observer = null;
    };
  }, [translator, pathname]);

  const value = useMemo<AppLanguageContextValue>(
    () => ({ language, setLanguage, resetLanguage, translator }),
    [language, translator, setLanguage, resetLanguage],
  );

  return <AppLanguageContext.Provider value={value}>{children}</AppLanguageContext.Provider>;
}
