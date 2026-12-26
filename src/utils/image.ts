import { Trip } from '../types/itinerary';
import {
  tryUploadFileToExternalImageHostDetailed,
  tryUploadToExternalImageHost,
  tryUploadToExternalImageHostDetailed,
} from './cloudImageHost';
import {
  MediaRecord,
  getMemoryCachedMedia,
  idbDeleteMediaBatch,
  idbDeleteOriginalsBatch,
  idbGetAllMediaIds,
  idbGetAllOriginalIds,
  idbGetAllTrips,
  idbGetMedia,
  idbGetOriginalBlob,
  idbGetOriginalObjectUrl,
  idbSaveMedia,
  idbSaveOriginalBlob,
  setMemoryCachedMedia,
} from './indexedDb';

/**
 * Client-side image utility for travel photos, receipts, booking vouchers, and attachments.
 * Supports single-decode EXIF orientation handling, white-canvas alpha fill, 2K high-detail
 * WebP adaptive encoding (safely under Firestore 880KB sync guard), local lossless original
 * Blob retention in IndexedDB, direct original File upload to Cloudflare R2 / Cloudinary,
 * and authoritative IndexedDB GC.
 */

export const MEDIA_PREFIX = 'media://';
const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024; // 25MB raw upload guard
const ALLOWED_IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;
const PHOTO_TARGET_BASE64_CHARS = 680000; // ~510 KB binary 2K WebP (safely under Firestore 880KB guard)
const COMPACT_TARGET_BASE64_CHARS = 380000; // ~285 KB binary for receipts / vouchers

let cachedWebpSupport: boolean | null = null;
function supportsCanvasWebp(): boolean {
  if (cachedWebpSupport !== null) return cachedWebpSupport;
  if (typeof document === 'undefined') {
    cachedWebpSupport = false;
    return false;
  }
  try {
    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    cachedWebpSupport = c.toDataURL('image/webp', 0.8).startsWith('data:image/webp');
  } catch {
    cachedWebpSupport = false;
  }
  return cachedWebpSupport;
}

export type CloudMediaResolverFn = (
  mediaId: string,
  hint?: { tripId?: string; ownerId?: string; collabId?: string }
) => Promise<string | null>;

let registeredCloudMediaResolver: CloudMediaResolverFn | null = null;

export function registerCloudMediaResolver(fn: CloudMediaResolverFn): void {
  registeredCloudMediaResolver = fn;
}

export function isMediaRef(src?: string | null): src is string {
  return typeof src === 'string' && src.startsWith(MEDIA_PREFIX);
}

export function extractMediaId(src: string): string {
  return src.startsWith(MEDIA_PREFIX) ? src.slice(MEDIA_PREFIX.length) : src;
}

export function createMediaId(): string {
  const ts = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `m_${ts}_${rand}`;
}

export function isInlineDataImage(src?: string | null): src is string {
  return typeof src === 'string' && src.startsWith('data:image/');
}

export function getCachedMediaDisplaySrc(src?: string | null): string {
  if (!src) return '';
  if (!isMediaRef(src)) return src;
  const mediaId = extractMediaId(src);
  return getMemoryCachedMedia(mediaId) || '';
}

export function validateImageFile(file: File): string | null {
  if (!file) {
    return '未選取任何檔案';
  }
  const hasImageMime = Boolean(file.type && file.type.startsWith('image/'));
  const hasImageExt = ALLOWED_IMAGE_EXT_REGEX.test(file.name || '');
  if (!hasImageMime && !hasImageExt) {
    return `檔案「${file.name}」不是有效的圖片格式，請選擇 JPG、PNG 或 WebP 圖片。`;
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `圖片「${file.name}」過大（${mb} MB），請選擇 25MB 以內的相片。`;
  }
  return null;
}

export interface CompressedImageResult {
  dataUrl: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
}

