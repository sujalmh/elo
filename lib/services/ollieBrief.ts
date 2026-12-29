// Server-only Ollie daily brief: deterministic English + native-script text built from the
// learner's real Today state, optionally voiced with Bulbul. No chat LLM call is made; TTS failure
// degrades to `audioUrl: null` so the text brief always works.

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OllieBriefResponse, OllieLang } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import {
  briefStateForCta,
  buildOllieBriefCopy,
  type OllieBriefInput,
  type OllieBriefStateKey,
} from '@/lib/domain/ollieBrief';
import { isOllieLang } from '@/lib/domain/types';
import { requireSarvamEnv } from '@/lib/env';
import { synthesizeAndStore, ttsSpeakerFor } from '@/lib/sarvam/client';
import { eventForProofDate, issueNoFor, proofDateFor, seasonDayFor, seasonNoFor } from '@/lib/scoring/calendar';
import { getBootstrap } from '@/lib/services/bootstrap';
import { getSeasonAnchor } from '@/lib/services/seasonAnchor';

function logTtsFallback(error: unknown): void {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code)
      : error instanceof Error
        ? error.name
        : 'unknown';
  console.error('[ollie.brief] tts fallback', { code });
}

async function synthesizeBriefAudio(params: {
  admin: SupabaseClient;
  userId: string;
  text: string;
  language: OllieLang;
}): Promise<string | null> {
  try {
    const env = requireSarvamEnv();
    const outcome = await synthesizeAndStore({
      ctx: { admin: params.admin, userId: params.userId, proofId: null, route: 'ollie.brief' },
      text: params.text,
      languageCode: params.language,
      speaker: ttsSpeakerFor(params.language, env.ttsSpeakersJson),
      path: `ollie/brief/${randomUUID()}.mp3`,
      timeoutMs: 6000,
      deadlineMs: 12_500,
    });
    return outcome.audioUrl ?? null;
  } catch (error) {
    logTtsFallback(error);
    return null;
  }
}

/**
 * Build Ollie's daily brief for a signed-in learner and voice it with Bulbul when available.
 * Text is always returned; `audioUrl` is null on TTS/AI unavailability.
 */
export async function getOllieBrief(
  userId: string,
  admin: SupabaseClient,
  now: Date = new Date(),
): Promise<OllieBriefResponse> {
  let bootstrap;
  try {
    bootstrap = await getBootstrap(userId, now, admin);
  } catch (error) {
    if (error instanceof AppError && error.code === 'not_found') {
      throw new AppError('not_found', 'Finish signing up first.');
    }
    throw error;
  }

  const { profile, today, crew } = bootstrap;
  const language: OllieLang = isOllieLang(profile.ollieLang) ? profile.ollieLang : 'en-IN';

  let input: OllieBriefInput;
  let date: string;
  if (today) {
    const mapped = briefStateForCta(today.cta, today.proof?.proofScore ?? null);
    date = today.proofDate;
    input = {
      displayName: profile.displayName,
      language,
      seasonNo: today.seasonNo,
      seasonDay: today.seasonDay,
      event: today.event,
      skillName: today.skillName ?? null,
      focus: today.focusMilestone || null,
      streak: Number.isFinite(today.streak.current) ? today.streak.current : 0,
      state: mapped.key,
      proofScore: mapped.score,
    };
  } else {
    const proofDate = proofDateFor(now);
    const seasonAnchor = await getSeasonAnchor(userId, admin);
    const issueNo = issueNoFor(seasonAnchor, proofDate);
    const state: OllieBriefStateKey = crew ? 'setup_skill' : 'setup_crew';
    date = proofDate;
    input = {
      displayName: profile.displayName,
      language,
      seasonNo: seasonNoFor(issueNo),
      seasonDay: seasonDayFor(issueNo),
      event: eventForProofDate(seasonAnchor, proofDate),
      skillName: null,
      focus: null,
      streak: 0,
      state,
      proofScore: null,
    };
  }

  const copy = buildOllieBriefCopy(input);
  const spokenText = copy.textNative ?? copy.text;
  const audioUrl = await synthesizeBriefAudio({
    admin,
    userId,
    text: spokenText,
    language: copy.languageCode,
  });

  return {
    text: copy.text,
    ...(copy.textNative ? { textNative: copy.textNative } : {}),
    audioUrl,
    languageCode: copy.languageCode,
    date,
  };
}
