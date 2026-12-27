import { File } from 'expo-file-system';
import { API, type ApiErrorBody, type MobileRefreshResponse, type MobileSessionTokens } from './contracts';
import { clearStoredTokens, getTokens, persistTokens, type StoredTokens } from './tokens';
import { mockRequest } from './mock';

/** Live API base; override in dev with EXPO_PUBLIC_API_URL (e.g. http://localhost:3117). */
export const API_BASE = (process.env.EXPO_PUBLIC_API_URL || 'https://elo-lyart-ten.vercel.app').replace(/\/+$/, '');

/**
 * Web origin that hosts the public /auth/mobile Google handoff page. Defaults to API_BASE;
 * override with EXPO_PUBLIC_GOOGLE_AUTH_URL when the handoff page runs on a different origin
 * (e.g. a local Next.js dev server while the API points elsewhere).
 */
export const GOOGLE_AUTH_BASE = (process.env.EXPO_PUBLIC_GOOGLE_AUTH_URL || API_BASE).replace(/\/+$/, '');

/**
 * Dev-only fixture adapter switch. Strictly opt-in: the committed default is real
 * bearer calls. Never falls back to fixtures unless EXPO_PUBLIC_MOCK_API === '1'.
 */
export const MOCK_API = process.env.EXPO_PUBLIC_MOCK_API === '1';

