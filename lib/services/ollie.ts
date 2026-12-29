// Server-only Ollie voice-agent service: DB-grounded onboarding / coach / progress chat,
// one-action application on real shelf data, Bulbul TTS orchestration and Saaras STT.
//
// Every AI/TTS failure degrades to a deterministic reply (never a 500 for chat/transcribe-unclear);
// auth, guards on transcribe, and profile/shelf preconditions still surface as AppError.

import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  CheckinRequest,
  OllieActionSummary,
  OllieChatMessage,
  OllieChatRequest,
  OllieChatResponse,
  OllieLang,
  OllieSpeakRequest,
  OllieSpeakResponse,
  OnboardingCompleteRequest,
  OnboardingProposal,
  UpdatePlanRequest,
  VoiceTranscribeResponse,
} from '@/lib/contracts';
import { ALLOWED_AUDIO_MIME, MAX_AUDIO_BYTES, isOllieLang } from '@/lib/domain/types';
import { languageForText, replyLanguageFor } from '@/lib/domain/languages';
import { AppError } from '@/lib/domain/errors';
import {
  STARTER_SKILL_NAMES,
  cleanSkillName,
  skillNameMatchKey,
} from '@/lib/domain/skills';
import {
  COACH_SCHEMA,
  COACH_SCHEMA_NAME,
  OLLIE_LOG_MINUTES_MAX,
  OLLIE_LOG_MINUTES_MIN,
  OLLIE_LOG_NOTE_MAX,
  OLLIE_PROMPT_VERSION,
  ONBOARDING_SCHEMA,
  ONBOARDING_SCHEMA_NAME,
  PROGRESS_SCHEMA,
  PROGRESS_SCHEMA_NAME,
  cleanSpeechText,
  defaultCoachSuggestions,
  defaultOnboardingSuggestions,
  deterministicFocusIdeas,
  fallbackCoachReply,
  fallbackOnboardingReply,
  isAllowedOllieSpeakText,
  matchShelfSkill,
  normalizeOllieAction,
  ollieSystemPrompt,
  sanitizeProposal,
  sanitizeMultilineReplyText,
  sanitizeReplyText,
  sanitizeSuggestions,
  validateCoachOutput,
  validateOnboardingOutput,
  type OllieAction,
  type OllieGroundState,
  type OllieOnboardingModelOutput,
  type OllieCoachModelOutput,
} from '@/lib/ai/ollie';
import { transcribeAudio } from '@/lib/ai/transcribe';
import { isGuardAppError, callChatJson, chatModelSpecs, synthesizeAndStoreCached, ttsSpeakerFor } from '@/lib/sarvam/client';
import { requireSarvamEnv } from '@/lib/env';
import { getBootstrap } from '@/lib/services/bootstrap';
import {
  DEFAULT_ADD_SKILL_PLAN,
  MAX_SKILLS_PER_USER,
  addSkill,
  getProfile,
  getSkillsWithPlans,
  ladderCanDos,
  selectSkill,
  updatePlan,
  updateSkillDeclaredLevel,
  updateSkillFocus,
  type SkillWithPlan,
} from '@/lib/services/profiles';
import { getSkillOverview } from '@/lib/services/skillOverview';
import { createCheckin } from '@/lib/services/checkins';

/* ------------------------------------------------------------------ */
/* Internal helpers                                                     */
/* ------------------------------------------------------------------ */

function errorCodeOf(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) return String((error as { code?: unknown }).code);
  return error instanceof Error ? error.name : 'unknown';
}

function logFallback(scope: string, error: unknown): void {
  // Never log message content or transcripts — only the error kind/code.
  console.error(`[ollie] ${scope} fallback`, { code: errorCodeOf(error) });
}

async function synthesizeReplyAudio(params: {
  admin: SupabaseClient;
  userId: string;
  reply: string;
  language: OllieLang;
  route: string;
}): Promise<string | null> {
  try {
    const text = cleanSpeechText(params.reply, 400);
    if (!text) return null;
    const env = requireSarvamEnv();
    const outcome = await synthesizeAndStoreCached({
      ctx: { admin: params.admin, userId: params.userId, proofId: null, route: params.route },
      text,
      languageCode: params.language,
      speaker: ttsSpeakerFor(params.language, env.ttsSpeakersJson),
      timeoutMs: 3000,
      deadlineMs: 6500,
    });
    return outcome.audioUrl ?? null;
  } catch (error) {
    logFallback('tts', error);
    return null;
  }
}

/** Last 8 messages, each capped at 800 chars (keeps coach state lean). */
export function trimOllieMessages(messages: OllieChatMessage[]): OllieChatMessage[] {
  return messages.slice(-8).map((message) => ({
    role: message.role,
    content: String(message.content ?? '').slice(0, 800),
  }));
}

/** Compact Ollie coach shelf state: omits per-skill can-do arrays (sent once as ladder_can_do). */
export function mapOllieShelfState(shelf: SkillWithPlan[]): OllieGroundState['shelf'] {
  return shelf.map(({ skill, plan }) => ({
    id: skill.id,
    name: skill.name,
    declaredLevel: skill.declaredLevel,
    focus: skill.focusMilestone || null,
    plan: {
      minutesTarget: plan.minutesTarget,
      daysOfWeek: [...plan.daysOfWeek],
      preferredTime: plan.preferredTime,
      ...(plan.cueAfter ? { cueAfter: plan.cueAfter } : {}),
      ...(plan.cuePlace ? { cuePlace: plan.cuePlace } : {}),
    },
  }));
}

