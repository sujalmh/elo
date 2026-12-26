/**
 * Live helper for the real voice-call reminder test (P0, Sun 27 Dec 08:00–21:30 IST).
 *
 *   bun scripts/call-test.ts                 # readiness check only (no writes, no calls)
 *   bun scripts/call-test.ts --apply         # create a call-reminder activity, trigger the local cron,
 *                                            # then poll every 15s (triggering cron each minute) until the
 *                                            # participant responds and all jobs settle; cleans up after
 *                                            # (pass --keep to leave the activity for UI inspection)
 *
 * Options: --email <address> (default owner account)  --skill <name> (default first active skill)
 *          --minutes <n> (default 20)  --keep  --base <url> (default http://localhost:3000)
 *
 * Preconditions for --apply (checked, never bypassed):
 *   - inside the 08:00–21:30 IST calling window
 *   - .env.local has NEXT_PUBLIC_APP_URL = a public https origin (webhook target; prod works because
 *     CALL_WEBHOOK_TOKEN matches prod — verified 26 Dec) and SARVAM_VOICE_CALLS_ENABLED=1
 *   - the local dev server is running (it gets restarted after editing .env.local)
 *   - the user has a consented, callable phone in Settings
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '../lib/supabase/admin';
import { getActiveMembership } from '../lib/authz';
import { createActivity, listActivities } from '../lib/services/activities';
import { getContactRow, isContactCallable } from '../lib/services/contact';
import { isWithinCallWindow } from '../lib/domain/activityCalls';

const DEFAULT_EMAIL = '2022becs166@mite.ac.in';
const DEFAULT_BASE = 'http://localhost:3000';

interface Args {
  apply: boolean;
  keep: boolean;
  email: string;
  skill: string | null;
  minutes: number;
  base: string;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { apply: false, keep: false, email: DEFAULT_EMAIL, skill: null, minutes: 20, base: DEFAULT_BASE };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--apply') args.apply = true;
    else if (token === '--keep') args.keep = true;
    else if (token === '--email') args.email = argv[++i] ?? args.email;
    else if (token === '--skill') args.skill = argv[++i] ?? null;
    else if (token === '--minutes') args.minutes = Math.max(2, Number(argv[++i]) || 20);
    else if (token === '--base') args.base = (argv[++i] ?? DEFAULT_BASE).replace(/\/+$/, '');
  }
  return args;
}

function maskPhone(phone: string): string {
  return `••••${phone.slice(-4)}`;
}

function istClock(date: Date): string {
  const shifted = new Date(date.getTime() + 330 * 60_000);
  return `${shifted.toISOString().slice(11, 19)} IST`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function findUser(email: string) {
  const admin = createAdminClient();
  for (let page = 1; ; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listUsers failed: ${error.message}`);
    const hit = data.users.find((u) => (u.email ?? '').toLowerCase() === email.toLowerCase());
    if (hit) return hit;
    if (data.users.length < 200) return null;
  }
}

async function triggerCron(base: string, secret: string): Promise<{ status: number; body: any }> {
  const response = await fetch(`${base}/api/cron/activity-calls`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
    body: '{}',
    signal: AbortSignal.timeout(70_000),
  });
  const text = await response.text();
  let body: any = text.slice(0, 300);
  try {
    body = JSON.parse(text);
  } catch {
    // keep text preview
  }
  return { status: response.status, body };
}

async function readState(activityId: string, userId: string) {
  const admin = createAdminClient();
  const { data: jobsData, error: jobsError } = await admin
    .from('activity_call_jobs')
    .select('id, kind, attempt_no, status, scheduled_for, error_code, intent, snooze_minutes')
    .eq('activity_id', activityId)
    .eq('user_id', userId)
    .order('created_at', { ascending: true });
  if (jobsError) throw new Error(`jobs read failed: ${jobsError.message}`);
  const { data: participant, error: partError } = await admin
    .from('activity_participants')
    .select('response, responded_via, snooze_minutes')
    .eq('activity_id', activityId)
    .eq('user_id', userId)
    .maybeSingle();
  if (partError) throw new Error(`participant read failed: ${partError.message}`);
  return {
    jobs: (jobsData ?? []) as Array<{
      id: string;
      kind: string;
      attempt_no: number;
      status: string;
      scheduled_for: string;
      error_code: string | null;
      intent: string | null;
      snooze_minutes: number | null;
    }>,
    participant: (participant ?? null) as { response: string | null; responded_via: string | null; snooze_minutes: number | null } | null,
  };
}

function describeState(state: Awaited<ReturnType<typeof readState>>): string {
  const jobs = state.jobs
    .map(
      (j) =>
        `${j.kind}#${j.attempt_no}=${j.status}${j.error_code ? `(${j.error_code})` : ''}${j.intent ? ` intent=${j.intent}` : ''}${j.snooze_minutes ? ` snooze=${j.snooze_minutes}m` : ''}`,
    )
    .join(', ');
  return `participant=${state.participant?.response ?? 'pending'}${state.participant?.responded_via ? ` via=${state.participant.responded_via}` : ''} · jobs=[${jobs || 'none'}]`;
}

/** The same read model GET /api/activities (and the Today / Crew cards) show for this activity. */
async function readCardState(admin: SupabaseClient, userId: string, activityId: string): Promise<string> {
  const membership = await getActiveMembership(userId, admin);
  const { activities } = await listActivities(userId, membership, {}, admin);
  const card = activities.find((activity) => activity.id === activityId);
  if (!card) return 'card=missing';
  const call = card.call;
  return `card: response=${card.myStatus ?? 'pending'}${card.myRespondedVia ? ` via=${card.myRespondedVia}` : ''} · call{enabled=${call.enabled}, state=${call.state}${call.isCallback ? ', isCallback=true' : ''}${call.scheduledAt ? `, scheduledAt=${call.scheduledAt}` : ''}, callbacksUsed=${call.callbacksUsed}${call.reason ? `, reason=${call.reason}` : ''}}`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const now = new Date();
  const admin = createAdminClient();
  const problems: string[] = [];

  if (!isWithinCallWindow(now)) problems.push(`outside the 08:00–21:30 IST calling window (now ${istClock(now)})`);
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? '').replace(/\/+$/, '');
  if (!/^https:\/\//i.test(appUrl) || /localhost|127\.0\.0\.1/i.test(appUrl)) {
    problems.push('NEXT_PUBLIC_APP_URL must be a public https origin (e.g. https://elo-lyart-ten.vercel.app)');
  }
  if (process.env.SARVAM_VOICE_CALLS_ENABLED !== '1') {
    problems.push('SARVAM_VOICE_CALLS_ENABLED is not 1 in the script env (.env.local)');
  }
  if (!process.env.CRON_SECRET) problems.push('CRON_SECRET is missing from .env.local');
  const user = await findUser(args.email);
  if (!user) problems.push(`user ${args.email} not found`);
  const contact = user ? await getContactRow(user.id, admin) : null;
  if (user && (!isContactCallable(contact) || !contact?.phone_e164)) {
    problems.push('user has no consented, callable phone in Settings');
  }

  console.log('Call reminder test readiness');
  console.log('  time:            ', istClock(now), '· window ok:', isWithinCallWindow(now));
  console.log('  NEXT_PUBLIC_APP_URL:', appUrl || '(unset)');
  console.log('  SARVAM_VOICE_CALLS_ENABLED:', process.env.SARVAM_VOICE_CALLS_ENABLED ?? '(unset)');
  console.log('  user:            ', args.email, user ? `(${user.id.slice(0, 8)}…)` : '(missing)');
  console.log(
    '  phone:           ',
    contact?.phone_e164 ? `${maskPhone(contact.phone_e164)} · consent=${contact.call_consent_at ? 'yes' : 'no'} · enabled=${contact.call_reminders_enabled}` : '(none)',
  );

  if (problems.length > 0) {
    console.log('\nNot ready:');
    for (const p of problems) console.log('  ✗', p);
    if (args.apply) process.exit(1);
    console.log('\nReadiness check only — pass --apply inside the window to run the live test.');
    return;
  }
  if (!user) {
    process.exit(1);
  }

  // Pick the skill for the test activity.
  const { data: skillsData, error: skillsError } = await admin
    .from('skills')
    .select('id, name, active')
    .eq('user_id', user.id)
    .eq('active', true);
  if (skillsError) throw new Error(`skills read failed: ${skillsError.message}`);
  const skills = (skillsData ?? []) as Array<{ id: string; name: string }>;
  const skill = args.skill ? skills.find((s) => s.name.toLowerCase() === args.skill!.toLowerCase()) : skills[0];
  if (!skill) {
    console.log('\nNot ready: no matching active skill for the test activity.');
    if (args.apply) process.exit(1);
    return;
  }
  console.log('  skill:           ', skill.name);

  if (!args.apply) {
    console.log('\nReadiness check only — pass --apply inside the window to run the live test.');
    return;
  }

  // Confirm the local dev server is up and sees calls enabled before creating the activity.
  const probe = await triggerCron(args.base, process.env.CRON_SECRET as string);
  if (probe.status !== 200 || probe.body?.callsEnabled !== true) {
    console.log('\nLocal cron trigger failed or calls are disabled on the dev server:', probe.status, probe.body);
    console.log('Set NEXT_PUBLIC_APP_URL + SARVAM_VOICE_CALLS_ENABLED=1 in .env.local, restart `bun run dev`, then retry.');
    process.exit(1);
  }

  const created = await createActivity(
    user.id,
    {
      kind: 'skill',
      skillId: skill.id,
      title: `${skill.name} call test`.slice(0, 60),
      startsAt: new Date().toISOString(),
      callReminder: true,
      callLeadMinutes: 0,
    },
    null,
    admin,
  );
  const activityId = created.activity.id;
  console.log(`\nCreated activity ${activityId} (${created.activity.title}). Phone ${maskPhone(contact!.phone_e164!)} should ring shortly.`);
  console.log('Answer and say "do it later" when it rings — the script will keep ticking the cron every 60s and watch for the snooze callback.');
  console.log('Press Ctrl+C to stop early.\n');

  const deadline = Date.now() + args.minutes * 60_000;
  let lastDescription = '';
  let lastCardDescription = '';
  let lastTick = 0;
  try {
    while (Date.now() < deadline) {
      if (Date.now() - lastTick >= 60_000 || lastTick === 0) {
        const result = await triggerCron(args.base, process.env.CRON_SECRET as string);
        lastTick = Date.now();
        if (result.status !== 200) {
          console.log(`cron -> ${result.status}`, result.body);
        } else if (result.body?.dialed > 0 || result.body?.failures > 0) {
          console.log(
            `cron -> dialed=${result.body.dialed} failures=${result.body.failures} skipped=${result.body.skipped} scheduled=${result.body.scheduled}`,
          );
        }
      }
      const state = await readState(activityId, user.id);
      const description = describeState(state);
      if (description !== lastDescription) {
        console.log(`[${istClock(new Date())}] ${description}`);
        lastDescription = description;
      }
      const cardDescription = await readCardState(admin, user.id, activityId);
      if (cardDescription !== lastCardDescription) {
        console.log(`[${istClock(new Date())}] ${cardDescription}`);
        lastCardDescription = cardDescription;
      }
      const active = state.jobs.some((j) => j.status === 'scheduled' || j.status === 'dialing');
      // Stop once the user responded or the first call already ended (no_answer / busy / failed / skipped).
      if (!active && (state.participant?.response || state.jobs.length > 0)) break;
      await sleep(15_000);
    }
    const finalState = await readState(activityId, user.id);
    console.log('\nFinal:', describeState(finalState));
    console.log('Final:', await readCardState(admin, user.id, activityId));
  } finally {
    if (args.keep) {
      console.log(`Kept activity ${activityId}`);
    } else {
      const { error: deleteError } = await admin.from('activities').delete().eq('id', activityId);
      console.log(deleteError ? `Cleanup failed for ${activityId}: ${deleteError.message}` : `Cleaned up activity ${activityId}`);
    }
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
