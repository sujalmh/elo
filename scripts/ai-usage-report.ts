/**
 * Manual AI usage/cost report — same summarizer as `GET /api/admin/ai-usage`.
 *
 *   bun run ai:usage             (last 7 days)
 *   bun run ai:usage -- --days 30
 *
 * Requires NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY. Read-only.
 */
import { createAdminClient } from '../lib/supabase/admin';
import {
  formatAiUsageReport,
  summarizeAiUsage,
  type AiUsageRow,
} from '../lib/services/aiUsage';

function parseDays(argv: string[]): number {
  let raw: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--days=')) raw = arg.slice('--days='.length);
    else if (arg === '--days') raw = argv[i + 1] ?? null;
  }
  if (raw === null) return 7;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 90) {
    throw new Error('--days must be an integer between 1 and 90');
  }
  return parsed;
}

async function main(): Promise<void> {
  try {
    const days = parseDays(process.argv.slice(2));
    const now = new Date();
    const since = new Date(now.getTime() - days * 86_400_000).toISOString();
    const admin = createAdminClient();
    const { data, error } = await admin
      .from('api_usage')
      .select('*')
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(20_000);
    if (error) throw new Error(`api_usage read failed (${error.code ?? 'unknown'})`);
    const summary = summarizeAiUsage((data ?? []) as AiUsageRow[], { days, now });
    console.log(formatAiUsageReport(summary));
  } catch (error) {
    console.error(`ai-usage-report: failed - ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

await main();
