import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { deleteAccount } from '@/lib/services/account';
import { AppError } from '@/lib/domain/errors';
import { PRACTICE_PHOTO_BUCKET } from '@/lib/services/photos';
import { AUDIO_BUCKET, TTS_BUCKET } from '@/lib/services/retention';

const USER = 'user-1';
const OTHER_USER = 'user-2';
const CREW = 'crew-1';
const PROOF = 'proof-1';

type Row = Record<string, unknown>;

interface FakeBucket {
  files: string[];
  listError?: boolean;
  removeError?: boolean;
}

interface FakeAdminOptions {
  rows?: Record<string, Row[]>;
  queryErrors?: Record<string, { code?: string }>;
  buckets?: Record<string, FakeBucket>;
  deleteUserError?: { status?: number } | null;
}

interface StorageCall {
  bucket: string;
  paths: string[];
}

/** Minimal in-memory Supabase admin double covering the calls deleteAccount() makes. */
function createFakeAdmin(options: FakeAdminOptions = {}) {
  const rows = options.rows ?? {};
  const queryErrors = options.queryErrors ?? {};
  const buckets = new Map<string, FakeBucket>();
  for (const [name, bucket] of Object.entries(options.buckets ?? {})) {
    buckets.set(name, { ...bucket, files: [...bucket.files] });
  }

  const removeCalls: StorageCall[] = [];
  const listCalls: Array<{ bucket: string; prefix: string }> = [];
  const analyticsInserts: unknown[] = [];
  const deletedUsers: string[] = [];

  const from = (table: string) => ({
    select: (_columns: string) => ({
      eq: (_column: string, _value: unknown) => {
        const error = queryErrors[table] ?? null;
        return Promise.resolve({ data: error ? null : (rows[table] ?? []), error });
      },
    }),
    insert: (payload: unknown) => {
      if (table === 'analytics_events') analyticsInserts.push(payload);
      return Promise.resolve({ error: null });
    },
  });

  const storage = {
    from: (bucketName: string) => ({
      list: (prefix: string, listOptions?: { limit?: number; offset?: number }) => {
        listCalls.push({ bucket: bucketName, prefix });
        const bucket = buckets.get(bucketName);
        if (!bucket) return Promise.resolve({ data: [], error: null });
        if (bucket.listError) return Promise.resolve({ data: null, error: { message: 'list failed' } });

        const prefixWithSlash = prefix ? `${prefix}/` : '';
        const entries: Array<{ name: string; id: string | null }> = [];
        const seen = new Set<string>();
        for (const file of bucket.files) {
          if (prefix && !file.startsWith(prefixWithSlash)) continue;
          const rest = prefix ? file.slice(prefixWithSlash.length) : file;
          const slash = rest.indexOf('/');
          const name = slash === -1 ? rest : rest.slice(0, slash);
          if (seen.has(name)) continue;
          seen.add(name);
          entries.push({ name, id: slash === -1 ? `obj:${file}` : null });
        }
        entries.sort((a, b) => a.name.localeCompare(b.name));
        const offset = listOptions?.offset ?? 0;
        const limit = listOptions?.limit ?? 100;
        return Promise.resolve({ data: entries.slice(offset, offset + limit), error: null });
      },
      remove: (paths: string[]) => {
        removeCalls.push({ bucket: bucketName, paths: [...paths] });
        const bucket = buckets.get(bucketName);
        if (bucket?.removeError) return Promise.resolve({ data: null, error: { message: 'remove failed' } });
        if (bucket) {
          const removeSet = new Set(paths);
          bucket.files = bucket.files.filter((file) => !removeSet.has(file));
        }
        return Promise.resolve({ data: paths.map((path) => ({ name: path })), error: null });
      },
    }),
  };

  const admin = {
    from,
    storage,
    auth: {
      admin: {
        deleteUser: (userId: string) => {
          deletedUsers.push(userId);
          return Promise.resolve({ data: null, error: options.deleteUserError ?? null });
        },
      },
    },
  };

  return {
    admin: admin as unknown as SupabaseClient,
    removeCalls,
    listCalls,
    analyticsInserts,
    deletedUsers,
    buckets,
  };
}

