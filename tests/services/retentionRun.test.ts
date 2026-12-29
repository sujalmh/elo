import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { proofDateFor, proofDayStartAt } from '@/lib/scoring/calendar';
import {
  LEGACY_OLLIE_TTS_PREFIXES,
  TTS_BUCKET,
  runRetention,
} from '@/lib/services/retention';

interface RecordedDelete {
  table: string;
  column: string;
  cutoff: string;
}

function fakeAdmin(options: { missingNewTables?: boolean } = {}) {
  let ttsCacheReads = 0;
  const deletes: RecordedDelete[] = [];
  const ttsKeyDeletes: string[][] = [];
  const removed: Array<{ bucket: string; paths: string[] }> = [];
  const listed: Array<{ bucket: string; prefix: string; offset: number }> = [];
  const oldNow = '2026-11-01T00:00:00.000Z';
  const recent = '2026-12-20T00:00:00.000Z';

  const admin = {
    from: vi.fn((table: string) => {
      if (table === 'proofs' || table === 'recall_prompts') {
        const chain: any = {
          select: () => chain,
          lt: () => chain,
          or: () => chain,
          order: () => chain,
          limit: async () => ({ data: [], error: null }),
          delete: () => chain,
          in: async () => ({ data: [], error: null, count: 0 }),
        };
        return chain;
      }
      if (table === 'idempotency_keys' || table === 'analytics_events' || table === 'api_usage') {
        return {
          delete: () => ({
            lt: async () => ({ error: null, count: 0 }),
          }),
        };
      }
      if (table === 'tts_cache') {
        return {
          select: () => {
            const chain: any = {
              lt: () => chain,
              order: () => chain,
              limit: async () => {
                ttsCacheReads += 1;
                if (options.missingNewTables) return { data: null, error: { code: '42P01' } };
                if (ttsCacheReads === 1) {
                  return {
                    data: [
                      { key: 'old-key-1', audio_path: 'tts/cache/old-key-1.mp3' },
                      { key: 'old-key-2', audio_path: null },
                    ],
                    error: null,
                  };
                }
                return { data: [], error: null };
              },
            };
            return chain;
          },
          delete: () => ({
            in: async (_column: string, keys: string[]) => {
              ttsKeyDeletes.push(keys);
              return { error: null, count: keys.length };
            },
          }),
        };
      }
      if (
        table === 'ai_budget_holds' ||
        table === 'rate_limits' ||
        table === 'ladder_cache' ||
        table === 'reading_recommendation_cache'
      ) {
        return {
          delete: () => ({
            lt: async (column: string, cutoff: string) => {
              deletes.push({ table, column, cutoff });
              if (options.missingNewTables) return { error: { code: '42P01' }, count: null };
              return { error: null, count: 1 };
            },
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    }),
    storage: {
      from: vi.fn((bucket: string) => ({
        remove: vi.fn(async (paths: string[]) => {
          removed.push({ bucket, paths });
          return { data: paths.map((name) => ({ name })), error: null };
        }),
        list: vi.fn(async (prefix: string, opts: { offset?: number } = {}) => {
          listed.push({ bucket, prefix, offset: opts.offset ?? 0 });
          if (options.missingNewTables) return { data: null, error: { name: 'StorageError' } };
          if (prefix === 'ollie/chat' && (opts.offset ?? 0) === 0) {
            return {
              data: [
                { name: 'old.mp3', created_at: oldNow },
                { name: 'fresh.mp3', created_at: recent },
                { name: 'folder-placeholder', created_at: oldNow },
              ],
              error: null,
            };
          }
          return { data: [], error: null };
        }),
      })),
    },
  };

  return {
    admin: admin as unknown as SupabaseClient,
    deletes,
    ttsKeyDeletes,
    removed,
    listed,
  };
}

describe('runRetention new cache/governance steps', () => {
  it('purges old tts_cache objects+rows, legacy ollie/* audio, expired rate limits and cache rows', async () => {
    const now = new Date('2026-12-25T12:00:00.000Z');
    const fake = fakeAdmin();
    const result = await runRetention(fake.admin, now);

    // tts_cache: one object removed, both rows deleted (one had null path).
    expect(fake.removed.some((r) => r.bucket === TTS_BUCKET && r.paths.includes('tts/cache/old-key-1.mp3'))).toBe(true);
    expect(fake.ttsKeyDeletes).toEqual([['old-key-1', 'old-key-2']]);

    // Legacy prefix pagination visited all 3 prefixes and removed only the old .mp3.
    expect(fake.listed.map((l) => l.prefix).sort()).toEqual([...LEGACY_OLLIE_TTS_PREFIXES].sort());
    const legacyRemoved = fake.removed.flatMap((r) => r.paths).filter((p) => p.startsWith('ollie/'));
    expect(legacyRemoved).toEqual(['ollie/chat/old.mp3']);

    // New DB cleanups use the right columns/cutoffs.
    const budget = fake.deletes.find((d) => d.table === 'ai_budget_holds');
    expect(budget).toEqual({
      table: 'ai_budget_holds',
      column: 'created_at',
      cutoff: proofDayStartAt(proofDateFor(now)).toISOString(),
    });
    expect(fake.deletes.find((d) => d.table === 'rate_limits')).toEqual({
      table: 'rate_limits',
      column: 'reset_at',
      cutoff: now.toISOString(),
    });
    expect(fake.deletes.find((d) => d.table === 'reading_recommendation_cache')).toEqual({
      table: 'reading_recommendation_cache',
      column: 'expires_at',
      cutoff: now.toISOString(),
    });
    expect(fake.deletes.find((d) => d.table === 'ladder_cache')?.column).toBe('created_at');

    // 2 tts rows + 4 single-row governance/cache deletes; objects: 1 cache + 1 legacy.
    expect(result.purgedRows).toBe(6);
    expect(result.deletedObjects).toBe(2);
  });

  it('does not crash the whole job when new tables/storage prefixes are missing (fail-safe)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fake = fakeAdmin({ missingNewTables: true });
      const result = await runRetention(fake.admin, new Date('2026-12-25T12:00:00.000Z'));
      expect(result).toEqual({ deletedObjects: 0, purgedRows: 0 });
    } finally {
      log.mockRestore();
    }
  });
});
