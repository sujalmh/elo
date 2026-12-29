import { describe, expect, it } from 'vitest';
import { resetEnvCache } from '@/lib/env';
import {
  AI_USAGE_ALERT_THRESHOLDS,
  AI_USAGE_DAILY_BUDGET_FRACTION_THRESHOLD,
  AI_USAGE_ERROR_RATE_THRESHOLD,
  AI_USAGE_INVALID_JSON_RATE_THRESHOLD,
  AI_USAGE_REPAIR_RATE_THRESHOLD,
  formatAiUsageReport,
  summarizeAiUsage,
  type AiUsageRow,
} from '@/lib/services/aiUsage';

const NOW = new Date('2026-12-29T12:00:00.000Z');
const SETTINGS = {
  dailyAiBudgetInr: 100,
  aiUserDailyBudgetInr: 25,
  aiUserDailyRequestLimit: 120,
};

const ROWS: AiUsageRow[] = [
  {
    created_at: '2026-12-29T10:00:00.000Z',
    route: 'ollie.chat.coach',
    model: 'deepseekv4.1-flash-1214',
    status: 'ok',
    estimated_cost_inr: 0.02,
    input_tokens: 1000,
    output_tokens: 200,
    latency_ms: 1200,
    meta: { attempt: 1, repair: false, schema_valid: true, model_role: 'structured' },
  },
  {
    created_at: '2026-12-29T10:01:00.000Z',
    route: 'ollie.chat.coach',
    model: 'deepseekv4.1-flash-1214',
    status: 'ok',
    estimated_cost_inr: 0.03,
    input_tokens: 500,
    output_tokens: 100,
    latency_ms: 1800,
    meta: { attempt: 2, repair: true, schema_valid: false, model_role: 'structured' },
  },
  {
    created_at: '2026-12-29T10:02:00.000Z',
    route: 'voice.transcribe',
    model: 'saaras:v4',
    status: 'error',
    error_code: 'http_503',
    estimated_cost_inr: '0.05',
    audio_seconds: '12.5',
    latency_ms: 800,
    meta: { attempt: 1, model_role: 'stt' },
  },
  {
    created_at: '2026-12-28T09:00:00.000Z',
    route: 'ollie.brief',
    model: 'bulbul:v4-flash',
    status: 'ok',
    estimated_cost_inr: 0.01,
    chars: 200,
    meta: { cache: 'hit' },
  },
  {
    // Outside the 7-day window.
    created_at: '2026-12-01T09:00:00.000Z',
    route: 'old.route',
    model: 'old-model',
    status: 'error',
    error_code: 'old_error',
    estimated_cost_inr: 99,
  },
  {
    // Future / invalid row ignored.
    created_at: '2026-12-30T09:00:00.000Z',
    route: 'future.route',
    status: 'ok',
    estimated_cost_inr: 50,
  },
];

