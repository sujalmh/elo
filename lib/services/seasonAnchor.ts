// Server-only helper: read a learner's per-user Season anchor (profiles.season_anchor_date).
// Missing/malformed values fall back to the legacy global anchor (2026-12-25).

import type { SupabaseClient } from '@supabase/supabase-js';
import { AppError } from '@/lib/domain/errors';
import { resolveSeasonAnchor } from '@/lib/scoring/calendar';
import { createAdminClient } from '@/lib/supabase/admin';

interface AnchorRow {
  id?: string;
  season_anchor_date?: string | null;
}

function dbFail(scope: string, error: { code?: string } | null): never {
  console.error(`[seasonAnchor] ${scope} failed`, { code: error?.code });
  throw AppError.internal('We could not load your Season right now. Please try again.');
}

/** Season anchor for one learner (falls back to the legacy anchor when unset/invalid). */
export async function getSeasonAnchor(
  userId: string,
  admin: SupabaseClient = createAdminClient(),
): Promise<string> {
  const { data, error } = await admin
    .from('profiles')
    .select('season_anchor_date')
    .eq('id', userId)
    .maybeSingle();
  if (error) dbFail('profile anchor read', error);
  return resolveSeasonAnchor((data as AnchorRow | null)?.season_anchor_date);
}

/** Season anchors for several learners, keyed by user id (missing users get the legacy anchor). */
export async function getSeasonAnchors(
  userIds: readonly string[],
  admin: SupabaseClient = createAdminClient(),
): Promise<Map<string, string>> {
  const unique = [...new Set(userIds.filter((id) => typeof id === 'string' && id.length > 0))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  const { data, error } = await admin
    .from('profiles')
    .select('id, season_anchor_date')
    .in('id', unique);
  if (error) dbFail('profiles anchor read', error);
  const byId = new Map<string, string | null>();
  for (const row of (data ?? []) as AnchorRow[]) {
    if (typeof row.id === 'string') byId.set(row.id, row.season_anchor_date ?? null);
  }
  for (const id of unique) out.set(id, resolveSeasonAnchor(byId.get(id) ?? null));
  return out;
}