/* ------------------------------------------------------------------ */
/* Onboarding chat                                                      */
/* ------------------------------------------------------------------ */

async function handleOnboardingChat(params: {
  userId: string;
  profileName: string;
  language: OllieLang;
  request: OllieChatRequest;
  admin: SupabaseClient;
}): Promise<OllieChatResponse> {
  const { userId, profileName, language, request, admin } = params;
  const priorRaw = request.proposal ?? null;
  const prior = priorRaw ? sanitizeProposal(priorRaw, priorRaw) : sanitizeProposal(null);
  const messages = trimOllieMessages(Array.isArray(request.messages) ? request.messages : []);

  let reply = '';
  let suggestions: string[] = [];
  let proposal: OnboardingProposal = prior;

  try {
    const env = requireSarvamEnv();
    const outcome = await callChatJson<OllieOnboardingModelOutput>({
      ctx: { admin, userId, proofId: null, route: 'ollie.chat.onboarding' },
      models: chatModelSpecs(env),
      system: ollieSystemPrompt('onboarding'),
      state: {
        surface: 'onboarding',
        language,
        display_name: profileName,
        prior_proposal: prior,
        messages,
        starter_skills: [...STARTER_SKILL_NAMES],
        prompt_version: OLLIE_PROMPT_VERSION,
      },
      schemaName: ONBOARDING_SCHEMA_NAME,
      schema: ONBOARDING_SCHEMA,
      maxTokens: 500,
      temperature: 0.4,
      timeoutMs: 10_000,
      deadlineMs: 21_000,
      validate: validateOnboardingOutput,
    });

    if (outcome.ok && outcome.value) {
      const modelReply = sanitizeReplyText(outcome.value.reply, '');
      if (modelReply) {
        proposal = sanitizeProposal(outcome.value.proposal, prior);
        reply = modelReply;
        suggestions = sanitizeSuggestions(outcome.value.suggestions, defaultOnboardingSuggestions(proposal));
      }
    } else {
      logFallback('onboarding.chat', new Error(outcome.violations[0] ?? 'model_failed'));
    }
  } catch (error) {
    logFallback('onboarding.chat', error);
  }

  if (!reply) {
    const fallback = fallbackOnboardingReply({ messages: request.messages, proposal: prior });
    reply = fallback.reply;
    proposal = fallback.proposal;
    suggestions = sanitizeSuggestions(fallback.suggestions, defaultOnboardingSuggestions(proposal));
  }

  const replyLanguage = replyLanguageFor(reply, request.messages, language);
  const audioUrl = await synthesizeReplyAudio({
    admin,
    userId,
    reply,
    language: replyLanguage,
    route: 'ollie.chat.onboarding',
  });

  return {
    reply,
    audioUrl,
    languageCode: replyLanguage,
    suggestions,
    ready: proposal.skills.length >= 1,
    proposal,
  };
}

/* ------------------------------------------------------------------ */
/* Coach / progress chat                                                */
/* ------------------------------------------------------------------ */

