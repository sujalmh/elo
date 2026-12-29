// Pure AI usage summarizer for cost/telemetry dashboards and the admin report endpoint/script.
// No IO, no env, no Supabase imports; safe to unit test.

export interface AiUsageRow {
  created_at?: string | null;
  route?: string | null;
  model?: string | null;
  status?: string | null;
  error_code?: string | null;
  http_status?: number | string | null;
  estimated_cost_inr?: number | string | null;
  input_tokens?: number | string | null;
  output_tokens?: number | string | null;
  chars?: number | string | null;
  audio_seconds?: number | string | null;
  latency_ms?: number | string | null;
  meta?: unknown;
}

export interface AiUsageAggregate {
  requests: number;
  ok: number;
  errors: number;
  /** errors / requests (0..1, 4 decimals). */
  errorRate: number;
  costInr: number;
  inputTokens: number;
  outputTokens: number;
  chars: number;
  audioSeconds: number;
  avgLatencyMs: number | null;
}

export interface AiUsageBreakdown extends AiUsageAggregate {
  key: string;
}

export interface AiUsageDayBreakdown extends AiUsageAggregate {
  date: string;
}

export interface AiUsageTelemetry {
  chatAttempts: number;
  repairs: number;
  repairRate: number;
  schemaValid: number;
  schemaInvalid: number;
  cacheHits: number;
}

export interface AiUsageSummary {
  days: number;
  since: string;
  until: string;
  totals: AiUsageAggregate;
  byRoute: AiUsageBreakdown[];
  byModel: AiUsageBreakdown[];
  byDay: AiUsageDayBreakdown[];
  topErrors: Array<{ code: string; count: number }>;
  telemetry: AiUsageTelemetry;
}

interface MutableAggregate {
  requests: number;
  ok: number;
  errors: number;
  costInr: number;
  inputTokens: number;
  outputTokens: number;
  chars: number;
  audioSeconds: number;
  latencySum: number;
  latencyCount: number;
}

