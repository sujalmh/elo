// Account deletion (architecture §5.6, §9 DPDP; product-spec §5.13).
// Server-only; callers must already hold the authenticated session (route: POST /api/account/delete).
//
// Ordered task:
//   1. Read the user's Storage object paths from the DB (authoritative):
//        proofs.audio_path / answer_audio_path     -> bucket `proof-audio`
//        proofs.question_audio_path                -> bucket `tts-audio`
//        recall_prompts.question_audio_paths_json  -> bucket `tts-audio`
//        checkins.photo_path                       -> bucket `practice-photos`
//      plus a best-effort folder sweep for orphans:
//        `proof-audio` under `{crew_id}/{user_id}/…` for every Crew the user belonged to,
//        `tts-audio` under `{proof_id}/…` for every proof row the user owns,
//        `practice-photos` under `{user_id}/…` for every object the user uploaded.
//   2. Remove those objects from Storage (Storage is not cascaded by Postgres). Failures are
//      logged as counts and do NOT block deletion: the account must still go away.
//   3. Delete the auth user via the admin API. Every public.* row the user owns cascades via FK
//      (`profiles`, `skills`, `habit_plans`, `checkins`, `proofs`, `upload_counters`,
//      `recall_prompts`, `idempotency_keys`, `witnesses`, `notebook_entries`, `share_cards`,
//      `reactions`, `crew_members`). `crews.created_by`, `proofs.vouched_by`,
//      `analytics_events.user_id` and `api_usage.user_id` become NULL. Crew rows survive for the
//      remaining members, and other members' rows are never touched.
//   4. Record a PII-free `account_deleted` analytics event (user_id NULL) so the count survives.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { DeleteAccountResponse } from '@/lib/contracts';
import { AppError } from '@/lib/domain/errors';
import { PRACTICE_PHOTO_BUCKET } from '@/lib/services/photos';
import { AUDIO_BUCKET, TTS_BUCKET, extractStoragePaths } from '@/lib/services/retention';

const REMOVE_CHUNK = 100;
const LIST_PAGE = 1000;
const MAX_LIST_DEPTH = 6;

const DELETE_FAILED_MESSAGE = 'We could not delete your account. Please try again.';

interface ProofStorageRow {
  id: string;
  crew_id: string;
  audio_path: string | null;
  answer_audio_path: string | null;
  question_audio_path: string | null;
}

interface CheckinPhotoRow {
  photo_path: string | null;
}

interface IdRow {
  id?: string;
  crew_id?: string;
}

function isPath(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

async function removeObjects(
  admin: SupabaseClient,
  bucket: string,
  paths: readonly string[],
): Promise<{ removed: number; failed: number }> {
  const unique = [...new Set(paths.filter(isPath))];
  let removed = 0;
  let failed = 0;

  for (let i = 0; i < unique.length; i += REMOVE_CHUNK) {
    const chunk = unique.slice(i, i + REMOVE_CHUNK);
    const { data, error } = await admin.storage.from(bucket).remove(chunk);
    if (error) {
      failed += chunk.length;
      console.error('[account] storage remove failed', { bucket, objects: chunk.length });
      continue;
    }
    removed += Array.isArray(data) ? data.length : 0;
  }
  return { removed, failed };
}

/**
 * Best-effort recursive listing under `prefix`. Folder entries have no object id; files do.
 * Returns [] on any Storage error (DB-derived paths still get removed).
 */
async function listObjectPaths(admin: SupabaseClient, bucket: string, prefix: string, depth = 0): Promise<string[]> {
  if (depth > MAX_LIST_DEPTH) return [];
  const found: string[] = [];

  for (let offset = 0; ; offset += LIST_PAGE) {
    const { data, error } = await admin.storage.from(bucket).list(prefix, {
      limit: LIST_PAGE,
      offset,
      sortBy: { column: 'name', order: 'asc' },
    });
    if (error) {
      console.error('[account] storage list failed', { bucket });
      return found;
    }
    const entries = data ?? [];
    for (const entry of entries) {
      const fullPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null || entry.id === undefined) {
        found.push(...(await listObjectPaths(admin, bucket, fullPath, depth + 1)));
      } else {
        found.push(fullPath);
      }
    }
    if (entries.length < LIST_PAGE) break;
  }
  return found;
}

async function readRows<T>(
  label: string,
  query: PromiseLike<{ data: unknown; error: { code?: string } | null }>,
): Promise<T[]> {
  const { data, error } = await query;
  if (error) {
    console.error('[account] lookup failed', { step: label, code: error.code ?? null });
    throw AppError.internal(DELETE_FAILED_MESSAGE);
  }
  return (data ?? []) as T[];
}

