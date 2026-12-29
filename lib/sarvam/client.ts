// Server-only Sarvam AI transport layer (architecture §7).
//
// One place for:
//   - config guards (AI_DISABLED, atomic budget/quota holds, API key),
//   - raw HTTP calls with AbortController timeouts, one transport retry on network/5xx only,
//     and per-route deadline budgets (429 is never retried),
//   - best-effort `api_usage` logging (one row per HTTP attempt; never transcript/audio/email/key),
//   - cost estimation from Sarvam PAYG rates.
//
// Structured chat is DeepSeek-only (reasoning_effort "none"); sar-105b is retired from active duty.
//
// Never import from client components. Never log request bodies, transcripts, audio, or secrets.
// Never add Sarvam's paid translation API here: UI strings are static JSON dictionaries under
// lib/i18n/translations and are translated at build/development time only (zero runtime cost).

import { createHash } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { SarvamAIClient } from 'sarvamai';
import { AppError } from '@/lib/domain/errors';
import { getEnv, requireSarvamEnv, type SarvamEnv } from '@/lib/env';
import { proofDayStartAt, proofDateFor } from '@/lib/scoring/calendar';
import type { OllieLang } from '@/lib/domain/types';

export const SARVAM_BASE_URL = 'https://api.sarvam.ai';
export const TTS_BUCKET = 'tts-audio';

/* ------------------------------------------------------------------ */
/* Cost model (PAYG rates, product-spec §7.4)                          */
/* ------------------------------------------------------------------ */

/** Structured chat model (DeepSeek only): ₹10 per 1M input tokens, ₹25 per 1M output tokens. */
export const CHAT_INPUT_INR_PER_MILLION = 10;
export const CHAT_OUTPUT_INR_PER_MILLION = 25;
/** Saaras v4 STT: ₹0.49 per audio minute. */
export const STT_INR_PER_MINUTE = 0.49;
/** Bulbul v4 Flash TTS: ₹2 per 1,000 characters. */
export const TTS_INR_PER_1000_CHARS = 2;
/** Prism: ₹4 per 1M input tokens. */
export const PRISM_INPUT_INR_PER_MILLION = 4;

function round4(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}

export function estimateChatCostInr(inputTokens: number | null | undefined, outputTokens: number | null | undefined): number {
  const input = typeof inputTokens === 'number' && inputTokens > 0 ? inputTokens : 0;
  const output = typeof outputTokens === 'number' && outputTokens > 0 ? outputTokens : 0;
  const cost = (input / 1_000_000) * CHAT_INPUT_INR_PER_MILLION + (output / 1_000_000) * CHAT_OUTPUT_INR_PER_MILLION;
  return round4(cost);
}

export function estimateSttCostInr(audioSeconds: number | null | undefined): number {
  const seconds = typeof audioSeconds === 'number' && audioSeconds > 0 ? audioSeconds : 0;
  return round4((seconds / 60) * STT_INR_PER_MINUTE);
}

export function estimateTtsCostInr(chars: number | null | undefined): number {
  const count = typeof chars === 'number' && chars > 0 ? chars : 0;
  return round4((count / 1000) * TTS_INR_PER_1000_CHARS);
}

export function estimatePrismCostInr(inputTokens: number | null | undefined): number {
  const tokens = typeof inputTokens === 'number' && inputTokens > 0 ? inputTokens : 0;
  return round4((tokens / 1_000_000) * PRISM_INPUT_INR_PER_MILLION);
}

/** Outbound Voice Agents call cost: `seconds / 60 * ratePerMinute` (default rate 0). */
export function estimateVoiceCallCostInr(
  seconds: number | null | undefined,
  ratePerMinute: number | null | undefined,
): number {
  const duration = typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const rate = typeof ratePerMinute === 'number' && Number.isFinite(ratePerMinute) && ratePerMinute > 0 ? ratePerMinute : 0;
  return round4((duration / 60) * rate);
}

export const VOICE_CALL_MODEL = 'sarvam-voice-agents';

/** Rough token estimate when Prism (or a failed chat call) reports no usage: chars / 4. */
export function estimateTokensFromChars(chars: number): number {
  return Math.max(1, Math.ceil(chars / 4));
}

/* ------------------------------------------------------------------ */
/* Guards                                                              */
/* ------------------------------------------------------------------ */

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function optionalUuid(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  return UUID_PATTERN.test(value) ? value : null;
}

export type AiCallKind = 'chat' | 'prism' | 'stt' | 'tts' | 'voice_call' | 'other';

/** Conservative per-call reservation amounts (INR) for atomic budget holds. */
export const AI_BUDGET_HOLD_AMOUNTS_INR: Record<AiCallKind, number> = {
  chat: 0.35,
  prism: 0.05,
  stt: 0.25,
  tts: 0.1,
  voice_call: 1.0,
  other: 0.1,
};

export interface AiCallContext {
  admin: SupabaseClient;
  userId: string | null;
  proofId?: string | null;
  route: string;
  kind?: AiCallKind;
  holdAmountInr?: number;
}

export interface AiGuard extends SarvamEnv {
  /** Present when the atomic budget RPC created a hold (null when RPC missing/failed/open). */
  holdId: string | null;
  /** Release the hold (idempotent, never throws). Call from a finally block. */
  release: () => Promise<void>;
}

function guardErrorForReason(reason: unknown): AppError | null {
  if (reason === 'user_quota_guard') {
    return new AppError('user_quota_guard', "You've reached today's Ollie request limit. Try again tomorrow.", {
      status: 429,
      retryable: false,
    });
  }
  if (reason === 'user_budget_guard') {
    return new AppError('user_budget_guard', "You've reached today's Ollie limit. Try again tomorrow.", {
      status: 429,
      retryable: false,
    });
  }
  if (reason === 'budget_guard') {
    return new AppError('budget_guard', 'Ollie is resting for today. Try again tomorrow.', {
      status: 503,
      retryable: false,
    });
  }
  return null;
}

export function creditsExhaustedError(cause?: unknown): AppError {
  return new AppError('credits_exhausted', "Ollie is unavailable. Try again later.", {
    status: 402,
    retryable: false,
    cause,
  });
}

/** Global AI guard errors that must reach the caller (not swallowed into degraded results). */
export function isGuardAppError(error: unknown): error is AppError {
  return (
    error instanceof AppError &&
    (error.code === 'ai_disabled' ||
      error.code === 'budget_guard' ||
      error.code === 'user_budget_guard' ||
      error.code === 'user_quota_guard' ||
      error.code === 'credits_exhausted')
  );
}

