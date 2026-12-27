/**
 * Live smoke for the proof pipeline (scripts/verify-proofs.ts).
 *
 * Drives the real HTTP routes against a local `next dev` server (default
 * http://localhost:3111) using real Supabase + real Sarvam AI:
 *   1. throwaway user A → typed Teach It proof → awaiting_answer → typed answer → receipt
 *      (also replays the proof + answer with the same Idempotency-Key, and GETs the receipt)
 *   2. throwaway user B → typed Rescue proof → resolved receipt
 *   3. throwaway user C → real spoken WAV (macOS `say`) Rescue proof → resolved receipt
 *      → signed audio URL works for the author and is forbidden for another Crew's user
 * Cleans up every storage object, Crew and auth user it created, then verifies no rows remain.
 *
 * Run: bun scripts/verify-proofs.ts
 * Env: VERIFY_BASE_URL (default http://localhost:3111), VERIFY_SKIP_AUDIO=1 to skip test 3.
 */

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createAdminClient } from '../lib/supabase/admin';
import { fixtureLadder, fixturePlan } from '../lib/fixtures';
import { PAGES } from '../lib/contracts';
import { eventForProofDate, issueNoFor } from '../lib/scoring/calendar';

const BASE = (process.env.VERIFY_BASE_URL ?? 'http://localhost:3111').replace(/\/$/, '');
const STAMP = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
const PASSWORD = 'verify-pass-1234';

type Json = any;

interface HttpResult {
  status: number;
  body: Json;
  headers: Headers;
}

class Session {
  cookies = new Map<string, string>();

