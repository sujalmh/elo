/**
 * Live AI smoke test (real Sarvam calls; small spend ≤ ~₹8).
 *
 *   bun scripts/ai-smoke.ts
 *
 * Exercises: generateLadder, transcribeAudio (real MP3 clip), runStandardPhaseA
 * (JSON + Prism safety + TTS), runPhaseB (Prism tiers), runCombinedPass (rescue),
 * and Cold Recall question generation. Prints PASS/FAIL + timings, reports api_usage
 * rows written, then removes its TTS storage objects and usage rows.
 *
 * Uses userId '' → api_usage.user_id NULL and non-UUID proof ids → proof_id NULL, so no
 * existing user/proof rows are needed or touched. Never prints secrets.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '../lib/supabase/admin';
import { generateLadder } from '../lib/ai/ladder';
import { transcribeAudio } from '../lib/ai/transcribe';
import { runCombinedPass, runPhaseB, runStandardPhaseA } from '../lib/ai/pipeline';
import { generateRecallQuestions } from '../lib/ai/recall';

const SMOKE_ROUTE = 'scripts/ai-smoke';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const TTS_BUCKET = 'tts-audio';

interface StepResult {
  name: string;
  ok: boolean;
  ms: number;
  detail: string;
}

function round(n: number): number {
  return Math.round(n);
}

function preview(text: string, max = 64): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}

function errText(error: unknown): string {
  if (error && typeof error === 'object') {
    const e = error as { code?: unknown; message?: unknown };
    return `${typeof e.code === 'string' ? e.code : 'Error'}: ${typeof e.message === 'string' ? e.message : 'failed'}`;
  }
  return String(error);
}

async function main(): Promise<void> {
  const admin: SupabaseClient = createAdminClient();
  const startedIso = new Date(Date.now() - 1000).toISOString();
  const steps: StepResult[] = [];
  const createdAudioPaths: string[] = [];

  async function runStep(name: string, fn: () => Promise<{ ok: boolean; detail: string }>): Promise<void> {
    const t0 = performance.now();
    try {
      const result = await fn();
      steps.push({ name, ok: result.ok, ms: round(performance.now() - t0), detail: result.detail });
    } catch (error) {
      steps.push({ name, ok: false, ms: round(performance.now() - t0), detail: errText(error) });
    }
  }

  try {
    /* 1. Ladder */
    await runStep('generateLadder', async () => {
      const ladder = await generateLadder({
        skill: 'Binary Search',
        declaredLevel: 'new',
        minutes: 20,
        language: 'en-IN',
        admin,
        userId: '',
        route: SMOKE_ROUTE,
      });
      const canDoOk = ladder.levels.every((level) => level.canDo.length === 3 && level.canDo.every((c) => c.trim()));
      const ok = ladder.levels.length === 5 && canDoOk && ladder.cheatSheet.length === 3 && Boolean(ladder.starterTask.trim());
      return {
        ok,
        detail: `source=${ladder.source} levels=${ladder.levels.length} cheatSheet=${ladder.cheatSheet.length} first="${preview(ladder.levels[0].title, 36)}"`,
      };
    });

    /* 2. STT on a real MP3 clip */
    const clipPath = path.join(ROOT, 'research/probes/audio/clips/en-01.mp3');
    const clipBytes = fs.readFileSync(clipPath);
    const keyterms = ['sliding window', 'longest substring', 'off-by-one', 'left pointer'];
    await runStep('transcribeAudio', async () => {
      const result = await transcribeAudio({
        userId: '',
        proofId: 'smoke-stt',
        route: SMOKE_ROUTE,
        admin,
        bytes: clipBytes,
        mime: 'audio/mpeg',
        filename: 'en-01.mp3',
        keyterms,
        languageHint: 'en-IN',
        durationSec: 11.65,
      });
      const normalized = result.transcript.toLowerCase().replace(/\s+/g, ' ');
      const matched = keyterms.filter((term) => normalized.includes(term.toLowerCase()));
      const ok = result.transcript.length > 0 && matched.length >= 3;
      return {
        ok,
        detail: `model=${result.modelId} lang=${result.languageCode ?? 'null'} chars=${result.transcript.length} keyterms=${matched.length}/${keyterms.length} req=${result.requestId ?? 'none'}`,
      };
    });

    /* 3. Standard Phase A (voice, hi-IN follow-up) */
    const proofTranscript =
      'Today I practised the sliding window technique on arrays. I solved the longest substring without repeating characters problem in about twelve minutes, but I kept getting an off-by-one error when I moved the left pointer. I want to try checking the left pointer update on a smaller string next time.';
    let phaseAEvidence: string | null = null;
    let phaseAQuestion = '';
    await runStep('runStandardPhaseA', async () => {
      const result = await runStandardPhaseA({
        userId: '',
        proofId: 'smoke-phase-a',
        route: SMOKE_ROUTE,
        admin,
        event: 'teach_it',
        isTyped: false,
        transcript: proofTranscript,
        skillName: 'DSA: sliding window',
        focusMilestone: 'I can solve longest substring without repeating characters',
        ladderCanDo: [
          'I can trace a fixed-size sliding window',
          'I can move the left pointer to the last seen index plus one',
          'I can solve longest substring without repeating characters',
        ],
        plan: { minutesTarget: 20, ifThenText: 'If I get stuck, I will trace the window on paper.' },
        ollieLang: 'hi-IN',
        recentScores: [5.0, 6.7],
        referenceProof: null,
      });
      phaseAEvidence = result.evidenceQuote;
      phaseAQuestion = result.followup?.textEn ?? '';

      let storageOk = false;
      if (result.followup?.audioPath) {
        createdAudioPaths.push(result.followup.audioPath);
        const dir = result.followup.audioPath.split('/')[0];
        const { data: listed } = await admin.storage.from(TTS_BUCKET).list(dir);
        storageOk = Array.isArray(listed) && listed.length > 0;
      }
      const safety = result.safetySignals;
      const ok =
        !result.jsonFailed &&
        result.evidenceQuote !== null &&
        result.requiredQuoteValid &&
        result.followup !== null &&
        result.followup.audioPath !== null &&
        result.followup.audioUrl !== null &&
        safety !== null &&
        safety.onTask !== null;
      return {
        ok,
        detail: `jsonFailed=${result.jsonFailed} evidence="${preview(result.evidenceQuote ?? '', 44)}" share=${result.shareQuotes.length} followupLang=${result.followup?.languageCode ?? 'null'} audio=${result.followup?.audioPath ?? 'none'} stored=${storageOk} safety(onTask=${safety?.onTask?.toFixed(3) ?? 'null'},inj=${safety?.injection?.toFixed(3) ?? 'null'},nsfw=${safety?.nsfw?.toFixed(3) ?? 'null'}) models=${result.modelIds.length}`,
      };
    });

    /* 4. Phase B (Prism tiers on a likely answer) */
    await runStep('runPhaseB', async () => {
      const answer =
        'I kept moving the left pointer to the last seen index, but I should move it to the later of its current position and the last seen index plus one. Moving it backwards shrinks the window wrongly, so next time I will check both values before updating the pointer.';
      const result = await runPhaseB({
        userId: '',
        proofId: 'smoke-phase-b',
        route: SMOKE_ROUTE,
        admin,
        event: 'teach_it',
        mode: 'full',
        isTyped: false,
        transcript: proofTranscript,
        questionText: phaseAQuestion || 'What will you try next time you move the left pointer?',
        answerText: answer,
        quotes: { evidence: phaseAEvidence, struggle: null },
        skillName: 'DSA: sliding window',
        focusMilestone: 'I can solve longest substring without repeating characters',
      });
      const tiers = result.tiers;
      const ok =
        tiers !== null &&
        [tiers.evidence, tiers.explain, tiers.struggle].every((t) => t.top >= 0 && t.top <= 2 && t.pTop >= 0 && t.pTop <= 1);
      return {
        ok,
        detail: tiers
          ? `evidence=${tiers.evidence.top}@${tiers.evidence.pTop.toFixed(3)} explain=${tiers.explain.top}@${tiers.explain.pTop.toFixed(3)} struggle=${tiers.struggle.top}@${tiers.struggle.pTop.toFixed(3)}`
          : 'tiers=null',
      };
    });

    /* 5. Combined pass (Rescue) */
    await runStep('runCombinedPass', async () => {
      const transcript =
        'Today I fixed a bug where my Python loop printed the wrong total. I was adding the price twice because I put the total update inside two if blocks. I moved it outside and checked the output on three test items, and now it matches my hand calculation. I still need to test with an empty list.';
      const result = await runCombinedPass({
        userId: '',
        proofId: 'smoke-combined',
        route: SMOKE_ROUTE,
        admin,
        event: 'remix',
        mode: 'rescue',
        isTyped: false,
        transcript,
        skillName: 'Python: debugging',
        focusMilestone: 'I can trace a loop and fix a double-count bug',
        ladderCanDo: ['I can read a loop and predict its output', 'I can find where a value is updated twice', 'I can test a fix on small inputs'],
        plan: { minutesTarget: 15, ifThenText: null },
        ollieLang: 'en-IN',
        recallQuestions: null,
      });
      const safety = result.safetySignals;
      const ok =
        !result.jsonFailed &&
        result.evidenceQuote !== null &&
        result.requiredQuoteValid &&
        result.tiers !== null &&
        safety !== null &&
        safety.onTask !== null;
      return {
        ok,
        detail: `jsonFailed=${result.jsonFailed} evidence="${preview(result.evidenceQuote ?? '', 40)}" share=${result.shareQuotes.length} tiers=${result.tiers ? `${result.tiers.evidence.top}/${result.tiers.explain.top}/${result.tiers.struggle.top}` : 'null'} safety=${safety ? `onTask=${safety.onTask?.toFixed(3)} inj=${safety.injection?.toFixed(3)} nsfw=${safety.nsfw?.toFixed(3)}` : 'null'}`,
      };
    });

    /* 6. Cold Recall generation (2 fixture earlier proofs, AI path) */
    await runStep('generateRecallQuestions', async () => {
      const earlierProofs = [
        {
          proofId: crypto.randomUUID(),
          proofDate: '2026-12-25',
          event: 'teach_it',
          transcript:
            'Today I practised the sliding window on the longest substring without repeating characters problem. I kept a hash map of the last seen index for each character and moved the left pointer to the later of its current position and last seen plus one.',
          validatedQuotes: ['moved the left pointer to the later of its current position and last seen plus one'],
          score: 8.3,
        },
        {
          proofId: crypto.randomUUID(),
          proofDate: '2026-12-26',
          event: 'tricky_bit',
          transcript:
            'My tricky bit was maximum sum subarray of size k. I first recomputed the sum of every window in a loop and got O(nk), then I subtracted the outgoing element and added the incoming element to get O(n). I still forgot to handle k larger than the array length.',
          validatedQuotes: ['subtracted the outgoing element and added the incoming element to get O(n)'],
          score: 6.7,
        },
      ];
      const result = await generateRecallQuestions({
        userId: '',
        route: SMOKE_ROUTE,
        admin,
        ollieLang: 'en-IN',
        skillName: 'DSA: sliding window',
        ladder: null,
        focusMilestone: null,
        earlierProofs,
      });
      const ok =
        !result.usedFallback &&
        result.questions.length === 2 &&
        result.questions.every((q) => q.textEn.endsWith('?') && q.textEn.length <= 160 && q.expectedFact.length > 0) &&
        result.sourceProofIds.length >= 1;
      return {
        ok,
        detail: `usedFallback=${result.usedFallback} q1="${preview(result.questions[0].textEn, 56)}" q2Chars=${result.questions[1].textEn.length} sourceIds=${result.sourceProofIds.length}`,
      };
    });
  } finally {
    /* Usage rows written during this smoke run */
    const { data: usageRows } = await admin
      .from('api_usage')
      .select('model, status, http_status, estimated_cost_inr, route')
      .eq('route', SMOKE_ROUTE)
      .gte('created_at', startedIso);
    const rows = (usageRows ?? []) as Array<{ model: string; status: string; http_status: number | null; estimated_cost_inr: number | string | null }>;
    let totalCost = 0;
    const byModel = new Map<string, { calls: number; errors: number; cost: number }>();
    for (const row of rows) {
      const cost = typeof row.estimated_cost_inr === 'string' ? Number(row.estimated_cost_inr) : row.estimated_cost_inr ?? 0;
      totalCost += cost;
      const entry = byModel.get(row.model) ?? { calls: 0, errors: 0, cost: 0 };
      entry.calls += 1;
      if (row.status !== 'ok') entry.errors += 1;
      entry.cost += cost;
      byModel.set(row.model, entry);
    }

    /* Cleanup: storage objects + usage rows created by this smoke */
    const cleanupAdmin = admin;
    if (createdAudioPaths.length > 0) {
      await cleanupAdmin.storage.from(TTS_BUCKET).remove(createdAudioPaths);
    }
    const { data: listedSmoke } = await cleanupAdmin.storage.from(TTS_BUCKET).list('smoke-phase-a');
    const leftover = Array.isArray(listedSmoke) ? listedSmoke.length : 0;
    await cleanupAdmin.from('api_usage').delete().eq('route', SMOKE_ROUTE).gte('created_at', startedIso);

    /* Summary */
    console.log('\n=== AI live smoke summary ===');
    for (const step of steps) {
      console.log(`${step.ok ? 'PASS' : 'FAIL'}  ${step.name.padEnd(24)} ${String(step.ms).padStart(6)}ms  ${step.detail}`);
    }
    const passed = steps.filter((s) => s.ok).length;
    console.log(`\nSteps: ${passed}/${steps.length} passed`);

    console.log(`\napi_usage rows written: ${rows.length}  estimated total: ₹${totalCost.toFixed(4)}`);
    for (const [model, entry] of [...byModel.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      console.log(`  ${model.padEnd(28)} calls=${entry.calls} errors=${entry.errors} cost=₹${entry.cost.toFixed(4)}`);
    }
    console.log(
      `cleanup: removed ${createdAudioPaths.length} tts object(s) [${createdAudioPaths.join(', ') || 'none'}], leftover in smoke-phase-a prefix=${leftover}; deleted ${rows.length} api_usage row(s)`,
    );

    if (passed !== steps.length) process.exitCode = 1;
  }
}

await main();
