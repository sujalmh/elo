// Server-only profile, skills shelf and habit-plan service.
// Multi-skill: a learner can track several skills, each with its own ladder + habit plan.
// The profile's `active_skill_id` remembers which shelf skill Today is focused on.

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
  AddSkillRequest,
  AddSkillResponse,
  AvatarColor,
  DeclaredLevel,
  EloWeekDay,
  HabitPlan,
  Ladder,
  OllieLang,
  OnboardingCompleteRequest,
  OnboardingCompleteResponse,
  OnboardingPlanInput,
  Profile,
  SelectSkillRequest,
  SelectSkillResponse,
  Skill,
  SkillSummary,
  UpdatePlanRequest,
  UpdatePlanResponse,
  UpdateProfileRequest,
  UpdateSkillFocusRequest,
} from '@/lib/contracts';
import { PAGES } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { adaptIfThenText } from '@/lib/domain/planIfThen';
import { composeIfThen, skillNameMatchKey, skillVisualFor } from '@/lib/domain/skills';
import { addDays, isScheduledOn, proofDateFor } from '@/lib/scoring/calendar';
import { parseInput } from '@/lib/http';
import { createAdminClient } from '@/lib/supabase/admin';
import { generateLadder, isPlaceholderLadder } from '@/lib/ai/ladder';
import { signPracticePhotos } from '@/lib/services/photos';
import { catalogueIdForNewSkill, ensureSkillCatalogueForSkill } from '@/lib/services/skillCatalogue';
import { getSkillElosForCatalogueIds, UNRATED_SKILL_ELO } from '@/lib/services/skillRatings';
import { buildEloWeek, loadProofEloRows } from '@/lib/services/eloWeek';
import { weekRangeForProofDate } from '@/lib/services/shareWeek';

export const MAX_SKILLS_PER_USER = 5;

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

export const ladderSchema = z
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
    ifThenText: z.string().trim().max(200).optional(),
    cueAfter: z.string().trim().max(80).optional().default(''),
    cuePlace: z.string().trim().max(80).optional().default(''),
  })
  .strict();

export function ladderCanDos(ladder: Ladder): string[] {
  return ladder.levels.flatMap((level) => [...level.canDo]);
}

export function defaultFocusFor(ladder: Ladder, _level: DeclaredLevel): string {
  return ladder.levels[0]?.canDo[0] ?? '';
}

const onboardingSkillSchema = z
  .object({
    name: trimmed(2, 60),
    declaredLevel: declaredLevelSchema,
    ladder: ladderSchema.optional(),
    focusMilestone: trimmed(1, 300).optional(),
    plan: onboardingPlanSchema.optional(),
  })
  .strict();

/** Legacy single-skill onboarding body (kept compatible with the shared contract). */
const legacyOnboardingSkillSchema = z
  .object({
    name: trimmed(2, 60),
    declaredLevel: declaredLevelSchema,
    ladder: ladderSchema,
    focusMilestone: trimmed(1, 300),
  })
  .strict();

type OnboardingSkillParsed = z.infer<typeof onboardingSkillSchema>;

function effectiveOnboardingSkills(value: {
  skills?: OnboardingSkillParsed[];
  skill?: z.infer<typeof legacyOnboardingSkillSchema>;
}): OnboardingSkillParsed[] {
  if (Array.isArray(value.skills) && value.skills.length > 0) return value.skills;
  if (value.skill) return [value.skill];
  return [];
}

export const onboardingCompleteSchema = z
  .object({
    skills: z.array(onboardingSkillSchema).optional(),
    skill: legacyOnboardingSkillSchema.optional(),
    plan: onboardingPlanSchema,
    ollieLang: ollieLangSchema,
  })
  .strict()
  .superRefine((value, ctx) => {
    const list = effectiveOnboardingSkills(value);
    if (list.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['skills'], message: 'Add at least one skill.' });
      return;
    }
    if (list.length > MAX_SKILLS_PER_USER) {
      ctx.addIssue({
        code: 'custom',
        path: ['skills'],
        message: `Keep up to ${MAX_SKILLS_PER_USER} skills on your shelf.`,
      });
    }
    const unique = new Set(list.map((item) => item.name.trim().toLowerCase())).size;
    if (unique !== list.length) {
      ctx.addIssue({ code: 'custom', path: ['skills'], message: 'Each skill should appear once.' });
    }
  }) satisfies z.ZodType<OnboardingCompleteRequest>;

export const addSkillSchema = z
  .object({
    name: trimmed(2, 60),
    declaredLevel: declaredLevelSchema.optional(),
    focusMilestone: trimmed(1, 300).optional(),
    plan: onboardingPlanSchema.optional(),
  })
  .strict() satisfies z.ZodType<AddSkillRequest>;

/** Own default schedule for a skill added later (not copied from another skill). */
export const DEFAULT_ADD_SKILL_PLAN: OnboardingPlanInput = {
  daysOfWeek: [false, true, true, true, true, true, false],
  minutesTarget: 20,
  preferredTime: '19:30',
  cueAfter: '',
  cuePlace: '',
};

