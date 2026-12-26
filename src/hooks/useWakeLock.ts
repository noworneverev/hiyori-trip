import { useEffect } from 'react';

/**
 * Acquires Screen Wake Lock while `active` is true (e.g., showing QR codes or
 * boarding passes at airport/hotel counters) and automatically re-acquires when
 * returning to the foreground. Safely no-ops on unsupported browsers.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === 'undefined' || typeof document === 'undefined') {
      return;
    }

    let sentinel: { release: () => Promise<void> } | null = null;
    let cancelled = false;

    const requestWakeLock = async () => {
      try {
        const wl = (navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        }).wakeLock;
        if (!wl || typeof wl.request !== 'function' || cancelled) return;
        const next = await wl.request('screen');
        if (cancelled) {
          next.release().catch(() => {});
          return;
        }
        sentinel = next;
      } catch {
        // Ignore unsupported browsers or low-power mode denials
      }
    };

    requestWakeLock();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible' && !cancelled) {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      sentinel?.release().catch(() => {});
      sentinel = null;
    };
  }, [active]);
}
