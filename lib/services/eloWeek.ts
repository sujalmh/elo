// Daily Elo strip: signed rating changes for the calendar week (Mon to Sun).
// Pure week maths plus a small service that reads the existing skill_rating_changes ledger.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { EloCardSummary, EloWeekDay, EloWeekState } from '@/lib/contracts';
import { normalizeSkillName } from '@/lib/domain/skillCatalogue';
import { lookupCatalogueByName } from '@/lib/services/skillCatalogue';
import { weekRangeForProofDate } from '@/lib/services/shareWeek';

const DAY_MS = 24 * 60 * 60 * 1000;

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export interface BuildEloWeekOptions {
  /** When true, today with no rated proof is state 'today' (Today skill cards). */
  markToday?: boolean;
}

/**
 * Builds the seven Mon..Sun Elo cells for the week containing `referenceDate`.
 * A rated proof day carries its summed ledger delta (positive or negative); days with
 * no rated proof are missed (scheduled), rest (unscheduled), today or upcoming.
 */
export function buildEloWeek(
  referenceDate: string,
  daysOfWeek: boolean[] | null | undefined,
  deltasByDate: Record<string, number> | Map<string, number>,
  options: BuildEloWeekOptions = {},
): EloWeekDay[] | null {
  const range = weekRangeForProofDate(referenceDate);
  if (!range) return null;
  if (!Array.isArray(daysOfWeek) || daysOfWeek.length !== 7) return null;
  const mondayMs = range.proofMs - ((new Date(range.proofMs).getUTCDay() + 6) % 7) * DAY_MS;
  const readDelta = (date: string): number | null => {
    const raw = deltasByDate instanceof Map ? deltasByDate.get(date) : deltasByDate[date];
    if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
    return raw;
  };

  const cells: EloWeekDay[] = [];
  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    const dateMs = mondayMs + dayIndex * DAY_MS;
    const date = isoDate(dateMs);
    const weekday = new Date(dateMs).getUTCDay();
    const scheduled = daysOfWeek[weekday] === true;
    const delta = readDelta(date);
    const today = dateMs === range.proofMs;
    let state: EloWeekState;
    if (delta !== null) state = 'rated';
    else if (today) state = options.markToday ? 'today' : 'flat';
    else if (dateMs > range.proofMs) state = scheduled ? 'upcoming' : 'rest';
    else state = scheduled ? 'missed' : 'rest';
    cells.push({
      dayIndex,
      state,
      delta: state === 'rated' ? delta : null,
      ...(today ? { today: true } : {}),
    });
  }
  return cells;
}

export interface ProofEloRow {
  proofId: string;
  delta: number;
  catalogueId: string | null;
  ratingAfter: number;
}

interface LedgerRow {
  proof_id?: string | null;
  delta?: number | string | null;
  catalogue_id?: string | null;
  rating_after?: number | string | null;
}

