// Public Proof Card reader: snapshot row only, no joins to proofs/profiles/audio.
// Server-only; returns null for unknown/invalid ids so /share/[cardId] can 404.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { EventType, ProofGrid, ShareCardData, UncertainFlags } from '@/lib/contracts';
import { CHECK_KEYS } from '@/lib/contracts';
import { createAdminClient } from '@/lib/supabase/admin';
import { asRecord, numeric, toTier } from '@/lib/services/readModel';

export const SHARE_CARD_ID_PATTERN = /^[A-Za-z0-9_-]{12,32}$/;

export interface ShareCardRow {
  id: string;
  proof_id: string;
  user_id: string;
  issue_no: number;
  proof_date: string;
  event_type: EventType;
  proof_score: number | string;
  capped: boolean;
  is_rescue: boolean;
  is_baseline: boolean;
  grid_json: unknown;
  uncertain_json: unknown;
  streak: number;
  card_quote: string;
  sharer_name: string;
  skill_name: string | null;
  beat_k: number | null;
  beat_of: number | null;
  created_at: string;
}

export const SHARE_CARD_COLUMNS =
  'id, proof_id, user_id, issue_no, proof_date, event_type, proof_score, capped, is_rescue, is_baseline, grid_json, uncertain_json, streak, card_quote, sharer_name, skill_name, beat_k, beat_of, created_at';

export function mapUncertainJson(value: unknown): UncertainFlags | null {
  const record = asRecord(value);
  if (!record) return null;
  const flags: UncertainFlags = {};
  for (const key of CHECK_KEYS) if (record[key] === true) flags[key] = true;
  return Object.keys(flags).length > 0 ? flags : null;
}

export function mapShareCardGrid(gridJson: unknown): ProofGrid {
  const grid = asRecord(gridJson);
  return {
    showUp: toTier(grid?.showUp),
    evidence: toTier(grid?.evidence),
    explain: toTier(grid?.explain),
    struggle: toTier(grid?.struggle),
    growth: toTier(grid?.growth),
  };
}

/** Snapshot row → public ShareCardData (never includes user/proof ids or contact data). */
export function mapShareCardRow(row: ShareCardRow): ShareCardData {
  const score = numeric(row.proof_score) ?? 0;
  const beatK = row.beat_k === null || row.beat_k === undefined ? null : Number(row.beat_k);
  const beatOf = row.beat_of === null || row.beat_of === undefined ? null : Number(row.beat_of);
  return {
    cardId: row.id,
    issueNo: Number(row.issue_no),
    proofDate: row.proof_date,
    event: row.event_type,
    proofScore: score,
    capped: row.capped === true,
    isRescue: row.is_rescue === true,
    grid: mapShareCardGrid(row.grid_json),
    uncertain: mapUncertainJson(row.uncertain_json),
    streak: Number(row.streak),
    quote: row.card_quote,
    sharerName: row.sharer_name,
    skillName: row.skill_name ?? null,
    beat: beatK !== null && beatOf !== null ? { k: beatK, of: beatOf } : null,
    practicePhotoUrl: null,
    createdAt: row.created_at,
  };
}

/** Read one card snapshot for the public landing. Never throws for not-found/invalid. */
export async function getPublicShareCard(
  cardId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ShareCardData | null> {
  if (typeof cardId !== 'string' || !SHARE_CARD_ID_PATTERN.test(cardId)) return null;
  const { data, error } = await admin
    .from('share_cards')
    .select(SHARE_CARD_COLUMNS)
    .eq('id', cardId)
    .maybeSingle();
  if (error) {
    console.error('[publicCard] lookup failed', { code: error.code });
    return null;
  }
  if (!data) return null;
  return mapShareCardRow(data as ShareCardRow);
}
