import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resetEnvCache } from '@/lib/env';
import { dialClaimedJob } from '@/lib/services/activityCallScheduler';
import { processSarvamOutboundWebhook } from '@/lib/services/activityCalls';
import type { CallJobRow } from '@/lib/services/activityCalls';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ACTIVITY_ID = '22222222-2222-4222-8222-222222222222';
const JOB_ID = '33333333-3333-4333-8333-333333333333';

function thenable(terminal: unknown) {
  const chain: any = {
    eq: () => chain,
    is: () => chain,
    select: () => chain,
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
      Promise.resolve(terminal).then(resolve, reject),
  };
  return chain;
}

function fakeAdmin(options: {
  reserve?: unknown[];
  job?: Partial<CallJobRow>;
  contact?: Record<string, unknown> | null;
  activity?: Record<string, unknown> | null;
  participant?: Record<string, unknown> | null;
} = {}) {
  const usageInserts: Array<Record<string, unknown>> = [];
  const jobUpdates: Array<Record<string, unknown>> = [];
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const activity = options.activity === undefined
    ? {
        id: ACTIVITY_ID,
        kind: 'skill',
        owner_user_id: USER_ID,
        crew_id: null,
        skill_id: null,
        title: 'Reading',
        note: null,
        starts_at: '2026-12-26T14:00:00.000Z',
        duration_minutes: 20,
        call_reminder: true,
        call_lead_minutes: 0,
        source: 'scheduled',
        activity_date: '2026-12-26',
        created_by: USER_ID,
        cancelled_at: null,
        created_at: '2026-12-26T00:00:00.000Z',
        updated_at: '2026-12-26T00:00:00.000Z',
      }
    : options.activity;
  const participant = options.participant === undefined
    ? { activity_id: ACTIVITY_ID, user_id: USER_ID, response: null }
    : options.participant;
  const contact = options.contact === undefined
    ? {
        user_id: USER_ID,
        phone_e164: '+919876543210',
        call_consent_at: '2026-12-26T10:00:00.000Z',
        call_consent_version: '2026-12-26',
        call_reminders_enabled: true,
      }
    : options.contact;
  const job: CallJobRow = {
    id: JOB_ID,
    activity_id: ACTIVITY_ID,
    user_id: USER_ID,
    kind: 'initial',
    attempt_no: 1,
    scheduled_for: '2026-12-26T14:00:00.000Z',
    status: 'dialing',
    provider: 'sarvam',
    provider_attempt_id: null,
    provider_interaction_id: null,
    intent: null,
    snooze_minutes: null,
    duration_seconds: null,
    error_code: null,
    started_at: '2026-12-26T13:59:00.000Z',
    completed_at: null,
    created_at: '2026-12-26T13:00:00.000Z',
    updated_at: '2026-12-26T13:59:00.000Z',
    ...options.job,
  };

  const admin = {
    rpc: vi.fn(async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      if (name === 'ai_budget_reserve') {
        return { data: options.reserve ?? [{ allowed: true, hold_id: 'hold-voice', reason: null }], error: null };
      }
      if (name === 'release_ai_budget_hold') return { data: true, error: null };
      return { data: null, error: null };
    }),
    from: vi.fn((table: string) => {
      if (table === 'activities') {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: activity, error: null }) }),
          }),
        };
      }
      if (table === 'activity_participants') {
        return {
          select: () => ({
            eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: participant, error: null }) }) }),
          }),
          update: () => thenable({ error: null }),
        };
      }
      if (table === 'contact_settings') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: contact, error: null }) }) }),
        };
      }
      if (table === 'profiles') {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: 'Riya', ollie_lang: 'en-IN' }, error: null }) }) }),
        };
      }
      if (table === 'api_usage') {
        return {
          insert: vi.fn(async (payload: Record<string, unknown>) => {
            usageInserts.push(payload);
            return { error: null };
          }),
        };
      }
      if (table === 'activity_call_jobs') {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: job, error: null }),
              order: () => ({ limit: async () => ({ data: [], error: null }) }),
            }),
            order: () => ({ limit: async () => ({ data: [job], error: null }) }),
          }),
          update: vi.fn((patch: Record<string, unknown>) => {
            jobUpdates.push(patch);
            return thenable({ error: null });
          }),
        };
      }
      throw new Error(`unexpected table ${table}`);
    }),
  };
  return { admin: admin as unknown as SupabaseClient, usageInserts, jobUpdates, rpcCalls, job };
}

