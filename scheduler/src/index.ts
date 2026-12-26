/**
 * Elo scheduled jobs — Cloudflare Worker (Cron Triggers).
 *
 * Two triggers (see wrangler.toml):
 *   - "* * * * *"     → POST {APP_URL}/api/cron/activity-calls  (every minute)
 *   - "0 18 * * *"    → GET  {APP_URL}/api/cron/retention      (daily at 18:00 UTC / 23:30 IST)
 *
 * Auth is the shared `CRON_SECRET` (Cloudflare secret, same value as Vercel Production).
 * The Worker only relays the jobs and logs their JSON summaries; all logic stays in the app.
 * Free plan budget: ~1,441 invocations/day of 100,000, one subrequest each, tiny CPU.
 *
 * Local types are declared here so the root Next.js `tsc --noEmit` does not need
 * @cloudflare/workers-types.
 */

interface WorkerEnv {
  /** Public production origin, e.g. https://elo-lyart-ten.vercel.app (no trailing slash). */
  APP_URL: string;
  /** Shared secret; set with `bunx wrangler secret put CRON_SECRET`. */
  CRON_SECRET: string;
}

interface ScheduledController {
  readonly cron: string;
  readonly scheduledTime: number;
  readonly noRetry?: boolean;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

const ACTIVITY_CALLS_PATH = '/api/cron/activity-calls';
const RETENTION_PATH = '/api/cron/retention';
const RETENTION_CRON = '0 18 * * *';

function isRetentionCron(cron: string): boolean {
  return cron.trim() === RETENTION_CRON;
}

async function runJob(cron: string, env: WorkerEnv): Promise<void> {
  const retention = isRetentionCron(cron);
  const job = retention ? 'retention' : 'activity-calls';
  const base = (env.APP_URL || '').replace(/\/+$/, '');
  const secret = env.CRON_SECRET || '';
  if (!base || !secret) {
    console.error('[elo-cron] missing APP_URL or CRON_SECRET');
    return;
  }

  const startedAt = Date.now();
  try {
    const response = await fetch(`${base}${retention ? RETENTION_PATH : ACTIVITY_CALLS_PATH}`, {
      method: retention ? 'GET' : 'POST',
      headers: {
        Authorization: `Bearer ${secret}`,
        ...(retention ? {} : { 'Content-Type': 'application/json' }),
      },
      body: retention ? undefined : '{}',
    });

    const raw = await response.text();
    let summary: unknown = raw.slice(0, 300);
    try {
      summary = JSON.parse(raw);
    } catch {
      // keep the text preview
    }
    const line = JSON.stringify({ job, status: response.status, ms: Date.now() - startedAt, summary });
    if (response.ok) {
      console.log('[elo-cron] ok', line);
    } else {
      console.error('[elo-cron] failed', line);
    }
  } catch (error) {
    console.error(
      '[elo-cron] fetch error',
      JSON.stringify({
        job,
        ms: Date.now() - startedAt,
        message: error instanceof Error ? error.message : String(error),
      }),
    );
  }
}

export default {
  async scheduled(controller: ScheduledController, env: WorkerEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runJob(controller.cron, env));
  },
};