describe('summarizeAiUsage', () => {
  it('filters by days window and aggregates totals, routes, models, users, days and top errors', () => {
    const summary = summarizeAiUsage(ROWS, { days: 7, now: NOW, settings: SETTINGS });
    expect(summary.days).toBe(7);
    expect(summary.since).toBe('2026-12-22T12:00:00.000Z');
    expect(summary.until).toBe('2026-12-29T12:00:00.000Z');
    expect(summary.totals).toEqual({
      requests: 4,
      ok: 3,
      errors: 1,
      errorRate: 0.25,
      costInr: 0.11,
      inputTokens: 1500,
      outputTokens: 300,
      chars: 200,
      audioSeconds: 12.5,
      avgLatencyMs: 1267,
    });
    expect(summary.byRoute.map((r) => r.key)).toEqual([
      'ollie.chat.coach',
      'voice.transcribe',
      'ollie.brief',
    ]);
    expect(summary.byRoute.find((r) => r.key === 'ollie.chat.coach')).toMatchObject({
      requests: 2,
      errors: 0,
      costInr: 0.05,
      avgLatencyMs: 1500,
    });
    expect(summary.byModel.map((m) => m.key)).toContain('saaras:v4');
    expect(summary.byUser).toEqual([
      expect.objectContaining({ key: 'anonymous', requests: 4, errors: 1, costInr: 0.11 }),
    ]);
    expect(summary.byDay.map((d) => d.date)).toEqual(['2026-12-28', '2026-12-29']);
    expect(summary.byDay[1]).toMatchObject({ date: '2026-12-29', requests: 3, errors: 1 });
    expect(summary.topErrors).toEqual([{ code: 'http_503', count: 1 }]);
    // Today's IST Proof Day starts 2026-12-28T22:30Z; only 0.02 + 0.03 + 0.05 count.
    expect(summary.budget).toEqual({
      dailyBudgetInr: 100,
      todaySpendInr: 0.1,
      todayFraction: 0.001,
      userDailyBudgetInr: 25,
      userDailyRequestLimit: 120,
    });
  });

  it('derives structured-chat repair/schema telemetry, cache hits and retired-model telemetry', () => {
    const summary = summarizeAiUsage(ROWS, { days: 7, now: NOW, settings: SETTINGS });
    expect(summary.telemetry).toEqual({
      chatAttempts: 2,
      repairs: 1,
      repairRate: 0.5,
      schemaValid: 1,
      schemaInvalid: 1,
      cacheHits: 1,
      retiredModelHits: 0,
      retiredModelRate: 0,
    });

    const withRetired = summarizeAiUsage(
      [
        ...ROWS,
        {
          created_at: '2026-12-29T10:03:00.000Z',
          user_id: 'u-old',
          route: 'old.route',
          model: 'sarvam-105b',
          status: 'ok',
          estimated_cost_inr: 0.01,
        },
      ],
      { days: 7, now: NOW, settings: SETTINGS },
    );
    expect(withRetired.telemetry.retiredModelHits).toBe(1);
    expect(withRetired.telemetry.retiredModelRate).toBe(0.2); // 1 / 5 requests
    expect(withRetired.alerts.map((a) => a.code)).toContain('retired_105b_hits');
  });

  it('aggregates byUser over user_id (or anonymous), sorts by cost then requests, and caps at top 20', () => {
    const rows: AiUsageRow[] = [
      {
        created_at: '2026-12-29T10:00:00.000Z',
        user_id: 'u-high',
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 6,
      },
      {
        created_at: '2026-12-29T10:01:00.000Z',
        user_id: 'u-high',
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 4,
      },
      {
        created_at: '2026-12-29T10:02:00.000Z',
        user_id: 'u-mid',
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 4,
      },
      {
        created_at: '2026-12-29T10:03:00.000Z',
        user_id: null,
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 3,
      },
      {
        created_at: '2026-12-29T10:04:00.000Z',
        user_id: 'u-tie-one',
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 2,
      },
      {
        created_at: '2026-12-29T10:05:00.000Z',
        user_id: 'u-tie-two',
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 1,
      },
      {
        created_at: '2026-12-29T10:06:00.000Z',
        user_id: 'u-tie-two',
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 1,
      },
      ...Array.from({ length: 20 }, (_, i) => ({
        created_at: '2026-12-29T10:07:00.000Z',
        user_id: `u-fill-${String(i).padStart(2, '0')}`,
        model: 'deepseekv4.1-flash-1214',
        status: 'ok' as const,
        estimated_cost_inr: 0.1,
      })),
    ];
    const summary = summarizeAiUsage(rows, { days: 7, now: NOW, settings: SETTINGS });
    expect(summary.byUser).toHaveLength(20);
    expect(summary.byUser.slice(0, 6).map((u) => u.key)).toEqual([
      'u-high',
      'u-mid',
      'anonymous',
      'u-tie-two',
      'u-tie-one',
      'u-fill-00',
    ]);
    expect(summary.byUser[0]).toMatchObject({ key: 'u-high', requests: 2, costInr: 10 });
    expect(summary.byUser[3]).toMatchObject({ key: 'u-tie-two', requests: 2, costInr: 2 });
    expect(summary.byUser[4]).toMatchObject({ key: 'u-tie-one', requests: 1, costInr: 2 });
  });

  it('computes alerts for invalid JSON, repairs, errors, retired 105B hits and daily budget', () => {
    expect(AI_USAGE_ALERT_THRESHOLDS).toEqual({
      invalidJsonRate: AI_USAGE_INVALID_JSON_RATE_THRESHOLD,
      repairRate: AI_USAGE_REPAIR_RATE_THRESHOLD,
      errorRate: AI_USAGE_ERROR_RATE_THRESHOLD,
      dailyBudgetFraction: AI_USAGE_DAILY_BUDGET_FRACTION_THRESHOLD,
    });
    const rows: AiUsageRow[] = [
      {
        created_at: '2026-12-29T10:00:00.000Z',
        user_id: 'u1',
        model: 'deepseekv4.1-flash-1214',
        status: 'error',
        estimated_cost_inr: 3,
        meta: { attempt: 1, repair: true, schema_valid: false, model_role: 'structured' },
      },
      {
        created_at: '2026-12-29T10:01:00.000Z',
        user_id: 'u2',
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 3,
        meta: { attempt: 1, repair: false, schema_valid: false, model_role: 'structured' },
      },
      {
        created_at: '2026-12-29T10:02:00.000Z',
        user_id: 'u1',
        model: 'sarvam-105b',
        status: 'ok',
        estimated_cost_inr: 2,
      },
    ];
    const summary = summarizeAiUsage(rows, {
      days: 7,
      now: NOW,
      settings: { dailyAiBudgetInr: 10, aiUserDailyBudgetInr: 25, aiUserDailyRequestLimit: 120 },
    });
    expect(summary.budget).toMatchObject({ dailyBudgetInr: 10, todaySpendInr: 8, todayFraction: 0.8 });
    expect(summary.alerts.map((a) => a.code)).toEqual([
      'invalid_json_rate',
      'repair_rate',
      'ai_error_rate',
      'retired_105b_hits',
      'daily_budget_80pct',
    ]);
    expect(summary.alerts.every((a) => a.message.length > 0)).toBe(true);
  });

  it('does not alert at or below thresholds and keeps invalid/repair alerts off when chatAttempts=0', () => {
    // No structured chat attempts: even rows with schema_valid=false metadata do not create
    // invalid/repair alerts (chatAttempts stays 0) and spend stays below 80%.
    const noChat: AiUsageRow[] = [
      {
        created_at: '2026-12-29T10:00:00.000Z',
        model: 'bulbul:v4-flash',
        status: 'ok',
        estimated_cost_inr: 1,
        meta: { cache: 'miss', schema_valid: false },
      },
    ];
    const noChatSummary = summarizeAiUsage(noChat, { days: 7, now: NOW, settings: SETTINGS });
    expect(noChatSummary.telemetry.chatAttempts).toBe(0);
    expect(noChatSummary.alerts).toEqual([]);

    // Exact boundary values: 1/10 invalid JSON (0.1), 2/10 repairs (0.2), 1/20 errors (0.05),
    // no retired hits, and 79% of budget → no alerts (all comparisons are strict > except 80%).
    const boundaryRows: AiUsageRow[] = [];
    for (let i = 0; i < 10; i++) {
      boundaryRows.push({
        created_at: '2026-12-29T10:00:00.000Z',
        model: 'deepseekv4.1-flash-1214',
        status: i === 0 ? 'error' : 'ok',
        estimated_cost_inr: i === 0 ? 0 : 0.5,
        meta: {
          model_role: 'structured',
          schema_valid: i !== 0,
          repair: i < 2,
        },
      });
    }
    // Add 10 more ok rows so errors are 1/20 = 0.05 and keep total spend below 80% of 100.
    for (let i = 0; i < 10; i++) {
      boundaryRows.push({
        created_at: '2026-12-29T10:01:00.000Z',
        model: 'deepseekv4.1-flash-1214',
        status: 'ok',
        estimated_cost_inr: 3.9, // Total spend 4.5+39 = 43.5 (43.5% of 100)
      });
    }
    const boundary = summarizeAiUsage(boundaryRows, {
      days: 7,
      now: NOW,
      settings: SETTINGS,
    });
    expect(boundary.telemetry.schemaInvalid).toBe(1);
    expect(boundary.telemetry.repairs).toBe(2);
    expect(boundary.totals.errors).toBe(1);
    expect(boundary.budget.todayFraction).toBe(0.435);
    expect(boundary.alerts).toEqual([]);
  });

  it('reads budget/quota settings from getEnv() by default', () => {
    const original = { ...process.env };
    try {
      process.env.DAILY_AI_BUDGET_INR = '12';
      process.env.AI_USER_DAILY_BUDGET_INR = '3';
      process.env.AI_USER_DAILY_REQUEST_LIMIT = '9';
      resetEnvCache();
      const summary = summarizeAiUsage(
        [
          {
            created_at: '2026-12-29T10:00:00.000Z',
            model: 'deepseekv4.1-flash-1214',
            status: 'ok',
            estimated_cost_inr: 1,
          },
        ],
        { days: 7, now: NOW },
      );
      expect(summary.budget).toEqual({
        dailyBudgetInr: 12,
        todaySpendInr: 1,
        todayFraction: 0.0833,
        userDailyBudgetInr: 3,
        userDailyRequestLimit: 9,
      });
    } finally {
      process.env = { ...original };
      resetEnvCache();
    }
  });

  it('clamps days to 1..90 and returns empty aggregates/blocks for no rows', () => {
    expect(summarizeAiUsage([], { days: 0, now: NOW, settings: SETTINGS }).days).toBe(1);
    expect(summarizeAiUsage([], { days: 999, now: NOW, settings: SETTINGS }).days).toBe(90);
    const empty = summarizeAiUsage([], { days: 7, now: NOW, settings: SETTINGS });
    expect(empty.totals).toEqual({
      requests: 0,
      ok: 0,
      errors: 0,
      errorRate: 0,
      costInr: 0,
      inputTokens: 0,
      outputTokens: 0,
      chars: 0,
      audioSeconds: 0,
      avgLatencyMs: null,
    });
    expect(empty.byRoute).toEqual([]);
    expect(empty.byUser).toEqual([]);
    expect(empty.topErrors).toEqual([]);
    expect(empty.alerts).toEqual([]);
    expect(empty.budget).toEqual({
      dailyBudgetInr: 100,
      todaySpendInr: 0,
      todayFraction: 0,
      userDailyBudgetInr: 25,
      userDailyRequestLimit: 120,
    });
    expect(formatAiUsageReport(empty)).toContain('requests=0');
  });

  it('formats a readable report with by-user, telemetry, budget and ALERTS section', () => {
    const text = formatAiUsageReport(summarizeAiUsage(ROWS, { days: 7, now: NOW, settings: SETTINGS }));
    expect(text).toContain('requests=4 ok=3 errors=1');
    expect(text).toContain('cost=INR 0.1100');
    expect(text).toContain('repairs=1 (50.0%)');
    expect(text).toContain('retired105bHits=0 (0.0%)');
    expect(text).toContain('Budget: today=INR 0.1000 / daily=INR 100.0000 (0.1%)');
    expect(text).toContain('By user (top):');
    expect(text).toContain('anonymous: req=4 err=1 cost=INR 0.1100');
    expect(text).toContain('ollie.chat.coach');
    expect(text).toContain('http_503: 1');
    expect(text).toContain('ALERTS (3):');
    expect(text).toContain('[invalid_json_rate]');
    expect(text).toContain('[repair_rate]');
    expect(text).toContain('[ai_error_rate]');
  });
});
