/**
 * Optional zero-cost / commercial Cloud Image Host adapter for Hiyori PWA.
 * Supports:
 * - 'default': Local IndexedDB + Firestore compressed WebP sync (zero config)
 * - 'cloudinary': Cloudinary Free Tier (unsigned upload preset, auto CDN WebP/AVIF)
 * - 'r2': Cloudflare R2 via a lightweight Cloudflare Worker endpoint (10 GB free, $0 egress)
 *
 * Configuration can be supplied via Vite env vars or overridden in SettingsModal (localStorage).
 */

import { isCloudinaryResUrl } from './url';

export type CloudImageProvider = 'default' | 'cloudinary' | 'r2';

export interface CloudImageHostConfig {
  provider: CloudImageProvider;
  cloudinaryCloudName: string;
  cloudinaryUploadPreset: string;
  r2UploadEndpoint: string;
  r2AuthToken: string;
}

const STORAGE_KEY = 'hiyori_cloud_image_host_v1';
const CLOUDINARY_FREE_MAX_BYTES = 10 * 1024 * 1024; // 10 MB Cloudinary free tier raw file cap

function getEnvDefaultConfig(): CloudImageHostConfig {
  const env = (import.meta as any)?.env || {};
  const cloudName = String(env.VITE_CLOUDINARY_CLOUD_NAME || '').trim();
  const uploadPreset = String(env.VITE_CLOUDINARY_UPLOAD_PRESET || '').trim();
  const r2Endpoint = String(env.VITE_R2_UPLOAD_ENDPOINT || '').trim();

  let provider: CloudImageProvider = 'default';
  if (/^https:\/\//i.test(r2Endpoint)) {
    provider = 'r2';
  } else if (cloudName && uploadPreset) {
    provider = 'cloudinary';
  }

  return {
    provider,
    cloudinaryCloudName: cloudName,
    cloudinaryUploadPreset: uploadPreset,
    r2UploadEndpoint: r2Endpoint,
    r2AuthToken: '',
  };
}

export function getCloudImageHostConfig(): CloudImageHostConfig {
  const envDefaults = getEnvDefaultConfig();
  if (typeof window === 'undefined') return envDefaults;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return envDefaults;
    const parsed = JSON.parse(raw);
    const provider: CloudImageProvider =
      parsed.provider === 'cloudinary' || parsed.provider === 'r2' ? parsed.provider : 'default';
    return {
      provider,
      cloudinaryCloudName: String(parsed.cloudinaryCloudName ?? envDefaults.cloudinaryCloudName ?? '').trim(),
      cloudinaryUploadPreset: String(parsed.cloudinaryUploadPreset ?? envDefaults.cloudinaryUploadPreset ?? '').trim(),
      r2UploadEndpoint: String(parsed.r2UploadEndpoint ?? envDefaults.r2UploadEndpoint ?? '').trim(),
      r2AuthToken: String(parsed.r2AuthToken ?? envDefaults.r2AuthToken ?? '').trim(),
    };
  } catch {
    return envDefaults;
  }
}

export function saveCloudImageHostConfig(config: CloudImageHostConfig): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized: CloudImageHostConfig = {
      provider: config.provider,
      cloudinaryCloudName: config.cloudinaryCloudName.trim(),
      cloudinaryUploadPreset: config.cloudinaryUploadPreset.trim(),
      r2UploadEndpoint: config.r2UploadEndpoint.trim(),
      r2AuthToken: config.r2AuthToken.trim(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    window.dispatchEvent(new CustomEvent('hiyori_image_host_changed', { detail: normalized }));
  } catch {
    // Ignore storage quota errors
  }
}

