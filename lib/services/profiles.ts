// Server-only profile, skill ladder and habit-plan service (Day-1 backend slice).
// Owns validation schemas shared with the API routes, DB row → contract mappers, and the
// onboarding-complete write path. All queries go through the service-role client after the
// route wrapper has authenticated the caller.

import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  OLLIE_LANG_CODES,
  isOllieLang,
  MIN_PLAN_DAYS,
  MINUTES_TARGET_MIN,
  MINUTES_TARGET_MAX,
  DISPLAY_NAME_MIN,
  DISPLAY_NAME_MAX,
} from '@/lib/domain/types';
import type {
  AvatarColor,
  DeclaredLevel,
  HabitPlan,
  Ladder,
  OllieLang,
  OnboardingCompleteRequest,
  OnboardingCompleteResponse,
  Profile,
  Skill,
  UpdatePlanRequest,
  UpdatePlanResponse,
  UpdateProfileRequest,
  UpdateSkillFocusRequest,
} from '@/lib/contracts';
import { PAGES } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { addDays, proofDateFor } from '@/lib/scoring/calendar';
import { parseInput } from '@/lib/http';
import { createAdminClient } from '@/lib/supabase/admin';

/* ------------------------------------------------------------------ */
/* Validation schemas (shared with routes)                              */
/* ------------------------------------------------------------------ */

const ollieLangSchema = z.enum(OLLIE_LANG_CODES as unknown as [OllieLang, ...OllieLang[]]);
const declaredLevelSchema = z.enum(['new', 'some', 'comfortable']);

const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

const minuteString = (min: number, max: number) => z.number().int().min(min).max(max);

const daysOfWeekSchema = z
  .array(z.boolean())
  .length(7)
  .refine((days) => days.filter(Boolean).length >= MIN_PLAN_DAYS, {
    message: `Pick at least ${MIN_PLAN_DAYS} practice days.`,
  });

const preferredTimeSchema = z
  .string()
  .regex(/^((0[6-9])|(1[0-9])|(2[0-1])):[0-5][0-9]$/, 'Pick a time between 06:00 and 21:59.');

const ladderLevelSchema = z
  .object({
    n: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
    title: trimmed(1, 160),
    canDo: z.tuple([trimmed(1, 300), trimmed(1, 300), trimmed(1, 300)]),
    exampleProof: trimmed(1, 500),
  })
  .strict();

const ladderSchema = z
  .object({
    levels: z
      .array(ladderLevelSchema)
      .length(5)
      .refine((levels) => levels.every((level, index) => level.n === index + 1), {
        message: 'Levels must be numbered 1 to 5 in order.',
      }),
    starterTask: trimmed(1, 500),
    firstWeekPlan: trimmed(1, 800),
    cheatSheet: z.tuple([trimmed(1, 300), trimmed(1, 300), trimmed(1, 300)]),
    source: z.enum(['ai', 'template']),
  })
  .strict();

const onboardingPlanSchema = z
  .object({
    daysOfWeek: daysOfWeekSchema,
    minutesTarget: minuteString(MINUTES_TARGET_MIN, MINUTES_TARGET_MAX),
    preferredTime: preferredTimeSchema,
    ifThenText: trimmed(1, 200),
    cueAfter: z.string().trim().max(80).optional().default(''),
    cuePlace: z.string().trim().max(80).optional().default(''),
  })
  .strict();

function ladderCanDos(ladder: Ladder): string[] {
  return ladder.levels.flatMap((level) => [...level.canDo]);
}

export const onboardingCompleteSchema = z
  .object({
    skill: z
      .object({
        name: trimmed(2, 60),
        declaredLevel: declaredLevelSchema,
        ladder: ladderSchema,
        focusMilestone: trimmed(1, 300),
      })
      .strict()
      .refine((skill) => ladderCanDos(skill.ladder).includes(skill.focusMilestone), {
        message: 'Choose your focus from the ladder.',
        path: ['focusMilestone'],
      }),
    plan: onboardingPlanSchema,
    ollieLang: ollieLangSchema,
  })
  .strict() satisfies z.ZodType<OnboardingCompleteRequest>;

