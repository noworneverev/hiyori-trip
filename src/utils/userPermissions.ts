import { auth } from './firebase';
import { isCloudMediaAllowlistedEmail } from './cloudMediaPolicy';

export interface UploadPermissionContext {
  canEdit?: boolean;
  requireSignedIn?: boolean;
}

/**
 * Check whether the active user has image upload capability (local IndexedDB & personal Google Drive).
 * Respects read-only permission flags (canEdit === false) and optional strict auth checks.
 */
export function canUploadImages(context?: UploadPermissionContext | boolean): boolean {
  if (typeof context === 'boolean') {
    return context;
  }
  if (context?.canEdit === false) {
    return false;
  }
  if (context?.requireSignedIn) {
    return Boolean(auth.currentUser);
  }
  return true;
}

/**
 * Check whether the signed-in account is allowlisted to sync binary media blobs into Firestore.
 */
export function canSyncCloudMediaToFirestore(email?: string | null): boolean {
  return isCloudMediaAllowlistedEmail(email ?? auth.currentUser?.email);
}

/**
 * Strictly checks whether a user is currently authenticated for cloud uploads.
 */
export function isSignedInForUpload(): boolean {
  return Boolean(auth.currentUser);
}
