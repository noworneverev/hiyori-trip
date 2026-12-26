import { Trip } from '../types/itinerary';

const DB_NAME = 'hiyori_db_v1';
const DB_VERSION = 2;

const STORE_TRIPS = 'trips';
const STORE_MEDIA = 'media';
const STORE_MEDIA_ORIGINALS = 'media_originals';
const STORE_SYNC_QUEUE = 'sync_queue';
const STORE_META = 'meta';

const MAX_MEDIA_CACHE_ENTRIES = 64;
const MAX_ORIGINAL_URL_CACHE_ENTRIES = 16;
const WARM_MEDIA_LIMIT = 12;

export interface MediaRecord {
  id: string;
  tripId: string;
  dataUrl: string;
  mimeType: string;
  byteSize: number;
  createdAt: number;
}

export interface MediaOriginalRecord {
  id: string;
  tripId: string;
  blob: Blob;
  mimeType: string;
  byteSize: number;
  createdAt: number;
}

export interface CachedOriginalUrlEntry {
  url: string;
  mimeType: string;
  byteSize: number;
}

export interface TombstoneMap {
  [id: string]: number;
}

// Bounded LRU RAM cache so resolved media:// images render instantly without risking iOS Safari OOM crashes
const memoryMediaCache = new Map<string, string>();
const memoryOriginalUrlCache = new Map<string, CachedOriginalUrlEntry>();

function revokeObjectUrlSafe(url?: string): void {
  if (url && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  }
}

export function getMemoryCachedOriginalUrl(mediaId: string): CachedOriginalUrlEntry | undefined {
  const hit = memoryOriginalUrlCache.get(mediaId);
  if (hit !== undefined) {
    memoryOriginalUrlCache.delete(mediaId);
    memoryOriginalUrlCache.set(mediaId, hit);
  }
  return hit;
}

function setMemoryCachedOriginalUrl(mediaId: string, entry: CachedOriginalUrlEntry): void {
  if (!mediaId || !entry.url) return;
  const existing = memoryOriginalUrlCache.get(mediaId);
  if (existing) {
    if (existing.url !== entry.url) revokeObjectUrlSafe(existing.url);
    memoryOriginalUrlCache.delete(mediaId);
  } else if (memoryOriginalUrlCache.size >= MAX_ORIGINAL_URL_CACHE_ENTRIES) {
    const oldestKey = memoryOriginalUrlCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = memoryOriginalUrlCache.get(oldestKey);
      revokeObjectUrlSafe(oldest?.url);
      memoryOriginalUrlCache.delete(oldestKey);
    }
  }
  memoryOriginalUrlCache.set(mediaId, entry);
}

function deleteMemoryCachedOriginalUrl(mediaId: string): void {
  const existing = memoryOriginalUrlCache.get(mediaId);
  if (existing) {
    revokeObjectUrlSafe(existing.url);
    memoryOriginalUrlCache.delete(mediaId);
  }
}

export function getMemoryCachedMedia(mediaId: string): string | undefined {
  const hit = memoryMediaCache.get(mediaId);
  if (hit !== undefined) {
    // Promote to most-recently-used
    memoryMediaCache.delete(mediaId);
    memoryMediaCache.set(mediaId, hit);
  }
  return hit;
}

export function setMemoryCachedMedia(mediaId: string, dataUrl: string): void {
  if (!mediaId || !dataUrl) return;
  if (memoryMediaCache.has(mediaId)) {
    memoryMediaCache.delete(mediaId);
  } else if (memoryMediaCache.size >= MAX_MEDIA_CACHE_ENTRIES) {
    const oldestKey = memoryMediaCache.keys().next().value;
    if (oldestKey !== undefined) {
      memoryMediaCache.delete(oldestKey);
    }
  }
  memoryMediaCache.set(mediaId, dataUrl);
}

