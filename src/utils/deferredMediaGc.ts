import { Trip } from '../types/itinerary';
import { garbageCollectOrphanedMedia } from './image';

/**
 * Defers IndexedDB orphaned-media garbage collection beyond the 6-second Undo toast window.
 * If the user taps "Undo", invoking the returned cancel function aborts GC so photos,
 * receipts, and booking vouchers stay 100% intact.
 */
export function scheduleDeferredMediaGc(
  getTripsSnapshot: () => Trip[],
  delayMs = 7000
): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  const timer = window.setTimeout(() => {
    try {
      garbageCollectOrphanedMedia(getTripsSnapshot()).catch(() => {});
    } catch {
      // Ignore snapshot errors
    }
  }, delayMs);

  return () => {
    window.clearTimeout(timer);
  };
}
