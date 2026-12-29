// Share Card week strip: Monday to Sunday statuses for the Proof Day's week.
// Pure date math so the same week renders on receipts and public cards.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ShareCardWeekDay, ShareCardWeekState } from '@/lib/contracts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Parses YYYY-MM-DD to UTC midnight (null when malformed). */
export function parseProofDateMs(value: string | null | undefined): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((value ?? '').trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const ms = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(ms)) return null;
  const check = new Date(ms);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Monday and Sunday (YYYY-MM-DD) of the calendar week containing `proofDate`. */
export function weekRangeForProofDate(
  proofDate: string,
): { start: string; end: string; proofMs: number } | null {
  const proofMs = parseProofDateMs(proofDate);
  if (proofMs === null) return null;
  const daysSinceMonday = (new Date(proofMs).getUTCDay() + 6) % 7;
  const mondayMs = proofMs - daysSinceMonday * DAY_MS;
  return {
    start: isoDate(mondayMs),
    end: isoDate(mondayMs + 6 * DAY_MS),
    proofMs,
  };
}

/**
 * Builds seven Mon..Sun cells for the week of `proofDate`.
 * - practised: practice minutes logged that day, or the Proof Day itself
 * - missed: scheduled day before the Proof Day with no practice
 * - rest: unscheduled day before the Proof Day with no practice
 * - upcoming: day after the Proof Day
 */
export function buildShareWeek(
  proofDate: string,
  daysOfWeek: boolean[],
  minutesByDate: Record<string, number> | Map<string, number>,
): ShareCardWeekDay[] | null {
  const range = weekRangeForProofDate(proofDate);
  if (!range) return null;
  if (!Array.isArray(daysOfWeek) || daysOfWeek.length !== 7) return null;
  const mondayMs = range.proofMs - ((new Date(range.proofMs).getUTCDay() + 6) % 7) * DAY_MS;
  const readMinutes = (date: string): number => {
    const raw =
      minutesByDate instanceof Map ? minutesByDate.get(date) : minutesByDate[date];
    const n = Number(raw ?? 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  const cells: ShareCardWeekDay[] = [];
  for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
    const dateMs = mondayMs + dayIndex * DAY_MS;
    const date = isoDate(dateMs);
    const weekday = new Date(dateMs).getUTCDay();
    const scheduled = daysOfWeek[weekday] === true;
    const minutes = readMinutes(date);
    let state: ShareCardWeekState;
    if (dateMs > range.proofMs) state = 'upcoming';
    else if (dateMs === range.proofMs || minutes > 0) state = 'practised';
    else state = scheduled ? 'missed' : 'rest';
    cells.push({ dayIndex, state });
  }
  return cells;
}

export interface LoadShareWeekInput {
  userId: string;
  skillId: string | null | undefined;
  proofDate: string;
  daysOfWeek: boolean[] | null | undefined;
}

/** Reads this skill's practice minutes for the Proof Day's week and builds the strip. */
export async function loadShareWeek(
  admin: SupabaseClient,
  input: LoadShareWeekInput,
): Promise<ShareCardWeekDay[] | null> {
  const range = weekRangeForProofDate(input.proofDate);
  if (!range) return null;
  if (!input.skillId || !Array.isArray(input.daysOfWeek) || input.daysOfWeek.length !== 7) {
    return null;
  }
  const { data, error } = await admin
    .from('checkins')
    .select('proof_date, logged_minutes')
    .eq('user_id', input.userId)
    .eq('skill_id', input.skillId)
    .gte('proof_date', range.start)
    .lte('proof_date', range.end);
  if (error) {
    console.error('[shareWeek] checkins read failed', { code: error.code });
    return null;
  }
  const minutesByDate: Record<string, number> = {};
  for (const row of (data ?? []) as Array<{ proof_date?: string; logged_minutes?: number | string | null }>) {
    if (typeof row.proof_date === 'string') {
      const minutes = Number(row.logged_minutes ?? 0);
      minutesByDate[row.proof_date] = Number.isFinite(minutes) && minutes > 0 ? minutes : 0;
    }
  }
  return buildShareWeek(input.proofDate, input.daysOfWeek, minutesByDate);
}

/** Resolves skill + plan for an existing proof and builds its week strip. */
export async function loadShareWeekForProof(
  admin: SupabaseClient,
  input: { userId: string; proofId: string; proofDate: string },
): Promise<ShareCardWeekDay[] | null> {
  try {
    const { data: proofRow, error: proofError } = await admin
      .from('proofs')
      .select('checkin_id')
      .eq('id', input.proofId)
      .maybeSingle();
    if (proofError || !proofRow) return null;
    const checkinId = (proofRow as { checkin_id?: string | null }).checkin_id;
    if (!checkinId) return null;
    const { data: checkinRow, error: checkinError } = await admin
      .from('checkins')
      .select('skill_id')
      .eq('id', checkinId)
      .maybeSingle();
    if (checkinError || !checkinRow) return null;
    const skillId = (checkinRow as { skill_id?: string | null }).skill_id;
    if (!skillId) return null;
    const { data: planRow, error: planError } = await admin
      .from('habit_plans')
      .select('days_of_week')
      .eq('skill_id', skillId)
      .maybeSingle();
    if (planError || !planRow) return null;
    const rawDays = (planRow as { days_of_week?: unknown }).days_of_week;
    const daysOfWeek = Array.isArray(rawDays) ? rawDays.map(Boolean) : null;
    if (!daysOfWeek) return null;
    return await loadShareWeek(admin, {
      userId: input.userId,
      skillId,
      proofDate: input.proofDate,
      daysOfWeek,
    });
  } catch {
    return null;
  }
}
