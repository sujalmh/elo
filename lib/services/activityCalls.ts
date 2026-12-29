// Server-only activity call reminder job logic (Sarvam Voice Agents Instant Outbound).
// Jobs are queued in `activity_call_jobs`; the cron claims due jobs atomically and dials only
// when SARVAM_VOICE_CALLS_ENABLED === '1'. No transcripts or recordings are ever stored.

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityRespondedVia,
  ActivityStatus,
  SarvamOutboundWebhookResponse,
} from '@/lib/contracts';
import {
  CALLBACKS_MAX,
  computeInitialCallAt,
  computeSnoozeCallAt,
  clampSnoozeMinutes,
  extractIntent,
  extractSnoozeMinutes,
  intentToResponse,
  mapProviderStatus,
  type CallJobKind,
  type CallJobStatus,
  type SnoozeMinutes,
} from '@/lib/domain/activityCalls';
import { AppError } from '@/lib/domain/errors';
import { getEnv } from '@/lib/env';
import {
  VOICE_CALL_MODEL,
  estimateVoiceCallCostInr,
  logUsage,
} from '@/lib/sarvam/client';
import { createAdminClient } from '@/lib/supabase/admin';
import { getContactRow, getContactRows, isContactCallable, type ContactRow } from '@/lib/services/contact';

export const ACTIVITY_COLUMNS =
  'id, kind, owner_user_id, crew_id, skill_id, title, note, starts_at, duration_minutes, call_reminder, call_lead_minutes, source, activity_date, created_by, cancelled_at, created_at, updated_at';

export const PARTICIPANT_COLUMNS =
  'activity_id, user_id, response, responded_at, responded_via, snooze_minutes, created_at, updated_at';

export const CALL_JOB_COLUMNS =
  'id, activity_id, user_id, kind, attempt_no, scheduled_for, status, provider, provider_attempt_id, provider_interaction_id, intent, snooze_minutes, duration_seconds, error_code, started_at, completed_at, created_at, updated_at';

