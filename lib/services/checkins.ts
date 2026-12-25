// Server-only daily check-in service (creates the one check-in per Proof Day).
// Server derives the Proof Day, whether today is a scheduled day, full vs Rescue mode, the
// full threshold, the Show Up tile and the upload countdown. The client sends only minutes
// and optional intent flags (`rescue`, `bonus`).

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  PROOF_UPLOAD_CAP,
  type CheckinRequest,
  type CheckinResponse,
} from '@/lib/contracts';
import {
  CHECKIN_MINUTES_MAX,
  CHECKIN_MINUTES_MIN,
} from '@/lib/domain/types';
import { AppError } from '@/lib/domain/errors';
import { parseInput } from '@/lib/http';
import { requireActiveCrew } from '@/lib/authz';
import { createAdminClient } from '@/lib/supabase/admin';
import { getActiveSkillAndPlan } from '@/lib/services/profiles';
import { cutoffAt, isScheduledOn, proofDateFor } from '@/lib/scoring/calendar';
import { deriveCheckinMode, fullThreshold, showUpTile } from '@/lib/scoring/proofScore';

export const checkinSchema = z
  .object({
    minutes: z.number().int().min(CHECKIN_MINUTES_MIN).max(CHECKIN_MINUTES_MAX),
    note: z.string().trim().max(280).optional(),
    bonus: z.boolean().optional(),
    rescue: z.boolean().optional(),
  })
  .strict() satisfies z.ZodType<CheckinRequest>;

interface CheckinRow {
  id: string;
  proof_date: string;
  mode: string;
  is_bonus: boolean;
  logged_minutes: number;
  log_note: string | null;
}

function logFailure(scope: string, error: { code?: string; message?: string }): void {
  console.error(`[checkins] ${scope} failed`, { code: error.code, message: error.message });
}

function isUniqueCheckinViolation(error: { code?: string; message?: string }): boolean {
  return error.code === '23505' || (error.message ?? '').includes('checkins_one_per_day');
}

export async function createCheckin(
  userId: string,
  input: CheckinRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<CheckinResponse> {
  const data = parseInput(checkinSchema, input, 'Check-in');

  // Active Crew membership is required to check in (architecture §6.1 / contracts).
  const crew = await requireActiveCrew(userId, admin);
  void crew;

  const { skill, plan } = await getActiveSkillAndPlan(userId, admin);
  if (!skill || !plan) {
    throw new AppError('conflict', 'Finish onboarding before you check in.');
  }

  const proofDate = proofDateFor(now);
  const isScheduled = isScheduledOn(proofDate, plan.daysOfWeek);
  const threshold = fullThreshold(plan.minutesTarget);
  const note = data.note && data.note.length > 0 ? data.note : null;
  const wantsBonus = data.bonus === true;

  let mode: 'full' | 'rescue';
  let isBonus = false;
  let showUp: 0 | 1 | 2;

  if (wantsBonus) {
    if (isScheduled) {
      throw AppError.validation('Bonus practice is only for planned rest days.');
    }
    mode = 'full';
    isBonus = true;
    // Bonus never counts for Show Up, streak, board or League (product-spec §6.6).
    showUp = 0;
  } else {
    if (!isScheduled) {
      throw new AppError('not_scheduled', 'Today is a planned rest day. Enjoy it, or try optional Bonus practice.');
    }
    mode = deriveCheckinMode({
      minutes: data.minutes,
      targetMinutes: plan.minutesTarget,
      rescueRequested: data.rescue === true,
    });
    showUp = showUpTile(mode, data.minutes, plan.minutesTarget) as 0 | 1 | 2;
  }

  // One check-in per Proof Day (also enforced by checkins_one_per_day; quick pre-check for a clean 409).
  const { data: existing, error: existingError } = await admin
    .from('checkins')
    .select('id')
    .eq('user_id', userId)
    .eq('proof_date', proofDate)
    .maybeSingle();
  if (existingError) {
    logFailure('existing read', existingError);
    throw AppError.internal('We could not save your check-in. Please try again.');
  }
  if (existing) {
    throw new AppError('already_checked_in', 'You already checked in today. Your practice for today is set.');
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
    })
    .select('id, proof_date, mode, is_bonus, logged_minutes, log_note')
    .single();

  if (insertError) {
    if (isUniqueCheckinViolation(insertError)) {
      throw new AppError('already_checked_in', 'You already checked in today. Your practice for today is set.');
    }
    logFailure('create', insertError);
    throw AppError.internal('We could not save your check-in. Please try again.');
  }

  const checkin = inserted as CheckinRow;

  const { data: counter, error: counterError } = await admin
    .from('upload_counters')
    .select('proof_audio_uploads')
    .eq('user_id', userId)
    .eq('proof_date', proofDate)
    .maybeSingle();
  if (counterError) {
    // The counter row is created lazily on first upload; failing to read it must not fail check-in.
    logFailure('counter read', counterError);
  }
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
  };
}
