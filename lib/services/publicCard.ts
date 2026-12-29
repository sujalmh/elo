// Public Proof Card reader: snapshot row only, no joins to proofs/profiles/audio.
// Server-only; returns null for unknown/invalid ids so /share/[cardId] can 404.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { EventType, ProofGrid, ShareCardData, SharedReadingContext, UncertainFlags } from '@/lib/contracts';
import { CHECK_KEYS } from '@/lib/contracts';
import { createAdminClient } from '@/lib/supabase/admin';
import { asRecord, numeric, toTier } from '@/lib/services/readModel';
import { signPracticePhoto } from '@/lib/services/photos';
import { loadShareWeekForProof } from '@/lib/services/shareWeek';
import { loadEloCardSummary } from '@/lib/services/eloWeek';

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
  reading_json?: unknown;
  created_at: string;
}

export const SHARE_CARD_COLUMNS =
  'id, proof_id, user_id, issue_no, proof_date, event_type, proof_score, capped, is_rescue, is_baseline, grid_json, uncertain_json, streak, card_quote, sharer_name, skill_name, beat_k, beat_of, reading_json, created_at';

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

/** Parse the optional reading snapshot; privacy is enforced by the caller before mapping. */
export function mapSharedReadingJson(value: unknown): SharedReadingContext | null {
  const record = asRecord(value);
  if (!record) return null;
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  if (!title) return null;
  const authors = Array.isArray(record.authors)
    ? record.authors.filter((a): a is string => typeof a === 'string' && a.trim() !== '')
    : [];
  const rawPct = record.progressPct;
  const progressPct =
    typeof rawPct === 'number' && Number.isFinite(rawPct)
      ? Math.max(0, Math.min(100, Math.round(rawPct)))
      : null;
  return { title, authors, progressPct };
}

/**
 * Snapshot row → public ShareCardData (never includes user/proof ids or contact data).
 * Reading context is included ONLY when the caller confirmed `shareReadingPublic === true`
 * and the snapshot has a reading context; otherwise the key is omitted entirely.
 */
export function mapShareCardRow(
  row: ShareCardRow,
  practicePhotoUrl: string | null = null,
  includeReading = true,
): ShareCardData {
  const score = numeric(row.proof_score) ?? 0;
  const beatK = row.beat_k === null || row.beat_k === undefined ? null : Number(row.beat_k);
  const beatOf = row.beat_of === null || row.beat_of === undefined ? null : Number(row.beat_of);
  const reading = includeReading ? mapSharedReadingJson(row.reading_json) : null;
  const mapped: ShareCardData = {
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
    practicePhotoUrl,
    createdAt: row.created_at,
  };
  if (reading) mapped.reading = reading;
  return mapped;
}

/**
 * Resolve the optional practice photo attached to the card's proof check-in. The photo lives in
 * the private `practice-photos` bucket, so the public card only gets a short-lived signed URL.
 */
async function practicePhotoUrlForProof(
  proofId: string,
  admin: SupabaseClient,
): Promise<string | null> {
  try {
    const { data: proofRow, error: proofError } = await admin
      .from('proofs')
      .select('checkin_id')
      .eq('id', proofId)
      .maybeSingle();
    if (proofError || !proofRow) return null;
    const checkinId = (proofRow as { checkin_id?: string | null }).checkin_id;
    if (!checkinId) return null;
    const { data: checkinRow, error: checkinError } = await admin
      .from('checkins')
      .select('photo_path')
      .eq('id', checkinId)
      .maybeSingle();
    if (checkinError || !checkinRow) return null;
    const photoPath = (checkinRow as { photo_path?: string | null }).photo_path ?? null;
    return await signPracticePhoto(admin, photoPath);
  } catch {
    return null;
  }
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
  const row = data as ShareCardRow;
  const practicePhotoUrl = await practicePhotoUrlForProof(row.proof_id, admin);
  // Current privacy gate: reading context is shown ONLY while the author still opts in.
  let includeReading = false;
  const { data: privacy, error: privacyError } = await admin
    .from('profiles')
    .select('share_reading_public')
    .eq('id', row.user_id)
    .maybeSingle();
  if (!privacyError) {
    includeReading = (privacy as { share_reading_public?: boolean } | null)?.share_reading_public === true;
  }
  const mapped = mapShareCardRow(row, practicePhotoUrl, includeReading);
  const week = await loadShareWeekForProof(admin, {
    userId: row.user_id,
    proofId: row.proof_id,
    proofDate: row.proof_date,
  });
  if (week && week.length === 7) mapped.week = week;
  const elo = await loadEloCardSummary(admin, {
    userId: row.user_id,
    proofId: row.proof_id,
    proofDate: row.proof_date,
  });
  if (elo && elo.week.length === 7) mapped.elo = elo;
  return mapped;
}
