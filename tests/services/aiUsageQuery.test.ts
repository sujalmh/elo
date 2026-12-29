import { describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AiUsageReadError, fetchAiUsageRows } from '@/lib/services/aiUsageQuery';

function fakeAdmin(pages: Array<Array<Record<string, unknown>>> | { error: { code?: string } }) {
  const ranges: Array<{ from: number; to: number }> = [];
  const orders: Array<{ column: string; ascending: boolean }> = [];
  let pageIndex = 0;
  const admin = {
    from: vi.fn((table: string) => {
      if (table !== 'api_usage') throw new Error(`unexpected table ${table}`);
      const chain: any = {
        select: vi.fn(() => chain),
        gte: vi.fn(() => chain),
        order: vi.fn((column: string, opts: { ascending?: boolean }) => {
          orders.push({ column, ascending: opts?.ascending !== false });
          return chain;
        }),
        range: vi.fn(async (from: number, to: number) => {
          ranges.push({ from, to });
          if (!Array.isArray(pages)) return { data: null, error: pages.error };
          const data = pages[pageIndex] ?? [];
          pageIndex += 1;
          return { data, error: null };
        }),
      };
      return chain;
    }),
  };
  return { admin: admin as unknown as SupabaseClient, ranges, orders };
}

describe('paginated api_usage query', () => {
  it('pages with .range() in stable created_at,id order and stops on a short page', async () => {
    const fake = fakeAdmin([
      [
        { id: 1, created_at: '2026-12-29T01:00:00Z' },
        { id: 2, created_at: '2026-12-29T02:00:00Z' },
      ],
      [
        { id: 3, created_at: '2026-12-29T03:00:00Z' },
        { id: 4, created_at: '2026-12-29T04:00:00Z' },
      ],
      [{ id: 5, created_at: '2026-12-29T05:00:00Z' }],
    ]);
    const rows = await fetchAiUsageRows(fake.admin, '2026-12-22T00:00:00Z', { pageSize: 2 });
    expect(rows.map((r) => (r as { id?: number }).id)).toEqual([1, 2, 3, 4, 5]);
    expect(fake.ranges).toEqual([
      { from: 0, to: 1 },
      { from: 2, to: 3 },
      { from: 4, to: 5 },
    ]);
    expect(fake.orders).toEqual([
      { column: 'created_at', ascending: true },
      { column: 'id', ascending: true },
      { column: 'created_at', ascending: true },
      { column: 'id', ascending: true },
      { column: 'created_at', ascending: true },
      { column: 'id', ascending: true },
    ]);
  });

  it('caps rows safely at maxRows and clamps pageSize to PostgREST max', async () => {
    const page = Array.from({ length: 3 }, (_, i) => ({ id: i + 1 }));
    const fake = fakeAdmin([page, [{ id: 4 }, { id: 5 }], page, page]);
    const rows = await fetchAiUsageRows(fake.admin, '2026-12-22T00:00:00Z', { pageSize: 3, maxRows: 5 });
    expect(rows.map((r) => (r as { id?: number }).id)).toEqual([1, 2, 3, 4, 5]);
    expect(fake.ranges).toEqual([
      { from: 0, to: 2 },
      { from: 3, to: 4 },
    ]);

    const hugePageFake = fakeAdmin([[]]);
    await fetchAiUsageRows(hugePageFake.admin, '2026-12-22T00:00:00Z', { pageSize: 5000, maxRows: 10 });
    expect(hugePageFake.ranges[0]).toEqual({ from: 0, to: 9 });
  });

  it('throws AiUsageReadError with the DB code on read failure', async () => {
    const fake = fakeAdmin({ error: { code: '42P01' } });
    await expect(fetchAiUsageRows(fake.admin, '2026-12-22T00:00:00Z')).rejects.toMatchObject({
      name: 'AiUsageReadError',
      code: '42P01',
    });
    await expect(fetchAiUsageRows(fake.admin, '2026-12-22T00:00:00Z')).rejects.toBeInstanceOf(AiUsageReadError);
  });
});