async function buildGroundState(params: {
  userId: string;
  surface: 'coach' | 'progress';
  profileName: string;
  language: OllieLang;
  request: OllieChatRequest;
  admin: SupabaseClient;
  profileActiveSkillId: string | null;
}): Promise<{
  state: OllieGroundState;
  shelf: SkillWithPlan[];
  target: SkillWithPlan;
  selected: SkillWithPlan;
}> {
  const { userId, surface, profileName, language, request, admin, profileActiveSkillId } = params;
  const shelf = await getSkillsWithPlans(userId, admin);
  if (shelf.length === 0) {
    throw new AppError('conflict', 'Finish onboarding to chat with Ollie.');
  }
  const selected =
    (profileActiveSkillId ? shelf.find((entry) => entry.skill.id === profileActiveSkillId) : null) ?? shelf[0];
  const target =
    (typeof request.skillId === 'string' && request.skillId
      ? shelf.find((entry) => entry.skill.id === request.skillId)
      : null) ?? selected;

  const now = new Date();
  const bootstrap = await getBootstrap(userId, now, admin);
  const today = bootstrap.today;
  const overview = surface === 'progress' ? await getSkillOverview(userId, admin, now, target.skill.id) : null;
  const summaryBySkillId = new Map((bootstrap.skills ?? []).map((summary) => [summary.id, summary]));
  const targetSummary = summaryBySkillId.get(target.skill.id) ?? null;
  const selectedIsTarget = Boolean(today && (!today.skillId || today.skillId === target.skill.id));
  const checkinLogged = today
    ? selectedIsTarget
      ? Boolean(today?.checkin)
      : Boolean(targetSummary?.todayCheckinId)
    : Boolean(targetSummary?.todayCheckinId);
  const targetWeekMinutes = targetSummary?.weekMinutes;
  const targetMinutesToday = today
    ? selectedIsTarget
      ? today.checkin?.loggedMinutes ?? null
      : checkinLogged && Array.isArray(targetWeekMinutes) && targetWeekMinutes.length > 0
        ? targetWeekMinutes[targetWeekMinutes.length - 1] ?? null
        : null
    : null;
  const shelfState = mapOllieShelfState(shelf).map((entry) => {
    const summary = summaryBySkillId.get(entry.id);
    return {
      ...entry,
      checkinLogged:
        today && (!today.skillId || today.skillId === entry.id)
          ? Boolean(today.checkin)
          : Boolean(summary?.todayCheckinId),
    };
  });

  const state: OllieGroundState = {
    surface,
    language,
    profile: { displayName: profileName },
    selectedSkillId: selected.skill.id,
    selectedSkillName: selected.skill.name,
    targetSkillId: target.skill.id,
    targetSkillName: target.skill.name,
    // Shelf entries stay small; the target skill's ladder can-dos are sent once as
    // `ladder_can_do` in the coach state (see handleCoachChat).
    shelf: shelfState,
    today: today
      ? {
          proofDate: today.proofDate,
          cta: today.cta,
          checkinLogged,
          checkinMinutes: targetMinutesToday,
          checkinMode: selectedIsTarget && today.checkin ? today.checkin.mode : null,
          proofStatus: today.proof ? today.proof.status : null,
          proofScore: today.proof && typeof today.proof.proofScore === 'number' ? today.proof.proofScore : null,
          proofAlreadySubmitted: today.proofAlreadySubmitted === true,
          dayProofSkillName: today.dayProofSkillName ?? null,
          focusMilestone: today.focusMilestone || null,
          twoMinAction: today.twoMinPlan?.action ?? null,
          recentSessions: (today.recentSessions ?? []).slice(0, 4).map((session) => ({
            proofDate: session.proofDate,
            minutes: session.minutes,
            note: session.note,
            proofScore: session.proofScore,
            status: session.status,
          })),
        }
      : null,
    overview: overview
      ? {
          skillName: overview.skill.name,
          stats: {
            proofQuality: overview.stats.proofQuality,
            growthIndex: overview.stats.growthIndex,
            consistency: overview.stats.consistency,
            totalMinutes: overview.stats.totalMinutes,
            proofsFull: overview.stats.proofsFull,
            proofsRescue: overview.stats.proofsRescue,
            currentStreak: overview.stats.currentStreak,
          },
          weekly: overview.weekly
            ? {
                totalMinutes: overview.weekly.totalMinutes,
                targetMinutes: overview.weekly.targetMinutes,
                daysLogged: overview.weekly.daysLogged,
                latestProofScore: overview.weekly.latestProofScore,
              }
            : null,
          practiceLog: overview.practiceLog.slice(0, 5).map((entry) => ({
            proofDate: entry.proofDate,
            dayStatus: entry.dayStatus,
            loggedMinutes: entry.loggedMinutes,
            note: entry.note ?? null,
            proofScore: entry.proofScore,
          })),
          notebookTitles: overview.notebook.slice(0, 3).map((entry) => entry.title),
        }
      : null,
  };

  return { state, shelf, target, selected };
}

const SKILL_MISMATCH_DETAIL = "I couldn't match that skill on your shelf.";

const ADD_SKILL_LEVELS = ['new', 'some', 'comfortable'] as const;

function validAddSkillLevel(raw: unknown): 'new' | 'some' | 'comfortable' | undefined {
  return typeof raw === 'string' && (ADD_SKILL_LEVELS as readonly string[]).includes(raw)
    ? (raw as 'new' | 'some' | 'comfortable')
    : undefined;
}

function validAddSkillDays(raw: unknown): boolean[] | undefined {
  if (!Array.isArray(raw) || raw.length !== 7 || !raw.every((value) => typeof value === 'boolean')) return undefined;
  const days = raw.map((value) => value === true);
  return days.filter(Boolean).length >= 2 ? days : undefined;
}

function validAddSkillMinutes(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isInteger(raw) && raw >= 5 && raw <= 120 ? raw : undefined;
}

function validAddSkillTime(raw: unknown): string | undefined {
  return typeof raw === 'string' && /^((0[6-9])|(1[0-9])|(2[0-1])):[0-5][0-9]$/.test(raw) ? raw : undefined;
}

export interface OllieActionDeps {
  addSkill?: typeof addSkill;
  updatePlan?: typeof updatePlan;
  updateSkillDeclaredLevel?: typeof updateSkillDeclaredLevel;
  createCheckin?: typeof createCheckin;
}

function logPracticeFailure(error: unknown, skillName: string): OllieActionSummary {
  if (error instanceof AppError) {
    if (error.code === 'already_checked_in') {
      return { type: 'log_practice', detail: `Already logged ${skillName} today.` };
    }
    return { type: 'error', detail: error.message || "Couldn't log that practice." };
  }
  logFallback('log_practice', error);
  return { type: 'error', detail: "Couldn't log that practice." };
}

