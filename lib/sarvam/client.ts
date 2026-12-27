// Server-only Sarvam AI transport layer (architecture §7).
//
// One place for:
//   - config guards (AI_DISABLED, daily AI budget, API key),
//   - raw HTTP calls with AbortController timeouts + one retry on network/429/5xx,
//   - best-effort `api_usage` logging (one row per HTTP attempt; never transcript/audio/email/key),
//   - cost estimation from Sarvam PAYG rates.
//
// Never import from client components. Never log request bodies, transcripts, audio, or secrets.
// Never add Sarvam's paid translation API here: UI strings are static JSON dictionaries under
// lib/i18n/translations and are translated at build/development time only (zero runtime cost).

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

/** Chat models: ₹10 per 1M input tokens, ₹25 per 1M output tokens (105B and the DeepSeek fallback). */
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

export interface AiCallContext {
  admin: SupabaseClient;
  userId: string | null;
  proofId?: string | null;
  route: string;
}

/**
 * Enforce the AI kill switch + daily budget before any Sarvam HTTP attempt.
 * Order: AI_DISABLED (503 ai_disabled) → today's IST Proof-Day spend (503 budget_guard) → key check.
 */
export async function assertAiAllowed(ctx: AiCallContext, now: Date = new Date()): Promise<SarvamEnv> {
  const settings = getEnv();
  if (settings.aiDisabled) {
    throw new AppError('ai_disabled', 'Ollie is switched off right now. Please try again later.', {
      status: 503,
      retryable: false,
    });
  }

  const proofDate = proofDateFor(now);
  const windowStart = proofDayStartAt(proofDate);
  const { data, error } = await ctx.admin
    .from('api_usage')
    .select('estimated_cost_inr')
    .gte('created_at', windowStart.toISOString());

  if (error) {
    // Fail open on the budget read: a transient DB error must not take Ollie offline.
    console.error('[sarvam] budget guard read failed', { code: error.code });
  } else if (Array.isArray(data)) {
    let total = 0;
    for (const row of data as Array<{ estimated_cost_inr: number | string | null }>) {
      const value = typeof row.estimated_cost_inr === 'string' ? Number(row.estimated_cost_inr) : row.estimated_cost_inr;
      if (typeof value === 'number' && Number.isFinite(value)) total += value;
    }
    if (total >= settings.dailyAiBudgetInr) {
      throw new AppError('budget_guard', "Ollie has reached today's AI budget. Please try again tomorrow.", {
        status: 503,
        retryable: false,
      });
    }
  }
  // API key presence is checked last so AI_DISABLED works even without a key configured.
  return requireSarvamEnv();
}

export function creditsExhaustedError(cause?: unknown): AppError {
  return new AppError('credits_exhausted', "Ollie's AI credits are exhausted right now. Please try again later.", {
    status: 402,
    retryable: false,
    cause,
  });
}

/** Global AI guard errors that must reach the caller (not swallowed into degraded results). */
export function isGuardAppError(error: unknown): error is AppError {
  return (
    error instanceof AppError &&
    (error.code === 'ai_disabled' || error.code === 'budget_guard' || error.code === 'credits_exhausted')
  );
}

/* ------------------------------------------------------------------ */
/* Usage logging                                                       */
/* ------------------------------------------------------------------ */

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
}

