// Skill tracker overview (product-spec F2 / §5.11; contracts SkillOverviewResponse).
// Server-only read model: stats, per-day practice log, Notebook and the 2-minute plan.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  EVENT_LABEL,
  PAGES,
  type EventType,
  type HabitPlan,
  type NotebookEntry,
  type NotebookStatus,
  type PracticeLogEntry,
  type PracticeLogStatus,
  type ProofSummary,
  type Skill,
  type SkillOverviewResponse,
  type SkillStats,
} from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { getEnv } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { getActiveSkillAndPlan } from '@/lib/services/profiles';
import { buildTwoMinPlan } from '@/lib/services/plan';
import {
  CHECKIN_COLUMNS,
  PROOF_COLUMNS,
  asRecord,
  bestQuote,
  buildProofGrid,
  checksTuple as _checksTuple,
  growthTilesForProofs,
  isRescueCapped,
  mapChecksFromRow,
  mapFeedbackFromRow,
  mapUncertainFromRow,
  numeric,
  proofModeOf,
  type CheckinRow,
  type ProofRow,
} from '@/lib/services/readModel';
import {
  eventForProofDate,
  isProofDateClosed,
  isScheduledOn,
  issueNoFor,
  proofDateFor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import { computeSeasonLeague, type LeagueMemberInput } from '@/lib/scoring/league';
import { countsForStreak, evaluateUserStreakState, type StreakDayInput } from '@/lib/scoring/streak';

const EVERY_DAY: readonly boolean[] = [true, true, true, true, true, true, true];

function roundTo(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round((value + Number.EPSILON) * f) / f;
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[skillOverview] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not load your skill right now. Please try again.');
}

export async function getSkillOverview(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<SkillOverviewResponse> {
  const { skill, plan } = await getActiveSkillAndPlan(userId, admin);
  if (!skill || !plan) {
    throw new AppError('conflict', 'Finish onboarding before opening your skill tracker.');
  }
  const mappedSkill: Skill = skill;
  const mappedPlan: HabitPlan = plan;

  const proofDate = proofDateFor(now);
  const seasonDates = seasonProofDatesFor(proofDate);
  const seasonSet = new Set(seasonDates);
  const seasonStart = seasonDates[0];
  const seasonEnd = seasonDates[seasonDates.length - 1];

  const { data: proofsData, error: proofsError } = await admin
    .from('proofs')
    .select(PROOF_COLUMNS)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (proofsError) dbFail('proofs', proofsError);
  const allProofs = (proofsData ?? []) as ProofRow[];
  const seasonProofs = allProofs.filter((p) => seasonSet.has(p.proof_date));

  const { data: checkinsData, error: checkinsError } = await admin
    .from('checkins')
    .select(CHECKIN_COLUMNS)
    .eq('user_id', userId)
    .gte('proof_date', seasonStart)
    .lte('proof_date', seasonEnd);
  if (checkinsError) dbFail('checkins', checkinsError);
  const checkins = (checkinsData ?? []) as CheckinRow[];
  const checkinById = new Map(checkins.map((c) => [c.id, c]));
  const checkinByDate = new Map(checkins.map((c) => [c.proof_date, c]));

  const growthByProof = growthTilesForProofs(seasonProofs);

  /* ---------------- Stats (independent recompute via scoring engine) ---------------- */

  const seasonLeagueProofs = seasonProofs.map((row) => {
    const checkin = checkinById.get(row.checkin_id) ?? checkinByDate.get(row.proof_date) ?? null;
    const checks = mapChecksFromRow(row);
    return {
      id: row.id,
      proofDate: row.proof_date,
      sequence: Date.parse(row.created_at) || 0,
      status: row.status,
      mode: proofModeOf(row, checkin),
      score: numeric(row.performance_score) ?? 0,
      checks: checksTupleOf(checks),
      minutes: Number(checkin?.logged_minutes ?? 0),
    };
  });
  const memberInput: LeagueMemberInput = {
    id: userId,
    plan: { daysOfWeek: mappedPlan.daysOfWeek, minutesTarget: mappedPlan.minutesTarget },
    proofs: seasonLeagueProofs,
  };
  const league = computeSeasonLeague({
    asOf: proofDate,
    includeAsOfDay: isProofDateClosed(proofDate, now),
    members: [memberInput],
  });
  const member = league.members[0];

  const scoredSeasonProofs = seasonProofs.filter((p) => p.status === 'scored' && !p.is_bonus);
  const effectiveScores = scoredSeasonProofs.map((p) => {
    const mode = proofModeOf(p, checkinById.get(p.checkin_id) ?? null);
    const raw = numeric(p.performance_score) ?? 0;
    return mode === 'rescue' ? Math.min(raw, 6.0) : raw;
  });
  const proofQuality =
    effectiveScores.length > 0
      ? roundTo(effectiveScores.reduce((a, b) => a + b, 0) / effectiveScores.length, 2)
      : null;

  const streakDays: StreakDayInput[] = allProofs.map((row) => ({
    proofDate: row.proof_date,
    validProof: countsForStreak(row.status, proofModeOf(row)),
    technicalPending: row.status === 'failed' && row.error_code !== 'discarded_take',
  }));
  const streakResult = evaluateUserStreakState({
    now,
    plan: { daysOfWeek: mappedPlan.daysOfWeek },
    days: streakDays,
  });

  const includeAsOfDay = isProofDateClosed(proofDate, now);
  const endDate = includeAsOfDay ? proofDate : addDaysLocal(proofDate, -1);
  const plannedEnded = seasonDates.filter((d) => d <= endDate && isScheduledOn(d, mappedPlan.daysOfWeek)).length;

  const stats: SkillStats = {
    proofQuality,
    growthIndex: member.anchor === null ? null : roundTo(member.growthIndex, 4),
    consistency: plannedEnded === 0 ? null : roundTo(member.consistency, 4),
    totalMinutes: scoredSeasonProofs.reduce((sum, p) => {
      const c = checkinById.get(p.checkin_id) ?? checkinByDate.get(p.proof_date) ?? null;
      return sum + Number(c?.logged_minutes ?? 0);
    }, 0),
    proofsFull: scoredSeasonProofs.filter((p) => proofModeOf(p, checkinById.get(p.checkin_id) ?? null) === 'full').length,
    proofsRescue: scoredSeasonProofs.filter((p) => proofModeOf(p, checkinById.get(p.checkin_id) ?? null) === 'rescue').length,
    currentStreak: streakResult.currentStreak,
  };

  /* ---------------- Practice log (Season days up to today, newest first) ---------------- */

  const proofsByDate = new Map<string, ProofRow[]>();
  for (const row of seasonProofs) {
    const list = proofsByDate.get(row.proof_date) ?? [];
    list.push(row);
    proofsByDate.set(row.proof_date, list);
  }

  const { data: cardsData } = await admin
    .from('share_cards')
    .select('id, proof_id')
    .eq('user_id', userId);
  const cardByProof = new Map<string, { cardId: string; url: string }>();
  for (const card of (cardsData ?? []) as { id: string; proof_id: string }[]) {
    cardByProof.set(card.proof_id, { cardId: card.id, url: `${getEnv().appUrl}${PAGES.share(card.id)}` });
  }

  const logDates = seasonDates.filter((d) => d <= proofDate).sort((a, b) => (a < b ? 1 : -1));
  const practiceLog: PracticeLogEntry[] = logDates.map((date) => {
    const rows = proofsByDate.get(date) ?? [];
    const checkin = checkinByDate.get(date) ?? null;
    const scored = rows.find((r) => r.status === 'scored') ?? null;
    const needsWitness = rows.find((r) => r.status === 'needs_witness') ?? null;
    const voidRow = rows.find((r) => r.status === 'void') ?? null;
    const rejected = rows.find((r) => r.status === 'rejected') ?? null;
    const techPending = rows.find((r) => r.status === 'failed' && r.error_code !== 'discarded_take') ?? null;
    const inFlight = rows.find((r) => ['uploaded', 'transcribing', 'phase_a', 'awaiting_answer', 'scoring'].includes(r.status)) ?? null;

    let row: ProofRow | null = scored ?? needsWitness ?? voidRow ?? rejected ?? techPending ?? inFlight;
    let status: PracticeLogStatus;
    if (row) {
      if (row.status === 'scored') status = 'scored';
      else if (row.status === 'needs_witness') status = 'needs_witness';
      else if (row.status === 'void') status = 'void';
      else if (row.status === 'rejected') status = 'rejected';
      else if (row.status === 'failed') status = 'technical_pending';
      else status = 'pending';
    } else if (!isScheduledOn(date, mappedPlan.daysOfWeek)) {
      status = 'rest';
    } else if (date === proofDate) {
      status = 'pending';
    } else {
      status = 'missed';
    }

    if (!row) {
      return {
        proofId: null,
        proofDate: date,
        issueNo: issueNoFor(date),
        event: eventForProofDate(date),
        dayStatus: status,
        loggedMinutes: null,
        isRescue: false,
        isBonus: false,
        isBaseline: false,
        proofScore: null,
        capped: false,
        grid: null,
        checks: null,
        uncertain: null,
        transcript: null,
        feedback: null,
        audio: { available: false, seconds: null },
        shareCard: null,
      };
    }

    const proofCheckin = checkinById.get(row.checkin_id) ?? checkin;
    const mode = proofModeOf(row, proofCheckin);
    const checks = mapChecksFromRow(row);
    const proofScore = row.status === 'scored' ? numeric(row.performance_score) : null;
    const grid =
      row.status === 'scored' || asRecord(row.grid_json)
        ? buildProofGrid(row, proofCheckin, mappedPlan, checks, growthByProof.get(row.id))
        : null;
    return {
      proofId: row.id,
      proofDate: date,
      issueNo: row.issue_no || issueNoFor(date),
      event: row.event_type,
      dayStatus: status,
      loggedMinutes: proofCheckin ? Number(proofCheckin.logged_minutes) : null,
      isRescue: mode === 'rescue',
      isBonus: mode === 'bonus',
      isBaseline: row.is_baseline === true && row.status === 'scored',
      proofScore,
      capped: isRescueCapped(mode, checks, proofScore),
      grid,
      checks: checks ?? null,
      uncertain: mapUncertainFromRow(row, checks),
      transcript: row.transcript ?? null,
      feedback: row.status === 'scored' ? mapFeedbackFromRow(row) : null,
      audio: {
        available: Boolean(row.audio_path || row.answer_audio_path || row.question_audio_path),
        seconds: numeric(row.audio_seconds),
      },
      shareCard: cardByProof.get(row.id) ?? null,
    };
  });

  /* ---------------- Notebook ---------------- */

  const { data: notebookData, error: notebookError } = await admin
    .from('notebook_entries')
    .select('id, proof_id, title, status, updated_at, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (notebookError) {
    console.error('[skillOverview] notebook read failed', { code: notebookError.code });
  }
  const notebookRows = (notebookData ?? []) as {
    id: string;
    proof_id: string;
    title: string;
    status: NotebookStatus;
    updated_at: string;
    created_at: string;
  }[];
  const notebookProofIds = notebookRows.map((n) => n.proof_id);
  let notebookProofs = new Map<string, { event_type: EventType; proof_date: string }>();
  if (notebookProofIds.length > 0) {
    const { data: nbProofs } = await admin
      .from('proofs')
      .select('id, event_type, proof_date')
      .in('id', notebookProofIds);
    notebookProofs = new Map(
      ((nbProofs ?? []) as { id: string; event_type: EventType; proof_date: string }[]).map((p) => [
        p.id,
        { event_type: p.event_type, proof_date: p.proof_date },
      ]),
    );
  }
  const notebook: NotebookEntry[] = notebookRows.flatMap((entry) => {
    const proof = notebookProofs.get(entry.proof_id);
    if (!proof) return [];
    return [
      {
        id: entry.id,
        proofId: entry.proof_id,
        title: entry.title,
        status: entry.status,
        event: proof.event_type,
        proofDate: proof.proof_date,
        updatedAt: entry.updated_at,
      },
    ];
  });

  /* ---------------- 2-minute plan ---------------- */

  const latestScored = [...seasonProofs]
    .filter((p) => p.status === 'scored' && !p.is_bonus)
    .sort((a, b) => (a.proof_date === b.proof_date ? (a.created_at < b.created_at ? 1 : -1) : a.proof_date < b.proof_date ? 1 : -1))[0] ??
    [...allProofs]
      .filter((p) => p.status === 'scored' && !p.is_bonus)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))[0] ??
    null;
  const latestChecks = latestScored ? mapChecksFromRow(latestScored) : null;
  const feedbackRecord = latestScored ? asRecord(latestScored.feedback_json) : null;
  const perCheckRecord = asRecord(feedbackRecord?.perCheck);
  const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);
  const twoMinPlan = buildTwoMinPlan(
    mappedSkill,
    mappedPlan,
    latestScored
      ? {
          feedback: feedbackRecord
            ? {
                ollieLine: str(feedbackRecord.ollieLine),
                perCheck: perCheckRecord
                  ? {
                      evidence: str(perCheckRecord.evidence),
                      explain: str(perCheckRecord.explain),
                      struggle: str(perCheckRecord.struggle),
                    }
                  : null,
              }
            : null,
          quote: bestQuote(latestScored, latestChecks),
        }
      : null,
  );

  void EVENT_LABEL;
  void _checksTuple;
  void EVERY_DAY;
  void (null as unknown as ProofSummary);

  return {
    skill: mappedSkill,
    plan: mappedPlan,
    stats,
    practiceLog,
    notebook,
    twoMinPlan,
  };
}

function checksTupleOf(checks: ReturnType<typeof mapChecksFromRow>): [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2] {
  return [checks?.evidence.value ?? 0, checks?.explain.value ?? 0, checks?.struggle.value ?? 0];
}

function addDaysLocal(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