export function clearMemoryMediaCache(): void {
  memoryMediaCache.clear();
  memoryOriginalUrlCache.forEach((entry) => revokeObjectUrlSafe(entry.url));
  memoryOriginalUrlCache.clear();
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
let tripsWriteChain: Promise<void> = Promise.resolve();
let queueWriteChain: Promise<void> = Promise.resolve();

function openDatabase(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = (event.target as IDBOpenDBRequest).result;

        if (!db.objectStoreNames.contains(STORE_TRIPS)) {
          db.createObjectStore(STORE_TRIPS, { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains(STORE_MEDIA)) {
          const mediaStore = db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
          mediaStore.createIndex('tripId', 'tripId', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS)) {
          const origStore = db.createObjectStore(STORE_MEDIA_ORIGINALS, { keyPath: 'id' });
          origStore.createIndex('tripId', 'tripId', { unique: false });
        }

        if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
          db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        // Crucial on iOS Safari PWA: OS may close idle IDB connections on backgrounding
        db.onclose = () => {
          dbPromise = null;
        };
        resolve(db);
      };

      request.onerror = () => {
        console.warn('[IndexedDB] Failed to open database, falling back:', request.error);
        dbPromise = null;
        resolve(null);
      };

      request.onblocked = () => {
        console.warn('[IndexedDB] Database upgrade blocked by another tab.');
        dbPromise = null;
        resolve(null);
      };
    } catch (err) {
      console.warn('[IndexedDB] Unavailable:', err);
      dbPromise = null;
      resolve(null);
    }
  });

  return dbPromise;
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T | null> {
  return new Promise(async (resolve) => {
    const db = await openDatabase();
    if (!db) {
      resolve(null);
      return;
    }

    let settled = false;
    const finish = (val: T | null) => {
      if (!settled) {
        settled = true;
        resolve(val);
      }
    };

    try {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const req = executor(store);
      let reqResult: T | null = null;

      if (req) {
        req.onsuccess = () => {
          reqResult = (req.result as T) ?? null;
          if (mode === 'readonly') {
            finish(reqResult);
          }
        };
        req.onerror = () => {
          console.warn(`[IndexedDB] Request error on ${storeName}:`, req.error);
          finish(null);
        };
      }

      // For readwrite transactions, wait until commit (tx.oncomplete) so QuotaExceededError aborts are caught accurately
      tx.oncomplete = () => finish(reqResult);
      const notifyIfQuota = (err: DOMException | null) => {
        if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('hiyori_storage_quota_warning'));
          }
        }
      };
      tx.onerror = () => {
        notifyIfQuota(tx.error);
        console.warn(`[IndexedDB] Transaction error on ${storeName}:`, tx.error);
        finish(null);
      };
      tx.onabort = () => {
        notifyIfQuota(tx.error);
        console.warn(`[IndexedDB] Transaction aborted on ${storeName}:`, tx.error);
        finish(null);
      };
    } catch (err: any) {
      if (err?.name === 'InvalidStateError') {
        dbPromise = null;
      }
      console.warn(`[IndexedDB] Exception on ${storeName}:`, err);
      finish(null);
    }
  });
}

// ---------- Trips Store ----------

/**
 * Returns all trips in IndexedDB, or `null` if IndexedDB failed to open/read.
 * Distinguishing `null` (error) from `[]` (genuinely empty) prevents callers from wiping IDB on transient errors.
 */
export async function idbGetAllTrips(): Promise<Trip[] | null> {
  const result = await runTx<Trip[]>(STORE_TRIPS, 'readonly', (store) => store.getAll());
  return Array.isArray(result) ? result : null;
}

export function idbSaveAllTrips(trips: Trip[]): Promise<void> {
  const snapshot = (trips || []).filter((t) => Boolean(t && t.id));
  const keepIds = new Set(snapshot.map((t) => t.id));
  tripsWriteChain = tripsWriteChain
    .then(async () => {
      const db = await openDatabase();
      if (!db) return;

      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_TRIPS, 'readwrite');
          const store = tx.objectStore(STORE_TRIPS);
          const keysReq = store.getAllKeys();
          keysReq.onsuccess = () => {
            const existingKeys = Array.isArray(keysReq.result) ? keysReq.result : [];
            for (const key of existingKeys) {
              if (!keepIds.has(String(key))) {
                store.delete(key);
              }
            }
            for (const t of snapshot) {
              store.put(t);
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => {
            if (tx.error?.name === 'QuotaExceededError' && typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('hiyori_storage_quota_warning'));
            }
            console.warn('[IndexedDB] Failed to save trips batch:', tx.error);
            resolve();
          };
          tx.onabort = () => {
            if (tx.error?.name === 'QuotaExceededError' && typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('hiyori_storage_quota_warning'));
            }
            console.warn('[IndexedDB] Save trips batch aborted:', tx.error);
            resolve();
          };
        } catch (err: any) {
          if (err?.name === 'InvalidStateError') dbPromise = null;
          console.warn('[IndexedDB] Save trips exception:', err);
          resolve();
        }
      });
    })
    .catch(() => {});

  return tripsWriteChain;
}

