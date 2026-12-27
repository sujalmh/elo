// Server-only daily practice check-in service.
// Multi-skill: a check-in is one practice log for one shelf skill on one Proof Day.
// One ranked (non-bonus) proof per day across all skills stays the fairness rail: once today's
// ranked proof is in, another skill's log is saved as extra practice only (no proof).
// Practice photos are optional and uploaded separately to the private `practice-photos` bucket.

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  PROOF_UPLOAD_CAP,
  type CheckinContextResponse,
  type CheckinRequest,
  type CheckinResponse,
  type ProofMode,
  type ProofSummary,
} from '@/lib/contracts';
import {
  CHECKIN_MINUTES_MAX,
  CHECKIN_MINUTES_MIN,
} from '@/lib/domain/types';
import { AppError } from '@/lib/domain/errors';
import { parseInput } from '@/lib/http';
import { requireActiveCrew } from '@/lib/authz';
import { createAdminClient } from '@/lib/supabase/admin';
import { getActiveSkillAndPlan, getSkillAndPlanById } from '@/lib/services/profiles';
import {
  MAX_PHOTO_BYTES,
  normalizeImageMime,
  photoExtensionForMime,
  signPracticePhoto,
  storePracticePhoto,
  type PracticePhotoInput,
} from '@/lib/services/photos';
import { mapProofSummary } from '@/lib/services/bootstrap';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';
import { cutoffAt, eventForProofDate, isScheduledOn, issueNoFor, proofDateFor } from '@/lib/scoring/calendar';
import { deriveCheckinMode, fullThreshold, showUpTile } from '@/lib/scoring/proofScore';

export const checkinSchema = z
  .object({
    minutes: z.number().int().min(CHECKIN_MINUTES_MIN).max(CHECKIN_MINUTES_MAX),
    note: z.string().trim().max(280).optional(),
    skillId: z.string().uuid().optional(),
    bonus: z.boolean().optional(),
    rescue: z.boolean().optional(),
    readingEntryId: z.string().uuid().optional(),
  })
  .strict() satisfies z.ZodType<CheckinRequest>;

interface CheckinRow {
  id: string;
  user_id: string;
  skill_id: string;
  proof_date: string;
  mode: string;
  is_bonus: boolean;
  logged_minutes: number;
  log_note: string | null;
  photo_path: string | null;
  reading_entry_id?: string | null;
  re_record_used: boolean;
  created_at: string;
}

const CHECKIN_FULL_COLUMNS =
  'id, user_id, skill_id, proof_date, mode, is_bonus, logged_minutes, log_note, photo_path, reading_entry_id, re_record_used, created_at';

const PROOF_SUMMARY_COLUMNS =
  'id, checkin_id, user_id, crew_id, issue_no, proof_date, event_type, is_baseline, is_bonus, is_rescue, attempt_no, re_record_used, status, error_code, transcript, performance_score, checks_json, grid_json, uncertain_json, created_at, scored_at';

/** Proof states that do NOT use today's single ranked slot. */
const RANKED_SLOT_FREE = ['void', 'rejected', 'failed', 'draft'] as const;

function logFailure(scope: string, error: { code?: string; message?: string }): void {
  console.error(`[checkins] ${scope} failed`, { code: error.code, message: error.message });
}

function isUniqueCheckinViolation(error: { code?: string; message?: string }): boolean {
  return error.code === '23505' || (error.message ?? '').includes('checkins_one_per_skill_day');
}

/** Validate a practice photo before creating anything so a bad image never costs the log. */
export function validatePracticePhoto(photo: PracticePhotoInput): string {
  const ext = photoExtensionForMime(photo.mime);
  if (!ext) {
    throw new AppError('unsupported_mime', 'Add a JPG, PNG or WebP practice photo.', { status: 415 });
  }
  if (photo.bytes.byteLength <= 0) {
    throw AppError.validation('That photo was empty. Try another one.');
  }
  if (photo.bytes.byteLength > MAX_PHOTO_BYTES) {
    throw new AppError('file_too_large', 'That photo is over the 4 MB limit. Pick a smaller one.', { status: 413 });
  }
  return ext;
}

