// Server-only cron worker for activity call reminders (POST /api/cron/activity-calls).
// 1. Materializes today's scheduled skill activities.
// 2. Ensures pending initial jobs for upcoming activities with call reminders.
// 3. Safety switch: when SARVAM_VOICE_CALLS_ENABLED !== '1' it returns counts and never dials.
// 4. Claims due jobs atomically and dials Sarvam Voice Agents Instant Outbound.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ActivityCallCronResponse } from '@/lib/contracts';
import {
  STALE_CALL_GRACE_MINUTES,
  buildCallbackMotivation,
  buildOpeningLine,
  formatIstTimeLabel,
  isWithinCallWindow,
  mapOllieLangToVoiceLanguage,
} from '@/lib/domain/activityCalls';
import { AppError } from '@/lib/domain/errors';
import { requireVoiceCallEnv, voiceCallsEnabled, type VoiceCallEnv } from '@/lib/env';
import {
  VOICE_CALL_MODEL,
  assertVoiceCallAllowed,
  isGuardAppError,
  logUsage,
} from '@/lib/sarvam/client';
import { buildTwoMinPlan } from '@/lib/services/plan';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  ACTIVITY_COLUMNS,
  CALL_JOB_COLUMNS,
  PARTICIPANT_COLUMNS,
  cancelPendingUserJobs,
  syncActivityCallJobs,
  type ActivityRow,
  type CallJobRow,
  type ParticipantRow,
} from '@/lib/services/activityCalls';
import { materializeAllSkillActivities } from '@/lib/services/activities';
import { getContactRow, isContactCallable } from '@/lib/services/contact';

const DIAL_TIMEOUT_MS = 8000;
const CLAIM_LIMIT = 20;

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[activityCallScheduler] ${scope} failed`, { code: error?.code });
  throw AppError.internal('The activity call scheduler could not run.');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

export function outboundEndpoint(env: Pick<VoiceCallEnv, 'orgId' | 'workspaceId'>): string {
  return `https://apps.sarvam.ai/api/outbounds/v1/orgs/${env.orgId}/workspaces/${env.workspaceId}/outbounds`;
}

export interface OutboundCallEnv extends VoiceCallEnv {
  /** Public origin where `/api/webhooks/sarvam/outbound` is reachable. */
  webhookUrlBase: string;
}

export interface OutboundCallInput {
  env: OutboundCallEnv;
  job: Pick<CallJobRow, 'id' | 'kind'>;
  activity: Pick<ActivityRow, 'id' | 'title' | 'kind' | 'starts_at'>;
  userId: string;
  phone: string;
  userName: string;
  ollieLang: string | null;
  motivationLine: string | null;
}

/** Build the exact Instant Outbound request body (exported for tests; contains no secrets). */
export function buildOutboundCallPayload(input: OutboundCallInput): Record<string, unknown> {
  const isCallback = input.job.kind === 'snooze';
  const startsAt = new Date(input.activity.starts_at);
  const timeLabel = formatIstTimeLabel(startsAt);
  const openingLine = buildOpeningLine({
    userName: input.userName,
    kind: input.activity.kind,
    title: input.activity.title,
    timeLabel,
    isCallback,
  });
  const motivationLine = isCallback
    ? input.motivationLine?.trim() || buildCallbackMotivation(input.activity.kind, null)
    : null;
  const webhookUrl = `${input.env.webhookUrlBase}/api/webhooks/sarvam/outbound?token=${encodeURIComponent(input.env.webhookToken)}`;

  return {
    app_config: {
      app_id: input.env.appId,
      app_version: input.env.appVersion,
      app_type: 'agent',
      connection_config: {
        connection_id: input.env.connectionId,
        agent_phone_number: input.env.fromNumber,
      },
      agent_variables: {
        user_name: input.userName,
        activity_title: input.activity.title,
        activity_kind: input.activity.kind,
        activity_time: timeLabel,
        is_callback: isCallback,
        motivation_line: motivationLine,
      },
      app_overrides: {
        initial_bot_message: openingLine,
        initial_language_name: mapOllieLangToVoiceLanguage(input.ollieLang),
      },
    },
    user_config: { user_phone_number: input.phone },
    webhook_config: {
      url: webhookUrl,
      metadata: {
        callJobId: input.job.id,
        activityId: input.activity.id,
        userId: input.userId,
      },
    },
  };
}

