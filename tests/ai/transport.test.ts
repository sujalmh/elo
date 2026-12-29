import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/lib/domain/errors';
import { resetEnvCache } from '@/lib/env';
import {
  assertAiAllowed,
  callChatJson,
  chatModelSpecs,
  DEFAULT_STRUCTURED_CHAT_MODEL,
  ladderModelSpecs,
  logUsage,
  sanitizeUsageMeta,
  type ChatJsonParams,
} from '@/lib/sarvam/client';

interface FakeAdminOptions {
  reserve?: unknown[] | Record<string, unknown>;
  reserveError?: { code?: string } | null;
  releaseError?: { code?: string } | null;
  insertErrors?: Array<{ code?: string } | null>;
}

function fakeAdmin(options: FakeAdminOptions = {}) {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const inserted: Array<Record<string, unknown>> = [];
  const admin = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === 'ai_budget_reserve') {
        if (options.reserveError !== undefined) return { data: null, error: options.reserveError };
        return { data: options.reserve ?? [{ allowed: true, hold_id: 'hold-1', reason: null }], error: null };
      }
      if (name === 'release_ai_budget_hold') {
        return { data: !options.releaseError, error: options.releaseError ?? null };
      }
      return { data: null, error: { code: 'unknown_rpc' } };
    }),
    from: vi.fn((table: string) => {
      if (table !== 'api_usage') throw new Error(`unexpected table ${table}`);
      return {
        insert: vi.fn(async (payload: Record<string, unknown>) => {
          inserted.push(payload);
          const error = options.insertErrors?.length ? options.insertErrors.shift() : null;
          return { error };
        }),
      };
    }),
  };
  return {
    admin: admin as unknown as SupabaseClient,
    rpcCalls,
    inserted,
    raw: admin,
  };
}