export async function idbPutTrip(trip: Trip): Promise<void> {
  if (!trip || !trip.id) return;
  await runTx(STORE_TRIPS, 'readwrite', (store) => store.put(trip));
}

export async function idbDeleteTrip(tripId: string): Promise<void> {
  if (!tripId) return;
  await runTx(STORE_TRIPS, 'readwrite', (store) => store.delete(tripId));
}

// ---------- Media Store ----------

export async function idbSaveMedia(record: MediaRecord): Promise<boolean> {
  if (!record || !record.id || !record.dataUrl) return false;
  // Populate RAM cache ONLY after IndexedDB commits so QuotaExceededError aborts never mask unsaved photos
  const res = await runTx(STORE_MEDIA, 'readwrite', (store) => store.put(record));
  if (res !== null) {
    setMemoryCachedMedia(record.id, record.dataUrl);
    return true;
  }
  return false;
}

export async function idbGetMedia(mediaId: string): Promise<MediaRecord | null> {
  if (!mediaId) return null;
  const rec = await runTx<MediaRecord>(STORE_MEDIA, 'readonly', (store) => store.get(mediaId));
  if (rec?.dataUrl) {
    setMemoryCachedMedia(mediaId, rec.dataUrl);
  }
  return rec;
}

export async function idbGetMediaByTrip(tripId: string): Promise<MediaRecord[]> {
  const db = await openDatabase();
  if (!db || !tripId) return [];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);
      const index = store.index('tripId');
      const req = index.getAll(IDBKeyRange.only(tripId));
      req.onsuccess = () => {
        const list = Array.isArray(req.result) ? (req.result as MediaRecord[]) : [];
        // Warm up to a bounded slice only to keep memory tight
        for (const rec of list.slice(0, WARM_MEDIA_LIMIT)) {
          if (rec?.id && rec?.dataUrl) {
            setMemoryCachedMedia(rec.id, rec.dataUrl);
          }
        }
        resolve(list);
      };
      req.onerror = () => resolve([]);
      tx.onabort = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function idbDeleteMedia(mediaId: string): Promise<void> {
  if (!mediaId) return;
  memoryMediaCache.delete(mediaId);
  deleteMemoryCachedOriginalUrl(mediaId);
  await runTx(STORE_MEDIA, 'readwrite', (store) => store.delete(mediaId));
  await idbDeleteOriginal(mediaId);
}

export async function idbDeleteMediaByTrip(tripId: string): Promise<void> {
  const records = await idbGetMediaByTrip(tripId);
  const db = await openDatabase();
  if (db && records.length > 0) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_MEDIA, 'readwrite');
        const store = tx.objectStore(STORE_MEDIA);
        for (const rec of records) {
          memoryMediaCache.delete(rec.id);
          store.delete(rec.id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  await idbDeleteOriginalsByTrip(tripId);
}

export async function idbGetAllMediaIds(): Promise<string[]> {
  const keys = await runTx<IDBValidKey[]>(STORE_MEDIA, 'readonly', (store) => store.getAllKeys());
  if (!Array.isArray(keys)) return [];
  return keys.map((k) => String(k)).filter(Boolean);
}

export async function idbDeleteMediaBatch(mediaIds: string[]): Promise<void> {
  if (!mediaIds || mediaIds.length === 0) return;
  const db = await openDatabase();
  if (!db) return;

  const hasOriginals = db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS);
  const stores = hasOriginals ? [STORE_MEDIA, STORE_MEDIA_ORIGINALS] : [STORE_MEDIA];

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(stores, 'readwrite');
      const mediaStore = tx.objectStore(STORE_MEDIA);
      const origStore = hasOriginals ? tx.objectStore(STORE_MEDIA_ORIGINALS) : null;
      for (const id of mediaIds) {
        if (!id) continue;
        memoryMediaCache.delete(id);
        deleteMemoryCachedOriginalUrl(id);
        mediaStore.delete(id);
        origStore?.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

// ---------- Original Quality Blob Store (Local Lossless Originals) ----------

export async function idbSaveOriginalBlob(record: MediaOriginalRecord): Promise<boolean> {
  if (!record || !record.id || !record.blob) return false;
  deleteMemoryCachedOriginalUrl(record.id);
  const db = await openDatabase();
  if (!db || !db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS)) return false;
  const res = await runTx(STORE_MEDIA_ORIGINALS, 'readwrite', (store) => store.put(record));
  return res !== null;
}

export async function idbGetOriginalBlob(mediaId: string): Promise<MediaOriginalRecord | null> {
  if (!mediaId) return null;
  const db = await openDatabase();
  if (!db || !db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS)) return null;
  return runTx<MediaOriginalRecord>(STORE_MEDIA_ORIGINALS, 'readonly', (store) => store.get(mediaId));
}

