import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAllDrafts } from '@/components/recorder/drafts';

type FakeStorage = {
  get length(): number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
};

function fakeLocalStorage(initial: Record<string, string>): { storage: FakeStorage; snapshot: () => Record<string, string> } {
  const map = new Map(Object.entries(initial));
  const storage: FakeStorage = {
    get length() {
      return map.size;
    },
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key) {
      return map.has(key) ? (map.get(key) as string) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
  return { storage, snapshot: () => Object.fromEntries(map) };
}

interface FakeIdbOptions {
  failOpen?: boolean;
  blocked?: boolean;
  missingStore?: boolean;
  transactionThrows?: boolean;
}

function fakeIndexedDb(options: FakeIdbOptions = {}) {
  const calls = {
    opened: [] as Array<{ name: string; version: number | undefined }>,
    transactions: [] as string[],
    cleared: 0,
    closed: 0,
  };

  const db = {
    objectStoreNames: {
      contains: (name: string) => !options.missingStore && name === 'drafts',
    },
    createObjectStore(name: string) {
      return { name };
    },
    transaction(store: string, mode: string) {
      calls.transactions.push(`${store}:${mode}`);
      if (options.transactionThrows) throw new Error('transaction blocked');
      const tx: {
        oncomplete: (() => void) | null;
        onerror: (() => void) | null;
        onabort: (() => void) | null;
        objectStore: (name: string) => { clear: () => void };
      } = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore(name: string) {
          return {
            clear() {
              expect(name).toBe('drafts');
              calls.cleared += 1;
              setTimeout(() => tx.oncomplete?.(), 0);
            },
          };
        },
      };
      return tx;
    },
    close() {
      calls.closed += 1;
    },
  };

  const factory = {
    open(name: string, version?: number) {
      calls.opened.push({ name, version });
      const request: {
        result: typeof db;
        error: Error;
        onupgradeneeded: (() => void) | null;
        onsuccess: (() => void) | null;
        onerror: (() => void) | null;
        onblocked: (() => void) | null;
      } = {
        result: db,
        error: new Error('open failed'),
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      setTimeout(() => {
        if (options.failOpen) request.onerror?.();
        else if (options.blocked) request.onblocked?.();
        else {
          // An existing DB with no store skips the version-1 upgrade path.
          if (!options.missingStore) request.onupgradeneeded?.();
          request.onsuccess?.();
        }
      }, 0);
      return request;
    },
  };

  return { factory, calls };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('clearAllDrafts', () => {
  it('removes every typed-draft mirror and clears the elo-drafts IndexedDB store', async () => {
    const { storage, snapshot } = fakeLocalStorage({
      'elo:typed-draft:checkin-1': '{"kind":"typed","text":"private proof"}',
      'elo:typed-draft:checkin-2': '{"kind":"typed","text":"another draft"}',
      'elo:typed-draft': '{"kind":"typed","text":"legacy key"}',
      'elo-ollie-muted': '1',
      'elo-onboarding-chat-draft': '{"text":"keep for Settings helper"}',
      'unrelated': 'value',
    });
    const idb = fakeIndexedDb();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('indexedDB', idb.factory);

    await expect(clearAllDrafts()).resolves.toBeUndefined();

    expect(snapshot()).toEqual({
      'elo-ollie-muted': '1',
      'elo-onboarding-chat-draft': '{"text":"keep for Settings helper"}',
      'unrelated': 'value',
    });
    expect(idb.calls.opened).toEqual([{ name: 'elo-drafts', version: 1 }]);
    expect(idb.calls.transactions).toEqual(['drafts:readwrite']);
    expect(idb.calls.cleared).toBe(1);
    expect(idb.calls.closed).toBe(1);
  });

  it('keeps unrelated localStorage keys when no drafts exist and resolves when browser APIs are unavailable', async () => {
    const { storage, snapshot } = fakeLocalStorage({ 'elo-ollie-muted': '1' });
    const idb = fakeIndexedDb();
    vi.stubGlobal('localStorage', storage);
    vi.stubGlobal('indexedDB', idb.factory);
    await clearAllDrafts();
    expect(snapshot()).toEqual({ 'elo-ollie-muted': '1' });
    expect(idb.calls.cleared).toBe(1);

    vi.stubGlobal('localStorage', undefined);
    vi.stubGlobal('indexedDB', undefined);
    await expect(clearAllDrafts()).resolves.toBeUndefined();
  });

  it('never rejects when IndexedDB open fails or is blocked, or localStorage throws', async () => {
    const throwingStorage = {
      get length(): number {
        throw new Error('storage blocked');
      },
      key(): string | null {
        throw new Error('storage blocked');
      },
      getItem(): string | null {
        return null;
      },
      setItem() {},
      removeItem() {},
      clear() {},
    };
    vi.stubGlobal('localStorage', throwingStorage);

    for (const idb of [fakeIndexedDb({ failOpen: true }), fakeIndexedDb({ blocked: true })]) {
      vi.stubGlobal('indexedDB', idb.factory);
      await expect(clearAllDrafts()).resolves.toBeUndefined();
      expect(idb.calls.cleared).toBe(0);
    }
  });

  it('closes the database cleanly when the store is missing or the transaction throws', async () => {
    const { storage, snapshot } = fakeLocalStorage({ 'elo:typed-draft:x': 'draft' });
    vi.stubGlobal('localStorage', storage);

    const missing = fakeIndexedDb({ missingStore: true });
    vi.stubGlobal('indexedDB', missing.factory);
    await expect(clearAllDrafts()).resolves.toBeUndefined();
    expect(snapshot()).toEqual({});
    expect(missing.calls.transactions).toEqual([]);
    expect(missing.calls.closed).toBe(1);

    const broken = fakeIndexedDb({ transactionThrows: true });
    vi.stubGlobal('indexedDB', broken.factory);
    await expect(clearAllDrafts()).resolves.toBeUndefined();
    expect(broken.calls.cleared).toBe(0);
    expect(broken.calls.closed).toBe(1);
  });
});