export async function applyOllieAction(params: {
  userId: string;
  action: OllieAction;
  shelf: SkillWithPlan[];
  target: SkillWithPlan;
  admin: SupabaseClient;
  deps?: OllieActionDeps;
  now?: Date;
}): Promise<OllieActionSummary> {
  const { userId, action, shelf, target, admin, deps } = params;
  const now = params.now ?? new Date();
  const addSkillImpl = deps?.addSkill ?? addSkill;
  const updatePlanImpl = deps?.updatePlan ?? updatePlan;
  const updateLevelImpl = deps?.updateSkillDeclaredLevel ?? updateSkillDeclaredLevel;
  const createCheckinImpl = deps?.createCheckin ?? createCheckin;

  const resolve = (skillName: string | null | undefined): SkillWithPlan | null => {
    if (skillName === null || skillName === undefined) return target;
    return matchShelfSkill(skillName, shelf);
  };

  try {
    switch (action.type) {
      case 'add_skill': {
        const cleanName = cleanSkillName(action.name);
        if (!cleanName || cleanName.length < 2) return { type: 'error', detail: 'Add a skill name first.' };
        const matchKey = skillNameMatchKey(cleanName);
        const existing = shelf.find((entry) => skillNameMatchKey(entry.skill.name) === matchKey) ?? null;
        const level = validAddSkillLevel(action.declaredLevel);
        const days = validAddSkillDays(action.daysOfWeek);
        const minutes = validAddSkillMinutes(action.minutesTarget);
        const preferredTime = validAddSkillTime(action.preferredTime);
        const hasPlanChange = days !== undefined || minutes !== undefined || preferredTime !== undefined;

        if (existing) {
          if (level) await updateLevelImpl(userId, existing.skill.id, level, admin);
          if (hasPlanChange) {
            const patch: UpdatePlanRequest = { skillId: existing.skill.id };
            if (days !== undefined) patch.daysOfWeek = days;
            if (minutes !== undefined) patch.minutesTarget = minutes;
            if (preferredTime !== undefined) patch.preferredTime = preferredTime;
            await updatePlanImpl(userId, patch, admin);
          }
          return { type: 'add_skill', detail: `Updated ${existing.skill.name}.` };
        }

        const plan = hasPlanChange
          ? {
              daysOfWeek: days ?? [...DEFAULT_ADD_SKILL_PLAN.daysOfWeek],
              minutesTarget: minutes ?? DEFAULT_ADD_SKILL_PLAN.minutesTarget,
              preferredTime: preferredTime ?? DEFAULT_ADD_SKILL_PLAN.preferredTime,
              cueAfter: '',
              cuePlace: '',
            }
          : undefined;
        const result = await addSkillImpl(
          userId,
          {
            name: cleanName,
            ...(level ? { declaredLevel: level } : {}),
            ...(plan ? { plan } : {}),
          },
          admin,
        );
        return { type: 'add_skill', detail: `Added ${result.skill.name}.` };
      }
      case 'select_skill': {
        const matched = matchShelfSkill(action.skillName, shelf);
        if (!matched) return { type: 'error', detail: SKILL_MISMATCH_DETAIL };
        await selectSkill(userId, { skillId: matched.skill.id }, admin);
        return { type: 'select_skill', detail: `Switched Today to ${matched.skill.name}.` };
      }
      case 'update_plan': {
        const matched = resolve(action.skillName);
        if (!matched) return { type: 'error', detail: SKILL_MISMATCH_DETAIL };
        const patch: UpdatePlanRequest = { skillId: matched.skill.id };
        if (action.minutesTarget !== undefined) patch.minutesTarget = action.minutesTarget;
        if (action.daysOfWeek !== undefined) patch.daysOfWeek = action.daysOfWeek;
        if (action.preferredTime !== undefined) patch.preferredTime = action.preferredTime;
        if (action.cueAfter !== undefined) patch.cueAfter = action.cueAfter;
        if (action.cuePlace !== undefined) patch.cuePlace = action.cuePlace;
        if (action.ifThenText !== undefined) patch.ifThenText = action.ifThenText;
        const hasChange =
          patch.minutesTarget !== undefined ||
          patch.daysOfWeek !== undefined ||
          patch.preferredTime !== undefined ||
          patch.cueAfter !== undefined ||
          patch.cuePlace !== undefined ||
          patch.ifThenText !== undefined;
        if (!hasChange) return { type: 'error', detail: 'Tell me what you want to change in your plan.' };
        await updatePlanImpl(userId, patch, admin);
        return { type: 'update_plan', detail: `Updated ${matched.skill.name}'s plan.` };
      }
      case 'set_focus': {
        const matched = resolve(action.skillName);
        if (!matched) return { type: 'error', detail: SKILL_MISMATCH_DETAIL };
        try {
          await updateSkillFocus(userId, { focusMilestone: action.focusMilestone, skillId: matched.skill.id }, admin);
        } catch (error) {
          if (error instanceof AppError && error.code === 'validation_error') {
            return { type: 'error', detail: 'Keep your focus to 300 characters or fewer.' };
          }
          throw error;
        }
        return { type: 'set_focus', detail: `Focus set for ${matched.skill.name}.` };
      }
      case 'log_practice': {
        const matched = matchShelfSkill(action.skillName, shelf) ?? target;
        const requestedMinutes = action.minutesTarget;
        const minutes =
          typeof requestedMinutes === 'number' &&
          Number.isInteger(requestedMinutes) &&
          requestedMinutes >= OLLIE_LOG_MINUTES_MIN &&
          requestedMinutes <= OLLIE_LOG_MINUTES_MAX
            ? requestedMinutes
            : matched.plan.minutesTarget;
        const cleanNote =
          typeof action.note === 'string'
            ? action.note.replace(/\s+/g, ' ').trim().slice(0, OLLIE_LOG_NOTE_MAX).trim()
            : '';
        const input: CheckinRequest = {
          skillId: matched.skill.id,
          minutes,
          ...(cleanNote ? { note: cleanNote } : {}),
        };
        try {
          await createCheckinImpl(userId, input, admin, now);
        } catch (error) {
          if (error instanceof AppError && error.code === 'not_scheduled') {
            try {
              await createCheckinImpl(userId, { ...input, bonus: true }, admin, now);
            } catch (retryError) {
              return logPracticeFailure(retryError, matched.skill.name);
            }
          } else {
            return logPracticeFailure(error, matched.skill.name);
          }
        }
        return { type: 'log_practice', detail: `Logged ${minutes} min of ${matched.skill.name} today.` };
      }
    }
  } catch (error) {
    if (error instanceof AppError) return { type: 'error', detail: error.message };
    logFallback('action', error);
    return { type: 'error', detail: "Couldn't save that change. Try again." };
  }
}