function removedPaths(calls: StorageCall[], bucket: string): string[] {
  return calls
    .filter((call) => call.bucket === bucket)
    .flatMap((call) => call.paths)
    .sort();
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('deleteAccount storage cleanup', () => {
  it('removes check-in practice photos and sweeps the user folder alongside proof audio and TTS', async () => {
    const fake = createFakeAdmin({
      rows: {
        proofs: [
          {
            id: PROOF,
            crew_id: CREW,
            audio_path: `${CREW}/${USER}/proof.webm`,
            answer_audio_path: `${CREW}/${USER}/proof-answer.webm`,
            question_audio_path: `${PROOF}/question.mp3`,
          },
        ],
        recall_prompts: [{ question_audio_paths_json: [`${PROOF}/recall-1.mp3`, `${PROOF}/recall-2.mp3`] }],
        checkins: [
          { photo_path: `${USER}/2026-12-26/checkin-1.jpg` },
          { photo_path: null },
          { photo_path: '   ' },
        ],
        crew_members: [{ crew_id: CREW }],
        crews: [],
      },
      buckets: {
        [AUDIO_BUCKET]: {
          files: [
            `${CREW}/${USER}/proof.webm`,
            `${CREW}/${USER}/proof-answer.webm`,
            `${CREW}/${USER}/orphan.webm`,
            `${CREW}/${OTHER_USER}/other.webm`,
          ],
        },
        [TTS_BUCKET]: {
          files: [
            `${PROOF}/question.mp3`,
            `${PROOF}/recall-1.mp3`,
            `${PROOF}/recall-2.mp3`,
            `${PROOF}/orphan.mp3`,
            'proof-2/other.mp3',
          ],
        },
        [PRACTICE_PHOTO_BUCKET]: {
          files: [
            `${USER}/2026-12-26/checkin-1.jpg`,
            `${USER}/2026-12-25/orphan.jpg`,
            `${OTHER_USER}/2026-12-26/other.jpg`,
          ],
        },
      },
    });
    vi.spyOn(console, 'info').mockImplementation(() => {});

    await expect(deleteAccount(USER, fake.admin)).resolves.toEqual({ ok: true });

    // Practice photos: DB-derived path + folder-sweep orphan, never another user's folder.
    expect(removedPaths(fake.removeCalls, PRACTICE_PHOTO_BUCKET)).toEqual([
      `${USER}/2026-12-25/orphan.jpg`,
      `${USER}/2026-12-26/checkin-1.jpg`,
    ]);
    expect(fake.listCalls).toContainEqual({ bucket: PRACTICE_PHOTO_BUCKET, prefix: USER });
    expect(fake.buckets.get(PRACTICE_PHOTO_BUCKET)?.files).toEqual([`${OTHER_USER}/2026-12-26/other.jpg`]);

    // Existing proof-audio and TTS cleanup still works (DB paths + orphan sweep).
    expect(removedPaths(fake.removeCalls, AUDIO_BUCKET)).toEqual([
      `${CREW}/${USER}/orphan.webm`,
      `${CREW}/${USER}/proof-answer.webm`,
      `${CREW}/${USER}/proof.webm`,
    ]);
    expect(fake.buckets.get(AUDIO_BUCKET)?.files).toEqual([`${CREW}/${OTHER_USER}/other.webm`]);
    expect(removedPaths(fake.removeCalls, TTS_BUCKET)).toEqual([
      `${PROOF}/orphan.mp3`,
      `${PROOF}/question.mp3`,
      `${PROOF}/recall-1.mp3`,
      `${PROOF}/recall-2.mp3`,
    ]);
    expect(fake.buckets.get(TTS_BUCKET)?.files).toEqual(['proof-2/other.mp3']);

    expect(fake.analyticsInserts).toEqual([{ name: 'account_deleted', props_json: {} }]);
    expect(fake.deletedUsers).toEqual([USER]);
  });

  it('logs a practice-photo removal failure and still deletes the auth user', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    const fake = createFakeAdmin({
      rows: {
        checkins: [{ photo_path: `${USER}/2026-12-26/checkin-1.jpg` }],
      },
      buckets: {
        [PRACTICE_PHOTO_BUCKET]: {
          files: [`${USER}/2026-12-26/checkin-1.jpg`],
          removeError: true,
        },
      },
    });

    await expect(deleteAccount(USER, fake.admin)).resolves.toEqual({ ok: true });

    expect(errorSpy).toHaveBeenCalledWith('[account] storage remove failed', {
      bucket: PRACTICE_PHOTO_BUCKET,
      objects: 1,
    });
    expect(infoSpy).toHaveBeenCalledWith('[account] storage cleanup', {
      proofAudio: { removed: 0, failed: 0 },
      ttsAudio: { removed: 0, failed: 0 },
      practicePhotos: { removed: 0, failed: 1 },
    });
    expect(fake.deletedUsers).toEqual([USER]);
  });

  it('still removes DB-derived practice photos when the folder listing fails', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const fake = createFakeAdmin({
      rows: {
        checkins: [{ photo_path: `${USER}/2026-12-26/checkin-1.jpg` }],
      },
      buckets: {
        [PRACTICE_PHOTO_BUCKET]: {
          files: [`${USER}/2026-12-26/checkin-1.jpg`, `${USER}/2026-12-25/orphan.jpg`],
          listError: true,
        },
      },
    });

    await expect(deleteAccount(USER, fake.admin)).resolves.toEqual({ ok: true });

    expect(errorSpy).toHaveBeenCalledWith('[account] storage list failed', { bucket: PRACTICE_PHOTO_BUCKET });
    expect(removedPaths(fake.removeCalls, PRACTICE_PHOTO_BUCKET)).toEqual([`${USER}/2026-12-26/checkin-1.jpg`]);
    expect(fake.deletedUsers).toEqual([USER]);
  });

  it('does not call remove on practice-photos when the user has no photos', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    const fake = createFakeAdmin({ rows: { checkins: [] } });

    await expect(deleteAccount(USER, fake.admin)).resolves.toEqual({ ok: true });

    expect(fake.removeCalls.filter((call) => call.bucket === PRACTICE_PHOTO_BUCKET)).toEqual([]);
    expect(fake.listCalls).toContainEqual({ bucket: PRACTICE_PHOTO_BUCKET, prefix: USER });
    expect(fake.deletedUsers).toEqual([USER]);
  });

  it('treats an already-deleted auth user (404) as success but surfaces other auth failures', async () => {
    vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const alreadyGone = createFakeAdmin({ deleteUserError: { status: 404 } });
    await expect(deleteAccount(USER, alreadyGone.admin)).resolves.toEqual({ ok: true });

    const failed = createFakeAdmin({ deleteUserError: { status: 500 } });
    await expect(deleteAccount(USER, failed.admin)).rejects.toBeInstanceOf(AppError);
  });
});
