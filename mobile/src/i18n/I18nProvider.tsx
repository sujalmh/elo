import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';
import {
  DEFAULT_APP_LANGUAGE,
  isAppLanguage,
  normalizeAppLanguage,
  type AppLanguage,
} from './languages';
import { getTranslator } from './catalog';

const STORAGE_KEY = 'elo.mobile.appLanguage';

export interface I18nContextValue {
  language: AppLanguage;
  setLanguage: (next: AppLanguage) => void;
  resetLanguage: () => void;
  t: (text: string) => string;
}

const defaultValue: I18nContextValue = {
  language: DEFAULT_APP_LANGUAGE,
  setLanguage: () => undefined,
  resetLanguage: () => undefined,
  t: (text: string) => text,
};

const I18nContext = createContext<I18nContextValue>(defaultValue);

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export function useT(): (text: string) => string {
  return useI18n().t;
}

async function storeLanguage(language: AppLanguage): Promise<void> {
  try {
    await SecureStore.setItemAsync(STORAGE_KEY, language);
  } catch {
    /* Keychain unavailable: keep the in-memory choice for this launch. */
  }
}

async function clearStoredLanguage(): Promise<void> {
  try {
    await SecureStore.deleteItemAsync(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export interface I18nProviderProps {
  children: ReactNode;
  /** Signed-in profile's single language setting (`profile.ollieLang`). */
  profileLanguage?: string | null;
  signedIn?: boolean;
}

/**
 * Mobile app-language provider. One language setting (profiles.ollie_lang) localizes the
 * mobile UI and is Ollie's fallback language; Ollie's chat replies dynamically follow the
 * learner's message language on the server.
 */
export function I18nProvider({ children, profileLanguage, signedIn = false }: I18nProviderProps) {
  const [stored, setStored] = useState<AppLanguage | null>(null);
  const [override, setOverride] = useState<AppLanguage | null>(null);
  const [prevSignedIn, setPrevSignedIn] = useState(signedIn);
  const wasSignedInRef = useRef(false);

  if (prevSignedIn !== signedIn) {
    setPrevSignedIn(signedIn);
    if (!signedIn) {
      // Shared-device hygiene: clear the previous account's UI language on sign-out.
      setOverride(null);
      setStored(null);
    }
  }

  const profileLanguageValue =
    signedIn && isAppLanguage(profileLanguage) ? normalizeAppLanguage(profileLanguage) : null;
  const language = override ?? profileLanguageValue ?? stored ?? DEFAULT_APP_LANGUAGE;

  // Restore the last-used UI language on launch (mainly for signed-out screens).
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const saved = await SecureStore.getItemAsync(STORAGE_KEY);
        if (active && isAppLanguage(saved)) setStored(saved);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Mirror the signed-in profile language to SecureStore for the next launch.
  useEffect(() => {
    if (profileLanguageValue) void storeLanguage(profileLanguageValue);
  }, [profileLanguageValue]);

  useEffect(() => {
    if (wasSignedInRef.current && !signedIn) void clearStoredLanguage();
    wasSignedInRef.current = signedIn;
  }, [signedIn]);

  const setLanguage = useCallback((next: AppLanguage) => {
    const normalized = normalizeAppLanguage(next);
    setOverride(normalized);
    void storeLanguage(normalized);
  }, []);

  const resetLanguage = useCallback(() => {
    setOverride(null);
    setStored(null);
    void clearStoredLanguage();
  }, []);

  const t = useMemo(() => {
    const translator = getTranslator(language);
    return (text: string) => translator.translate(text);
  }, [language]);

  const value = useMemo<I18nContextValue>(
    () => ({ language, setLanguage, resetLanguage, t }),
    [language, setLanguage, resetLanguage, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