export interface ActivityRow {
  id: string;
  kind: 'skill' | 'group';
  owner_user_id: string;
  crew_id: string | null;
  skill_id: string | null;
  title: string;
  note: string | null;
  starts_at: string;
  duration_minutes: number | null;
  call_reminder: boolean;
  call_lead_minutes: number;
  source: 'scheduled' | 'manual' | 'crew';
  activity_date: string | null;
  created_by: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ParticipantRow {
  activity_id: string;
  user_id: string;
  response: ActivityStatus | null;
  responded_at: string | null;
  responded_via: ActivityRespondedVia | null;
  snooze_minutes: number | null;
  created_at?: string;
  updated_at?: string;
}

export interface CallJobRow {
  id: string;
  activity_id: string;
  user_id: string;
  kind: CallJobKind;
  attempt_no: number;
  scheduled_for: string;
  status: CallJobStatus;
  provider: string;
  provider_attempt_id: string | null;
  provider_interaction_id: string | null;
  intent: string | null;
  snooze_minutes: number | null;
  duration_seconds: number | string | null;
  error_code: string | null;
  started_at: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[activityCalls] ${scope} failed`, { code: error?.code });
  throw AppError.internal('Could not update your call reminders. Try again.');
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* ------------------------------------------------------------------ */
/* Cancel helpers                                                       */
/* ------------------------------------------------------------------ */

/** Cancel all still-pending (`scheduled`) jobs for an activity (optionally only one user's). */
export async function cancelPendingActivityJobs(
  admin: SupabaseClient,
  activityId: string,
  userId?: string,
): Promise<void> {
  let query = admin
    .from('activity_call_jobs')
    .update({ status: 'cancelled' })
    .eq('activity_id', activityId)
    .eq('status', 'scheduled');
  if (userId) query = query.eq('user_id', userId);
  const { error } = await query;
  if (error) dbFail('cancel pending', error);
}

/** Cancel a user's pending jobs, optionally for one activity. */
export async function cancelPendingUserJobs(
  admin: SupabaseClient,
  userId: string,
  activityId?: string,
): Promise<void> {
  let query = admin
    .from('activity_call_jobs')
    .update({ status: 'cancelled' })
    .eq('user_id', userId)
    .eq('status', 'scheduled');
  if (activityId) query = query.eq('activity_id', activityId);
  const { error } = await query;
  if (error) dbFail('cancel user pending', error);
}

/** Cancel only pending snooze callbacks for an activity (reschedule invalidates them). */
export async function cancelPendingSnoozeJobs(admin: SupabaseClient, activityId: string): Promise<void> {
  const { error } = await admin
    .from('activity_call_jobs')
    .update({ status: 'cancelled' })
    .eq('activity_id', activityId)
    .eq('kind', 'snooze')
    .eq('status', 'scheduled');
  if (error) dbFail('cancel snoozes', error);
}

/* ------------------------------------------------------------------ */
/* Initial job sync                                                     */
/* ------------------------------------------------------------------ */

/**
 * Ensure the activity's pending initial reminder jobs match current eligibility:
 * - cancelled activity, call reminder off, no consent/phone, or outside window → pending job cancelled;
 * - pending participant with callable contact inside window → exactly one pending initial job at
 *   `startsAt − callLeadMinutes`;
 * - never re-arms a job that already dialed (no automatic retry).
 * Returns how many pending initial jobs are now ensured.
 */
export async function syncActivityCallJobs(
  admin: SupabaseClient,
  activityId: string,
  now: Date = new Date(),
): Promise<number> {
  const { data: actData, error: actErr } = await admin
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .eq('id', activityId)
    .maybeSingle();
  if (actErr) dbFail('activity read', actErr);
  const activity = (actData as ActivityRow | null) ?? null;
  if (!activity || activity.cancelled_at || !activity.call_reminder) {
    await cancelPendingActivityJobs(admin, activityId);
    return 0;
  }

  const initialAt = computeInitialCallAt(new Date(activity.starts_at), activity.call_lead_minutes);
  const { data: partData, error: partErr } = await admin
    .from('activity_participants')
    .select(PARTICIPANT_COLUMNS)
    .eq('activity_id', activityId);
  if (partErr) dbFail('participants read', partErr);
  const participants = (partData ?? []) as ParticipantRow[];

  const { data: jobData, error: jobErr } = await admin
    .from('activity_call_jobs')
    .select(CALL_JOB_COLUMNS)
    .eq('activity_id', activityId)
    .eq('kind', 'initial');
  if (jobErr) dbFail('initial jobs read', jobErr);
  const existingByUser = new Map<string, CallJobRow>();
  for (const job of (jobData ?? []) as CallJobRow[]) existingByUser.set(job.user_id, job);

  const contacts = await getContactRows(
    admin,
    participants.map((p) => p.user_id),
  );

  let ensured = 0;
  const nowIso = now.toISOString();
  for (const participant of participants) {
    const job = existingByUser.get(participant.user_id) ?? null;
    const eligible = participant.response === null && isContactCallable(contacts.get(participant.user_id));
    const target = eligible ? initialAt : null;

    if (!target) {
      if (job && job.status === 'scheduled') {
        const errorCode = eligible && !initialAt ? 'outside_window' : null;
        const { error } = await admin
          .from('activity_call_jobs')
          .update({ status: 'cancelled', error_code: errorCode })
          .eq('id', job.id)
          .eq('status', 'scheduled');
        if (error) dbFail('cancel ineligible', error);
      }
      continue;
    }

    const iso = target.toISOString();
    if (!job) {
      const { error } = await admin.from('activity_call_jobs').insert({
        activity_id: activityId,
        user_id: participant.user_id,
        kind: 'initial',
        attempt_no: 1,
        scheduled_for: iso,
        status: 'scheduled',
      });
      if (error && error.code !== '23505') dbFail('insert initial', error);
      ensured += 1;
    } else if (job.status === 'scheduled') {
      if (Date.parse(job.scheduled_for) !== target.getTime()) {
        const { error } = await admin
          .from('activity_call_jobs')
          .update({ scheduled_for: iso, error_code: null })
          .eq('id', job.id)
          .eq('status', 'scheduled');
        if (error) dbFail('reschedule initial', error);
      }
      ensured += 1;
    } else if (job.status === 'cancelled' && !job.provider_attempt_id && !job.started_at) {
      // Never dialed: safe to re-arm when consent/reminder is turned back on before the call time.
      const { error } = await admin
        .from('activity_call_jobs')
        .update({ status: 'scheduled', scheduled_for: iso, error_code: null, updated_at: nowIso })
        .eq('id', job.id)
        .eq('status', 'cancelled');
      if (error) dbFail('rearm initial', error);
      ensured += 1;
    }
    // dialing / terminal job → never auto-retry.
  }
  return ensured;
}

/** Re-sync all pending eligible activities for a user (called after a contact-settings change). */
export async function resyncUserCallJobs(
  admin: SupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const contact = await getContactRow(userId, admin);
  if (!isContactCallable(contact)) {
    await cancelPendingUserJobs(admin, userId);
    return 0;
  }
  const { data: partData, error: partErr } = await admin
    .from('activity_participants')
    .select('activity_id, response')
    .eq('user_id', userId);
  if (partErr) dbFail('user participants read', partErr);
  const pendingIds = ((partData ?? []) as Array<{ activity_id: string; response: string | null }>)
    .filter((row) => row.response === null)
    .map((row) => row.activity_id);
  if (pendingIds.length === 0) return 0;

  const horizon = new Date(now.getTime() - 60 * 60_000).toISOString();
  const { data: actData, error: actErr } = await admin
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .in('id', pendingIds)
    .eq('call_reminder', true)
    .is('cancelled_at', null)
    .gte('starts_at', horizon);
  if (actErr) dbFail('user activities read', actErr);
  let ensured = 0;
  for (const activity of (actData ?? []) as ActivityRow[]) {
    ensured += await syncActivityCallJobs(admin, activity.id, now);
  }
  return ensured;
}

/* ------------------------------------------------------------------ */
/* Snooze callback scheduling                                           */
/* ------------------------------------------------------------------ */

export type SnoozeReason = 'no_contact_consent' | 'outside_window' | 'max_callbacks' | null;

export interface SnoozeScheduleResult {
  scheduled: boolean;
  scheduledFor: string | null;
  snoozeMinutes: SnoozeMinutes;
  reason: SnoozeReason;
}

/**
 * Schedule (or record why we can't schedule) a snooze callback `now + snoozeMinutes` for one
 * activity/user. Rules: call reminder on, contact callable, fewer than 3 callbacks attempted,
 * callback instant still inside 08:00–21:30 IST (otherwise dropped).
 */
export async function scheduleSnoozeCallback(
  admin: SupabaseClient,
  input: { activityId: string; userId: string; snoozeMinutes?: number | null; now: Date },
): Promise<SnoozeScheduleResult> {
  const snooze = clampSnoozeMinutes(input.snoozeMinutes ?? undefined);
  const { data: actData, error: actErr } = await admin
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .eq('id', input.activityId)
    .maybeSingle();
  if (actErr) dbFail('snooze activity read', actErr);
  const activity = (actData as ActivityRow | null) ?? null;
  if (!activity || activity.cancelled_at || !activity.call_reminder) {
    return { scheduled: false, scheduledFor: null, snoozeMinutes: snooze, reason: null };
  }

  const contact = await getContactRow(input.userId, admin);
  if (!isContactCallable(contact)) {
    return { scheduled: false, scheduledFor: null, snoozeMinutes: snooze, reason: 'no_contact_consent' };
  }

  const { data: jobData, error: jobErr } = await admin
    .from('activity_call_jobs')
    .select(CALL_JOB_COLUMNS)
    .eq('activity_id', input.activityId)
    .eq('user_id', input.userId)
    .eq('kind', 'snooze');
  if (jobErr) dbFail('snooze jobs read', jobErr);
  const existing = (jobData ?? []) as CallJobRow[];
  if (existing.length >= CALLBACKS_MAX) {
    return { scheduled: false, scheduledFor: null, snoozeMinutes: snooze, reason: 'max_callbacks' };
  }

  const target = computeSnoozeCallAt(input.now, snooze);
  const attemptNo = existing.length + 1;
  if (!target) {
    const candidate = new Date(input.now.getTime() + snooze * 60_000).toISOString();
    const { error } = await admin.from('activity_call_jobs').insert({
      activity_id: input.activityId,
      user_id: input.userId,
      kind: 'snooze',
      attempt_no: attemptNo,
      scheduled_for: candidate,
      status: 'skipped',
      error_code: 'outside_window',
      snooze_minutes: snooze,
    });
    if (error && error.code !== '23505') dbFail('insert skipped snooze', error);
    return { scheduled: false, scheduledFor: null, snoozeMinutes: snooze, reason: 'outside_window' };
  }

  const { error } = await admin.from('activity_call_jobs').insert({
    activity_id: input.activityId,
    user_id: input.userId,
    kind: 'snooze',
    attempt_no: attemptNo,
    scheduled_for: target.toISOString(),
    status: 'scheduled',
    snooze_minutes: snooze,
  });
  if (error && error.code !== '23505') dbFail('insert snooze', error);
  return { scheduled: true, scheduledFor: target.toISOString(), snoozeMinutes: snooze, reason: null };
}

/* ------------------------------------------------------------------ */
/* Provider webhook (POST /api/webhooks/sarvam/outbound)                */
/* ------------------------------------------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : typeof value === 'number' ? value : NaN;
  return Number.isFinite(n) ? n : null;
}

async function logVoiceWebhookUsage(
  admin: SupabaseClient,
  job: CallJobRow,
  providerStatus: string,
  durationSeconds: number | null,
  failureReason: string | null,
): Promise<void> {
  const rawStored = job.duration_seconds;
  const storedDuration =
    typeof rawStored === 'number'
      ? rawStored
      : typeof rawStored === 'string' && rawStored.trim()
        ? Number(rawStored)
        : null;
  const duration =
    durationSeconds !== null && Number.isFinite(durationSeconds) && durationSeconds >= 0
      ? durationSeconds
      : storedDuration !== null && Number.isFinite(storedDuration) && storedDuration >= 0
        ? storedDuration
        : null;
  let rate = 0;
  try {
    rate = getEnv().sarvamVoiceInrPerMinute;
  } catch {
    rate = 0;
  }
  await logUsage(admin, {
    requestId: job.provider_attempt_id,
    userId: job.user_id,
    proofId: null,
    route: 'POST /api/webhooks/sarvam/outbound',
    model: VOICE_CALL_MODEL,
    audioSeconds: duration,
    estimatedCostInr: estimateVoiceCallCostInr(duration, rate),
    status: providerStatus === 'connected' ? 'ok' : 'error',
    httpStatus: 200,
    errorCode: failureReason,
    meta: { kind: 'voice_call', voice_status: providerStatus },
  });
}

/**
 * Apply one Instant Outbound webhook payload: verify the job by `attempt_id` / metadata, record
 * status + duration + interaction id, and map `final_agent_variables.intent` onto the
 * participant's response (`do_now → in`, `skip → out`, `later → later + snooze callback`,
 * `unclear → pending`). Transcripts are ignored and never logged or stored.
 */
export async function processSarvamOutboundWebhook(
  admin: SupabaseClient,
  payload: unknown,
  now: Date = new Date(),
): Promise<SarvamOutboundWebhookResponse> {
  const body = asRecord(payload);
  if (!body) return { ok: true, processed: false };

  const providerStatus = mapProviderStatus(body.status);
  if (!providerStatus) return { ok: true, processed: false };

  const attemptId = asString(body.attempt_id);
  const interactionId = asString(body.interaction_id);
  const failureReason = asString(body.failure_reason);
  const durationSeconds = asNumber(body.duration);
  const webhookConfig = asRecord(body.webhook_config);
  const metadata = asRecord(webhookConfig?.metadata) ?? asRecord(body.metadata);
  const metaJobId = asString(metadata?.callJobId);
  const metaActivityId = asString(metadata?.activityId);
  const metaUserId = asString(metadata?.userId);

  let job: CallJobRow | null = null;
  if (metaJobId && UUID_PATTERN.test(metaJobId)) {
    const { data, error } = await admin
      .from('activity_call_jobs')
      .select(CALL_JOB_COLUMNS)
      .eq('id', metaJobId)
      .maybeSingle();
    if (error) dbFail('webhook job read', error);
    job = (data as CallJobRow | null) ?? null;
    if (job) {
      if (metaActivityId && metaActivityId !== job.activity_id) job = null;
      if (job && metaUserId && metaUserId !== job.user_id) job = null;
    }
  }
  if (!job && attemptId) {
    const { data, error } = await admin
      .from('activity_call_jobs')
      .select(CALL_JOB_COLUMNS)
      .eq('provider_attempt_id', attemptId)
      .order('created_at', { ascending: false })
      .limit(1);
    if (error) dbFail('webhook attempt read', error);
    job = ((data ?? []) as CallJobRow[])[0] ?? null;
  }
  if (!job) return { ok: true, processed: false };

  // Idempotency + correlation: terminal jobs ignore repeats; attempt ids must match when stored.
  if (job.status !== 'dialing' && job.status !== 'scheduled') return { ok: true, processed: false };
  if (job.provider_attempt_id && attemptId && job.provider_attempt_id !== attemptId) {
    return { ok: true, processed: false };
  }

  const nowIso = now.toISOString();
  const shared: Record<string, unknown> = {
    provider_attempt_id: attemptId ?? job.provider_attempt_id,
    provider_interaction_id: interactionId ?? job.provider_interaction_id,
    duration_seconds: durationSeconds,
    error_code: failureReason ? failureReason.slice(0, 120) : null,
    completed_at: nowIso,
  };

  if (providerStatus === 'connected') {
    const finalVariables = asRecord(body.final_agent_variables);
    const intent = extractIntent(finalVariables);
    const snooze = extractSnoozeMinutes(finalVariables);
    const { error: jobUpdateError } = await admin
      .from('activity_call_jobs')
      .update({
        ...shared,
        status: 'completed',
        error_code: null,
        intent,
        snooze_minutes: intent === 'later' ? snooze : null,
      })
      .eq('id', job.id);
    if (jobUpdateError) dbFail('webhook connected update', jobUpdateError);

    const response = intentToResponse(intent);
    if (response) {
      const { error: partError } = await admin
        .from('activity_participants')
        .update({
          response,
          responded_at: nowIso,
          responded_via: 'call',
          snooze_minutes: response === 'later' ? snooze : null,
        })
        .eq('activity_id', job.activity_id)
        .eq('user_id', job.user_id);
      if (partError) dbFail('webhook participant update', partError);

      // Any still-pending reminder for this activity/user is superseded by this response.
      await cancelPendingUserJobs(admin, job.user_id, job.activity_id);

      if (response === 'later') {
        await scheduleSnoozeCallback(admin, {
          activityId: job.activity_id,
          userId: job.user_id,
          snoozeMinutes: snooze,
          now,
        });
      }
    }
    await logVoiceWebhookUsage(admin, job, providerStatus, durationSeconds, failureReason);
    return { ok: true, processed: true };
  }

  // no_answer / busy / failed → record outcome, no automatic retry, participant stays as-is.
  const { error } = await admin
    .from('activity_call_jobs')
    .update({ ...shared, status: providerStatus })
    .eq('id', job.id);
  if (error) dbFail('webhook terminal update', error);
  await logVoiceWebhookUsage(admin, job, providerStatus, durationSeconds, failureReason);
  return { ok: true, processed: true };
}

/** Load contact row helper re-exported for the scheduler. */
export type { ContactRow };