export const UNBACKED_ACTION_FALLBACK_REPLY =
  "I can't save that from chat yet. Tell me the skill and minutes, or use Log practice to record it.";

const COMPLETION_WORDS = 'logged|saved|recorded|noted|marked|scheduled|added|updated|changed|set|done';
const COMPLETION_CLAIM_PATTERNS: readonly RegExp[] = [
  new RegExp(`\\bI(?:'ve| have| just| already|'d)?\\s+(?:${COMPLETION_WORDS})\\b`, 'i'),
  new RegExp(`\\b(?:have|has|had)\\s+(?:just\\s+|already\\s+)?(?:${COMPLETION_WORDS})\\b`, 'i'),
  new RegExp(`\\b(?:that's|it's|it is|that is|now|already|all)\\s+(?:${COMPLETION_WORDS})\\b`, 'i'),
  new RegExp(`\\b(?:is|are|was|were|has been|have been)\\s+(?:${COMPLETION_WORDS})\\b`, 'i'),
  new RegExp(`(?:^|[.!?]\\s+)(?:${COMPLETION_WORDS})\\b`, 'i'),
  new RegExp(`\\b(?:${COMPLETION_WORDS})\\s*[.!]?\\s*$`, 'i'),
  /\byou(?:'re| are)\s+all set\b/i,
];

/** True when a reply claims an app action completed (used only when no action was applied). */
export function replyClaimsCompletedAction(reply: string): boolean {
  if (typeof reply !== 'string' || !reply.trim()) return false;
  return COMPLETION_CLAIM_PATTERNS.some((pattern) => pattern.test(reply));
}

/**
 * Truthfulness guard applied after action application and before TTS.
 * - Failed action: replace with a truthful error line.
 * - log_practice already logged: replace with "You already logged <skill> today."
 * - Successful action (including log_practice): keep the model reply.
 * - No action: replace any completion claim with a deterministic fallback.
 */
export function guardCoachReply(params: {
  reply: string;
  action: OllieAction | null;
  summary: OllieActionSummary | null;
}): string {
  const { reply, action, summary } = params;
  if (summary) {
    if (summary.type === 'error') {
      const detail = summary.detail.trim();
      const prefix = action?.type === 'log_practice' ? "I couldn't log that practice." : "I couldn't save that change.";
      return sanitizeReplyText(detail ? `${prefix} ${detail}` : prefix, prefix);
    }
    if (summary.type === 'log_practice') {
      const alreadyMatch = /^Already logged (.+?) today\.?$/i.exec(summary.detail.trim());
      if (alreadyMatch) {
        const skill = alreadyMatch[1].trim() || 'that skill';
        return sanitizeReplyText(`You already logged ${skill} today.`, 'You already logged that skill today.');
      }
    }
    return reply;
  }
  if (replyClaimsCompletedAction(reply)) return UNBACKED_ACTION_FALLBACK_REPLY;
  return reply;
}

async function handleCoachChat(params: {
  userId: string;
  profileName: string;
  language: OllieLang;
  profileActiveSkillId: string | null;
  request: OllieChatRequest;
  surface: 'coach' | 'progress';
  admin: SupabaseClient;
}): Promise<OllieChatResponse> {
  const { userId, profileName, language, profileActiveSkillId, request, surface, admin } = params;
  const { state, shelf, target } = await buildGroundState({
    userId,
    surface,
    profileName,
    language,
    request,
    admin,
    profileActiveSkillId,
  });
  const messages = trimOllieMessages(Array.isArray(request.messages) ? request.messages : []);
  const targetCanDo = ladderCanDos(target.skill.ladder).slice(0, 15);

  // "Ask Ollie for ideas" (mobile skipAudio brainstorm) is deterministic rotation over the
  // target ladder — no LLM call, no arbitrary spinner, natural fallback if the ladder is thin.
  const wantsFocusIdeas =
    request.skipAudio === true &&
    Array.isArray(request.messages) &&
    request.messages.some((message) => message.role === 'user' && /focus ideas/i.test(message.content));
  if (wantsFocusIdeas) {
    const ideas = deterministicFocusIdeas({
      skillName: target.skill.name,
      canDos: targetCanDo,
      currentFocus: target.skill.focusMilestone || null,
    });
    if (ideas.length === 3) {
      const reply = ideas.map((idea, index) => `${index + 1}. ${idea}`).join('\n');
      const replyLanguage = replyLanguageFor(reply, request.messages, language);
      return {
        reply,
        audioUrl: null,
        languageCode: replyLanguage,
        suggestions: sanitizeSuggestions(ideas, defaultCoachSuggestions(state)),
        actions: [],
      };
    }
  }

  let reply = '';
  let suggestions: string[] = [];
  let action: OllieAction | null = null;

  try {
    const env = requireSarvamEnv();
    const outcome = await callChatJson<OllieCoachModelOutput>({
      ctx: { admin, userId, proofId: null, route: `ollie.chat.${surface}` },
      models: chatModelSpecs(env),
      system: ollieSystemPrompt(surface),
      state: {
        surface,
        language,
        display_name: profileName,
        selected_skill_id: state.selectedSkillId,
        selected_skill_name: state.selectedSkillName,
        target_skill_id: state.targetSkillId,
        target_skill_name: state.targetSkillName,
        ladder_can_do: targetCanDo,
        shelf: state.shelf,
        today: state.today,
        ...(state.overview ? { overview: state.overview } : {}),
        messages,
        max_shelf_skills: MAX_SKILLS_PER_USER,
        prompt_version: OLLIE_PROMPT_VERSION,
      },
      schemaName: surface === 'progress' ? PROGRESS_SCHEMA_NAME : COACH_SCHEMA_NAME,
      schema: COACH_SCHEMA,
      maxTokens: 500,
      temperature: 0.4,
      timeoutMs: 10_000,
      deadlineMs: 21_000,
      validate: validateCoachOutput,
    });

    if (outcome.ok && outcome.value) {
      const modelReply = request.skipAudio
        ? sanitizeMultilineReplyText(outcome.value.reply, '')
        : sanitizeReplyText(outcome.value.reply, '');
      if (modelReply) {
        reply = modelReply;
        suggestions = sanitizeSuggestions(outcome.value.suggestions, defaultCoachSuggestions(state));
        action = normalizeOllieAction(outcome.value.action);
      }
    } else {
      logFallback(`${surface}.chat`, new Error(outcome.violations[0] ?? 'model_failed'));
    }
  } catch (error) {
    logFallback(`${surface}.chat`, error);
  }

  if (!reply) {
    const fallback = fallbackCoachReply(state);
    reply = fallback.reply;
    suggestions = sanitizeSuggestions(fallback.suggestions, defaultCoachSuggestions(state));
    action = null;
  }

  let actions: OllieActionSummary[] = [];
  let actionSummary: OllieActionSummary | null = null;
  if (action) {
    const summary = await applyOllieAction({ userId, action, shelf, target, admin });
    actionSummary = summary;
    actions = [{ type: summary.type, detail: summary.detail }];
  }
  reply = guardCoachReply({ reply, action, summary: actionSummary });

  const replyLanguage = replyLanguageFor(reply, request.messages, language);
  /* Brainstorm helpers (e.g. mobile "Ask Ollie for ideas") only need text: skipping Bulbul
     keeps the idea round-trip fast and avoids synthesising a list nobody plays aloud. */
  const audioUrl = request.skipAudio
    ? null
    : await synthesizeReplyAudio({
        admin,
        userId,
        reply,
        language: replyLanguage,
        route: `ollie.chat.${surface}`,
      });

  return { reply, audioUrl, languageCode: replyLanguage, suggestions, actions };
}

/* ------------------------------------------------------------------ */
/* Public entry points                                                  */
/* ------------------------------------------------------------------ */

/**
 * One Ollie chat turn. Onboarding returns `{ready, proposal}`; coach/progress return `{actions}`.
 * AI/TTS failures fall back to deterministic, DB-grounded replies (audioUrl null).
 */
export async function handleOllieChat(
  userId: string,
  request: OllieChatRequest,
  admin: SupabaseClient,
): Promise<OllieChatResponse> {
  let profile;
  try {
    profile = await getProfile(userId, admin);
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') {
      throw new AppError('not_found', 'Finish signing up to use Ollie.');
    }
    throw error;
  }
  const language: OllieLang = isOllieLang(profile.ollieLang) ? profile.ollieLang : 'en-IN';
  const surface = request.surface;

  if (surface === 'onboarding') {
    return handleOnboardingChat({
      userId,
      profileName: profile.displayName,
      language,
      request,
      admin,
    });
  }

  return handleCoachChat({
    userId,
    profileName: profile.displayName,
    language,
    profileActiveSkillId: profile.activeSkillId ?? null,
    request,
    surface,
    admin,
  });
}

