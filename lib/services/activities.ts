// Server-only activities service: materialized per-skill practice activities + Crew group
// activities, participant responses, and call-reminder job syncing.

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  ActivityCallSummary,
  ActivityKind,
  ActivityListResponse,
  ActivityMutationResponse,
  ActivityParticipantSummary,
  ActivityRespondedVia,
  ActivityRespondRequest,
  ActivityStatus,
  ActivitySummary,
  AvatarColor,
  CreateActivityRequest,
  UpdateActivityRequest,
} from '@/lib/contracts';
import {
  GROUP_CALL_LEAD_MINUTES,
  SNOOZE_DEFAULT_MINUTES,
  SKILL_CALL_LEAD_MINUTES,
  istDateString,
  istDateTimeToInstant,
  istDayEnd,
  istDayStart,
  summarizeActivityCall,
} from '@/lib/domain/activityCalls';
import { AppError } from '@/lib/domain/errors';
import { voiceCallsEnabled } from '@/lib/env';
import { parseInput } from '@/lib/http';
import type { ActiveMembership } from '@/lib/authz';
import { addDays } from '@/lib/scoring/calendar';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  ACTIVITY_COLUMNS,
  CALL_JOB_COLUMNS,
  PARTICIPANT_COLUMNS,
  cancelPendingActivityJobs,
  cancelPendingSnoozeJobs,
  cancelPendingUserJobs,
  scheduleSnoozeCallback,
  syncActivityCallJobs,
  type ActivityRow,
  type CallJobRow,
  type ParticipantRow,
} from '@/lib/services/activityCalls';
import { getContactRow, isContactCallable } from '@/lib/services/contact';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[activities] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not load or save your activities right now. Please try again.');
}

const isoDateTimeSchema = z
  .string()
  .trim()
  .refine((value) => value.length > 0 && !Number.isNaN(Date.parse(value)), 'Enter a valid date and time.');

const titleSchema = z.string().trim().min(1, 'Add a short title.').max(60, 'Keep the title to 60 characters or fewer.');
const noteSchema = z.string().trim().max(240, 'Keep the note to 240 characters or fewer.');

export const createActivitySchema = z
  .object({
    kind: z.enum(['skill', 'group']),
    title: titleSchema.optional(),
    note: noteSchema.optional(),
    skillId: z.string().uuid().optional(),
    startsAt: isoDateTimeSchema,
    durationMinutes: z.number().int().min(1).max(1440).optional(),
    callReminder: z.boolean().optional(),
    callLeadMinutes: z.number().int().min(0).max(120).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.kind === 'skill' && !value.skillId) {
      ctx.addIssue({ code: 'custom', path: ['skillId'], message: 'Pick a skill for this activity.' });
    }
    if (value.kind === 'skill' && value.callLeadMinutes !== undefined && value.callLeadMinutes > 120) {
      ctx.addIssue({ code: 'custom', path: ['callLeadMinutes'], message: 'Lead time must be 0–120 minutes.' });
    }
    if (value.kind === 'group' && !value.title) {
      ctx.addIssue({ code: 'custom', path: ['title'], message: 'Add a short title for the Crew activity.' });
    }
    if (value.kind === 'group' && value.skillId) {
      ctx.addIssue({ code: 'custom', path: ['skillId'], message: 'Crew activities are not tied to one skill.' });
    }
  }) satisfies z.ZodType<CreateActivityRequest>;