/** Read ledger deltas keyed by proof id for a set of proofs. */
export async function loadProofEloRows(
  admin: SupabaseClient,
  userId: string,
  proofIds: readonly string[],
): Promise<Map<string, ProofEloRow>> {
  const out = new Map<string, ProofEloRow>();
  const unique = [...new Set(proofIds.filter((id) => typeof id === 'string' && id.length > 0))];
  if (unique.length === 0) return out;
  try {
    const { data, error } = await admin
      .from('skill_rating_changes')
      .select('proof_id, delta, catalogue_id, rating_after')
      .eq('user_id', userId)
      .in('proof_id', unique);
    if (error) {
      console.error('[eloWeek] ledger read failed', { code: error.code });
      return out;
    }
    for (const raw of (data ?? []) as LedgerRow[]) {
      const proofId = typeof raw.proof_id === 'string' ? raw.proof_id : '';
      const delta = Number(raw.delta);
      const ratingAfter = Number(raw.rating_after);
      if (!proofId || !Number.isFinite(delta) || !Number.isFinite(ratingAfter)) continue;
      out.set(proofId, {
        proofId,
        delta,
        catalogueId: typeof raw.catalogue_id === 'string' ? raw.catalogue_id : null,
        ratingAfter,
      });
    }
  } catch (error) {
    console.error('[eloWeek] ledger read threw', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
  return out;
}

export interface LoadEloCardInput {
  userId: string;
  proofId: string;
  proofDate: string;
}

interface ProofForElo {
  checkin_id?: string | null;
  proof_date?: string | null;
  status?: string | null;
  is_bonus?: boolean | null;
}

/**
 * Build the Elo footer summary for a Proof Card: the rating at that proof,
 * that proof's delta and the Mon to Sun deltas around it.
 * Returns null when the skill has no catalogue link or no plan (caller keeps old strip).
 */
export async function loadEloCardSummary(
  admin: SupabaseClient,
  input: LoadEloCardInput,
): Promise<EloCardSummary | null> {
  const range = weekRangeForProofDate(input.proofDate);
  if (!range) return null;
  try {
    const { data: proofData } = await admin
      .from('proofs')
      .select('checkin_id')
      .eq('id', input.proofId)
      .eq('user_id', input.userId)
      .maybeSingle();
    const checkinId = (proofData as { checkin_id?: string | null } | null)?.checkin_id ?? null;
    if (!checkinId) return null;

    const { data: checkinData } = await admin
      .from('checkins')
      .select('skill_id')
      .eq('id', checkinId)
      .maybeSingle();
    const skillId = (checkinData as { skill_id?: string | null } | null)?.skill_id ?? null;
    if (!skillId) return null;

    const { data: skillData } = await admin
      .from('skills')
      .select('name, catalogue_id')
      .eq('id', skillId)
      .maybeSingle();
    const skillRow = skillData as { name?: string | null; catalogue_id?: string | null } | null;
    let catalogueId = skillRow?.catalogue_id ?? null;
    if (!catalogueId && skillRow?.name) {
      const normalized = normalizeSkillName(skillRow.name);
      if (normalized) {
        const catalogue = await lookupCatalogueByName(admin, normalized);
        catalogueId = catalogue?.id ?? null;
      }
    }
    if (!catalogueId) return null;

    const { data: planData } = await admin
      .from('habit_plans')
      .select('days_of_week')
      .eq('skill_id', skillId)
      .maybeSingle();
    const rawDays = (planData as { days_of_week?: unknown } | null)?.days_of_week;
    const daysOfWeek = Array.isArray(rawDays) ? rawDays.map(Boolean) : null;
    if (!daysOfWeek) return null;

    const { data: weekProofData } = await admin
      .from('proofs')
      .select('id, proof_date, status, is_bonus')
      .eq('user_id', input.userId)
      .gte('proof_date', range.start)
      .lte('proof_date', input.proofDate);
    const ratedProofs = ((weekProofData ?? []) as Array<{
      id?: string | null;
      proof_date?: string | null;
      status?: string | null;
      is_bonus?: boolean | null;
    }>).filter(
      (row) =>
        typeof row.id === 'string' &&
        typeof row.proof_date === 'string' &&
        row.status === 'scored' &&
        row.is_bonus !== true,
    );
    const dateByProof = new Map(ratedProofs.map((row) => [row.id as string, row.proof_date as string]));
    const ledger = await loadProofEloRows(
      admin,
      input.userId,
      ratedProofs.map((row) => row.id as string),
    );
    const deltasByDate: Record<string, number> = {};
    for (const row of ledger.values()) {
      if (row.catalogueId !== catalogueId) continue;
      const date = dateByProof.get(row.proofId);
      if (!date) continue;
      deltasByDate[date] = (deltasByDate[date] ?? 0) + row.delta;
    }

    const own = ledger.get(input.proofId);
    const ownForSkill = own && own.catalogueId === catalogueId ? own : null;
    let rating = ownForSkill?.ratingAfter ?? null;
    let todayDelta: number | null = ownForSkill ? ownForSkill.delta : null;
    if (rating === null) {
      const { data: ratingData } = await admin
        .from('skill_ratings')
        .select('rating')
        .eq('user_id', input.userId)
        .eq('catalogue_id', catalogueId)
        .maybeSingle();
      const rawRating = (ratingData as { rating?: number | string | null } | null)?.rating;
      const parsed = Number(rawRating);
      if (Number.isFinite(parsed)) rating = parsed;
    }
    if (rating === null) return null;
    if (todayDelta === null && typeof deltasByDate[input.proofDate] === 'number') {
      todayDelta = deltasByDate[input.proofDate];
    }

    const week = buildEloWeek(input.proofDate, daysOfWeek, deltasByDate);
    if (!week) return null;
    return { rating, todayDelta, week };
  } catch (error) {
    console.error('[eloWeek] card summary failed', {
      code: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
}