function renderSourceToEncodedImage(
  source: ImageBitmap | HTMLImageElement,
  srcWidth: number,
  srcHeight: number,
  maxDimension: number,
  initialQuality: number,
  targetBase64Chars: number
): CompressedImageResult {
  let width = Math.max(1, srcWidth);
  let height = Math.max(1, srcHeight);

  if (width > maxDimension || height > maxDimension) {
    if (width > height) {
      height = Math.max(1, Math.round((height * maxDimension) / width));
      width = maxDimension;
    } else {
      width = Math.max(1, Math.round((width * maxDimension) / height));
      height = maxDimension;
    }
  }

  const minDimension = Math.min(maxDimension, maxDimension <= 1440 ? 960 : 1440);
  const minQuality = maxDimension <= 1440 ? 0.65 : 0.76;

  const canvas = document.createElement('canvas');
  let q = initialQuality;
  let dataUrl = '';
  const preferWebp = supportsCanvasWebp();

  try {
    // Gentle adaptive encoding keeps 2K photos crisp while staying safely inside Firestore's 880KB guard
    for (let attempt = 0; attempt < 5; attempt++) {
      canvas.width = Math.max(1, width);
      canvas.height = Math.max(1, height);
      const ctx = canvas.getContext('2d');
      if (!ctx) break;

      // White background prevents transparent PNG/WebP from turning solid black
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(source, 0, 0, canvas.width, canvas.height);

      if (preferWebp) {
        const webpUrl = canvas.toDataURL('image/webp', q);
        const jpegUrl = webpUrl.length > targetBase64Chars ? canvas.toDataURL('image/jpeg', q) : '';
        dataUrl = jpegUrl && jpegUrl.length < webpUrl.length ? jpegUrl : webpUrl;
      } else {
        dataUrl = canvas.toDataURL('image/jpeg', q);
      }

      if (dataUrl.length <= targetBase64Chars) {
        break;
      }
      if (q > minQuality) {
        q = Math.max(minQuality, Number((q - 0.04).toFixed(2)));
      }
      if (Math.max(width, height) > minDimension) {
        const nextScale = 0.88;
        width = Math.max(minDimension, Math.round(width * nextScale));
        height = Math.max(minDimension, Math.round(height * nextScale));
      } else if (q <= minQuality) {
        // Hard safety fallback so an ultra-noisy image never exceeds Firestore's 880KB limit
        if (dataUrl.length <= 840000) break;
        width = Math.max(960, Math.round(width * 0.85));
        height = Math.max(960, Math.round(height * 0.85));
        q = Math.max(0.66, Number((q - 0.05).toFixed(2)));
      }
    }
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }

  return {
    dataUrl,
    width,
    height,
    originalWidth: srcWidth,
    originalHeight: srcHeight,
  };
}

/**
 * Single-decode image compression returning both the WebP/JPEG data URL and original dimensions
 * (prevents double 48MP bitmap RAM spikes on iOS Safari).
 */
export async function compressImageFileWithMeta(
  file: File,
  maxWidth = 2048,
  quality = 0.88,
  targetBase64Chars?: number
): Promise<CompressedImageResult> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const effectiveTarget =
    typeof targetBase64Chars === 'number' && targetBase64Chars > 0
      ? targetBase64Chars
      : maxWidth <= 1440
      ? COMPACT_TARGET_BASE64_CHARS
      : PHOTO_TARGET_BASE64_CHARS;

  if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
    let bitmap: ImageBitmap | null = null;
    try {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        bitmap = await createImageBitmap(file);
      }
      const result = renderSourceToEncodedImage(
        bitmap,
        bitmap.width,
        bitmap.height,
        maxWidth,
        quality,
        effectiveTarget
      );
      if (result.dataUrl) {
        return result;
      }
    } catch {
      // Fallback to HTMLImageElement
    } finally {
      if (bitmap) {
        try {
          bitmap.close();
        } catch {}
      }
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      const isHeic = /\.(heic|heif)$/i.test(file.name || '') || /heic|heif/i.test(file.type || '');
      reject(
        new Error(
          isHeic
            ? `瀏覽器不支援直接解碼 HEIC 檔案「${file.name}」，建議於 iOS Safari 上傳或先轉存為 JPG。`
            : `無法讀取圖片「${file.name}」，檔案可能已損毀或不支援該格式。`
        )
      );
    };

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const naturalW = img.naturalWidth || img.width;
      const naturalH = img.naturalHeight || img.height;
      const result = renderSourceToEncodedImage(
        img,
        naturalW,
        naturalH,
        maxWidth,
        quality,
        effectiveTarget
      );
      img.src = '';
      if (!result.dataUrl) {
        reject(new Error(`圖片「${file.name}」處理失敗，請改選其他照片。`));
        return;
      }
      resolve(result);
    };

    img.src = objectUrl;
  });
}