export async function idbGetOriginalObjectUrl(mediaId: string): Promise<CachedOriginalUrlEntry | null> {
  if (!mediaId || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const cached = getMemoryCachedOriginalUrl(mediaId);
  if (cached) return cached;

  const rec = await idbGetOriginalBlob(mediaId);
  if (!rec?.blob) return null;
  const url = URL.createObjectURL(rec.blob);
  const entry: CachedOriginalUrlEntry = {
    url,
    mimeType: rec.mimeType || rec.blob.type || 'image/jpeg',
    byteSize: rec.byteSize || rec.blob.size || 0,
  };
  setMemoryCachedOriginalUrl(mediaId, entry);
  return entry;
}

export async function idbDeleteOriginal(mediaId: string): Promise<void> {
  if (!mediaId) return;
  deleteMemoryCachedOriginalUrl(mediaId);
  const db = await openDatabase();
  if (!db || !db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS)) return;
  await runTx(STORE_MEDIA_ORIGINALS, 'readwrite', (store) => store.delete(mediaId));
}

export async function idbGetAllOriginalIds(): Promise<string[]> {
  const db = await openDatabase();
  if (!db || !db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS)) return [];
  const keys = await runTx<IDBValidKey[]>(STORE_MEDIA_ORIGINALS, 'readonly', (store) => store.getAllKeys());
  if (!Array.isArray(keys)) return [];
  return keys.map((k) => String(k)).filter(Boolean);
}

export async function idbDeleteOriginalsBatch(mediaIds: string[]): Promise<void> {
  if (!mediaIds || mediaIds.length === 0) return;
  const db = await openDatabase();
  if (!db || !db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS)) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA_ORIGINALS, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA_ORIGINALS);
      for (const id of mediaIds) {
        if (!id) continue;
        deleteMemoryCachedOriginalUrl(id);
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbDeleteOriginalsByTrip(tripId: string): Promise<void> {
  if (!tripId) return;
  const db = await openDatabase();
  if (!db || !db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS)) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA_ORIGINALS, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA_ORIGINALS);
      const index = store.index('tripId');
      const req = index.openKeyCursor(IDBKeyRange.only(tripId));
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        const id = String(cursor.primaryKey);
        deleteMemoryCachedOriginalUrl(id);
        store.delete(cursor.primaryKey);
        cursor.continue();
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Lightly warms only up to WARM_MEDIA_LIMIT records using a cursor (preventing iOS Safari OOM on startup).
 */
export async function idbWarmMediaCache(): Promise<void> {
  const db = await openDatabase();
  if (!db) return;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);
      const req = store.openCursor();
      let warmed = 0;

      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor || warmed >= WARM_MEDIA_LIMIT) {
          resolve();
          return;
        }
        const rec = cursor.value as MediaRecord;
        if (rec?.id && rec?.dataUrl) {
          setMemoryCachedMedia(rec.id, rec.dataUrl);
          warmed++;
        }
        cursor.continue();
      };
      req.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Streams media sizes via cursor so computing storage usage never allocates every photo into RAM at once.
 */
