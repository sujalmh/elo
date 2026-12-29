'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { API, type OllieLang } from '@/lib/contracts';
import { APP_LANGUAGES, normalizeAppLanguage } from '@/lib/domain/languages';
import { useAppLanguage } from '@/lib/i18n/LanguageProvider';
import styles from './AppLanguagePicker.module.css';

export interface AppLanguagePickerProps {
  /** Dev preview: apply the language locally without calling the profile API. */
  preview?: boolean;
  tone?: 'ink' | 'cream';
  className?: string;
  testId?: string;
}

const SAVE_ERROR = "Couldn't save language. Try again.";

/**
 * Single app-language selector for onboarding and the Crew gate. Calls
 * useAppLanguage().setLanguage immediately so the DOM translation pass re-renders,
 * then persists to profiles.ollie_lang through PATCH /api/profile.
 */
export function AppLanguagePicker({
  preview = false,
  tone = 'ink',
  className,
  testId = 'app-language',
}: AppLanguagePickerProps) {
  const uid = useId();
  const { language, setLanguage } = useAppLanguage();
  const current = normalizeAppLanguage(language);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const savedTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (savedTimerRef.current !== null) window.clearTimeout(savedTimerRef.current);
    };
  }, []);

  async function handleChange(nextRaw: string) {
    const next = normalizeAppLanguage(nextRaw) as OllieLang;
    if (next === current) return;
    const previous = current;
    setError(null);
    setSaved(false);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    setLanguage(next);
    if (preview) {
      setSaved(true);
      savedTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setSaved(false);
      }, 1600);
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(API.profile, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ollieLang: next }),
      });
      if (!res.ok) throw new Error('save failed');
      if (!mountedRef.current) return;
      setSaved(true);
      savedTimerRef.current = window.setTimeout(() => {
        if (mountedRef.current) setSaved(false);
      }, 1600);
    } catch {
      if (!mountedRef.current) return;
      setLanguage(previous);
      setError(SAVE_ERROR);
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  }

  return (
    <div
      className={[styles.picker, className].filter(Boolean).join(' ')}
      data-tone={tone}
    >
      <label htmlFor={`${uid}-lang`} className={styles.label}>
        App language
      </label>
      <select
        id={`${uid}-lang`}
        className={styles.select}
        data-testid={testId}
        data-no-translate
        value={current}
        disabled={saving}
        aria-label="App language"
        onChange={(event) => void handleChange(event.target.value)}
      >
        {APP_LANGUAGES.map((option) => (
          <option key={option.code} value={option.code}>
            {option.code === 'en-IN'
              ? option.label
              : `${option.nativeName} (${option.label})`}
          </option>
        ))}
      </select>
      <span className={styles.status} role="status" aria-live="polite">
        {saving ? 'Saving…' : error ? error : saved ? 'Saved.' : ''}
      </span>
    </div>
  );
}
