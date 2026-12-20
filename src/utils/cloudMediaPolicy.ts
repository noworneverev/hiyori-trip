const DEFAULT_CLOUD_MEDIA_ALLOWLIST = ['n9102125@gmail.com'];

/**
 * Pure zero-dependency check for whether an email is allowlisted to write binary media blobs
 * into the shared Firebase Firestore `media` subcollections.
 * Other public users keep full text trip sync + local IndexedDB + personal Google Drive originals.
 */
export function isCloudMediaAllowlistedEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) return false;
  const envRaw =
    typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_CLOUD_MEDIA_ALLOWLIST
      ? String((import.meta as any).env.VITE_CLOUD_MEDIA_ALLOWLIST)
      : '';
  const extra = envRaw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  return DEFAULT_CLOUD_MEDIA_ALLOWLIST.includes(normalized) || extra.includes(normalized);
}