async function releaseBudgetHold(
  admin: SupabaseClient,
  holdId: string | null,
  now: Date = new Date(),
): Promise<void> {
  if (!holdId) return;
  try {
    if (typeof (admin as { rpc?: unknown }).rpc !== 'function') return;
    const { error } = await admin.rpc('release_ai_budget_hold', {
      p_hold_id: holdId,
      p_now: now.toISOString(),
    });
    if (error) console.error('[sarvam] budget hold release failed', { code: error.code });
  } catch (error) {
    console.error('[sarvam] budget hold release threw', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
}

/**
 * Reserve a temporary Proof-Day budget/quota hold via the atomic RPC.
 * Fail-open when the RPC/table is missing or errors (deploy-safe before migration 0010).
 */
export async function reserveAiBudget(
  ctx: AiCallContext,
  now: Date = new Date(),
  options: { kind?: AiCallKind; amountInr?: number } = {},
): Promise<{ holdId: string | null; release: () => Promise<void> }> {
  const settings = getEnv();
  const kind = options.kind ?? ctx.kind ?? 'other';
  const amount = options.amountInr ?? ctx.holdAmountInr ?? AI_BUDGET_HOLD_AMOUNTS_INR[kind];
  if (typeof (ctx.admin as { rpc?: unknown }).rpc !== 'function') {
    return { holdId: null, release: async () => {} };
  }
  try {
    const proofDate = proofDateFor(now);
    const windowStart = proofDayStartAt(proofDate);
    const { data, error } = await ctx.admin.rpc('ai_budget_reserve', {
      p_user_id: optionalUuid(ctx.userId),
      p_kind: kind,
      p_amount_inr: amount,
      p_daily_budget_inr: settings.aiUserDailyBudgetInr,
      p_global_budget_inr: settings.dailyAiBudgetInr,
      p_daily_request_limit: settings.aiUserDailyRequestLimit,
      p_route: ctx.route,
      p_window_start: windowStart.toISOString(),
      p_now: now.toISOString(),
    });
    if (error) {
      console.error('[sarvam] budget reserve failed (failing open)', { code: error.code });
      return { holdId: null, release: async () => {} };
    }
    const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
    if (!row || typeof row.allowed !== 'boolean') {
      console.error('[sarvam] budget reserve returned an unexpected shape (failing open)');
      return { holdId: null, release: async () => {} };
    }
    if (row.allowed === false) {
      throw guardErrorForReason(row.reason) ?? new AppError('budget_guard', 'Ollie is resting for today. Try again tomorrow.', { status: 503, retryable: false });
    }
    const holdId = typeof row.hold_id === 'string' && row.hold_id ? row.hold_id : null;
    let released = false;
    return {
      holdId,
      release: async () => {
        if (released) return;
        released = true;
        await releaseBudgetHold(ctx.admin, holdId, now);
      },
    };
  } catch (error) {
    if (isGuardAppError(error)) throw error;
    console.error('[sarvam] budget reserve threw (failing open)', {
      code: error instanceof Error ? error.name : 'unknown',
    });
    return { holdId: null, release: async () => {} };
  }
}

/**
 * Outbound voice dialing budget gate: AI_DISABLED first, then the same atomic budget/quota hold
 * without requiring the standard SARVAM_API_KEY (voice uses its own key set).
 */
export async function assertVoiceCallAllowed(
  admin: SupabaseClient,
  userId: string | null,
  route: string,
  now: Date = new Date(),
): Promise<{ holdId: string | null; release: () => Promise<void> }> {
  const settings = getEnv();
  if (settings.aiDisabled) {
    throw new AppError('ai_disabled', 'Ollie is off. Try again later.', {
      status: 503,
      retryable: false,
    });
  }
  return reserveAiBudget(
    { admin, userId, proofId: null, route, kind: 'voice_call' },
    now,
    { kind: 'voice_call', amountInr: AI_BUDGET_HOLD_AMOUNTS_INR.voice_call },
  );
}

/**
 * Enforce the AI kill switch + atomic per-user/global budget/quota before any Sarvam HTTP attempt.
 * Order: AI_DISABLED (503 ai_disabled) → budget RPC (fail-open if missing/error) → key check.
 */
export async function assertAiAllowed(
  ctx: AiCallContext,
  now: Date = new Date(),
  options: { kind?: AiCallKind; amountInr?: number } = {},
): Promise<AiGuard> {
  const settings = getEnv();
  if (settings.aiDisabled) {
    throw new AppError('ai_disabled', 'Ollie is off. Try again later.', {
      status: 503,
      retryable: false,
    });
  }

  const hold = await reserveAiBudget(ctx, now, options);
  try {
    // API key presence is checked last so AI_DISABLED works even without a key configured.
    const env = requireSarvamEnv();
    return { ...env, holdId: hold.holdId, release: hold.release };
  } catch (error) {
    await hold.release();
    throw error;
  }
}

/* ------------------------------------------------------------------ */
/* Usage logging                                                       */
/* ------------------------------------------------------------------ */

export const USAGE_META_ALLOWED_KEYS = [
  'attempt',
  'repair',
  'schema_valid',
  'model_role',
  'cache',
  'cached',
  'phase',
  'kind',
  'voice_status',
] as const;

export type UsageMeta = Record<string, string | number | boolean | null | undefined>;

/** Keep only small whitelisted primitives in `api_usage.meta`; never strings. */
export function sanitizeUsageMeta(meta: UsageMeta | null | undefined): Record<string, string | number | boolean> | null {
  if (!meta || typeof meta !== 'object') return null;
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const key of USAGE_META_ALLOWED_KEYS) {
    if (!(key in meta)) continue;
    const value = meta[key];
    if (value === null || value === undefined) continue;
    if (typeof value === 'boolean') {
      out[key] = value;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = Math.round(value * 1000) / 1000;
    } else if (typeof value === 'string') {
      const trimmed = value.replace(/\s+/g, ' ').trim().slice(0, 40);
      if (trimmed) out[key] = trimmed;
    } else {
      continue;
    }
    count += 1;
    if (count >= 8) break;
  }
  return Object.keys(out).length > 0 ? out : null;
}

export interface UsageRowInput {
  requestId?: string | null;
  userId?: string | null;
  proofId?: string | null;
  route: string;
  model: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  chars?: number | null;
  audioSeconds?: number | null;
  latencyMs?: number | null;
  estimatedCostInr?: number | null;
  status: 'ok' | 'error';
  httpStatus?: number | null;
  errorCode?: string | null;
  meta?: UsageMeta | null;
}

/** Best-effort insert into `api_usage`. Never throws and never logs content or secrets. */
export async function logUsage(admin: SupabaseClient, row: UsageRowInput): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      request_id: row.requestId ?? null,
      user_id: optionalUuid(row.userId),
      proof_id: optionalUuid(row.proofId),
      route: row.route,
      provider: 'sarvam',
      model: row.model,
      input_tokens: typeof row.inputTokens === 'number' ? Math.max(0, Math.round(row.inputTokens)) : null,
      output_tokens: typeof row.outputTokens === 'number' ? Math.max(0, Math.round(row.outputTokens)) : null,
      chars: typeof row.chars === 'number' ? Math.max(0, Math.round(row.chars)) : null,
      audio_seconds:
        typeof row.audioSeconds === 'number' && Number.isFinite(row.audioSeconds)
          ? Math.round(row.audioSeconds * 1000) / 1000
          : null,
      latency_ms: typeof row.latencyMs === 'number' ? Math.max(0, Math.round(row.latencyMs)) : null,
      estimated_cost_inr: typeof row.estimatedCostInr === 'number' ? round4(row.estimatedCostInr) : null,
      status: row.status,
      http_status: typeof row.httpStatus === 'number' && row.httpStatus > 0 ? row.httpStatus : null,
      error_code: row.errorCode ? row.errorCode.slice(0, 80) : null,
    };
    const meta = sanitizeUsageMeta(row.meta);
    if (meta) payload.meta = meta;
    let error: { code?: string } | null = null;
    try {
      const result = await admin.from('api_usage').insert(payload);
      error = result.error ?? null;
    } catch (thrown) {
      if (!meta) throw thrown;
      error = { code: thrown instanceof Error ? thrown.name : 'unknown' };
    }
    if (error) {
      if (meta) {
        // Deploy-safe before migration 0010: retry without the additive `meta` column.
        const fallback = { ...payload };
        delete fallback.meta;
        try {
          const retry = await admin.from('api_usage').insert(fallback);
          if (retry.error) console.error('[sarvam] usage log failed', { code: retry.error.code });
          return;
        } catch (retryError) {
          console.error('[sarvam] usage log failed', {
            code: retryError instanceof Error ? retryError.name : 'unknown',
          });
          return;
        }
      }
      console.error('[sarvam] usage log failed', { code: error.code });
    }
  } catch (error) {
    console.error('[sarvam] usage log failed', { code: error instanceof Error ? error.name : 'unknown' });
  }
}

