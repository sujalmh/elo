// Skill tracker overview (multi-skill): stats, weekly bar data, practice log with optional
// photos/notes, Ollie's Notebook and the 2-minute plan for ONE shelf skill (selected by default
// or `?skillId=`). Server-only read model; derived on every read from stored rows.

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  PAGES,
  type EventType,
  type HabitPlan,
  type NotebookEntry,
  type NotebookStatus,
  type PracticeLogEntry,
  type PracticeLogStatus,
  type Skill,
  type SkillOverviewResponse,
  type SkillStats,
  type SkillWeeklySummary,
} from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { getEnv } from '@/lib/env';
import { createAdminClient } from '@/lib/supabase/admin';
import { getSkillEloForSkill } from '@/lib/services/skillRatings';
import { getActiveSkillAndPlan } from '@/lib/services/profiles';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';
import { buildTwoMinPlan } from '@/lib/services/plan';
import { signPracticePhotos } from '@/lib/services/photos';
import {
  PROOF_COLUMNS,
  asRecord,
  bestQuote,
  buildProofGrid,
  growthTilesForProofs,
  isRescueCapped,
  mapChecksFromRow,
  mapFeedbackFromRow,
  mapUncertainFromRow,
  numeric,
  proofModeOf,
  type ProofRow,
} from '@/lib/services/readModel';
import {
  addDays,
  eventForProofDate,
  isProofDateClosed,
  isScheduledOn,
  issueNoFor,
  proofDateFor,
  seasonProofDatesFor,
} from '@/lib/scoring/calendar';
import { computeSeasonLeague, type LeagueMemberInput } from '@/lib/scoring/league';
import { countsForStreak, evaluateUserStreakState, type StreakDayInput } from '@/lib/scoring/streak';

const CHECKIN_COLUMNS_FULL =
  'id, user_id, skill_id, proof_date, mode, is_bonus, logged_minutes, log_note, photo_path, re_record_used, created_at';

interface CheckinRowFull {
  id: string;
  user_id: string;
  skill_id: string;
  proof_date: string;
  mode: 'full' | 'rescue';
  is_bonus: boolean;
  logged_minutes: number;
  log_note: string | null;
  photo_path: string | null;
  re_record_used: boolean;
  created_at: string;
}

/** Proof states that never hold / count as today's ranked activity. */
const RANKED_SLOT_FREE = ['void', 'rejected', 'failed', 'draft'] as const;
const IN_FLIGHT_STATUSES = ['uploaded', 'transcribing', 'phase_a', 'awaiting_answer', 'scoring'] as const;

function roundTo(value: number, digits: number): number {
  const f = 10 ** digits;
  return Math.round((value + Number.EPSILON) * f) / f;
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[skillOverview] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not load your skill right now. Please try again.');
}

