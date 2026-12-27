// Server-only Elo-style skill rating service + global skill leaderboard.
// Ratings are driven by the idempotent ledger RPC (`record_skill_rating_change`, migration 0005)
// and the pure formula in `lib/scoring/skillElo.ts`. No stored aggregates elsewhere.

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  GlobalLeaderboardEntry,
  GlobalLeaderboardResponse,
  SkillElo,
} from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { normalizeSkillName } from '@/lib/domain/skillCatalogue';
import {
  ELO_START_RATING,
  calculateEloChange,
  isRatedProof,
} from '@/lib/scoring/skillElo';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  ensureSkillCatalogueForSkill,
  lookupCatalogueByName,
  type CatalogueRow,
} from '@/lib/services/skillCatalogue';

export const UNRATED_SKILL_ELO: SkillElo = {
  rating: ELO_START_RATING,
  rank: null,
  delta: null,
  proofsRated: 0,
};

export type ProofRatingReason =
  | 'applied'
  | 'already_rated'
  | 'not_rated'
  | 'not_found'
  | 'conflict';

export interface ApplyProofRatingResult {
  applied: boolean;
  reason: ProofRatingReason;
  catalogueId?: string;
  ratingBefore?: number;
  ratingAfter?: number;
  delta?: number;
  proofsCount?: number;
}

interface ProofForRating {
  id: string;
  checkin_id: string;
  user_id: string;
  status: string;
  is_bonus: boolean | null;
  performance_score: number | string | null;
}

interface RatingOrderRow {
  catalogue_id: string;
  user_id: string;
  rating: number | string;
  proofs_count: number;
  last_delta: number | string;
}

const RATING_MAX_ATTEMPTS = 5;

function internalDb(message = 'We could not update the skill rating right now. Please try again.'): AppError {
  return new AppError('internal_error', message, { retryable: true });
}

function isRatingConflict(error: { message?: string } | null): boolean {
  return Boolean(error?.message && error.message.includes('rating_conflict'));
}

/**
 * Apply one scored, non-Bonus proof to its skill's Elo rating (idempotent per proof_id).
 * Resolves/creates the catalogue row for the proof's check-in skill. Vouched proofs call
 * this after becoming `scored`; backfill replays existing scored proofs chronologically.
 */
export async function applyProofRating(
  admin: SupabaseClient,
  proofId: string,
): Promise<ApplyProofRatingResult> {
  const { data: proofData, error: proofError } = await admin
    .from('proofs')
    .select('id, checkin_id, user_id, status, is_bonus, performance_score')
    .eq('id', proofId)
    .maybeSingle();
  if (proofError) {
    console.error('[skillRatings] proof read failed', { code: proofError.code });
    throw internalDb();
  }
  const proof = (proofData as ProofForRating | null) ?? null;
  if (!proof) return { applied: false, reason: 'not_found' };
  if (!isRatedProof(proof) || proof.performance_score === null) {
    return { applied: false, reason: 'not_rated' };
  }

  // Fast idempotency check before touching catalogue/skill rows.
  const { data: existingChange, error: changeReadError } = await admin
    .from('skill_rating_changes')
    .select('catalogue_id, rating_after, delta')
    .eq('proof_id', proof.id)
    .maybeSingle();
  if (changeReadError) {
    console.error('[skillRatings] ledger read failed', { code: changeReadError.code });
    throw internalDb();
  }
  if (existingChange) {
    const row = existingChange as { catalogue_id: string; rating_after: number | string; delta: number | string };
    return {
      applied: false,
      reason: 'already_rated',
      catalogueId: row.catalogue_id,
      ratingAfter: Number(row.rating_after),
      delta: Number(row.delta),
    };
  }

  // Proof skill = the check-in's skill (multi-skill).
  const { data: checkinData, error: checkinError } = await admin
    .from('checkins')
    .select('skill_id')
    .eq('id', proof.checkin_id)
    .maybeSingle();
  if (checkinError) {
    console.error('[skillRatings] checkin read failed', { code: checkinError.code });
    throw internalDb();
  }
  const skillId = (checkinData as { skill_id?: string } | null)?.skill_id;
  if (!skillId) {
    console.error('[skillRatings] proof check-in skill missing', { proofId: proof.id });
    throw internalDb();
  }
  const { data: skillData, error: skillError } = await admin
    .from('skills')
    .select('id, name, catalogue_id')
    .eq('id', skillId)
    .maybeSingle();
  if (skillError) {
    console.error('[skillRatings] skill read failed', { code: skillError.code });
    throw internalDb();
  }
  const skill = (skillData as { id: string; name: string; catalogue_id: string | null } | null) ?? null;
  if (!skill) {
    console.error('[skillRatings] skill missing for rating', { proofId: proof.id });
    throw internalDb();
  }
  const catalogue: CatalogueRow = await ensureSkillCatalogueForSkill(admin, skill, proof.user_id);
  const score = Number(proof.performance_score);

  for (let attempt = 0; attempt < RATING_MAX_ATTEMPTS; attempt += 1) {
    const { data: ratingData, error: ratingReadError } = await admin
      .from('skill_ratings')
      .select('rating, proofs_count')
      .eq('user_id', proof.user_id)
      .eq('catalogue_id', catalogue.id)
      .maybeSingle();
    if (ratingReadError) {
      console.error('[skillRatings] rating read failed', { code: ratingReadError.code });
      throw internalDb();
    }
    const current = (ratingData as { rating: number | string; proofs_count: number } | null) ?? null;
    const ratingBefore = current ? Number(current.rating) : ELO_START_RATING;
    const change = calculateEloChange(ratingBefore, score);

    const { data: rpcData, error: rpcError } = await admin.rpc('record_skill_rating_change', {
      p_proof_id: proof.id,
      p_user_id: proof.user_id,
      p_catalogue_id: catalogue.id,
      p_rating_before: change.ratingBefore,
      p_rating_after: change.ratingAfter,
      p_delta: change.delta,
      p_expected: change.expected,
      p_performance: change.performance,
      p_k_factor: change.kFactor,
    });
    if (rpcError) {
      if (isRatingConflict(rpcError)) continue;
      console.error('[skillRatings] rating RPC failed', { code: rpcError.code });
      throw internalDb();
    }
    const row = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as
      | { applied?: boolean; rating_after?: number | string; proofs_count?: number }
      | null;
    if (!row) {
      console.error('[skillRatings] rating RPC returned empty');
      throw internalDb();
    }
    const applied = row.applied === true;
    return {
      applied,
      reason: applied ? 'applied' : 'already_rated',
      catalogueId: catalogue.id,
      ratingBefore: change.ratingBefore,
      ratingAfter: Number(row.rating_after ?? change.ratingAfter),
      delta: change.delta,
      proofsCount: Number(row.proofs_count ?? 1),
    };
  }

  console.error('[skillRatings] rating conflict retries exhausted', { proofId: proof.id });
  return { applied: false, reason: 'conflict', catalogueId: catalogue.id };
}