/* ------------------------------------------------------------------ */
/* Raw HTTP with timeout + one transient retry                         */
/* ------------------------------------------------------------------ */

interface RawResponse {
  status: number; // 0 = network failure / timeout
  ok: boolean;
  json: any;
  text: string;
  bytes: Buffer | null;
  latencyMs: number;
  requestId: string | null;
  networkError?: string;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Only network/timeout (0) and 5xx are transport-retryable; 429 is never retried. */
function isTransientStatus(status: number): boolean {
  return status === 0 || status >= 500;
}


function retryDelayMs(attempt: number, headers?: Headers | null): number {
  const header = headers?.get('retry-after');
  if (header) {
    const seconds = Number(header);
    if (Number.isFinite(seconds) && seconds > 0) return Math.min(1500, Math.max(200, seconds * 1000));
  }
  return Math.min(1200, 400 * (attempt + 1));
}

async function rawRequest(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  mode: 'json' | 'binary',
): Promise<RawResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = performance.now();
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const requestId = res.headers.get('x-request-id') ?? res.headers.get('x-amzn-requestid');
    if (mode === 'binary') {
      const buffer = Buffer.from(await res.arrayBuffer());
      return {
        status: res.status,
        ok: res.ok,
        json: null,
        text: '',
        bytes: buffer,
        latencyMs: Math.round(performance.now() - started),
        requestId,
      };
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    return {
      status: res.status,
      ok: res.ok,
      json,
      text,
      bytes: null,
      latencyMs: Math.round(performance.now() - started),
      requestId,
    };
  } catch (error) {
    return {
      status: 0,
      ok: false,
      json: null,
      text: '',
      bytes: null,
      latencyMs: Math.round(performance.now() - started),
      requestId: null,
      networkError: error instanceof Error ? error.name : 'Error',
    };
  } finally {
    clearTimeout(timer);
  }
}

function providerErrorCode(json: any, fallback: string): string {
  const code = json?.error?.code ?? json?.code ?? json?.error?.type;
  if (typeof code === 'string' && code.trim()) return code.trim().slice(0, 80);
  return fallback;
}

function providerErrorMessage(json: any, text: string): string {
  const message = json?.error?.message;
  if (typeof message === 'string' && message.trim()) return message.slice(0, 200);
  return text.slice(0, 200);
}

/* ------------------------------------------------------------------ */
/* Structured chat JSON (/v2/chat/completions)                         */
/* ------------------------------------------------------------------ */

export const DEFAULT_STRUCTURED_CHAT_MODEL = 'deepseekv4.1-flash-1214';
export const DEFAULT_CHAT_TIMEOUT_MS = 8000;
export const DEFAULT_CHAT_DEADLINE_MS = 20_000;

export interface ChatModelSpec {
  model: string;
  /** "none" = reasoning off (DeepSeek structured calls). */
  reasoningEffort: string | null;
}

export interface ChatValidation<T> {
  ok: boolean;
  value?: T;
  violations?: string[];
}

export interface ChatJsonParams<T> {
  ctx: AiCallContext;
  models: ChatModelSpec[];
  system: string;
  state: unknown;
  schemaName: string;
  schema: Record<string, unknown>;
  maxTokens: number;
  temperature: number;
  timeoutMs?: number;
  /** Total budget for all HTTP attempts of this call (initial + at most one retry/repair). */
  deadlineMs?: number;
  /** Structural validation of the parsed JSON. Returning violations triggers the one repair attempt. */
  validate: (parsed: unknown) => ChatValidation<T>;
}

export interface ChatJsonOutcome<T> {
  ok: boolean;
  value: T | null;
  violations: string[];
  /** Model ids used across all attempts (in order, may repeat). */
  modelIds: string[];
  /** Provider request ids captured from any attempt (non-null, in order). */
  requestIds: string[];
}

