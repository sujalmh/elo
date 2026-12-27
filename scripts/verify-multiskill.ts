/**
 * Live smoke for the multi-skill backend (scripts/verify-multiskill.ts).
 *
 * Runs against the real Supabase project + real Sarvam ladder (template fallback if AI is
 * unavailable), drives the services end-to-end and cleans up every row + storage object:
 *   1. onboarding validation (0, >5, duplicate names rejected)
 *   2. completeOnboarding with 2 skills (Guitar with supplied ladder, Python via real generateLadder)
 *      → shared plan rows, activeSkillId = first skill, composed if-then per skill
 *   3. addSkill (real ladder) copies the plan, rejects duplicate names, leaves activeSkillId alone
 *   4. selectSkill flips Today's selected skill; foreign skill rejected
 *   5. check-in for Guitar (JSON service) + duplicate rejected; practice photo attach (two-step)
 *      with MIME/size validation, private bucket + signed URL; context endpoint
 *   6. fake scored ranked proof for Guitar → check-in for Python is extra practice;
 *      submitProof on that check-in is rejected 409 proof_state_invalid
 *   7. bootstrap: shelf summaries, selected Today state, proofAlreadySubmitted/dayProof,
 *      cta 'practice_logged' (extra) vs 'see_card' (selected holds proof), recent sessions,
 *      minutesToday, photos signed
 *   8. skill overview per ?skillId with filtered proofs/notebook + weekly + 'logged' extra log
 *   9. receipt extras, share card skill + public card signed practice photo
 *  10. crew overview skill labels (board/feed = proof skill, member/league = selected skill)
 *  11. reminder .ics follows the selected skill
 *  12. GET /api/proofs/:id/question helper (awaiting_answer only) + proof question payload
 *
 * Run: bun scripts/verify-multiskill.ts
 */

import assert from 'node:assert/strict';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { requireSupabaseAdminEnv } from '../lib/env';
import { buildTemplateLadder } from '../lib/ai/ladder';
import {
  getProfile,
  completeOnboarding,
  addSkill,
  selectSkill,
  buildSkillSummaries,
  getSkillsWithPlans,
} from '../lib/services/profiles';
import {
  createCheckin,
  getCheckinContext,
  setCheckinPhoto,
  getCheckinPhoto,
} from '../lib/services/checkins';
import { getBootstrap } from '../lib/services/bootstrap';
import { submitProof, getProofQuestion } from '../lib/services/proofs';
import { buildReceipt } from '../lib/services/receipt';
import { createShareCard, getShareCardForProof } from '../lib/services/shareCards';
import { getPublicShareCard } from '../lib/services/publicCard';
import { getSkillOverview } from '../lib/services/skillOverview';
import { getCrewOverview } from '../lib/services/crewOverview';
import { getReminderIcs } from '../lib/services/ics';
import { eventForProofDate, issueNoFor, proofDateFor } from '../lib/scoring/calendar';
import { PAGES } from '../lib/contracts';

const { url: SUPABASE_URL, serviceRoleKey } = requireSupabaseAdminEnv();
const admin: SupabaseClient = createClient(SUPABASE_URL, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const STAMP = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const PASSWORD = 'SmokeTest!2026';
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PNG_1X1 = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);
const NOW = new Date();
const PROOF_DATE = proofDateFor(NOW);
// Later read clock inside the same 5-day Season (Dec 25–29 for Issue #1) so multi-day logs appear.
const READ_LATER = new Date(Date.parse(`${PROOF_DATE}T06:00:00Z`) + 2 * 86_400_000);

const createdUserIds: string[] = [];
const createdCrewIds: string[] = [];
const photoPaths: string[] = [];

function check(condition: unknown, message: string, detail?: unknown): asserts condition {
  if (!condition) {
    const suffix = detail === undefined ? '' : ` :: ${JSON.stringify(detail).slice(0, 700)}`;
    throw new Error(`ASSERT FAILED: ${message}${suffix}`);
  }
}

function log(step: string, detail?: unknown): void {
  console.log(detail === undefined ? `• ${step}` : `• ${step} ${JSON.stringify(detail)}`);
}

function crewCode(): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
}

async function expectAppError(fn: () => Promise<unknown>, pattern: RegExp, label: string): Promise<void> {
  try {
    await fn();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = (error as { code?: string }).code ?? '';
    check(pattern.test(message) || pattern.test(code), `${label} rejects`, { message, code });
    return;
  }
  throw new Error(`ASSERT FAILED: ${label} should have thrown`);
}

async function createUser(name: string, color: string, onboarded: boolean): Promise<string> {
  const email = `ms-${STAMP}-${randomUUID().slice(0, 6)}@example.test`;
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
    ...(onboarded ? { onboarded_at: new Date().toISOString() } : {}),
  });
  if (profileError) throw new Error(`profile upsert failed: ${profileError.code}`);
  return data.user.id;
}

