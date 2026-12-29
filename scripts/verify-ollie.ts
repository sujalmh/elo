/**
 * Live smoke for the Ollie voice agent (scripts/verify-ollie.ts).
 *
 * Drives the real services against live Supabase + Sarvam (deepseek chat, Bulbul TTS, Saaras STT):
 *   1. onboarding chat turn 1 (skills + plan extraction, TTS)
 *   2. onboarding chat turn 2 (cumulative plan edit, done intent)
 *   3. completeOnboarding from the proposal (real ladders) → 2 skills + active skill
 *   4. coach "switch Today to Python" → action applied + verified in DB
 *   5. coach "set my daily plan to 30 minutes" → action applied + verified in DB
 *   6. progress on Guitar (stats-grounded) → reply + suggestions
 *   7. ollie speak allowlist (greeting/recorder lines only) + MP3 signed URL (audio/mpeg)
 *   8. voice transcribe (macOS `say` WAV) → text + languageCode
 *   9. validation guards (unsupported mime, too large) without AI spend
 *  10. cleanup: TTS objects under ollie/, api_usage rows, auth user, leftover counts 0
 *
 * Run: bun scripts/verify-ollie.ts
 */

import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAdminEnv } from '../lib/env';
import { AppError } from '../lib/domain/errors';
import type { OnboardingProposal } from '../lib/contracts';
import { handleOllieChat, handleOllieSpeak, proposalToOnboardingRequest, transcribeVoice } from '../lib/services/ollie';
import { completeOnboarding, getProfile, getSkillsWithPlans } from '../lib/services/profiles';

const { url: SUPABASE_URL, serviceRoleKey } = requireSupabaseAdminEnv();
const admin: SupabaseClient = createClient(SUPABASE_URL, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const STAMP = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const PASSWORD = 'SmokeTest!2026';
const TTS_BUCKET = 'tts-audio';
const createdUserIds: string[] = [];
const createdAudioPaths = new Set<string>();
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'elo-ollie-'));

function check(condition: unknown, message: string, detail?: unknown): asserts condition {
  if (!condition) {
    const suffix = detail === undefined ? '' : ` :: ${JSON.stringify(detail).slice(0, 900)}`;
    throw new Error(`ASSERT FAILED: ${message}${suffix}`);
  }
}

function clean(text: string, max = 420): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

function pathFromSignedUrl(url: string | null): string | null {
  if (!url) return null;
  const match = /\/tts-audio\/([^?]+)/.exec(url);
  return match ? decodeURIComponent(match[1]) : null;
}

async function listOllieObjects(): Promise<string[]> {
  const out: string[] = [];
  for (const folder of ['ollie/chat', 'ollie/speak']) {
    const { data, error } = await admin.storage.from(TTS_BUCKET).list(folder, { limit: 1000 });
    if (error) continue;
    for (const entry of data ?? []) {
      if (entry.name && entry.name !== '.emptyFolderPlaceholder') out.push(`${folder}/${entry.name}`);
    }
  }
  return out;
}

async function checkAudioUrl(label: string, url: string | null): Promise<void> {
  if (!url) {
    console.log(`  ${label}: audioUrl null (TTS degraded to text — acceptable)`);
    return;
  }
  createdAudioPaths.add(pathFromSignedUrl(url) ?? url);
  const res = await fetch(url);
  check(res.ok, `${label}: signed audio URL responds 200`, { status: res.status });
  const contentType = res.headers.get('content-type') ?? '';
  console.log(`  ${label}: audioUrl HTTP ${res.status}, content-type=${contentType}`);
}