function looksDegenerate(content: string): boolean {
  if (content.length < 240) return false;
  const seen = new Map<string, number>();
  for (let i = 0; i + 60 <= content.length; i += 15) {
    const gram = content.slice(i, i + 60);
    const count = (seen.get(gram) ?? 0) + 1;
    if (count >= 3) return true;
    seen.set(gram, count);
  }
  return false;
}

const FRESH_REPAIR_SUFFIX =
  'Return ONLY one complete, concise JSON object matching the schema. Rules: quotes.evidence, quotes.struggle and every share quote must be exact character-for-character substrings of transcript; if not 100% certain about a struggle substring (outside Show the Struggle / tricky_bit), set quotes.struggle to null; each share_quotes entry must be a short complete clause of 20-70 characters (hard max 80, never cut a word or paraphrase); comparison_note at most 15 words and null unless before_and_after; followup.text_en at most 25 words. Do not repeat any sentence. Stop at the closing brace.';

const CLEAN_REPAIR_SUFFIX =
  'Return ONLY a complete, corrected JSON object matching the schema that fixes every problem. Rules reminder: quotes.evidence, quotes.struggle and every share quote must be exact character-for-character substrings of transcript; if not 100% certain about a struggle substring (outside Show the Struggle / tricky_bit), set quotes.struggle to null; each share_quotes entry must be a short complete clause of 20-70 characters (hard max 80, never cut a word or paraphrase); comparison_note at most 15 words and null unless before_and_after; followup.text_en at most 25 words. Be concise and never repeat text or emit anything after the closing brace.';

function isRetiredChatModel(model: unknown): boolean {
  return typeof model !== 'string' || !model.trim() || model.trim().toLowerCase() === 'sarvam-105b';
}

export function chatModelSpecs(env: Pick<SarvamEnv, 'structuredModel' | 'chatModel' | 'fallbackModel'>): ChatModelSpec[] {
  const candidates = [env.structuredModel, env.chatModel, env.fallbackModel];
  const model =
    candidates.find((candidate): candidate is string => typeof candidate === 'string' && !isRetiredChatModel(candidate))?.trim() ??
    DEFAULT_STRUCTURED_CHAT_MODEL;
  return [{ model, reasoningEffort: 'none' }];
}

/** Ladders use the same DeepSeek-only structured chat policy. */
export function ladderModelSpecs(env: Pick<SarvamEnv, 'structuredModel' | 'chatModel' | 'fallbackModel'>): ChatModelSpec[] {
  return chatModelSpecs(env);
}

/**
 * Call `/v2/chat/completions` with strict JSON Schema on one DeepSeek model.
 * Max 2 HTTP calls total: the initial call plus at most one strict schema repair OR one
 * transport retry (only network/timeout/5xx). 429 is never retried and there is no fallback
 * model. Every HTTP attempt is logged after validation when possible with whitelisted meta.
 */