  async call(
    method: string,
    path: string,
    opts: { json?: unknown; form?: FormData; headers?: Record<string, string> } = {},
  ): Promise<HttpResult> {
    const headers: Record<string, string> = { ...(opts.headers ?? {}) };
    if (this.cookies.size > 0) {
      headers['Cookie'] = [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    let body: BodyInit | undefined;
    if (opts.form) {
      body = opts.form;
    } else if (opts.json !== undefined) {
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(opts.json);
    }
    const res = await fetch(`${BASE}${path}`, { method, headers, body });
    const rawCookies: string[] =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : [res.headers.get('set-cookie') ?? ''].filter(Boolean);
    for (const cookie of rawCookies) {
      const [pair] = cookie.split(';');
      const idx = pair.indexOf('=');
      if (idx > 0) this.cookies.set(pair.slice(0, idx).trim(), pair.slice(idx + 1).trim());
    }
    const text = await res.text();
    let parsed: Json = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = text;
    }
    return { status: res.status, body: parsed, headers: res.headers };
  }
}

function check(condition: unknown, message: string, detail?: unknown): asserts condition {
  if (!condition) {
    const suffix = detail === undefined ? '' : ` :: ${JSON.stringify(detail).slice(0, 600)}`;
    throw new Error(`ASSERT FAILED: ${message}${suffix}`);
  }
}

function log(step: string, detail?: unknown): void {
  if (detail === undefined) console.log(`• ${step}`);
  else console.log(`• ${step} ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
}

const admin = createAdminClient();
const userIds: string[] = [];
const crewIds: string[] = [];
const proofIds: string[] = [];
const storageObjects: Array<{ bucket: string; path: string }> = [];

async function setupUser(
  label: string,
): Promise<{ userId: string; crewId: string; session: Session; email: string }> {
  const session = new Session();
  const email = `verify-proofs-${STAMP}-${label}@example.com`;
  const signup = await session.call('POST', '/api/auth/signup', {
    json: { email, password: PASSWORD, displayName: `Verify ${label}`, consent: true, age18: true },
  });
  check(signup.status === 200 && signup.body?.status === 'signed_in', `signup ${label}`, signup.body);
  const userId = signup.body.profile.id as string;
  userIds.push(userId);

  const crew = await session.call('POST', '/api/crews', {
    json: { name: `Verify Crew ${label} ${STAMP.slice(-6)}` },
  });
  check(crew.status === 200 && crew.body?.crew?.id, `create crew ${label}`, crew.body);
  crewIds.push(crew.body.crew.id as string);

  const complete = await session.call('POST', '/api/onboarding/complete', {
    json: {
      skill: {
        name: 'Guitar',
        declaredLevel: 'new',
        ladder: fixtureLadder,
        focusMilestone: fixtureLadder.levels[0].canDo[0],
      },
      plan: {
        daysOfWeek: fixturePlan.daysOfWeek,
        minutesTarget: fixturePlan.minutesTarget,
        preferredTime: fixturePlan.preferredTime,
        ifThenText: fixturePlan.ifThenText,
        cueAfter: fixturePlan.cueAfter,
        cuePlace: fixturePlan.cuePlace,
      },
      ollieLang: 'en-IN',
    },
  });
  check(complete.status === 200 && complete.body?.ok === true, `onboarding complete ${label}`, complete.body);
  return { userId, crewId: crew.body.crew.id as string, session, email };
}

async function checkIn(session: Session, payload: Record<string, unknown>, label: string): Promise<Json> {
  const res = await session.call('POST', '/api/checkins', { json: payload });
  check(res.status === 200 && res.body?.checkinId, `check-in ${label}`, res.body);
  return res.body;
}

function proofForm(checkinId: string, fields: { typedText?: string; durationMs?: number; audio?: File }): FormData {
  const form = new FormData();
  form.set('proofCheckinId', checkinId);
  if (fields.typedText !== undefined) form.set('typedText', fields.typedText);
  if (fields.durationMs !== undefined) form.set('durationMs', String(fields.durationMs));
  if (fields.audio) form.set('audio', fields.audio);
  return form;
}

async function submitProof(
  session: Session,
  form: FormData,
  idempotencyKey?: string,
): Promise<HttpResult> {
  return session.call('POST', '/api/proofs', {
    form,
    headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
  });
}

async function loadProofRow(proofId: string): Promise<Json> {
  const { data, error } = await admin.from('proofs').select('*').eq('id', proofId).maybeSingle();
  check(!error && data, `proof row ${proofId}`, error);
  return data;
}

function trackProofObjects(row: Json): void {
  if (row.audio_path) storageObjects.push({ bucket: 'proof-audio', path: row.audio_path });
  if (row.answer_audio_path) storageObjects.push({ bucket: 'proof-audio', path: row.answer_audio_path });
  if (row.question_audio_path) storageObjects.push({ bucket: 'tts-audio', path: row.question_audio_path });
}

function prismSummary(row: Json): Json {
  const tiers = row.prism_json?.tiers;
  return {
    json_failed: row.phase_a_json?.json_failed ?? null,
    safetyAvailable: row.prism_json?.safety?.available ?? null,
    safetySignals: row.prism_json?.safety?.signals ?? null,
    tiers: tiers
      ? Object.fromEntries(
          Object.entries(tiers as Record<string, { top?: number; pTop?: number }>).map(([k, v]) => [
            k,
            { top: v?.top ?? null, pTop: typeof v?.pTop === 'number' ? Number(v.pTop.toFixed(3)) : null },
          ]),
        )
      : null,
    actual_available: Boolean(row.phase_a_json?.actual_available),
  };
}

/* ------------------------------------------------------------------ */
/* Optional spoken WAV via macOS `say` + `afconvert`                    */
/* ------------------------------------------------------------------ */

function makeSpokenWav(): { bytes: Uint8Array; durationMs: number } | null {
  if (process.env.VERIFY_SKIP_AUDIO === '1') return null;
  const tmpDir = '/private/var/folders/41/zmdk5zvd3bl8sn_g9z4qtzmc0000gn/T/opencode';
  const script =
    'Today I practised switching from C to G on guitar without looking at my fretting hand, and my pinky still drags on the C change, so tomorrow I will place it first.';
  let rate = 170;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const aiff = `${tmpDir}/verify-proof-${STAMP}.aiff`;
    const wav = `${tmpDir}/verify-proof-${STAMP}.wav`;
    const say = spawnSync('say', ['-v', 'Samantha', '-r', String(rate), '-o', aiff, script]);
    if (say.status !== 0) return null;
    const conv = spawnSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', aiff, wav]);
    if (conv.status !== 0) return null;
    const info = spawnSync('afinfo', [wav]);
    const text = info.stdout?.toString() ?? '';
    const match = /estimated duration:\s*([0-9.]+)\s*sec/i.exec(text);
    if (!match) return null;
    const seconds = Number(match[1]);
    if (seconds >= 8.5 && seconds <= 14.5) {
      const bytes = new Uint8Array(readFileSync(wav));
      if (bytes.length > 2 * 1024 * 1024) return null;
      return { bytes, durationMs: Math.round(seconds * 1000) };
    }
    rate = Math.max(120, Math.min(300, Math.round(rate * (seconds / 11))));
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Main                                                                 */
/* ------------------------------------------------------------------ */

async function main(): Promise<void> {
  log('base URL', BASE);
  const health = await fetch(`${BASE}/api/health`);
  check(health.status === 200, 'dev server health check', health.status);

  // ---------- 1. Typed standard proof (Teach It, full) ----------
  log('1) typed standard proof (Teach It)');
  const a = await setupUser('A');
  const checkinA = await checkIn(a.session, { minutes: 20, note: 'verify standard proof' }, 'A');
  check(checkinA.mode === 'full' && checkinA.isBonus === false, 'checkin A is full', checkinA);
  log('checkin', { mode: checkinA.mode, proofDate: checkinA.proofDate, showUp: checkinA.showUp });

  const typedProof =
    'Today I learned how a C major chord is built from three notes: C, E and G. To teach it to Ollie, I would say press the third fret on the A string, the second fret on the D string, and leave the G string open.';
  const proofKeyA = crypto.randomUUID();
  const submitA1 = await submitProof(a.session, proofForm(checkinA.checkinId, { typedText: typedProof }), proofKeyA);
  check(submitA1.status === 200, 'typed proof submit 200', submitA1.body);
  check(submitA1.body.outcome === 'awaiting_answer', 'typed proof awaits answer', submitA1.body);
  check(submitA1.body.question?.text && submitA1.body.question.text.length > 0, 'follow-up question text', submitA1.body.question);
  check(submitA1.body.next?.answerPath === PAGES.ollie(submitA1.body.proof.id), 'answerPath', submitA1.body.next);
  const proofIdA = submitA1.body.proof.id as string;
  proofIds.push(proofIdA);
  log('awaiting_answer', {
    proofId: proofIdA,
    question: submitA1.body.question.text,
    textNative: submitA1.body.question.textNative,
    languageCode: submitA1.body.question.languageCode,
    audioUrl: submitA1.body.question.audioUrl ? 'present' : null,
  });

  // Idempotent replay of the same take.
  const submitA2 = await submitProof(a.session, proofForm(checkinA.checkinId, { typedText: typedProof }), proofKeyA);
  check(submitA2.status === 200 && submitA2.body.proof?.id === proofIdA, 'idempotent proof replay', submitA2.body);
  log('idempotent proof replay OK (same proof id)');

  const answerText =
    'If a string buzzes, I would press closer to the fret and keep my thumb behind the neck so my fingers can reach the notes cleanly.';
  const answerKeyA = crypto.randomUUID();
  const answerA1 = await a.session.call('POST', `/api/proofs/${proofIdA}/answer`, {
    json: { typedText: answerText },
    headers: { 'Idempotency-Key': answerKeyA },
  });
  check(answerA1.status === 200 && answerA1.body?.receipt?.proof?.id === proofIdA, 'typed answer 200', answerA1.body);
  const receiptA = answerA1.body.receipt as Json;
  log('answer receipt', {
    status: receiptA.proof.status,
    proofScore: receiptA.proof.proofScore,
    grid: receiptA.proof.grid,
    checks: receiptA.proof.checks
      ? {
          evidence: receiptA.proof.checks.evidence.value,
          explain: receiptA.proof.checks.explain.value,
          struggle: receiptA.proof.checks.struggle.value,
        }
      : null,
    hasFeedback: receiptA.feedback !== null,
    candidates: receiptA.share.candidates.length,
    notebook: receiptA.tracker.notebook,
    seasonDay: receiptA.tracker.seasonDay,
  });
  check(['scored', 'needs_witness', 'rejected'].includes(receiptA.proof.status), 'resolved status', receiptA.proof.status);
  check(receiptA.proof.event === 'teach_it' && receiptA.proof.mode === 'full', 'event/mode mapped', receiptA.proof);

  // Idempotent answer replay + already-resolved answer.
  const answerA2 = await a.session.call('POST', `/api/proofs/${proofIdA}/answer`, {
    json: { typedText: answerText },
    headers: { 'Idempotency-Key': answerKeyA },
  });
  check(answerA2.status === 200 && answerA2.body?.receipt?.proof?.status === receiptA.proof.status, 'answer replay idempotent', answerA2.body);
  const answerA3 = await a.session.call('POST', `/api/proofs/${proofIdA}/answer`, {
    json: { typedText: 'This should be ignored because the proof is resolved already.' },
  });
  check(answerA3.status === 200 && answerA3.body?.receipt?.proof?.status === receiptA.proof.status, 'answer on resolved proof returns receipt', answerA3.body);
  log('idempotent answer replay + already-resolved answer OK');

  // GET receipt route.
  const receiptGet = await a.session.call('GET', `/api/proofs/${proofIdA}/receipt`);
  check(receiptGet.status === 200 && receiptGet.body?.proof?.id === proofIdA, 'GET receipt', receiptGet.body);
  check(
    receiptGet.body.proof.status === receiptA.proof.status &&
      receiptGet.body.proof.proofScore === receiptA.proof.proofScore,
    'GET receipt matches answer receipt',
  );
  const rowA = await loadProofRow(proofIdA);
  trackProofObjects(rowA);
  log('standard proof prism/safety', prismSummary(rowA));
  check(rowA.status === receiptA.proof.status, 'DB status matches receipt', { db: rowA.status, receipt: receiptA.proof.status });
  check(rowA.audio_path === null && rowA.transcript === typedProof, 'typed proof stored transcript, no audio path', rowA);
  check(String(rowA.phase_a_json?.followup?.text_en ?? '').length > 0, 'phase_a_json follow-up persisted');
  check(typeof rowA.prism_json?.safety?.available === 'boolean', 'prism_json.safety.available persisted');
  check(Array.isArray(rowA.model_ids) && Array.isArray(rowA.request_ids), 'model_ids/request_ids arrays');
  const quoteShape = rowA.quotes_json && typeof rowA.quotes_json === 'object' && 'evidence' in rowA.quotes_json && 'struggle' in rowA.quotes_json;
  check(quoteShape, 'quotes_json shape', rowA.quotes_json);

  if (rowA.status === 'scored') {
    check(typeof Number(rowA.performance_score) === 'number' && Number.isFinite(Number(rowA.performance_score)), 'scored DB score', rowA.performance_score);
    check(receiptA.feedback && Array.isArray(Object.values(receiptA.feedback.perCheck)), 'scored receipt has feedback');
    check(receiptA.proof.grid && typeof receiptA.proof.grid.showUp === 'number', 'scored receipt has grid');
    check(receiptA.proof.scoredAt, 'scored receipt has scoredAt');
    const nb = await admin.from('notebook_entries').select('title, status').eq('proof_id', proofIdA).maybeSingle();
    check(!nb.error && nb.data && nb.data.title.length > 0, 'notebook entry created for scored proof', nb);
    check(receiptA.tracker.notebook?.title === nb.data.title, 'receipt tracker notebook matches DB', { receipt: receiptA.tracker.notebook, db: nb.data });
    log('notebook', nb.data);
    log('feedback ollieLine', receiptA.feedback.ollieLine);
  } else {
    check(receiptA.feedback === null && receiptA.proof.grid === null && receiptA.proof.checks === null, 'non-scored receipt has null score fields');
    check(rowA.error_code === null, 'needs_witness has null error_code', rowA.error_code);
  }

  // Second proof on the same check-in is rejected (one scored proof per day).
  const secondTry = await submitProof(
    a.session,
    proofForm(checkinA.checkinId, {
      typedText:
        'A second take today should never be accepted because the first proof already took the single scored slot for this check-in.',
    }),
  );
  check(secondTry.status === 409 && secondTry.body?.error?.code === 'proof_state_invalid', 'second proof same checkin → 409', secondTry);
  log('second proof on resolved check-in → 409 proof_state_invalid');

  // audio-url: typed proof has no proof audio.
  const noAudio = await a.session.call('POST', `/api/proofs/${proofIdA}/audio-url`, { json: { kind: 'proof' } });
  check(noAudio.status === 404, 'typed proof audio-url 404', noAudio);
  log('typed proof audio-url → 404 (no audio path)');

  // ---------- 2. Typed Rescue proof (combined pass, resolved immediately) ----------
  log('2) typed Rescue proof (combined pass)');
  const b = await setupUser('B');
  const checkinB = await checkIn(b.session, { minutes: 2, rescue: true }, 'B');
  check(checkinB.mode === 'rescue', 'checkin B is rescue', checkinB);
  const rescueKeyB = crypto.randomUUID();
  const submitB = await submitProof(
    b.session,
    proofForm(checkinB.checkinId, {
      typedText:
        'One line that clicked: counting out loud keeps my C to G change steady. I played C to G four times while counting one two three four, and every change landed on the beat. Counting gives my fingers a fixed moment to move. My pinky still drags on the C change, so tomorrow I will place it first and count out loud.',
    }),
    rescueKeyB,
  );
  check(submitB.status === 200 && submitB.body.outcome === 'resolved', 'rescue proof resolves immediately', submitB.body);
  const receiptB = submitB.body.receipt as Json;
  log('rescue receipt', {
    status: receiptB.proof.status,
    mode: receiptB.proof.mode,
    isRescue: receiptB.proof.isRescue,
    proofScore: receiptB.proof.proofScore,
    capped: receiptB.proof.capped,
    grid: receiptB.proof.grid,
  });
  check(receiptB.proof.mode === 'rescue' && receiptB.proof.isRescue === true && receiptB.proof.isBonus === false, 'rescue flags', receiptB.proof);
  if (receiptB.proof.status === 'scored') {
    check(receiptB.proof.proofScore <= 6.0, 'rescue score capped at 6.0', receiptB.proof.proofScore);
  }
  const proofIdB = receiptB.proof.id as string;
  proofIds.push(proofIdB);
  const rowB = await loadProofRow(proofIdB);
  trackProofObjects(rowB);
  log('rescue prism/safety', prismSummary(rowB));
  check(rowB.is_rescue === true && rowB.is_baseline === false, 'rescue row flags (never baseline)', rowB);
  check(rowB.audio_path === null, 'typed rescue has no audio path');
  log('rescue DB row', { status: rowB.status, score: rowB.performance_score, error_code: rowB.error_code });

  // ---------- 3. Audio Rescue proof + audio-url (optional, macOS say) ----------
  const wav = makeSpokenWav();
  if (!wav) {
    log('3) audio Rescue proof SKIPPED (no macOS say/afconvert or VERIFY_SKIP_AUDIO=1)');
  } else {
    log('3) audio Rescue proof (spoken WAV)', { bytes: wav.bytes.length, durationMs: wav.durationMs });
    const c = await setupUser('C');
    const checkinC = await checkIn(c.session, { minutes: 2, rescue: true }, 'C');
    const file = new File([wav.bytes as unknown as BlobPart], 'proof.wav', { type: 'audio/wav' });
    const submitC = await submitProof(
      c.session,
      proofForm(checkinC.checkinId, { audio: file, durationMs: wav.durationMs }),
      crypto.randomUUID(),
    );
    check(submitC.status === 200 && submitC.body.outcome === 'resolved', 'audio rescue resolves immediately', submitC.body);
    const receiptC = submitC.body.receipt as Json;
    log('audio rescue receipt', {
      status: receiptC.proof.status,
      mode: receiptC.proof.mode,
      proofScore: receiptC.proof.proofScore,
      transcript: typeof receiptC.proof.transcript === 'string' ? receiptC.proof.transcript.slice(0, 70) : null,
      errorCode: receiptC.proof.errorCode,
    });
    check(receiptC.proof.mode === 'rescue', 'audio rescue mode', receiptC.proof);
    const proofIdC = receiptC.proof.id as string;
    proofIds.push(proofIdC);
    const rowC = await loadProofRow(proofIdC);
    trackProofObjects(rowC);
    log('audio rescue prism/safety', prismSummary(rowC));
    check(Boolean(rowC.audio_path), 'audio proof stored audio_path', rowC.audio_path);
    check(typeof rowC.audio_sha256 === 'string' && rowC.audio_sha256.length === 64, 'audio sha256 stored');
    check(typeof rowC.transcript === 'string' && rowC.transcript.trim().split(/\s+/).length >= 8, 'transcript stored (≥8 words)', rowC.transcript);

    // Signed URL for the author works without cookies.
    const urlC = await c.session.call('POST', `/api/proofs/${proofIdC}/audio-url`, { json: { kind: 'proof' } });
    check(urlC.status === 200 && typeof urlC.body?.url === 'string' && urlC.body.expiresInSeconds === 300, 'author audio-url 200', urlC.body);
    const audioRes = await fetch(urlC.body.url);
    const audioBytes = new Uint8Array(await audioRes.arrayBuffer());
    check(audioRes.status === 200 && audioBytes.length > 1000, 'signed URL serves audio bytes', { status: audioRes.status, bytes: audioBytes.length });
    log('author audio-url OK', { expiresInSeconds: urlC.body.expiresInSeconds, servedBytes: audioBytes.length });

    // Answer audio doesn't exist on a Rescue proof.
    const noAnswerAudio = await c.session.call('POST', `/api/proofs/${proofIdC}/audio-url`, { json: { kind: 'answer' } });
    check(noAnswerAudio.status === 404, 'missing answer audio → 404', noAnswerAudio);

    // Another Crew's user is forbidden.
    const cross = await a.session.call('POST', `/api/proofs/${proofIdC}/audio-url`, { json: { kind: 'proof' } });
    check(cross.status === 403, 'cross-crew audio-url forbidden', cross);
    const crossReceipt = await a.session.call('GET', `/api/proofs/${proofIdC}/receipt`);
    check(crossReceipt.status === 404, 'cross-user receipt hidden (404)', crossReceipt);
    log('cross-user audio-url → 403, receipt → 404');
  }

  // ---------- 4. Manual retry of a technical-failed audio proof ----------
  if (wav) {
    log('4) manual retry of a failed audio proof (reuses stored audio)');
    const d = await setupUser('D');
    const checkinD = await checkIn(d.session, { minutes: 2, rescue: true }, 'D');
    const failedProofId = crypto.randomUUID();
    const failedPath = `${d.crewId}/${d.userId}/${checkinD.proofDate}/${failedProofId}/proof.wav`;
    const up = await admin.storage
      .from('proof-audio')
      .upload(failedPath, wav.bytes, { contentType: 'audio/wav', upsert: false });
    check(!up.error, 'upload failed-proof audio', up.error);
    storageObjects.push({ bucket: 'proof-audio', path: failedPath });
    const failedInsert = await admin.from('proofs').insert({
      id: failedProofId,
      checkin_id: checkinD.checkinId,
      user_id: d.userId,
      crew_id: d.crewId,
      issue_no: issueNoFor(checkinD.proofDate, checkinD.proofDate),
      proof_date: checkinD.proofDate,
      event_type: eventForProofDate(checkinD.proofDate, checkinD.proofDate),
      is_baseline: false,
      is_bonus: false,
      is_rescue: true,
      attempt_no: 1,
      re_record_used: false,
      status: 'failed',
      error_code: 'stt_unavailable',
      audio_path: failedPath,
      audio_seconds: wav.durationMs / 1000,
      transcript: null,
      source_proof_ids: [],
      model_ids: [],
      request_ids: [],
    });
    check(!failedInsert.error, 'insert simulated failed proof', failedInsert.error);
    proofIds.push(failedProofId);

    const retry = await d.session.call('POST', `/api/proofs/${failedProofId}/retry`);
    check(retry.status === 200, 'retry 200', retry.body);
    check(
      retry.body.outcome === 'resolved' && retry.body.receipt?.proof?.id === failedProofId,
      'retry resolves audio rescue into a receipt',
      retry.body,
    );
    const rowD = await loadProofRow(failedProofId);
    trackProofObjects(rowD);
    check(['scored', 'needs_witness'].includes(rowD.status), 'retried proof terminal status', rowD.status);
    check(rowD.phase_a_json?.manual_retry_used === true, 'manual_retry_used recorded', rowD.phase_a_json);
    check(rowD.audio_path === failedPath, 'retry reused stored audio path', rowD.audio_path);
    check(typeof rowD.transcript === 'string' && rowD.transcript.length > 0, 'retry transcribed stored audio');
    log('retry receipt', { status: retry.body.receipt.proof.status, proofScore: retry.body.receipt.proof.proofScore });

    // Second manual retry is refused (both because it is resolved and because the retry was used).
    await admin.from('proofs').update({ status: 'failed', error_code: 'ai_unavailable' }).eq('id', failedProofId);
    const retryAgain = await d.session.call('POST', `/api/proofs/${failedProofId}/retry`);
    check(
      retryAgain.status === 409 && retryAgain.body?.error?.code === 'proof_state_invalid',
      'second manual retry → 409',
      retryAgain,
    );
    const rowDAfter = await loadProofRow(failedProofId);
    check(rowDAfter.status === 'failed' && rowDAfter.error_code === 'ai_unavailable', 'refused retry left row failed');
    log('second manual retry → 409 proof_state_invalid (once-only guard)');
  }

  log('proof flow checks complete', { proofs: proofIds.length });
}

async function cleanup(): Promise<void> {
  console.log('— cleanup —');
  try {
    // Track any storage objects we did not record yet (e.g. failure mid-flow).
    if (userIds.length > 0) {
      const { data: rows } = await admin
        .from('proofs')
        .select('id, audio_path, answer_audio_path, question_audio_path')
        .in('user_id', userIds);
      const known = new Set(storageObjects.map((o) => `${o.bucket}:${o.path}`));
      for (const row of (rows ?? []) as Json[]) {
        if (row.id && !proofIds.includes(row.id)) proofIds.push(row.id);
        if (row.audio_path && !known.has(`proof-audio:${row.audio_path}`)) {
          storageObjects.push({ bucket: 'proof-audio', path: row.audio_path });
        }
        if (row.answer_audio_path && !known.has(`proof-audio:${row.answer_audio_path}`)) {
          storageObjects.push({ bucket: 'proof-audio', path: row.answer_audio_path });
        }
        if (row.question_audio_path && !known.has(`tts-audio:${row.question_audio_path}`)) {
          storageObjects.push({ bucket: 'tts-audio', path: row.question_audio_path });
        }
      }
    }

    // AI usage/cost for the throwaway users (before the user rows are deleted).
    let usageCount = 0;
    let usageCostInr = 0;
    if (userIds.length > 0) {
      const { data: usage } = await admin
        .from('api_usage')
        .select('estimated_cost_inr')
        .in('user_id', userIds);
      for (const row of (usage ?? []) as { estimated_cost_inr: number | string | null }[]) {
        usageCount += 1;
        usageCostInr += Number(row.estimated_cost_inr ?? 0);
      }
    }
    console.log(`• AI usage rows=${usageCount} estimated cost ≈ ₹${usageCostInr.toFixed(2)}`);

    // Storage objects.
    const byBucket = new Map<string, string[]>();
    for (const obj of storageObjects) {
      const list = byBucket.get(obj.bucket) ?? [];
      list.push(obj.path);
      byBucket.set(obj.bucket, list);
    }
    let removedObjects = 0;
    for (const [bucket, paths] of byBucket) {
      const unique = [...new Set(paths)];
      const { error } = await admin.storage.from(bucket).remove(unique);
      if (error) console.error(`  storage remove ${bucket} failed`, { name: error.name });
      else removedObjects += unique.length;
    }
    console.log(`• storage objects removed: ${removedObjects}`);

    // Auth users (cascades profiles, memberships, skills, plans, checkins, proofs, notebook, idempotency).
    let deletedUsers = 0;
    for (const userId of userIds) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) console.error(`  deleteUser ${userId} failed`, { message: error.message });
      else deletedUsers += 1;
    }
    console.log(`• auth users deleted: ${deletedUsers}/${userIds.length}`);

    // Crews created for the test (now memberless).
    if (crewIds.length > 0) {
      const { error } = await admin.from('crews').delete().in('id', crewIds);
      if (error) console.error('  crew delete failed', { code: error.code });
    }

    // Verify nothing remains.
    const leftovers: Record<string, number> = {};
    if (userIds.length > 0) {
      const proofs = await admin.from('proofs').select('id', { count: 'exact', head: true }).in('user_id', userIds);
      const checkins = await admin.from('checkins').select('id', { count: 'exact', head: true }).in('user_id', userIds);
      const profiles = await admin.from('profiles').select('id', { count: 'exact', head: true }).in('id', userIds);
      const notebook = await admin.from('notebook_entries').select('id', { count: 'exact', head: true }).in('user_id', userIds);
      const idem = await admin.from('idempotency_keys').select('key', { count: 'exact', head: true }).in('user_id', userIds);
      leftovers.proofs = proofs.count ?? 0;
      leftovers.checkins = checkins.count ?? 0;
      leftovers.profiles = profiles.count ?? 0;
      leftovers.notebook = notebook.count ?? 0;
      leftovers.idempotency = idem.count ?? 0;
    }
    if (crewIds.length > 0) {
      const crews = await admin.from('crews').select('id', { count: 'exact', head: true }).in('id', crewIds);
      leftovers.crews = crews.count ?? 0;
    }
    console.log('• leftover rows after cleanup', JSON.stringify(leftovers));
    const remaining = Object.values(leftovers).reduce((sum, n) => sum + n, 0);
    if (remaining > 0) throw new Error(`Cleanup left ${remaining} rows behind`);
  } catch (error) {
    console.error('cleanup error', error instanceof Error ? error.message : error);
    throw error;
  }
}

let mainError: unknown = null;
try {
  await main();
} catch (error) {
  mainError = error;
  console.error('VERIFY FAILED:', error instanceof Error ? error.message : error);
}
try {
  await cleanup();
} catch {
  mainError ??= new Error('cleanup failed');
}
if (mainError) process.exit(1);
console.log('VERIFY OK');