/**
 * Delete the user's Storage objects and auth account. Idempotent enough to retry after a partial
 * failure: missing objects are ignored and an already-deleted auth user (404) counts as success.
 */
export async function deleteAccount(userId: string, admin: SupabaseClient): Promise<DeleteAccountResponse> {
  /* 1. DB-derived object paths (authoritative) */
  const proofs = await readRows<ProofStorageRow>(
    'proofs',
    admin
      .from('proofs')
      .select('id, crew_id, audio_path, answer_audio_path, question_audio_path')
      .eq('user_id', userId),
  );

  const recallPrompts = await readRows<{ question_audio_paths_json: unknown }>(
    'recall_prompts',
    admin.from('recall_prompts').select('question_audio_paths_json').eq('user_id', userId),
  );

  const checkins = await readRows<CheckinPhotoRow>(
    'checkins',
    admin.from('checkins').select('photo_path').eq('user_id', userId),
  );

  const memberships = await readRows<IdRow>(
    'crew_members',
    admin.from('crew_members').select('crew_id').eq('user_id', userId),
  );

  const createdCrews = await readRows<IdRow>(
    'crews',
    admin.from('crews').select('id').eq('created_by', userId),
  );

  const proofBucketPaths = new Set<string>();
  const ttsBucketPaths = new Set<string>();
  const photoBucketPaths = new Set<string>();
  const crewIds = new Set<string>();
  const proofIds = new Set<string>();

  for (const proof of proofs) {
    proofIds.add(proof.id);
    if (proof.crew_id) crewIds.add(proof.crew_id);
    if (isPath(proof.audio_path)) proofBucketPaths.add(proof.audio_path);
    if (isPath(proof.answer_audio_path)) proofBucketPaths.add(proof.answer_audio_path);
    if (isPath(proof.question_audio_path)) ttsBucketPaths.add(proof.question_audio_path);
  }
  for (const prompt of recallPrompts) {
    for (const path of extractStoragePaths(prompt.question_audio_paths_json)) ttsBucketPaths.add(path);
  }
  for (const checkin of checkins) {
    if (isPath(checkin.photo_path)) photoBucketPaths.add(checkin.photo_path);
  }
  for (const row of memberships) if (row.crew_id) crewIds.add(row.crew_id);
  for (const row of createdCrews) if (row.id) crewIds.add(row.id);

  /* 2a. Best-effort folder sweep for orphaned objects (proof audio lives under crew/user) */
  for (const crewId of crewIds) {
    for (const path of await listObjectPaths(admin, AUDIO_BUCKET, `${crewId}/${userId}`)) {
      proofBucketPaths.add(path);
    }
  }
  for (const proofId of proofIds) {
    for (const path of await listObjectPaths(admin, TTS_BUCKET, proofId)) {
      ttsBucketPaths.add(path);
    }
  }
  // Practice photos live under `{user_id}/{proof_date}/{checkin_id}.{ext}`; sweep the whole
  // user folder so photos whose check-in row was removed or replaced are cleaned up too.
  for (const path of await listObjectPaths(admin, PRACTICE_PHOTO_BUCKET, userId)) {
    photoBucketPaths.add(path);
  }

  /* 2b. Remove Storage objects (counts logged; failures never block account deletion) */
  const proofResult = await removeObjects(admin, AUDIO_BUCKET, [...proofBucketPaths]);
  const ttsResult = await removeObjects(admin, TTS_BUCKET, [...ttsBucketPaths]);
  const photoResult = await removeObjects(admin, PRACTICE_PHOTO_BUCKET, [...photoBucketPaths]);
  console.info('[account] storage cleanup', {
    proofAudio: { removed: proofResult.removed, failed: proofResult.failed },
    ttsAudio: { removed: ttsResult.removed, failed: ttsResult.failed },
    practicePhotos: { removed: photoResult.removed, failed: photoResult.failed },
  });

  /* 3. PII-free analytics marker (user_id NULL so it survives the user deletion) */
  const { error: analyticsError } = await admin
    .from('analytics_events')
    .insert({ name: 'account_deleted', props_json: {} });
  if (analyticsError) {
    console.error('[account] analytics insert failed', { code: analyticsError.code });
  }

  /* 4. Delete the auth user; DB rows cascade through the schema FKs */
  const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
  if (deleteError) {
    const status = (deleteError as { status?: number }).status;
    if (status !== 404) {
      console.error('[account] auth delete failed', { status: status ?? null });
      throw AppError.internal(DELETE_FAILED_MESSAGE);
    }
    // 404 → the auth user is already gone; treat as success so retries converge.
  }

  return { ok: true };
}
