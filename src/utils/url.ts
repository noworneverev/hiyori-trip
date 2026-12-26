/**
 * Strict URL protocol allowlist for external user-provided links.
 * Blocks dangerous schemes like javascript:, data:, vbscript:, file:, and rejects relative paths.
 */
export function isSafeExternalUrl(url?: string): boolean {
  return Boolean(sanitizeExternalUrl(url));
}

export function sanitizeExternalUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  try {
    let candidate = '';
    if (/^https?:\/\//i.test(trimmed)) {
      candidate = trimmed;
    } else if (trimmed.startsWith('//')) {
      // Reject protocol-relative tricks like //javascript:alert(1)
      if (/^\/\/[a-z][a-z0-9+.-]*:/i.test(trimmed)) return undefined;
      candidate = `https:${trimmed}`;
    } else {
      return undefined;
    }
    const parsed = new URL(candidate);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname &&
      !parsed.hostname.includes(':')
    ) {
      return parsed.href;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

const SAFE_DATA_IMAGE_RE = /^data:image\/(jpeg|jpg|png|webp|gif|avif|heic|heif);base64,[a-z0-9+/=\s]+$/i;

/**
 * Strict allowlist for programmatic image/receipt download URLs.
 * Allows only base64 raster data:image/* URIs, blob: URLs, or sanitized HTTP(S) URLs.
 * Blocks javascript:, data:text/html, data:image/svg+xml, vbscript:, etc.
 */
export function sanitizeSafeImageDownloadUrl(url?: string): string | undefined {
  if (!url || typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return trimmed;
  if (/^blob:/i.test(trimmed)) return trimmed;
  return sanitizeExternalUrl(trimmed);
}

/**
 * Checks whether a URL strictly points to Cloudinary's official CDN host (`res.cloudinary.com`).
 */
export function isCloudinaryResUrl(url?: string): boolean {
  if (!url || typeof url !== 'string') return false;
  try {
    const parsed = new URL(url.trim());
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && parsed.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

export function sanitizeTelHref(phone?: string): string {
  if (!phone || typeof phone !== 'string') return '#';
  const cleaned = phone.replace(/[^\d+\-*#,;() ]/g, '').trim();
  if (!cleaned || !/\d/.test(cleaned)) return '#';
  return `tel:${cleaned.replace(/\s+/g, '')}`;
}

/**
 * Resolves the public share base URL dynamically from the current deployment host.
 * Preserves port when rewriting ais-dev- preview hosts and strips trailing /index.html.
 */
export function getPublicShareBaseUrl(): string {
  if (typeof window === 'undefined') return '';

  const hostname = window.location.hostname;
  const portSuffix = window.location.port ? `:${window.location.port}` : '';
  const rawPath = window.location.pathname || '/';
  const cleanPath = rawPath.replace(/\/index\.html$/i, '/');

  if (hostname.includes('ais-dev-')) {
    const publicHost = hostname.replace('ais-dev-', 'ais-pre-');
    return `${window.location.protocol}//${publicHost}${portSuffix}${cleanPath}`;
  }

  return `${window.location.origin}${cleanPath}`;
}