export const selectSkillSchema = z
  .object({ skillId: z.string().uuid() })
  .strict() satisfies z.ZodType<SelectSkillRequest>;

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
    skillId: z.string().uuid().optional(),
    daysOfWeek: daysOfWeekSchema.optional(),
    minutesTarget: minuteString(MINUTES_TARGET_MIN, MINUTES_TARGET_MAX).optional(),
    preferredTime: preferredTimeSchema.optional(),
    ifThenText: trimmed(1, 200).optional(),
    cueAfter: z.string().trim().max(80).optional(),
    cuePlace: z.string().trim().max(80).optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.daysOfWeek !== undefined ||
      value.minutesTarget !== undefined ||
      value.preferredTime !== undefined ||
      value.ifThenText !== undefined ||
      value.cueAfter !== undefined ||
      value.cuePlace !== undefined,
    { message: 'Send at least one field to update.' },
  ) satisfies z.ZodType<UpdatePlanRequest>;

export const updateSkillFocusSchema = z
  .object({
    focusMilestone: trimmed(1, 300),
    skillId: z.string().uuid().optional(),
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
  active_skill_id?: string | null;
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
  catalogue_id?: string | null;
  created_at?: string;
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

const PROFILE_COLUMNS = 'id, display_name, ollie_lang, avatar_color, active_skill_id, onboarded_at, created_at';
const SKILL_COLUMNS = 'id, name, declared_level, ladder_json, focus_milestone, active, catalogue_id, created_at';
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
  throw AppError.internal('Could not load or save your profile. Try again.');
}

export function mapProfile(row: ProfileRow): Profile {
  return {
    id: row.id,
    displayName: row.display_name,
    ollieLang: isOllieLang(row.ollie_lang) ? row.ollie_lang : 'en-IN',
    avatarColor: isAvatarColor(row.avatar_color) ? row.avatar_color : 'marigold',
    activeSkillId: row.active_skill_id ?? null,
    onboardedAt: row.onboarded_at ?? null,
    createdAt: row.created_at,
  };
}

export function mapSkill(row: SkillRow): Skill {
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

export interface SkillWithPlan {
  skill: Skill;
  plan: HabitPlan;
  /** Global catalogue link (internal; not part of the public Skill shape). */
  catalogueId?: string | null;
}

interface SkillWithPlanRow extends SkillRow {
  habit_plans?: HabitPlanRow | HabitPlanRow[] | null;
}

/** Every active shelf skill + plan for a user (oldest first). One embedded query. */
export async function getSkillsWithPlans(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<SkillWithPlan[]> {
  const { data, error } = await admin
    .from('skills')
    .select(`${SKILL_COLUMNS}, habit_plans(${PLAN_COLUMNS})`)
    .eq('user_id', userId)
    .eq('active', true)
    .order('created_at', { ascending: true });
  if (error) dbFail('skills read', error);
  const skillRows = (data ?? []) as SkillWithPlanRow[];
  return skillRows.flatMap((row) => {
    const embedded = row.habit_plans;
    const planRow = Array.isArray(embedded) ? embedded[0] : embedded;
    if (!planRow) return [];
    return [{ skill: mapSkill(row), plan: mapHabitPlan(planRow), catalogueId: row.catalogue_id ?? null }];
  });
}

/** Load one owned skill + plan by id (active or archived). Does not depend on the selected skill. */
export async function getSkillAndPlanById(
  userId: string,
  skillId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<SkillWithPlan | null> {
  if (!skillId) return null;
  const { data: skillData, error: skillError } = await admin
    .from('skills')
    .select(SKILL_COLUMNS)
    .eq('id', skillId)
    .eq('user_id', userId)
    .maybeSingle();
  if (skillError) dbFail('skill read', skillError);
  if (!skillData) return null;
  const { data: planData, error: planError } = await admin
    .from('habit_plans')
    .select(PLAN_COLUMNS)
    .eq('skill_id', skillId)
    .maybeSingle();
  if (planError) dbFail('plan read', planError);
  if (!planData) return null;
  return { skill: mapSkill(skillData as SkillRow), plan: mapHabitPlan(planData as HabitPlanRow) };
}

function pickSelected(shelf: SkillWithPlan[], activeSkillId: string | null | undefined): SkillWithPlan | null {
  if (shelf.length === 0) return null;
  if (activeSkillId) {
    const match = shelf.find((entry) => entry.skill.id === activeSkillId);
    if (match) return match;
  }
  return shelf[0];
}

/**
 * Selected skill (profile.active_skill_id if it still points at an active shelf skill, else the
 * earliest active skill), or a specific owned + active skill when `requestedSkillId` is given.
 */
export async function getActiveSkillAndPlan(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
  requestedSkillId?: string | null,
): Promise<{ skill: Skill | null; plan: HabitPlan | null }> {
  if (requestedSkillId) {
    const specific = await getSkillAndPlanById(userId, requestedSkillId, admin);
    if (!specific || !specific.skill.active) {
      throw AppError.notFound("Could not find that skill on your shelf.");
    }
    return specific;
  }
  const [profile, shelf] = await Promise.all([getProfile(userId, admin), getSkillsWithPlans(userId, admin)]);
  const selected = pickSelected(shelf, profile.activeSkillId);
  return selected ?? { skill: null, plan: null };
}

/** Back-compat convenience: the selected skill only. */
export async function getActiveSkill(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<Skill | null> {
  const { skill } = await getActiveSkillAndPlan(userId, admin);
  return skill;
}

export interface OnboardingStatus {
  profile: Profile;
  skill: Skill | null;
  plan: HabitPlan | null;
  skills: SkillWithPlan[];
  needsOnboarding: boolean;
}

/** Single source of truth for "has this user finished onboarding" (profile + at least one skill/plan). */
export async function getOnboardingStatus(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<OnboardingStatus> {
  const [profile, shelf] = await Promise.all([getProfile(userId, admin), getSkillsWithPlans(userId, admin)]);
  const selected = pickSelected(shelf, profile.activeSkillId);
  return {
    profile,
    skill: selected?.skill ?? null,
    plan: selected?.plan ?? null,
    skills: shelf,
    needsOnboarding: profile.onboardedAt === null || !selected,
  };
}

/* ------------------------------------------------------------------ */
/* Shelf summaries                                                      */
/* ------------------------------------------------------------------ */

export interface SkillSummaryCheckinRow {
  id: string;
  skill_id: string;
  proof_date: string;
  logged_minutes: number | string | null;
  is_bonus: boolean;
  photo_path?: string | null;
  created_at?: string | null;
}

export interface SkillSummaryProofRow {
  id: string;
  checkin_id: string;
  status: string;
  is_bonus: boolean | null;
  performance_score: number | string | null;
  created_at: string;
}

/** Optional pre-fetched data so callers (bootstrap) don't repeat the same queries. */
export interface SkillSummariesPreload {
  profile: Profile;
  shelf: SkillWithPlan[];
  checkins?: SkillSummaryCheckinRow[];
  proofs?: SkillSummaryProofRow[];
  catalogueIds?: Array<string | null>;
  eloByCatalogue?: Map<string, import('@/lib/contracts').SkillElo>;
}

const SUMMARY_ACTIVE_EXCLUDED = ['void', 'rejected', 'failed', 'draft'] as const;

/** Resolve catalogue ids for a shelf (existing links win; legacy rows are linked once). */
async function resolveShelfCatalogueIds(
  admin: SupabaseClient,
  userId: string,
  shelf: SkillWithPlan[],
): Promise<Array<string | null>> {
  const hasMissing = shelf.some((entry) => !entry.catalogueId);
  if (!hasMissing) return shelf.map((entry) => entry.catalogueId ?? null);
  return Promise.all(
    shelf.map(async (entry) => {
      if (entry.catalogueId) return entry.catalogueId;
      const catalogue = await ensureSkillCatalogueForSkill(
        admin,
        { id: entry.skill.id, name: entry.skill.name, catalogue_id: null },
        userId,
      );
      return catalogue.id;
    }),
  );
}

/** Catalogue ids + global Elo map for a shelf in one batch (start before other reads to overlap). */
export async function getShelfSkillElos(
  admin: SupabaseClient,
  userId: string,
  shelf: SkillWithPlan[],
): Promise<{ catalogueIds: Array<string | null>; eloByCatalogue: Map<string, import('@/lib/contracts').SkillElo> }> {
  const catalogueIds = await resolveShelfCatalogueIds(admin, userId, shelf);
  const eloByCatalogue = await getSkillElosForCatalogueIds(admin, userId, catalogueIds);
  return { catalogueIds, eloByCatalogue };
}

function latestPracticePhotoPath(
  checkins: readonly SkillSummaryCheckinRow[],
  proofDate: string,
): string | null {
  let latest: SkillSummaryCheckinRow | null = null;
  for (const row of checkins) {
    if (row.proof_date !== proofDate) continue;
    const path = typeof row.photo_path === 'string' ? row.photo_path.trim() : '';
    if (!path) continue;
    if (!latest) {
      latest = row;
      continue;
    }
    const createdDiff = String(row.created_at ?? '').localeCompare(String(latest.created_at ?? ''));
    if (createdDiff > 0) latest = row;
  }
  return latest?.photo_path?.trim() || null;
}

function assembleSkillSummaries(
  profile: Profile,
  shelf: SkillWithPlan[],
  now: Date,
  checkins: SkillSummaryCheckinRow[],
  proofs: SkillSummaryProofRow[],
  catalogueIds: Array<string | null>,
  eloByCatalogue: Map<string, import('@/lib/contracts').SkillElo>,
  photoUrlByPath: Map<string, string>,
  eloWeekBySkill: Map<string, EloWeekDay[]>,
): SkillSummary[] {
  const selected = pickSelected(shelf, profile.activeSkillId);
  const selectedId = selected?.skill.id ?? null;
  const proofDate = proofDateFor(now);
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(proofDate, i - 6));

  const checkinById = new Map(checkins.map((row) => [row.id, row]));
  const proofsBySkill = new Map<string, SkillSummaryProofRow[]>();
  for (const proof of proofs) {
    const checkin = checkinById.get(proof.checkin_id);
    if (!checkin) continue;
    const list = proofsBySkill.get(checkin.skill_id) ?? [];
    list.push(proof);
    proofsBySkill.set(checkin.skill_id, list);
  }

  return shelf.map((entry, entryIndex) => {
    const skill = entry.skill;
    const plan = entry.plan;
    const catalogueId = catalogueIds[entryIndex] ?? null;
    const visual = skillVisualFor(skill.name);
    const skillCheckins = checkins.filter((row) => row.skill_id === skill.id);
    const weekMinutes = weekDates.map((date) =>
      skillCheckins
        .filter((row) => row.proof_date === date)
        .reduce((sum, row) => sum + Number(row.logged_minutes ?? 0), 0),
    );
    const skillProofs = proofsBySkill.get(skill.id) ?? [];
    const scoredProofs = skillProofs
      .filter((row) => row.status === 'scored' && row.is_bonus !== true)
      .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0));
    const todayCheckin = skillCheckins.find((row) => row.proof_date === proofDate) ?? null;
    const todayHasProof = todayCheckin
      ? skillProofs.some(
          (row) =>
            row.checkin_id === todayCheckin.id &&
            !(SUMMARY_ACTIVE_EXCLUDED as readonly string[]).includes(row.status),
        )
      : false;
    const latestScore =
      scoredProofs.length > 0 ? Number(scoredProofs[scoredProofs.length - 1].performance_score) : null;
    const scheduledInWeek = weekDates.filter((date) => isScheduledOn(date, plan.daysOfWeek)).length;
    const latestPhotoPath = latestPracticePhotoPath(skillCheckins, proofDate);
    return {
      id: skill.id,
      name: skill.name,
      declaredLevel: skill.declaredLevel,
      focusMilestone: skill.focusMilestone,
      themeKey: visual.themeKey,
      icon: visual.icon,
      plan,
      isSelected: skill.id === selectedId,
      scheduledToday: isScheduledOn(proofDate, plan.daysOfWeek),
      minutesThisWeek: weekMinutes.reduce((a, b) => a + b, 0),
      weeklyTargetMinutes: plan.minutesTarget * scheduledInWeek,
      daysThisWeek: weekDates.filter((date) => skillCheckins.some((row) => row.proof_date === date)).length,
      weekMinutes,
      totalMinutes: skillCheckins.reduce((sum, row) => sum + Number(row.logged_minutes ?? 0), 0),
      totalProofs: scoredProofs.length,
      lastProofScore: latestScore !== null && Number.isFinite(latestScore) ? latestScore : null,
      todayCheckinId: todayCheckin?.id ?? null,
      todayHasProof,
      photoUrl: latestPhotoPath ? photoUrlByPath.get(latestPhotoPath) ?? null : null,
      elo: (catalogueId ? eloByCatalogue.get(catalogueId) : null) ?? { ...UNRATED_SKILL_ELO },
      ...(eloWeekBySkill.get(skill.id) ? { eloWeek: eloWeekBySkill.get(skill.id) } : {}),
    };
  });
}

/**
 * Shelf cards for every active skill: selected flag, schedule today, weekly minutes vs target,
 * total minutes/proofs, latest score, and today's check-in/proof flags.
 * "Last 7 Proof Days" = today and the six Proof Days before it.
 */
export async function buildSkillSummaries(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
  preload?: SkillSummariesPreload,
): Promise<SkillSummary[]> {
  const [profile, shelf] = preload
    ? [preload.profile, preload.shelf]
    : await Promise.all([getProfile(userId, admin), getSkillsWithPlans(userId, admin)]);
  if (shelf.length === 0) return [];

  const checkinsPromise: PromiseLike<{ data: unknown; error: { code?: string } | null }> =
    preload?.checkins
      ? Promise.resolve({ data: preload.checkins, error: null })
      : admin
          .from('checkins')
          .select('id, skill_id, proof_date, logged_minutes, is_bonus, photo_path, created_at')
          .eq('user_id', userId)
          .in('skill_id', shelf.map((entry) => entry.skill.id));
  const proofsPromise: PromiseLike<{ data: unknown; error: { code?: string } | null }> =
    preload?.proofs
      ? Promise.resolve({ data: preload.proofs, error: null })
      : admin
          .from('proofs')
          .select('id, checkin_id, status, is_bonus, performance_score, created_at')
          .eq('user_id', userId);
  const eloPromise: PromiseLike<{
    catalogueIds: Array<string | null>;
    eloByCatalogue: Map<string, import('@/lib/contracts').SkillElo>;
  }> =
    preload?.eloByCatalogue && preload.catalogueIds
      ? Promise.resolve({
          catalogueIds: preload.catalogueIds,
          eloByCatalogue: preload.eloByCatalogue,
        })
      : getShelfSkillElos(admin, userId, shelf);

  const [checkinsResult, proofsResult, shelfElos] = await Promise.all([
    checkinsPromise,
    proofsPromise,
    eloPromise,
  ]);
  if (checkinsResult.error || proofsResult.error) {
    console.error('[profiles] skill summaries read failed', {
      code: checkinsResult.error?.code ?? proofsResult.error?.code,
    });
    throw AppError.internal('Could not load your skills. Try again.');
  }
  const checkinRows = (checkinsResult.data ?? []) as SkillSummaryCheckinRow[];
  const proofDate = proofDateFor(now);
  const latestPhotoPaths = shelf.map((entry) =>
    latestPracticePhotoPath(
      checkinRows.filter((row) => row.skill_id === entry.skill.id),
      proofDate,
    ),
  );
  const photoUrlByPath = await signPracticePhotos(admin, latestPhotoPaths);

  /* Daily Elo deltas for the shelf cards: ledger rows for this week's rated proofs. */
  const proofRows = (proofsResult.data ?? []) as SkillSummaryProofRow[];
  const weekRange = weekRangeForProofDate(proofDate);
  const skillIds = shelf.map((entry) => entry.skill.id);
  const checkinById = new Map(checkinRows.map((row) => [row.id, row]));
  const catalogueBySkill = new Map<string, string | null>(
    shelf.map((entry, index) => [entry.skill.id, shelfElos.catalogueIds[index] ?? null]),
  );
  const ratedWeekEntries: Array<{ proofId: string; proofDate: string; skillId: string; catalogueId: string }> = [];
  if (weekRange) {
    for (const proof of proofRows) {
      if (proof.status !== 'scored' || proof.is_bonus === true) continue;
      const checkin = checkinById.get(proof.checkin_id);
      if (!checkin) continue;
      if (checkin.proof_date < weekRange.start || checkin.proof_date > weekRange.end) continue;
      const catalogueId = catalogueBySkill.get(checkin.skill_id);
      if (!catalogueId) continue;
      ratedWeekEntries.push({
        proofId: proof.id,
        proofDate: checkin.proof_date,
        skillId: checkin.skill_id,
        catalogueId,
      });
    }
  }
  const ledger = await loadProofEloRows(
    admin,
    userId,
    ratedWeekEntries.map((entry) => entry.proofId),
  );
  const deltasBySkill = new Map<string, Record<string, number>>();
  for (const entry of ratedWeekEntries) {
    const row = ledger.get(entry.proofId);
    if (!row) continue;
    if (row.catalogueId && row.catalogueId !== entry.catalogueId) continue;
    const map = deltasBySkill.get(entry.skillId) ?? {};
    map[entry.proofDate] = (map[entry.proofDate] ?? 0) + row.delta;
    deltasBySkill.set(entry.skillId, map);
  }
  const eloWeekBySkill = new Map<string, EloWeekDay[]>();
  for (const entry of shelf) {
    const skillId = entry.skill.id;
    const catalogueId = catalogueBySkill.get(skillId) ?? null;
    if (!catalogueId || !skillIds.includes(skillId)) continue;
    const week = buildEloWeek(proofDate, entry.plan.daysOfWeek, deltasBySkill.get(skillId) ?? {}, {
      markToday: true,
    });
    if (week) eloWeekBySkill.set(skillId, week);
  }

  return assembleSkillSummaries(
    profile,
    shelf,
    now,
    checkinRows,
    proofRows,
    shelfElos.catalogueIds,
    shelfElos.eloByCatalogue,
    photoUrlByPath,
    eloWeekBySkill,
  );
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
  const { skill, plan } = await getActiveSkillAndPlan(userId, admin, data.skillId);
  if (!skill || !plan) throw new AppError('conflict', 'Finish onboarding before editing your plan.');

  const patch: Record<string, unknown> = {};
  if (data.daysOfWeek !== undefined) patch.days_of_week = data.daysOfWeek;
  if (data.minutesTarget !== undefined) patch.minutes_target = data.minutesTarget;
  if (data.preferredTime !== undefined) patch.preferred_time = data.preferredTime;
  if (data.ifThenText !== undefined) {
    patch.if_then_text = data.ifThenText;
  } else if (data.minutesTarget !== undefined || data.preferredTime !== undefined) {
    /* Ollie chat (or any PATCH that only moves minutes/time) must not leave the default
       "…practise 20 min Guitar." sentence stale on Today/skill detail. */
    const adapted = adaptIfThenText(plan.ifThenText, {
      minutesTarget: data.minutesTarget ?? plan.minutesTarget,
      preferredTime: data.preferredTime ?? plan.preferredTime,
    });
    if (adapted !== plan.ifThenText) patch.if_then_text = adapted;
  }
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
  const { focusMilestone, skillId } = parseInput(updateSkillFocusSchema, input, 'Focus update');
  const { skill } = await getActiveSkillAndPlan(userId, admin, skillId);
  if (!skill) throw new AppError('conflict', 'Finish onboarding before choosing a focus.');
  /* Focus freedom: any 1–300 character statement is allowed, not only ladder can-dos. */

  const { data: row, error } = await admin
    .from('skills')
    .update({ focus_milestone: focusMilestone })
    .eq('id', skill.id)
    .eq('user_id', userId)
    .select(SKILL_COLUMNS)
    .maybeSingle();
  if (error) dbFail('focus update', error);
  if (!row) throw AppError.notFound('Skill not found.');
  return mapSkill(row as SkillRow);
}

/** Update the declared level of one shelf skill (Ollie add_skill update path). */
export async function updateSkillDeclaredLevel(
  userId: string,
  skillId: string,
  declaredLevel: DeclaredLevel,
  admin: SupabaseClient = createAdminClient(),
): Promise<void> {
  const { data, error } = await admin
    .from('skills')
    .update({ declared_level: declaredLevel })
    .eq('id', skillId)
    .eq('user_id', userId)
    .select('id')
    .maybeSingle();
  if (error) dbFail('skill level update', error);
  if (!data) throw AppError.notFound('Skill not found.');
}

interface PlanInputFields {
  daysOfWeek: boolean[];
  minutesTarget: number;
  preferredTime: string;
  ifThenText: string;
  cueAfter?: string;
  cuePlace?: string;
}

async function upsertPlanForSkill(
  admin: SupabaseClient,
  userId: string,
  skillId: string,
  plan: PlanInputFields,
): Promise<HabitPlan> {
  const fields = {
    days_of_week: plan.daysOfWeek,
    minutes_target: plan.minutesTarget,
    preferred_time: plan.preferredTime,
    if_then_text: plan.ifThenText,
    cue_after: plan.cueAfter && plan.cueAfter.trim() ? plan.cueAfter.trim() : null,
    cue_place: plan.cuePlace && plan.cuePlace.trim() ? plan.cuePlace.trim() : null,
  };
  const { data: existing, error: readError } = await admin
    .from('habit_plans')
    .select('id')
    .eq('skill_id', skillId)
    .maybeSingle();
  if (readError) dbFail('plan read', readError);

  if (existing) {
    const { data: row, error } = await admin
      .from('habit_plans')
      .update(fields)
      .eq('id', (existing as { id: string }).id)
      .select(PLAN_COLUMNS)
      .maybeSingle();
    if (error) dbFail('plan update', error);
    if (!row) throw AppError.internal('Could not save your practice plan. Try again.');
    return mapHabitPlan(row as HabitPlanRow);
  }
  const { data: row, error } = await admin
    .from('habit_plans')
    .insert({ skill_id: skillId, user_id: userId, ...fields })
    .select(PLAN_COLUMNS)
    .maybeSingle();
  if (error) dbFail('plan insert', error);
  if (!row) throw AppError.internal('Could not save your practice plan. Try again.');
  return mapHabitPlan(row as HabitPlanRow);
}

function uniqueSkillName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 60);
}

interface PreparedSkill {
  name: string;
  declaredLevel: DeclaredLevel;
  ladder: Ladder;
  focus: string;
  plan: OnboardingPlanInput;
  catalogueId: string;
}

function focusForSkill(ladder: Ladder, declaredLevel: DeclaredLevel, requested?: string): string {
  if (requested && ladderCanDos(ladder).includes(requested)) return requested;
  return defaultFocusFor(ladder, declaredLevel);
}

/**
 * Save onboarding for 1–5 skills sharing one habit plan + Ollie language.
 * Ladders supplied by the client are used as-is (validated); missing ones come from Ollie
 * (DeepSeek structured JSON with template fallback, never throws) with bounded concurrency
 * (≤2) and one shared ~28s budget. Re-submitting a same-name skill reuses/updates its ladder
 * without calling AI. Enforces existing + newly added shelf skills ≤ MAX_SKILLS_PER_USER.
 * Not a DB transaction: newly inserted skills are deleted again if a later write fails.
 */
export const ONBOARDING_LADDER_BUDGET_MS = 28_000;
export const ONBOARDING_LADDER_CONCURRENCY = 2;

export async function completeOnboarding(
  userId: string,
  input: OnboardingCompleteRequest,
  admin: SupabaseClient = createAdminClient(),
): Promise<OnboardingCompleteResponse> {
  const data = parseInput(onboardingCompleteSchema, input, 'Onboarding details');
  const requestedSkills = effectiveOnboardingSkills(data);
  if (requestedSkills.length === 0) throw AppError.validation('Add at least one skill.');
  if (requestedSkills.length > MAX_SKILLS_PER_USER) {
    throw AppError.validation(`Keep up to ${MAX_SKILLS_PER_USER} skills on your shelf.`);
  }

  const existingShelf = await getSkillsWithPlans(userId, admin);
  const existingByName = new Map(existingShelf.map((entry) => [entry.skill.name.trim().toLowerCase(), entry]));

  // Existing + newly added skills both stay on the shelf; reject before spending any AI.
  const requestedUniqueKeys = new Set(requestedSkills.map((item) => uniqueSkillName(item.name).toLowerCase()));
  const newSkillCount = [...requestedUniqueKeys].filter((key) => !existingByName.has(key)).length;
  if (existingShelf.length + newSkillCount > MAX_SKILLS_PER_USER) {
    throw AppError.validation(`Keep up to ${MAX_SKILLS_PER_USER} skills on your shelf.`);
  }

  // Ladders: supplied → existing same-name skill (skip AI) → Ollie (bounded concurrency/budget).
  const deadlineAt = Date.now() + ONBOARDING_LADDER_BUDGET_MS;
  const prepared = new Array<PreparedSkill>(requestedSkills.length);
  let nextSkillIndex = 0;
  const prepareOne = async (index: number): Promise<void> => {
    const item = requestedSkills[index];
    const name = uniqueSkillName(item.name);
    const existing = existingByName.get(name.toLowerCase());
    // Trust a supplied (e.g. client preview) ladder only if it is real content; a stub/echo
    // falls through to the existing ladder / Ollie + template fallback.
    const suppliedLadder = item.ladder && !isPlaceholderLadder(item.ladder) ? item.ladder : null;
    const plan = item.plan ?? data.plan;
    const ladder =
      suppliedLadder ??
      existing?.skill.ladder ??
      (await generateLadder({
        skill: name,
        declaredLevel: item.declaredLevel,
        minutes: plan.minutesTarget,
        language: data.ollieLang,
        admin,
        userId,
        route: 'POST /api/onboarding/complete',
        deadlineAt,
      }));
    const catalogueId = await catalogueIdForNewSkill(admin, name, userId);
    prepared[index] = {
      name,
      declaredLevel: item.declaredLevel,
      ladder,
      focus: focusForSkill(ladder, item.declaredLevel, item.focusMilestone),
      plan,
      catalogueId,
    };
  };
  const workerCount = Math.min(ONBOARDING_LADDER_CONCURRENCY, requestedSkills.length);
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      for (;;) {
        const index = nextSkillIndex;
        nextSkillIndex += 1;
        if (index >= requestedSkills.length) return;
        await prepareOne(index);
      }
    }),
  );

  let firstSkillId: string | null = null;
  const saved: Array<{ id: string; name: string }> = [];
  const newlyInserted: string[] = [];

  try {
    for (const item of prepared) {
      const existing = existingByName.get(item.name.toLowerCase());
      const fields = {
        name: item.name,
        declared_level: item.declaredLevel,
        ladder_json: item.ladder,
        focus_milestone: item.focus,
        catalogue_id: item.catalogueId,
      };
      let skillId: string;
      if (existing) {
        const { data: row, error } = await admin
          .from('skills')
          .update(fields)
          .eq('id', existing.skill.id)
          .eq('user_id', userId)
          .select('id')
          .maybeSingle();
        if (error) dbFail('skill update', error);
        if (!row) throw AppError.internal('Could not save your skill. Try again.');
        skillId = (row as { id: string }).id;
      } else {
        const { data: row, error } = await admin
          .from('skills')
          .insert({ user_id: userId, ...fields, active: true })
          .select('id')
          .single();
        if (error) dbFail('skill insert', error);
        if (!row) throw AppError.internal('Could not save your skill. Try again.');
        skillId = (row as { id: string }).id;
        newlyInserted.push(skillId);
      }

      const plan = item.plan;
      const suppliedIfThen = plan.ifThenText?.trim();
      const planCuePlace = plan.cuePlace ?? '';
      const planCueAfter = plan.cueAfter ?? '';
      const ifThenText = suppliedIfThen && suppliedIfThen.length > 0
        ? suppliedIfThen
        : composeIfThen(planCuePlace, planCueAfter, plan.minutesTarget, item.name);
      await upsertPlanForSkill(admin, userId, skillId, {
        daysOfWeek: plan.daysOfWeek,
        minutesTarget: plan.minutesTarget,
        preferredTime: plan.preferredTime,
        ifThenText,
        cueAfter: planCueAfter,
        cuePlace: planCuePlace,
      });

      if (!firstSkillId) firstSkillId = skillId;
      saved.push({ id: skillId, name: item.name });
    }

    const { error: profileError } = await admin
      .from('profiles')
      .update({
        ollie_lang: data.ollieLang,
        onboarded_at: new Date().toISOString(),
        active_skill_id: firstSkillId,
      })
      .eq('id', userId);
    if (profileError) dbFail('profile onboarding update', profileError);
  } catch (error) {
    if (newlyInserted.length > 0) {
      const { error: cleanupError } = await admin
        .from('skills')
        .delete()
        .in('id', newlyInserted)
        .eq('user_id', userId);
      if (cleanupError) {
        console.error('[profiles] onboarding cleanup failed', { code: cleanupError.code });
      }
    }
    if (error instanceof AppError) throw error;
    console.error('[profiles] onboarding failed', {
      name: error instanceof Error ? error.name : 'unknown',
    });
    throw AppError.internal('Could not save your onboarding. Try again.');
  }

  return { ok: true, nextPath: PAGES.today, skills: saved };
}