async function seedCrew(ownerId: string, otherId: string, name: string): Promise<string> {
  const crewId = randomUUID();
  const { error: crewError } = await admin
    .from('crews')
    .insert({ id: crewId, name, code: crewCode(), created_by: ownerId });
  if (crewError) throw new Error(`crew insert failed: ${crewError.code}`);
  createdCrewIds.push(crewId);
  const { error: memberError } = await admin.from('crew_members').insert([
    { crew_id: crewId, user_id: ownerId, role: 'admin', active: true },
    { crew_id: crewId, user_id: otherId, role: 'member', active: true },
  ]);
  if (memberError) throw new Error(`crew members insert failed: ${memberError.code}`);
  return crewId;
}

const EVIDENCE_QUOTE = 'Slow down on the chord change and count out loud.';
const STRUGGLE_QUOTE = 'Switching chords still feels slow.';

function checksForScore(values: [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2]) {
  return {
    evidence: { value: values[0], uncertain: false, quote: EVIDENCE_QUOTE },
    explain: { value: values[1], uncertain: false, quote: null },
    struggle: { value: values[2], uncertain: false, quote: STRUGGLE_QUOTE },
  };
}

async function insertCheckinRow(args: {
  userId: string;
  crewId: string;
  skillId: string;
  proofDate: string;
  minutes: number;
  note?: string;
  isBonus?: boolean;
  mode?: 'full' | 'rescue';
}): Promise<string> {
  const id = randomUUID();
  const { error } = await admin.from('checkins').insert({
    id,
    user_id: args.userId,
    skill_id: args.skillId,
    proof_date: args.proofDate,
    mode: args.mode ?? 'full',
    is_bonus: args.isBonus === true,
    logged_minutes: args.minutes,
    log_note: args.note ?? null,
  });
  if (error) throw new Error(`seed checkin failed: ${error.code} ${error.message}`);
  return id;
}

async function insertScoredProof(args: {
  crewId: string;
  userId: string;
  checkinId: string;
  proofDate: string;
  score: 5.0 | 6.7 | 8.3;
  status?: 'scored' | 'awaiting_answer';
  isBonus?: boolean;
  isBaseline?: boolean;
  questionText?: string;
  questionNative?: string;
}): Promise<string> {
  const id = randomUUID();
  const values: [0 | 1 | 2, 0 | 1 | 2, 0 | 1 | 2] =
    args.score === 8.3 ? [2, 2, 1] : args.score === 6.7 ? [2, 1, 1] : [1, 1, 1];
  const scored = (args.status ?? 'scored') === 'scored';
  const fields: Record<string, unknown> = {
    id,
    checkin_id: args.checkinId,
    user_id: args.userId,
    crew_id: args.crewId,
    issue_no: issueNoFor(PROOF_DATE, args.proofDate),
    proof_date: args.proofDate,
    event_type: eventForProofDate(PROOF_DATE, args.proofDate),
    is_baseline: args.isBaseline === true,
    is_bonus: args.isBonus === true,
    is_rescue: false,
    attempt_no: 1,
    re_record_used: false,
    status: args.status ?? 'scored',
    transcript: 'Today I practised slowly and noticed one specific thing in my proof.',
    transcript_lang: 'en-IN',
    performance_score: scored ? args.score : null,
    checks_json: scored ? checksForScore(values) : null,
    grid_json: scored
      ? { showUp: 2, evidence: values[0], explain: values[1], struggle: values[2], growth: 1 }
      : null,
    uncertain_json: scored ? { evidence: false, explain: false, struggle: false } : null,
    quotes_json: scored ? { evidence: EVIDENCE_QUOTE, struggle: STRUGGLE_QUOTE } : null,
    share_quotes_json: scored ? [EVIDENCE_QUOTE, STRUGGLE_QUOTE] : null,
    feedback_json: scored
      ? {
          ollieLine: 'Strong proof. Try one clean repetition tomorrow.',
          perCheck: { evidence: 'Concrete detail.', explain: 'Clear answer.', struggle: 'Named one gap.' },
          beforeAfterNote: null,
        }
      : null,
    question_text: args.questionText ?? null,
    question_native: args.questionNative ?? null,
    question_audio_path: null,
    model_ids: [],
    request_ids: [],
    scored_at: scored ? NOW.toISOString() : null,
  };
  const { error } = await admin.from('proofs').insert(fields);
  if (error) throw new Error(`seed proof failed: ${error.code} ${error.message}`);
  return id;
}

