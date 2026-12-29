// Data retention job (architecture §5.6, §8: `GET /api/cron/retention` or `scripts/cleanup.ts`).
// Server-only; uses the service-role client. Safe to re-run: every step only touches rows/objects
// older than its cutoff, so a second run returns zeros.
//
// What it does:
//   1. Proof audio older than 30 days: delete the Storage objects, then null the audio path
//      columns on the proof row (transcripts, scores and grids are kept).
//   2. Recall prompts: delete rows whose TTL expired >24h ago, and any row older than 30 days,
//      deleting their Bulbul TTS objects first.
//   3. Idempotency keys older than 24h.
//   4. analytics_events and api_usage older than 90 days.
//   5. tts_cache rows/objects older than 45 days; legacy orphan `ollie/chat|speak|brief/`
//      audio older than 30 days (Storage list pagination).
//   6. Expired rate-limit windows, previous-window budget holds, ladder_cache older than
//      30 days and expired reading_recommendation_cache rows.
//
// Storage removal failures never delete the DB reference that points at the object: the row is
// kept for the next run instead of orphaning the object. Failures are logged as counts only.
// New governance/cache steps tolerate missing tables/prefixes so deploy-before-migration never
// crashes the whole retention run.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { RetentionResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { proofDateFor, proofDayStartAt } from '@/lib/scoring/calendar';

export const AUDIO_BUCKET = 'proof-audio';
export const TTS_BUCKET = 'tts-audio';

export const AUDIO_RETENTION_DAYS = 30;
export const IDEMPOTENCY_TTL_HOURS = 24;
export const ANALYTICS_RETENTION_DAYS = 90;
export const RECALL_PROMPT_GRACE_HOURS = 24;
export const TTS_CACHE_RETENTION_DAYS = 45;
export const LEGACY_OLLIE_TTS_RETENTION_DAYS = 30;
export const LADDER_CACHE_RETENTION_DAYS = 30;
export const LEGACY_OLLIE_TTS_PREFIXES = ['ollie/chat', 'ollie/speak', 'ollie/brief'] as const;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Rows fetched per proofs/recall_prompts page. */
const BATCH_LIMIT = 200;
/** Supabase Storage `remove` accepts a bounded list per call. */
const REMOVE_CHUNK = 100;

export interface RetentionCutoffs {
  /** Proof audio / old recall prompts: created more than 30 days ago. */
  audioIso: string;
  /** Idempotency keys: created more than 24h ago. */
  idempotencyIso: string;
  /** analytics_events + api_usage: created more than 90 days ago. */
  analyticsIso: string;
  /** Unconsumed/consumed recall prompts whose expiry passed more than 24h ago. */
  recallExpiredIso: string;
  /** Content-addressed TTS cache rows/objects older than 45 days. */
  ttsCacheIso: string;
}

/** Pure cutoff calculations for `now` (exported for unit tests). */
export function retentionCutoffs(now: Date): RetentionCutoffs {
  return {
    audioIso: new Date(now.getTime() - AUDIO_RETENTION_DAYS * DAY_MS).toISOString(),
    idempotencyIso: new Date(now.getTime() - IDEMPOTENCY_TTL_HOURS * HOUR_MS).toISOString(),
    analyticsIso: new Date(now.getTime() - ANALYTICS_RETENTION_DAYS * DAY_MS).toISOString(),
    recallExpiredIso: new Date(now.getTime() - RECALL_PROMPT_GRACE_HOURS * HOUR_MS).toISOString(),
    ttsCacheIso: new Date(now.getTime() - TTS_CACHE_RETENTION_DAYS * DAY_MS).toISOString(),
  };
}

/**
 * Collect every non-empty string inside a JSON value (e.g. `question_audio_paths_json`, which
 * may be an array of paths or an object keyed by question). Order preserved, duplicates removed.
 */
export function extractStoragePaths(value: unknown): string[] {
  const paths = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (node: unknown): void => {
    if (typeof node === 'string') {
      const trimmed = node.trim();
      if (trimmed !== '') paths.add(trimmed);
      return;
    }
    if (node === null || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) walk(item);
    } else {
      for (const item of Object.values(node as Record<string, unknown>)) walk(item);
    }
  };
  walk(value);
  return [...paths];
}

/* ------------------------------------------------------------------ */
/* Storage helpers                                                      */
/* ------------------------------------------------------------------ */