/** Best-effort insert into `api_usage`. Never throws and never logs content or secrets. */
export async function logUsage(admin: SupabaseClient, row: UsageRowInput): Promise<void> {
  try {
    const payload = {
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
    const { error } = await admin.from('api_usage').insert(payload);
    if (error) console.error('[sarvam] usage log failed', { code: error.code });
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

function isTransientStatus(status: number): boolean {
  return status === 429 || status >= 500;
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

/** POST JSON with one retry on network/429/5xx; 402 becomes AppError credits_exhausted. */
async function postJsonWithRetry(
  url: string,
  payload: unknown,
  headers: Record<string, string>,
  timeoutMs: number,
  onAttempt: (res: RawResponse) => Promise<void>,
): Promise<RawResponse> {
  let last: RawResponse | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await rawRequest(
      url,
      {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      },
      timeoutMs,
      'json',
    );
    await onAttempt(res);
    last = res;
    if (res.status === 402) throw creditsExhaustedError();
    const transient = res.status === 0 || isTransientStatus(res.status);
    if (res.ok || !transient || attempt === 1) break;
    await sleep(retryDelayMs(attempt));
  }
  return last as RawResponse;
}

/* ------------------------------------------------------------------ */
/* Structured chat JSON (/v2/chat/completions)                         */
/* ------------------------------------------------------------------ */

export interface ChatModelSpec {
  model: string;
  /** null = reasoning off (105B); "none" = fallback model reasoning off. */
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

/**
 * Call `/v2/chat/completions` with strict JSON Schema. For each model: max 2 attempts
 * (first try + one strict repair). A repaired output is fed back only when the previous
 * output parsed as clean JSON; truncated/degenerate output gets a fresh instruction.
 */
export async function callChatJson<T>(params: ChatJsonParams<T>): Promise<ChatJsonOutcome<T>> {
  const env = await assertAiAllowed(params.ctx);
  const timeoutMs = params.timeoutMs ?? 8000;
  const modelIds: string[] = [];
  const requestIds: string[] = [];
  let lastViolations: string[] = ['no model response'];

  const baseMessages = [
    { role: 'system', content: params.system },
    { role: 'user', content: JSON.stringify(params.state) },
  ];

  for (const spec of params.models) {
    let previousContent: string | null = null;
    let previousCleanJson = false;
    let previousViolations: string[] = [];
    let previousTruncated = false;

    for (let attempt = 0; attempt < 2; attempt++) {
      let messages: Array<{ role: string; content: string }>;
      if (attempt === 0) {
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
        temperature: attempt === 0 ? params.temperature : 0.1,
        max_tokens: params.maxTokens,
      };

      const res = await postJsonWithRetry(
        `${SARVAM_BASE_URL}/v2/chat/completions`,
        body,
        { 'api-subscription-key': env.apiKey },
        timeoutMs,
        async (attemptRes) => {
          modelIds.push(spec.model);
          const inputTokens = attemptRes.json?.usage?.prompt_tokens;
          const outputTokens = attemptRes.json?.usage?.completion_tokens;
          const requestId =
            (typeof attemptRes.json?.id === 'string' ? attemptRes.json.id : null) ?? attemptRes.requestId ?? null;
          if (requestId) requestIds.push(requestId);
          await logUsage(params.ctx.admin, {
            requestId,
            userId: params.ctx.userId,
            proofId: params.ctx.proofId,
            route: params.ctx.route,
            model: spec.model,
            inputTokens: typeof inputTokens === 'number' ? inputTokens : null,
            outputTokens: typeof outputTokens === 'number' ? outputTokens : null,
            latencyMs: attemptRes.latencyMs,
            estimatedCostInr: estimateChatCostInr(inputTokens, outputTokens),
            status: attemptRes.ok ? 'ok' : 'error',
            httpStatus: attemptRes.status || null,
            errorCode: attemptRes.ok
              ? null
              : attemptRes.status === 0
                ? attemptRes.networkError ?? 'network_error'
                : providerErrorCode(attemptRes.json, `http_${attemptRes.status}`),
          });
        },
      );

      if (!res.ok) {
        lastViolations = [
          res.status === 0
            ? `network error: ${res.networkError ?? 'unknown'}`
            : `HTTP ${res.status}: ${providerErrorMessage(res.json, res.text)}`,
        ];
        // HTTP failure: no schema repair on the same model; try the fallback model.
        break;
      }

      const content = res.json?.choices?.[0]?.message?.content;
      const finishReason = res.json?.choices?.[0]?.finish_reason;
      previousTruncated = finishReason === 'length';
      if (typeof content !== 'string' || !content.trim()) {
        previousContent = null;
        previousCleanJson = false;
        previousViolations = ['choices[0].message.content was empty or missing'];
        lastViolations = previousViolations;
        continue;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(content);
      } catch (error) {
        previousContent = content;
        previousCleanJson = false;
        previousViolations = [
          `content is not valid JSON: ${error instanceof Error ? error.message : 'parse failed'}`,
        ];
        lastViolations = previousViolations;
        continue;
      }

      previousContent = content;
      previousCleanJson = true;
      const validation = params.validate(parsed);
      if (validation.ok) {
        return { ok: true, value: validation.value as T, violations: [], modelIds, requestIds };
      }
      previousViolations = validation.violations ?? ['output did not match the schema'];
      lastViolations = previousViolations;
    }
  }

  return { ok: false, value: null, violations: lastViolations, modelIds, requestIds };
}

export function chatModelSpecs(env: SarvamEnv): ChatModelSpec[] {
  // Structured-JSON primary: fallback model (DeepSeek, reasoning "none"); fallback: 105B (reasoning null).
  const specs: ChatModelSpec[] = [
    { model: env.fallbackModel, reasoningEffort: 'none' },
    { model: env.chatModel, reasoningEffort: null },
  ];
  return specs.filter((spec, index) => specs.findIndex((s) => s.model === spec.model) === index);
}

export function ladderModelSpecs(env: SarvamEnv): ChatModelSpec[] {
  // Ladders: 105B primary (reasoning null), fallback DeepSeek (reasoning "none").
  const specs: ChatModelSpec[] = [
    { model: env.chatModel, reasoningEffort: null },
    { model: env.fallbackModel, reasoningEffort: 'none' },
  ];
  return specs.filter((spec, index) => specs.findIndex((s) => s.model === spec.model) === index);
}

/* ------------------------------------------------------------------ */
/* Prism (/v2/systemone via SDK decisions.create)                      */
/* ------------------------------------------------------------------ */

export interface PrismParams {
  ctx: AiCallContext;
  state: Record<string, unknown>;
  questions: Record<string, unknown>;
  timeoutMs?: number;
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

/** One batched Prism call (all questions for a state in one request). Returns null body on failure. */
export async function callPrism(params: PrismParams): Promise<PrismOutcome> {
  const env = await assertAiAllowed(params.ctx);
  const timeoutMs = params.timeoutMs ?? 6000;
  const modelIds: string[] = [];
  const requestIds: string[] = [];
  const serializedChars =
    JSON.stringify(params.state ?? {}).length + JSON.stringify(params.questions ?? {}).length;

  const client = new SarvamAIClient({
    apiSubscriptionKey: env.apiKey,
    maxRetries: 0,
    timeoutInSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)),
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const started = performance.now();
    modelIds.push(env.prismModel);
    try {
      const body: any = await (client as any).decisions.create(
        { model: env.prismModel, state: params.state, questions: params.questions },
        { timeoutInSeconds: Math.max(1, Math.ceil(timeoutMs / 1000)) },
      );
      const latencyMs = Math.round(performance.now() - started);
      const rawTokens = body?.usage?.input_tokens;
      const inputTokens =
        typeof rawTokens === 'number' && rawTokens > 0 ? rawTokens : estimateTokensFromChars(serializedChars);
      await logUsage(params.ctx.admin, {
        requestId: typeof body?.request_id === 'string' ? body.request_id : null,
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
      });
      if (status === 402) throw creditsExhaustedError(error);
      const transient = status === 0 || isTransientStatus(status);
      if (transient && attempt === 0) {
        await sleep(retryDelayMs(attempt));
        continue;
      }
      return { ok: false, body: null, modelIds, requestIds };
    }
  }
  return { ok: false, body: null, modelIds, requestIds };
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
  const env = await assertAiAllowed(params.ctx);
  const model = params.model ?? env.sttModel;
  const timeoutMs = params.timeoutMs ?? 8000;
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

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await rawRequest(
      `${SARVAM_BASE_URL}/speech-to-text`,
      { method: 'POST', headers: { 'api-subscription-key': env.apiKey }, body: form },
      timeoutMs,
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
    const transient = res.status === 0 || isTransientStatus(res.status);
    if (transient && attempt === 0) {
      await sleep(retryDelayMs(attempt));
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
}

/** POST /text-to-speech/stream → MP3 bytes. Returns ok=false on any failure (except guard/402). */
export async function synthesizeSpeech(params: TtsParams): Promise<TtsOutcome> {
  const env = await assertAiAllowed(params.ctx);
  const timeoutMs = params.timeoutMs ?? 6000;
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

  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await rawRequest(
      `${SARVAM_BASE_URL}/text-to-speech/stream`,
      {
        method: 'POST',
        headers: { 'api-subscription-key': env.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      },
      timeoutMs,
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
    });

    if (res.status === 402) throw creditsExhaustedError();
    if (res.ok && res.bytes && res.bytes.length > 0) {
      return { ok: true, audio: res.bytes, status: res.status, errorCode: null, modelId: env.ttsModel, requestIds };
    }
    if (res.ok && (!res.bytes || res.bytes.length === 0)) {
      // Empty audio body: treat as a non-retryable provider failure → caller falls back to text.
      return { ok: false, audio: null, status: res.status, errorCode: 'empty_audio', modelId: env.ttsModel, requestIds };
    }
    const transient = res.status === 0 || isTransientStatus(res.status);
    if (transient && attempt === 0) {
      await sleep(retryDelayMs(attempt));
      continue;
    }
    return { ok: false, audio: null, status: res.status, errorCode, modelId: env.ttsModel, requestIds };
  }
  return { ok: false, audio: null, status: 0, errorCode: 'network_error', modelId: env.ttsModel, requestIds };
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
 */
export async function synthesizeAndStore(params: TtsSpeakParams): Promise<TtsSpeakOutcome> {
  const tts = await synthesizeSpeech(params);
  const base = { modelId: tts.modelId, requestIds: tts.requestIds };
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