export async function callChatJson<T>(params: ChatJsonParams<T>): Promise<ChatJsonOutcome<T>> {
  const guard = await assertAiAllowed(params.ctx, new Date(), { kind: 'chat' });
  const env = guard;
  const timeoutMs = params.timeoutMs ?? DEFAULT_CHAT_TIMEOUT_MS;
  const deadlineMs = params.deadlineMs ?? DEFAULT_CHAT_DEADLINE_MS;
  const deadlineAt = Date.now() + deadlineMs;
  const spec: ChatModelSpec = params.models[0] ?? chatModelSpecs(env)[0];
  const modelIds: string[] = [];
  const requestIds: string[] = [];
  let lastViolations: string[] = ['no model response'];
  let transportRetryUsed = false;
  let isRepairCall = false;
  let previousContent: string | null = null;
  let previousCleanJson = false;
  let previousViolations: string[] = [];
  let previousTruncated = false;

  const baseMessages = [
    { role: 'system', content: params.system },
    { role: 'user', content: JSON.stringify(params.state) },
  ];

  try {
    for (let callNo = 0; callNo < 2; callNo++) {
      const remainingBefore = deadlineAt - Date.now();
      if (remainingBefore < 250) {
        lastViolations = ['AI deadline exceeded'];
        break;
      }

      let messages: Array<{ role: string; content: string }>;
      if (!isRepairCall) {
        messages = baseMessages;
      } else if (previousCleanJson && previousContent && !previousTruncated && !looksDegenerate(previousContent)) {
        messages = [
          ...baseMessages,
          { role: 'assistant', content: previousContent },
          {
            role: 'user',
            content: `Your previous JSON was rejected by the strict validator:\n- ${previousViolations.join('\n- ')}\n${CLEAN_REPAIR_SUFFIX}`,
          },
        ];
      } else {
        messages = [
          ...baseMessages,
          {
            role: 'user',
            content: `Your previous attempt ${previousTruncated ? 'was cut off (too long)' : 'was not valid JSON or degenerated into repeated text'}. Validator problems:\n- ${previousViolations.join('\n- ')}\n${FRESH_REPAIR_SUFFIX}`,
          },
        ];
      }

      const body = {
        model: spec.model,
        messages,
        response_format: {
          type: 'json_schema',
          json_schema: { name: params.schemaName, strict: true, schema: params.schema },
        },
        reasoning_effort: spec.reasoningEffort,
        temperature: isRepairCall ? 0.1 : params.temperature,
        max_tokens: params.maxTokens,
      };

      const effectiveTimeout = Math.max(250, Math.min(timeoutMs, remainingBefore));
      const res = await rawRequest(
        `${SARVAM_BASE_URL}/v2/chat/completions`,
        {
          method: 'POST',
          headers: { 'api-subscription-key': env.apiKey, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
        effectiveTimeout,
        'json',
      );
      modelIds.push(spec.model);
      const inputTokens = res.json?.usage?.prompt_tokens;
      const outputTokens = res.json?.usage?.completion_tokens;
      const requestId =
        (typeof res.json?.id === 'string' ? res.json.id : null) ?? res.requestId ?? null;
      if (requestId) requestIds.push(requestId);

      const baseUsage = {
        requestId,
        userId: params.ctx.userId,
        proofId: params.ctx.proofId,
        route: params.ctx.route,
        model: spec.model,
        inputTokens: typeof inputTokens === 'number' ? inputTokens : null,
        outputTokens: typeof outputTokens === 'number' ? outputTokens : null,
        latencyMs: res.latencyMs,
        estimatedCostInr: estimateChatCostInr(inputTokens, outputTokens),
      };

      if (!res.ok) {
        await logUsage(params.ctx.admin, {
          ...baseUsage,
          status: 'error',
          httpStatus: res.status || null,
          errorCode:
            res.status === 0
              ? res.networkError ?? 'network_error'
              : providerErrorCode(res.json, `http_${res.status}`),
          meta: {
            attempt: callNo + 1,
            repair: isRepairCall,
            schema_valid: false,
            model_role: 'structured',
          },
        });
        if (res.status === 402) throw creditsExhaustedError();
        lastViolations = [
          res.status === 0
            ? `network error: ${res.networkError ?? 'unknown'}`
            : `HTTP ${res.status}: ${providerErrorMessage(res.json, res.text)}`,
        ];
        // Never retry 429. Only the initial call may use the single transport retry.
        const canTransportRetry =
          callNo === 0 && !transportRetryUsed && !isRepairCall && isTransientStatus(res.status);
        if (!canTransportRetry) break;
        const delay = Math.min(retryDelayMs(0), Math.max(0, deadlineAt - Date.now() - 250));
        if (deadlineAt - Date.now() - delay < 250) break;
        await sleep(delay);
        transportRetryUsed = true;
        continue;
      }

      const content = res.json?.choices?.[0]?.message?.content;
      const finishReason = res.json?.choices?.[0]?.finish_reason;
      previousTruncated = finishReason === 'length';
      let schemaValid = false;
      let parsed: unknown = null;
      let violations: string[] = [];

      if (typeof content !== 'string' || !content.trim()) {
        previousContent = null;
        previousCleanJson = false;
        violations = ['choices[0].message.content was empty or missing'];
      } else {
        try {
          parsed = JSON.parse(content);
          previousContent = content;
          previousCleanJson = true;
          let validation: ChatValidation<T>;
          try {
            validation = params.validate(parsed);
          } catch {
            validation = { ok: false, violations: ['validator threw on parsed output'] };
          }
          if (validation.ok) {
            schemaValid = true;
            await logUsage(params.ctx.admin, {
              ...baseUsage,
              status: 'ok',
              httpStatus: res.status || null,
              errorCode: null,
              meta: {
                attempt: callNo + 1,
                repair: isRepairCall,
                schema_valid: true,
                model_role: 'structured',
              },
            });
            return { ok: true, value: validation.value as T, violations: [], modelIds, requestIds };
          }
          violations = validation.violations ?? ['output did not match the schema'];
        } catch (error) {
          previousContent = content;
          previousCleanJson = false;
          violations = [
            `content is not valid JSON: ${error instanceof Error ? error.message : 'parse failed'}`,
          ];
        }
      }

      await logUsage(params.ctx.admin, {
        ...baseUsage,
        status: 'ok',
        httpStatus: res.status || null,
        errorCode: null,
        meta: {
          attempt: callNo + 1,
          repair: isRepairCall,
          schema_valid: schemaValid,
          model_role: 'structured',
        },
      });

      previousViolations = violations;
      lastViolations = violations;
      if (callNo === 0 && !transportRetryUsed) {
        // The second and final HTTP call is the strict schema repair.
        isRepairCall = true;
      }
    }
    return { ok: false, value: null, violations: lastViolations, modelIds, requestIds };
  } finally {
    await guard.release();
  }
}

/* ------------------------------------------------------------------ */
/* Prism (/v2/systemone via SDK decisions.create)                      */
/* ------------------------------------------------------------------ */

export const DEFAULT_PRISM_TIMEOUT_MS = 6000;
export const DEFAULT_PRISM_DEADLINE_MS = 12_000;

export interface PrismParams {
  ctx: AiCallContext;
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
  timeoutMs?: number;
  deadlineMs?: number;
}

export interface PrismOutcome {
  ok: boolean;
  body: any | null;
  modelIds: string[];
  requestIds: string[];
}

function sdkErrorInfo(error: unknown): { status: number; code: string | null } {
  const e = error as any;
  const rawStatus = e?.statusCode ?? e?.status ?? e?.response?.status;
  const status = typeof rawStatus === 'number' ? rawStatus : typeof rawStatus === 'string' && /^\d+$/.test(rawStatus) ? Number(rawStatus) : 0;
  const rawCode = e?.error?.code ?? e?.body?.error?.code ?? e?.code ?? null;
  const code = typeof rawCode === 'string' && rawCode.trim() ? rawCode.trim().slice(0, 80) : null;
  return { status, code };
}

/**
 * One batched Prism call (all questions for a state in one request). Returns null body on failure.
 * At most one retry, only for network/timeout/5xx (never 429), bounded by the deadline budget.
 */
export async function callPrism(params: PrismParams): Promise<PrismOutcome> {
  const guard = await assertAiAllowed(params.ctx, new Date(), { kind: 'prism' });
  const env = guard;
  const timeoutMs = params.timeoutMs ?? DEFAULT_PRISM_TIMEOUT_MS;
  const deadlineMs = params.deadlineMs ?? DEFAULT_PRISM_DEADLINE_MS;
  const deadlineAt = Date.now() + deadlineMs;
  const modelIds: string[] = [];
  const requestIds: string[] = [];
  const serializedChars =
    JSON.stringify(params.state ?? {}).length + JSON.stringify(params.questions ?? {}).length;

  const client = new SarvamAIClient({
    apiSubscriptionKey: env.apiKey,
    maxRetries: 0,
    timeoutInSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)),
  });

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadlineAt - Date.now();
      if (remaining < 1000) break;
      const timeoutInSeconds = Math.max(1, Math.ceil(Math.min(timeoutMs, remaining) / 1000));
      const started = performance.now();
      modelIds.push(env.prismModel);
      try {
        const body: any = await (client as any).decisions.create(
          { model: env.prismModel, state: params.state, questions: params.questions },
          { timeoutInSeconds },
        );
        const latencyMs = Math.round(performance.now() - started);
        const rawTokens = body?.usage?.input_tokens;
        const inputTokens =
          typeof rawTokens === 'number' && rawTokens > 0 ? rawTokens : estimateTokensFromChars(serializedChars);
        const requestId =
          typeof body?.request_id === 'string'
            ? body.request_id
            : typeof body?.requestId === 'string'
              ? body.requestId
              : null;
        if (requestId) requestIds.push(requestId);
        await logUsage(params.ctx.admin, {
          requestId,
          userId: params.ctx.userId,
          proofId: params.ctx.proofId,
          route: params.ctx.route,
          model: env.prismModel,
          inputTokens,
          outputTokens: typeof body?.usage?.output_tokens === 'number' ? body.usage.output_tokens : 0,
          latencyMs,
          estimatedCostInr: estimatePrismCostInr(inputTokens),
          status: 'ok',
          httpStatus: 200,
          errorCode: null,
          meta: { attempt: attempt + 1, model_role: 'prism', schema_valid: true },
        });
        return { ok: true, body, modelIds, requestIds };
      } catch (error) {
        const latencyMs = Math.round(performance.now() - started);
        const { status, code } = sdkErrorInfo(error);
        await logUsage(params.ctx.admin, {
          requestId: null,
          userId: params.ctx.userId,
          proofId: params.ctx.proofId,
          route: params.ctx.route,
          model: env.prismModel,
          inputTokens: null,
          outputTokens: null,
          latencyMs,
          estimatedCostInr: 0,
          status: 'error',
          httpStatus: status || null,
          errorCode: code ?? (status ? `http_${status}` : 'network_error'),
          meta: { attempt: attempt + 1, model_role: 'prism' },
        });
        if (status === 402) throw creditsExhaustedError(error);
        const transient = isTransientStatus(status);
        if (transient && attempt === 0) {
          const delay = retryDelayMs(attempt);
          if (deadlineAt - Date.now() - delay < 1000) break;
          await sleep(delay);
          continue;
        }
        return { ok: false, body: null, modelIds, requestIds };
      }
    }
    return { ok: false, body: null, modelIds, requestIds };
  } finally {
    await guard.release();
  }
}

