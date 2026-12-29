// AI usage summarizer for cost/telemetry dashboards and the admin report endpoint/script.
// No Supabase/IO imports; budget context comes from getEnv() unless overridden for tests.

import { getEnv } from '@/lib/env';
import { proofDateFor, proofDayStartAt } from '@/lib/scoring/calendar';

export const AI_USAGE_INVALID_JSON_RATE_THRESHOLD = 0.1;
export const AI_USAGE_REPAIR_RATE_THRESHOLD = 0.2;
export const AI_USAGE_ERROR_RATE_THRESHOLD = 0.05;
export const AI_USAGE_DAILY_BUDGET_FRACTION_THRESHOLD = 0.8;
export const AI_USAGE_ALERT_THRESHOLDS = {
  invalidJsonRate: AI_USAGE_INVALID_JSON_RATE_THRESHOLD,
  repairRate: AI_USAGE_REPAIR_RATE_THRESHOLD,
  errorRate: AI_USAGE_ERROR_RATE_THRESHOLD,
  dailyBudgetFraction: AI_USAGE_DAILY_BUDGET_FRACTION_THRESHOLD,
} as const;

export interface AiUsageRow {
  created_at?: string | null;
  user_id?: string | null;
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
  retiredModelHits: number;
  /** retiredModelHits / totals.requests (0..1, 4 decimals). */
  retiredModelRate: number;
}

export interface AiUsageBudget {
  dailyBudgetInr: number;
  /** Sum of estimated_cost_inr for today's IST Proof Day window. */
  todaySpendInr: number;
  /** todaySpendInr / dailyBudgetInr (0..1, 4 decimals; 1 if no budget and spend > 0). */
  todayFraction: number;
  userDailyBudgetInr: number;
  userDailyRequestLimit: number;
}

export interface AiUsageAlert {
  code: string;
  message: string;
}

export interface AiUsageSummary {
  days: number;
  since: string;
  until: string;
  totals: AiUsageAggregate;
  byRoute: AiUsageBreakdown[];
  byModel: AiUsageBreakdown[];
  /** Top 20 users in the window, sorted by cost desc then requests desc. */
  byUser: AiUsageBreakdown[];
  byDay: AiUsageDayBreakdown[];
  topErrors: Array<{ code: string; count: number }>;
  telemetry: AiUsageTelemetry;
  budget: AiUsageBudget;
  alerts: AiUsageAlert[];
}

export interface AiUsageBudgetSettings {
  dailyAiBudgetInr: number;
  aiUserDailyBudgetInr: number;
  aiUserDailyRequestLimit: number;
}

