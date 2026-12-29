// Paginated `api_usage` reader shared by GET /api/admin/ai-usage and scripts/ai-usage-report.ts.
// PostgREST silently caps unpaginated responses (~1000 rows by default), so always page with
// `.range()` in stable (created_at, id) order and stop at a bounded max row count.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { AiUsageRow } from '@/lib/services/aiUsage';

export const AI_USAGE_PAGE_SIZE = 1000;
export const AI_USAGE_MAX_ROWS = 50_000;
const POSTGREST_MAX_PAGE_SIZE = 1000;

export class AiUsageReadError extends Error {
  readonly code: string | null;

  constructor(code: string | null) {
    super('Could not load AI usage. Try again.');
    this.name = 'AiUsageReadError';
    this.code = code;
  }
}

export interface FetchAiUsageRowsOptions {
  /** Rows per PostgREST request (clamped to 1..1000; default 1000). */
  pageSize?: number;
  /** Hard row cap (default 50,000). */
  maxRows?: number;
}

export async function fetchAiUsageRows(
  admin: SupabaseClient,
  sinceIso: string,
  options: FetchAiUsageRowsOptions = {},
): Promise<AiUsageRow[]> {
  const rawPageSize =
    typeof options.pageSize === 'number' && Number.isFinite(options.pageSize)
      ? Math.trunc(options.pageSize)
      : AI_USAGE_PAGE_SIZE;
  const pageSize = Math.max(1, Math.min(POSTGREST_MAX_PAGE_SIZE, rawPageSize));
  const rawMaxRows =
    typeof options.maxRows === 'number' && Number.isFinite(options.maxRows)
      ? Math.trunc(options.maxRows)
      : AI_USAGE_MAX_ROWS;
  const maxRows = Math.max(1, rawMaxRows);

  const rows: AiUsageRow[] = [];
  let from = 0;
  while (from < maxRows) {
    const limit = Math.min(pageSize, maxRows - from);
    const to = from + limit - 1;
    const { data, error } = await admin
      .from('api_usage')
      .select('*')
      .gte('created_at', sinceIso)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, to);
    if (error) throw new AiUsageReadError(error.code ?? null);
    const page = Array.isArray(data) ? (data as AiUsageRow[]) : [];
    if (page.length === 0) break;
    rows.push(...page);
    from += page.length;
    if (page.length < limit) break;
  }
  return rows;
}