/* ------------------------------------------------------------------ */
/* Speech-to-text (/speech-to-text multipart)                          */
/* ------------------------------------------------------------------ */

export interface SttParams {
  ctx: AiCallContext;
  bytes: Uint8Array;
  mime: string;
  filename?: string;
  keyterms?: string[];
  languageHint?: string | null;
  model?: string;
  audioSeconds?: number | null;
  timeoutMs?: number;
  deadlineMs?: number;
}

export interface SttOutcome {
  ok: boolean;
  transcript: string | null;
  languageCode: string | null;
  modelId: string;
  status: number;
  errorCode: string | null;
  requestIds: string[];
}

function filenameForMime(mime: string, filename?: string): string {
  if (filename && filename.trim()) return filename.trim();
  const base = mime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/webm') return 'audio.webm';
  if (base === 'audio/mp4' || base === 'audio/x-m4a') return 'audio.m4a';
  if (base === 'audio/ogg') return 'audio.ogg';
  if (base === 'audio/wav' || base === 'audio/x-wav') return 'audio.wav';
  if (base === 'audio/mpeg' || base === 'audio/mp3') return 'audio.mp3';
  return 'audio.bin';
}

/** POST /speech-to-text with multipart form data. Never throws except guard / 402 failures. */
export async function transcribeWithSarvam(params: SttParams): Promise<SttOutcome> {
  const guard = await assertAiAllowed(params.ctx, new Date(), { kind: 'stt' });
  const env = guard;
  const model = params.model ?? env.sttModel;
  const timeoutMs = params.timeoutMs ?? 8000;
  const deadlineMs = params.deadlineMs ?? 18_000;
  const deadlineAt = Date.now() + deadlineMs;
  const requestIds: string[] = [];

  const form = new FormData();
  form.append(
    'file',
    new Blob([params.bytes as unknown as BlobPart], { type: params.mime }),
    filenameForMime(params.mime, params.filename),
  );
  form.append('model', model);
  form.append('mode', 'codemix');
  if (params.languageHint) form.append('language_code', params.languageHint);
  if (params.keyterms && params.keyterms.length > 0) form.append('keyterms', JSON.stringify(params.keyterms));

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadlineAt - Date.now();
      if (remaining < 250) break;
      const res = await rawRequest(
        `${SARVAM_BASE_URL}/speech-to-text`,
        { method: 'POST', headers: { 'api-subscription-key': env.apiKey }, body: form },
        Math.max(250, Math.min(timeoutMs, remaining)),
        'json',
      );
      const requestId =
        (typeof res.json?.request_id === 'string' ? res.json.request_id : null) ?? res.requestId ?? null;
      if (requestId) requestIds.push(requestId);
      const errorCode = res.ok
        ? null
        : res.status === 0
          ? res.networkError ?? 'network_error'
          : providerErrorCode(res.json, `http_${res.status}`);

      await logUsage(params.ctx.admin, {
        requestId,
        userId: params.ctx.userId,
        proofId: params.ctx.proofId,
        route: params.ctx.route,
        model,
        audioSeconds: params.audioSeconds ?? null,
        latencyMs: res.latencyMs,
        estimatedCostInr: estimateSttCostInr(params.audioSeconds),
        status: res.ok ? 'ok' : 'error',
        httpStatus: res.status || null,
        errorCode,
        meta: { attempt: attempt + 1, model_role: 'stt', schema_valid: res.ok },
      });

      if (res.status === 402) throw creditsExhaustedError();
      if (res.ok) {
        const transcript = typeof res.json?.transcript === 'string' ? res.json.transcript.trim() : null;
        const languageCode = typeof res.json?.language_code === 'string' ? res.json.language_code : null;
        return {
          ok: transcript !== null,
          transcript,
          languageCode,
          modelId: model,
          status: res.status,
          errorCode: transcript === null ? 'invalid_response' : null,
          requestIds,
        };
      }
      const transient = isTransientStatus(res.status);
      if (transient && attempt === 0) {
        const delay = retryDelayMs(attempt);
        if (deadlineAt - Date.now() - delay < 250) {
          return {
            ok: false,
            transcript: null,
            languageCode: null,
            modelId: model,
            status: res.status,
            errorCode,
            requestIds,
          };
        }
        await sleep(delay);
        continue;
      }
      return {
        ok: false,
        transcript: null,
        languageCode: null,
        modelId: model,
        status: res.status,
        errorCode,
        requestIds,
      };
    }
    return {
      ok: false,
      transcript: null,
      languageCode: null,
      modelId: model,
      status: 0,
      errorCode: 'network_error',
      requestIds,
    };
  } finally {
    await guard.release();
  }
}

/* ------------------------------------------------------------------ */
/* Text-to-speech (/text-to-speech/stream) + storage                   */
/* ------------------------------------------------------------------ */

export const VOICE_MAP: Record<OllieLang, string> = {
  'en-IN': 'nupur_en_kids',
  'hi-IN': 'ishita_enhi_companion',
  'bn-IN': 'roopa_bn_conversational',
  'gu-IN': 'pooja_gu_conversational',
  'kn-IN': 'sahana_kn_customer',
  'ml-IN': 'anagha_ml_companion',
  'mr-IN': 'ishita_mr_conversational',
  'od-IN': 'rashmita_or_companion',
  'pa-IN': 'anand_pa_conversation',
  'ta-IN': 'thenmozhi_ta_customer',
  'te-IN': 'kavitha_te_conversation',
};