export const updateProfileSchema = z
  .object({
    displayName: trimmed(DISPLAY_NAME_MIN, DISPLAY_NAME_MAX).optional(),
    ollieLang: ollieLangSchema.optional(),
  })
  .strict()
  .refine((value) => value.displayName !== undefined || value.ollieLang !== undefined, {
    message: 'Send at least one field to update.',
  }) satisfies z.ZodType<UpdateProfileRequest>;

export const updatePlanSchema = z
  .object({
    daysOfWeek: daysOfWeekSchema.optional(),
    minutesTarget: minuteString(MINUTES_TARGET_MIN, MINUTES_TARGET_MAX).optional(),
    preferredTime: preferredTimeSchema.optional(),
    ifThenText: trimmed(1, 200).optional(),
    cueAfter: z.string().trim().max(80).optional(),
    cuePlace: z.string().trim().max(80).optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((field) => field !== undefined), {
    message: 'Send at least one field to update.',
  }) satisfies z.ZodType<UpdatePlanRequest>;

export const updateSkillFocusSchema = z
  .object({
    focusMilestone: trimmed(1, 300),
  })
  .strict() satisfies z.ZodType<UpdateSkillFocusRequest>;

/* ------------------------------------------------------------------ */
/* DB rows → contracts                                                  */
/* ------------------------------------------------------------------ */

export interface ProfileRow {
  id: string;
  display_name: string;
  ollie_lang: string;
  avatar_color: string;
  onboarded_at: string | null;
  created_at: string;
}

export interface SkillRow {
  id: string;
  name: string;
  declared_level: string;
  ladder_json: unknown;
  focus_milestone: string | null;
  active: boolean;
}

export interface HabitPlanRow {
  id: string;
  skill_id: string;
  days_of_week: boolean[];
  minutes_target: number;
  preferred_time: string;
  if_then_text: string;
  cue_after: string | null;
  cue_place: string | null;
}

const PROFILE_COLUMNS = 'id, display_name, ollie_lang, avatar_color, onboarded_at, created_at';
const SKILL_COLUMNS = 'id, name, declared_level, ladder_json, focus_milestone, active';
const PLAN_COLUMNS = 'id, skill_id, days_of_week, minutes_target, preferred_time, if_then_text, cue_after, cue_place';

const AVATAR_COLORS: readonly AvatarColor[] = ['marigold', 'leaf', 'indigo', 'vermilion', 'sky', 'rose'];

function isAvatarColor(value: unknown): value is AvatarColor {
  return typeof value === 'string' && (AVATAR_COLORS as readonly string[]).includes(value);
}

function isDeclaredLevel(value: unknown): value is DeclaredLevel {
  return value === 'new' || value === 'some' || value === 'comfortable';
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[profiles] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not load or save your profile right now. Please try again.');
}

export function mapProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    displayName: row.display_name,
    ollieLang: isOllieLang(row.ollie_lang) ? row.ollie_lang : 'en-IN',
    avatarColor: isAvatarColor(row.avatar_color) ? row.avatar_color : 'marigold',
    onboardedAt: row.onboarded_at ?? null,
    createdAt: row.created_at,
  };
}

function mapSkill(row: SkillRow): Skill {
  const ladder = row.ladder_json as Ladder;
  const fallbackFocus = ladder?.levels?.[0]?.canDo?.[0] ?? '';
  return {
    id: row.id,
    name: row.name,
    declaredLevel: isDeclaredLevel(row.declared_level) ? row.declared_level : 'new',
    ladder,
    focusMilestone: row.focus_milestone ?? fallbackFocus,
    active: row.active === true,
  };
}

export function mapHabitPlan(row: HabitPlanRow): HabitPlan {
  const days = Array.isArray(row.days_of_week) ? row.days_of_week.map(Boolean) : [];
  return {
    id: row.id,
    daysOfWeek: days,
    minutesTarget: Number(row.minutes_target),
    preferredTime: row.preferred_time,
    ifThenText: row.if_then_text,
    cueAfter: row.cue_after ?? '',
    cuePlace: row.cue_place ?? '',
  };
}

