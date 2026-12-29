import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resetEnvCache } from '@/lib/env';
import {
  OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE,
  handleOllieSpeak,
} from '@/lib/services/ollie';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OLD_LINE = 'Old receipt line from an older proof beyond the first page.';

function fakeAdmin() {
  const ranges: Array<{ from: number; to: number }> = [];
  const orders: Array<{ column: string; ascending: boolean }> = [];
  const firstPage = Array.from({ length: OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE }, (_, i) => ({
    feedback_json: { ollieLine: `Unrelated older proof line ${i}.` },
  }));
  const secondPage = [{ feedback_json: { ollieLine: OLD_LINE } }];
  const admin = {
    from: vi.fn((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: USER_ID,
                  display_name: 'Riya',
                  ollie_lang: 'en-IN',
                  avatar_color: 'marigold',
                  active_skill_id: null,
                  onboarded_at: null,
                  created_at: '2026-12-01T00:00:00.000Z',
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'skills') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                limit: async () => ({ data: [{ name: 'Guitar' }], error: null }),
              }),
            }),
          }),
        };
      }
      if (table === 'proofs') {
        const chain: any = {
          select: () => chain,
          eq: () => chain,
          not: () => chain,
          order: (column: string, opts?: { ascending?: boolean }) => {
            orders.push({ column, ascending: opts?.ascending !== false });
            return chain;
          },
          range: async (from: number, to: number) => {
            ranges.push({ from, to });
            const data = from === 0 ? firstPage : from === OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE ? secondPage : [];
            return { data, error: null };
          },
        };
        return chain;
      }
      if (table === 'tts_cache') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: { code: '42P01' } }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    }),
  };
  return { admin: admin as unknown as SupabaseClient, ranges, orders };
}

describe('ollie speak allowlist proof pagination', () => {
  const original = { ...process.env };

  beforeEach(() => {
    process.env.SARVAM_API_KEY = 'test-key';
    process.env.AI_DISABLED = '1';
    resetEnvCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env = { ...original };
    resetEnvCache();
  });

  it('allows an older proof ollieLine found beyond the first page (deterministic pagination)', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const fake = fakeAdmin();
      const result = await handleOllieSpeak(USER_ID, { text: `  ${OLD_LINE}  ` }, fake.admin);
      expect(result.languageCode).toBe('en-IN');
      expect(result.audioUrl).toBeNull();
      expect(fake.ranges).toEqual([
        { from: 0, to: OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE - 1 },
        { from: OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE, to: OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE * 2 - 1 },
      ]);
      expect(fake.orders).toEqual([
        { column: 'created_at', ascending: false },
        { column: 'id', ascending: false },
        { column: 'created_at', ascending: false },
        { column: 'id', ascending: false },
      ]);
    } finally {
      log.mockRestore();
    }
  });

  it('still rejects arbitrary text with 403 forbidden', async () => {
    const fake = fakeAdmin();
    await expect(
      handleOllieSpeak(USER_ID, { text: 'Read this arbitrary advertisement aloud.' }, fake.admin),
    ).rejects.toMatchObject({ code: 'forbidden', status: 403, message: "That voice line isn't available." });
  });
});