interface RemoveResult {
  /** Objects Storage confirmed as removed. */
  removed: number;
  /** True when at least one chunk failed; callers keep the DB reference for a retry. */
  failed: boolean;
}

async function removeObjects(admin: SupabaseClient, bucket: string, paths: readonly string[]): Promise<RemoveResult> {
  const unique = [...new Set(paths.filter((p) => typeof p === 'string' && p.trim() !== ''))];
  let removed = 0;
  let failed = false;

  for (let i = 0; i < unique.length; i += REMOVE_CHUNK) {
    const chunk = unique.slice(i, i + REMOVE_CHUNK);
    const { data, error } = await admin.storage.from(bucket).remove(chunk);
    if (error) {
      failed = true;
      console.error('[retention] storage remove failed', { bucket, objects: chunk.length });
      continue;
    }
    removed += Array.isArray(data) ? data.length : 0;
  }
  return { removed, failed };
}

/* ------------------------------------------------------------------ */
/* Job                                                                  */
/* ------------------------------------------------------------------ */

interface ProofAudioRow {
  id: string;
  audio_path: string | null;
  answer_audio_path: string | null;
  question_audio_path: string | null;
}

interface RecallPromptRow {
  id: string;
  question_audio_paths_json: unknown;
}

interface Totals {
  deletedObjects: number;
  purgedRows: number;
}