export async function idbGetStorageStats(): Promise<{
  totalBytes: number;
  mediaCount: number;
  tripsCount: number;
}> {
  const trips = (await idbGetAllTrips()) || [];
  const tripsBytes = new Blob([JSON.stringify(trips)]).size;

  const db = await openDatabase();
  if (!db) {
    return { totalBytes: tripsBytes, mediaCount: 0, tripsCount: trips.length };
  }

  const mediaStats = await new Promise<{ count: number; bytes: number }>((resolve) => {
    try {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const store = tx.objectStore(STORE_MEDIA);
      const req = store.openCursor();
      let count = 0;
      let bytes = 0;

      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          resolve({ count, bytes });
          return;
        }
        const rec = cursor.value as MediaRecord;
        count++;
        bytes += rec?.byteSize || (rec?.dataUrl ? rec.dataUrl.length : 0);
        cursor.continue();
      };
      req.onerror = () => resolve({ count: 0, bytes: 0 });
      tx.onabort = () => resolve({ count: 0, bytes: 0 });
    } catch {
      resolve({ count: 0, bytes: 0 });
    }
  });

  const originalsBytes = db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS)
    ? await new Promise<number>((resolve) => {
        try {
          const tx = db.transaction(STORE_MEDIA_ORIGINALS, 'readonly');
          const store = tx.objectStore(STORE_MEDIA_ORIGINALS);
          const req = store.openCursor();
          let bytes = 0;

          req.onsuccess = () => {
            const cursor = req.result;
            if (!cursor) {
              resolve(bytes);
              return;
            }
            const rec = cursor.value as MediaOriginalRecord;
            bytes += rec?.byteSize || rec?.blob?.size || 0;
            cursor.continue();
          };
          req.onerror = () => resolve(0);
          tx.onabort = () => resolve(0);
        } catch {
          resolve(0);
        }
      })
    : 0;

  return {
    totalBytes: tripsBytes + mediaStats.bytes + originalsBytes,
    mediaCount: mediaStats.count,
    tripsCount: trips.length,
  };
}

// ---------- Sync Queue Store ----------

export async function idbGetSyncQueue<T = any>(): Promise<T[] | null> {
  const res = await runTx<T[]>(STORE_SYNC_QUEUE, 'readonly', (store) => store.getAll());
  return Array.isArray(res) ? res : null;
}

export function idbSaveSyncQueue<T extends { id: string }>(items: T[]): Promise<void> {
  const snapshot = (items || []).filter((item) => Boolean(item && item.id));
  const keepIds = new Set(snapshot.map((item) => item.id));
  queueWriteChain = queueWriteChain
    .then(async () => {
      const db = await openDatabase();
      if (!db) return;

      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_SYNC_QUEUE, 'readwrite');
          const store = tx.objectStore(STORE_SYNC_QUEUE);
          const keysReq = store.getAllKeys();
          keysReq.onsuccess = () => {
            const existingKeys = Array.isArray(keysReq.result) ? keysReq.result : [];
            for (const key of existingKeys) {
              if (!keepIds.has(String(key))) {
                store.delete(key);
              }
            }
            for (const item of snapshot) {
              store.put(item);
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch (err: any) {
          if (err?.name === 'InvalidStateError') dbPromise = null;
          resolve();
        }
      });
    })
    .catch(() => {});

  return queueWriteChain;
}

// ---------- Meta Store (Tombstones & Flags) ----------

export async function idbGetMeta<T = any>(key: string): Promise<T | null> {
  const rec = await runTx<{ key: string; value: T }>(STORE_META, 'readonly', (store) =>
    store.get(key)
  );
  return rec ? rec.value : null;
}

export async function idbSetMeta<T = any>(key: string, value: T): Promise<void> {
  await runTx(STORE_META, 'readwrite', (store) => store.put({ key, value }));
}

export async function idbClearAll(): Promise<void> {
  clearMemoryMediaCache();
  const db = await openDatabase();
  if (!db) return;

  const stores = [
    STORE_TRIPS,
    STORE_MEDIA,
    ...(db.objectStoreNames.contains(STORE_MEDIA_ORIGINALS) ? [STORE_MEDIA_ORIGINALS] : []),
    STORE_SYNC_QUEUE,
    STORE_META,
  ];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(stores, 'readwrite');
      stores.forEach((s) => tx.objectStore(s).clear());
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