/**
 * Add one more skill to the shelf. Copies the selected skill's habit plan (same days/minutes/time/cues,
 * if-then recomposed for the new skill), builds a ladder via Ollie, and leaves active_skill_id alone.
 */
export async function addSkill(
  userId: string,
  input: AddSkillRequest,
  admin: SupabaseClient = createAdminClient(),
  now: Date = new Date(),
): Promise<AddSkillResponse> {
  const data = parseInput(addSkillSchema, input, 'Skill');
  const name = uniqueSkillName(data.name);
  if (name.length < 2) throw AppError.validation('Skill name must be at least 2 characters.');

  const [profile, shelf] = await Promise.all([getProfile(userId, admin), getSkillsWithPlans(userId, admin)]);
  if (profile.onboardedAt === null || shelf.length === 0) {
    throw new AppError('conflict', 'Finish onboarding before adding another skill.');
  }
  if (shelf.length >= MAX_SKILLS_PER_USER) {
    throw new AppError(
      'conflict',
      `Your shelf fits up to ${MAX_SKILLS_PER_USER} skills. Remove one before adding another.`,
    );
  }
  const nameKey = skillNameMatchKey(name);
  if (shelf.some((entry) => skillNameMatchKey(entry.skill.name) === nameKey)) {
    throw new AppError('conflict', 'You already track that skill.');
  }

  // Each added skill gets its own schedule: supplied plan, else sensible own default.
  const planInput = data.plan ?? DEFAULT_ADD_SKILL_PLAN;
  const level: DeclaredLevel = data.declaredLevel ?? 'some';
  const ladder = await generateLadder({
    skill: name,
    declaredLevel: level,
    minutes: planInput.minutesTarget,
    language: profile.ollieLang,
    admin,
    userId,
    route: 'POST /api/skills',
  });
  const focus = focusForSkill(ladder, level, data.focusMilestone);
  const catalogueId = await catalogueIdForNewSkill(admin, name, userId);

  const { data: inserted, error: insertError } = await admin
    .from('skills')
    .insert({
      user_id: userId,
      name,
      declared_level: level,
      ladder_json: ladder,
      focus_milestone: focus,
      active: true,
      catalogue_id: catalogueId,
    })
    .select(SKILL_COLUMNS)
    .single();
  if (insertError || !inserted) dbFail('skill insert', insertError);
  const skill = mapSkill(inserted as SkillRow);

  let plan: HabitPlan;
  try {
    const cuePlace = planInput.cuePlace ?? '';
    const cueAfter = planInput.cueAfter ?? '';
    const suppliedIfThen = planInput.ifThenText?.trim();
    plan = await upsertPlanForSkill(admin, userId, skill.id, {
      daysOfWeek: [...planInput.daysOfWeek],
      minutesTarget: planInput.minutesTarget,
      preferredTime: planInput.preferredTime,
      ifThenText: suppliedIfThen && suppliedIfThen.length > 0
        ? suppliedIfThen
        : composeIfThen(cuePlace, cueAfter, planInput.minutesTarget, name),
      cueAfter,
      cuePlace,
    });
  } catch (error) {
    const { error: cleanupError } = await admin.from('skills').delete().eq('id', skill.id).eq('user_id', userId);
    if (cleanupError) console.error('[profiles] addSkill cleanup failed', { code: cleanupError.code });
    throw error;
  }

  const skills = await buildSkillSummaries(userId, admin, now);
  return { skill, plan, skills };
}

/** Point Today at one active skill on the shelf. */
export async function selectSkill(
  userId: string,
  input: SelectSkillRequest,
  admin: SupabaseClient = createAdminClient(),
): Promise<SelectSkillResponse> {
  const { skillId } = parseInput(selectSkillSchema, input, 'Skill selection');
  const entry = await getSkillAndPlanById(userId, skillId, admin);
  if (!entry || !entry.skill.active) {
    throw AppError.notFound("Could not find that skill on your shelf.");
  }
  const { error } = await admin.from('profiles').update({ active_skill_id: skillId }).eq('id', userId);
  if (error) dbFail('skill select', error);
  return { ok: true, skillId };
}
