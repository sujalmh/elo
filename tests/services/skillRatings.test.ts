// Service-level tests for starting Elo, leaderboard unrated display and ledger replay
// (in-memory fake Supabase admin; no network, no DB).

import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { calculateEloChange } from '@/lib/scoring/skillElo';
import {
  UNRATED_SKILL_ELO,
  applyProofRating,
  getGlobalLeaderboard,
  getSkillElosForCatalogueIds,
} from '@/lib/services/skillRatings';

type Filters = Array<[string, unknown]>;
type FakeResult = { data: unknown; error: null | { code?: string; message?: string } };

interface RpcCall {
  fn: string;
  args: Record<string, unknown>;
}

function createFakeAdmin(
  tables: Record<string, (filters: Filters) => FakeResult>,
  rpcHandler?: (fn: string, args: Record<string, unknown>) => FakeResult,
) {
  const rpcCalls: RpcCall[] = [];
  const from = (table: string) => {
    const filters: Filters = [];
    const run = async (): Promise<FakeResult> => {
      const handler = tables[table];
      return handler ? handler(filters) : { data: null, error: null };
    };
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters.push([column, value]);
        return builder;
      },
      in: (column: string, values: unknown[]) => {
        filters.push([column, values]);
        return builder;
      },
      order: () => builder,
      maybeSingle: () => run(),
      single: () => run(),
      then: (
        onFulfilled?: (value: FakeResult) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => run().then(onFulfilled, onRejected),
    };
    return builder;
  };
  const rpc = async (fn: string, args: Record<string, unknown>): Promise<FakeResult> => {
    rpcCalls.push({ fn, args });
    if (rpcHandler) return rpcHandler(fn, args);
    return {
      data: [{ applied: true, rating_after: args.p_rating_after, proofs_count: 1 }],
      error: null,
    };
  };
  return {
    admin: { from, rpc } as unknown as SupabaseClient,
    rpcCalls,
  };
}

const CATALOGUE = {
  id: 'cat-guitar',
  slug: 'guitar',
  name: 'Guitar',
  theme_key: 'marigold',
  icon_key: 'guitar',
};

describe('skill ratings service starting Elo', () => {
  it('exposes 400 as the unrated starting rating', () => {
    expect(UNRATED_SKILL_ELO).toEqual({ rating: 400, rank: null, delta: null, proofsRated: 0 });
  });

  it('returns the 400 starting rating for an unrated skill', async () => {
    const { admin } = createFakeAdmin({
      skill_ratings: () => ({ data: [], error: null }),
    });
    const map = await getSkillElosForCatalogueIds(admin, 'user-1', ['cat-guitar']);
    expect(map.get('cat-guitar')).toEqual(UNRATED_SKILL_ELO);
    expect(map.get('cat-guitar')?.rating).toBe(400);
  });

  it('leaderboard reports 400 for an unrated viewer when other players are rated', async () => {
    const { admin } = createFakeAdmin({
      skill_catalogue: () => ({ data: CATALOGUE, error: null }),
      skill_ratings: () => ({
        data: [{ user_id: 'other-1', rating: 1016, proofs_count: 1, last_delta: 16 }],
        error: null,
      }),
      profiles: () => ({ data: [{ id: 'other-1', display_name: 'Riya' }], error: null }),
    });
    const board = await getGlobalLeaderboard(admin, 'user-1', '  guitar  ', 50);
    expect(board.myRating).toBe(400);
    expect(board.myRank).toBeNull();
    expect(board.myDelta).toBeNull();
    expect(board.totalPlayers).toBe(1);
    expect(board.entries).toEqual([
      { rank: 1, displayName: 'Riya', rating: 1016, delta: 16, proofsRated: 1, isMe: false },
    ]);
  });

  it('rates a first proof from 400 through the ledger RPC', async () => {
    const { admin, rpcCalls } = createFakeAdmin({
      proofs: () => ({
        data: {
          id: 'proof-1',
          checkin_id: 'checkin-1',
          user_id: 'user-1',
          status: 'scored',
          is_bonus: false,
          performance_score: 10,
        },
        error: null,
      }),
      skill_rating_changes: () => ({ data: null, error: null }),
      checkins: () => ({ data: { skill_id: 'skill-1' }, error: null }),
      skills: () => ({ data: { id: 'skill-1', name: 'Guitar', catalogue_id: 'cat-guitar' }, error: null }),
      skill_catalogue: () => ({ data: CATALOGUE, error: null }),
      skill_ratings: () => ({ data: null, error: null }),
    });
    const result = await applyProofRating(admin, 'proof-1');
    expect(result).toMatchObject({
      applied: true,
      reason: 'applied',
      catalogueId: 'cat-guitar',
      ratingBefore: 400,
      ratingAfter: 431.02,
      delta: 31.02,
      proofsCount: 1,
    });
    expect(rpcCalls).toEqual([
      {
        fn: 'record_skill_rating_change',
        args: {
          p_proof_id: 'proof-1',
          p_user_id: 'user-1',
          p_catalogue_id: 'cat-guitar',
          p_rating_before: 400,
          p_rating_after: 431.02,
          p_delta: 31.02,
          p_expected: 0.0307,
          p_performance: 1,
          p_k_factor: 32,
        },
      },
    ]);
  });

  it('continues from an existing rating without resetting it to 400', async () => {
    const existing = calculateEloChange(1020.23, 10);
    const { admin, rpcCalls } = createFakeAdmin({
      proofs: () => ({
        data: {
          id: 'proof-2',
          checkin_id: 'checkin-2',
          user_id: 'riya',
          status: 'scored',
          is_bonus: false,
          performance_score: 10,
        },
        error: null,
      }),
      skill_rating_changes: () => ({ data: null, error: null }),
      checkins: () => ({ data: { skill_id: 'skill-1' }, error: null }),
      skills: () => ({ data: { id: 'skill-1', name: 'Guitar', catalogue_id: 'cat-guitar' }, error: null }),
      skill_catalogue: () => ({ data: CATALOGUE, error: null }),
      skill_ratings: () => ({ data: { rating: 1020.23, proofs_count: 5 }, error: null }),
    });
    const result = await applyProofRating(admin, 'proof-2');
    expect(result.ratingBefore).toBe(1020.23);
    expect(result.ratingAfter).toBe(existing.ratingAfter);
    expect(rpcCalls[0]?.args.p_rating_before).toBe(1020.23);
    expect(rpcCalls[0]?.args.p_rating_after).toBe(existing.ratingAfter);
  });
});