/**
 * Best-effort hook for scoring paths: never fails the proof write; logs code only.
 * Missing ratings are idempotently repaired by `scripts/backfill-skill-elo.ts`.
 */
export async function applyProofRatingSafely(
  admin: SupabaseClient,
  proofId: string,
  scope: 'proofs' | 'witness' = 'proofs',
): Promise<ApplyProofRatingResult | null> {
  try {
    const result = await applyProofRating(admin, proofId);
    if (result.reason === 'not_rated' || result.reason === 'not_found') return result;
    return result;
  } catch (error) {
    console.error(`[${scope}] skill rating update failed`, {
      proofId,
      code: error instanceof AppError ? error.code : error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}

function buildEloMap(
  catalogueIds: readonly string[],
  rows: readonly RatingOrderRow[],
  userId: string,
): Map<string, SkillElo> {
  const out = new Map<string, SkillElo>();
  const byCatalogue = new Map<string, RatingOrderRow[]>();
  for (const row of rows) {
    const list = byCatalogue.get(row.catalogue_id) ?? [];
    list.push(row);
    byCatalogue.set(row.catalogue_id, list);
  }
  for (const catalogueId of catalogueIds) {
    const players = (byCatalogue.get(catalogueId) ?? []).slice().sort((a, b) => {
      const ratingDiff = Number(b.rating) - Number(a.rating);
      if (ratingDiff !== 0) return ratingDiff;
      const proofsDiff = Number(b.proofs_count) - Number(a.proofs_count);
      if (proofsDiff !== 0) return proofsDiff;
      return a.user_id < b.user_id ? -1 : a.user_id > b.user_id ? 1 : 0;
    });
    const index = players.findIndex((row) => row.user_id === userId);
    if (index < 0) {
      out.set(catalogueId, { ...UNRATED_SKILL_ELO });
      continue;
    }
    const mine = players[index];
    out.set(catalogueId, {
      rating: Number(mine.rating),
      rank: index + 1,
      delta: Number(mine.last_delta),
      proofsRated: Number(mine.proofs_count),
    });
  }
  return out;
}

/**
 * Compute Elo {rating, rank, delta, proofsRated} for a user's skills.
 * Unrated skills → {rating: 400, rank: null, delta: null, proofsRated: 0}.
 */
export async function getSkillElosForCatalogueIds(
  admin: SupabaseClient,
  userId: string,
  catalogueIds: readonly (string | null | undefined)[],
): Promise<Map<string, SkillElo>> {
  const unique = [...new Set(catalogueIds.filter((id): id is string => typeof id === 'string' && id.length > 0))];
  const out = new Map<string, SkillElo>();
  for (const id of unique) out.set(id, { ...UNRATED_SKILL_ELO });
  if (unique.length === 0) return out;

  const { data, error } = await admin
    .from('skill_ratings')
    .select('catalogue_id, user_id, rating, proofs_count, last_delta')
    .in('catalogue_id', unique);
  if (error) {
    console.error('[skillRatings] elo read failed', { code: error.code });
    return out;
  }
  return buildEloMap(unique, (data ?? []) as RatingOrderRow[], userId);
}

/** Elo for one shelf skill (ensures its catalogue link exists when missing). */
export async function getSkillEloForSkill(
  admin: SupabaseClient,
  userId: string,
  skill: { id: string; name: string; catalogue_id?: string | null },
): Promise<SkillElo> {
  try {
    let catalogueId = skill.catalogue_id;
    if (catalogueId === undefined) {
      const { data: row, error } = await admin
        .from('skills')
        .select('catalogue_id')
        .eq('id', skill.id)
        .maybeSingle();
      if (error) {
        console.error('[skillRatings] skill catalogue read failed', { code: error.code });
        return { ...UNRATED_SKILL_ELO };
      }
      catalogueId = (row as { catalogue_id?: string | null } | null)?.catalogue_id ?? null;
    }
    const catalogue = await ensureSkillCatalogueForSkill(
      admin,
      { id: skill.id, name: skill.name, catalogue_id: catalogueId },
      userId,
    );
    const map = await getSkillElosForCatalogueIds(admin, userId, [catalogue.id]);
    return map.get(catalogue.id) ?? { ...UNRATED_SKILL_ELO };
  } catch (error) {
    console.error('[skillRatings] skill elo failed', {
      code: error instanceof AppError ? error.code : error instanceof Error ? error.name : 'unknown',
    });
    return { ...UNRATED_SKILL_ELO };
  }
}

export interface LedgerLeaderboardRow {
  catalogue_id: string;
  user_id: string;
  rating: number;
  proofs_count: number;
  last_delta: number;
}

/**
 * Global skill leaderboard for GET /api/leaderboard?skill=&limit=.
 * Unknown skills return 200 with zero players and the caller unrated (no catalogue row created).
 * No user ids or emails are returned; caller outside the top limit is appended.
 */
export async function getGlobalLeaderboard(
  admin: SupabaseClient,
  viewerId: string,
  rawSkill: string,
  limit: number,
): Promise<GlobalLeaderboardResponse> {
  const normalizedQuery = normalizeSkillName(rawSkill);
  if (!normalizedQuery) {
    throw AppError.validation('Choose a skill to view its leaderboard.');
  }
  const catalogue = await lookupCatalogueByName(admin, normalizedQuery);
  if (!catalogue) {
    return {
      skillName: normalizedQuery.slice(0, 60),
      totalPlayers: 0,
      myRank: null,
      myRating: null,
      myDelta: null,
      entries: [],
    };
  }

  const { data, error } = await admin
    .from('skill_ratings')
    .select('user_id, rating, proofs_count, last_delta')
    .eq('catalogue_id', catalogue.id)
    .order('rating', { ascending: false })
    .order('proofs_count', { ascending: false })
    .order('user_id', { ascending: true });
  if (error) {
    console.error('[skillRatings] leaderboard read failed', { code: error.code });
    throw internalDb('We could not load the leaderboard right now. Please try again.');
  }
  const rows = ((data ?? []) as Array<{
    user_id: string;
    rating: number | string;
    proofs_count: number;
    last_delta: number | string;
  }>).map((row) => ({
    user_id: row.user_id,
    rating: Number(row.rating),
    proofs_count: Number(row.proofs_count),
    last_delta: Number(row.last_delta),
  }));
  const totalPlayers = rows.length;
  const myIndex = rows.findIndex((row) => row.user_id === viewerId);
  const mine = myIndex >= 0 ? rows[myIndex] : null;
  const top = rows.slice(0, limit);
  const includeMine = Boolean(mine) && myIndex >= limit;

  const ids = top.map((row) => row.user_id);
  if (mine) ids.push(mine.user_id);
  let nameById = new Map<string, string>();
  if (ids.length > 0) {
    const { data: profilesData, error: profileError } = await admin
      .from('profiles')
      .select('id, display_name')
      .in('id', ids);
    if (profileError) {
      console.error('[skillRatings] leaderboard profiles read failed', { code: profileError.code });
    } else {
      nameById = new Map(
        ((profilesData ?? []) as Array<{ id: string; display_name: string }>).map((row) => [
          row.id,
          row.display_name.trim() || 'Learner',
        ]),
      );
    }
  }

  const entries: GlobalLeaderboardEntry[] = top.map((row, index) => ({
    rank: index + 1,
    displayName: nameById.get(row.user_id) ?? 'Learner',
    rating: row.rating,
    delta: row.last_delta,
    proofsRated: row.proofs_count,
    isMe: row.user_id === viewerId,
  }));
  if (includeMine && mine) {
    entries.push({
      rank: myIndex + 1,
      displayName: nameById.get(mine.user_id) ?? 'Learner',
      rating: mine.rating,
      delta: mine.last_delta,
      proofsRated: mine.proofs_count,
      isMe: true,
    });
  }

  return {
    skillName: catalogue.name,
    totalPlayers,
    myRank: mine ? myIndex + 1 : null,
    myRating: mine ? mine.rating : ELO_START_RATING,
    myDelta: mine ? mine.last_delta : null,
    entries,
  };
}

export { isRatedProof };
