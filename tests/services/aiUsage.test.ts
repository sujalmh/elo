import { describe, expect, it } from 'vitest';
import {
  formatAiUsageReport,
  summarizeAiUsage,
  type AiUsageRow,
} from '@/lib/services/aiUsage';

const NOW = new Date('2026-12-29T12:00:00.000Z');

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
  it('filters by days window and aggregates totals, routes, models, days and top errors', () => {
    const summary = summarizeAiUsage(ROWS, { days: 7, now: NOW });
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
    expect(summary.byDay.map((d) => d.date)).toEqual(['2026-12-28', '2026-12-29']);
    expect(summary.byDay[1]).toMatchObject({ date: '2026-12-29', requests: 3, errors: 1 });
    expect(summary.topErrors).toEqual([{ code: 'http_503', count: 1 }]);
  });

  it('derives structured-chat repair/schema telemetry and cache hits from meta', () => {
    const summary = summarizeAiUsage(ROWS, { days: 7, now: NOW });
    expect(summary.telemetry).toEqual({
      chatAttempts: 2,
      repairs: 1,
      repairRate: 0.5,
      schemaValid: 1,
      schemaInvalid: 1,
      cacheHits: 1,
    });
  });

  it('clamps days to 1..90 and returns empty aggregates for no rows', () => {
    expect(summarizeAiUsage([], { days: 0, now: NOW }).days).toBe(1);
    expect(summarizeAiUsage([], { days: 999, now: NOW }).days).toBe(90);
    const empty = summarizeAiUsage([], { days: 7, now: NOW });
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
    expect(empty.topErrors).toEqual([]);
    expect(formatAiUsageReport(empty)).toContain('requests=0');
  });

  it('formats a readable report without leaking row content', () => {
    const text = formatAiUsageReport(summarizeAiUsage(ROWS, { days: 7, now: NOW }));
    expect(text).toContain('requests=4 ok=3 errors=1');
    expect(text).toContain('cost=INR 0.1100');
    expect(text).toContain('repairs=1 (50.0%)');
    expect(text).toContain('ollie.chat.coach');
    expect(text).toContain('http_503: 1');
  });
});