async function cleanup(): Promise<void> {
  console.log('— cleanup —');
  try {
    // Photos uploaded by the smoke (from DB, so failures mid-flow are still cleaned).
    const dbPaths = new Set<string>(photoPaths);
    if (createdUserIds.length > 0) {
      const { data } = await admin
        .from('checkins')
        .select('photo_path')
        .in('user_id', createdUserIds)
        .not('photo_path', 'is', null);
      for (const row of (data ?? []) as { photo_path: string | null }[]) {
        if (row.photo_path) dbPaths.add(row.photo_path);
      }
      const { data: usage } = await admin
        .from('api_usage')
        .select('estimated_cost_inr')
        .in('user_id', createdUserIds);
      let cost = 0;
      for (const row of (usage ?? []) as { estimated_cost_inr: number | string | null }[]) {
        cost += Number(row.estimated_cost_inr ?? 0);
      }
      console.log(`• AI usage rows=${(usage ?? []).length} estimated cost ≈ ₹${cost.toFixed(2)}`);
    }
    if (dbPaths.size > 0) {
      const { error } = await admin.storage.from('practice-photos').remove([...dbPaths]);
      if (error) console.error('  practice photo remove failed', error.message);
      else console.log(`• practice photo objects removed: ${dbPaths.size}`);
    }
    let deletedUsers = 0;
    for (const userId of createdUserIds) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) console.error(`  deleteUser ${userId} failed`, error.message);
      else deletedUsers += 1;
    }
    console.log(`• auth users deleted: ${deletedUsers}/${createdUserIds.length}`);
    if (createdCrewIds.length > 0) {
      const { error } = await admin.from('crews').delete().in('id', createdCrewIds);
      if (error) console.error('  crew delete failed', error.code);
    }
    const leftovers: Record<string, number> = {};
    if (createdUserIds.length > 0) {
      for (const [label, table] of [
        ['profiles', 'profiles'],
        ['skills', 'skills'],
        ['habit_plans', 'habit_plans'],
        ['checkins', 'checkins'],
        ['proofs', 'proofs'],
        ['notebook', 'notebook_entries'],
        ['share_cards', 'share_cards'],
        ['crew_members', 'crew_members'],
      ] as const) {
        const column = table === 'profiles' ? 'id' : 'user_id';
        const { count } = await admin.from(table).select('*', { count: 'exact', head: true }).in(column, createdUserIds);
        leftovers[label] = count ?? 0;
      }
      const { data: storageLeft } = await admin.storage.from('practice-photos').list('');
      const ourLeft = (storageLeft ?? []).filter((entry) => createdUserIds.includes(entry.name));
      leftovers.storageFolders = ourLeft.length;
    }
    if (createdCrewIds.length > 0) {
      const { count } = await admin.from('crews').select('*', { count: 'exact', head: true }).in('id', createdCrewIds);
      leftovers.crews = count ?? 0;
    }
    console.log('• leftover rows after cleanup', JSON.stringify(leftovers));
    const remaining = Object.values(leftovers).reduce((sum, n) => sum + n, 0);
    if (remaining > 0) throw new Error(`Cleanup left ${remaining} rows behind`);
  } catch (error) {
    console.error('cleanup error', error instanceof Error ? error.message : error);
    throw error;
  }
}