function emptyAggregate(): MutableAggregate {
  return {
    requests: 0,
    ok: 0,
    errors: 0,
    costInr: 0,
    inputTokens: 0,
    outputTokens: 0,
    chars: 0,
    audioSeconds: 0,
    latencySum: 0,
    latencyCount: 0,
  };
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function toNumber(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function addRow(agg: MutableAggregate, row: AiUsageRow): void {
  agg.requests += 1;
  if (row.status === 'ok') agg.ok += 1;
  else agg.errors += 1;
  agg.costInr += Math.max(0, toNumber(row.estimated_cost_inr));
  agg.inputTokens += Math.max(0, toNumber(row.input_tokens));
  agg.outputTokens += Math.max(0, toNumber(row.output_tokens));
  agg.chars += Math.max(0, toNumber(row.chars));
  agg.audioSeconds += Math.max(0, toNumber(row.audio_seconds));
  const latency = toNumber(row.latency_ms);
  if (latency > 0) {
    agg.latencySum += latency;
    agg.latencyCount += 1;
  }
}

function finalizeAggregate(agg: MutableAggregate): AiUsageAggregate {
  return {
    requests: agg.requests,
    ok: agg.ok,
    errors: agg.errors,
    errorRate: agg.requests > 0 ? round(agg.errors / agg.requests, 4) : 0,
    costInr: round(agg.costInr, 4),
    inputTokens: Math.round(agg.inputTokens),
    outputTokens: Math.round(agg.outputTokens),
    chars: Math.round(agg.chars),
    audioSeconds: round(agg.audioSeconds, 3),
    avgLatencyMs: agg.latencyCount > 0 ? Math.round(agg.latencySum / agg.latencyCount) : null,
  };
}

function asMetaRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Summarize `api_usage` rows in the last `days` days (default 7, clamped 1..90).
 * Pure and deterministic: groups by route/model/day, totals cost/tokens/audio/latency,
 * counts top error codes, and derives structured-chat repair/schema-valid telemetry from
 * the small whitelisted `meta` object (never contains transcripts/prompts).
 */
export function summarizeAiUsage(
  rows: readonly AiUsageRow[],
  opts: { days?: number; now?: Date } = {},
): AiUsageSummary {
  const requestedDays = typeof opts.days === 'number' && Number.isFinite(opts.days) ? Math.trunc(opts.days) : 7;
  const days = Math.max(1, Math.min(90, requestedDays));
  const now = opts.now ?? new Date();
  const untilMs = now.getTime();
  const sinceMs = untilMs - days * 86_400_000;
  const totals = emptyAggregate();
  const routes = new Map<string, MutableAggregate>();
  const models = new Map<string, MutableAggregate>();
  const dayAggs = new Map<string, MutableAggregate>();
  const errorCounts = new Map<string, number>();
  const telemetry: AiUsageTelemetry = {
    chatAttempts: 0,
    repairs: 0,
    repairRate: 0,
    schemaValid: 0,
    schemaInvalid: 0,
    cacheHits: 0,
  };

  for (const raw of rows ?? []) {
    if (!raw || typeof raw !== 'object') continue;
    const createdIso = typeof raw.created_at === 'string' ? raw.created_at : '';
    const createdMs = createdIso ? Date.parse(createdIso) : NaN;
    if (!Number.isFinite(createdMs) || createdMs < sinceMs || createdMs > untilMs) continue;

    addRow(totals, raw);
    const routeKey =
      typeof raw.route === 'string' && raw.route.trim() ? raw.route.trim().slice(0, 160) : 'unknown';
    const modelKey =
      typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim().slice(0, 120) : 'unknown';
    let routeAgg = routes.get(routeKey);
    if (!routeAgg) {
      routeAgg = emptyAggregate();
      routes.set(routeKey, routeAgg);
    }
    addRow(routeAgg, raw);
    let modelAgg = models.get(modelKey);
    if (!modelAgg) {
      modelAgg = emptyAggregate();
      models.set(modelKey, modelAgg);
    }
    addRow(modelAgg, raw);

    const dayKey = createdIso.slice(0, 10);
    if (dayKey) {
      let dayAgg = dayAggs.get(dayKey);
      if (!dayAgg) {
        dayAgg = emptyAggregate();
        dayAggs.set(dayKey, dayAgg);
      }
      addRow(dayAgg, raw);
    }

    if (raw.status !== 'ok') {
      const code =
        typeof raw.error_code === 'string' && raw.error_code.trim()
          ? raw.error_code.trim().slice(0, 80)
          : 'unknown_error';
      errorCounts.set(code, (errorCounts.get(code) ?? 0) + 1);
    }

    const meta = asMetaRecord(raw.meta);
    if (meta) {
      const modelRole = typeof meta.model_role === 'string' ? meta.model_role : null;
      if (modelRole === 'structured') {
        telemetry.chatAttempts += 1;
        if (meta.repair === true) telemetry.repairs += 1;
        if (meta.schema_valid === true) telemetry.schemaValid += 1;
        else if (meta.schema_valid === false) telemetry.schemaInvalid += 1;
      }
      if (meta.cache === 'hit' || meta.cached === true) telemetry.cacheHits += 1;
    }
  }

  telemetry.repairRate = telemetry.chatAttempts > 0 ? round(telemetry.repairs / telemetry.chatAttempts, 4) : 0;

  const mapBreakdowns = (map: Map<string, MutableAggregate>): AiUsageBreakdown[] =>
    [...map.entries()]
      .map(([key, agg]) => ({ key, ...finalizeAggregate(agg) }))
      .sort((a, b) => b.costInr - a.costInr || b.requests - a.requests || a.key.localeCompare(b.key));

  return {
    days,
    since: new Date(sinceMs).toISOString(),
    until: new Date(untilMs).toISOString(),
    totals: finalizeAggregate(totals),
    byRoute: mapBreakdowns(routes),
    byModel: mapBreakdowns(models),
    byDay: [...dayAggs.entries()]
      .map(([date, agg]) => ({ date, ...finalizeAggregate(agg) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    topErrors: [...errorCounts.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
      .slice(0, 10),
    telemetry,
  };
}

export function formatAiUsageReport(summary: AiUsageSummary): string {
  const t = summary.totals;
  const lines: string[] = [];
  lines.push(
    `AI usage (${summary.days}d: ${summary.since.slice(0, 10)} → ${summary.until.slice(0, 10)})`,
  );
  lines.push(
    `requests=${t.requests} ok=${t.ok} errors=${t.errors} errorRate=${(t.errorRate * 100).toFixed(1)}% cost=INR ${t.costInr.toFixed(4)} avgLatencyMs=${t.avgLatencyMs ?? 'n/a'}`,
  );
  lines.push(
    `tokens in=${t.inputTokens} out=${t.outputTokens} chars=${t.chars} audioSeconds=${t.audioSeconds}`,
  );
  lines.push(
    `structured chat attempts=${summary.telemetry.chatAttempts} repairs=${summary.telemetry.repairs} (${(summary.telemetry.repairRate * 100).toFixed(1)}%) schemaValid=${summary.telemetry.schemaValid} schemaInvalid=${summary.telemetry.schemaInvalid} cacheHits=${summary.telemetry.cacheHits}`,
  );
  lines.push('By route:');
  for (const route of summary.byRoute) {
    lines.push(
      `  ${route.key}: req=${route.requests} err=${route.errors} cost=INR ${route.costInr.toFixed(4)} avgMs=${route.avgLatencyMs ?? 'n/a'}`,
    );
  }
  lines.push('By model:');
  for (const model of summary.byModel) {
    lines.push(
      `  ${model.key}: req=${model.requests} err=${model.errors} cost=INR ${model.costInr.toFixed(4)}`,
    );
  }
  if (summary.topErrors.length > 0) {
    lines.push('Top errors:');
    for (const err of summary.topErrors) lines.push(`  ${err.code}: ${err.count}`);
  }
  return lines.join('\n');
}