export async function createCheckin(
  userId: string,
  input: CheckinRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
  photo?: PracticePhotoInput | null,
): Promise<CheckinResponse> {
  const data = parseInput(checkinSchema, input, 'Check-in');

  // Validate photo BEFORE creating anything so a bad image never costs the practice log.
  if (photo) validatePracticePhoto(photo);

  // Active Crew membership is required to check in.
  await requireActiveCrew(userId, admin);

  const { skill, plan } = await getActiveSkillAndPlan(userId, admin, data.skillId);
  if (!skill || !plan) {
    throw new AppError('conflict', 'Finish onboarding before you check in.');
  }

  const proofDate = proofDateFor(now);
  const isScheduled = isScheduledOn(proofDate, plan.daysOfWeek);
  const threshold = fullThreshold(plan.minutesTarget);
  const note = data.note && data.note.length > 0 ? data.note : null;
  const wantsBonus = data.bonus === true;

  // One practice log per skill per Proof Day.
  const { data: existing, error: existingError } = await admin
    .from('checkins')
    .select('id')
    .eq('user_id', userId)
    .eq('proof_date', proofDate)
    .eq('skill_id', skill.id)
    .maybeSingle();
  if (existingError) {
    logFailure('existing read', existingError);
    throw AppError.internal('We could not save your check-in. Please try again.');
  }
  if (existing) {
    throw new AppError('already_checked_in', `You already logged ${skill.name} today. Your practice is set.`);
  }

  // Fairness rail: one active ranked proof per day across all skills. Extra practice logs are fine.
  const { data: todayProofsData, error: todayProofsError } = await admin
    .from('proofs')
    .select('id, checkin_id, is_bonus, status')
    .eq('user_id', userId)
    .eq('proof_date', proofDate);
  if (todayProofsError) {
    logFailure('today proofs read', todayProofsError);
    throw AppError.internal('We could not save your check-in. Please try again.');
  }
  const rankedProofToday = ((todayProofsData ?? []) as Array<{
    id: string;
    checkin_id: string;
    is_bonus: boolean | null;
    status: string;
  }>).some(
    (row) => row.is_bonus !== true && !(RANKED_SLOT_FREE as readonly string[]).includes(row.status),
  );

  let mode: 'full' | 'rescue';
  let isBonus = false;
  let showUp: 0 | 1 | 2;
  const isExtraPractice = rankedProofToday;

  if (rankedProofToday) {
    // Today's ranked proof is already in: this log is extra practice only (never a bonus proof).
    if (!isScheduled && !wantsBonus) {
      throw new AppError(
        'not_scheduled',
        `${skill.name} is resting today. Enjoy it, or try optional Bonus practice.`,
      );
    }
    if (isScheduled) {
      mode = deriveCheckinMode({
        minutes: data.minutes,
        targetMinutes: plan.minutesTarget,
        rescueRequested: data.rescue === true,
      });
      showUp = showUpTile(mode, data.minutes, plan.minutesTarget) as 0 | 1 | 2;
    } else {
      mode = 'full';
      showUp = 0;
    }
  } else if (wantsBonus) {
    if (isScheduled) {
      throw AppError.validation('Bonus practice is only for a skill that rests today.');
    }
    mode = 'full';
    isBonus = true;
    // Bonus never counts for Show Up, streak, board or League.
    showUp = 0;
  } else {
    if (!isScheduled) {
      throw new AppError(
        'not_scheduled',
        `${skill.name} is resting today. Enjoy it, or try optional Bonus practice.`,
      );
    }
    mode = deriveCheckinMode({
      minutes: data.minutes,
      targetMinutes: plan.minutesTarget,
      rescueRequested: data.rescue === true,
    });
    showUp = showUpTile(mode, data.minutes, plan.minutesTarget) as 0 | 1 | 2;
  }

  // Optional Reading book context: must be an owned book on this Reading skill's shelf.
  let readingEntryId: string | null = null;
  if (data.readingEntryId) {
    const { data: readingData, error: readingError } = await admin
      .from('reading_entries')
      .select('id, user_id, skill_id')
      .eq('id', data.readingEntryId)
      .eq('user_id', userId)
      .maybeSingle();
    if (readingError) {
      logFailure('reading entry read', readingError);
      throw AppError.internal('We could not save your check-in. Please try again.');
    }
    const readingEntry = readingData as { id: string; user_id: string; skill_id: string } | null;
    if (!readingEntry) {
      throw AppError.validation('Pick a book from your Reading shelf.');
    }
    if (readingEntry.skill_id !== skill.id) {
      throw AppError.validation('That book belongs to a different skill. Log Reading from your Reading skill.');
    }
    readingEntryId = readingEntry.id;
  }

  const { data: inserted, error: insertError } = await admin
    .from('checkins')
    .insert({
      user_id: userId,
      skill_id: skill.id,
      proof_date: proofDate,
      mode,
      is_bonus: isBonus,
      logged_minutes: data.minutes,
      log_note: note,
      reading_entry_id: readingEntryId,
    })
    .select(CHECKIN_FULL_COLUMNS)
    .single();

  if (insertError) {
    if (isUniqueCheckinViolation(insertError)) {
      throw new AppError('already_checked_in', `You already logged ${skill.name} today. Your practice is set.`);
    }
    logFailure('create', insertError);
    throw AppError.internal('We could not save your check-in. Please try again.');
  }

  const checkin = inserted as CheckinRow;

  // Optional inline photo (backwards-compatible multipart POST /api/checkins).
  let photoUrl: string | null = null;
  if (photo) {
    const stored = await storePracticePhoto(admin, {
      userId,
      proofDate,
      checkinId: checkin.id,
      photo,
    });
    if (stored) {
      const { error: photoError } = await admin
        .from('checkins')
        .update({ photo_path: stored.path })
        .eq('id', checkin.id)
        .eq('user_id', userId);
      if (photoError) logFailure('photo attach', photoError);
      photoUrl = stored.url;
    }
  }

  const { data: counter, error: counterError } = await admin
    .from('upload_counters')
    .select('proof_audio_uploads')
    .eq('user_id', userId)
    .eq('proof_date', proofDate)
    .maybeSingle();
  if (counterError) logFailure('counter read', counterError);
  const uploadsUsed = Number((counter as { proof_audio_uploads?: number } | null)?.proof_audio_uploads ?? 0);

  return {
    checkinId: checkin.id,
    proofDate,
    mode: checkin.mode === 'rescue' ? 'rescue' : 'full',
    isBonus: checkin.is_bonus === true,
    fullThreshold: threshold,
    showUp,
    cutoffAt: cutoffAt(proofDate).toISOString(),
    uploadsRemaining: Math.max(0, PROOF_UPLOAD_CAP - uploadsUsed),
    skillId: skill.id,
    skillName: skill.name,
    isExtraPractice,
    photoUrl,
  };
}

