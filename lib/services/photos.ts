// Server-only practice photo storage helpers (private bucket `practice-photos`).
// Photos are optional practice aesthetics attached to a check-in; never required for a proof.

import type { SupabaseClient } from '@supabase/supabase-js';

export const PRACTICE_PHOTO_BUCKET = 'practice-photos';
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

export function normalizeImageMime(raw: string | null | undefined): string {
  return String(raw ?? '').split(';')[0].trim().toLowerCase();
}

export function photoExtensionForMime(raw: string | null | undefined): string | null {
  return MIME_TO_EXT[normalizeImageMime(raw)] ?? null;
}

export interface PracticePhotoInput {
  bytes: Uint8Array;
  mime: string;
}

export function practicePhotoPath(userId: string, proofDate: string, checkinId: string, ext: string): string {
  return `${userId}/${proofDate}/${checkinId}.${ext}`;
}

/** Sign one private practice photo (1h default). Returns null when missing/failed. */
export async function signPracticePhoto(
  admin: SupabaseClient,
  path: string | null | undefined,
  expiresInSeconds = 3600,
): Promise<string | null> {
  if (!path) return null;
  try {
    const { data, error } = await admin.storage
      .from(PRACTICE_PHOTO_BUCKET)
      .createSignedUrl(path, expiresInSeconds);
    if (error || !data?.signedUrl) return null;
    return data.signedUrl;
  } catch {
    return null;
  }
}

/** Sign many private practice photos in one storage call; returns path → signed URL. */
export async function signPracticePhotos(
  admin: SupabaseClient,
  paths: ReadonlyArray<string | null | undefined>,
  expiresInSeconds = 3600,
): Promise<Map<string, string>> {
  const unique = [...new Set(paths.filter((p): p is string => typeof p === 'string' && p.length > 0))];
  const out = new Map<string, string>();
  if (unique.length === 0) return out;
  try {
    const { data, error } = await admin.storage
      .from(PRACTICE_PHOTO_BUCKET)
      .createSignedUrls(unique, expiresInSeconds);
    if (error || !data) return out;
    for (const item of data) {
      if (item.path && item.signedUrl) out.set(item.path, item.signedUrl);
    }
  } catch {
    // Best-effort: photos are decorative; never fail the read path.
  }
  return out;
}

/**
 * Upload a validated practice photo. Returns stored path + signed URL, or null on failure.
 * Never throws: a failed photo upload must not lose a practice log.
 */
export async function storePracticePhoto(
  admin: SupabaseClient,
  params: { userId: string; proofDate: string; checkinId: string; photo: PracticePhotoInput },
): Promise<{ path: string; url: string | null } | null> {
  const ext = photoExtensionForMime(params.photo.mime);
  if (!ext) return null;
  if (params.photo.bytes.byteLength <= 0 || params.photo.bytes.byteLength > MAX_PHOTO_BYTES) return null;
  const path = practicePhotoPath(params.userId, params.proofDate, params.checkinId, ext);
  try {
    const { error } = await admin.storage.from(PRACTICE_PHOTO_BUCKET).upload(path, params.photo.bytes, {
      contentType: normalizeImageMime(params.photo.mime),
      upsert: true,
    });
    if (error) {
      console.error('[photos] upload failed', { code: (error as { name?: string }).name ?? 'storage_error' });
      return null;
    }
    const url = await signPracticePhoto(admin, path);
    return { path, url };
  } catch (error) {
    console.error('[photos] upload failed', { code: error instanceof Error ? error.name : 'unknown' });
    return null;
  }
}
