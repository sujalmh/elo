import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';

const { mockGetReadingRecommendations } = vi.hoisted(() => ({
  mockGetReadingRecommendations: vi.fn(async () => []),
}));

vi.mock('@/lib/services/readingRecommendations', () => ({
  getReadingRecommendations: mockGetReadingRecommendations,
}));

import {
  getReadingOverview,
  shouldIncludeReadingRecommendations,
} from '@/lib/services/reading';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const SKILL_ID = '22222222-2222-4222-8222-222222222222';

function fakeAdmin() {
  const admin = {
    from: vi.fn((table: string) => {
      if (table === 'skills') {
        return {
          select: () => ({
            eq: () => ({
              eq: async () => ({
                data: [{ id: SKILL_ID, name: 'Reading', catalogue_id: null, active: true }],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { share_reading: true, share_reading_public: false, active_skill_id: SKILL_ID },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === 'reading_entries') {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    }),
  };
  return admin as unknown as SupabaseClient;
}

describe('reading overview recommendations switch', () => {
  beforeEach(() => mockGetReadingRecommendations.mockClear());

  it('parses ?recommendations=0 as skip and default/other values as include', () => {
    expect(shouldIncludeReadingRecommendations('0')).toBe(false);
    expect(shouldIncludeReadingRecommendations(null)).toBe(true);
    expect(shouldIncludeReadingRecommendations(undefined)).toBe(true);
    expect(shouldIncludeReadingRecommendations('1')).toBe(true);
  });

  it('skips recommendation computation when includeRecommendations=false, and runs by default', async () => {
    const now = new Date('2026-12-29T06:00:00.000Z');
    const skipped = await getReadingOverview(USER_ID, fakeAdmin(), now, SKILL_ID, false);
    expect(skipped.recommendations).toEqual([]);
    expect(mockGetReadingRecommendations).not.toHaveBeenCalled();

    const included = await getReadingOverview(USER_ID, fakeAdmin(), now, SKILL_ID);
    expect(included.recommendations).toEqual([]);
    expect(mockGetReadingRecommendations).toHaveBeenCalledTimes(1);
  });
});
