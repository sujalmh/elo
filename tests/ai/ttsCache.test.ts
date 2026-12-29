import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resetEnvCache } from '@/lib/env';
import {
  synthesizeAndStoreCached,
  ttsCacheKey,
  ttsCachePath,
  TTS_BUCKET,
} from '@/lib/sarvam/client';

interface CacheRow {
  key: string;
  model?: string;
  language_code?: string;
  speaker?: string;
  audio_path: string;
  chars?: number;
  use_count: number;
  created_at?: string;
  last_used_at?: string;
}

function fakeAdmin(options: {
  rows?: Record<string, { audio_path: string; use_count?: number }>;
  readError?: { code?: string } | null;
  upsertError?: { code?: string } | null;
} = {}) {
  const rows = new Map<string, CacheRow>();
  for (const [key, row] of Object.entries(options.rows ?? {})) {
    rows.set(key, { key, audio_path: row.audio_path, use_count: row.use_count ?? 1 });
  }
  const usageInserts: Array<Record<string, unknown>> = [];
  const upserts: CacheRow[] = [];
  const updates: Array<Record<string, unknown>> = [];
  const uploads: Array<{ bucket: string; path: string; bytes: Uint8Array }> = [];
  const signed: Array<{ path: string; ttl: number }> = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];

  const admin = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === 'ai_budget_reserve') {
        return { data: [{ allowed: true, hold_id: 'hold-tts', reason: null }], error: null };
      }
      if (name === 'release_ai_budget_hold') return { data: true, error: null };
      if (name === 'touch_tts_cache') {
        const row = rows.get(String(args.p_key));
        if (row) {
          row.use_count += 1;
          row.last_used_at = String(args.p_now ?? new Date().toISOString());
        }
        return { data: null, error: null };
      }
      return { data: null, error: null };
    }),
    from: vi.fn((table: string) => {
      if (table === 'tts_cache') {
        return {
          select: vi.fn(() => ({
            eq: vi.fn((_column: string, key: string) => ({
              maybeSingle: async () => {
                if (options.readError) return { data: null, error: options.readError };
                const row = rows.get(key);
                return {
                  data: row ? { audio_path: row.audio_path, use_count: row.use_count } : null,
                  error: null,
                };
              },
            })),
          })),
          upsert: vi.fn(async (row: CacheRow) => {
            if (options.upsertError) return { error: options.upsertError };
            upserts.push({ ...row });
            rows.set(row.key, { ...row });
            return { error: null };
          }),
          update: vi.fn((patch: Record<string, unknown>) => ({
            eq: vi.fn(async (_column: string, key: string) => {
              updates.push({ key, ...patch });
              const row = rows.get(key);
              if (row) {
                if (typeof patch.last_used_at === 'string') row.last_used_at = patch.last_used_at;
                if (typeof patch.use_count === 'number') row.use_count = patch.use_count;
              }
              return { error: null };
            }),
          })),
        };
      }
      if (table === 'api_usage') {
        return {
          insert: vi.fn(async (payload: Record<string, unknown>) => {
            usageInserts.push(payload);
            return { error: null };
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    }),
    storage: {
      from: vi.fn((bucket: string) => ({
        upload: vi.fn(async (path: string, bytes: Uint8Array) => {
          uploads.push({ bucket, path, bytes });
          return { error: null };
        }),
        createSignedUrl: vi.fn(async (path: string, ttl: number) => {
          signed.push({ path, ttl });
          return { data: { signedUrl: `https://signed.example/${path}` }, error: null };
        }),
        remove: vi.fn(async (paths: string[]) => ({ data: paths.map((path) => ({ name: path })), error: null })),
      })),
    },
  };

  return {
    admin: admin as unknown as SupabaseClient,
    rows,
    usageInserts,
    upserts,
    updates,
    uploads,
    signed,
    rpcCalls,
  };
}

function audioResponse(): Response {
  return new Response(new Uint8Array([0x49, 0x44, 0x33, 1, 2, 3]), {
    status: 200,
    headers: { 'content-type': 'audio/mpeg' },
  });
}

describe('content-addressed TTS cache', () => {
  const original = { ...process.env };
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    process.env.SARVAM_API_KEY = 'test-key';
    process.env.AI_DISABLED = '0';
    process.env.SARVAM_TTS_MODEL = 'bulbul:v4-flash';
    resetEnvCache();
    fetchMock = vi.fn(async () => audioResponse());
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...original };
    resetEnvCache();
  });

  function params(admin: SupabaseClient) {
    return {
      ctx: { admin, userId: '11111111-1111-4111-8111-111111111111', proofId: null, route: 'ollie.chat.coach' },
      text: 'Hello there.',
      languageCode: 'en-IN' as const,
      speaker: 'nupur_en_kids',
      timeoutMs: 1000,
      deadlineMs: 300_000,
    };
  }

  it('hashes model|language|speaker|text into a deterministic cache path', () => {
    const base = { model: 'bulbul:v4-flash', languageCode: 'en-IN', speaker: 'nupur_en_kids', text: 'Hello.' };
    const key = ttsCacheKey(base);
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(ttsCacheKey({ ...base })).toBe(key);
    expect(ttsCacheKey({ ...base, text: 'Hello!' })).not.toBe(key);
    expect(ttsCacheKey({ ...base, speaker: 'other' })).not.toBe(key);
    expect(ttsCacheKey({ ...base, languageCode: 'hi-IN' })).not.toBe(key);
    expect(ttsCacheKey({ ...base, model: 'other-model' })).not.toBe(key);
    expect(ttsCachePath(key)).toBe(`tts/cache/${key}.mp3`);
  });

  it('miss: synthesizes once, uploads to tts/cache/<key>.mp3, writes cache row + usage, signs URL', async () => {
    const fake = fakeAdmin();
    const result = await synthesizeAndStoreCached(params(fake.admin));
    const key = ttsCacheKey({
      model: 'bulbul:v4-flash',
      languageCode: 'en-IN',
      speaker: 'nupur_en_kids',
      text: 'Hello there.',
    });
    const expectedPath = `tts/cache/${key}.mp3`;
    expect(result.cacheHit).toBe(false);
    expect(result.audioPath).toBe(expectedPath);
    expect(result.audioUrl).toBe(`https://signed.example/${expectedPath}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fake.uploads).toHaveLength(1);
    expect(fake.uploads[0]).toMatchObject({ bucket: TTS_BUCKET, path: expectedPath });
    expect(fake.upserts).toHaveLength(1);
    expect(fake.upserts[0]).toMatchObject({
      key,
      model: 'bulbul:v4-flash',
      language_code: 'en-IN',
      speaker: 'nupur_en_kids',
      audio_path: expectedPath,
      chars: 12,
      use_count: 1,
    });
    expect(fake.usageInserts).toHaveLength(1);
    expect(fake.usageInserts[0]).toMatchObject({ route: 'ollie.chat.coach', model: 'bulbul:v4-flash' });
    expect(fake.rpcCalls.some((c) => c.name === 'ai_budget_reserve' && c.args.p_kind === 'tts')).toBe(true);
    expect(fake.rpcCalls.some((c) => c.name === 'release_ai_budget_hold')).toBe(true);
  });

  it('hit: signs cached URL and bumps last_used/use_count with no synthesize, usage row or budget hold', async () => {
    const key = ttsCacheKey({
      model: 'bulbul:v4-flash',
      languageCode: 'en-IN',
      speaker: 'nupur_en_kids',
      text: 'Hello there.',
    });
    const path = `tts/cache/${key}.mp3`;
    const fake = fakeAdmin({ rows: { [key]: { audio_path: path, use_count: 3 } } });
    const result = await synthesizeAndStoreCached(params(fake.admin));
    expect(result).toMatchObject({ cacheHit: true, audioPath: path, audioUrl: `https://signed.example/${path}` });
    expect(result.requestIds).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(fake.usageInserts).toHaveLength(0);
    expect(fake.uploads).toHaveLength(0);
    expect(fake.upserts).toHaveLength(0);
    expect(fake.rows.get(key)?.use_count).toBe(4);
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(['touch_tts_cache']);
    expect(fake.signed).toHaveLength(1);
  });

  it('tolerates a missing/failed tts_cache table (still synthesizes and returns audio)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fake = fakeAdmin({ readError: { code: '42P01' }, upsertError: { code: '42P01' } });
      const result = await synthesizeAndStoreCached(params(fake.admin));
      expect(result.audioUrl).toContain('https://signed.example/tts/cache/');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fake.upserts).toHaveLength(0);
    } finally {
      log.mockRestore();
    }
  });
});