/** Deterministic motivation line for a snooze callback (skill 2-min plan, or Crew line). */
async function motivationLineFor(
  admin: SupabaseClient,
  activity: ActivityRow,
  userId: string,
): Promise<string | null> {
  if (activity.kind === 'group') return buildCallbackMotivation('group', null);
  if (!activity.skill_id) return buildCallbackMotivation('skill', null);

  const { data: skillData } = await admin
    .from('skills')
    .select('name, focus_milestone')
    .eq('id', activity.skill_id)
    .maybeSingle();
  const skill = skillData as { name?: string; focus_milestone?: string | null } | null;
  const { data: planData } = await admin
    .from('habit_plans')
    .select('minutes_target')
    .eq('skill_id', activity.skill_id)
    .maybeSingle();
  const plan = planData as { minutes_target?: number } | null;

  const { data: proofData } = await admin
    .from('proofs')
    .select('feedback_json, share_quotes_json, quotes_json, status, is_bonus')
    .eq('user_id', userId)
    .eq('status', 'scored')
    .eq('is_bonus', false)
    .order('scored_at', { ascending: false, nullsFirst: false })
    .limit(1);
  const proof = (proofData ?? [])[0] as
    | { feedback_json?: unknown; share_quotes_json?: unknown; quotes_json?: unknown }
    | undefined;

  const feedback = asRecord(proof?.feedback_json);
  const perCheck = asRecord(feedback?.perCheck);
  const ollieLine = typeof feedback?.ollieLine === 'string' ? feedback.ollieLine : null;
  const struggle = typeof perCheck?.struggle === 'string' ? perCheck.struggle : null;
  const shareQuotes = Array.isArray(proof?.share_quotes_json)
    ? (proof?.share_quotes_json as unknown[]).filter((q): q is string => typeof q === 'string')
    : [];
  const quotes = Array.isArray(proof?.quotes_json)
    ? (proof?.quotes_json as unknown[]).filter((q): q is string => typeof q === 'string')
    : [];
  const quote = shareQuotes[0] ?? quotes[0] ?? null;

  const twoMin = buildTwoMinPlan(
    { name: skill?.name ?? activity.title, focusMilestone: skill?.focus_milestone ?? '' },
    { minutesTarget: Number(plan?.minutes_target ?? 20) },
    { feedback: { ollieLine, perCheck: { struggle } }, quote },
  );
  return buildCallbackMotivation('skill', twoMin.action);
}

type DialOutcome = 'dialed' | 'failed' | 'skipped';

async function markJob(
  admin: SupabaseClient,
  jobId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const { error } = await admin.from('activity_call_jobs').update(patch).eq('id', jobId);
  if (error) dbFail('mark job', error);
}

/** Dial one claimed job. Exported as a test seam for budget/logging behaviour. */
export async function dialClaimedJob(
  admin: SupabaseClient,
  env: VoiceCallEnv,
  job: CallJobRow,
  webhookUrlBase: string,
  now: Date,
): Promise<DialOutcome> {
  const skip = async (errorCode: string): Promise<DialOutcome> => {
    await markJob(admin, job.id, { status: 'skipped', error_code: errorCode, completed_at: now.toISOString() });
    return 'skipped';
  };

  const { data: activityData, error: activityError } = await admin
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .eq('id', job.activity_id)
    .maybeSingle();
  if (activityError) dbFail('dial activity read', activityError);
  const activity = (activityData as ActivityRow | null) ?? null;
  if (!activity || activity.cancelled_at) return skip('activity_cancelled');
  if (!activity.call_reminder) return skip('reminder_off');

  const { data: participantData, error: participantError } = await admin
    .from('activity_participants')
    .select(PARTICIPANT_COLUMNS)
    .eq('activity_id', job.activity_id)
    .eq('user_id', job.user_id)
    .maybeSingle();
  if (participantError) dbFail('dial participant read', participantError);
  const participant = (participantData as ParticipantRow | null) ?? null;
  if (!participant) return skip('not_participant');
  if (participant.response === 'in' || participant.response === 'out') return skip('already_responded');

  const contact = await getContactRow(job.user_id, admin);
  if (!isContactCallable(contact) || !contact?.phone_e164) return skip('no_contact_consent');
  if (!isWithinCallWindow(now)) return skip('outside_window');

  const { data: profileData } = await admin
    .from('profiles')
    .select('display_name, ollie_lang')
    .eq('id', job.user_id)
    .maybeSingle();
  const profile = profileData as { display_name?: string; ollie_lang?: string | null } | null;

  const motivationLine = job.kind === 'snooze' ? await motivationLineFor(admin, activity, job.user_id) : null;
  const payload = buildOutboundCallPayload({
    env: { ...env, webhookUrlBase },
    job: { id: job.id, kind: job.kind },
    activity,
    userId: job.user_id,
    phone: contact.phone_e164,
    userName: profile?.display_name ?? 'there',
    ollieLang: profile?.ollie_lang ?? null,
    motivationLine,
  });

  // Budget/quota + AI_DISABLED gate for this user before any outbound dial. Fail open only when
  // the reserve RPC/table is missing or errors (handled inside reserveAiBudget).
  let guard: { holdId: string | null; release: () => Promise<void> };
  try {
    guard = await assertVoiceCallAllowed(admin, job.user_id, 'POST /api/cron/activity-calls', now);
  } catch (error) {
    if (isGuardAppError(error)) return skip(error.code);
    console.error('[activityCallScheduler] budget guard failed (failing open)', {
      code: error instanceof Error ? error.name : 'unknown',
    });
    guard = { holdId: null, release: async () => {} };
  }

  try {
    let attemptId: string | null = null;
    let failureCode = 'dial_error';
    let responseStatus: number | null = null;
    const started = performance.now();
    try {
      const response = await fetch(outboundEndpoint(env), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-API-Key': env.apiKey },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(DIAL_TIMEOUT_MS),
      });
      responseStatus = response.status;
      if (response.ok) {
        const json = (await response.json().catch(() => null)) as { attempt_id?: unknown } | null;
        attemptId = typeof json?.attempt_id === 'string' && json.attempt_id.trim() ? json.attempt_id.trim() : null;
        if (!attemptId) failureCode = 'no_attempt_id';
      } else {
        failureCode = `http_${response.status}`;
      }
    } catch {
      failureCode = 'network_error';
    }

    // One api_usage row per dial attempt (cost 0; duration/cost is recorded by the webhook).
    await logUsage(admin, {
      requestId: attemptId,
      userId: job.user_id,
      proofId: null,
      route: 'POST /api/cron/activity-calls',
      model: VOICE_CALL_MODEL,
      latencyMs: Math.round(performance.now() - started),
      estimatedCostInr: 0,
      status: attemptId ? 'ok' : 'error',
      httpStatus: responseStatus,
      errorCode: attemptId ? null : failureCode,
      meta: { kind: 'voice_call', phase: 'dial' },
    });

    if (!attemptId) {
      await markJob(admin, job.id, {
        status: 'failed',
        error_code: failureCode,
        completed_at: now.toISOString(),
      });
      return 'failed';
    }

    await markJob(admin, job.id, { provider_attempt_id: attemptId, error_code: null });
    // Only one in-flight call per activity/user: supersede any other pending reminders.
    await cancelPendingUserJobs(admin, job.user_id, job.activity_id);
    return 'dialed';
  } finally {
    await guard.release();
  }
}