/* ------------------------------------------------------------------ */
/* Recorder context (GET /api/checkins/:id)                             */
/* ------------------------------------------------------------------ */

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function pickCurrentProof(
  rows: Array<Parameters<typeof mapProofSummary>[0]>,
): Parameters<typeof mapProofSummary>[0] | null {
  // Latest non-void/non-failed row (scored, needs_witness, awaiting_answer, rejected, in-flight, draft),
  // else the latest technical `failed` row when no live replacement exists. Discarded takes never surface.
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (row.status !== 'void' && row.status !== 'failed') return row;
  }
  for (let i = rows.length - 1; i >= 0; i -= 1) {
    const row = rows[i];
    if (row.status === 'failed' && row.error_code !== 'discarded_take') return row;
  }
  return null;
}

export async function getCheckinContext(
  userId: string,
  checkinId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<CheckinContextResponse> {
  if (!isUuid(checkinId)) throw AppError.notFound("We couldn't find that practice log.");
  const { data, error } = await admin
    .from('checkins')
    .select(CHECKIN_FULL_COLUMNS)
    .eq('id', checkinId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    logFailure('context read', error);
    throw AppError.internal('We could not load your practice log. Please try again.');
  }
  const row = data as CheckinRow | null;
  if (!row) throw AppError.notFound("We couldn't find that practice log.");

  const entry = await getSkillAndPlanById(userId, row.skill_id, admin);
  if (!entry) {
    throw new AppError('proof_state_invalid', 'Finish onboarding before recording your proof.');
  }
  const [photoUrl, anchor] = await Promise.all([
    signPracticePhoto(admin, row.photo_path),
    getSeasonAnchor(userId, admin),
  ]);

  const { data: proofData, error: proofError } = await admin
    .from('proofs')
    .select(PROOF_SUMMARY_COLUMNS)
    .eq('checkin_id', row.id)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (proofError) logFailure('context proof read', proofError);
  const proofRows = (proofData ?? []) as Array<Parameters<typeof mapProofSummary>[0]>;
  const existingRow = pickCurrentProof(proofRows);
  const existingProof: ProofSummary | null = existingRow ? mapProofSummary(existingRow) : null;

  let readingContext = null;
  if (row.reading_entry_id) {
    const { data: readingData } = await admin
      .from('reading_entries')
      .select('title, authors, current_page, total_pages')
      .eq('id', row.reading_entry_id)
      .eq('user_id', userId)
      .maybeSingle();
    const readingRow = readingData as {
      title: string;
      authors: string[] | null;
      current_page: number;
      total_pages: number | null;
    } | null;
    if (readingRow) {
      readingContext = {
        title: readingRow.title,
        authors: readingRow.authors ?? [],
        progressPct:
          readingRow.total_pages && readingRow.total_pages > 0
            ? Math.round((Math.min(readingRow.current_page, readingRow.total_pages) / readingRow.total_pages) * 100)
            : null,
      };
    }
  }

  const mode: ProofMode = row.is_bonus ? 'bonus' : row.mode === 'rescue' ? 'rescue' : 'full';
  return {
    reading: readingContext,
    checkin: {
      id: row.id,
      proofDate: row.proof_date,
      mode: row.mode === 'rescue' ? 'rescue' : 'full',
      isBonus: row.is_bonus === true,
      loggedMinutes: Number(row.logged_minutes),
      logNote: row.log_note,
      photoUrl,
      skillId: row.skill_id,
    },
    skill: entry.skill,
    plan: entry.plan,
    event: eventForProofDate(anchor, row.proof_date),
    issueNo: issueNoFor(anchor, row.proof_date),
    mode,
    existingProof,
  };
}

/* ------------------------------------------------------------------ */
/* Practice photo (POST/GET /api/checkins/:id/photo)                     */
/* ------------------------------------------------------------------ */

export interface CheckinPhotoResult {
  photoUrl: string | null;
}

/**
 * Attach or replace the optional practice photo for an owned check-in.
 * Invalid files (MIME/size) throw 415/413; storage failures are non-fatal and return `{ photoUrl: null }`.
 */
export async function setCheckinPhoto(
  userId: string,
  checkinId: string,
  photo: PracticePhotoInput,
  admin: SupabaseClient = createAdminClient(),
): Promise<CheckinPhotoResult> {
  if (!isUuid(checkinId)) throw AppError.notFound("We couldn't find that practice log.");
  validatePracticePhoto(photo);

  const { data, error } = await admin
    .from('checkins')
    .select('id, user_id, proof_date, photo_path')
    .eq('id', checkinId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    logFailure('photo checkin read', error);
    throw AppError.internal('We could not save your photo right now. Please try again.');
  }
  const row = data as { id: string; user_id: string; proof_date: string; photo_path: string | null } | null;
  if (!row) throw AppError.notFound("We couldn't find that practice log.");

  const stored = await storePracticePhoto(admin, {
    userId,
    proofDate: row.proof_date,
    checkinId: row.id,
    photo,
  });
  if (!stored) return { photoUrl: null };

  const { error: updateError } = await admin
    .from('checkins')
    .update({ photo_path: stored.path })
    .eq('id', row.id)
    .eq('user_id', userId);
  if (updateError) {
    logFailure('photo attach', updateError);
    return { photoUrl: null };
  }

  // Best-effort: remove the previous object when replacing with a different extension/path.
  if (row.photo_path && row.photo_path !== stored.path) {
    try {
      await admin.storage.from('practice-photos').remove([row.photo_path]);
    } catch {
      // Old object cleanup is best-effort only.
    }
  }
  return { photoUrl: stored.url };
}

/** Current signed practice photo URL for an owned check-in (null when none). */
export async function getCheckinPhoto(
  userId: string,
  checkinId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<CheckinPhotoResult> {
  if (!isUuid(checkinId)) throw AppError.notFound("We couldn't find that practice log.");
  const { data, error } = await admin
    .from('checkins')
    .select('id, photo_path')
    .eq('id', checkinId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    logFailure('photo read', error);
    throw AppError.internal('We could not load that photo right now. Please try again.');
  }
  const row = data as { id: string; photo_path: string | null } | null;
  if (!row) throw AppError.notFound("We couldn't find that practice log.");
  return { photoUrl: await signPracticePhoto(admin, row.photo_path) };
}

/** MIME helper re-exported for route parsing. */
export function photoMimeFor(file: { type?: string | null; name?: string | null }): string {
  const raw = normalizeImageMime(file.type);
  if (raw) return raw;
  const name = String(file.name ?? '').toLowerCase();
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}