export const updateActivitySchema = z
  .object({
    title: titleSchema.optional(),
    note: noteSchema.optional(),
    startsAt: isoDateTimeSchema.optional(),
    durationMinutes: z.number().int().min(1).max(1440).optional(),
    callReminder: z.boolean().optional(),
    callLeadMinutes: z.number().int().min(0).max(120).optional(),
    cancel: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.title !== undefined ||
      value.note !== undefined ||
      value.startsAt !== undefined ||
      value.durationMinutes !== undefined ||
      value.callReminder !== undefined ||
      value.callLeadMinutes !== undefined ||
      value.cancel !== undefined,
    { message: 'Send at least one field to update.' },
  ) satisfies z.ZodType<UpdateActivityRequest>;

export const respondActivitySchema = z
  .object({
    response: z.enum(['in', 'out', 'later']),
    snoozeMinutes: z.union([z.literal(10), z.literal(15), z.literal(30)]).optional(),
  })
  .strict() satisfies z.ZodType<ActivityRespondRequest>;

export const activityListQuerySchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

/* ------------------------------------------------------------------ */
/* Materialization of today's scheduled skill activities                */
/* ------------------------------------------------------------------ */

interface SkillPlanLite {
  skill_id: string;
  days_of_week: boolean[];
  minutes_target: number;
  preferred_time: string;
}

/**
 * Idempotently materialize today's (IST) scheduled skill activities from every shelf skill's
 * own habit plan: one activity per owner/skill/IST date at the plan's preferred time and
 * minutes. Call reminders default off on materialized skill activities (the user can enable).
 */
export async function materializeSkillActivitiesForUser(
  admin: SupabaseClient,
  userId: string,
  now: Date = new Date(),
): Promise<number> {
  const activityDate = istDateString(now);
  const weekday = new Date(`${activityDate}T00:00:00.000Z`).getUTCDay();

  const { data: skillData, error: skillError } = await admin
    .from('skills')
    .select('id, name')
    .eq('user_id', userId)
    .eq('active', true);
  if (skillError) dbFail('materialize skills read', skillError);
  const skills = (skillData ?? []) as Array<{ id: string; name: string }>;
  if (skills.length === 0) return 0;

  const { data: planData, error: planError } = await admin
    .from('habit_plans')
    .select('skill_id, days_of_week, minutes_target, preferred_time')
    .in('skill_id', skills.map((skill) => skill.id));
  if (planError) dbFail('materialize plans read', planError);
  const planBySkill = new Map<string, SkillPlanLite>();
  for (const plan of (planData ?? []) as SkillPlanLite[]) planBySkill.set(plan.skill_id, plan);

  let created = 0;
  for (const skill of skills) {
    const plan = planBySkill.get(skill.id);
    if (!plan || plan.days_of_week?.[weekday] !== true) continue;

    const { data: existing, error: existingError } = await admin
      .from('activities')
      .select('id')
      .eq('owner_user_id', userId)
      .eq('skill_id', skill.id)
      .eq('activity_date', activityDate)
      .eq('kind', 'skill')
      .is('cancelled_at', null)
      .maybeSingle();
    if (existingError) dbFail('materialize existing read', existingError);
    if (existing) continue;

    const startsAt = istDateTimeToInstant(activityDate, plan.preferred_time);
    const { data: inserted, error: insertError } = await admin
      .from('activities')
      .insert({
        kind: 'skill',
        owner_user_id: userId,
        crew_id: null,
        skill_id: skill.id,
        title: skill.name.trim().slice(0, 60),
        note: null,
        starts_at: startsAt.toISOString(),
        duration_minutes: plan.minutes_target,
        call_reminder: false,
        call_lead_minutes: SKILL_CALL_LEAD_MINUTES,
        source: 'scheduled',
        activity_date: activityDate,
        created_by: userId,
      })
      .select('id')
      .single();
    if (insertError) {
      if (insertError.code === '23505') continue; // concurrent materialization / re-created after cancel
      dbFail('materialize insert', insertError);
    }
    const activityId = (inserted as { id: string }).id;

    const { error: participantError } = await admin
      .from('activity_participants')
      .insert({ activity_id: activityId, user_id: userId });
    if (participantError && participantError.code !== '23505') {
      dbFail('materialize participant', participantError);
    }
    created += 1;
  }
  return created;
}

/** Materialize today's scheduled skill activities for every user with an active shelf skill. */
export async function materializeAllSkillActivities(
  admin: SupabaseClient,
  now: Date = new Date(),
): Promise<number> {
  const { data, error } = await admin.from('skills').select('user_id').eq('active', true);
  if (error) dbFail('materialize all read', error);
  const userIds = [...new Set((data ?? []).map((row) => (row as { user_id: string }).user_id))];
  let created = 0;
  for (const userId of userIds) {
    created += await materializeSkillActivitiesForUser(admin, userId, now);
  }
  return created;
}

/* ------------------------------------------------------------------ */
/* Summary building                                                     */
/* ------------------------------------------------------------------ */

interface ProfileLite {
  id: string;
  display_name: string;
  avatar_color: string;
}

function emptyCall(callReminder: boolean, callsEnabled: boolean): ActivityCallSummary {
  return {
    enabled: callReminder && callsEnabled,
    state: 'none',
    scheduledAt: null,
    isCallback: false,
    snoozeMinutes: null,
    callbacksUsed: 0,
    reason: null,
  };
}

async function buildSummaries(
  admin: SupabaseClient,
  activities: ActivityRow[],
  userId: string,
  now: Date,
): Promise<ActivitySummary[]> {
  if (activities.length === 0) return [];
  const activityIds = activities.map((a) => a.id);
  const skillIds = [...new Set(activities.map((a) => a.skill_id).filter((v): v is string => Boolean(v)))];
  const callsEnabled = voiceCallsEnabled();

  const [participantsRes, jobsRes, skillsRes, contact] = await Promise.all([
    admin.from('activity_participants').select(PARTICIPANT_COLUMNS).in('activity_id', activityIds),
    admin
      .from('activity_call_jobs')
      .select(CALL_JOB_COLUMNS)
      .in('activity_id', activityIds)
      .eq('user_id', userId)
      .order('created_at', { ascending: true }),
    skillIds.length > 0
      ? admin.from('skills').select('id, name').in('id', skillIds)
      : Promise.resolve({ data: [], error: null }),
    getContactRow(userId, admin),
  ]);
  if (participantsRes.error) dbFail('summaries participants', participantsRes.error);
  if (jobsRes.error) dbFail('summaries jobs', jobsRes.error);
  if ((skillsRes as { error?: { code?: string } | null }).error) {
    dbFail('summaries skills', (skillsRes as { error: { code?: string } }).error);
  }

  const participants = (participantsRes.data ?? []) as ParticipantRow[];
  const participantUserIds = [...new Set(participants.map((p) => p.user_id))];
  let profiles = new Map<string, ProfileLite>();
  if (participantUserIds.length > 0) {
    const { data: profileData, error: profileError } = await admin
      .from('profiles')
      .select('id, display_name, avatar_color')
      .in('id', participantUserIds);
    if (profileError) dbFail('summaries profiles', profileError);
    profiles = new Map(((profileData ?? []) as ProfileLite[]).map((p) => [p.id, p]));
  }
  const skillNames = new Map(
    ((skillsRes.data ?? []) as Array<{ id: string; name: string }>).map((s) => [s.id, s.name]),
  );
  const jobsByActivity = new Map<string, CallJobRow[]>();
  for (const job of (jobsRes.data ?? []) as CallJobRow[]) {
    const list = jobsByActivity.get(job.activity_id) ?? [];
    list.push(job);
    jobsByActivity.set(job.activity_id, list);
  }
  const participantsByActivity = new Map<string, ParticipantRow[]>();
  for (const p of participants) {
    const list = participantsByActivity.get(p.activity_id) ?? [];
    list.push(p);
    participantsByActivity.set(p.activity_id, list);
  }

  const callable = isContactCallable(contact);

  return activities.map((activity) => {
    const rows = participantsByActivity.get(activity.id) ?? [];
    const mine = rows.find((p) => p.user_id === userId) ?? null;
    const jobs = jobsByActivity.get(activity.id) ?? [];
    const call = activity.call_reminder
      ? summarizeActivityCall({
          callReminder: activity.call_reminder,
          callsEnabled,
          callable,
          startsAt: activity.starts_at,
          callLeadMinutes: activity.call_lead_minutes,
          response: mine?.response ?? null,
          jobs: jobs.map((job) => ({
            kind: job.kind,
            attempt_no: job.attempt_no,
            scheduled_for: job.scheduled_for,
            status: job.status,
            snooze_minutes: job.snooze_minutes,
            error_code: job.error_code,
          })),
        })
      : emptyCall(false, callsEnabled);

    const participantSummaries: ActivityParticipantSummary[] =
      activity.kind === 'group'
        ? rows.map((p) => {
            const profile = profiles.get(p.user_id);
            return {
              displayName: profile?.display_name ?? 'Member',
              avatarColor: (profile?.avatar_color ?? 'marigold') as AvatarColor,
              isMe: p.user_id === userId,
              response: p.response,
              respondedAt: p.responded_at,
              respondedVia: p.responded_via,
            };
          })
        : [];

    return {
      id: activity.id,
      kind: activity.kind,
      title: activity.title,
      note: activity.note,
      skillId: activity.skill_id,
      skillName: activity.skill_id ? skillNames.get(activity.skill_id) ?? null : null,
      startsAt: activity.starts_at,
      durationMinutes: activity.duration_minutes,
      callReminder: activity.call_reminder,
      callLeadMinutes: activity.call_lead_minutes,
      myStatus: mine?.response ?? null,
      myRespondedVia: (mine?.responded_via ?? null) as ActivityRespondedVia | null,
      call,
      participants: participantSummaries,
      createdByMe: activity.created_by === userId || (activity.kind === 'skill' && activity.owner_user_id === userId),
    };
  });
}

async function summaryForOne(
  admin: SupabaseClient,
  activity: ActivityRow,
  userId: string,
  now: Date,
): Promise<ActivitySummary> {
  const [summary] = await buildSummaries(admin, [activity], userId, now);
  if (!summary) throw AppError.internal('We could not load that activity right now.');
  return summary;
}

/* ------------------------------------------------------------------ */
/* List                                                                 */
/* ------------------------------------------------------------------ */

export async function listActivities(
  userId: string,
  membership: ActiveMembership | null,
  query: { from?: string; to?: string } = {},
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ActivityListResponse> {
  const parsed = parseInput(activityListQuerySchema, query, 'Activity query');
  await materializeSkillActivitiesForUser(admin, userId, now);

  const today = istDateString(now);
  const fromDate = parsed.from ?? addDays(today, -14);
  const toDate = parsed.to ?? addDays(today, 30);
  if (fromDate > toDate) throw AppError.validation('The start date must be before the end date.');

  const fromIso = istDayStart(fromDate).toISOString();
  const toIso = istDayEnd(toDate).toISOString();

  let request = admin
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .is('cancelled_at', null)
    .gte('starts_at', fromIso)
    .lte('starts_at', toIso)
    .order('starts_at', { ascending: true });
  if (membership?.crewId) {
    const crewId = membership.crewId;
    request = request.or(
      `and(kind.eq.skill,owner_user_id.eq.${userId}),and(kind.eq.group,crew_id.eq.${crewId})`,
    );
  } else {
    request = request.eq('kind', 'skill').eq('owner_user_id', userId);
  }
  const { data, error } = await request;
  if (error) dbFail('list', error);

  const activities = (data ?? []) as ActivityRow[];
  const summaries = await buildSummaries(admin, activities, userId, now);
  return { activities: summaries };
}

/* ------------------------------------------------------------------ */
/* Create                                                               */
/* ------------------------------------------------------------------ */

export async function createActivity(
  userId: string,
  input: CreateActivityRequest,
  membership: ActiveMembership | null,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ActivityMutationResponse> {
  const data = parseInput(createActivitySchema, input, 'Activity');

  let activityId: string;
  if (data.kind === 'skill') {
    const { data: skillData, error: skillError } = await admin
      .from('skills')
      .select('id, name')
      .eq('id', data.skillId!)
      .eq('user_id', userId)
      .maybeSingle();
    if (skillError) dbFail('create skill read', skillError);
    const skill = (skillData as { id: string; name: string } | null) ?? null;
    if (!skill) throw AppError.notFound("We couldn't find that skill.");

    const { data: inserted, error: insertError } = await admin
      .from('activities')
      .insert({
        kind: 'skill',
        owner_user_id: userId,
        crew_id: null,
        skill_id: skill.id,
        title: data.title ?? skill.name.trim().slice(0, 60),
        note: data.note ? data.note : null,
        starts_at: new Date(data.startsAt).toISOString(),
        duration_minutes: data.durationMinutes ?? null,
        call_reminder: data.callReminder ?? false,
        call_lead_minutes: data.callLeadMinutes ?? SKILL_CALL_LEAD_MINUTES,
        source: 'manual',
        activity_date: null,
        created_by: userId,
      })
      .select('id')
      .single();
    if (insertError || !inserted) dbFail('create skill activity', insertError);
    activityId = (inserted as { id: string }).id;

    const { error: participantError } = await admin
      .from('activity_participants')
      .insert({ activity_id: activityId, user_id: userId });
    if (participantError && participantError.code !== '23505') dbFail('create skill participant', participantError);
  } else {
    if (!membership?.crewId) {
      throw new AppError('not_in_crew', 'Join or create a Crew to add Crew activities.', { status: 403 });
    }
    const { data: inserted, error: insertError } = await admin
      .from('activities')
      .insert({
        kind: 'group',
        owner_user_id: userId,
        crew_id: membership.crewId,
        skill_id: null,
        title: data.title!,
        note: data.note ? data.note : null,
        starts_at: new Date(data.startsAt).toISOString(),
        duration_minutes: data.durationMinutes ?? null,
        call_reminder: data.callReminder ?? true,
        call_lead_minutes: data.callLeadMinutes ?? GROUP_CALL_LEAD_MINUTES,
        source: 'crew',
        activity_date: null,
        created_by: userId,
      })
      .select('id')
      .single();
    if (insertError || !inserted) dbFail('create group activity', insertError);
    activityId = (inserted as { id: string }).id;

    const { data: members, error: membersError } = await admin
      .from('crew_members')
      .select('user_id')
      .eq('crew_id', membership.crewId)
      .eq('active', true);
    if (membersError) dbFail('create group members read', membersError);
    const memberIds = [...new Set(((members ?? []) as Array<{ user_id: string }>).map((m) => m.user_id).concat(userId))];
    if (memberIds.length > 0) {
      const { error: participantsError } = await admin
        .from('activity_participants')
        .insert(memberIds.map((memberId) => ({ activity_id: activityId, user_id: memberId })));
      if (participantsError && participantsError.code !== '23505') {
        dbFail('create group participants', participantsError);
      }
    }
  }

  if (data.callReminder === true || (data.kind === 'group' && data.callReminder !== false)) {
    await syncActivityCallJobs(admin, activityId, now);
  }

  const { data: row, error: readError } = await admin
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .eq('id', activityId)
    .single();
  if (readError || !row) dbFail('create reread', readError);
  return { activity: await summaryForOne(admin, row as ActivityRow, userId, now) };
}

/* ------------------------------------------------------------------ */
/* Update / cancel                                                      */
/* ------------------------------------------------------------------ */

export async function updateActivity(
  userId: string,
  activityId: string,
  input: UpdateActivityRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ActivityMutationResponse> {
  if (!UUID_PATTERN.test(activityId)) throw AppError.notFound("We couldn't find that activity.");
  const data = parseInput(updateActivitySchema, input, 'Activity update');

  const { data: existingData, error: existingError } = await admin
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .eq('id', activityId)
    .maybeSingle();
  if (existingError) dbFail('update read', existingError);
  const existing = (existingData as ActivityRow | null) ?? null;
  if (!existing) throw AppError.notFound("We couldn't find that activity.");
  if (existing.cancelled_at) throw AppError.conflict('conflict', 'This activity was already cancelled.');

  // Authorization: owner for individual activities; creator or Crew admin for Crew activities.
  if (existing.kind === 'skill') {
    if (existing.owner_user_id !== userId) throw AppError.notFound("We couldn't find that activity.");
  } else if (existing.created_by !== userId) {
    const { data: memberData, error: memberError } = await admin
      .from('crew_members')
      .select('role')
      .eq('crew_id', existing.crew_id ?? '')
      .eq('user_id', userId)
      .eq('active', true)
      .maybeSingle();
    if (memberError) dbFail('update role read', memberError);
    const role = (memberData as { role?: string } | null)?.role;
    if (role !== 'admin') {
      throw AppError.forbidden('Only the activity creator or Crew admin can change this activity.');
    }
  }

  const patch: Record<string, unknown> = {};
  if (data.title !== undefined) patch.title = data.title;
  if (data.note !== undefined) patch.note = data.note === '' ? null : data.note;
  if (data.startsAt !== undefined) patch.starts_at = new Date(data.startsAt).toISOString();
  if (data.durationMinutes !== undefined) patch.duration_minutes = data.durationMinutes;
  if (data.callReminder !== undefined) patch.call_reminder = data.callReminder;
  if (data.callLeadMinutes !== undefined) patch.call_lead_minutes = data.callLeadMinutes;
  if (data.cancel === true) patch.cancelled_at = now.toISOString();

  if (Object.keys(patch).length === 0) {
    throw AppError.validation('Send at least one field to update.');
  }

  const { data: updatedData, error: updateError } = await admin
    .from('activities')
    .update(patch)
    .eq('id', activityId)
    .select(ACTIVITY_COLUMNS)
    .single();
  if (updateError || !updatedData) dbFail('update', updateError);
  const updated = updatedData as ActivityRow;

  if (data.cancel === true) {
    await cancelPendingActivityJobs(admin, activityId);
  } else {
    const scheduleChanged =
      data.startsAt !== undefined || data.callLeadMinutes !== undefined || data.callReminder !== undefined;
    if (data.startsAt !== undefined) {
      // A reschedule invalidates pending snooze callbacks; initial reminders are re-timed below.
      await cancelPendingSnoozeJobs(admin, activityId);
    }
    if (data.callReminder === false) {
      await cancelPendingActivityJobs(admin, activityId);
    } else if (scheduleChanged) {
      await syncActivityCallJobs(admin, activityId, now);
    }
  }

  return { activity: await summaryForOne(admin, updated, userId, now) };
}

/* ------------------------------------------------------------------ */
/* Respond (in / out / later)                                           */
/* ------------------------------------------------------------------ */

export async function respondToActivity(
  userId: string,
  activityId: string,
  input: ActivityRespondRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<ActivityMutationResponse> {
  if (!UUID_PATTERN.test(activityId)) throw AppError.notFound("We couldn't find that activity.");
  const data = parseInput(respondActivitySchema, input, 'Activity response');

  const { data: activityData, error: activityError } = await admin
    .from('activities')
    .select(ACTIVITY_COLUMNS)
    .eq('id', activityId)
    .maybeSingle();
  if (activityError) dbFail('respond activity read', activityError);
  const activity = (activityData as ActivityRow | null) ?? null;
  if (!activity || activity.cancelled_at) throw AppError.notFound("We couldn't find that activity.");

  const { data: participantData, error: participantError } = await admin
    .from('activity_participants')
    .select(PARTICIPANT_COLUMNS)
    .eq('activity_id', activityId)
    .eq('user_id', userId)
    .maybeSingle();
  if (participantError) dbFail('respond participant read', participantError);
  if (!participantData) throw AppError.forbidden("You're not part of this activity.");

  const snooze = data.snoozeMinutes ?? SNOOZE_DEFAULT_MINUTES;
  const response: ActivityStatus = data.response;
  const { error: updateError } = await admin
    .from('activity_participants')
    .update({
      response,
      responded_at: now.toISOString(),
      responded_via: 'app',
      snooze_minutes: response === 'later' ? snooze : null,
    })
    .eq('activity_id', activityId)
    .eq('user_id', userId);
  if (updateError) dbFail('respond update', updateError);

  // Any pending reminder (initial or earlier callback) is superseded by this response.
  await cancelPendingUserJobs(admin, userId, activityId);

  if (response === 'later') {
    await scheduleSnoozeCallback(admin, { activityId, userId, snoozeMinutes: snooze, now });
  }

  return { activity: await summaryForOne(admin, activity, userId, now) };
}