export interface ActivityCallCronOptions {
  /** Base URL for the outbound webhook (defaults to NEXT_PUBLIC_APP_URL). */
  webhookUrlBase?: string;
  /** Test seam: override fetch's env (defaults to requireVoiceCallEnv()). */
  env?: VoiceCallEnv & { webhookUrlBase?: string };
}

/** Run one scheduler tick. Returns counts only (never phone numbers, tokens or payloads). */
export async function runActivityCallCron(
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
  options: ActivityCallCronOptions = {},
): Promise<ActivityCallCronResponse> {
  const callsEnabled = voiceCallsEnabled();
  const materialized = await materializeAllSkillActivities(admin, now);

  let scheduled = 0;
  const horizon = new Date(now.getTime() - 60 * 60_000).toISOString();
  const { data: actData, error: actError } = await admin
    .from('activities')
    .select('id')
    .eq('call_reminder', true)
    .is('cancelled_at', null)
    .gte('starts_at', horizon)
    .limit(500);
  if (actError) dbFail('upcoming activities read', actError);
  for (const row of (actData ?? []) as Array<{ id: string }>) {
    scheduled += await syncActivityCallJobs(admin, row.id, now);
  }

  if (!callsEnabled) {
    return { callsEnabled: false, materialized, scheduled, dialed: 0, skipped: 0, failures: 0 };
  }

  let env: VoiceCallEnv;
  try {
    env = options.env ?? requireVoiceCallEnv();
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('not_configured', 'Call reminders are not configured on the server yet.', {
      status: 503,
      retryable: false,
    });
  }
  const webhookUrlBase = (options.webhookUrlBase ?? options.env?.webhookUrlBase ?? process.env.NEXT_PUBLIC_APP_URL ?? '').replace(
    /\/+$/,
    '',
  );

  // Never dial a reminder that is long overdue (e.g. after the safety switch was turned back on).
  const staleBefore = new Date(now.getTime() - STALE_CALL_GRACE_MINUTES * 60_000).toISOString();
  const { data: staleData, error: staleError } = await admin
    .from('activity_call_jobs')
    .update({ status: 'skipped', error_code: 'stale_window' })
    .eq('status', 'scheduled')
    .lt('scheduled_for', staleBefore)
    .select('id');
  if (staleError) dbFail('stale sweep', staleError);
  let skipped = ((staleData ?? []) as unknown[]).length;

  const { data: claimed, error: claimError } = await admin.rpc('claim_activity_call_jobs', {
    p_limit: CLAIM_LIMIT,
    p_now: now.toISOString(),
  });
  if (claimError) dbFail('claim', claimError);

  let dialed = 0;
  let failures = 0;
  for (const job of (claimed ?? []) as CallJobRow[]) {
    const outcome = await dialClaimedJob(admin, env, job, webhookUrlBase, now);
    if (outcome === 'dialed') dialed += 1;
    else if (outcome === 'failed') failures += 1;
    else skipped += 1;
  }

  return { callsEnabled: true, materialized, scheduled, dialed, skipped, failures };
}
