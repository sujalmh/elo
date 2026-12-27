// Pure, user-facing copy for every Google sign-in failure path. No Firebase or
// network imports here so the mapping is easy to read and reuse.

export interface GoogleErrorInput {
  /** Firebase auth error code, e.g. `auth/popup-blocked`. */
  code?: string | null;
  /** HTTP status from POST /api/auth/google, or 0 for a network failure. */
  status?: number | null;
  /** Server-provided message from the JSON error envelope, if any. */
  message?: string | null;
}

export const GOOGLE_CANCELLED_MESSAGE =
  'Google sign-in was cancelled. Try again, or use email and password.';

const GOOGLE_UNAVAILABLE_MESSAGE =
  "Google sign-in isn't available right now. Use email and password instead.";

const GOOGLE_UNAUTHORIZED_MESSAGE =
  "Google sign-in couldn't be verified. Try again, or use email and password.";

const GOOGLE_NETWORK_MESSAGE = "Couldn't reach Elo. Check your connection and try again.";

const GOOGLE_DEFAULT_MESSAGE =
  "Google sign-in didn't work just now. Try again, or use email and password.";

const GOOGLE_BLOCKED_MESSAGE =
  'Your browser blocked the Google sign-in window. Allow pop-ups for Elo and try again, or use email and password.';

const GOOGLE_REDIRECT_MISSING_MESSAGE =
  "Google sign-in didn't finish in this browser. Allow pop-ups for Elo and try again, or use email and password.";

/**
 * Warm, specific copy for Google sign-in failures. Server messages for 400/429/503
 * are already written for people, so they win when present; everything else maps
 * from the HTTP status or Firebase error code, always keeping email/password as
 * the fallback path.
 */
export function googleErrorMessage(input: GoogleErrorInput = {}): string {
  const status = typeof input.status === 'number' ? input.status : null;
  const serverMessage = typeof input.message === 'string' ? input.message.trim() : '';

  if (status !== null) {
    if (status === 0 || status === 404) return GOOGLE_NETWORK_MESSAGE;
    if (status === 401) return GOOGLE_UNAUTHORIZED_MESSAGE;
    if (status === 429) {
      return (
        serverMessage ||
        'Too many Google sign-in attempts. Wait a minute and try again, or use email and password.'
      );
    }
    if (status === 503) return serverMessage || GOOGLE_UNAVAILABLE_MESSAGE;
    if (status === 400) return serverMessage || GOOGLE_DEFAULT_MESSAGE;
    if (status >= 500) return GOOGLE_UNAVAILABLE_MESSAGE;
    if (status >= 400) return serverMessage || GOOGLE_DEFAULT_MESSAGE;
  }

  const code = (input.code ?? '').trim();

  switch (code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
    case 'auth/redirect-cancelled-by-user':
      return GOOGLE_CANCELLED_MESSAGE;
    case 'auth/popup-blocked':
      return GOOGLE_BLOCKED_MESSAGE;
    case 'auth/redirect-result-missing':
      return GOOGLE_REDIRECT_MISSING_MESSAGE;
    case 'auth/network-request-failed':
    case 'auth/timeout':
      return GOOGLE_NETWORK_MESSAGE;
    case 'auth/unauthorized-domain':
      return "Google sign-in isn't available on this address yet. Use email and password for now.";
    case 'auth/operation-not-allowed':
      return "Google sign-in isn't switched on for Elo yet. Use email and password for now.";
    case 'auth/invalid-api-key':
    case 'auth/api-key-not-valid':
    case 'auth/api-key-not-valid.-please-pass-a-valid-api-key.':
    case 'auth/configuration-not-found':
    case 'auth/invalid-app-credential':
      return "Google sign-in isn't set up correctly right now. Use email and password for now, or try again shortly.";
    case 'auth/operation-not-supported-in-this-environment':
    case 'auth/web-storage-unsupported':
    case 'auth/argument-error':
      return "This browser couldn't open Google sign-in. Use email and password instead.";
    default:
      return GOOGLE_DEFAULT_MESSAGE;
  }
}
