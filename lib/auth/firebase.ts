// Server-only Firebase ID token verification for Google sign-in.
//
// Verifies the token's RS256 signature against Google's public securetoken JWKS (no service
// account / admin secret needed), then checks audience = Firebase project id, issuer, expiry,
// and the Google identity claims we bridge into Supabase. Every failure is mapped to a safe
// AppError: 401 unauthorized for a bad token, 503 when the server config or Google's JWKS is
// unavailable. Token contents and jose error details never reach the client or the logs.

import {
  createRemoteJWKSet,
  errors,
  jwtVerify,
  type JWTVerifyGetKey,
  type JWTPayload,
} from 'jose';
import { AppError } from '@/lib/domain/errors';
import { EnvNotConfiguredError, getEnv } from '@/lib/env';

export interface FirebaseIdentity {
  /** Firebase uid (`sub`), ≤128 chars. */
  uid: string;
  /** Lowercased, trimmed email. */
  email: string;
  name: string | null;
  picture: string | null;
  emailVerified: true;
}

/** Safe, generic failure for an ID token that could not be verified. Always HTTP 401. */
export class FirebaseTokenError extends AppError {
  constructor(message = "Google sign-in couldn't be verified. Please try again.") {
    super('unauthorized', message);
    this.name = 'FirebaseTokenError';
  }
}

export const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

const MAX_TOKEN_LENGTH = 8192;
const CLOCK_TOLERANCE_SECONDS = 5;
const MAX_NAME_LENGTH = 100;
const MAX_PICTURE_LENGTH = 2048;

let remoteJwks: JWTVerifyGetKey | null = null;

/** Lazily created module-level remote JWKS resolver (jose caches keys + handles rotation). */
function getRemoteJwks(): JWTVerifyGetKey {
  if (!remoteJwks) {
    remoteJwks = createRemoteJWKSet(new URL(FIREBASE_JWKS_URL), {
      timeoutDuration: 5000,
      cooldownDuration: 30_000,
      cacheMaxAge: 60 * 60_000,
    });
  }
  return remoteJwks;
}

export interface VerifyFirebaseIdTokenOptions {
  /** Firebase project id. Defaults to env `NEXT_PUBLIC_FIREBASE_PROJECT_ID` (or `FIREBASE_PROJECT_ID`). */
  projectId?: string;
  /** Key resolver override (tests pass `createLocalJWKSet`); defaults to Google's remote JWKS. */
  jwks?: JWTVerifyGetKey;
  /** Current time in epoch milliseconds (tests); defaults to `Date.now()`. */
  now?: number;
}

function unauthorized(): FirebaseTokenError {
  return new FirebaseTokenError();
}

function unavailable(): AppError {
  return new AppError('internal_error', 'Google sign-in is unavailable right now. Please try again.', {
    status: 503,
  });
}

/** True when a jose failure came from fetching/parsing the JWKS itself (not from the token). */
function isJwksFetchFailure(error: unknown): boolean {
  if (error instanceof errors.JWKSTimeout) return true;
  // fetch() rejects with TypeError when DNS/connectivity fails.
  if (error instanceof TypeError) return true;
  if (error instanceof errors.JOSEError) {
    return (
      error.message.startsWith('Expected 200 OK from the JSON Web Key Set') ||
      error.message.startsWith('Failed to parse the JSON Web Key Set')
    );
  }
  return false;
}

function resolveProjectId(explicit?: string): string | undefined {
  const value = explicit?.trim() || getEnv().firebaseProjectId?.trim();
  return value ? value : undefined;
}

function claimString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function extractName(payload: JWTPayload): string | null {
  const raw = claimString(payload.name);
  if (!raw) return null;
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  return collapsed === '' ? null : Array.from(collapsed).slice(0, MAX_NAME_LENGTH).join('');
}

function extractPicture(payload: JWTPayload): string | null {
  const raw = claimString(payload.picture);
  if (!raw || raw.length > MAX_PICTURE_LENGTH) return null;
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Verify a Firebase ID token and return the Google identity it proves.
 *
 * Throws `not_configured` (503) when the Firebase project id is missing, a 503 AppError when
 * Google's JWKS cannot be fetched, and `FirebaseTokenError` (401 `unauthorized`) for anything
 * wrong with the token itself.
 */
export async function verifyFirebaseIdToken(
  idToken: string,
  options: VerifyFirebaseIdTokenOptions = {},
): Promise<FirebaseIdentity> {
  if (typeof idToken !== 'string' || idToken.length === 0 || idToken.length > MAX_TOKEN_LENGTH) {
    throw unauthorized();
  }

  const projectId = resolveProjectId(options.projectId);
  if (!projectId) {
    throw new EnvNotConfiguredError(['NEXT_PUBLIC_FIREBASE_PROJECT_ID']);
  }

  let payload: JWTPayload;
  try {
    const result = await jwtVerify(idToken, options.jwks ?? getRemoteJwks(), {
      issuer: `https://securetoken.google.com/${projectId}`,
      audience: projectId,
      algorithms: ['RS256'],
      requiredClaims: ['exp', 'sub', 'aud', 'iss'],
      clockTolerance: CLOCK_TOLERANCE_SECONDS,
      ...(options.now !== undefined ? { currentDate: new Date(options.now) } : {}),
    });
    payload = result.payload;
  } catch (error) {
    if (isJwksFetchFailure(error)) {
      console.error('[auth/firebase] JWKS fetch failed', {
        name: error instanceof Error ? error.name : typeof error,
      });
      throw unavailable();
    }
    throw unauthorized();
  }

  const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (uid === '' || uid.length > 128) throw unauthorized();

  // Firebase sends a boolean; strings like "true" are not accepted.
  if (payload.email_verified !== true) throw unauthorized();

  const email = claimString(payload.email);
  if (!email || email.length > 254 || /\s/.test(email)) throw unauthorized();
  const at = email.indexOf('@');
  if (at <= 0 || at === email.length - 1 || email.indexOf('@', at + 1) !== -1) throw unauthorized();

  if (payload.auth_time !== undefined) {
    if (typeof payload.auth_time !== 'number' || !Number.isFinite(payload.auth_time)) {
      throw unauthorized();
    }
  }

  return {
    uid,
    email: email.toLowerCase(),
    name: extractName(payload),
    picture: extractPicture(payload),
    emailVerified: true,
  };
}