export interface AiUsageSummaryOptions {
  days?: number;
  now?: Date;
  /** Test seam; defaults to `getEnv()` budget/quota values. */
  settings?: AiUsageBudgetSettings;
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

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

/**
 * Summarize `api_usage` rows in the last `days` days (default 7, clamped 1..90).
 * Groups by route/model/day/user (top 20), totals cost/tokens/audio/latency, derives
 * structured-chat repair/schema-valid/retired-105B telemetry from whitelisted `meta`, loads
 * budget context from `getEnv()` (overridable for tests), and computes alert thresholds.
 */
export function summarizeAiUsage(
  rows: readonly AiUsageRow[],
  opts: AiUsageSummaryOptions = {},
): AiUsageSummary {
  const requestedDays = typeof opts.days === 'number' && Number.isFinite(opts.days) ? Math.trunc(opts.days) : 7;
  const days = Math.max(1, Math.min(90, requestedDays));
  const now = opts.now ?? new Date();
  const untilMs = now.getTime();
  const sinceMs = untilMs - days * 86_400_000;
  const todayStartMs = proofDayStartAt(proofDateFor(now)).getTime();
  const settings = opts.settings ?? getEnv();

  const totals = emptyAggregate();
  const routes = new Map<string, MutableAggregate>();
  const models = new Map<string, MutableAggregate>();
  const users = new Map<string, MutableAggregate>();
  const dayAggs = new Map<string, MutableAggregate>();
  const errorCounts = new Map<string, number>();
  let todaySpend = 0;
  const telemetry: AiUsageTelemetry = {
    chatAttempts: 0,
    repairs: 0,
    repairRate: 0,
    schemaValid: 0,
    schemaInvalid: 0,
    cacheHits: 0,
    retiredModelHits: 0,
    retiredModelRate: 0,
  };

  for (const raw of rows ?? []) {
    if (!raw || typeof raw !== 'object') continue;
    const createdIso = typeof raw.created_at === 'string' ? raw.created_at : '';
    const createdMs = createdIso ? Date.parse(createdIso) : NaN;
    if (!Number.isFinite(createdMs) || createdMs < sinceMs || createdMs > untilMs) continue;

    const rowCost = Math.max(0, toNumber(raw.estimated_cost_inr));
    addRow(totals, raw);
    if (createdMs >= todayStartMs) todaySpend += rowCost;

    const routeKey =
      typeof raw.route === 'string' && raw.route.trim() ? raw.route.trim().slice(0, 160) : 'unknown';
    const modelKey =
      typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim().slice(0, 120) : 'unknown';
    const userKey =
      typeof raw.user_id === 'string' && raw.user_id.trim() ? raw.user_id.trim().slice(0, 80) : 'anonymous';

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
    let userAgg = users.get(userKey);
    if (!userAgg) {
      userAgg = emptyAggregate();
      users.set(userKey, userAgg);
    }
    addRow(userAgg, raw);

    const dayKey = createdIso.slice(0, 10);
    if (dayKey) {
      let dayAgg = dayAggs.get(dayKey);
      if (!dayAgg) {
        dayAgg = emptyAggregate();
        dayAggs.set(dayKey, dayAgg);
      }
      addRow(dayAgg, raw);
    }

    if (typeof raw.model === 'string' && raw.model.trim().toLowerCase() === 'sarvam-105b') {
      telemetry.retiredModelHits += 1;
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
  telemetry.retiredModelRate =
    totals.requests > 0 ? round(telemetry.retiredModelHits / totals.requests, 4) : 0;

  const totalsFinal = finalizeAggregate(totals);
  const dailyBudgetInr =
    typeof settings.dailyAiBudgetInr === 'number' && Number.isFinite(settings.dailyAiBudgetInr)
      ? Math.max(0, settings.dailyAiBudgetInr)
      : 0;
  const todaySpendInr = round(Math.max(0, todaySpend), 4);
  const todayFraction =
    dailyBudgetInr > 0
      ? round(todaySpendInr / dailyBudgetInr, 4)
      : todaySpendInr > 0
        ? 1
        : 0;
  const budget: AiUsageBudget = {
    dailyBudgetInr,
    todaySpendInr,
    todayFraction,
    userDailyBudgetInr:
      typeof settings.aiUserDailyBudgetInr === 'number' && Number.isFinite(settings.aiUserDailyBudgetInr)
        ? Math.max(0, settings.aiUserDailyBudgetInr)
        : 0,
    userDailyRequestLimit:
      typeof settings.aiUserDailyRequestLimit === 'number' && Number.isFinite(settings.aiUserDailyRequestLimit)
        ? Math.max(0, Math.trunc(settings.aiUserDailyRequestLimit))
        : 0,
  };

  const alerts: AiUsageAlert[] = [];
  if (telemetry.chatAttempts > 0) {
    const invalidJsonRate = telemetry.schemaInvalid / telemetry.chatAttempts;
    if (invalidJsonRate > AI_USAGE_INVALID_JSON_RATE_THRESHOLD) {
      alerts.push({
        code: 'invalid_json_rate',
        message: `Structured chat invalid JSON rate ${pct(invalidJsonRate)} (${telemetry.schemaInvalid}/${telemetry.chatAttempts}) exceeds ${pct(AI_USAGE_INVALID_JSON_RATE_THRESHOLD)}.`,
      });
    }
    const repairRate = telemetry.repairs / telemetry.chatAttempts;
    if (repairRate > AI_USAGE_REPAIR_RATE_THRESHOLD) {
      alerts.push({
        code: 'repair_rate',
        message: `Structured chat repair rate ${pct(repairRate)} (${telemetry.repairs}/${telemetry.chatAttempts}) exceeds ${pct(AI_USAGE_REPAIR_RATE_THRESHOLD)}.`,
      });
    }
  }
  if (totalsFinal.requests > 0 && totalsFinal.errors / totalsFinal.requests > AI_USAGE_ERROR_RATE_THRESHOLD) {
    alerts.push({
      code: 'ai_error_rate',
      message: `AI error rate ${pct(totalsFinal.errors / totalsFinal.requests)} (${totalsFinal.errors}/${totalsFinal.requests}) exceeds ${pct(AI_USAGE_ERROR_RATE_THRESHOLD)}.`,
    });
  }
  if (telemetry.retiredModelHits > 0) {
    alerts.push({
      code: 'retired_105b_hits',
      message: `Retired model sarvam-105b was called ${telemetry.retiredModelHits} time(s) (${pct(telemetry.retiredModelRate)} of requests).`,
    });
  }
  if (
    dailyBudgetInr > 0 &&
    todaySpendInr >= AI_USAGE_DAILY_BUDGET_FRACTION_THRESHOLD * dailyBudgetInr
  ) {
    alerts.push({
      code: 'daily_budget_80pct',
      message: `Today's AI spend INR ${todaySpendInr.toFixed(4)} is at ${pct(todayFraction)} of the daily budget INR ${dailyBudgetInr.toFixed(4)}.`,
    });
  }

  const mapBreakdowns = (map: Map<string, MutableAggregate>): AiUsageBreakdown[] =>
    [...map.entries()]
      .map(([key, agg]) => ({ key, ...finalizeAggregate(agg) }))
      .sort((a, b) => b.costInr - a.costInr || b.requests - a.requests || a.key.localeCompare(b.key));

  return {
    days,
    since: new Date(sinceMs).toISOString(),
    until: new Date(untilMs).toISOString(),
    totals: totalsFinal,
    byRoute: mapBreakdowns(routes),
    byModel: mapBreakdowns(models),
    byUser: mapBreakdowns(users).slice(0, 20),
    byDay: [...dayAggs.entries()]
      .map(([date, agg]) => ({ date, ...finalizeAggregate(agg) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    topErrors: [...errorCounts.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
      .slice(0, 10),
    telemetry,
    budget,
    alerts,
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
    `structured chat attempts=${summary.telemetry.chatAttempts} repairs=${summary.telemetry.repairs} (${(summary.telemetry.repairRate * 100).toFixed(1)}%) schemaValid=${summary.telemetry.schemaValid} schemaInvalid=${summary.telemetry.schemaInvalid} cacheHits=${summary.telemetry.cacheHits} retired105bHits=${summary.telemetry.retiredModelHits} (${(summary.telemetry.retiredModelRate * 100).toFixed(1)}%)`,
  );
  lines.push(
    `Budget: today=INR ${summary.budget.todaySpendInr.toFixed(4)} / daily=INR ${summary.budget.dailyBudgetInr.toFixed(4)} (${(summary.budget.todayFraction * 100).toFixed(1)}%) userDaily=INR ${summary.budget.userDailyBudgetInr.toFixed(4)} userDailyRequests=${summary.budget.userDailyRequestLimit}`,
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
  lines.push('By user (top):');
  if (summary.byUser.length === 0) {
    lines.push('  none');
  } else {
    for (const user of summary.byUser) {
      lines.push(
        `  ${user.key}: req=${user.requests} err=${user.errors} cost=INR ${user.costInr.toFixed(4)}`,
      );
    }
  }
  if (summary.topErrors.length > 0) {
    lines.push('Top errors:');
    for (const err of summary.topErrors) lines.push(`  ${err.code}: ${err.count}`);
  }
  lines.push(`ALERTS (${summary.alerts.length}):`);
  if (summary.alerts.length === 0) {
    lines.push('  none');
  } else {
    for (const alert of summary.alerts) lines.push(`  [${alert.code}] ${alert.message}`);
  }
  return lines.join('\n');
}