function chatResponse(content: string, id = 'chat-1') {
  return new Response(
    JSON.stringify({
      id,
      choices: [{ message: { content }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 20 },
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}

function baseParams<T>(overrides: Partial<ChatJsonParams<T>> = {}): ChatJsonParams<T> {
  return {
    ctx: { admin: fakeAdmin().admin, userId: 'u-1', route: 'test.chat' },
    models: [{ model: DEFAULT_STRUCTURED_CHAT_MODEL, reasoningEffort: 'none' }],
    system: 'sys',
    state: { transcript: 'secret transcript' },
    schemaName: 'test_schema',
    schema: { type: 'object' },
    maxTokens: 100,
    temperature: 0.2,
    validate: (parsed) =>
      typeof parsed === 'object' && parsed !== null && (parsed as { ok?: unknown }).ok === true
        ? { ok: true, value: parsed as T }
        : { ok: false, violations: ['expected ok=true'] },
    ...overrides,
  };
}

describe('DeepSeek-only structured chat model policy', () => {
  it('drops sar-105b from every slot and always uses reasoning_effort none', () => {
    expect(chatModelSpecs({ structuredModel: undefined, chatModel: 'sarvam-105b', fallbackModel: 'deepseekv4.1-flash-1214' })).toEqual([
      { model: 'deepseekv4.1-flash-1214', reasoningEffort: 'none' },
    ]);
    expect(chatModelSpecs({ structuredModel: 'sarvam-105b', chatModel: 'sarvam-105b', fallbackModel: 'sarvam-105b' })).toEqual([
      { model: DEFAULT_STRUCTURED_CHAT_MODEL, reasoningEffort: 'none' },
    ]);
    expect(chatModelSpecs({ structuredModel: 'custom-deepseek', chatModel: 'x', fallbackModel: 'y' })).toEqual([
      { model: 'custom-deepseek', reasoningEffort: 'none' },
    ]);
    expect(ladderModelSpecs({ structuredModel: undefined, chatModel: 'sarvam-105b', fallbackModel: 'deepseekv4.1-flash-1214' })).toEqual([
      { model: 'deepseekv4.1-flash-1214', reasoningEffort: 'none' },
    ]);
  });
});

const USER_ID = '11111111-1111-4111-8111-111111111111';

describe('atomic budget guard (fail-open before migration)', () => {
  const original = { ...process.env };

  beforeEach(() => {
    process.env.SARVAM_API_KEY = 'test-key';
    process.env.AI_DISABLED = '0';
    process.env.DAILY_AI_BUDGET_INR = '150';
    process.env.AI_USER_DAILY_BUDGET_INR = '25';
    process.env.AI_USER_DAILY_REQUEST_LIMIT = '120';
    resetEnvCache();
  });

  afterEach(() => {
    process.env = { ...original };
    resetEnvCache();
  });

  it('AI_DISABLED wins before any budget RPC or key check', async () => {
    process.env.AI_DISABLED = '1';
    process.env.SARVAM_API_KEY = '';
    resetEnvCache();
    const fake = fakeAdmin();
    await expect(
      assertAiAllowed({ admin: fake.admin, userId: 'u-1', route: 'route' }),
    ).rejects.toMatchObject({ code: 'ai_disabled', status: 503 });
    expect(fake.rpcCalls).toHaveLength(0);
  });

  it('accepts array or object RPC rows and enforces per-user quota/budget with 429 non-retryable', async () => {
    for (const reason of ['user_quota_guard', 'user_budget_guard'] as const) {
      const fake = fakeAdmin({ reserve: [{ allowed: false, hold_id: null, reason }] });
      await expect(
        assertAiAllowed({ admin: fake.admin, userId: USER_ID, route: 'route' }, new Date('2026-12-29T06:00:00Z'), {
          kind: 'chat',
        }),
      ).rejects.toMatchObject({ code: reason, status: 429, retryable: false });
      expect(fake.rpcCalls[0]).toMatchObject({
        name: 'ai_budget_reserve',
        args: {
          p_user_id: USER_ID,
          p_kind: 'chat',
          p_daily_budget_inr: 25,
          p_daily_request_limit: 120,
          p_global_budget_inr: 150,
        },
      });
    }

    const objectShape = fakeAdmin({ reserve: { allowed: true, hold_id: 'hold-object', reason: null } });
    const guard = await assertAiAllowed({ admin: objectShape.admin, userId: USER_ID, route: 'route' });
    expect(guard.holdId).toBe('hold-object');
    await guard.release();
    await guard.release(); // idempotent
    expect(objectShape.rpcCalls.filter((c) => c.name === 'release_ai_budget_hold')).toHaveLength(1);
  });

  it('fails open when the budget RPC is missing, errors, or returns a malformed/empty row', async () => {
    for (const reserveError of [{ code: 'PGRST202' }, { code: '42P01' }]) {
      const fake = fakeAdmin({ reserveError });
      const guard = await assertAiAllowed({ admin: fake.admin, userId: USER_ID, route: 'route' });
      expect(guard.apiKey).toBe('test-key');
      expect(guard.holdId).toBeNull();
    }
    const malformed = fakeAdmin({ reserve: [] });
    const guard = await assertAiAllowed({ admin: malformed.admin, userId: USER_ID, route: 'route' });
    expect(guard.holdId).toBeNull();

    const noRpc = { from: vi.fn() } as unknown as SupabaseClient;
    const fallback = await assertAiAllowed({ admin: noRpc, userId: USER_ID, route: 'route' });
    expect(fallback.apiKey).toBe('test-key');
  });

  it('releases an acquired hold if the API key is missing', async () => {
    process.env.SARVAM_API_KEY = '';
    resetEnvCache();
    const fake = fakeAdmin({ reserve: [{ allowed: true, hold_id: 'hold-keyless' }] });
    await expect(
      assertAiAllowed({ admin: fake.admin, userId: USER_ID, route: 'route' }),
    ).rejects.toMatchObject({ code: 'not_configured' });
    expect(fake.rpcCalls.some((c) => c.name === 'release_ai_budget_hold' && c.args.p_hold_id === 'hold-keyless')).toBe(true);
  });
});

describe('callChatJson retry/repair/deadline policy', () => {
  const original = { ...process.env };
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    process.env.SARVAM_API_KEY = 'test-key';
    process.env.AI_DISABLED = '0';
    process.env.SARVAM_CHAT_MODEL = 'sarvam-105b';
    process.env.SARVAM_FALLBACK_MODEL = 'deepseekv4.1-flash-1214';
    resetEnvCache();
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...original };
    resetEnvCache();
  });

  it('makes at most one schema repair on the same DeepSeek model and logs per-attempt meta', async () => {
    fetchMock
      .mockResolvedValueOnce(chatResponse(JSON.stringify({ ok: false }), 'r-bad'))
      .mockResolvedValueOnce(chatResponse(JSON.stringify({ ok: true }), 'r-good'));
    const fake = fakeAdmin();
    const params = baseParams<{ ok: boolean }>({
      ctx: { admin: fake.admin, userId: 'u-1', route: 'test.chat' },
      timeoutMs: 1000,
      deadlineMs: 300_000,
    });
    const outcome = await callChatJson(params);
    expect(outcome).toMatchObject({ ok: true, value: { ok: true }, modelIds: ['deepseekv4.1-flash-1214', 'deepseekv4.1-flash-1214'] });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String((fetchMock.mock.calls[0]?.[1] as RequestInit).body));
    const secondBody = JSON.parse(String((fetchMock.mock.calls[1]?.[1] as RequestInit).body));
    expect(firstBody.model).toBe('deepseekv4.1-flash-1214');
    expect(firstBody.reasoning_effort).toBe('none');
    expect(secondBody.temperature).toBe(0.1);
    expect(secondBody.messages.length).toBeGreaterThan(firstBody.messages.length);

    const rows = fake.inserted;
    expect(rows).toHaveLength(2);
    expect(rows[0]?.meta).toMatchObject({ attempt: 1, repair: false, schema_valid: false, model_role: 'structured' });
    expect(rows[1]?.meta).toMatchObject({ attempt: 2, repair: true, schema_valid: true, model_role: 'structured' });
    expect(JSON.stringify(rows)).not.toContain('secret transcript');
    expect(fake.rpcCalls.some((c) => c.name === 'release_ai_budget_hold')).toBe(true);
  });

  it('never retries 429 and never falls back to a second model', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'rate_limited_provider' } }), { status: 429 }));
    const fake = fakeAdmin();
    const params = baseParams<{ ok: boolean }>({
      ctx: { admin: fake.admin, userId: 'u-1', route: 'test.chat' },
      models: [
        { model: 'deepseekv4.1-flash-1214', reasoningEffort: 'none' },
        { model: 'sarvam-105b', reasoningEffort: null },
      ],
      timeoutMs: 1000,
      deadlineMs: 300_000,
    });
    const outcome = await callChatJson(params);
    expect(outcome.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(outcome.modelIds).toEqual(['deepseekv4.1-flash-1214']);
    expect(fake.inserted[0]?.error_code).toBe('rate_limited_provider');
  });

  it('retries a 5xx once as the only retry and then returns ok=false', async () => {
    fetchMock
      .mockResolvedValueOnce(new Response('upstream down', { status: 503 }))
      .mockResolvedValueOnce(new Response('still down', { status: 500 }));
    const fake = fakeAdmin();
    const outcome = await callChatJson(
      baseParams<{ ok: boolean }>({
        ctx: { admin: fake.admin, userId: 'u-1', route: 'test.chat' },
        timeoutMs: 1000,
        deadlineMs: 300_000,
      }),
    );
    expect(outcome.ok).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(outcome.modelIds).toEqual(['deepseekv4.1-flash-1214', 'deepseekv4.1-flash-1214']);
  });

  it('maps provider 402 to credits_exhausted after logging the failed attempt', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'insufficient_credits' } }), { status: 402 }));
    const fake = fakeAdmin();
    await expect(
      callChatJson(
        baseParams<{ ok: boolean }>({
          ctx: { admin: fake.admin, userId: 'u-1', route: 'test.chat' },
          timeoutMs: 1000,
          deadlineMs: 300_000,
        }),
      ),
    ).rejects.toMatchObject({ code: 'credits_exhausted', status: 402, retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fake.inserted).toHaveLength(1);
  });

  it('honours a tiny deadline without making a second call', async () => {
    fetchMock.mockImplementationOnce(async (_url: string, init: RequestInit) => {
      await new Promise((resolve) => setTimeout(resolve, 120));
      if (init.signal?.aborted) throw Object.assign(new Error('aborted'), { name: 'AbortError' });
      return chatResponse(JSON.stringify({ ok: false }));
    });
    const fake = fakeAdmin();
    const outcome = await callChatJson(
      baseParams<{ ok: boolean }>({
        ctx: { admin: fake.admin, userId: 'u-1', route: 'test.chat' },
        timeoutMs: 300,
        deadlineMs: 500,
        validate: () => ({ ok: false, violations: ['bad'] }),
      }),
    );
    expect(outcome.ok).toBe(false);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2);
  });
});