export const compressImageFile = async (
  file: File,
  maxWidth = 2048,
  quality = 0.88
): Promise<string> => {
  const result = await compressImageFileWithMeta(file, maxWidth, quality);
  return result.dataUrl;
};

export async function getImageDimensions(
  file: File
): Promise<{ width: number; height: number } | null> {
  if (!file) return null;
  if (typeof window !== 'undefined' && 'createImageBitmap' in window) {
    let bitmap: ImageBitmap | null = null;
    try {
      try {
        bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        bitmap = await createImageBitmap(file);
      }
      const dims = { width: bitmap.width, height: bitmap.height };
      if (dims.width > 0 && dims.height > 0) return dims;
    } catch {
      // Fallback to Image
    } finally {
      if (bitmap) {
        try {
          bitmap.close();
        } catch {}
      }
    }
  }
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const dims =
        img.width > 0 && img.height > 0 ? { width: img.width, height: img.height } : null;
      URL.revokeObjectURL(objectUrl);
      img.src = '';
      resolve(dims);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(null);
    };
    img.src = objectUrl;
  });
}

export async function storeImageAsMediaRef(
  tripId: string,
  dataUrl: string,
  options?: { allowExternalHost?: boolean }
): Promise<string> {
  if (!isInlineDataImage(dataUrl)) return dataUrl;

  // Upload to external public CDN only when explicitly permitted (disabled for private vouchers/receipts)
  if (options?.allowExternalHost !== false) {
    const hostedUrl = await tryUploadToExternalImageHost(tripId, dataUrl);
    if (hostedUrl) {
      return hostedUrl;
    }
  }

  const id = createMediaId();
  const mimeMatch = dataUrl.match(/^data:([^;]+);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/webp';
  const record: MediaRecord = {
    id,
    tripId: tripId || 'global',
    dataUrl,
    mimeType,
    byteSize: dataUrl.length,
    createdAt: Date.now(),
  };
  await idbSaveMedia(record);
  return `${MEDIA_PREFIX}${id}`;
}

export interface StorePhotoResult {
  ref: string;
  uploadedToExternal: boolean;
  externalError?: string;
  fellBackToCompressedExternal?: boolean;
}

/**
 * Stores a travel photo while preserving original quality and surfacing detailed external host status:
 * 1. If Cloudinary or Cloudflare R2 is configured, uploads the untouched raw File directly.
 *    If the raw file fails due to host size cap (e.g. >10 MB), falls back to uploading crisp 2K WebP.
 * 2. Otherwise (or if external upload fails), saves the crisp 2K WebP locally for sync AND retains
 *    the raw File Blob in IndexedDB `media_originals` so opening on this device renders original quality.
 */
export async function storePhotoWithOriginalDetailed(
  tripId: string,
  file: File | undefined,
  compressedDataUrl: string
): Promise<StorePhotoResult> {
  let externalError: string | undefined;

  if (file) {
    const rawResult = await tryUploadFileToExternalImageHostDetailed(tripId, file);
    if (rawResult.url) {
      return { ref: rawResult.url, uploadedToExternal: true };
    }
    externalError = rawResult.error;

    // Only attempt compressed fallback on Cloudinary/R2 if the error wasn't an auth/preset config error
    // (or try compressed when file size exceeded limit)
    const isLikelySizeOrFormatError =
      Boolean(file.size > 9 * 1024 * 1024) ||
      Boolean(externalError && externalError.includes('上限'));
    if (isLikelySizeOrFormatError && isInlineDataImage(compressedDataUrl)) {
      const compressedResult = await tryUploadToExternalImageHostDetailed(tripId, compressedDataUrl);
      if (compressedResult.url) {
        return {
          ref: compressedResult.url,
          uploadedToExternal: true,
          fellBackToCompressedExternal: true,
        };
      }
      externalError = compressedResult.error || externalError;
    }
  }

  if (!isInlineDataImage(compressedDataUrl)) {
    return { ref: compressedDataUrl, uploadedToExternal: false, externalError };
  }

  const id = createMediaId();
  const mimeMatch = compressedDataUrl.match(/^data:([^;]+);/);
  const mimeType = mimeMatch ? mimeMatch[1] : 'image/webp';
  const now = Date.now();
  const safeTripId = tripId || 'global';

  await idbSaveMedia({
    id,
    tripId: safeTripId,
    dataUrl: compressedDataUrl,
    mimeType,
    byteSize: compressedDataUrl.length,
    createdAt: now,
  });

  if (file && file.size > 0 && file.size <= MAX_IMAGE_FILE_BYTES) {
    try {
      await idbSaveOriginalBlob({
        id,
        tripId: safeTripId,
        blob: file,
        mimeType: file.type || 'image/jpeg',
        byteSize: file.size,
        createdAt: now,
      });
    } catch (err) {
      // Never block photo saving if device IndexedDB quota is tight
      console.warn('[Media] Local original Blob save skipped:', err);
    }
  }

  return {
    ref: `${MEDIA_PREFIX}${id}`,
    uploadedToExternal: false,
    externalError,
  };
}

export async function storePhotoWithOriginal(
  tripId: string,
  file: File,
  compressedDataUrl: string
): Promise<string> {
  const res = await storePhotoWithOriginalDetailed(tripId, file, compressedDataUrl);
  return res.ref;
}

export interface LocalOriginalMediaInfo {
  url: string;
  mimeType: string;
  byteSize: number;
  canDisplayInImg: boolean;
}

export async function resolveOriginalMediaObjectUrl(
  src?: string | null
): Promise<LocalOriginalMediaInfo | null> {
  if (!src || !isMediaRef(src)) return null;
  const mediaId = extractMediaId(src);
  if (!mediaId) return null;
  const entry = await idbGetOriginalObjectUrl(mediaId);
  if (!entry?.url) return null;
  const isHeic = /heic|heif/i.test(entry.mimeType);
  return {
    ...entry,
    canDisplayInImg: !isHeic,
  };
}

export async function downloadLocalOriginalMedia(
  src: string,
  filename: string
): Promise<boolean> {
  if (!src || !isMediaRef(src) || typeof document === 'undefined') return false;
  const mediaId = extractMediaId(src);
  const rec = await idbGetOriginalBlob(mediaId);
  if (!rec?.blob) return false;

  const blobUrl = URL.createObjectURL(rec.blob);
  try {
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    return true;
  } finally {
    window.setTimeout(() => {
      try {
        URL.revokeObjectURL(blobUrl);
      } catch {}
    }, 3000);
  }
}

export async function resolveMediaSrc(
  src: string,
  hint?: { tripId?: string; ownerId?: string; collabId?: string }
): Promise<string> {
  if (!src) return '';
  if (!isMediaRef(src)) return src;

  const mediaId = extractMediaId(src);
  const ramHit = getMemoryCachedMedia(mediaId);
  if (ramHit) return ramHit;

  const idbRec = await idbGetMedia(mediaId);
  if (idbRec?.dataUrl) {
    setMemoryCachedMedia(mediaId, idbRec.dataUrl);
    return idbRec.dataUrl;
  }

  if (registeredCloudMediaResolver) {
    try {
      const remoteDataUrl = await registeredCloudMediaResolver(mediaId, hint);
      if (remoteDataUrl) {
        const mimeMatch = remoteDataUrl.match(/^data:([^;]+);/);
        setMemoryCachedMedia(mediaId, remoteDataUrl);
        await idbSaveMedia({
          id: mediaId,
          tripId: hint?.tripId || 'remote',
          dataUrl: remoteDataUrl,
          mimeType: mimeMatch ? mimeMatch[1] : 'image/jpeg',
          byteSize: remoteDataUrl.length,
          createdAt: Date.now(),
        });
        return remoteDataUrl;
      }
    } catch (err) {
      console.warn('[Media] Cloud media fetch failed:', mediaId, err);
    }
  }

  return '';
}

/**
 * Offload any inline Base64 images inside a Trip into IndexedDB + deduplicate identical payloads
 * so JSON re-imports never duplicate spot & memory photos into two separate IDs.
 */
export async function extractInlineImagesToMediaRefs(
  trip: Trip
): Promise<{ trip: Trip; extractedRecords: MediaRecord[] }> {
  const extractedRecords: MediaRecord[] = [];
  const dedupMap = new Map<string, string>(); // exact dataUrl -> media://id
  let changed = false;

  const convertIfInline = async (src?: string): Promise<string | undefined> => {
    if (!src) return src;
    if (!isInlineDataImage(src)) return src;
    changed = true;
    const existingRef = dedupMap.get(src);
    if (existingRef) return existingRef;

    const id = createMediaId();
    const mimeMatch = src.match(/^data:([^;]+);/);
    const rec: MediaRecord = {
      id,
      tripId: trip.id,
      dataUrl: src,
      mimeType: mimeMatch ? mimeMatch[1] : 'image/jpeg',
      byteSize: src.length,
      createdAt: Date.now(),
    };
    const ref = `${MEDIA_PREFIX}${id}`;
    dedupMap.set(src, ref);
    extractedRecords.push(rec);
    await idbSaveMedia(rec);
    return ref;
  };

  const nextDays = await Promise.all(
    (trip.days || []).map(async (day) => {
      if (!day.items || day.items.length === 0) return day;
      const nextItems = await Promise.all(
        day.items.map(async (item) => {
          if (!item.memoryPhotos || item.memoryPhotos.length === 0) return item;
          const nextPhotos: string[] = [];
          for (const p of item.memoryPhotos) {
            const converted = await convertIfInline(p);
            if (converted) nextPhotos.push(converted);
          }
          return { ...item, memoryPhotos: nextPhotos };
        })
      );
      return { ...day, items: nextItems };
    })
  );

  const nextMemories = await Promise.all(
    (trip.memories || []).map(async (mem) => {
      const converted = await convertIfInline(mem.imageUrl);
      if (converted && converted !== mem.imageUrl) {
        return { ...mem, imageUrl: converted };
      }
      return mem;
    })
  );

  const nextExpenses = await Promise.all(
    (trip.expenses || []).map(async (exp) => {
      const nextReceiptImage = await convertIfInline(exp.receiptImage);
      let nextReceiptImages = exp.receiptImages;
      if (exp.receiptImages && exp.receiptImages.length > 0) {
        const list: string[] = [];
        for (const r of exp.receiptImages) {
          const converted = await convertIfInline(r);
          if (converted) list.push(converted);
        }
        nextReceiptImages = list;
      }
      return {
        ...exp,
        ...(nextReceiptImage !== undefined ? { receiptImage: nextReceiptImage } : {}),
        ...(nextReceiptImages !== undefined ? { receiptImages: nextReceiptImages } : {}),
      };
    })
  );

  const nextBookings = await Promise.all(
    (trip.bookings || []).map(async (b: any) => {
      if (!b?.voucherImages || !Array.isArray(b.voucherImages) || b.voucherImages.length === 0) {
        return b;
      }
      const list: string[] = [];
      for (const img of b.voucherImages) {
        const converted = await convertIfInline(img);
        if (converted) list.push(converted);
      }
      return { ...b, voucherImages: list };
    })
  );

  if (!changed) {
    return { trip, extractedRecords: [] };
  }

  return {
    trip: {
      ...trip,
      days: nextDays,
      memories: nextMemories,
      expenses: nextExpenses,
      bookings: nextBookings,
    },
    extractedRecords,
  };
}

export async function hydrateTripMediaForExport(trip: Trip): Promise<Trip> {
  const hint = { tripId: trip.id, ownerId: trip.ownerId, collabId: trip.collabId };

  const resolveOrKeep = async (src?: string): Promise<string | undefined> => {
    if (!src) return src;
    if (!isMediaRef(src)) return src;
    const resolved = await resolveMediaSrc(src, hint);
    return resolved || src;
  };

  const nextDays = await Promise.all(
    (trip.days || []).map(async (day) => ({
      ...day,
      items: await Promise.all(
        (day.items || []).map(async (item) => {
          if (!item.memoryPhotos || item.memoryPhotos.length === 0) return item;
          const nextPhotos = await Promise.all(
            item.memoryPhotos.map((p) => resolveOrKeep(p).then((v) => v || p))
          );
          return { ...item, memoryPhotos: nextPhotos };
        })
      ),
    }))
  );

  const nextMemories = await Promise.all(
    (trip.memories || []).map(async (mem) => ({
      ...mem,
      imageUrl: (await resolveOrKeep(mem.imageUrl)) || mem.imageUrl,
    }))
  );

  const nextExpenses = await Promise.all(
    (trip.expenses || []).map(async (exp) => {
      const nextReceiptImage = await resolveOrKeep(exp.receiptImage);
      const nextReceiptImages = exp.receiptImages
        ? await Promise.all(exp.receiptImages.map((r) => resolveOrKeep(r).then((v) => v || r)))
        : undefined;
      return {
        ...exp,
        ...(nextReceiptImage !== undefined ? { receiptImage: nextReceiptImage } : {}),
        ...(nextReceiptImages !== undefined ? { receiptImages: nextReceiptImages } : {}),
      };
    })
  );

  const nextBookings = await Promise.all(
    (trip.bookings || []).map(async (b: any) => {
      if (!b?.voucherImages || !Array.isArray(b.voucherImages) || b.voucherImages.length === 0) {
        return b;
      }
      const hydrated = await Promise.all(
        b.voucherImages.map((img: string) => resolveOrKeep(img).then((v) => v || img))
      );
      return { ...b, voucherImages: hydrated };
    })
  );

  return {
    ...trip,
    days: nextDays,
    memories: nextMemories,
    expenses: nextExpenses,
    bookings: nextBookings,
  };
}

export function collectReferencedMediaIdsFromTrips(trips: Trip[]): Set<string> {
  const referenced = new Set<string>();
  const addRef = (src?: string | null) => {
    if (isMediaRef(src)) {
      const id = extractMediaId(src);
      if (id) referenced.add(id);
    }
  };

  (trips || []).forEach((trip) => {
    (trip.days || []).forEach((d) => {
      (d.items || []).forEach((it) => {
        (it.memoryPhotos || []).forEach(addRef);
      });
    });
    (trip.memories || []).forEach((m) => addRef(m.imageUrl));
    (trip.expenses || []).forEach((e) => {
      addRef(e.receiptImage);
      (e.receiptImages || []).forEach(addRef);
    });
    (trip.bookings || []).forEach((b: any) => {
      if (Array.isArray(b?.voucherImages)) {
        b.voucherImages.forEach(addRef);
      }
    });
  });

  return referenced;
}

/**
 * Authoritative IndexedDB media GC: merges caller's trips with IndexedDB's authoritative trip list
 * so stale/full localStorage can NEVER cause live receipts or memories to be deleted.
 */
export async function garbageCollectOrphanedMedia(
  trips: Trip[],
  excludeIds?: Iterable<string>
): Promise<number> {
  try {
    const [allIds, allOriginalIds] = await Promise.all([
      idbGetAllMediaIds(),
      idbGetAllOriginalIds(),
    ]);
    if (allIds.length === 0 && allOriginalIds.length === 0) return 0;

    // Combine authoritative IDB trips + caller trips (caller wins per ID) so no trip is ever missed.
    // If IDB read failed (`null`), abort GC immediately rather than deleting potentially referenced media!
    const mergedById = new Map<string, Trip>();
    try {
      const idbTrips = await idbGetAllTrips();
      if (idbTrips === null) {
        return 0;
      }
      for (const t of idbTrips) {
        if (t?.id) mergedById.set(t.id, t);
      }
    } catch {
      return 0;
    }
    for (const t of trips || []) {
      if (t?.id) mergedById.set(t.id, t);
    }

    const referenced = collectReferencedMediaIdsFromTrips(Array.from(mergedById.values()));
    if (excludeIds) {
      for (const id of excludeIds) {
        if (id) referenced.add(extractMediaId(id));
      }
    }

    const orphans = allIds.filter((id) => !referenced.has(id));
    if (orphans.length > 0) {
      await idbDeleteMediaBatch(orphans);
    }
    const orphanOriginals = allOriginalIds.filter(
      (id) => !referenced.has(id) && !orphans.includes(id)
    );
    if (orphanOriginals.length > 0) {
      await idbDeleteOriginalsBatch(orphanOriginals);
    }
    return orphans.length + orphanOriginals.length;
  } catch (err) {
    console.warn('[Media GC] Cleanup skipped:', err);
    return 0;
  }
}

export async function rebindTripMediaIds(
  trip: Trip,
  newTripId: string,
  options?: { allowExternalHost?: boolean; skipMediaIds?: Set<string> }
): Promise<Trip> {
  const hint = { tripId: trip.id, ownerId: trip.ownerId, collabId: trip.collabId };
  const refMap = new Map<string, string>();
  const allowExternalHost = options?.allowExternalHost === true;
  const skipMediaIds = options?.skipMediaIds;

  const cloneRef = async (src?: string): Promise<string | undefined> => {
    if (!src) return src;
    if (!isMediaRef(src)) return src;
    if (skipMediaIds && skipMediaIds.has(extractMediaId(src))) return src;
    if (refMap.has(src)) return refMap.get(src)!;

    const dataUrl = await resolveMediaSrc(src, hint);
    if (!dataUrl || !isInlineDataImage(dataUrl)) {
      return src;
    }
    const freshRef = await storeImageAsMediaRef(newTripId, dataUrl, { allowExternalHost });
    if (isMediaRef(freshRef)) {
      const origRec = await idbGetOriginalBlob(extractMediaId(src)).catch(() => null);
      if (origRec?.blob) {
        await idbSaveOriginalBlob({
          ...origRec,
          id: extractMediaId(freshRef),
          tripId: newTripId,
          createdAt: Date.now(),
        }).catch(() => {});
      }
    }
    refMap.set(src, freshRef);
    return freshRef;
  };

  const nextDays = await Promise.all(
    (trip.days || []).map(async (day) => ({
      ...day,
      items: await Promise.all(
        (day.items || []).map(async (item) => {
          if (!item.memoryPhotos || item.memoryPhotos.length === 0) return item;
          const nextPhotos = await Promise.all(
            item.memoryPhotos.map((p) => cloneRef(p).then((v) => v || p))
          );
          return { ...item, memoryPhotos: nextPhotos };
        })
      ),
    }))
  );

  const nextMemories = await Promise.all(
    (trip.memories || []).map(async (mem) => ({
      ...mem,
      imageUrl: (await cloneRef(mem.imageUrl)) || mem.imageUrl,
    }))
  );

  const nextExpenses = await Promise.all(
    (trip.expenses || []).map(async (exp) => {
      const nextReceiptImage = await cloneRef(exp.receiptImage);
      const nextReceiptImages = exp.receiptImages
        ? await Promise.all(exp.receiptImages.map((r) => cloneRef(r).then((v) => v || r)))
        : undefined;
      return {
        ...exp,
        ...(nextReceiptImage !== undefined ? { receiptImage: nextReceiptImage } : {}),
        ...(nextReceiptImages !== undefined ? { receiptImages: nextReceiptImages } : {}),
      };
    })
  );

  const nextBookings = await Promise.all(
    (trip.bookings || []).map(async (b: any) => {
      if (!b?.voucherImages || !Array.isArray(b.voucherImages) || b.voucherImages.length === 0) {
        return b;
      }
      const cloned = await Promise.all(
        b.voucherImages.map((img: string) => cloneRef(img).then((v) => v || img))
      );
      return { ...b, voucherImages: cloned };
    })
  );

  return {
    ...trip,
    id: newTripId,
    days: nextDays,
    memories: nextMemories,
    expenses: nextExpenses,
    bookings: nextBookings,
  };
}