/** Resolve the Bulbul speaker for a language, honoring SARVAM_TTS_SPEAKERS_JSON overrides. */
export function ttsSpeakerFor(languageCode: OllieLang, overridesJson?: string | null): string {
  const fallback = VOICE_MAP[languageCode] ?? VOICE_MAP['en-IN'];
  if (!overridesJson || !overridesJson.trim()) return fallback;
  try {
    const parsed = JSON.parse(overridesJson);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const value = (parsed as Record<string, unknown>)[languageCode];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
  } catch {
    console.error('[sarvam] invalid SARVAM_TTS_SPEAKERS_JSON');
  }
  return fallback;
}

export interface TtsParams {
  ctx: AiCallContext;
  text: string;
  languageCode: OllieLang;
  speaker: string;
  timeoutMs?: number;
  deadlineMs?: number;
}

export interface TtsOutcome {
  ok: boolean;
  audio: Buffer | null;
  status: number;
  errorCode: string | null;
  modelId: string;
  requestIds: string[];
}

export interface TtsSpeakParams extends TtsParams {
  /** Storage path inside the `tts-audio` bucket. */
  path: string;
  expiresInSeconds?: number;
}

export interface TtsSpeakOutcome {
  audioPath: string | null;
  audioUrl: string | null;
  modelId: string;
  requestIds: string[];
  /** True when served from `tts_cache` without a provider call or cost row. */
  cacheHit?: boolean;
}

export interface TtsCacheKeyInput {
  model: string;
  languageCode: string;
  speaker: string;
  text: string;
}

/** Content-addressed Bulbul cache key: sha256(model|language|speaker|text). */
export function ttsCacheKey(input: TtsCacheKeyInput): string {
  return createHash('sha256')
    .update(`${input.model}|${input.languageCode}|${input.speaker}|${input.text}`, 'utf8')
    .digest('hex');
}

export function ttsCachePath(key: string): string {
  return `tts/cache/${key}.mp3`;
}

