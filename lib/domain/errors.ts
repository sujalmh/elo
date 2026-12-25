// Shared API error primitives. Pure TypeScript (no I/O, no env) so client code can use them too.
// Transport shapes (`ApiErrorBody`, `ApiErrorCode`) are defined in `@/lib/contracts`; this file adds
// the throwable `AppError` and the single mapping from thrown errors to the wire envelope.

import type { ApiErrorBody, ApiErrorCode } from '@/lib/contracts';

/**
 * Codes the server plumbing itself raises that are not yet in the contract's `ApiErrorCode` union.
 * (Reported to the manager; once added upstream these collapse into `ApiErrorCode`.)
 */
export type PlumbingErrorCode =
  | 'invalid_credentials'
  | 'not_in_crew'
  | 'checkin_required'
  | 'proof_state_invalid'
  | 'not_configured';

/** Every error code an `AppError` may carry. Wire-compatible with `ApiErrorBody['error']['code']`. */
export type AppErrorCode = ApiErrorCode | PlumbingErrorCode;

const DEFAULT_STATUS: Record<AppErrorCode, number> = {
  unauthorized: 401,
  invalid_credentials: 401,
  forbidden: 403,
  not_in_crew: 403,
  not_found: 404,
  validation_error: 400,
  invalid_quote: 400,
  invalid_code: 400,
  conflict: 409,
  already_in_crew: 409,
  already_checked_in: 409,
  duplicate_audio: 409,
  crew_full: 409,
  vouch_unavailable: 409,
  not_scheduled: 409,
  season_closed: 409,
  checkin_required: 409,
  proof_state_invalid: 409,
  file_too_large: 413,
  unsupported_mime: 415,
  asr_unclear: 422,
  audio_too_long: 422,
  audio_too_short: 422,
  quote_blocked: 422,
  rate_limited: 429,
  upload_cap_reached: 429,
  credits_exhausted: 402,
  ai_disabled: 503,
  ai_unavailable: 503,
  budget_guard: 503,
  not_configured: 503,
  internal_error: 500,
};

export interface AppErrorOptions {
  /** Override the default HTTP status for the code (rarely needed). */
  status?: number;
  retryable?: boolean;
  /** Server-side diagnostics only. Never serialized to clients or logs. */
  details?: unknown;
  cause?: unknown;
}

/**
 * An expected, client-safe API failure. `message` is shown to the user, so keep it plain and
 * never include secrets, SQL, stack traces or third-party payloads.
 */
export class AppError extends Error {
  readonly code: AppErrorCode;
  readonly status: number;
  readonly retryable: boolean;
  readonly details?: unknown;

  constructor(code: AppErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.status = options.status ?? DEFAULT_STATUS[code] ?? 500;
    // 429 and 5xx are worth retrying unless a caller explicitly says otherwise.
    this.retryable = options.retryable ?? (this.status === 429 || this.status >= 500);
    this.details = options.details;
  }

  static unauthorized(message = 'Please sign in to continue.'): AppError {
    return new AppError('unauthorized', message);
  }

  static forbidden(message = "You don't have access to this."): AppError {
    return new AppError('forbidden', message);
  }

  static notFound(message = "We couldn't find that."): AppError {
    return new AppError('not_found', message);
  }

  static validation(message: string, details?: unknown): AppError {
    return new AppError('validation_error', message, { details });
  }

  static conflict(code: AppErrorCode = 'conflict', message = 'That conflicts with something already saved.'): AppError {
    return new AppError(code, message);
  }

  static rateLimited(message = 'Too many tries. Please wait a moment and try again.'): AppError {
    return new AppError('rate_limited', message);
  }

  static notConfigured(missing: readonly string[] = []): AppError {
    const suffix = missing.length > 0 ? ` Missing: ${missing.join(', ')}.` : '';
    return new AppError('not_configured', `Elo isn't fully set up on the server yet.${suffix}`);
  }

  static internal(message = 'Something went wrong on our side. Please try again.'): AppError {
    return new AppError('internal_error', message);
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * Map any thrown value to `{ status, body }`. Unknown errors never leak their message to clients;
 * callers decide what to log (log the returned `body.error.requestId` with the server-side error).
 */
export function toApiErrorBody(error: unknown, requestId?: string): { status: number; body: ApiErrorBody } {
  if (error instanceof AppError) {
    return {
      status: error.status,
      body: {
        error: {
          code: error.code,
          message: error.message,
          ...(requestId ? { requestId } : {}),
          ...(error.retryable ? { retryable: true } : {}),
        },
      },
    };
  }

  return {
    status: 500,
    body: {
      error: {
        code: 'internal_error',
        message: 'Something went wrong on our side. Please try again.',
        ...(requestId ? { requestId } : {}),
        retryable: true,
      },
    },
  };
}
