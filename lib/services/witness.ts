// Witness + social mutations: Vouch (stored Prism tiers), Flag/Void thresholds, Cheer.
// Server-only. All reads/writes authorize via active Crew membership + non-author rules.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  CHECK_KEYS,
  EVENT_LABEL,
  FLAG_REASONS,
  type CheckKey,
  type CheckResult,
  type FlagReason,
  type ProofGrid,
  type ProofMode,
  type ProofStatus,
  type ReceiptFeedback,
  type WitnessResponse,
  type CheerResponse,
} from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { createAdminClient } from '@/lib/supabase/admin';
import { hasSubmittedProofOn, requireActiveCrew } from '@/lib/authz';
import { getSkillAndPlanById } from '@/lib/services/profiles';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';
import { buildFeedback } from '@/lib/services/feedback';
import { applyProofRatingSafely } from '@/lib/services/skillRatings';
import { deriveNotebookStatus, resolveNotebookTitle, type NotebookEntryInput, type NotebookTransitionProof } from '@/lib/scoring/progression';
import { seasonProofDatesFor } from '@/lib/scoring/calendar';
import { vouchResult, type CheckTiers, type TiersByCheck } from '@/lib/scoring/gates';
import { showUpTile } from '@/lib/scoring/proofScore';
import { deriveGrowthTiles } from '@/lib/scoring/growth';
import {
  PROOF_COLUMNS,
  asRecord,
  buildProofGrid,
  growthTilesForProofs,
  quoteFrom,
  type ProofRow,
} from '@/lib/services/readModel';

interface CheckinLite {
  id: string;
  skill_id?: string | null;
  mode: 'full' | 'rescue';
  is_bonus: boolean;
  logged_minutes: number;
}

interface WitnessLite {
  action: 'vouch' | 'flag';
  reason: string | null;
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[witness] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not save that right now. Please try again.');
}

function modeOf(proof: ProofRow, checkin: CheckinLite | null): ProofMode {
  if (proof.is_bonus === true || checkin?.is_bonus === true) return 'bonus';
  if (proof.is_rescue === true || checkin?.mode === 'rescue') return 'rescue';
  return 'full';
}

function parseTiers(prismJson: unknown): TiersByCheck | null {
  const prism = asRecord(prismJson);
  const tiersRaw = asRecord(prism?.tiers);
  if (!tiersRaw) return null;
  const out = {} as TiersByCheck;
  for (const key of CHECK_KEYS) {
    const raw = asRecord(tiersRaw[key]);
    if (!raw) return null;
    const top = raw.top;
    if (top !== 0 && top !== 1 && top !== 2) return null;
    const pTop = Number(raw.pTop);
    if (!Number.isFinite(pTop)) return null;
    const probs = asRecord(raw.probs) ?? {};
    out[key] = { top, pTop, probs: probs as Record<string, number> } satisfies CheckTiers;
  }
  return out;
}

async function crewSize(admin: SupabaseClient, crewId: string): Promise<number> {
  const { count, error } = await admin
    .from('crew_members')
    .select('user_id', { count: 'exact', head: true })
    .eq('crew_id', crewId)
    .eq('active', true);
  if (error) dbFail('crew size', error);
  return count ?? 0;
}

async function loadProof(admin: SupabaseClient, proofId: string): Promise<ProofRow | null> {
  const { data, error } = await admin.from('proofs').select(PROOF_COLUMNS).eq('id', proofId).maybeSingle();
  if (error) dbFail('proof read', error);
  return (data as ProofRow | null) ?? null;
}

async function loadCheckin(admin: SupabaseClient, checkinId: string): Promise<CheckinLite | null> {
  const { data, error } = await admin
    .from('checkins')
    .select('id, skill_id, mode, is_bonus, logged_minutes')
    .eq('id', checkinId)
    .maybeSingle();
  if (error) dbFail('checkin read', error);
  return (data as CheckinLite | null) ?? null;
}