function isPath(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

/** Step 1: expire proof audio older than 30 days (paths first, then null the columns). */
async function expireProofAudio(admin: SupabaseClient, cutoffIso: string, totals: Totals): Promise<void> {
  for (;;) {
    const { data, error } = await admin
      .from('proofs')
      .select('id, audio_path, answer_audio_path, question_audio_path')
      .lt('created_at', cutoffIso)
      .or('audio_path.not.is.null,answer_audio_path.not.is.null,question_audio_path.not.is.null')
      .order('created_at', { ascending: true })
      .limit(BATCH_LIMIT);

    if (error) {
      console.error('[retention] proofs lookup failed', { code: error.code });
      throw AppError.internal('Retention run failed while reading proofs.');
    }

    const rows = (data ?? []) as ProofAudioRow[];
    if (rows.length === 0) break;

    const proofPaths = rows.flatMap((row) => [row.audio_path, row.answer_audio_path]).filter(isPath);
    const ttsPaths = rows.map((row) => row.question_audio_path).filter(isPath);

    const proofRemoval: RemoveResult =
      proofPaths.length > 0 ? await removeObjects(admin, AUDIO_BUCKET, proofPaths) : { removed: 0, failed: false };
    const ttsRemoval: RemoveResult =
      ttsPaths.length > 0 ? await removeObjects(admin, TTS_BUCKET, ttsPaths) : { removed: 0, failed: false };
    totals.deletedObjects += proofRemoval.removed + ttsRemoval.removed;

    // Only clear rows whose referenced buckets were cleaned (or had nothing to clean).
    const clearableIds = rows
      .filter((row) => {
        const hasProofAudio = isPath(row.audio_path) || isPath(row.answer_audio_path);
        const hasTtsAudio = isPath(row.question_audio_path);
        return (!hasProofAudio || !proofRemoval.failed) && (!hasTtsAudio || !ttsRemoval.failed);
      })
      .map((row) => row.id);

    if (clearableIds.length === 0) break; // storage is failing; leave rows for the next run

    const { error: updateError } = await admin
      .from('proofs')
      .update({ audio_path: null, answer_audio_path: null, question_audio_path: null })
      .in('id', clearableIds);

    if (updateError) {
      console.error('[retention] proof audio path clear failed', { code: updateError.code });
      throw AppError.internal('Retention run failed while clearing proof audio paths.');
    }

    // Uncleared rows stay selected on the next run (not this one); a short page is the last page.
    if (clearableIds.length < rows.length) break;
    if (rows.length < BATCH_LIMIT) break;
  }
}

/** Step 2: delete expired/old recall prompts and their TTS objects. */
async function purgeRecallPrompts(
  admin: SupabaseClient,
  column: 'expires_at' | 'created_at',
  cutoffIso: string,
  totals: Totals,
): Promise<void> {
  for (;;) {
    const { data, error } = await admin
      .from('recall_prompts')
      .select('id, question_audio_paths_json')
      .lt(column, cutoffIso)
      .order('created_at', { ascending: true })
      .limit(BATCH_LIMIT);

    if (error) {
      console.error('[retention] recall_prompts lookup failed', { code: error.code });
      throw AppError.internal('Retention run failed while reading recall prompts.');
    }

    const rows = (data ?? []) as RecallPromptRow[];
    if (rows.length === 0) break;

    const paths = rows.flatMap((row) => extractStoragePaths(row.question_audio_paths_json));
    const removal: RemoveResult =
      paths.length > 0 ? await removeObjects(admin, TTS_BUCKET, paths) : { removed: 0, failed: false };
    totals.deletedObjects += removal.removed;

    // If some TTS objects could not be removed, keep their owning prompt rows for the next run.
    const clearableIds = rows
      .filter((row) => !removal.failed || extractStoragePaths(row.question_audio_paths_json).length === 0)
      .map((row) => row.id);

    if (clearableIds.length === 0) break;

    const { error: deleteError, count } = await admin
      .from('recall_prompts')
      .delete({ count: 'exact' })
      .in('id', clearableIds);

    if (deleteError) {
      console.error('[retention] recall_prompts delete failed', { code: deleteError.code });
      throw AppError.internal('Retention run failed while deleting recall prompts.');
    }
    totals.purgedRows += count ?? clearableIds.length;

    if (clearableIds.length < rows.length || rows.length < BATCH_LIMIT) break;
  }
}

/** Step 3/4: bulk-delete old rows and return how many were removed. */
async function deleteOlderThan(
  admin: SupabaseClient,
  table: 'idempotency_keys' | 'analytics_events' | 'api_usage',
  cutoffIso: string,
): Promise<number> {
  const { error, count } = await admin.from(table).delete({ count: 'exact' }).lt('created_at', cutoffIso);
  if (error) {
    console.error('[retention] purge failed', { table, code: error.code });
    throw AppError.internal('Retention run failed while purging old rows.');
  }
  return count ?? 0;
}

/** Step 5: content-addressed TTS cache older than 45 days (objects first, then rows). */
async function purgeTtsCache(admin: SupabaseClient, cutoffIso: string, totals: Totals): Promise<void> {
  try {
    for (;;) {
      const { data, error } = await admin
        .from('tts_cache')
        .select('key, audio_path')
        .lt('created_at', cutoffIso)
        .order('created_at', { ascending: true })
        .limit(BATCH_LIMIT);
      if (error) {
        console.error('[retention] tts_cache lookup skipped', { code: error.code });
        return;
      }
      const rows = (data ?? []) as Array<{ key: string; audio_path: string | null }>;
      if (rows.length === 0) break;

      const paths = rows.map((row) => row.audio_path).filter(isPath);
      const removal: RemoveResult =
        paths.length > 0 ? await removeObjects(admin, TTS_BUCKET, paths) : { removed: 0, failed: false };
      totals.deletedObjects += removal.removed;

      const clearableKeys = rows
        .filter((row) => !removal.failed || !isPath(row.audio_path))
        .map((row) => row.key);
      if (clearableKeys.length === 0) break;

      const { error: deleteError, count } = await admin
        .from('tts_cache')
        .delete({ count: 'exact' })
        .in('key', clearableKeys);
      if (deleteError) {
        console.error('[retention] tts_cache delete skipped', { code: deleteError.code });
        return;
      }
      totals.purgedRows += count ?? clearableKeys.length;

      if (clearableKeys.length < rows.length || rows.length < BATCH_LIMIT) break;
    }
  } catch (error) {
    console.error('[retention] tts_cache purge skipped', {
      code: error instanceof Error ? error.name : 'unknown',
    });
  }
}

/** Step 5b: legacy orphan ollie/chat|speak|brief/<uuid>.mp3 objects older than 30 days. */
async function purgeLegacyOllieTts(
  admin: SupabaseClient,
  cutoffIso: string,
  totals: Totals,
): Promise<void> {
  const cutoffMs = Date.parse(cutoffIso);
  const pageSize = 100;
  for (const prefix of LEGACY_OLLIE_TTS_PREFIXES) {
    try {
      const stalePaths: string[] = [];
      let offset = 0;
      for (let page = 0; page < 100; page++) {
        const { data, error } = await admin.storage.from(TTS_BUCKET).list(prefix, {
          limit: pageSize,
          offset,
          sortBy: { column: 'created_at', order: 'asc' },
        });
        if (error) {
          console.error('[retention] legacy ollie tts list skipped', {
            prefix,
            code: (error as { name?: string }).name ?? 'storage_error',
          });
          break;
        }
        const entries = Array.isArray(data) ? data : [];
        if (entries.length === 0) break;
        for (const raw of entries as unknown as Array<Record<string, unknown>>) {
          const name = raw.name;
          if (typeof name !== 'string' || !name || !name.toLowerCase().endsWith('.mp3')) continue;
          const stamp =
            typeof raw.created_at === 'string'
              ? raw.created_at
              : typeof raw.updated_at === 'string'
                ? raw.updated_at
                : null;
          const parsed = stamp ? Date.parse(stamp) : NaN;
          if (Number.isFinite(parsed) && parsed < cutoffMs) stalePaths.push(`${prefix}/${name}`);
        }
        offset += entries.length;
        if (entries.length < pageSize) break;
      }
      if (stalePaths.length > 0) {
        const removal = await removeObjects(admin, TTS_BUCKET, stalePaths);
        totals.deletedObjects += removal.removed;
      }
    } catch (error) {
      console.error('[retention] legacy ollie tts purge skipped', {
        prefix,
        code: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}

/** Safe delete for new governance/cache tables: missing table/column never fails the job. */
async function deleteBeforeTimestamp(
  admin: SupabaseClient,
  table: 'ai_budget_holds' | 'rate_limits' | 'ladder_cache' | 'reading_recommendation_cache',
  column: 'created_at' | 'reset_at' | 'expires_at',
  cutoffIso: string,
): Promise<number> {
  try {
    const { error, count } = await admin.from(table).delete({ count: 'exact' }).lt(column, cutoffIso);
    if (error) {
      console.error('[retention] purge skipped', { table, code: error.code });
      return 0;
    }
    return count ?? 0;
  } catch (error) {
    console.error('[retention] purge skipped', {
      table,
      code: error instanceof Error ? error.name : 'unknown',
    });
    return 0;
  }
}

/**
 * Run retention for `now` (default: current time).
 * `deletedObjects` = Storage objects removed; `purgedRows` = DB rows deleted (idempotency keys,
 * recall prompts, analytics events, api_usage, caches, expired rate-limit/budget rows). Proof
 * rows are updated, not deleted, by step 1.
 */
export async function runRetention(admin: SupabaseClient, now: Date = new Date()): Promise<RetentionResponse> {
  const cutoffs = retentionCutoffs(now);
  const totals: Totals = { deletedObjects: 0, purgedRows: 0 };

  // (a) audio on old proofs + (tts objects referenced by old proofs)
  await expireProofAudio(admin, cutoffs.audioIso, totals);

  // (b) recall prompts: TTL expired >24h ago, then any still left older than 30 days
  await purgeRecallPrompts(admin, 'expires_at', cutoffs.recallExpiredIso, totals);
  await purgeRecallPrompts(admin, 'created_at', cutoffs.audioIso, totals);

  // (c) idempotency keys after 24h
  totals.purgedRows += await deleteOlderThan(admin, 'idempotency_keys', cutoffs.idempotencyIso);

  // (d) analytics + usage logs after 90 days
  totals.purgedRows += await deleteOlderThan(admin, 'analytics_events', cutoffs.analyticsIso);
  totals.purgedRows += await deleteOlderThan(admin, 'api_usage', cutoffs.analyticsIso);

  // (e) TTS content cache >45d + legacy orphan ollie/* audio >30d
  await purgeTtsCache(admin, cutoffs.ttsCacheIso, totals);
  await purgeLegacyOllieTts(admin, cutoffs.audioIso, totals);

  // (f) expired rate-limit windows + budget holds from earlier Proof Days + old/expired caches.
  //     Current Proof-Day holds are kept for request-quota counting until the window rolls over.
  const nowIso = now.toISOString();
  const budgetWindowStartIso = proofDayStartAt(proofDateFor(now)).toISOString();
  totals.purgedRows += await deleteBeforeTimestamp(admin, 'ai_budget_holds', 'created_at', budgetWindowStartIso);
  totals.purgedRows += await deleteBeforeTimestamp(admin, 'rate_limits', 'reset_at', nowIso);
  totals.purgedRows += await deleteBeforeTimestamp(admin, 'ladder_cache', 'created_at', cutoffs.audioIso);
  totals.purgedRows += await deleteBeforeTimestamp(admin, 'reading_recommendation_cache', 'expires_at', nowIso);

  return { deletedObjects: totals.deletedObjects, purgedRows: totals.purgedRows };
}