describe('logUsage meta sanitization + deploy-safe retry', () => {
  it('keeps only whitelisted small primitives', () => {
    expect(
      sanitizeUsageMeta({
        attempt: 2,
        repair: true,
        schema_valid: false,
        model_role: 'structured',
        transcript: 'must be dropped',
        huge: 'x'.repeat(100),
      }),
    ).toEqual({ attempt: 2, repair: true, schema_valid: false, model_role: 'structured' });
    expect(sanitizeUsageMeta({ transcript: 'only dropped' })).toBeNull();
    expect(sanitizeUsageMeta({ model_role: '  structured   extraction  ' })).toEqual({ model_role: 'structured extraction' });
  });

  it('retries without meta when the first insert fails (pre-migration column)', async () => {
    const fake = fakeAdmin({ insertErrors: [{ code: '42703' }, null] });
    await logUsage(fake.admin, {
      route: 'route',
      model: 'm',
      status: 'ok',
      meta: { attempt: 1, schema_valid: true },
      estimatedCostInr: 0.01,
    });
    expect(fake.inserted).toHaveLength(2);
    expect(fake.inserted[0]?.meta).toEqual({ attempt: 1, schema_valid: true });
    expect('meta' in (fake.inserted[1] ?? {})).toBe(false);
    expect(fake.inserted[1]?.estimated_cost_inr).toBe(0.01);
  });
});

describe('guard error helper', () => {
  it('recognizes the new per-user guard code class through AppError', () => {
    const error = new AppError('user_quota_guard', 'limit', { status: 429, retryable: false });
    expect(error.status).toBe(429);
    expect(error.retryable).toBe(false);
  });
});