/* ------------------------------------------------------------------ */
/* Reads                                                                */
/* ------------------------------------------------------------------ */

export async function getProfile(userId: string, admin: SupabaseClient = createAdminClient()): Promise<Profile> {
  const { data, error } = await admin.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle();
  if (error) dbFail('profile read', error);
  if (!data) throw AppError.notFound('Profile not found.');
  return mapProfile(data as ProfileRow);
}

export async function getActiveSkill(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<Skill | null> {
  const { data, error } = await admin
    .from('skills')
    .select(SKILL_COLUMNS)
    .eq('user_id', userId)
    .eq('active', true)
    .maybeSingle();
  if (error) dbFail('skill read', error);
  return data ? mapSkill(data as SkillRow) : null;
}

export interface ActiveSkillAndPlan {
  skill: Skill | null;
  plan: HabitPlan | null;
}

export async function getActiveSkillAndPlan(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<ActiveSkillAndPlan> {
  const skill = await getActiveSkill(userId, admin);
  if (!skill) return { skill: null, plan: null };

  const { data, error } = await admin
    .from('habit_plans')
    .select(PLAN_COLUMNS)
    .eq('skill_id', skill.id)
    .maybeSingle();
  if (error) dbFail('plan read', error);
  return { skill, plan: data ? mapHabitPlan(data as HabitPlanRow) : null };
}

export interface OnboardingStatus {
  profile: Profile;
  skill: Skill | null;
  plan: HabitPlan | null;
  needsOnboarding: boolean;
}

/** Single source of truth for "has this user finished onboarding" (profile + active skill + plan). */
export async function getOnboardingStatus(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<OnboardingStatus> {
  const profile = await getProfile(userId, admin);
  const { skill, plan } = await getActiveSkillAndPlan(userId, admin);
  return {
    profile,
    skill,
    plan,
    needsOnboarding: profile.onboardedAt === null || skill === null || plan === null,
  };
}

/* ------------------------------------------------------------------ */
/* Mutations                                                            */
/* ------------------------------------------------------------------ */

export async function updateProfile(
  userId: string,
  input: UpdateProfileRequest,
  admin: SupabaseClient = createAdminClient(),
): Promise<Profile> {
  const data = parseInput(updateProfileSchema, input, 'Profile update');
  const patch: Record<string, unknown> = {};
  if (data.displayName !== undefined) patch.display_name = data.displayName;
  if (data.ollieLang !== undefined) patch.ollie_lang = data.ollieLang;

  const { data: row, error } = await admin
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select(PROFILE_COLUMNS)
    .maybeSingle();
  if (error) dbFail('profile update', error);
  if (!row) throw AppError.notFound('Profile not found.');
  return mapProfile(row as ProfileRow);
}

export async function updatePlan(
  userId: string,
  input: UpdatePlanRequest,
  admin: SupabaseClient = createAdminClient(),
): Promise<UpdatePlanResponse> {
  const data = parseInput(updatePlanSchema, input, 'Plan update');
  const { skill, plan } = await getActiveSkillAndPlan(userId, admin);
  if (!skill || !plan) throw new AppError('conflict', 'Finish onboarding before editing your plan.');

  const patch: Record<string, unknown> = {};
  if (data.daysOfWeek !== undefined) patch.days_of_week = data.daysOfWeek;
  if (data.minutesTarget !== undefined) patch.minutes_target = data.minutesTarget;
  if (data.preferredTime !== undefined) patch.preferred_time = data.preferredTime;
  if (data.ifThenText !== undefined) patch.if_then_text = data.ifThenText;
  if (data.cueAfter !== undefined) patch.cue_after = data.cueAfter === '' ? null : data.cueAfter;
  if (data.cuePlace !== undefined) patch.cue_place = data.cuePlace === '' ? null : data.cuePlace;

  let updatedPlan = plan;
  if (Object.keys(patch).length > 0) {
    const { data: row, error } = await admin
      .from('habit_plans')
      .update(patch)
      .eq('id', plan.id)
      .select(PLAN_COLUMNS)
      .maybeSingle();
    if (error) dbFail('plan update', error);
    if (!row) throw AppError.notFound('Plan not found.');
    updatedPlan = mapHabitPlan(row as HabitPlanRow);
  }

  // Plan edits never rewrite the current Proof Day; they apply from the next one.
  return { plan: updatedPlan, effectiveFrom: addDays(proofDateFor(new Date()), 1) };
}

export async function updateSkillFocus(
  userId: string,
  input: UpdateSkillFocusRequest,
  admin: SupabaseClient = createAdminClient(),
): Promise<Skill> {
  const { focusMilestone } = parseInput(updateSkillFocusSchema, input, 'Focus update');
  const { skill } = await getActiveSkillAndPlan(userId, admin);
  if (!skill) throw new AppError('conflict', 'Finish onboarding before choosing a focus.');
  if (!ladderCanDos(skill.ladder).includes(focusMilestone)) {
    throw AppError.validation('Choose a focus from your ladder.');
  }

  const { data: row, error } = await admin
    .from('skills')
    .update({ focus_milestone: focusMilestone })
    .eq('id', skill.id)
    .select(SKILL_COLUMNS)
    .maybeSingle();
  if (error) dbFail('focus update', error);
  if (!row) throw AppError.notFound('Skill not found.');
  return mapSkill(row as SkillRow);
}

export async function completeOnboarding(
  userId: string,
  input: OnboardingCompleteRequest,
  admin: SupabaseClient = createAdminClient(),
): Promise<OnboardingCompleteResponse> {
  const data = parseInput(onboardingCompleteSchema, input, 'Onboarding details');

  const existing = await getActiveSkill(userId, admin);
  const skillFields = {
    name: data.skill.name,
    declared_level: data.skill.declaredLevel,
    ladder_json: data.skill.ladder,
    focus_milestone: data.skill.focusMilestone,
  };

  let skillId: string;
  if (existing) {
    const { data: row, error } = await admin
      .from('skills')
      .update(skillFields)
      .eq('id', existing.id)
      .select('id')
      .maybeSingle();
    if (error) dbFail('skill update', error);
    if (!row) throw AppError.internal('We could not save your skill. Please try again.');
    skillId = (row as { id: string }).id;
  } else {
    const { data: row, error } = await admin
      .from('skills')
      .insert({ user_id: userId, ...skillFields })
      .select('id')
      .single();
    if (error) dbFail('skill insert', error);
    if (!row) throw AppError.internal('We could not save your skill. Please try again.');
    skillId = (row as { id: string }).id;
  }

  const planFields = {
    days_of_week: data.plan.daysOfWeek,
    minutes_target: data.plan.minutesTarget,
    preferred_time: data.plan.preferredTime,
    if_then_text: data.plan.ifThenText,
    cue_after: data.plan.cueAfter === '' ? null : data.plan.cueAfter,
    cue_place: data.plan.cuePlace === '' ? null : data.plan.cuePlace,
  };

  const { data: existingPlan, error: planReadError } = await admin
    .from('habit_plans')
    .select('id')
    .eq('skill_id', skillId)
    .maybeSingle();
  if (planReadError) dbFail('plan read', planReadError);

  if (existingPlan) {
    const { error } = await admin
      .from('habit_plans')
      .update(planFields)
      .eq('id', (existingPlan as { id: string }).id);
    if (error) dbFail('plan update', error);
  } else {
    const { error } = await admin.from('habit_plans').insert({ skill_id: skillId, user_id: userId, ...planFields });
    if (error) dbFail('plan insert', error);
  }

  const { error: profileError } = await admin
    .from('profiles')
    .update({ ollie_lang: data.ollieLang, onboarded_at: new Date().toISOString() })
    .eq('id', userId);
  if (profileError) dbFail('profile onboarding update', profileError);

  return { ok: true, nextPath: PAGES.today };
}
