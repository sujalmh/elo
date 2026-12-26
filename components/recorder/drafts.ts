/**
 * Local take drafts for the Recorder (Day-0 offline-friendly scaffold).
 *
 * IndexedDB database `elo-drafts`, object store `drafts`, keyed by
 * `checkinId || 'preview'`. Audio takes live only in IndexedDB; typed text is
 * mirrored to localStorage so it still survives when IndexedDB is unavailable
 * or quota is exceeded. Nothing here throws to the caller.
 */

import type { EventType, ProofMode } from '@/lib/contracts';

export const DRAFTS_DB_NAME = 'elo-drafts';
export const DRAFTS_STORE = 'drafts';

export interface AudioDraftRecord {
  kind: 'audio';
  blob: Blob;
  mime: string;
  durationMs: number;
  mode: ProofMode;
  event: EventType;
  savedAt: number;
}

export interface TypedDraftRecord {
  kind: 'typed';
  text: string;
  mode: ProofMode;
  event: EventType;
  savedAt: number;
}

export type DraftRecord = AudioDraftRecord | TypedDraftRecord;

/** Draft key: the real check-in id when signed in, otherwise the preview slot. */
export function draftKey(checkinId: string | null | undefined): string {
  return typeof checkinId === 'string' && checkinId.trim().length > 0
    ? checkinId.trim()
    : 'preview';
}

const MODES: readonly ProofMode[] = ['full', 'rescue', 'bonus'];
const EVENTS: readonly EventType[] = [
  'teach_it',
  'tricky_bit',
  'from_memory',
  'remix',
  'before_after',
];

function asMode(value: unknown): ProofMode {
  return MODES.includes(value as ProofMode) ? (value as ProofMode) : 'full';
}

function asEvent(value: unknown): EventType {
  return EVENTS.includes(value as EventType) ? (value as EventType) : 'tricky_bit';
}

/* ------------------------------------------------------------------ */
/* IndexedDB (best effort)                                             */
/* ------------------------------------------------------------------ */

function openDraftsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DRAFTS_DB_NAME, 1);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DRAFTS_STORE)) {
        db.createObjectStore(DRAFTS_STORE);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open drafts'));
    request.onblocked = () => reject(new Error('Drafts store blocked'));
  });
}

function idbGet(key: string): Promise<DraftRecord | null> {
  return openDraftsDb().then(
    (db) =>
      new Promise<DraftRecord | null>((resolve, reject) => {
        try {
          const tx = db.transaction(DRAFTS_STORE, 'readonly');
          const request = tx.objectStore(DRAFTS_STORE).get(key) as IDBRequest<unknown>;
          request.onsuccess = () => {
            const value = request.result;
            resolve(isDraftRecord(value) ? value : null);
          };
          request.onerror = () => reject(request.error ?? new Error('Draft read failed'));
          tx.oncomplete = () => db.close();
          tx.onabort = () => {
            db.close();
            reject(tx.error ?? new Error('Draft read aborted'));
          };
        } catch (error) {
          db.close();
          reject(error);
        }
      }),
  );
}

function idbPut(key: string, draft: DraftRecord): Promise<void> {
  return openDraftsDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        try {
          const tx = db.transaction(DRAFTS_STORE, 'readwrite');
          tx.objectStore(DRAFTS_STORE).put(draft, key);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error ?? new Error('Draft write failed'));
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error ?? new Error('Draft write aborted'));
          };
        } catch (error) {
          db.close();
          reject(error);
        }
      }),
  );
}

function idbDelete(key: string): Promise<void> {
  return openDraftsDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        try {
          const tx = db.transaction(DRAFTS_STORE, 'readwrite');
          tx.objectStore(DRAFTS_STORE).delete(key);
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error ?? new Error('Draft delete failed'));
          };
          tx.onabort = () => {
            db.close();
            reject(tx.error ?? new Error('Draft delete aborted'));
          };
        } catch (error) {
          db.close();
          reject(error);
        }
      }),
  );
}