async function main(): Promise<void> {
  const ownerId = await createUser('Multi Owner', 'marigold', false);
  const crewmateId = await createUser('Multi Mate', 'sky', true);
  const crewId = await seedCrew(ownerId, crewmateId, `MS ${STAMP.slice(-6).toUpperCase()}`.slice(0, 24));

  const plan = {
    daysOfWeek: [true, true, true, true, true, true, true],
    minutesTarget: 20,
    preferredTime: '19:00',
    cuePlace: 'my study desk',
    cueAfter: 'after dinner',
  };
  const guitarLadder = buildTemplateLadder({ skill: 'Guitar', declaredLevel: 'new', minutes: 20, language: 'en-IN' });
  const baseOnboarding = { plan, ollieLang: 'en-IN' as const };

  /* ---------- 1. Onboarding validation ---------- */
  const guitarSkill = {
    name: 'Guitar',
    declaredLevel: 'new' as const,
    ladder: guitarLadder,
    focusMilestone: guitarLadder.levels[0].canDo[1],
  };
  await expectAppError(
    () => completeOnboarding(ownerId, { ...baseOnboarding, skills: [] }, admin),
    /validation|at least one/i,
    'onboarding 0 skills',
  );
  await expectAppError(
    () =>
      completeOnboarding(
        ownerId,
        {
          ...baseOnboarding,
          skills: Array.from({ length: 6 }, (_, i) => ({ ...guitarSkill, name: `Skill ${i}` })),
        },
        admin,
      ),
    /validation|up to/i,
    'onboarding 6 skills',
  );
  await expectAppError(
    () =>
      completeOnboarding(
        ownerId,
        { ...baseOnboarding, skills: [guitarSkill, { ...guitarSkill, name: ' guitar ' }] },
        admin,
      ),
    /validation|once/i,
    'onboarding duplicate names',
  );
  log('1) onboarding validation rejects 0 / >5 / duplicate skill names');

  /* ---------- 2. Onboarding with 2 skills ---------- */
  const started = Date.now();
  const onboarded = await completeOnboarding(
    ownerId,
    {
      ...baseOnboarding,
      skills: [guitarSkill, { name: 'Python', declaredLevel: 'some' }],
    },
    admin,
  );
  const elapsedMs = Date.now() - started;
  check(onboarded.ok === true && onboarded.nextPath === '/app/today', 'onboarding response', onboarded);
  check(onboarded.skills?.length === 2, 'onboarding returns 2 skills', onboarded);
  const guitarId = onboarded.skills![0].id;
  const pythonId = onboarded.skills![1].id;
  const shelf = await getSkillsWithPlans(ownerId, admin);
  check(shelf.length === 2, '2 active skills with plans', shelf.length);
  const guitarEntry = shelf.find((entry) => entry.skill.id === guitarId)!;
  const pythonEntry = shelf.find((entry) => entry.skill.id === pythonId)!;
  check(guitarEntry.skill.focusMilestone === guitarSkill.focusMilestone, 'supplied focus kept');
  check(guitarEntry.skill.ladder.source === 'template', 'supplied ladder stored as-is');
  check(Boolean(pythonEntry.skill.ladder?.levels?.length === 5), 'generated Python ladder stored');
  check(Boolean(pythonEntry.skill.focusMilestone.length > 0), 'Python focus defaulted from ladder');
  check(guitarEntry.plan.daysOfWeek.every(Boolean) && guitarEntry.plan.minutesTarget === 20, 'shared plan days/minutes');
  check(guitarEntry.plan.ifThenText.includes('Guitar'), 'Guitar if-then names Guitar', guitarEntry.plan.ifThenText);
  check(pythonEntry.plan.ifThenText.includes('Python'), 'Python if-then names Python', pythonEntry.plan.ifThenText);
  const profileAfterOnboarding = await getProfile(ownerId, admin);
  check(profileAfterOnboarding.activeSkillId === guitarId, 'activeSkillId = first skill', profileAfterOnboarding);
  log('2) onboarding 2 skills', {
    ms: elapsedMs,
    pythonLadderSource: pythonEntry.skill.ladder.source,
    ifThen: [guitarEntry.plan.ifThenText, pythonEntry.plan.ifThenText],
  });

  /* ---------- 3. addSkill ---------- */
  await expectAppError(
    () => addSkill(ownerId, { name: ' guitar ' }, admin),
    /already track/i,
    'addSkill duplicate',
  );
  const added = await addSkill(ownerId, { name: 'Cooking', declaredLevel: 'new' }, admin);
  const cookingId = added.skill.id;
  check(added.skill.name === 'Cooking' && added.plan.minutesTarget === 20, 'addSkill returns skill + copied plan', added.skill);
  check(added.skills?.length === 3, 'addSkill returns 3 summaries', added.skills?.length);
  check(added.plan.ifThenText.includes('Cooking'), 'addSkill recomposes if-then for new skill', added.plan.ifThenText);
  check((await getProfile(ownerId, admin)).activeSkillId === guitarId, 'addSkill leaves activeSkillId alone');
  log('3) addSkill', { id: cookingId, ladderSource: added.skill.ladder.source, ifThen: added.plan.ifThenText });

  /* ---------- 4. selectSkill ---------- */
  const selected = await selectSkill(ownerId, { skillId: pythonId }, admin);
  check(selected.ok === true && selected.skillId === pythonId, 'selectSkill response', selected);
  check((await getProfile(ownerId, admin)).activeSkillId === pythonId, 'activeSkillId updated');
  await expectAppError(
    () => selectSkill(crewmateId, { skillId: pythonId }, admin),
    /couldn't find|not_found/i,
    'selectSkill foreign skill',
  );
  const summaries = await buildSkillSummaries(ownerId, admin, NOW);
  check(summaries.length === 3, '3 shelf summaries');
  check(summaries.filter((s) => s.isSelected).map((s) => s.id).join() === pythonId, 'only Python selected');
  const visualBy = new Map(summaries.map((s) => [s.name, s]));
  check(visualBy.get('Guitar')?.themeKey === 'marigold' && visualBy.get('Guitar')?.icon === 'guitar', 'Guitar visual', visualBy.get('Guitar'));
  check(visualBy.get('Python')?.themeKey === 'indigo' && visualBy.get('Python')?.icon === 'python', 'Python visual', visualBy.get('Python'));
  check(summaries.every((s) => s.weekMinutes.length === 7 && s.scheduledToday), 'weekly buckets + scheduledToday');
  log('4) selectSkill flips selected skill; foreign skill rejected');

  /* ---------- 5. Check-ins + practice photo ---------- */
  const guitarCheckin = await createCheckin(
    ownerId,
    { minutes: 25, note: 'Practised guitar chords', skillId: guitarId },
    admin,
    NOW,
  );
  check(guitarCheckin.skillId === guitarId && guitarCheckin.skillName === 'Guitar', 'checkin skill echo', guitarCheckin);
  check(guitarCheckin.isExtraPractice === false && guitarCheckin.isBonus === false, 'first checkin is ranked-eligible');
  check(guitarCheckin.mode === 'full' && guitarCheckin.showUp === 2, 'mode/showUp derived', guitarCheckin);
  await expectAppError(
    () => createCheckin(ownerId, { minutes: 10, skillId: guitarId }, admin, NOW),
    /already logged|already_checked_in/i,
    'duplicate same-skill checkin',
  );
  // Another skill's checkin before any proof: also ranked-eligible until the first proof lands.
  const pythonCheckinBeforeProof = await createCheckin(
    ownerId,
    { minutes: 12, note: 'Python loops drill', skillId: pythonId },
    admin,
    NOW,
  );
  check(pythonCheckinBeforeProof.isExtraPractice === false, 'second-skill checkin before proof is not marked extra yet');
  // But that would occupy Python's slot; we want Python extra AFTER Guitar's ranked proof, so remove it.
  await admin.from('checkins').delete().eq('id', pythonCheckinBeforeProof.checkinId).eq('user_id', ownerId);

  // Photo validation (two-step route service).
  const photo = { bytes: new Uint8Array(PNG_1X1), mime: 'image/png' };
  await expectAppError(
    () => setCheckinPhoto(ownerId, guitarCheckin.checkinId, { bytes: new Uint8Array(PNG_1X1), mime: 'text/plain' }, admin),
    /unsupported_mime|JPG, PNG or WebP/i,
    'photo unsupported MIME',
  );
  await expectAppError(
    () =>
      setCheckinPhoto(
        ownerId,
        guitarCheckin.checkinId,
        { bytes: new Uint8Array(4 * 1024 * 1024 + 1), mime: 'image/jpeg' },
        admin,
      ),
    /file_too_large|over the 4 MB/i,
    'photo too large',
  );
  const photoStored = await setCheckinPhoto(ownerId, guitarCheckin.checkinId, photo, admin);
  check(Boolean(photoStored.photoUrl), 'photo upload returns signed URL');
  const photoPath = `${ownerId}/${PROOF_DATE}/${guitarCheckin.checkinId}.png`;
  photoPaths.push(photoPath);
  const { data: checkinRowAfterPhoto } = await admin
    .from('checkins')
    .select('photo_path')
    .eq('id', guitarCheckin.checkinId)
    .maybeSingle();
  check((checkinRowAfterPhoto as { photo_path?: string } | null)?.photo_path === photoPath, 'photo_path stored on checkin', checkinRowAfterPhoto);
  const { data: storedObj, error: downloadError } = await admin.storage.from('practice-photos').download(photoPath);
  check(!downloadError && Boolean(storedObj) && storedObj!.size === PNG_1X1.length, 'photo object exists in private bucket');
  const signedRes = await fetch(photoStored.photoUrl!);
  check(
    signedRes.status === 200 && String(signedRes.headers.get('content-type') ?? '').includes('image/png'),
    'signed photo URL serves PNG',
    signedRes.headers.get('content-type'),
  );
  const anonRes = await fetch(`${SUPABASE_URL}/storage/v1/object/public/practice-photos/${photoPath}`);
  check(!anonRes.ok, 'practice-photos bucket is private (anon URL fails)', anonRes.status);
  const currentPhoto = await getCheckinPhoto(ownerId, guitarCheckin.checkinId, admin);
  check(Boolean(currentPhoto.photoUrl), 'getCheckinPhoto returns signed URL');

  const context = await getCheckinContext(ownerId, guitarCheckin.checkinId, admin);
  check(context.skill.id === guitarId && context.plan.minutesTarget === 20, 'context returns own skill + plan', context.skill);
  check(context.checkin.photoUrl === photoStored.photoUrl || Boolean(context.checkin.photoUrl), 'context photoUrl', context.checkin.photoUrl);
  check(context.checkin.logNote === 'Practised guitar chords' && context.checkin.skillId === guitarId, 'context checkin fields', context.checkin);
  check(context.mode === 'full' && context.existingProof === null && context.event === eventForProofDate(PROOF_DATE, PROOF_DATE), 'context mode/event/proof');
  check(context.issueNo === issueNoFor(PROOF_DATE, PROOF_DATE), 'context issueNo');
  await expectAppError(
    () => getCheckinContext(crewmateId, guitarCheckin.checkinId, admin),
    /couldn't find|not_found/i,
    'foreign checkin context',
  );
  log('5) check-in + two-step photo (validation, private bucket, signed URL, context)', {
    photoPath,
    bucketAnonStatus: anonRes.status,
  });

  /* ---------- 6. Ranked proof slot → extra practice ---------- */
  const guitarProofId = await insertScoredProof({
    crewId,
    userId: ownerId,
    checkinId: guitarCheckin.checkinId,
    proofDate: PROOF_DATE,
    score: 8.3,
    isBaseline: true,
  });
  const pythonExtra = await createCheckin(
    ownerId,
    { minutes: 15, note: 'Extra Python practice', skillId: pythonId },
    admin,
    NOW,
  );
  check(pythonExtra.isExtraPractice === true, 'checkin after ranked proof is extra practice', pythonExtra);
  check(pythonExtra.isBonus === false && pythonExtra.skillId === pythonId, 'extra practice is not bonus', pythonExtra);
  const pythonCheckinId = pythonExtra.checkinId;
  const pythonPhoto = await setCheckinPhoto(ownerId, pythonCheckinId, photo, admin);
  check(Boolean(pythonPhoto.photoUrl), 'extra practice photo stored');
  photoPaths.push(`${ownerId}/${PROOF_DATE}/${pythonCheckinId}.png`);
  await expectAppError(
    () =>
      submitProof(
        ownerId,
        {
          proofCheckinId: pythonCheckinId,
          typedText:
            'Today I practised Python list comprehensions and wrote a small loop that filters even numbers, then explained why each step runs in order during my daily practice session.',
        },
        admin,
      ),
    /proof_state_invalid|already in|saved in the log/i,
    'submitProof on extra-practice checkin',
  );
  log('6) extra-practice checkin created; proof submit rejected 409');

  /* ---------- 7. Bootstrap ---------- */
  const bootPython = await getBootstrap(ownerId, NOW, admin);
  check(bootPython.needsOnboarding === false && bootPython.crew !== null, 'bootstrap gate open');
  check(bootPython.skills?.length === 3, 'bootstrap shelf has 3 skills', bootPython.skills?.length);
  const todayP = bootPython.today!;
  check(todayP.skillId === pythonId && todayP.skillName === 'Python', 'bootstrap Today follows selected skill', todayP.skillName);
  check(todayP.proofAlreadySubmitted === true && todayP.dayProofId === guitarProofId, 'proofAlreadySubmitted + dayProofId', {
    proofAlreadySubmitted: todayP.proofAlreadySubmitted,
    dayProofId: todayP.dayProofId,
  });
  check(todayP.dayProofSkillName === 'Guitar', 'dayProofSkillName Guitar', todayP.dayProofSkillName);
  check(todayP.cta === 'practice_logged', 'selected extra-practice skill cta practice_logged', todayP.cta);
  check(todayP.proof === null && todayP.checkin?.id === pythonCheckinId, 'Today checkin is Python extra log, no proof', todayP.checkin);
  check(Boolean(todayP.checkin?.photoUrl), 'Today checkin photo signed');
  check(todayP.minutesToday === 15, 'minutesToday for selected skill', todayP.minutesToday);
  check(todayP.reminderDue === false, 'reminder not due after practice');
  check(todayP.recentSessions?.[0]?.proofDate === PROOF_DATE && todayP.recentSessions[0].status === 'practice', 'recent session practice', todayP.recentSessions?.[0]);
  check(Boolean(todayP.recentSessions?.[0]?.photoUrl), 'recent session photo signed');
  const shelfCard = bootPython.skills?.find((s) => s.id === pythonId);
  check(
    shelfCard?.todayCheckinId === pythonCheckinId && shelfCard.todayHasProof === false,
    'shelf summary Python today flags',
    shelfCard,
  );
  check(
    shelfCard?.minutesThisWeek === 15 && shelfCard.daysThisWeek === 1 && shelfCard.weeklyTargetMinutes === 140,
    'shelf weekly stats',
    shelfCard,
  );
  const guitarCard = bootPython.skills?.find((s) => s.id === guitarId);
  check(guitarCard?.todayHasProof === true && guitarCard.totalProofs === 1 && guitarCard.lastProofScore === 8.3, 'shelf Guitar proof stats', guitarCard);

  await selectSkill(ownerId, { skillId: guitarId }, admin);
  const bootGuitar = await getBootstrap(ownerId, NOW, admin);
  const todayG = bootGuitar.today!;
  check(todayG.skillId === guitarId && todayG.cta === 'see_card', 'selected Guitar holds proof → see_card', todayG.cta);
  check(todayG.proof?.id === guitarProofId && todayG.proof?.proofScore === 8.3, 'Today proof is scored Guitar proof', todayG.proof);
  check(todayG.minutesToday === 25 && todayG.checkin?.logNote === 'Practised guitar chords', 'minutesToday + logNote Guitar', {
    minutesToday: todayG.minutesToday,
    logNote: todayG.checkin?.logNote,
  });
  check(todayG.recentSessions?.[0]?.status === 'scored' && todayG.recentSessions[0].proofId === guitarProofId, 'Guitar recent session scored');
  check(todayG.recentSessions?.[0]?.proofScore === 8.3 && todayG.recentSessions[0].isRescue === false, 'Guitar recent session score');
  log('7) bootstrap multi-skill Today', {
    pythonCta: todayP.cta,
    guitarCta: todayG.cta,
    skills: bootGuitar.skills?.map((s) => `${s.name}:${s.minutesThisWeek}/${s.weeklyTargetMinutes}`),
  });

  /* ---------- 8. Skill overview per skill ---------- */
  // Add a next-day Python scored proof + notebook entries for both skills (read with READ_LATER clock).
  const nextDate = new Date(Date.parse(`${PROOF_DATE}T06:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const pythonNextCheckin = await insertCheckinRow({
    userId: ownerId,
    crewId,
    skillId: pythonId,
    proofDate: nextDate,
    minutes: 20,
    note: 'Python functions',
  });
  const pythonProofId = await insertScoredProof({
    crewId,
    userId: ownerId,
    checkinId: pythonNextCheckin,
    proofDate: nextDate,
    score: 6.7,
  });
  await admin.from('notebook_entries').insert([
    { user_id: ownerId, proof_id: guitarProofId, title: 'Guitar chord note', status: 'learned' },
    { user_id: ownerId, proof_id: pythonProofId, title: 'Python loops note', status: 'learned' },
  ]);

  const guitarOverview = await getSkillOverview(ownerId, admin, NOW);
  check(guitarOverview.skill.id === guitarId, 'overview defaults to selected Guitar');
  check(guitarOverview.stats.totalMinutes === 25 && guitarOverview.stats.proofsFull === 1, 'Guitar stats', guitarOverview.stats);
  check(guitarOverview.stats.proofQuality === 8.3 && guitarOverview.stats.currentStreak === 1, 'Guitar quality/streak', guitarOverview.stats);
  const guitarTodayLog = guitarOverview.practiceLog.find((entry) => entry.proofDate === PROOF_DATE);
  check(guitarTodayLog?.dayStatus === 'scored' && guitarTodayLog.proofId === guitarProofId, 'Guitar log scored', guitarTodayLog);
  check(guitarTodayLog?.note === 'Practised guitar chords' && Boolean(guitarTodayLog?.photoUrl), 'Guitar log note/photo', guitarTodayLog);
  check(guitarOverview.notebook.length === 1 && guitarOverview.notebook[0].title === 'Guitar chord note', 'Guitar notebook filtered', guitarOverview.notebook);
  check(guitarOverview.weekly?.days.length === 7 && guitarOverview.weekly.totalMinutes === 25, 'Guitar weekly', guitarOverview.weekly);
  check(guitarOverview.weekly?.latestProofScore === 8.3 && guitarOverview.weekly?.targetMinutes === 140, 'Guitar weekly targets');

  const pythonOverview = await getSkillOverview(ownerId, admin, READ_LATER, pythonId);
  check(pythonOverview.skill.id === pythonId, 'overview ?skillId=Python');
  check(pythonOverview.stats.totalMinutes === 35, 'Python totalMinutes includes extra log + scored day', pythonOverview.stats);
  check(pythonOverview.stats.proofsFull === 1 && pythonOverview.stats.proofQuality === 6.7, 'Python stats', pythonOverview.stats);
  const extraLog = pythonOverview.practiceLog.find((entry) => entry.proofDate === PROOF_DATE);
  check(extraLog?.dayStatus === 'logged' && extraLog.proofId === null, 'Python extra log is logged status', extraLog);
  check(extraLog?.loggedMinutes === 15 && extraLog.note === 'Extra Python practice' && Boolean(extraLog.photoUrl), 'Python logged entry note/photo', extraLog);
  const pythonScoredLog = pythonOverview.practiceLog.find((entry) => entry.proofDate === nextDate);
  check(pythonScoredLog?.dayStatus === 'scored' && pythonScoredLog.proofId === pythonProofId, 'Python next-day scored log', pythonScoredLog);
  check(pythonOverview.notebook.length === 1 && pythonOverview.notebook[0].title === 'Python loops note', 'Python notebook filtered', pythonOverview.notebook);
  check(pythonOverview.weekly?.totalMinutes === 35 && pythonOverview.weekly.latestProofScore === 6.7, 'Python weekly', pythonOverview.weekly);
  await expectAppError(
    () => getSkillOverview(crewmateId, admin, NOW, guitarId),
    /couldn't find|not_found/i,
    'overview foreign skill',
  );
  log('8) skill overview per skill', {
    guitar: { totalMinutes: guitarOverview.stats.totalMinutes, notebook: guitarOverview.notebook.length },
    python: { totalMinutes: pythonOverview.stats.totalMinutes, loggedStatus: extraLog?.dayStatus, notebook: pythonOverview.notebook.length },
  });

  /* ---------- 9. Receipt + share card + public card photo ---------- */
  const receipt = await buildReceipt(ownerId, guitarProofId, admin, NOW);
  check(receipt.skillName === 'Guitar', 'receipt skillName', receipt.skillName);
  check(receipt.checkinNote === 'Practised guitar chords', 'receipt checkinNote', receipt.checkinNote);
  check(Boolean(receipt.practicePhotoUrl), 'receipt practicePhotoUrl signed');
  const card = await createShareCard(
    ownerId,
    guitarProofId,
    { quote: EVIDENCE_QUOTE, skillVisible: true },
    admin,
  );
  check(card.preview.skillName === 'Guitar', 'share card snapshot skillName Guitar', card.preview.skillName);
  const cardAgain = await getShareCardForProof(guitarProofId, admin);
  check(cardAgain?.cardId === card.cardId, 'card readable by proof');
  const publicCard = await getPublicShareCard(card.cardId, admin);
  check(publicCard?.skillName === 'Guitar' && Boolean(publicCard?.practicePhotoUrl), 'public card skill + signed practice photo', publicCard);
  const publicPhotoRes = await fetch(publicCard!.practicePhotoUrl!);
  check(publicPhotoRes.status === 200, 'public card photo URL resolves');
  log('9) receipt + share card + public card photo', {
    skillName: receipt.skillName,
    publicPhotoSigned: Boolean(publicCard?.practicePhotoUrl),
  });

  /* ---------- 10. Crew overview labels ---------- */
  const crewOverview = await getCrewOverview(ownerId, admin, NOW);
  // Season day 1: the first full proof is today's Baseline (shown in baselineToday, not ranked).
  const baselineRow = crewOverview.todayBoard.baselineToday.find((entry) => entry.userId === ownerId);
  check(baselineRow?.skillName === 'Guitar', 'baselineToday row shows proof skill Guitar', baselineRow?.skillName);
  check(baselineRow?.isBaselineToday === true && baselineRow?.grid?.showUp === 2, 'baselineToday grid uses own plan', baselineRow);
  const memberRow = crewOverview.members.find((entry) => entry.userId === ownerId);
  check(memberRow?.skillName === 'Guitar', 'member row shows selected Guitar', memberRow?.skillName);
  await selectSkill(ownerId, { skillId: pythonId }, admin);
  const crewWithPython = await getCrewOverview(ownerId, admin, NOW);
  const memberPython = crewWithPython.members.find((entry) => entry.userId === ownerId);
  check(memberPython?.skillName === 'Python', 'member row follows selected Python', memberPython?.skillName);
  const leaguePython = crewWithPython.league.rows.find((entry) => entry.userId === ownerId);
  check(leaguePython?.skillName === 'Python', 'league row follows selected Python', leaguePython?.skillName);
  const baselineStillGuitar = crewWithPython.todayBoard.baselineToday.find((entry) => entry.userId === ownerId);
  check(baselineStillGuitar?.skillName === 'Guitar', 'baselineToday row still proof skill Guitar', baselineStillGuitar?.skillName);
  check(crewWithPython.feedLocked === false, 'feed unlocked after submitting proof');
  const feedItem = crewWithPython.feed?.find((item) => item.proofId === guitarProofId);
  check(feedItem?.skillName === 'Guitar', 'feed item uses proof skill Guitar', feedItem?.skillName);
  log('10) crew overview skill labels', {
    member: memberPython?.skillName,
    board: baselineStillGuitar?.skillName,
    feed: feedItem?.skillName,
  });

  /* ---------- 11. Reminder .ics follows selected skill ---------- */
  const pythonIcs = await getReminderIcs(ownerId, admin, NOW);
  const unfolded = pythonIcs.ics.replace(/\r\n[ \t]/g, '');
  check(unfolded.includes('Python'), '.ics selected skill Python', unfolded.slice(0, 400));
  check(!unfolded.includes('Guitar'), '.ics only selected skill');
  check(pythonIcs.ics.includes('BEGIN:VEVENT'), '.ics has VEVENT');
  log('11) reminders .ics follows selected skill (Python)');

  /* ---------- 12. Proof question helper ---------- */
  const cookingCheckinId = await insertCheckinRow({
    userId: ownerId,
    crewId,
    skillId: cookingId,
    proofDate: nextDate,
    minutes: 10,
    isBonus: true,
  });
  const awaitingProofId = await insertScoredProof({
    crewId,
    userId: ownerId,
    checkinId: cookingCheckinId,
    proofDate: nextDate,
    score: 5.0,
    status: 'awaiting_answer',
    isBonus: true,
    questionText: 'What changed when you tasted the dal?',
    questionNative: 'ದಾಲ್ ರುಚಿ ನೋಡಿದಾಗ ಏನು ಬದಲಾಯಿತು?',
  });
  const { data: awaitingRow } = await admin
    .from('proofs')
    .select('id')
    .eq('id', awaitingProofId)
    .maybeSingle();
  check(Boolean(awaitingRow), 'awaiting_answer proof seeded');
  const question = await getProofQuestion(ownerId, awaitingProofId, admin);
  check(question.question.text === 'What changed when you tasted the dal?', 'proof question text', question.question);
  check(question.question.languageCode === 'en-IN', 'proof question language fallback', question.question.languageCode);
  check(question.next.answerPath === PAGES.ollie(awaitingProofId), 'answerPath', question.next);
  check(question.proof.status === 'awaiting_answer' && question.proof.id === awaitingProofId, 'question proof summary');
  await expectAppError(
    () => getProofQuestion(crewmateId, awaitingProofId, admin),
    /couldn't find|not_found/i,
    'foreign proof question',
  );
  await expectAppError(
    () => getProofQuestion(ownerId, guitarProofId, admin),
    /proof_state_invalid|waiting on an answer/i,
    'question on scored proof',
  );
  log('12) proof question helper (awaiting_answer only, author only)');

  log('MULTISKILL LIVE SMOKE PASSED');
}

let mainError: unknown = null;
try {
  await main();
} catch (error) {
  mainError = error;
  console.error('MULTISKILL SMOKE FAILED:', error instanceof Error ? error.message : error);
}
try {
  await cleanup();
} catch {
  mainError ??= new Error('cleanup failed');
}
if (mainError) process.exit(1);
console.log('SMOKE OK');
