// Proof Card creation/upsert + public snapshot mapping (product-spec §6.8, F7).
// Server-only; uses the service-role client after the route authenticated the author.

import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CHECK_KEYS,
  FLAG_REASONS,
  PAGES,
  type EventType,
  type ProofGrid,
  type ProofMode,
  type ProofStatus,
  type ShareCardPreview,
  type ShareCardRequest,
  type ShareCardResponse,
  type ShareCardTextInput,
  type UncertainFlags,
} from '@/lib/contracts';
import { buildShareCardText } from '@/lib/domain/shareCard';
import { unionDaysOfWeek } from '@/lib/domain/skills';
import { getEnv } from '@/lib/env';
import { AppError } from '@/lib/domain/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import { getActiveSkillAndPlan, getSkillAndPlanById, getSkillsWithPlans } from '@/lib/services/profiles';
import {
  cutoffAt,
  resolveSeasonAnchor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import { getSeasonAnchors } from '@/lib/services/seasonAnchor';
import { countsForStreak, evaluateUserStreakState, type StreakDayInput } from '@/lib/scoring/streak';
import { computeSeasonLeague, type LeagueMemberInput, type LeagueProofInput } from '@/lib/scoring/league';
import {
  CHECKIN_COLUMNS,
  PROOF_COLUMNS,
  asRecord,
  bestQuote,
  buildProofGrid,
  checksTuple,
  growthTilesForProofs,
  isRescueCapped,
  mapChecksFromRow,
  mapUncertainFromRow,
  numeric,
  proofModeOf,
  shareQuoteCandidates,
  type CheckinRow,
  type ProofRow,
} from './readModel';
import {
  SHARE_CARD_COLUMNS,
  mapShareCardRow,
  mapUncertainJson,
  type ShareCardRow,
} from './publicCard';
import { getShareCardReadingContext } from '@/lib/services/reading';
import type { SharedReadingContext } from '@/lib/contracts';

export const shareCardRequestSchema = z
  .object({
    quote: z.string().max(240),
    custom: z.boolean().optional(),
    skillVisible: z.boolean(),
  })
  .strict() satisfies z.ZodType<ShareCardRequest>;

const CUSTOM_QUOTE_MAX = 80;

/* ------------------------------------------------------------------ */
/* Deterministic custom-quote moderation (conservative blocklist)       */
/* ------------------------------------------------------------------ */

const BLOCKED_WORDS: readonly string[] = [
  'fuck', 'fucking', 'fucked', 'motherfucker', 'shit', 'bullshit', 'bitch', 'asshole', 'bastard',
  'slut', 'whore', 'rape', 'raped', 'raping', 'molest', 'pedo', 'pedophile', 'nigger', 'nigga',
  'faggot', 'retard', 'retarded', 'kike', 'spic', 'chink', 'cunt', 'dick', 'pussy', 'porn',
  'nude', 'nudes', 'blowjob', 'handjob', 'orgasm', 'rape', 'kys', 'kill yourself', 'kill ur self',
  'hate', 'i will kill', 'terrorist', 'slur',
];

function normalizeForModeration(text: string): string {
  return text
    .toLowerCase()
    .replace(/[0@]/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsPhrase(normalized: string, phrase: string): boolean {
  if (!phrase) return false;
  return ` ${normalized} `.includes(` ${phrase} `);
}

/** True when the custom quote is safe to put on a public card. Conservative and deterministic. */
export function isCustomQuoteAllowed(quote: string): boolean {
  const normalized = normalizeForModeration(quote);
  if (!normalized) return false;
  return !BLOCKED_WORDS.some((word) => containsPhrase(normalized, word));
}

export function validateCustomQuote(quote: string): string {
  const trimmed = quote.trim();
  if (trimmed.length < 1 || trimmed.length > CUSTOM_QUOTE_MAX) {
    throw AppError.validation('Your card line needs 1–80 characters.');
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw AppError.validation('Your card line has characters we can’t show.');
  }
  if (!isCustomQuoteAllowed(trimmed)) {
    throw new AppError('quote_blocked', 'Try a different line for your card.');
  }
  return trimmed;
}

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[shareCards] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not save your Proof Card right now. Please try again.');
}

function asEvent(value: string): EventType {
  return value as EventType;
}

function validatedQuoteSet(row: ProofRow, checks: ReturnType<typeof mapChecksFromRow>): Set<string> {
  const set = new Set<string>();
  const add = (value: unknown): void => {
    if (typeof value === 'string' && value.trim()) set.add(value.trim());
  };
  if (Array.isArray(row.share_quotes_json)) for (const q of row.share_quotes_json) add(q);
  const quotes = asRecord(row.quotes_json);
  if (quotes) {
    add(quotes.evidence);
    add(quotes.struggle);
    if (Array.isArray(quotes.share_quotes)) for (const q of quotes.share_quotes) add(q);
  }
  if (checks) {
    add(checks.evidence.quote);
    add(checks.struggle.quote);
  }
  return set;
}

function shareInputFromRow(
  row: ShareCardRow,
  url: string,
): ShareCardTextInput {
  return {
    issueNo: Number(row.issue_no),
    event: row.event_type,
    proofScore: numeric(row.proof_score) ?? 0,
    capped: row.capped === true,
    isRescue: row.is_rescue === true,
    isBaseline: row.is_baseline === true,
    skillName: row.skill_name ?? null,
    streak: Number(row.streak),
    grid: mapShareCardGrid(row.grid_json),
    uncertain: mapUncertainJson(row.uncertain_json),
    quote: row.card_quote,
    beat: row.beat_k !== null && row.beat_of !== null ? { k: Number(row.beat_k), of: Number(row.beat_of) } : null,
    url,
  };
}

export function shareCardResponseFromRow(
  row: ShareCardRow,
  appUrl: string = getEnv().appUrl,
): ShareCardResponse {
  const url = `${appUrl}${PAGES.share(row.id)}`;
  const input = shareInputFromRow(row, url);
  const text = buildShareCardText(input);
  const preview: ShareCardPreview = {
    issueNo: input.issueNo,
    event: input.event,
    proofScore: input.proofScore,
    capped: input.capped,
    isRescue: input.isRescue,
    isBaseline: input.isBaseline,
    grid: input.grid,
    uncertain: input.uncertain ?? null,
    streak: input.streak,
    quote: input.quote,
    sharerName: row.sharer_name,
    skillName: input.skillName,
    beat: input.beat,
    url,
    text,
  };
  return { cardId: row.id, url, text, preview };
}

function mapShareCardGrid(gridJson: unknown): ProofGrid {
  const grid = asRecord(gridJson);
  const tier = (v: unknown): 0 | 1 | 2 => (v === 0 || v === 1 || v === 2 ? v : 0);
  return {
    showUp: tier(grid?.showUp),
    evidence: tier(grid?.evidence),
    explain: tier(grid?.explain),
    struggle: tier(grid?.struggle),
    growth: tier(grid?.growth),
  };
}

export async function getShareCardForProof(
  proofId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ShareCardResponse | null> {
  const { data, error } = await admin
    .from('share_cards')
    .select(SHARE_CARD_COLUMNS)
    .eq('proof_id', proofId)
    .maybeSingle();
  if (error) {
    console.error('[shareCards] lookup by proof failed', { code: error.code });
    return null;
  }
  if (!data) return null;
  return shareCardResponseFromRow(data as ShareCardRow);
}

/* ------------------------------------------------------------------ */
/* Beat k/(m-1): other Crewmates strictly below on that day's board     */
/* ------------------------------------------------------------------ */

async function computeBeat(
  admin: SupabaseClient,
  proof: ProofRow,
  scorerId: string,
): Promise<{ k: number; of: number } | null> {
  const { data: membersData, error: membersError } = await admin
    .from('crew_members')
    .select('user_id')
    .eq('crew_id', proof.crew_id)
    .eq('active', true)
    .order('joined_at', { ascending: true });
  if (membersError) {
    console.error('[shareCards] crew members read failed', { code: membersError.code });
    return null;
  }
  const memberIds = (membersData ?? []).map((m) => (m as { user_id: string }).user_id);
  if (memberIds.length < 2 || !memberIds.includes(scorerId)) return null;

  // Each Crewmate's own Season window containing the proof's day; fetch the union so every
  // member's baseline/ranked status on that day's Daily board is computed from real rows.
  const anchorByUser = await getSeasonAnchors(memberIds, admin);
  const windows = memberIds.map((id) => seasonProofDatesFor(resolveSeasonAnchor(anchorByUser.get(id)), proof.proof_date));
  const firsts = windows.map((dates) => dates[0] ?? proof.proof_date).sort();
  const lasts = windows.map((dates) => dates[dates.length - 1] ?? proof.proof_date).sort();
  const first = firsts[0] ?? proof.proof_date;
  const last = lasts[lasts.length - 1] ?? proof.proof_date;

  const { data: skillsData } = await admin
    .from('skills')
    .select('id, user_id')
    .in('user_id', memberIds)
    .eq('active', true);
  const userIdBySkill = new Map<string, string>();
  for (const row of (skillsData ?? []) as { id: string; user_id: string }[]) userIdBySkill.set(row.id, row.user_id);
  const skillIds = [...userIdBySkill.keys()];

  let plansData: unknown[] = [];
  if (skillIds.length) {
    const { data } = await admin
      .from('habit_plans')
      .select('skill_id, days_of_week, minutes_target')
      .in('skill_id', skillIds);
    plansData = data ?? [];
  }
  // Multi-skill: a member's schedule is the union of every active shelf skill's plan.
  const plansByUser = new Map<string, Array<{ daysOfWeek: boolean[]; minutesTarget: number }>>();
  for (const row of plansData as { skill_id: string; days_of_week: boolean[]; minutes_target: number }[]) {
    const userId = userIdBySkill.get(row.skill_id);
    if (!userId) continue;
    const list = plansByUser.get(userId) ?? [];
    list.push({
      daysOfWeek: Array.isArray(row.days_of_week)
        ? row.days_of_week.map(Boolean)
        : [false, true, true, true, true, true, false],
      minutesTarget: Number(row.minutes_target) || 20,
    });
    plansByUser.set(userId, list);
  }
  const planByUser = new Map<string, { daysOfWeek: boolean[]; minutesTarget: number }>();
  for (const [userId, plans] of plansByUser) {
    planByUser.set(userId, {
      daysOfWeek: unionDaysOfWeek(plans),
      minutesTarget: Math.max(...plans.map((p) => p.minutesTarget)),
    });
  }

  const { data: crewProofsData, error: proofsError } = await admin
    .from('proofs')
    .select(PROOF_COLUMNS)
    .eq('crew_id', proof.crew_id)
    .in('user_id', memberIds)
    .gte('proof_date', first)
    .lte('proof_date', last);
  if (proofsError) {
    console.error('[shareCards] crew proofs read failed', { code: proofsError.code });
    return null;
  }
  const crewProofs = (crewProofsData ?? []) as ProofRow[];
  const proofIds = crewProofs.map((row) => row.id);
  let checkinById = new Map<string, CheckinRow>();
  if (proofIds.length > 0) {
    const checkinIds = [...new Set(crewProofs.map((row) => row.checkin_id))];
    const { data: checkinsData } = await admin.from('checkins').select(CHECKIN_COLUMNS).in('id', checkinIds);
    checkinById = new Map(((checkinsData ?? []) as CheckinRow[]).map((c) => [c.id, c]));
  }

  const proofsByUser = new Map<string, LeagueProofInput[]>();
  for (const row of crewProofs) {
    const checkin = checkinById.get(row.checkin_id) ?? null;
    const checks = mapChecksFromRow(row);
    const list = proofsByUser.get(row.user_id) ?? [];
    list.push({
      id: row.id,
      proofDate: row.proof_date,
      sequence: Date.parse(row.created_at) || 0,
      status: row.status as ProofStatus,
      mode: proofModeOf(row, checkin) as ProofMode,
      score: numeric(row.performance_score) ?? 0,
      checks: checksTuple(checks),
      minutes: Number(checkin?.logged_minutes ?? 0),
    });
    proofsByUser.set(row.user_id, list);
  }

  const leagueMembers: LeagueMemberInput[] = memberIds.map((id) => ({
    id,
    anchor: anchorByUser.get(id),
    plan: planByUser.get(id) ?? { daysOfWeek: [false, true, true, true, true, true, false], minutesTarget: 20 },
    proofs: proofsByUser.get(id) ?? [],
  }));

  const league = computeSeasonLeague({
    asOf: proof.proof_date,
    includeAsOfDay: false,
    anchor: anchorByUser.get(scorerId),
    members: leagueMembers,
  });
  const self = league.dailyBoard.entries.find((entry) => entry.proofId === proof.id);
  if (!self) return null;
  const beaten = league.dailyBoard.entries.filter((entry) => entry.memberId !== scorerId && entry.rank > self.rank).length;
  const of = memberIds.length - 1;
  if (of < 1 || beaten > of) return null;
  return { k: beaten, of };
}

/* ------------------------------------------------------------------ */
/* Create / upsert                                                      */
/* ------------------------------------------------------------------ */

export async function createShareCard(
  userId: string,
  proofId: string,
  input: ShareCardRequest,
  admin: SupabaseClient = createAdminClient(),
): Promise<ShareCardResponse> {
  const data = shareCardRequestSchema.parse(input);

  const { data: proofData, error: proofError } = await admin
    .from('proofs')
    .select(PROOF_COLUMNS)
    .eq('id', proofId)
    .maybeSingle();
  if (proofError) dbFail('proof read', proofError);
  if (!proofData) throw AppError.notFound("We couldn't find that proof.");
  const proof = proofData as ProofRow;
  if (proof.user_id !== userId) throw AppError.notFound("We couldn't find that proof.");
  if (proof.is_bonus === true) {
    throw AppError.conflict('conflict', 'Bonus practice does not get a Proof Card. Only scored practice does.');
  }
  if (proof.status !== 'scored') {
    throw AppError.conflict('conflict', 'Only scored proofs get a Proof Card.');
  }

  const { data: checkinData } = await admin
    .from('checkins')
    .select(CHECKIN_COLUMNS)
    .eq('id', proof.checkin_id)
    .maybeSingle();
  const checkin = (checkinData as CheckinRow | null) ?? null;

  // Multi-skill: the proof's own check-in skill + plan drive the grid; the streak on that day
  // follows the union schedule of the user's whole active shelf.
  const proofSkillEntry = checkin?.skill_id
    ? await getSkillAndPlanById(userId, checkin.skill_id, admin)
    : null;
  const fallbackEntry = proofSkillEntry ? null : await getActiveSkillAndPlan(userId, admin);
  const proofSkill = proofSkillEntry?.skill ?? fallbackEntry?.skill ?? null;
  const proofPlan =
    proofSkillEntry?.plan ??
    fallbackEntry?.plan ?? { daysOfWeek: [false, true, true, true, true, true, false], minutesTarget: 20 };
  let plan = proofPlan;
  try {
    const shelf = await getSkillsWithPlans(userId, admin);
    if (shelf.length > 0) {
      plan = { ...proofPlan, daysOfWeek: unionDaysOfWeek(shelf.map((entry) => entry.plan)) };
    }
  } catch {
    plan = proofPlan;
  }

  const { data: profileData } = await admin
    .from('profiles')
    .select('display_name, share_reading_public, season_anchor_date')
    .eq('id', userId)
    .maybeSingle();
  const sharerName = (profileData as { display_name?: string } | null)?.display_name?.trim() || 'Learner';
  const shareReadingPublic =
    (profileData as { share_reading_public?: boolean } | null)?.share_reading_public === true;
  const seasonAnchor = resolveSeasonAnchor(
    (profileData as { season_anchor_date?: string | null } | null)?.season_anchor_date,
  );

  // Reading context is snapshotted ONLY for authors who explicitly opted in
  // (`share_reading_public = true`); the public reader re-checks the flag before showing it.
  let readingContext: SharedReadingContext | null = null;
  if (shareReadingPublic) {
    try {
      const { data: checkinReading } = await admin
        .from('checkins')
        .select('reading_entry_id')
        .eq('id', proof.checkin_id)
        .eq('user_id', userId)
        .maybeSingle();
      const readingEntryId =
        (checkinReading as { reading_entry_id?: string | null } | null)?.reading_entry_id ?? null;
      if (readingEntryId) {
        readingContext = await getShareCardReadingContext(admin, userId, readingEntryId);
      }
    } catch {
      readingContext = null;
    }
  }

  // All of this user's proofs: Season slice for Growth tiles, all dates for streak on proof_date.
  const { data: userProofsData, error: userProofsError } = await admin
    .from('proofs')
    .select(PROOF_COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (userProofsError) dbFail('user proofs read', userProofsError);
  const userProofs = (userProofsData ?? []) as ProofRow[];
  const seasonDates = seasonProofDatesFor(seasonAnchor, proof.proof_date);
  const seasonSet = new Set(seasonDates);
  const seasonProofs = userProofs.filter((row) => seasonSet.has(row.proof_date));
  const growthMap = growthTilesForProofs(seasonProofs);
  const checks = mapChecksFromRow(proof);
  const growth = growthMap.get(proof.id);
  const grid = buildProofGrid(proof, checkin, proofPlan, checks, growth);
  if (!grid) {
    throw AppError.conflict('conflict', 'This proof is not ready for a Proof Card yet.');
  }

  const mode = proofModeOf(proof, checkin);
  const proofScore = numeric(proof.performance_score) ?? 0;
  const capped = isRescueCapped(mode, checks, proofScore);
  const isRescue = mode === 'rescue';
  const isBaseline = proof.is_baseline === true;
  const uncertain = mapUncertainFromRow(proof, checks);

  // Quote selection.
  const candidates = shareQuoteCandidates(proof, checks);
  const allowedQuotes = validatedQuoteSet(proof, checks);
  let quote: string;
  if (data.custom === true) {
    quote = validateCustomQuote(data.quote);
  } else {
    const requested = data.quote.trim();
    if (!requested) {
      const fallback = candidates[0];
      if (!fallback) {
        throw new AppError('invalid_quote', 'Pick a verified quote for your card.', { status: 422 });
      }
      quote = fallback;
    } else if (allowedQuotes.has(requested)) {
      quote = requested;
    } else {
      throw new AppError('invalid_quote', 'Pick a verified quote for your card.', { status: 422 });
    }
  }

  // Streak value on the proof's own Proof Day, including this proof.
  const streakDays: StreakDayInput[] = userProofs
    .filter((row) => row.proof_date <= proof.proof_date)
    .map((row) => ({
      proofDate: row.proof_date,
      validProof: countsForStreak(row.status, proofModeOf(row)),
      technicalPending: row.status === 'failed' && row.error_code !== 'discarded_take',
    }));
  const onProofDate = new Date(cutoffAt(proof.proof_date).getTime() - 1000);
  const streakResult = evaluateUserStreakState({
    now: onProofDate,
    plan: { daysOfWeek: plan.daysOfWeek },
    days: streakDays,
    anchor: seasonAnchor,
  });
  const streak = countsForStreak(proof.status, mode) ? Math.max(streakResult.currentStreak, 1) : streakResult.currentStreak;

  const beat = isBaseline || isRescue ? null : await computeBeat(admin, proof, userId);
  const skillName = data.skillVisible ? proofSkill?.name ?? null : null;

  const snapshot = {
    issue_no: proof.issue_no,
    proof_date: proof.proof_date,
    event_type: asEvent(proof.event_type),
    proof_score: proofScore,
    capped,
    is_rescue: isRescue,
    is_baseline: isBaseline,
    grid_json: grid,
    uncertain_json: uncertain,
    streak,
    card_quote: quote,
    sharer_name: sharerName,
    skill_name: skillName,
    beat_k: beat?.k ?? null,
    beat_of: beat?.of ?? null,
    reading_json: readingContext,
  };

  const { data: existingData, error: existingError } = await admin
    .from('share_cards')
    .select(SHARE_CARD_COLUMNS)
    .eq('proof_id', proof.id)
    .maybeSingle();
  if (existingError) dbFail('existing card read', existingError);
  const existing = (existingData as ShareCardRow | null) ?? null;

  let saved: ShareCardRow;
  if (existing) {
    const { data: updated, error: updateError } = await admin
      .from('share_cards')
      .update(snapshot)
      .eq('id', existing.id)
      .select(SHARE_CARD_COLUMNS)
      .single();
    if (updateError || !updated) dbFail('card update', updateError);
    saved = updated as ShareCardRow;
  } else {
    const cardId = randomBytes(12).toString('base64url');
    const { data: inserted, error: insertError } = await admin
      .from('share_cards')
      .insert({ id: cardId, proof_id: proof.id, user_id: userId, ...snapshot })
      .select(SHARE_CARD_COLUMNS)
      .single();
    if (insertError || !inserted) {
      // Concurrent request may have created the row: re-read and update once.
      const { data: raced } = await admin
        .from('share_cards')
        .select(SHARE_CARD_COLUMNS)
        .eq('proof_id', proof.id)
        .maybeSingle();
      if (!raced) dbFail('card insert', insertError);
      const row = raced as ShareCardRow;
      const { data: updated, error: updateError } = await admin
        .from('share_cards')
        .update(snapshot)
        .eq('id', row.id)
        .select(SHARE_CARD_COLUMNS)
        .single();
      if (updateError || !updated) dbFail('card re-update', updateError);
      saved = updated as ShareCardRow;
    } else {
      saved = inserted as ShareCardRow;
    }
  }

  return shareCardResponseFromRow(saved);
}

/** Used only to keep publicCard/snapshot mapper exports symmetric for other services. */
export { mapShareCardRow };
