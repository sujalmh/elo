import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { MobileSessionTokens } from './contracts';

const KEY_ACCESS = 'elo.mobile.accessToken';
const KEY_REFRESH = 'elo.mobile.refreshToken';
const KEY_EXPIRES = 'elo.mobile.expiresAt';

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

let cached: StoredTokens | null = null;
let loaded = false;

function secureAvailable(): boolean {
  return Platform.OS === 'ios' || Platform.OS === 'android';
}

async function readItem(key: string): Promise<string | null> {
  if (!secureAvailable()) return null;
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null;
  }
}

async function writeItem(key: string, value: string): Promise<void> {
  if (!secureAvailable()) return;
  try {
    await SecureStore.setItemAsync(key, value);
  } catch {
    // Keychain write failed (e.g. device locked) — keep the in-memory session for this launch.
  }
}

async function deleteItem(key: string): Promise<void> {
  if (!secureAvailable()) return;
  try {
    await SecureStore.deleteItemAsync(key);
  } catch {
    // ignore
  }
}

/** Loads tokens from SecureStore once at startup. */
export async function loadTokens(): Promise<StoredTokens | null> {
  if (loaded) return cached;
  loaded = true;
  const [accessToken, refreshToken, expiresRaw] = await Promise.all([
    readItem(KEY_ACCESS),
    readItem(KEY_REFRESH),
    readItem(KEY_EXPIRES),
  ]);
  if (!accessToken || !refreshToken) {
    cached = null;
    return null;
  }
  const expiresAt = Number(expiresRaw);
  cached = { accessToken, refreshToken, expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0 };
  return cached;
}

export function getTokens(): StoredTokens | null {
  return cached;
}

export function updateMemoryTokens(tokens: StoredTokens | null): void {
  cached = tokens;
  loaded = true;
}

/** Persist a rotated token pair; always replaces BOTH tokens. */
export async function persistTokens(tokens: MobileSessionTokens | StoredTokens): Promise<StoredTokens> {
  const next: StoredTokens = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
  };
  cached = next;
  loaded = true;
  await Promise.all([
    writeItem(KEY_ACCESS, next.accessToken),
    writeItem(KEY_REFRESH, next.refreshToken),
    writeItem(KEY_EXPIRES, String(next.expiresAt)),
  ]);
  return next;
}

export async function clearStoredTokens(): Promise<void> {
  cached = null;
  loaded = true;
  await Promise.all([deleteItem(KEY_ACCESS), deleteItem(KEY_REFRESH), deleteItem(KEY_EXPIRES)]);
}