export class ApiError extends Error {
  status: number;
  code: string;
  requestId?: string;
  retryable?: boolean;
  sessionExpired?: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    extra?: { requestId?: string; retryable?: boolean; sessionExpired?: boolean },
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = extra?.requestId;
    this.retryable = extra?.retryable;
    this.sessionExpired = extra?.sessionExpired;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function errorMessage(error: unknown): string {
  if (isApiError(error)) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}

/* ------------------------------------------------------------------ */
/* Session-expiry listeners                                             */
/* ------------------------------------------------------------------ */

type Listener = () => void;
const expiredListeners = new Set<Listener>();

export function onSessionExpired(listener: Listener): () => void {
  expiredListeners.add(listener);
  return () => {
    expiredListeners.delete(listener);
  };
}

function notifySessionExpired(): void {
  for (const listener of [...expiredListeners]) {
    try {
      listener();
    } catch {
      // listener errors must not break the request path
    }
  }
}

/* ------------------------------------------------------------------ */
/* Low-level request                                                    */
/* ------------------------------------------------------------------ */

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** JSON body (ignored when `form` is provided). */
  body?: unknown;
  /** Multipart body. */
  form?: FormData;
  /** Attach bearer + auto-refresh. Default true. */
  auth?: boolean;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

function parseErrorBody(body: unknown): { code: string; message: string; requestId?: string; retryable?: boolean } | null {
  if (!body || typeof body !== 'object') return null;
  const error = (body as Partial<ApiErrorBody>).error;
  if (!error || typeof error !== 'object') return null;
  if (typeof error.message !== 'string') return null;
  return {
    code: typeof error.code === 'string' && error.code ? error.code : 'unknown_error',
    message: error.message,
    requestId: typeof error.requestId === 'string' ? error.requestId : undefined,
    retryable: typeof error.retryable === 'boolean' ? error.retryable : undefined,
  };
}

function friendlyStatusMessage(status: number): string {
  if (status === 400 || status === 422) return 'Please check the details and try again.';
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'You do not have access to that right now.';
  if (status === 404) return 'We could not find that. Try refreshing.';
  if (status === 413) return 'That file is too large to upload.';
  if (status === 429) return 'Too many tries just now. Give it a minute and try again.';
  if (status >= 500) return 'Elo hit a snag on our side. Please try again in a moment.';
  return 'Something went wrong. Please try again.';
}

async function rawRequest(
  path: string,
  options: RequestOptions,
  accessToken: string | null,
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json', ...(options.headers ?? {}) };
  let body: BodyInit | undefined;
  if (options.form) {
    body = options.form;
  } else if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 60_000);
  try {
    return await fetch(`${API_BASE}${path}`, {
      method: options.method ?? (body !== undefined ? 'POST' : 'GET'),
      headers,
      body,
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ApiError(0, 'timeout', 'Elo took too long to answer. Check your connection and try again.', {
        retryable: true,
      });
    }
    throw new ApiError(0, 'network_error', 'Could not reach Elo. Check your connection and try again.', {
      retryable: true,
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text().catch(() => '');
  if (!text) return null;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Refresh (single-flight)                                              */
/* ------------------------------------------------------------------ */

let refreshInFlight: Promise<StoredTokens> | null = null;

export async function refreshTokens(): Promise<StoredTokens> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const current = getTokens();
    if (!current?.refreshToken) {
      throw new ApiError(401, 'unauthorized', 'Your session has expired. Please sign in again.', {
        sessionExpired: true,
      });
    }
    if (MOCK_API) {
      const response = await mockRequest<MobileRefreshResponse>(API.auth.mobile.refresh, {
        method: 'POST',
        body: { refreshToken: current.refreshToken },
        auth: false,
      });
      return persistTokens(response);
    }
    const response = await rawRequest(
      API.auth.mobile.refresh,
      { method: 'POST', body: { refreshToken: current.refreshToken }, auth: false, timeoutMs: 20_000 },
      null,
    );
    const parsed = await readJson(response);
    if (!response.ok) {
      const err = parseErrorBody(parsed);
      if (response.status === 401) {
        throw new ApiError(401, err?.code ?? 'unauthorized', err?.message ?? 'Your session has expired. Please sign in again.', {
          requestId: err?.requestId,
          sessionExpired: true,
        });
      }
      throw new ApiError(response.status, err?.code ?? 'refresh_failed', err?.message ?? friendlyStatusMessage(response.status), {
        requestId: err?.requestId,
        retryable: err?.retryable,
      });
    }
    const tokens = parsed as MobileRefreshResponse | null;
    if (!tokens || typeof tokens.accessToken !== 'string' || typeof tokens.refreshToken !== 'string') {
      throw new ApiError(500, 'internal_error', 'Elo sent an unexpected session response. Please sign in again.', {
        sessionExpired: true,
      });
    }
    return persistTokens(tokens);
  })();
  try {
    return await refreshInFlight;
  } finally {
    refreshInFlight = null;
  }
}

async function expireSession(): Promise<never> {
  await clearStoredTokens();
  notifySessionExpired();
  throw new ApiError(401, 'unauthorized', 'Your session has expired. Please sign in again.', {
    sessionExpired: true,
  });
}

/* ------------------------------------------------------------------ */
/* Public request API                                                   */
/* ------------------------------------------------------------------ */

/** Authenticated fetch with proactive refresh + one 401 refresh/retry. */
async function authorizedFetch(path: string, options: RequestOptions): Promise<Response> {
  const useAuth = options.auth !== false;
  let tokens = useAuth ? getTokens() : null;
  let refreshedProactively = false;

  // Refresh a token that is expired or about to expire, when a refresh token exists.
  if (useAuth && tokens?.refreshToken && tokens.expiresAt > 0 && Date.now() > tokens.expiresAt - 45_000) {
    try {
      tokens = await refreshTokens();
      refreshedProactively = true;
    } catch (error) {
      if (isApiError(error) && error.sessionExpired) {
        await expireSession();
      }
      // Network refresh failure: fall through and try the request with the old token.
    }
  }

  let response = await rawRequest(path, options, useAuth ? (tokens?.accessToken ?? null) : null);

  if (response.status === 401 && useAuth) {
    const current = getTokens();
    if (!current?.refreshToken) {
      await expireSession();
    }
    if (refreshedProactively) {
      // We already rotated right before this attempt; treat the 401 as a dead session.
      await expireSession();
    }
    try {
      const next = await refreshTokens();
      response = await rawRequest(path, options, next.accessToken);
    } catch (error) {
      if (isApiError(error) && error.sessionExpired) {
        await expireSession();
      }
      throw error;
    }
    if (response.status === 401) {
      await expireSession();
    }
  }

  return response;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (MOCK_API) return mockRequest<T>(path, options);

  const response = await authorizedFetch(path, options);
  const parsed = response.status === 204 ? null : await readJson(response);
  if (!response.ok) {
    const err = parseErrorBody(parsed);
    if (response.status === 401 && options.auth !== false) {
      await expireSession();
    }
    throw new ApiError(
      response.status,
      err?.code ?? 'http_error',
      err?.message ?? friendlyStatusMessage(response.status),
      { requestId: err?.requestId, retryable: err?.retryable },
    );
  }
  return parsed as T;
}

export interface TextResponse {
  text: string;
  filename: string | null;
  contentType: string | null;
}

/**
 * Authenticated request for non-JSON responses (e.g. calendar `.ics`). Uses the same bearer +
 * refresh flow; errors still decode the standard JSON error envelope.
 */
export async function apiTextRequest(
  path: string,
  options: RequestOptions = {},
): Promise<TextResponse> {
  if (MOCK_API) {
    const text = await mockRequest<string>(path, options);
    return { text, filename: 'elo-reminder.ics', contentType: 'text/calendar; charset=utf-8' };
  }

  const response = await authorizedFetch(path, options);
  if (!response.ok) {
    const parsed = await readJson(response);
    const err = parseErrorBody(parsed);
    if (response.status === 401 && options.auth !== false) {
      await expireSession();
    }
    throw new ApiError(
      response.status,
      err?.code ?? 'http_error',
      err?.message ?? friendlyStatusMessage(response.status),
      { requestId: err?.requestId, retryable: err?.retryable },
    );
  }

  const text = await response.text();
  const disposition = response.headers.get('content-disposition') ?? '';
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)/i.exec(disposition);
  let filename: string | null = null;
  if (match?.[1]) {
    try {
      filename = decodeURIComponent(match[1].trim().replace(/^"|"$/g, ''));
    } catch {
      filename = match[1].trim().replace(/^"|"$/g, '');
    }
  }
  return { text, filename, contentType: response.headers.get('content-type') };
}

/** Fetch helper for public/unauthenticated routes (login, signup, refresh). */
export function apiPublicRequest<T>(path: string, options: Omit<RequestOptions, 'auth'> = {}): Promise<T> {
  return apiRequest<T>(path, { ...options, auth: false });
}

/** Best-effort server-side refresh-token revoke; local tokens are always dropped by the caller. */
export async function revokeMobileSession(): Promise<void> {
  const tokens = getTokens();
  if (!tokens?.refreshToken || MOCK_API) return;
  try {
    await rawRequest(
      API.auth.mobile.logout,
      { method: 'POST', body: { refreshToken: tokens.refreshToken }, auth: false, timeoutMs: 8_000 },
      null,
    );
  } catch {
    // Best-effort — logout is idempotent and local sign-out must not depend on the network.
  }
}

/**
 * Helper for multipart file parts.
 *
 * Expo SDK 58 replaces global `fetch` with `expo/fetch`, whose FormData encoder only
 * accepts strings, Blobs, or objects exposing `bytes()` — the legacy React Native
 * `{ uri, name, type }` part throws "Unsupported FormDataPart implementation" and the
 * upload never reaches the server. Read the file through expo-file-system and hand
 * `expo/fetch` a part it understands (name + content type + real bytes).
 */
export function filePart(uri: string, name: string, type: string): Blob {
  const file = new File(uri);
  let size = 0;
  try {
    size = file.exists ? file.size : 0;
  } catch {
    size = 0;
  }
  return {
    name,
    type,
    size,
    bytes: async () => new Uint8Array(await file.bytes()),
  } as unknown as Blob;
}

export type { MobileSessionTokens };