function weekdayFor(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function emptyLogEntry(date: string, status: PracticeLogStatus, anchor: string): PracticeLogEntry {
  return {
    proofId: null,
    proofDate: date,
    issueNo: issueNoFor(anchor, date),
    event: eventForProofDate(anchor, date),
    dayStatus: status,
    loggedMinutes: null,
    note: null,
    photoUrl: null,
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

export async function getSkillOverview(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
  requestedSkillId?: string | null,
): Promise<SkillOverviewResponse> {
  const { skill, plan } = await getActiveSkillAndPlan(userId, admin, requestedSkillId);
  if (!skill || !plan) {
    throw new AppError('conflict', 'Finish onboarding before opening your skill tracker.');
  }
  const mappedSkill: Skill = skill;
  const mappedPlan: HabitPlan = plan;

  const proofDate = proofDateFor(now);
  const seasonAnchor = await getSeasonAnchor(userId, admin);
  const seasonDates = seasonProofDatesFor(seasonAnchor, proofDate);
  const seasonSet = new Set(seasonDates);
  const seasonStart = seasonDates[0];
  const seasonEnd = seasonDates[seasonDates.length - 1];

  // Every practice log for THIS skill (any date up to today, so all-time totals work).
  const { data: checkinsData, error: checkinsError } = await admin
    .from('checkins')
    .select(CHECKIN_COLUMNS_FULL)
    .eq('user_id', userId)
    .eq('skill_id', skill.id)
    .lte('proof_date', proofDate)
    .order('proof_date', { ascending: true });
  if (checkinsError) dbFail('checkins', checkinsError);
  const checkins = (checkinsData ?? []) as CheckinRowFull[];
  const checkinById = new Map(checkins.map((c) => [c.id, c]));
  const checkinByDate = new Map(checkins.map((c) => [c.proof_date, c]));
  const checkinIds = checkins.map((c) => c.id);

  // Every proof belonging to THIS skill's check-ins.
  let allProofs: ProofRow[] = [];
  if (checkinIds.length > 0) {
    const { data: proofsData, error: proofsError } = await admin
      .from('proofs')
      .select(PROOF_COLUMNS)
      .eq('user_id', userId)
      .in('checkin_id', checkinIds)
      .order('created_at', { ascending: true });
    if (proofsError) dbFail('proofs', proofsError);
    allProofs = (proofsData ?? []) as ProofRow[];
  }
  const seasonProofs = allProofs.filter((p) => seasonSet.has(p.proof_date));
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
      checks: [
        checks?.evidence.value ?? 0,
        checks?.explain.value ?? 0,
        checks?.struggle.value ?? 0,
      ] as [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2],
      minutes: Number(checkin?.logged_minutes ?? 0),
    };
  });
  const memberInput: LeagueMemberInput = {
    id: userId,
    anchor: seasonAnchor,
    plan: { daysOfWeek: mappedPlan.daysOfWeek, minutesTarget: mappedPlan.minutesTarget },
    proofs: seasonLeagueProofs,
  };
  const league = computeSeasonLeague({
    asOf: proofDate,
    includeAsOfDay: isProofDateClosed(proofDate, now),
    anchor: seasonAnchor,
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
    anchor: seasonAnchor,
  });

  const includeAsOfDay = isProofDateClosed(proofDate, now);
  const endDate = includeAsOfDay ? proofDate : addDays(proofDate, -1);
  const plannedEnded = seasonDates.filter((d) => d <= endDate && isScheduledOn(d, mappedPlan.daysOfWeek)).length;
  const seasonCheckins = checkins.filter((c) => c.proof_date >= seasonStart && c.proof_date <= seasonEnd);

  const stats: SkillStats = {
    proofQuality,
    growthIndex: member.anchor === null ? null : roundTo(member.growthIndex, 4),
    consistency: plannedEnded === 0 ? null : roundTo(member.consistency, 4),
    totalMinutes: seasonCheckins.reduce((sum, c) => sum + Number(c.logged_minutes ?? 0), 0),
    proofsFull: scoredSeasonProofs.filter((p) => proofModeOf(p, checkinById.get(p.checkin_id) ?? null) === 'full').length,
    proofsRescue: scoredSeasonProofs.filter((p) => proofModeOf(p, checkinById.get(p.checkin_id) ?? null) === 'rescue').length,
    currentStreak: streakResult.currentStreak,
  };

  /* ---------------- Weekly bar data (last 7 Proof Days, oldest first) ---------------- */

  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(proofDate, i - 6));
  const proofDatesWithActivity = new Set(
    allProofs
      .filter((p) => p.is_bonus !== true && !(RANKED_SLOT_FREE as readonly string[]).includes(p.status))
      .map((p) => p.proof_date),
  );
  const weeklyDays = weekDates.map((date) => ({
    date,
    weekday: weekdayFor(date),
    minutes: checkins
      .filter((c) => c.proof_date === date)
      .reduce((sum, c) => sum + Number(c.logged_minutes ?? 0), 0),
    scheduled: isScheduledOn(date, mappedPlan.daysOfWeek),
    hasProof: proofDatesWithActivity.has(date),
  }));
  const weekly: SkillWeeklySummary = {
    days: weeklyDays,
    totalMinutes: weeklyDays.reduce((sum, day) => sum + day.minutes, 0),
    targetMinutes:
      mappedPlan.minutesTarget * weekDates.filter((date) => isScheduledOn(date, mappedPlan.daysOfWeek)).length,
    daysLogged: weeklyDays.filter((day) => day.minutes > 0).length,
    latestProofScore:
      scoredSeasonProofs.length > 0
        ? numeric(scoredSeasonProofs[scoredSeasonProofs.length - 1].performance_score)
        : null,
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

  const signedPhotos = await signPracticePhotos(
    admin,
    checkins.filter((c) => c.proof_date >= seasonStart).map((c) => c.photo_path),
  );

  const logDates = seasonDates.filter((d) => d <= proofDate).sort((a, b) => (a < b ? 1 : -1));
  const practiceLog: PracticeLogEntry[] = logDates.map((date) => {
    const rows = proofsByDate.get(date) ?? [];
    const checkin = checkinByDate.get(date) ?? null;
    const scored = rows.find((r) => r.status === 'scored') ?? null;
    const needsWitness = rows.find((r) => r.status === 'needs_witness') ?? null;
    const voidRow = rows.find((r) => r.status === 'void') ?? null;
    const rejected = rows.find((r) => r.status === 'rejected') ?? null;
    const techPending = rows.find((r) => r.status === 'failed' && r.error_code !== 'discarded_take') ?? null;
    const inFlight =
      rows.find((r) => (IN_FLIGHT_STATUSES as readonly string[]).includes(r.status)) ?? null;

    const row: ProofRow | null = scored ?? needsWitness ?? voidRow ?? rejected ?? techPending ?? inFlight;
    const photoUrl = checkin?.photo_path ? signedPhotos.get(checkin.photo_path) ?? null : null;

    if (!row) {
      if (checkin) {
        // Practice logged (with optional photo/note) without a proof — e.g. extra practice.
        return {
          ...emptyLogEntry(date, 'logged', seasonAnchor),
          loggedMinutes: Number(checkin.logged_minutes),
          note: checkin.log_note,
          photoUrl,
          isBonus: checkin.is_bonus === true,
          isRescue: checkin.mode === 'rescue',
        };
      }
      const status: PracticeLogStatus = !isScheduledOn(date, mappedPlan.daysOfWeek)
        ? 'rest'
        : date === proofDate
          ? 'pending'
          : 'missed';
      return emptyLogEntry(date, status, seasonAnchor);
    }

    let status: PracticeLogStatus;
    if (row.status === 'scored') status = 'scored';
    else if (row.status === 'needs_witness') status = 'needs_witness';
    else if (row.status === 'void') status = 'void';
    else if (row.status === 'rejected') status = 'rejected';
    else if (row.status === 'failed') status = 'technical_pending';
    else status = 'pending';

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
      issueNo: row.issue_no || issueNoFor(seasonAnchor, date),
      event: row.event_type,
      dayStatus: status,
      loggedMinutes: proofCheckin ? Number(proofCheckin.logged_minutes) : null,
      note: proofCheckin?.log_note ?? null,
      photoUrl: proofCheckin?.photo_path ? signedPhotos.get(proofCheckin.photo_path) ?? null : null,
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

  /* ---------------- Notebook (only this skill's proofs) ---------------- */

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
  const proofMetaById = new Map(
    allProofs.map((p) => [p.id, { event_type: p.event_type as EventType, proof_date: p.proof_date }]),
  );
  const notebook: NotebookEntry[] = notebookRows.flatMap((entry) => {
    const proof = proofMetaById.get(entry.proof_id);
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

  const latestScored =
    [...seasonProofs]
      .filter((p) => p.status === 'scored' && !p.is_bonus)
      .sort((a, b) =>
        a.proof_date === b.proof_date
          ? a.created_at < b.created_at
            ? 1
            : -1
          : a.proof_date < b.proof_date
            ? 1
            : -1,
      )[0] ??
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

  const elo = await getSkillEloForSkill(admin, userId, { id: mappedSkill.id, name: mappedSkill.name });

  return {
    skill: mappedSkill,
    plan: mappedPlan,
    stats,
    weekly,
    practiceLog,
    notebook,
    twoMinPlan,
    elo,
  };
}