/** Best-effort cache metadata touch; tolerate missing table/RPC/columns. */
async function touchTtsCache(admin: SupabaseClient, key: string, previousUseCount: number): Promise<void> {
  const nowIso = new Date().toISOString();
  let rpcFailed = false;
  try {
    if (typeof (admin as { rpc?: unknown }).rpc === 'function') {
      const { error } = await admin.rpc('touch_tts_cache', { p_key: key, p_now: nowIso });
      if (error) {
        rpcFailed = true;
        console.error('[sarvam] tts cache touch failed', { code: error.code });
      }
    } else {
      rpcFailed = true;
    }
  } catch (error) {
    rpcFailed = true;
    console.error('[sarvam] tts cache touch threw', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
  if (!rpcFailed) return;
  try {
    const { error } = await admin
      .from('tts_cache')
      .update({ last_used_at: nowIso, use_count: Math.max(0, previousUseCount) + 1 })
      .eq('key', key);
    if (error) console.error('[sarvam] tts cache direct touch failed', { code: error.code });
  } catch (error) {
    console.error('[sarvam] tts cache direct touch threw', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
}

/** POST /text-to-speech/stream → MP3 bytes. Returns ok=false on any failure (except guard/402). */
export async function synthesizeSpeech(params: TtsParams): Promise<TtsOutcome> {
  const guard = await assertAiAllowed(params.ctx, new Date(), { kind: 'tts' });
  const env = guard;
  const timeoutMs = params.timeoutMs ?? 6000;
  const deadlineMs = params.deadlineMs ?? 13_000;
  const deadlineAt = Date.now() + deadlineMs;
  const requestIds: string[] = [];
  const body = {
    text: params.text,
    language_code: params.languageCode,
    speaker: params.speaker,
    model: env.ttsModel,
    pace: 1.1,
    pitch: 0.2,
    output_audio_codec: 'mp3',
    speech_sample_rate: 22050,
    enable_preprocessing: true,
  };

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
      const remaining = deadlineAt - Date.now();
      if (remaining < 250) break;
      const res = await rawRequest(
        `${SARVAM_BASE_URL}/text-to-speech/stream`,
        {
          method: 'POST',
          headers: { 'api-subscription-key': env.apiKey, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
        Math.max(250, Math.min(timeoutMs, remaining)),
        'binary',
      );
      if (res.requestId) requestIds.push(res.requestId);
      let errorCode: string | null = null;
      let errorJson: any = null;
      if (!res.ok) {
        if (res.status === 0) errorCode = res.networkError ?? 'network_error';
        else {
          try {
            errorJson = JSON.parse(res.bytes?.toString('utf8') ?? '');
          } catch {
            errorJson = null;
          }
          errorCode = providerErrorCode(errorJson, `http_${res.status}`);
        }
      }

      await logUsage(params.ctx.admin, {
        requestId: res.requestId,
        userId: params.ctx.userId,
        proofId: params.ctx.proofId,
        route: params.ctx.route,
        model: env.ttsModel,
        chars: params.text.length,
        latencyMs: res.latencyMs,
        estimatedCostInr: estimateTtsCostInr(params.text.length),
        status: res.ok ? 'ok' : 'error',
        httpStatus: res.status || null,
        errorCode,
        meta: { attempt: attempt + 1, model_role: 'tts' },
      });

      if (res.status === 402) throw creditsExhaustedError();
      if (res.ok && res.bytes && res.bytes.length > 0) {
        return { ok: true, audio: res.bytes, status: res.status, errorCode: null, modelId: env.ttsModel, requestIds };
      }
      if (res.ok && (!res.bytes || res.bytes.length === 0)) {
        // Empty audio body: treat as a non-retryable provider failure → caller falls back to text.
        return { ok: false, audio: null, status: res.status, errorCode: 'empty_audio', modelId: env.ttsModel, requestIds };
      }
      const transient = isTransientStatus(res.status);
      if (transient && attempt === 0) {
        const delay = retryDelayMs(attempt);
        if (deadlineAt - Date.now() - delay < 250) {
          return { ok: false, audio: null, status: res.status, errorCode, modelId: env.ttsModel, requestIds };
        }
        await sleep(delay);
        continue;
      }
      return { ok: false, audio: null, status: res.status, errorCode, modelId: env.ttsModel, requestIds };
    }
    return { ok: false, audio: null, status: 0, errorCode: 'network_error', modelId: env.ttsModel, requestIds };
  } finally {
    await guard.release();
  }
}

export async function storeTtsAudio(admin: SupabaseClient, path: string, bytes: Buffer | Uint8Array): Promise<boolean> {
  try {
    const { error } = await admin.storage.from(TTS_BUCKET).upload(path, bytes, {
      contentType: 'audio/mpeg',
      upsert: true,
    });
    if (error) {
      console.error('[sarvam] tts upload failed', { code: (error as { name?: string }).name ?? 'storage_error' });
      return false;
    }
    return true;
  } catch (error) {
    console.error('[sarvam] tts upload failed', { code: error instanceof Error ? error.name : 'unknown' });
    return false;
  }
}

/**
 * Replayable TTS URLs (Today's brief "Replay", chat "Hear again") are held in client state for the
 * whole Proof Day, so a 5-minute signature silently broke playback later on. Sign for 24 hours;
 * one-off flows that re-sign on demand (proof take, recall prompt) can still pass a shorter TTL.
 */
export const TTS_REPLAY_URL_TTL_SECONDS = 24 * 60 * 60;

export async function signTtsAudio(
  admin: SupabaseClient,
  path: string,
  expiresInSeconds = TTS_REPLAY_URL_TTL_SECONDS,
): Promise<string | null> {
  try {
    const { data, error } = await admin.storage.from(TTS_BUCKET).createSignedUrl(path, expiresInSeconds);
    if (error || !data?.signedUrl) {
      if (error) console.error('[sarvam] tts sign failed', { code: error.name ?? 'storage_error' });
      return null;
    }
    return data.signedUrl;
  } catch (error) {
    console.error('[sarvam] tts sign failed', { code: error instanceof Error ? error.name : 'unknown' });
    return null;
  }
}

export async function removeTtsAudio(admin: SupabaseClient, paths: readonly string[]): Promise<void> {
  const clean = paths.filter((path) => typeof path === 'string' && path.length > 0);
  if (clean.length === 0) return;
  try {
    const { error } = await admin.storage.from(TTS_BUCKET).remove([...clean]);
    if (error) console.error('[sarvam] tts cleanup failed', { code: error.name ?? 'storage_error' });
  } catch (error) {
    console.error('[sarvam] tts cleanup failed', { code: error instanceof Error ? error.name : 'unknown' });
  }
}

/**
 * Synthesize a line, store it at `path` in `tts-audio`, and sign a replayable URL.
 * Any failure returns null path/url (text-only fallback); guard/402 errors still propagate.
 * Keeps per-record paths (proof follow-up, recall prompts) and is not content-cached.
 */
export async function synthesizeAndStore(params: TtsSpeakParams): Promise<TtsSpeakOutcome> {
  const tts = await synthesizeSpeech(params);
  const base = { modelId: tts.modelId, requestIds: tts.requestIds, cacheHit: false };
  if (!tts.ok || !tts.audio) return { audioPath: null, audioUrl: null, ...base };
  const stored = await storeTtsAudio(params.ctx.admin, params.path, tts.audio);
  if (!stored) return { audioPath: null, audioUrl: null, ...base };
  const audioUrl = await signTtsAudio(
    params.ctx.admin,
    params.path,
    params.expiresInSeconds ?? TTS_REPLAY_URL_TTL_SECONDS,
  );
  return { audioPath: params.path, audioUrl, ...base };
}

/**
 * Content-addressed Bulbul TTS for reusable lines (Ollie chat/speak/brief).
 * - `tts_cache` hit: sign the cached object and bump last_used/use_count; no provider call,
 *   no api_usage row and no budget hold.
 * - miss: synthesize → upload to `tts/cache/<sha256>.mp3` → upsert cache row → sign.
 * Cache table/read errors are skipped gracefully (still synthesize and serve the audio).
 * Guard/402 errors on a miss still propagate exactly like `synthesizeAndStore`.
 */
export async function synthesizeAndStoreCached(
  params: Omit<TtsSpeakParams, 'path'> & { path?: string },
): Promise<TtsSpeakOutcome> {
  const settings = getEnv();
  const model = settings.sarvamTtsModel;
  const key = ttsCacheKey({
    model,
    languageCode: params.languageCode,
    speaker: params.speaker,
    text: params.text,
  });
  const path = ttsCachePath(key);
  const admin = params.ctx.admin;

  let cachedPath: string | null = null;
  let cachedUseCount = 0;
  try {
    if (typeof (admin as { from?: unknown }).from === 'function') {
      const { data, error } = await admin
        .from('tts_cache')
        .select('audio_path, use_count')
        .eq('key', key)
        .maybeSingle();
      if (error) {
        console.error('[sarvam] tts cache read failed (skipping cache)', { code: error.code });
      } else if (data && typeof data === 'object') {
        const row = data as { audio_path?: unknown; use_count?: unknown };
        if (typeof row.audio_path === 'string' && row.audio_path.trim()) {
          cachedPath = row.audio_path;
          cachedUseCount = typeof row.use_count === 'number' && Number.isFinite(row.use_count) ? row.use_count : 0;
        }
      }
    }
  } catch (error) {
    console.error('[sarvam] tts cache read threw (skipping cache)', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }

  if (cachedPath) {
    const audioUrl = await signTtsAudio(
      admin,
      cachedPath,
      params.expiresInSeconds ?? TTS_REPLAY_URL_TTL_SECONDS,
    );
    await touchTtsCache(admin, key, cachedUseCount);
    return {
      audioPath: cachedPath,
      audioUrl,
      modelId: model,
      requestIds: [],
      cacheHit: true,
    };
  }

  const out = await synthesizeAndStore({ ...params, path });
  if (out.audioPath) {
    try {
      const nowIso = new Date().toISOString();
      if (typeof (admin as { from?: unknown }).from === 'function') {
        const { error } = await admin.from('tts_cache').upsert(
          {
            key,
            model,
            language_code: params.languageCode,
            speaker: params.speaker,
            audio_path: out.audioPath,
            chars: params.text.length,
            use_count: 1,
            created_at: nowIso,
            last_used_at: nowIso,
          },
          { onConflict: 'key' },
        );
        if (error) console.error('[sarvam] tts cache write failed', { code: error.code });
      }
    } catch (error) {
      console.error('[sarvam] tts cache write threw', {
        code: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
  return { ...out, cacheHit: false };
}