async function witnessFor(admin: SupabaseClient, proofId: string, userId: string): Promise<WitnessLite | null> {
  const { data, error } = await admin
    .from('witnesses')
    .select('action, reason')
    .eq('proof_id', proofId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) dbFail('witness read', error);
  return (data as WitnessLite | null) ?? null;
}

function storedQuotes(proof: ProofRow): { evidence: string | null; struggle: string | null } {
  const quotes = asRecord(proof.quotes_json);
  return { evidence: quoteFrom(quotes?.evidence), struggle: quoteFrom(quotes?.struggle) };
}

/* ------------------------------------------------------------------ */
/* Vouch                                                                */
/* ------------------------------------------------------------------ */

export async function vouchProof(
  viewerId: string,
  proofId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<WitnessResponse> {
  const viewer = await requireActiveCrew(viewerId, admin);
  const proof = await loadProof(admin, proofId);
  if (!proof) throw AppError.notFound("We couldn't find that proof.");
  if (proof.crew_id !== viewer.crewId) throw AppError.forbidden("You're not a member of this Crew.");
  if (proof.user_id === viewerId) throw AppError.forbidden("You can't review your own proof.");

  const size = await crewSize(admin, proof.crew_id);
  const voidThreshold = size === 2 ? 1 : 2;
  const existing = await witnessFor(admin, proof.id, viewerId);

  // Idempotent: the proof was already scored and this viewer already vouched.
  if (proof.status === 'scored' && existing?.action === 'vouch') {
    return {
      ok: true,
      proofId: proof.id,
      action: 'vouch',
      proofStatus: 'scored',
      resolved: true,
      flagCount: proof.flag_count,
      voidThreshold,
    };
  }
  if (existing?.action === 'flag') {
    throw new AppError('conflict', "You flagged this proof, so you can't vouch for it.");
  }
  if (proof.status !== 'needs_witness') {
    throw new AppError('vouch_unavailable', "This proof doesn't need a Vouch right now.");
  }

  const tiers = parseTiers(proof.prism_json);
  const checkin = await loadCheckin(admin, proof.checkin_id);
  const mode = modeOf(proof, checkin);
  const scored = tiers ? vouchResult({ rescue: mode === 'rescue', tiers }) : null;
  if (!tiers || !scored) {
    throw new AppError('vouch_unavailable', "This proof can't be auto-scored yet. We couldn't verify it. Try again later.");
  }

  // Multi-skill: grid threshold, feedback and Notebook title come from the proof's own skill.
  const skillEntry = checkin?.skill_id
    ? await getSkillAndPlanById(proof.user_id, checkin.skill_id, admin)
    : null;
  const skill = skillEntry?.skill ?? null;
  const plan = skillEntry?.plan ?? null;
  const minutesTarget = plan?.minutesTarget ?? 20;
  const skillName = skill?.name ?? 'your skill';

  const [evidence, explain, struggle] = scored.values;
  const quotes = storedQuotes(proof);
  const checksJson: Record<CheckKey, CheckResult & { uncertain: boolean }> = {
    evidence: { value: evidence, uncertain: false, quote: quotes.evidence },
    explain: { value: explain, uncertain: false, quote: null },
    struggle: { value: struggle, uncertain: false, quote: quotes.struggle },
  };
  const uncertainJson = { evidence: false, explain: false, struggle: false };

  // Determine Baseline: first scored full (non-rescue, non-bonus) proof of the Season.
  const season = seasonProofDatesFor(await getSeasonAnchor(proof.user_id, admin), proof.proof_date);
  const isFull = mode === 'full';
  let isBaseline = false;
  let seasonScored: { id: string; proof_date: string; created_at: string; is_baseline: boolean }[] = [];
  if (isFull) {
    const { data: peers, error: peersError } = await admin
      .from('proofs')
      .select('id, proof_date, created_at, is_baseline')
      .eq('user_id', proof.user_id)
      .eq('status', 'scored')
      .eq('is_bonus', false)
      .eq('is_rescue', false)
      .gte('proof_date', season[0])
      .lte('proof_date', season[season.length - 1])
      .neq('id', proof.id);
    if (peersError) dbFail('baseline peers', peersError);
    seasonScored = [
      ...((peers ?? []) as { id: string; proof_date: string; created_at: string; is_baseline: boolean }[]),
      { id: proof.id, proof_date: proof.proof_date, created_at: proof.created_at, is_baseline: false },
    ].sort((a, b) =>
      a.proof_date < b.proof_date
        ? -1
        : a.proof_date > b.proof_date
          ? 1
          : a.created_at < b.created_at
            ? -1
            : a.created_at > b.created_at
              ? 1
              : a.id < b.id
                ? -1
                : a.id > b.id
                  ? 1
                  : 0,
    );
    isBaseline = seasonScored[0]?.id === proof.id;
  }

  // Growth tile derived from the user's ordered Season scored proofs including this vouched proof.
  const { data: seasonProofsData } = await admin
    .from('proofs')
    .select('id, proof_date, is_bonus, is_rescue, status, performance_score, created_at')
    .eq('user_id', proof.user_id)
    .gte('proof_date', season[0])
    .lte('proof_date', season[season.length - 1]);
  const seasonRows = (seasonProofsData ?? []) as {
    id: string;
    proof_date: string;
    is_bonus: boolean;
    is_rescue: boolean;
    status: ProofStatus;
    performance_score: number | string | null;
    created_at: string;
  }[];
  const tiles = deriveGrowthTiles(
    seasonRows.map((row) => {
      if (row.id === proof.id) {
        return {
          id: row.id,
          proofDate: row.proof_date,
          sequence: Date.parse(row.created_at) || 0,
          status: 'scored' as const,
          mode,
          score: scored.score,
        };
      }
      return {
        id: row.id,
        proofDate: row.proof_date,
        sequence: Date.parse(row.created_at) || 0,
        status: row.status,
        mode: row.is_bonus ? ('bonus' as const) : row.is_rescue ? ('rescue' as const) : ('full' as const),
        score: Number(row.performance_score) || 0,
      };
    }),
  );
  const growthTile = tiles.find((tile) => tile.proofId === proof.id)?.growthTile ?? 1;
  const grid: ProofGrid = {
    showUp: mode === 'bonus' ? 0 : showUpTile(mode === 'rescue' ? 'rescue' : 'full', Number(checkin?.logged_minutes ?? 0), minutesTarget),
    evidence,
    explain,
    struggle,
    growth: growthTile,
  };

  // Deterministic feedback for a vouched proof (no stored feedback exists).
  const feedback: ReceiptFeedback = buildFeedback({
    event: proof.event_type,
    mode,
    values: scored.values,
    skillName,
    beforeAfterNote: null,
  });

  // Insert the Vouch first (idempotent retry leaves an existing vouch row).
  if (!existing) {
    const { error: insertError } = await admin
      .from('witnesses')
      .insert({ proof_id: proof.id, user_id: viewerId, action: 'vouch', reason: null });
    if (insertError) {
      if (insertError.code === '23505') {
        const raced = await witnessFor(admin, proof.id, viewerId);
        if (raced?.action === 'flag') throw new AppError('conflict', "You flagged this proof, so you can't vouch for it.");
      } else {
        dbFail('vouch insert', insertError);
      }
    }
  }

  const { error: updateError } = await admin
    .from('proofs')
    .update({
      status: 'scored',
      error_code: null,
      scored_at: now.toISOString(),
      vouched_by: viewerId,
      performance_score: scored.score,
      checks_json: checksJson,
      uncertain_json: uncertainJson,
      grid_json: grid,
      feedback_json: feedback,
      is_baseline: isBaseline,
      is_bonus: mode === 'bonus',
      is_rescue: mode === 'rescue',
      prism_json: { ...(asRecord(proof.prism_json) ?? {}), tiers, generation: 'vouched' },
    })
    .eq('id', proof.id)
    .eq('status', 'needs_witness');
  if (updateError) dbFail('proof vouch update', updateError);

  // Recompute Baseline flags for the whole Season in proof-date order.
  if (isFull) {
    const firstId = seasonScored[0]?.id ?? proof.id;
    for (const row of seasonScored) {
      const shouldBeBaseline = row.id === firstId;
      if (row.id === proof.id) continue; // already written above
      if (row.is_baseline !== shouldBeBaseline) {
        const { error } = await admin.from('proofs').update({ is_baseline: shouldBeBaseline }).eq('id', row.id);
        if (error) console.error('[witness] baseline flag update failed', { code: error.code });
      }
    }
  }

  // Notebook entry + deterministic transitions for later From Memory / Before & After proofs.
  await ensureNotebookAndTransitions(admin, proof, quotes, skillName, skill?.focusMilestone ?? '');
  // A late Vouch can make earlier/later transitions applicable (e.g. a vouched From Memory
  // backup or an earlier Baseline referenced by a later Before & After proof): recompute the
  // member's Notebook statuses from all scored proofs with the pure progression rule.
  await recomputeNotebookStatuses(admin, proof.user_id);
  // Vouched proofs become rated (unless Bonus): apply the same idempotent Elo ledger.
  await applyProofRatingSafely(admin, proof.id, 'witness');

  return {
    ok: true,
    proofId: proof.id,
    action: 'vouch',
    proofStatus: 'scored',
    resolved: true,
    flagCount: proof.flag_count,
    voidThreshold,
  };
}

async function ensureNotebookAndTransitions(
  admin: SupabaseClient,
  proof: ProofRow,
  quotes: { evidence: string | null; struggle: string | null },
  skillName: string,
  focusMilestone: string,
): Promise<void> {
  const phaseA = asRecord(proof.phase_a_json);
  const title = resolveNotebookTitle(
    proof.event_type,
    proof.proof_date,
    typeof phaseA?.notebook_title === 'string' && phaseA.notebook_title.trim()
      ? phaseA.notebook_title.trim().slice(0, 60)
      : (quotes.evidence ?? quotes.struggle ?? `${focusMilestone || skillName} · ${EVENT_LABEL[proof.event_type]}`).slice(0, 60),
  );
  const { data: existingEntry, error: entryReadError } = await admin
    .from('notebook_entries')
    .select('id')
    .eq('proof_id', proof.id)
    .maybeSingle();
  if (entryReadError) {
    console.error('[witness] notebook read failed', { code: entryReadError.code });
    return;
  }
  if (!existingEntry) {
    const { error: insertError } = await admin.from('notebook_entries').insert({
      user_id: proof.user_id,
      proof_id: proof.id,
      title,
      status: 'learned',
    });
    if (insertError) console.error('[witness] notebook insert failed', { code: insertError.code });
  }
  // Update statuses for entries referenced by this proof when it is From Memory / Before & After.
  if (proof.event_type === 'from_memory' || proof.event_type === 'before_after') {
    const explain = asRecord(asRecord(proof.checks_json)?.explain)?.value;
    const status = explain === 2 ? 'retained' : 'needs_relearning';
    const sources = Array.isArray(proof.source_proof_ids) ? proof.source_proof_ids : [];
    if (sources.length > 0 && (explain === 0 || explain === 1 || explain === 2)) {
      const { error: updateError } = await admin
        .from('notebook_entries')
        .update({ status })
        .eq('user_id', proof.user_id)
        .in('proof_id', sources);
      if (updateError) console.error('[witness] notebook transition failed', { code: updateError.code });
    }
  }
}

/* ------------------------------------------------------------------ */
/* Flag / void                                                          */
/* ------------------------------------------------------------------ */

export async function flagProof(
  viewerId: string,
  proofId: string,
  reason: FlagReason,
  admin: SupabaseClient = createAdminClient(),
): Promise<WitnessResponse> {
  if (!FLAG_REASONS.includes(reason)) throw AppError.validation('Choose a reason for the flag.');
  const viewer = await requireActiveCrew(viewerId, admin);
  const proof = await loadProof(admin, proofId);
  if (!proof) throw AppError.notFound("We couldn't find that proof.");
  if (proof.crew_id !== viewer.crewId) throw AppError.forbidden("You're not a member of this Crew.");
  if (proof.user_id === viewerId) throw AppError.forbidden("You can't review your own proof.");

  const size = await crewSize(admin, proof.crew_id);
  const voidThreshold = size === 2 ? 1 : 2;
  const existing = await witnessFor(admin, proof.id, viewerId);

  if (proof.status === 'void') {
    if (existing?.action === 'flag') {
      return {
        ok: true,
        proofId: proof.id,
        action: 'flag',
        proofStatus: 'void',
        resolved: true,
        flagCount: proof.flag_count,
        voidThreshold,
      };
    }
    throw new AppError('conflict', 'This proof was already removed.');
  }
  if (['draft', 'failed', 'rejected'].includes(proof.status)) {
    throw new AppError('conflict', "This proof can't be flagged.");
  }
  if (existing?.action === 'vouch') {
    throw new AppError('conflict', "You vouched for this proof, so you can't flag it.");
  }
  if (existing?.action === 'flag') {
    // Idempotent duplicate flag: never counts twice.
    return {
      ok: true,
      proofId: proof.id,
      action: 'flag',
      proofStatus: proof.status,
      resolved: false,
      flagCount: proof.flag_count,
      voidThreshold,
    };
  }

  const { error: insertError } = await admin
    .from('witnesses')
    .insert({ proof_id: proof.id, user_id: viewerId, action: 'flag', reason });
  if (insertError && insertError.code !== '23505') dbFail('flag insert', insertError);

  const { data: flagRows, error: countError } = await admin
    .from('witnesses')
    .select('user_id')
    .eq('proof_id', proof.id)
    .eq('action', 'flag');
  if (countError) dbFail('flag count', countError);
  const flagCount = (flagRows ?? []).length;

  if (flagCount >= voidThreshold) {
    const { error: voidError } = await admin
      .from('proofs')
      .update({ status: 'void', flag_count: flagCount })
      .eq('id', proof.id);
    if (voidError) dbFail('void proof', voidError);
    const { error: cardError } = await admin.from('share_cards').delete().eq('proof_id', proof.id);
    if (cardError) console.error('[witness] share card delete failed', { code: cardError.code });
    return {
      ok: true,
      proofId: proof.id,
      action: 'flag',
      proofStatus: 'void',
      resolved: true,
      flagCount,
      voidThreshold,
    };
  }

  const { error: countUpdateError } = await admin
    .from('proofs')
    .update({ flag_count: flagCount })
    .eq('id', proof.id);
  if (countUpdateError) dbFail('flag count update', countUpdateError);
  return {
    ok: true,
    proofId: proof.id,
    action: 'flag',
    proofStatus: proof.status,
    resolved: false,
    flagCount,
    voidThreshold,
  };
}

/* ------------------------------------------------------------------ */
/* Cheer                                                                */
/* ------------------------------------------------------------------ */

export async function cheerProof(
  viewerId: string,
  proofId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<CheerResponse> {
  const viewer = await requireActiveCrew(viewerId, admin);
  const proof = await loadProof(admin, proofId);
  if (!proof) throw AppError.notFound("We couldn't find that proof.");
  if (proof.crew_id !== viewer.crewId) throw AppError.forbidden("You're not a member of this Crew.");
  if (proof.user_id === viewerId) throw AppError.forbidden("You can't cheer your own proof.");
  if (['draft', 'failed', 'void', 'rejected'].includes(proof.status)) {
    throw AppError.notFound("We couldn't find that proof.");
  }
  const unlocked = await hasSubmittedProofOn(viewerId, proof.proof_date, admin);
  if (!unlocked) throw AppError.forbidden("Submit today's proof to see your Crewmate's proof.");

  const { error: insertError } = await admin
    .from('reactions')
    .upsert(
      { proof_id: proof.id, user_id: viewerId, kind: 'cheer' },
      { onConflict: 'proof_id,user_id,kind', ignoreDuplicates: true },
    );
  if (insertError) dbFail('cheer insert', insertError);

  const { count, error: countError } = await admin
    .from('reactions')
    .select('user_id', { count: 'exact', head: true })
    .eq('proof_id', proof.id)
    .eq('kind', 'cheer');
  if (countError) dbFail('cheer count', countError);
  return { ok: true, proofId: proof.id, cheerCount: count ?? 0, cheeredByMe: true };
}


/**
 * Recompute every Notebook entry status for a user from scored proofs using the pure
 * progression rule (latest later From Memory / Before & After transition wins). Used after
 * Vouch so a newly scored proof can trigger or receive transitions consistently.
 */
async function recomputeNotebookStatuses(admin: SupabaseClient, userId: string): Promise<void> {
  const [{ data: entries, error: entriesError }, { data: proofs, error: proofsError }] = await Promise.all([
    admin.from('notebook_entries').select('id, proof_id, status').eq('user_id', userId),
    admin
      .from('proofs')
      .select('id, proof_date, created_at, event_type, checks_json, source_proof_ids')
      .eq('user_id', userId)
      .eq('status', 'scored')
      .order('proof_date', { ascending: true })
      .order('created_at', { ascending: true }),
  ]);
  if (entriesError || proofsError) {
    console.error('[witness] notebook recompute read failed', { code: (entriesError ?? proofsError)?.code });
    return;
  }
  const entryRows = (entries ?? []) as Array<{ id: string; proof_id: string; status: string }>;
  if (entryRows.length === 0) return;
  const proofRows = (proofs ?? []) as Array<{
    id: string;
    proof_date: string;
    event_type: string;
    checks_json: unknown;
    source_proof_ids: unknown;
  }>;

  // Sequence = creation order within a proof date (rows already ordered by created_at).
  const sequenceById = new Map<string, number>();
  const dayCounters = new Map<string, number>();
  for (const row of proofRows) {
    const next = (dayCounters.get(row.proof_date) ?? 0) + 1;
    dayCounters.set(row.proof_date, next);
    sequenceById.set(row.id, next);
  }
  const entryProofIds = new Set(entryRows.map((entry) => entry.proof_id));
  const entryInputs: NotebookEntryInput[] = [];
  for (const row of proofRows) {
    if (!entryProofIds.has(row.id)) continue;
    entryInputs.push({
      proofId: row.id,
      proofDate: row.proof_date,
      sequence: sequenceById.get(row.id),
      event: row.event_type as NotebookEntryInput['event'],
      title: null,
    });
  }
  const transitionProofs: NotebookTransitionProof[] = proofRows.map((row) => {
    const explainRaw = asRecord(asRecord(row.checks_json)?.explain)?.value;
    const explain = explainRaw === 0 || explainRaw === 1 || explainRaw === 2 ? explainRaw : 0;
    const sources = Array.isArray(row.source_proof_ids)
      ? row.source_proof_ids.filter((id): id is string => typeof id === 'string')
      : [];
    return {
      id: row.id,
      proofDate: row.proof_date,
      sequence: sequenceById.get(row.id),
      event: row.event_type as NotebookTransitionProof['event'],
      explain,
      sourceProofIds: sources,
    };
  });

  for (const entry of entryRows) {
    if (!entryInputs.some((input) => input.proofId === entry.proof_id)) continue;
    const nextStatus = deriveNotebookStatus(entry.proof_id, entryInputs, transitionProofs);
    if (nextStatus === entry.status) continue;
    const { error } = await admin
      .from('notebook_entries')
      .update({ status: nextStatus })
      .eq('id', entry.id)
      .eq('user_id', userId);
    if (error) console.error('[witness] notebook recompute update failed', { code: error.code });
  }
}
