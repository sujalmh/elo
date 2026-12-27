import 'server-only';
import { cookies } from 'next/headers';
import {
  APP_LANGUAGE_COOKIE,
  DEFAULT_APP_LANGUAGE,
  normalizeAppLanguage,
  type AppLanguage,
} from '@/lib/domain/languages';

/** Request app language from the `elo_app_lang` cookie (falls back to English). */
export async function getRequestAppLanguage(): Promise<AppLanguage> {
  try {
    const store = await cookies();
    return normalizeAppLanguage(store.get(APP_LANGUAGE_COOKIE)?.value ?? DEFAULT_APP_LANGUAGE);
  } catch {
    return DEFAULT_APP_LANGUAGE;
  }
}