export function isExternalCloudImageHostReady(config = getCloudImageHostConfig()): boolean {
  if (config.provider === 'cloudinary') {
    return Boolean(config.cloudinaryCloudName && config.cloudinaryUploadPreset);
  }
  if (config.provider === 'r2') {
    return /^https:\/\//i.test(config.r2UploadEndpoint);
  }
  return false;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

/**
 * Returns a fast grid-optimized URL for photo wall thumbnails when hosted on Cloudinary,
 * while preserving full untouched resolution for Lightbox viewing and all other hosts.
 */
export function getPhotoWallSrc(src?: string): string {
  if (!src) return '';
  if (isCloudinaryResUrl(src) && src.includes('/upload/f_auto,q_auto:best/')) {
    return src.replace('/upload/f_auto,q_auto:best/', '/upload/f_auto,q_auto:good,w_1200,c_limit/');
  }
  return src;
}

export interface ExternalUploadResult {
  url: string | null;
  error?: string;
  provider: CloudImageProvider;
}

function formatCloudinaryErrorMessage(rawMessage?: string, status?: number): string {
  const msg = (rawMessage || '').trim();
  const lower = msg.toLowerCase();
  if (lower.includes('unsigned')) {
    return 'Cloudinary Upload Preset 未設為 Unsigned（請至 Cloudinary Settings → Upload 將 Signing Mode 改為 Unsigned）';
  }
  if (lower.includes('upload preset') && (lower.includes('not found') || lower.includes('must be specified'))) {
    return '找不到指定的 Cloudinary Upload Preset，請檢查設定頁名稱是否拼寫正確';
  }
  if (lower.includes('invalid cloud_name') || lower.includes('cloud_name') || status === 401) {
    return 'Cloudinary Cloud Name 無效，請檢查設定頁填寫是否正確';
  }
  if (lower.includes('file size too large') || lower.includes('maximum')) {
    return '單張原圖超過 Cloudinary 免費版 10 MB 上限';
  }
  return msg ? `Cloudinary 上傳失敗：${msg}` : `Cloudinary 上傳失敗（HTTP ${status || '網路錯誤'}）`;
}

/**
 * Attempts to upload the untouched original File directly to the configured external cloud host
 * (Cloudinary or Cloudflare R2 Worker) with ZERO client-side downscaling or recompression.
 * Returns detailed status including human-readable error message when upload fails.
 */
export async function tryUploadFileToExternalImageHostDetailed(
  tripId: string,
  file: File
): Promise<ExternalUploadResult> {
  const config = getCloudImageHostConfig();
  if (!file || !isExternalCloudImageHostReady(config)) {
    return { url: null, provider: config.provider };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { url: null, provider: config.provider, error: '目前離線，已先儲存於本機' };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 45000);

  try {
    if (config.provider === 'cloudinary') {
      if (file.size > CLOUDINARY_FREE_MAX_BYTES) {
        return {
          url: null,
          provider: 'cloudinary',
          error: '單張原圖超過 Cloudinary 免費版 10 MB 上限',
        };
      }
      const formData = new FormData();
      formData.append('file', file, file.name || `hiyori_${Date.now()}.jpg`);
      formData.append('upload_preset', config.cloudinaryUploadPreset);
      formData.append('folder', `hiyori-trip/${(tripId || 'local').replace(/[^a-zA-Z0-9_-]/g, '')}`);

      const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudinaryCloudName)}/image/upload`;
      const res = await fetch(endpoint, {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          url: null,
          provider: 'cloudinary',
          error: formatCloudinaryErrorMessage(payload?.error?.message, res.status),
        };
      }
      if (typeof payload?.secure_url === 'string' && payload.secure_url.startsWith('https://')) {
        // Keep full original dimensions; let Cloudinary serve optimal lossless/high-quality format
        return {
          url: payload.secure_url.replace('/upload/', '/upload/f_auto,q_auto:best/'),
          provider: 'cloudinary',
        };
      }
      return { url: null, provider: 'cloudinary', error: 'Cloudinary 未回傳有效圖片網址' };
    }

    if (config.provider === 'r2') {
      const safeName = file.name || `hiyori_${Date.now()}.jpg`;
      const formData = new FormData();
      formData.append('file', file, safeName);
      formData.append('tripId', tripId || 'local');

      const headers: Record<string, string> = {};
      if (config.r2AuthToken) {
        headers['Authorization'] = `Bearer ${config.r2AuthToken}`;
      }

      const res = await fetch(config.r2UploadEndpoint, {
        method: 'POST',
        headers,
        body: formData,
        signal: controller.signal,
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          url: null,
          provider: 'r2',
          error: `Cloudflare R2 上傳失敗（HTTP ${res.status}）`,
        };
      }
      const url = payload?.url || payload?.publicUrl || payload?.secure_url;
      if (typeof url === 'string' && /^https:\/\//i.test(url)) {
        return { url, provider: 'r2' };
      }
      return { url: null, provider: 'r2', error: 'R2 Worker 未回傳有效的 HTTPS 圖片網址' };
    }

    return { url: null, provider: config.provider };
  } catch (err) {
    console.warn('[CloudImageHost] Original file upload failed, falling back:', err);
    return {
      url: null,
      provider: config.provider,
      error:
        err instanceof DOMException && err.name === 'AbortError'
          ? '圖床上傳逾時，請檢查網路後重試'
          : '無法連線至圖片圖床，請檢查設定或網路',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function tryUploadFileToExternalImageHost(
  tripId: string,
  file: File
): Promise<string | null> {
  const result = await tryUploadFileToExternalImageHostDetailed(tripId, file);
  return result.url;
}

/**
 * Attempts to upload a compressed image dataUrl to the configured external cloud host
 * (Cloudinary or Cloudflare R2 Worker) with detailed diagnostics on failure.
 */
export async function tryUploadToExternalImageHostDetailed(
  tripId: string,
  dataUrl: string
): Promise<ExternalUploadResult> {
  const config = getCloudImageHostConfig();
  if (!isExternalCloudImageHostReady(config)) {
    return { url: null, provider: config.provider };
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { url: null, provider: config.provider, error: '目前離線，已先儲存於本機' };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 20000);

  try {
    if (config.provider === 'cloudinary') {
      const formData = new FormData();
      formData.append('file', dataUrl);
      formData.append('upload_preset', config.cloudinaryUploadPreset);
      formData.append('folder', `hiyori-trip/${(tripId || 'local').replace(/[^a-zA-Z0-9_-]/g, '')}`);

      const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(config.cloudinaryCloudName)}/image/upload`;
      const res = await fetch(endpoint, {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          url: null,
          provider: 'cloudinary',
          error: formatCloudinaryErrorMessage(payload?.error?.message, res.status),
        };
      }
      if (typeof payload?.secure_url === 'string' && payload.secure_url.startsWith('https://')) {
        return {
          url: payload.secure_url.replace('/upload/', '/upload/f_auto,q_auto:good/'),
          provider: 'cloudinary',
        };
      }
      return { url: null, provider: 'cloudinary', error: 'Cloudinary 未回傳有效圖片網址' };
    }

    if (config.provider === 'r2') {
      const blob = dataUrlToBlob(dataUrl);
      const ext = blob.type.includes('webp') ? 'webp' : 'jpg';
      const formData = new FormData();
      formData.append('file', blob, `hiyori_${Date.now()}.${ext}`);
      formData.append('tripId', tripId || 'local');

      const headers: Record<string, string> = {};
      if (config.r2AuthToken) {
        headers['Authorization'] = `Bearer ${config.r2AuthToken}`;
      }

      const res = await fetch(config.r2UploadEndpoint, {
        method: 'POST',
        headers,
        body: formData,
        signal: controller.signal,
      });
      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          url: null,
          provider: 'r2',
          error: `Cloudflare R2 上傳失敗（HTTP ${res.status}）`,
        };
      }
      const url = payload?.url || payload?.publicUrl || payload?.secure_url;
      if (typeof url === 'string' && /^https:\/\//i.test(url)) {
        return { url, provider: 'r2' };
      }
      return { url: null, provider: 'r2', error: 'R2 Worker 未回傳有效的 HTTPS 圖片網址' };
    }

    return { url: null, provider: config.provider };
  } catch (err) {
    console.warn('[CloudImageHost] External upload failed, falling back to local media ref:', err);
    return {
      url: null,
      provider: config.provider,
      error:
        err instanceof DOMException && err.name === 'AbortError'
          ? '圖床上傳逾時，請檢查網路後重試'
          : '無法連線至圖片圖床，請檢查設定或網路',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function tryUploadToExternalImageHost(
  tripId: string,
  dataUrl: string
): Promise<string | null> {
  const result = await tryUploadToExternalImageHostDetailed(tripId, dataUrl);
  return result.url;
}