function isDraftRecord(value: unknown): value is DraftRecord {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<DraftRecord> & { kind?: unknown };
  if (candidate.kind === 'audio') {
    const audio = candidate as Partial<AudioDraftRecord>;
    return (
      typeof Blob !== 'undefined' &&
      audio.blob instanceof Blob &&
      typeof audio.mime === 'string' &&
      typeof audio.durationMs === 'number'
    );
  }
  if (candidate.kind === 'typed') {
    return typeof (candidate as Partial<TypedDraftRecord>).text === 'string';
  }
  return false;
}

/* ------------------------------------------------------------------ */
/* localStorage mirror for typed drafts (degraded path)                */
/* ------------------------------------------------------------------ */

function typedFallbackKey(key: string): string {
  return `elo:typed-draft:${key}`;
}

function readTypedFallback(key: string): TypedDraftRecord | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(typedFallbackKey(key));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TypedDraftRecord> | null;
    if (!parsed || typeof parsed.text !== 'string') return null;
    return {
      kind: 'typed',
      text: parsed.text,
      mode: asMode(parsed.mode),
      event: asEvent(parsed.event),
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

function writeTypedFallback(key: string, draft: TypedDraftRecord): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(typedFallbackKey(key), JSON.stringify(draft));
  } catch {
    /* storage blocked or full — typed draft still lives in React state */
  }
}

function clearTypedFallback(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(typedFallbackKey(key));
  } catch {
    /* ignore */
  }
}

/* ------------------------------------------------------------------ */
/* Public API                                                          */
/* ------------------------------------------------------------------ */

/**
 * Load the saved draft for a key. Falls back to the localStorage typed draft
 * when IndexedDB is unavailable or empty. Never rejects.
 */
export async function loadDraft(key: string): Promise<DraftRecord | null> {
  try {
    const stored = await idbGet(key);
    if (stored) return stored;
  } catch {
    /* IndexedDB unavailable — fall through to typed fallback */
  }
  return readTypedFallback(key);
}

/**
 * Persist a draft. Typed drafts are also mirrored to localStorage; audio
 * drafts are skipped quietly if IndexedDB fails (no crash, no throw).
 */
export async function saveDraft(key: string, draft: DraftRecord): Promise<void> {
  if (draft.kind === 'typed') {
    writeTypedFallback(key, draft);
    try {
      await idbPut(key, draft);
    } catch {
      /* localStorage mirror already holds the typed text */
    }
    return;
  }
  try {
    await idbPut(key, draft);
    // A saved audio take supersedes any older typed fallback for this key.
    clearTypedFallback(key);
  } catch {
    /* IndexedDB unavailable or quota exceeded: audio draft is skipped gracefully. */
  }
}

/** Remove the draft (and the typed fallback) for a key. Never rejects. */
export async function deleteDraft(key: string): Promise<void> {
  clearTypedFallback(key);
  try {
    await idbDelete(key);
  } catch {
    /* ignore */
  }
}

/**
 * Wipe every local proof draft on this browser: all `elo:typed-draft:*` localStorage mirrors
 * and every record (typed + audio blobs) in the `elo-drafts` IndexedDB store.
 * Best-effort for shared-device sign-out/account deletion — never throws, never rejects.
 */
export async function clearAllDrafts(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      const keys: string[] = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (key === 'elo:typed-draft' || (typeof key === 'string' && key.startsWith('elo:typed-draft:'))) {
          keys.push(key);
        }
      }
      for (const key of keys) localStorage.removeItem(key);
    }
  } catch {
    /* localStorage blocked or unavailable */
  }

  try {
    if (typeof indexedDB === 'undefined') return;
    const db = await openDraftsDb();
    await new Promise<void>((resolve) => {
      try {
        if (!db.objectStoreNames.contains(DRAFTS_STORE)) {
          db.close();
          resolve();
          return;
        }
        const tx = db.transaction(DRAFTS_STORE, 'readwrite');
        tx.objectStore(DRAFTS_STORE).clear();
        const done = () => {
          try {
            db.close();
          } catch {
            /* ignore */
          }
          resolve();
        };
        tx.oncomplete = done;
        tx.onerror = done;
        tx.onabort = done;
      } catch {
        try {
          db.close();
        } catch {
          /* ignore */
        }
        resolve();
      }
    });
  } catch {
    /* IndexedDB unavailable, blocked, or failed to open */
  }
}