export const OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE = 500;
export const OLLIE_SPEAK_PROOF_SCAN_MAX_PAGES = 40;

async function loadOllieSpeakAllowContext(
  admin: SupabaseClient,
  userId: string,
): Promise<{ skillNames: string[]; proofLines: string[] }> {
  const skillNames: string[] = [];
  const proofLines: string[] = [];
  try {
    const { data, error } = await admin
      .from('skills')
      .select('name')
      .eq('user_id', userId)
      .eq('active', true)
      .limit(5);
    if (error) {
      console.error('[ollie] speak allowlist skills read failed', { code: error.code });
    } else if (Array.isArray(data)) {
      for (const row of data as Array<{ name?: unknown }>) {
        if (typeof row.name === 'string' && row.name.trim()) skillNames.push(row.name.trim());
      }
    }
  } catch (error) {
    console.error('[ollie] speak allowlist skills read threw', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
  // Deterministic newest-first pagination (stable by id) so older receipts beyond the first
  // page keep working; capped pages keep the scan bounded for very long-lived accounts.
  try {
    let from = 0;
    for (let page = 0; page < OLLIE_SPEAK_PROOF_SCAN_MAX_PAGES; page++) {
      const { data, error } = await admin
        .from('proofs')
        .select('feedback_json')
        .eq('user_id', userId)
        .not('feedback_json', 'is', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE - 1);
      if (error) {
        console.error('[ollie] speak allowlist proofs read failed', { code: error.code });
        break;
      }
      const rows = Array.isArray(data) ? (data as Array<{ feedback_json?: unknown }>) : [];
      for (const row of rows) {
        const feedback = row.feedback_json;
        if (
          feedback &&
          typeof feedback === 'object' &&
          !Array.isArray(feedback) &&
          typeof (feedback as { ollieLine?: unknown }).ollieLine === 'string'
        ) {
          proofLines.push((feedback as { ollieLine: string }).ollieLine);
        }
      }
      if (rows.length < OLLIE_SPEAK_PROOF_SCAN_PAGE_SIZE) break;
      from += rows.length;
    }
  } catch (error) {
    console.error('[ollie] speak allowlist proofs read threw', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
  return { skillNames, proofLines };
}

/**
 * Ollie's voice for known server copy only: greeting lines, recorder prompt templates for the
 * user's shelf skills (+ "this skill"), or an exact trimmed ollieLine from their own proofs.
 * Anything else is rejected with 403 forbidden to stop arbitrary TTS abuse.
 */
export async function handleOllieSpeak(
  userId: string,
  input: OllieSpeakRequest,
  admin: SupabaseClient,
): Promise<OllieSpeakResponse> {
  let profileLanguage: OllieLang | null = null;
  try {
    const profile = await getProfile(userId, admin);
    profileLanguage = isOllieLang(profile.ollieLang) ? profile.ollieLang : 'en-IN';
  } catch {
    profileLanguage = null;
  }
  const allowContext = await loadOllieSpeakAllowContext(admin, userId);
  if (!isAllowedOllieSpeakText(input.text, allowContext)) {
    throw new AppError('forbidden', "That voice line isn't available.");
  }
  const requested = isOllieLang(input.languageCode) ? input.languageCode : null;
  const fallbackLanguage = profileLanguage ?? 'en-IN';
  const text = cleanSpeechText(input.text, 400);
  const effectiveLanguage: OllieLang = requested ?? languageForText(text, fallbackLanguage);

  const audioUrl = await synthesizeReplyAudio({
    admin,
    userId,
    reply: text,
    language: effectiveLanguage,
    route: 'ollie.speak',
  });

  return { audioUrl, languageCode: effectiveLanguage };
}

/* ------------------------------------------------------------------ */
/* Voice transcription (Saaras)                                         */
/* ------------------------------------------------------------------ */

const VOICE_MIME_ALIASES: Record<string, string> = {
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
  'audio/vnd.wave': 'audio/wav',
  // Expo Audio (iOS/Android) reports m4a recordings as audio/m4a.
  'audio/m4a': 'audio/x-m4a',
};

const EXTENSION_MIME: Record<string, string> = {
  webm: 'audio/webm',
  mp4: 'audio/mp4',
  m4a: 'audio/x-m4a',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
};

/** Strip parameters, lowercase, map aliases; falls back to the filename extension when MIME is empty. */
export function normalizeVoiceMime(rawMime: string | null | undefined, filename?: string | null): string {
  const base = String(rawMime ?? '').split(';')[0].trim().toLowerCase();
  if (base) return VOICE_MIME_ALIASES[base] ?? base;
  const ext = String(filename ?? '').split('.').pop()?.trim().toLowerCase() ?? '';
  return EXTENSION_MIME[ext] ?? '';
}

/** Accept Ollie languages and plain BCP-47 codes; anything else is ignored (null). */
export function normalizeVoiceLanguageHint(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (isOllieLang(trimmed)) return trimmed;
  const match = /^([a-zA-Z]{2,3})(?:-([a-zA-Z]{2,4}))?$/.exec(trimmed);
  if (!match) return null;
  const language = match[1].toLowerCase();
  return match[2] ? `${language}-${match[2].toUpperCase()}` : language;
}

const ASR_RETRY_MESSAGE = "Couldn't hear that. Tap the mic and try again.";
const ASR_EMPTY_MESSAGE = "Didn't catch that. Try again or type.";

/** Client-declared durationMs is untrusted and only used for STT cost accounting. */
export const MAX_VOICE_DURATION_MS = 120_000;
export const MIN_VOICE_DURATION_SEC = 0.05;
export const MAX_VOICE_DURATION_SEC = MAX_VOICE_DURATION_MS / 1000;

/** Parse the route's durationMs form field: reject >2 min (400), ignore negative/NaN. */
export function parseVoiceDurationMsField(raw: unknown): number | null {
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  if (parsed > MAX_VOICE_DURATION_MS) {
    throw AppError.validation('The recording length was not valid.');
  }
  return parsed;
}

/** Service-level defense: clamp any client/service duration to [0.05, 120] seconds. */
export function clampVoiceDurationSec(durationMs: number | null | undefined): number | null {
  if (typeof durationMs !== 'number' || !Number.isFinite(durationMs) || durationMs <= 0) return null;
  const seconds = Math.min(Math.max(durationMs / 1000, MIN_VOICE_DURATION_SEC), MAX_VOICE_DURATION_SEC);
  return Math.round(seconds * 1000) / 1000;
}

/**
 * Transcribe a short voice clip for Ollie chat. Guard errors (AI off / credits / budget)
 * propagate; provider failures map to a friendly retryable ai_unavailable; empty text → asr_unclear.
 */
export async function transcribeVoice(
  userId: string,
  input: {
    bytes: Uint8Array;
    mime: string;
    filename?: string | null;
    languageCode?: string | null;
    durationMs?: number | null;
  },
  admin: SupabaseClient,
): Promise<VoiceTranscribeResponse> {
  const bytes = input.bytes instanceof Uint8Array ? input.bytes : new Uint8Array(input.bytes);
  if (bytes.length === 0) {
    throw AppError.validation('No audio recorded. Tap the mic and try again.');
  }
  if (bytes.length > MAX_AUDIO_BYTES) {
    throw new AppError('file_too_large', 'Recording too long. Keep it under two minutes.', {
      status: 413,
    });
  }
  const mime = normalizeVoiceMime(input.mime, input.filename);
  if (!(ALLOWED_AUDIO_MIME as readonly string[]).includes(mime)) {
    throw new AppError('unsupported_mime', 'Unsupported audio format. Try recording again.', { status: 415 });
  }
  const languageHint = normalizeVoiceLanguageHint(input.languageCode);

  let result;
  try {
    result = await transcribeAudio({
      userId,
      proofId: '',
      route: 'voice.transcribe',
      admin,
      bytes,
      mime,
      ...(input.filename ? { filename: input.filename } : {}),
      languageHint,
      durationSec: clampVoiceDurationSec(input.durationMs),
    });
  } catch (error) {
    if (isGuardAppError(error)) throw error;
    if (error instanceof AppError && error.code === 'ai_unavailable') {
      throw new AppError('ai_unavailable', ASR_RETRY_MESSAGE, { status: 502, retryable: true });
    }
    // Missing key (not_configured) or anything unexpected still degrades to the friendly retry.
    logFallback('voice.transcribe', error);
    throw new AppError('ai_unavailable', ASR_RETRY_MESSAGE, { status: 502, retryable: true });
  }

  const text = typeof result.transcript === 'string' ? result.transcript.trim() : '';
  if (!text) {
    throw new AppError('asr_unclear', ASR_EMPTY_MESSAGE, { status: 422, retryable: true });
  }
  return { text, languageCode: result.languageCode ?? null };
}

/* ------------------------------------------------------------------ */
/* Onboarding completion bridge (proposal → OnboardingCompleteRequest)  */
/* ------------------------------------------------------------------ */

/**
 * Convert a chat proposal into the canonical onboarding-complete request (defaults filled,
 * ladders built server-side). Exported for the UI lane / smoke scripts.
 */
export function proposalToOnboardingRequest(
  proposal: OnboardingProposal,
  ollieLang: OllieLang,
): OnboardingCompleteRequest {
  const clean = sanitizeProposal(proposal, proposal);
  return {
    skills: clean.skills.slice(0, MAX_SKILLS_PER_USER).map((skill) => {
      const plan = skill.plan ?? clean.plan;
      return {
        name: skill.name,
        declaredLevel: skill.declaredLevel,
        ...(skill.focus ? { focusMilestone: skill.focus } : {}),
        plan: {
          daysOfWeek: [...plan.daysOfWeek],
          minutesTarget: plan.minutesTarget,
          preferredTime: plan.preferredTime,
          ...(plan.cueAfter ? { cueAfter: plan.cueAfter } : {}),
          ...(plan.cuePlace ? { cuePlace: plan.cuePlace } : {}),
        },
      };
    }),
    plan: {
      daysOfWeek: [...clean.plan.daysOfWeek],
      minutesTarget: clean.plan.minutesTarget,
      preferredTime: clean.plan.preferredTime,
      ...(clean.plan.cueAfter ? { cueAfter: clean.plan.cueAfter } : {}),
      ...(clean.plan.cuePlace ? { cuePlace: clean.plan.cuePlace } : {}),
    },
    ollieLang,
  };
}
