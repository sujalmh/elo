/**
 * Create / normalize the private Storage buckets Elo needs (idempotent).
 *
 *   bun scripts/setup-storage.ts
 *
 * Buckets (architecture §5.4, §12):
 *   - `proof-audio` (private, 5 MB bucket cap, audio MIME allowlist) — proof + answer recordings.
 *     The app separately enforces the stricter 2 MB per-clip limit.
 *   - `tts-audio`   (private, 5 MB cap, mp3/wav) — Bulbul question audio.
 *
 * Existing buckets are re-applied with `public: false` and the same limits, so running the script
 * again is safe. Requires NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY; prints only the
 * missing variable NAMES (never values) when env is absent.
 */
import { createAdminClient } from '../lib/supabase/admin';

const MB = 1024 * 1024;

interface BucketSpec {
  name: string;
  options: { public: boolean; fileSizeLimit: number; allowedMimeTypes: string[] };
}

const BUCKETS: BucketSpec[] = [
  {
    name: 'proof-audio',
    options: {
      public: false,
      fileSizeLimit: 5 * MB,
      allowedMimeTypes: ['audio/webm', 'audio/mp4', 'audio/x-m4a', 'audio/ogg', 'audio/wav', 'audio/mpeg'],
    },
  },
  {
    name: 'tts-audio',
    options: {
      public: false,
      fileSizeLimit: 5 * MB,
      allowedMimeTypes: ['audio/mpeg', 'audio/wav'],
    },
  },
  {
    name: 'practice-photos',
    options: {
      public: false,
      fileSizeLimit: 5 * MB,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
    },
  },
];

function errorStatus(error: unknown): number | null {
  if (!error || typeof error !== 'object') return null;
  const e = error as { status?: unknown; statusCode?: unknown };
  if (typeof e.status === 'number') return e.status;
  if (typeof e.statusCode === 'number') return e.statusCode;
  if (typeof e.statusCode === 'string' && /^\d+$/.test(e.statusCode)) return Number(e.statusCode);
  return null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Storage reports a missing bucket either as HTTP 404 or as a 4xx with the message
 * "Bucket not found" (the exact status varies by Storage version), so check both.
 */
function isMissingBucket(error: unknown, status: number | null): boolean {
  if (status === 404) return true;
  return /bucket not found/i.test(errorMessage(error));
}

async function main(): Promise<void> {
  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch (error) {
    console.error(`setup-storage: Supabase admin client unavailable — ${errorMessage(error)}`);
    process.exitCode = 1;
    return;
  }

  let failed = false;

  for (const bucket of BUCKETS) {
    const existing = await admin.storage.getBucket(bucket.name);

    if (existing.error) {
      const status = errorStatus(existing.error);
      if (!isMissingBucket(existing.error, status)) {
        failed = true;
        console.error(`setup-storage: could not read bucket ${bucket.name} — ${errorMessage(existing.error)}`);
        continue;
      }

      const created = await admin.storage.createBucket(bucket.name, bucket.options);
      if (created.error) {
        failed = true;
        console.error(`setup-storage: could not create bucket ${bucket.name} — ${errorMessage(created.error)}`);
        continue;
      }
      console.log(`setup-storage: created private bucket ${bucket.name}`);
      continue;
    }

    // Already exists: enforce private + size/MIME limits (no-op if unchanged).
    const updated = await admin.storage.updateBucket(bucket.name, bucket.options);
    if (updated.error) {
      failed = true;
      console.error(`setup-storage: could not update bucket ${bucket.name} — ${errorMessage(updated.error)}`);
      continue;
    }
    console.log(`setup-storage: bucket ${bucket.name} already exists — private + limits ensured`);
  }

  if (failed) process.exitCode = 1;
  else console.log('setup-storage: done');
}

await main();