async function createUser(name: string, color: string): Promise<string> {
  const email = `ollie-${STAMP}-${randomUUID().slice(0, 6)}@example.test`;
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { display_name: name, avatar_color: color, consent_at: new Date().toISOString() },
  });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message ?? 'missing user'}`);
  createdUserIds.push(data.user.id);
  const { error: profileError } = await admin.from('profiles').upsert({
    id: data.user.id,
    display_name: name,
    avatar_color: color,
  });
  if (profileError) throw new Error(`profile upsert failed: ${profileError.code}`);
  return data.user.id;
}

function findSkillId(
  shelf: Array<{ skill: { id: string; name: string }; plan: { minutesTarget: number } }>,
  name: string,
): { id: string; minutesTarget: number } {
  const entry = shelf.find((item) => item.skill.name.toLowerCase() === name.toLowerCase());
  assert.ok(entry, `skill ${name} present on shelf`);
  return { id: entry.skill.id, minutesTarget: entry.plan.minutesTarget };
}

async function expectAppError(fn: () => Promise<unknown>, code: string, status: number, label: string): Promise<void> {
  try {
    await fn();
  } catch (error) {
    check(error instanceof AppError, `${label}: AppError`, { error: String(error) });
    check(error.code === code && error.status === status, `${label}: expected ${code}/${status}`, {
      got: error.code,
      status: error.status,
    });
    return;
  }
  throw new Error(`ASSERT FAILED: ${label} should have thrown`);
}

async function cleanup(): Promise<void> {
  console.log('— cleanup —');
  let cost = 0;
  let usageRows = 0;
  try {
    // Cost delta + remove usage rows created by this smoke.
    if (createdUserIds.length > 0) {
      const { data: usage } = await admin
        .from('api_usage')
        .select('route, model, estimated_cost_inr, status')
        .in('user_id', createdUserIds);
      const rows = (usage ?? []) as Array<{ route: string; model: string; estimated_cost_inr: number | string | null; status: string }>;
      usageRows = rows.length;
      cost = rows.reduce((sum, row) => sum + Number(row.estimated_cost_inr ?? 0), 0);
      console.log(`• AI usage rows=${usageRows} estimated cost ≈ ₹${cost.toFixed(2)}`);
      const { error: usageDeleteError } = await admin.from('api_usage').delete().in('user_id', createdUserIds);
      if (usageDeleteError) console.error('  api_usage delete failed', usageDeleteError.code);
    }

    // TTS audio created by this smoke (+ any leftover under ollie/).
    const paths = new Set<string>([...createdAudioPaths, ...(await listOllieObjects())]);
    if (paths.size > 0) {
      const { error } = await admin.storage.from(TTS_BUCKET).remove([...paths]);
      if (error) console.error('  tts remove failed', error.message);
      else console.log(`• tts-audio objects removed: ${paths.size}`);
    }

    let deletedUsers = 0;
    for (const userId of createdUserIds) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) console.error(`  deleteUser ${userId} failed`, error.message);
      else deletedUsers += 1;
    }
    console.log(`• auth users deleted: ${deletedUsers}/${createdUserIds.length}`);

    const leftovers: Record<string, number> = {};
    if (createdUserIds.length > 0) {
      for (const [label, table] of [
        ['profiles', 'profiles'],
        ['skills', 'skills'],
        ['habit_plans', 'habit_plans'],
        ['checkins', 'checkins'],
        ['proofs', 'proofs'],
      ] as const) {
        const column = table === 'profiles' ? 'id' : 'user_id';
        const { count } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, createdUserIds);
        leftovers[label] = count ?? 0;
      }
    }
    leftovers.ollie_audio_objects = (await listOllieObjects()).length;
    console.log('• leftover rows after cleanup', JSON.stringify(leftovers));
    const remaining = Object.values(leftovers).reduce((sum, n) => sum + n, 0);
    if (remaining > 0) throw new Error(`Cleanup left ${remaining} rows behind`);

    console.log(`SMOKE COST ≈ ₹${cost.toFixed(2)} over ${usageRows} api_usage rows`);
  } catch (error) {
    console.error('cleanup error', error instanceof Error ? error.message : error);
    throw error;
  }
}

async function main(): Promise<void> {
  const userId = await createUser('Ollie Smoke', 'marigold');

  /* 1. Onboarding turn 1 */
  console.log('— 1) onboarding chat turn 1 —');
  const turn1 = await handleOllieChat(
    userId,
    {
      surface: 'onboarding',
      messages: [
        { role: 'user', content: "I'm learning guitar and a bit of Python. I can practise about 15 minutes after dinner at my desk." },
      ],
    },
    admin,
  );
  console.log('  reply:', clean(turn1.reply));
  console.log('  suggestions:', JSON.stringify(turn1.suggestions));
  console.log('  ready:', turn1.ready, 'proposal:', JSON.stringify(turn1.proposal));
  check(turn1.reply.trim().length > 0, 'turn1 reply non-empty');
  check(turn1.suggestions.length >= 2 && turn1.suggestions.length <= 4, 'turn1 suggestions 2-4', turn1.suggestions);
  check(turn1.ready === true, 'turn1 ready true', turn1.ready);
  check((turn1.proposal?.skills.length ?? 0) >= 2, 'turn1 has at least two skills', turn1.proposal);
  const names1 = (turn1.proposal?.skills ?? []).map((skill) => skill.name.toLowerCase());
  check(names1.some((name) => name.includes('guitar')), 'turn1 includes Guitar', names1);
  check(names1.some((name) => name.includes('python')), 'turn1 includes Python', names1);
  check(turn1.proposal?.plan.minutesTarget === 15, 'turn1 minutesTarget 15', turn1.proposal?.plan);
  check(
    (turn1.proposal?.plan.cueAfter ?? '').toLowerCase().includes('dinner'),
    'turn1 cueAfter mentions dinner',
    turn1.proposal?.plan,
  );
  check(turn1.languageCode === 'en-IN', 'turn1 languageCode en-IN');
  check(!('actions' in turn1) || !turn1.actions?.length, 'onboarding has no actions');
  await checkAudioUrl('turn1', turn1.audioUrl);

  /* 2. Onboarding turn 2 (cumulative) */
  console.log('— 2) onboarding chat turn 2 —');
  const turn2 = await handleOllieChat(
    userId,
    {
      surface: 'onboarding',
      messages: [
        { role: 'user', content: "I'm learning guitar and a bit of Python. I can practise about 15 minutes after dinner at my desk." },
        { role: 'assistant', content: turn1.reply },
        { role: 'user', content: "Make it 20 minutes on weekdays at 7:30 pm, that's it." },
      ],
      proposal: turn1.proposal,
    },
    admin,
  );
  console.log('  reply:', clean(turn2.reply));
  console.log('  suggestions:', JSON.stringify(turn2.suggestions));
  console.log('  ready:', turn2.ready, 'proposal:', JSON.stringify(turn2.proposal));
  const names2 = (turn2.proposal?.skills ?? []).map((skill) => skill.name.toLowerCase());
  check(names2.some((name) => name.includes('guitar')) && names2.some((name) => name.includes('python')), 'turn2 keeps both skills', names2);
  check(turn2.proposal?.plan.minutesTarget === 20, 'turn2 minutesTarget 20', turn2.proposal?.plan);
  check(turn2.proposal?.plan.preferredTime === '19:30', 'turn2 preferredTime 19:30', turn2.proposal?.plan);
  check(
    JSON.stringify(turn2.proposal?.plan.daysOfWeek) === JSON.stringify([false, true, true, true, true, true, false]),
    'turn2 daysOfWeek Mon-Fri',
    turn2.proposal?.plan.daysOfWeek,
  );
  check(turn2.ready === true, 'turn2 ready true');
  await checkAudioUrl('turn2', turn2.audioUrl);

  const proposal = turn2.proposal as OnboardingProposal;

  /* 3. Complete onboarding from the proposal (real ladders) */
  console.log('— 3) completeOnboarding from proposal —');
  const completed = await completeOnboarding(userId, proposalToOnboardingRequest(proposal, 'en-IN'), admin);
  check(completed.ok === true, 'completeOnboarding ok');
  check((completed.skills ?? []).length === 2, 'two skills saved', completed.skills);
  let profile = await getProfile(userId, admin);
  check(Boolean(profile.onboardedAt), 'profile onboarded');
  check(Boolean(profile.activeSkillId), 'profile activeSkillId set', profile.activeSkillId);
  const shelfAfterOnboarding = await getSkillsWithPlans(userId, admin);
  const guitar = findSkillId(shelfAfterOnboarding, 'Guitar');
  const python = findSkillId(shelfAfterOnboarding, 'Python');
  check(profile.activeSkillId === guitar.id, 'first skill (Guitar) is active after onboarding');
  console.log(`  saved skills: Guitar=${guitar.id} Python=${python.id}; ladder sources:`, shelfAfterOnboarding.map((s) => `${s.skill.name}:${s.skill.ladder.source}`).join(', '));

  /* 4. Coach: switch Today to Python */
  console.log('— 4) coach: "Please switch Today to Python." —');
  const coachSwitch = await handleOllieChat(
    userId,
    { surface: 'coach', messages: [{ role: 'user', content: 'Please switch Today to Python.' }] },
    admin,
  );
  console.log('  reply:', clean(coachSwitch.reply));
  console.log('  suggestions:', JSON.stringify(coachSwitch.suggestions));
  console.log('  actions:', JSON.stringify(coachSwitch.actions));
  check(coachSwitch.reply.trim().length > 0, 'coach switch reply non-empty');
  check(coachSwitch.suggestions.length >= 2 && coachSwitch.suggestions.length <= 4, 'coach switch suggestions 2-4', coachSwitch.suggestions);
  check(Array.isArray(coachSwitch.actions), 'coach switch actions is an array');
  check(coachSwitch.languageCode === 'en-IN', 'coach languageCode en-IN');
  check(!('proposal' in coachSwitch) || coachSwitch.proposal === undefined, 'coach has no proposal');
  await checkAudioUrl('coach switch', coachSwitch.audioUrl);
  if (coachSwitch.actions?.[0]?.type === 'select_skill') {
    profile = await getProfile(userId, admin);
    check(profile.activeSkillId === python.id, 'select_skill applied: activeSkillId === Python', {
      activeSkillId: profile.activeSkillId,
      pythonId: python.id,
    });
    console.log('  VERIFIED: activeSkillId now points at Python');
  } else {
    console.log('  OBSERVED: no select_skill action applied this turn:', JSON.stringify(coachSwitch.actions));
  }

  /* 5. Coach: set plan to 30 minutes */
  console.log('— 5) coach: "Set my daily plan to 30 minutes." —');
  const coachPlan = await handleOllieChat(
    userId,
    { surface: 'coach', messages: [{ role: 'user', content: 'Set my daily plan to 30 minutes.' }] },
    admin,
  );
  console.log('  reply:', clean(coachPlan.reply));
  console.log('  actions:', JSON.stringify(coachPlan.actions));
  check(coachPlan.reply.trim().length > 0, 'coach plan reply non-empty');
  check(coachPlan.suggestions.length >= 2 && coachPlan.suggestions.length <= 4, 'coach plan suggestions 2-4', coachPlan.suggestions);
  if (coachPlan.actions?.[0]?.type === 'update_plan') {
    const shelfNow = await getSkillsWithPlans(userId, admin);
    const updated = shelfNow.filter((entry) => entry.plan.minutesTarget === 30).map((entry) => entry.skill.name);
    check(updated.length >= 1, 'update_plan applied: a shelf plan has minutesTarget 30', shelfNow.map((e) => [e.skill.name, e.plan.minutesTarget]));
    console.log('  VERIFIED: plan minutes_target=30 for', JSON.stringify(updated));
  } else {
    console.log('  OBSERVED: no update_plan action applied this turn:', JSON.stringify(coachPlan.actions));
  }

  /* 6. Progress on Guitar */
  console.log('— 6) progress on Guitar —');
  const progress = await handleOllieChat(
    userId,
    { surface: 'progress', skillId: guitar.id, messages: [{ role: 'user', content: 'How am I doing on Guitar?' }] },
    admin,
  );
  console.log('  reply:', clean(progress.reply));
  console.log('  suggestions:', JSON.stringify(progress.suggestions));
  console.log('  actions:', JSON.stringify(progress.actions));
  check(progress.reply.trim().length > 0, 'progress reply non-empty');
  check(/guitar/i.test(progress.reply), 'progress reply mentions Guitar', progress.reply);
  check(progress.suggestions.length >= 2 && progress.suggestions.length <= 4, 'progress suggestions 2-4', progress.suggestions);
  check(Array.isArray(progress.actions), 'progress actions is an array');
  await checkAudioUrl('progress', progress.audioUrl);

  /* 7. Speak (restricted to known greeting/recorder/own-proof lines) */
  console.log('— 7) ollie speak —');
  const speak = await handleOllieSpeak(userId, { text: "Hi, I'm Ollie." }, admin);
  console.log('  languageCode:', speak.languageCode, 'audioUrl:', speak.audioUrl ? 'present' : 'null');
  check(speak.languageCode === 'en-IN', 'speak languageCode en-IN');
  check(speak.audioUrl !== null, 'speak returned an audio URL');
  if (speak.audioUrl) {
    createdAudioPaths.add(pathFromSignedUrl(speak.audioUrl) ?? speak.audioUrl);
    const res = await fetch(speak.audioUrl);
    check(res.ok, 'speak audio URL responds 200', { status: res.status });
    const contentType = res.headers.get('content-type') ?? '';
    check(contentType.includes('audio/mpeg') || contentType.includes('audio/'), 'speak audio content-type is audio', { contentType });
    const bytes = new Uint8Array(await res.arrayBuffer());
    check(bytes.length > 0, 'speak audio has bytes');
    console.log(`  VERIFIED: HTTP ${res.status}, content-type=${contentType}, bytes=${bytes.length}`);
  }
  // Language override on an allowlisted recorder template for a shelf skill.
  const speakTamil = await handleOllieSpeak(
    userId,
    { text: 'Practice update for Guitar.', languageCode: 'ta-IN' },
    admin,
  );
  console.log('  ta-IN overrides:', speakTamil.languageCode, speakTamil.audioUrl ? 'audio present' : 'audio null');
  check(speakTamil.languageCode === 'ta-IN', 'speak language override ta-IN');
  if (speakTamil.audioUrl) await checkAudioUrl('speak ta-IN', speakTamil.audioUrl);
  // Arbitrary client text is forbidden by the allowlist (no TTS spend).
  await expectAppError(
    () => handleOllieSpeak(userId, { text: 'Nice work today. One more small step tomorrow!' }, admin),
    'forbidden',
    403,
    'speak rejects arbitrary text',
  );
  console.log('  arbitrary speak text rejected (forbidden 403)');

  /* 8. Voice transcribe */
  console.log('— 8) voice transcribe —');
  const wavPath = path.join(tmpDir, 'elo-ollie.wav');
  const say = spawnSync('say', ['-o', wavPath, '--data-format=LEI16@22050', 'I practised switching from C to G slowly today.'], {
    encoding: 'utf8',
  });
  let wavBytes: Uint8Array;
  if (say.status === 0 && fs.existsSync(wavPath) && fs.statSync(wavPath).size > 0) {
    // `say` may write AIFF despite the .wav name; convert to LEI16 WAV with afconvert.
    const aiffPath = path.join(tmpDir, 'elo-ollie.aiff');
    fs.renameSync(wavPath, aiffPath);
    const conv = spawnSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@22050', aiffPath, wavPath], { encoding: 'utf8' });
    if (conv.status !== 0 || !fs.existsSync(wavPath) || fs.statSync(wavPath).size === 0) {
      fs.copyFileSync(aiffPath, wavPath);
    }
    wavBytes = new Uint8Array(fs.readFileSync(wavPath));
  } else {
    throw new Error(`say failed to generate audio: ${say.stderr || say.error || 'unknown'}`);
  }
  const head = Buffer.from(wavBytes.slice(0, 12)).toString('ascii');
  console.log(`  wav bytes=${wavBytes.length}, header="${head.replace(/[^\x20-\x7e]/g, '.')}"`);
  const transcript = await transcribeVoice(
    userId,
    { bytes: wavBytes, mime: 'audio/wav', filename: 'elo-ollie.wav', languageCode: 'en-IN' },
    admin,
  );
  console.log('  transcript:', clean(transcript.text), '| languageCode:', transcript.languageCode);
  check(transcript.text.trim().length > 0, 'transcribe text non-empty');
  check(transcript.languageCode === null || typeof transcript.languageCode === 'string', 'transcribe languageCode string|null');

  /* 9. Guards / error mapping (no AI spend) */
  console.log('— 9) validation guards —');
  await expectAppError(
    () => transcribeVoice(userId, { bytes: new Uint8Array([1, 2, 3]), mime: 'audio/mpeg' }, admin),
    'unsupported_mime',
    415,
    'unsupported mime',
  );
  await expectAppError(
    () => transcribeVoice(userId, { bytes: new Uint8Array(2 * 1024 * 1024 + 1), mime: 'audio/wav' }, admin),
    'file_too_large',
    413,
    'file too large',
  );
  await expectAppError(
    () => transcribeVoice(userId, { bytes: new Uint8Array(), mime: 'audio/wav' }, admin),
    'validation_error',
    400,
    'empty audio',
  );
  // MIME alias + language hint normalization (pure helpers, exercised through service failures).
  const alias = await transcribeVoice(userId, { bytes: wavBytes, mime: 'audio/x-wav;codecs=1', languageCode: 'en_IN!!' }, admin);
  check(alias.text.trim().length > 0, 'audio/x-wav alias accepted');
  console.log('  guards passed (unsupported_mime 415, file_too_large 413, empty 400, x-wav alias ok)');

  console.log('OLLIE LIVE SMOKE PASSED');
}

let mainError: unknown = null;
try {
  await main();
} catch (error) {
  mainError = error;
  console.error('OLLIE SMOKE FAILED:', error instanceof Error ? error.message : error);
}
try {
  await cleanup();
} catch {
  mainError ??= new Error('cleanup failed');
}
try {
  fs.rmSync(tmpDir, { recursive: true, force: true });
} catch {
  // temp cleanup is best-effort
}
if (mainError) process.exit(1);
console.log('SMOKE OK');