const voiceEnv = {
  apiKey: 'voice-key',
  orgId: 'org-1',
  workspaceId: 'ws-1',
  appId: 'app-1',
  appVersion: 1,
  connectionId: 'conn-1',
  fromNumber: '+919000000000',
  webhookToken: 'wh-token',
  callsEnabled: true,
};

describe('outbound voice accounting + budget gating', () => {
  const original = { ...process.env };

  beforeEach(() => {
    process.env.AI_DISABLED = '0';
    process.env.DAILY_AI_BUDGET_INR = '150';
    process.env.AI_USER_DAILY_BUDGET_INR = '25';
    process.env.AI_USER_DAILY_REQUEST_LIMIT = '120';
    process.env.SARVAM_VOICE_INR_PER_MINUTE = '2';
    resetEnvCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    process.env = { ...original };
    resetEnvCache();
  });

  it('marks the job skipped with the guard error code and never dials when budget/quota denies', async () => {
    vi.stubGlobal('fetch', vi.fn());
    const fake = fakeAdmin({ reserve: [{ allowed: false, hold_id: null, reason: 'user_budget_guard' }] });
    const outcome = await dialClaimedJob(
      fake.admin,
      voiceEnv,
      fake.job,
      'https://elo.example.test',
      new Date('2026-12-26T14:00:00.000Z'),
    );
    expect(outcome).toBe('skipped');
    expect(globalThis.fetch).not.toHaveBeenCalled();
    expect(fake.jobUpdates).toContainEqual(
      expect.objectContaining({ status: 'skipped', error_code: 'user_budget_guard' }),
    );
    expect(fake.usageInserts).toHaveLength(0);
    expect(fake.rpcCalls.some((c) => c.name === 'ai_budget_reserve' && c.args.p_kind === 'voice_call')).toBe(true);
  });

  it('reserves+releases a hold and logs one cost-0 api_usage row for the dial attempt', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ attempt_id: 'attempt-1' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const fake = fakeAdmin();
    const outcome = await dialClaimedJob(
      fake.admin,
      voiceEnv,
      fake.job,
      'https://elo.example.test',
      new Date('2026-12-26T14:00:00.000Z'),
    );
    expect(outcome).toBe('dialed');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fake.usageInserts).toHaveLength(1);
    expect(fake.usageInserts[0]).toMatchObject({
      user_id: USER_ID,
      route: 'POST /api/cron/activity-calls',
      model: 'sarvam-voice-agents',
      estimated_cost_inr: 0,
      status: 'ok',
      request_id: 'attempt-1',
    });
    expect(fake.jobUpdates.some((u) => u.provider_attempt_id === 'attempt-1')).toBe(true);
    expect(fake.rpcCalls.some((c) => c.name === 'release_ai_budget_hold' && c.args.p_hold_id === 'hold-voice')).toBe(true);
  });

  it('webhook completion logs duration + cost using SARVAM_VOICE_INR_PER_MINUTE (0 default)', async () => {
    const fake = fakeAdmin();
    const result = await processSarvamOutboundWebhook(
      fake.admin,
      {
        status: 'connected',
        attempt_id: 'attempt-1',
        duration: 120,
        webhook_config: { metadata: { callJobId: JOB_ID, activityId: ACTIVITY_ID, userId: USER_ID } },
        final_agent_variables: { intent: 'do_now' },
      },
      new Date('2026-12-26T14:05:00.000Z'),
    );
    expect(result).toEqual({ ok: true, processed: true });
    expect(fake.usageInserts).toHaveLength(1);
    expect(fake.usageInserts[0]).toMatchObject({
      user_id: USER_ID,
      route: 'POST /api/webhooks/sarvam/outbound',
      model: 'sarvam-voice-agents',
      audio_seconds: 120,
      estimated_cost_inr: 4,
      status: 'ok',
      error_code: null,
    });
    expect(fake.usageInserts[0]?.meta).toMatchObject({ kind: 'voice_call', voice_status: 'connected' });

    // Default rate when unset/0 keeps cost at 0 while still logging duration.
    process.env.SARVAM_VOICE_INR_PER_MINUTE = '0';
    resetEnvCache();
    const zeroFake = fakeAdmin();
    await processSarvamOutboundWebhook(
      zeroFake.admin,
      {
        status: 'no_answer',
        attempt_id: 'attempt-2',
        duration: 60,
        webhook_config: { metadata: { callJobId: JOB_ID, activityId: ACTIVITY_ID, userId: USER_ID } },
      },
      new Date('2026-12-26T14:06:00.000Z'),
    );
    expect(zeroFake.usageInserts[0]).toMatchObject({ audio_seconds: 60, estimated_cost_inr: 0, status: 'error' });
  });
});
