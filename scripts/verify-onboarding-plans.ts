/**
 * Live verification for per-skill onboarding plans + clean skill names.
 *
 *   bun scripts/verify-onboarding-plans.ts
 *
 * Drives the real onboarding chat model path (callChatJson + ONBOARDING_SYSTEM/Schema +
 * sanitizeProposal) through a 3-turn conversation and a single-turn variant, prints PASS/FAIL
 * per assertion, and removes its `api_usage` rows (route `scripts/verify-onboarding-plans`).
 * Uses a non-UUID userId so api_usage.user_id stays NULL; no user/proof rows are created.
 * Never prints secrets.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '../lib/supabase/admin';
import { requireSarvamEnv } from '../lib/env';
import { chatModelSpecs, callChatJson } from '../lib/sarvam/client';
import {
  OLLIE_PROMPT_VERSION,
  ONBOARDING_SCHEMA,
  ONBOARDING_SCHEMA_NAME,
  ollieSystemPrompt,
  sanitizeProposal,
  validateOnboardingOutput,
  type OllieOnboardingModelOutput,
} from '../lib/ai/ollie';
import { STARTER_SKILL_NAMES } from '../lib/domain/skills';
import type { OllieChatMessage, OnboardingProposal } from '../lib/contracts';

const ROUTE = 'scripts/verify-onboarding-plans';
const LANGUAGE = 'en-IN';

const WEEKDAYS = [false, true, true, true, true, true, false];
const EVERY_DAY = [true, true, true, true, true, true, true];

let failures = 0;

function check(condition: unknown, label: string, detail?: unknown): void {
  if (condition) {
    console.log(`PASS ${label}`);
    return;
  }
  failures += 1;
  const suffix = detail === undefined ? '' : ` :: ${JSON.stringify(detail).slice(0, 900)}`;
  console.log(`FAIL ${label}${suffix}`);
}

function printProposal(label: string, proposal: OnboardingProposal): void {
  const compact = proposal.skills.map((skill) => ({
    name: skill.name,
    plan: skill.plan,
  }));
  console.log(`  ${label}:`, JSON.stringify(compact), '| top plan:', JSON.stringify(proposal.plan));
}

function sameDays(actual: boolean[] | undefined, expected: boolean[]): boolean {
  return Array.isArray(actual) && actual.length === 7 && actual.every((value, i) => value === expected[i]);
}

function findSkill(proposal: OnboardingProposal, name: string) {
  return proposal.skills.find((skill) => skill.name === name) ?? null;
}

async function chatTurn(params: {
  admin: SupabaseClient;
  messages: OllieChatMessage[];
  prior: OnboardingProposal | null;
}): Promise<{ proposal: OnboardingProposal; reply: string }> {
  const env = requireSarvamEnv();
  let outcome: Awaited<ReturnType<typeof callChatJson<OllieOnboardingModelOutput>>>;
  try {
    outcome = await callChatJson<OllieOnboardingModelOutput>({
      ctx: { admin: params.admin, userId: '', proofId: null, route: ROUTE },
      models: chatModelSpecs(env),
      system: ollieSystemPrompt('onboarding'),
      state: {
        surface: 'onboarding',
        language: LANGUAGE,
        display_name: 'Verification',
        prior_proposal: params.prior ?? sanitizeProposal(null),
        messages: params.messages,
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
  } catch (error) {
    const code =
      error && typeof error === 'object' && 'code' in error
        ? String((error as { code?: unknown }).code)
        : error instanceof Error
          ? error.name
          : 'error';
    console.log('FAIL model call threw', code);
    failures += 1;
    throw error;
  }
  if (!outcome.ok || !outcome.value) {
    console.log('FAIL model call returned no valid onboarding output', outcome.violations);
    failures += 1;
    throw new Error(`Model call returned no valid onboarding output: ${outcome.violations[0] ?? 'invalid'}`);
  }
  const prior = params.prior ?? sanitizeProposal(null);
  return {
    proposal: sanitizeProposal(outcome.value.proposal, prior),
    reply: outcome.value.reply,
  };
}

async function cleanupUsage(admin: SupabaseClient, startedIso: string): Promise<void> {
  try {
    const { data } = await admin
      .from('api_usage')
      .select('estimated_cost_inr')
      .eq('route', ROUTE)
      .gte('created_at', startedIso);
    const rows = (data ?? []) as Array<{ estimated_cost_inr: number | string | null }>;
    const cost = rows.reduce((sum, row) => sum + Number(row.estimated_cost_inr ?? 0), 0);
    const { error } = await admin.from('api_usage').delete().eq('route', ROUTE).gte('created_at', startedIso);
    if (error) console.error('  api_usage delete failed', error.code);
    else console.log(`  cleanup: removed ${rows.length} api_usage rows (estimated cost INR ${cost.toFixed(2)})`);
  } catch (error) {
    console.error('  api_usage cleanup error', error instanceof Error ? error.name : 'unknown');
  }
}

async function main(): Promise<void> {
  const admin = createAdminClient();
  const startedIso = new Date(Date.now() - 1000).toISOString();
  try {
    /* ---------- 3-turn conversation ---------- */
    console.log('--- 3-turn conversation ---');
    const u1 = 'I want to start coding with Python on LeetCode and then work out daily.';
    const turn1 = await chatTurn({
      admin,
      messages: [{ role: 'user', content: u1 }],
      prior: null,
    });
    printProposal('turn1', turn1.proposal);
    const names1 = turn1.proposal.skills.map((skill) => skill.name);
    check(names1.includes('Python on LeetCode'), 'turn1 keeps clean title "Python on LeetCode"', names1);
    check(names1.includes('Workout'), 'turn1 cleans "work out daily" to "Workout"', names1);
    check(names1.every((name) => !/\bdaily\b/i.test(name)), 'turn1 has no Daily in skill titles', names1);
    check(turn1.proposal.skills.length === 2, 'turn1 has exactly two skills', names1);
    const t1Python = findSkill(turn1.proposal, 'Python on LeetCode');
    const t1Workout = findSkill(turn1.proposal, 'Workout');
    check(Boolean(t1Python?.plan && t1Workout?.plan), 'turn1 includes complete per-skill plans');
    check(
      t1Python?.plan?.minutesTarget === 20 && t1Workout?.plan?.minutesTarget === 20,
      'turn1 initial minutes default to 20',
      { python: t1Python?.plan, workout: t1Workout?.plan },
    );
    check(
      sameDays(t1Python?.plan?.daysOfWeek, WEEKDAYS) && sameDays(t1Workout?.plan?.daysOfWeek, EVERY_DAY),
      'turn1 initial days: Python weekdays, Workout every day (per-skill "daily")',
      { python: t1Python?.plan?.daysOfWeek, workout: t1Workout?.plan?.daysOfWeek },
    );
    check(
      t1Python?.plan?.preferredTime === '19:30' && t1Workout?.plan?.preferredTime === '19:30',
      'turn1 initial times default to 19:30',
      { python: t1Python?.plan?.preferredTime, workout: t1Workout?.plan?.preferredTime },
    );

    const u2 = 'I need about 60 minutes for Python and then around 20 to 30 minutes for workout.';
    const turn2 = await chatTurn({
      admin,
      messages: [
        { role: 'user', content: u1 },
        { role: 'assistant', content: turn1.reply },
        { role: 'user', content: u2 },
      ],
      prior: turn1.proposal,
    });
    printProposal('turn2', turn2.proposal);
    const names2 = turn2.proposal.skills.map((skill) => skill.name);
    check(
      names2.includes('Python on LeetCode') && names2.includes('Workout'),
      'turn2 keeps clean titles cumulative',
      names2,
    );
    const t2Python = findSkill(turn2.proposal, 'Python on LeetCode');
    const t2Workout = findSkill(turn2.proposal, 'Workout');
    check(t2Python?.plan?.minutesTarget === 60, 'turn2 Python minutes is 60', t2Python?.plan);
    check(t2Workout?.plan?.minutesTarget === 25, 'turn2 Workout range 20-30 -> 25', t2Workout?.plan);

    const u3 = 'Python at 6:30 on weekdays and workouts from 7:30 every day.';
    const turn3 = await chatTurn({
      admin,
      messages: [
        { role: 'user', content: u1 },
        { role: 'assistant', content: turn1.reply },
        { role: 'user', content: u2 },
        { role: 'assistant', content: turn2.reply },
        { role: 'user', content: u3 },
      ],
      prior: turn2.proposal,
    });
    printProposal('turn3', turn3.proposal);
    const names3 = turn3.proposal.skills.map((skill) => skill.name);
    check(
      names3.includes('Python on LeetCode') && names3.includes('Workout'),
      'turn3 keeps titles "Python on LeetCode" and "Workout"',
      names3,
    );
    const t3Python = findSkill(turn3.proposal, 'Python on LeetCode');
    const t3Workout = findSkill(turn3.proposal, 'Workout');
    check(
      sameDays(t3Python?.plan?.daysOfWeek, WEEKDAYS) &&
        t3Python?.plan?.preferredTime === '18:30' &&
        t3Python?.plan?.minutesTarget === 60,
      'turn3 Python Mon-Fri 18:30 60 (6:30 ambiguous => pm)',
      t3Python?.plan,
    );
    check(
      sameDays(t3Workout?.plan?.daysOfWeek, EVERY_DAY) &&
        t3Workout?.plan?.preferredTime === '19:30' &&
        t3Workout?.plan?.minutesTarget === 25,
      'turn3 Workout every day 19:30 25 (from 7:30 => pm)',
      t3Workout?.plan,
    );

    /* ---------- Single-turn variant ---------- */
    console.log('--- single-turn variant ---');
    const singleText = 'Python on weekdays at 6:30 for 60 min, Workout every day at 7:30 for 25 min';
    const single = await chatTurn({
      admin,
      messages: [{ role: 'user', content: singleText }],
      prior: null,
    });
    printProposal('single', single.proposal);
    const singleNames = single.proposal.skills.map((skill) => skill.name);
    check(
      singleNames.includes('Python') && singleNames.includes('Workout'),
      'single turn cleans "Python on weekdays" -> "Python" and "Workout"',
      singleNames,
    );
    const sPython = findSkill(single.proposal, 'Python');
    const sWorkout = findSkill(single.proposal, 'Workout');
    check(
      sameDays(sPython?.plan?.daysOfWeek, WEEKDAYS) &&
        sPython?.plan?.preferredTime === '18:30' &&
        sPython?.plan?.minutesTarget === 60,
      'single turn Python weekdays 18:30 60',
      sPython?.plan,
    );
    check(
      sameDays(sWorkout?.plan?.daysOfWeek, EVERY_DAY) &&
        sWorkout?.plan?.preferredTime === '19:30' &&
        sWorkout?.plan?.minutesTarget === 25,
      'single turn Workout every day 19:30 25',
      sWorkout?.plan,
    );
    check(
      single.proposal.plan.minutesTarget === sPython?.plan?.minutesTarget &&
        sameDays(single.proposal.plan.daysOfWeek, sPython?.plan?.daysOfWeek ?? []) &&
        single.proposal.plan.preferredTime === sPython?.plan?.preferredTime,
      'single turn top-level plan matches first skill plan',
      { top: single.proposal.plan, first: sPython?.plan },
    );
  } finally {
    await cleanupUsage(admin, startedIso);
  }

  if (failures > 0) {
    console.log(`RESULT FAIL (${failures} assertion${failures === 1 ? '' : 's'})`);
    throw new Error(`${failures} onboarding plan assertion(s) failed`);
  }
  console.log('RESULT PASS');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
