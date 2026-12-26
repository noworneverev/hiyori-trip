// Safe PWA update manager: never destroys offline precaches unless an update is actually ready.

export interface UpdateState {
  status: 'idle' | 'checking' | 'updating' | 'latest' | 'error';
  message?: string;
}

let globalUpdateSW: ((reloadPage?: boolean) => Promise<void>) | null = null;
let updateAvailableSticky = false;
const updateAvailableListeners = new Set<() => void>();

export const setGlobalUpdateSW = (updateFn: (reloadPage?: boolean) => Promise<void>) => {
  globalUpdateSW = updateFn;
};

export const markUpdateAvailable = (): void => {
  updateAvailableSticky = true;
  updateAvailableListeners.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pwa_update_available'));
  }
};

export const isUpdateAvailable = (): boolean => updateAvailableSticky;

export const subscribeUpdateAvailable = (listener: () => void): (() => void) => {
  updateAvailableListeners.add(listener);
  return () => {
    updateAvailableListeners.delete(listener);
  };
};

export const triggerHaptic = (pattern: number | number[] = 12): void => {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignored on platforms without Vibration API (e.g. iOS Safari)
    }
  }
};

export const performAppUpdate = async (
  onStatusChange?: (state: UpdateState) => void,
  options?: { forceApplyWaiting?: boolean }
): Promise<void> => {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    onStatusChange?.({ status: 'error', message: '目前為離線模式，請連線後再檢查更新' });
    setTimeout(() => {
      onStatusChange?.({ status: 'idle' });
    }, 2800);
    return;
  }

  triggerHaptic([18, 24, 18]);
  onStatusChange?.({ status: 'checking', message: '正在檢查最新版本...' });

  try {
    let waitingWorker: ServiceWorker | null = null;

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const reg of registrations) {
        try {
          if (reg.waiting) {
            waitingWorker = reg.waiting;
            continue;
          }
          await reg.update();
          if (reg.waiting) {
            waitingWorker = reg.waiting;
          } else if (reg.installing) {
            const installing = reg.installing;
            await new Promise<void>((resolve) => {
              const timer = window.setTimeout(resolve, 6000);
              const onState = () => {
                if (installing.state === 'installed' || installing.state === 'redundant') {
                  window.clearTimeout(timer);
                  installing.removeEventListener('statechange', onState);
                  if (installing.state === 'installed' && reg.waiting) {
                    waitingWorker = reg.waiting;
                  }
                  resolve();
                }
              };
              installing.addEventListener('statechange', onState);
            });
          }
        } catch (regErr) {
          console.warn('SW reg update error:', regErr);
        }
      }
    }

    const hasReadyUpdate = Boolean(waitingWorker) || Boolean(options?.forceApplyWaiting && updateAvailableSticky);
    if (!hasReadyUpdate) {
      onStatusChange?.({ status: 'latest', message: '已是最新版本，無需更新' });
      setTimeout(() => {
        onStatusChange?.({ status: 'idle' });
      }, 2600);
      return;
    }

    onStatusChange?.({ status: 'updating', message: '偵測到新版本，正在平滑套用...' });

    let reloaded = false;
    const triggerSingleReload = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', triggerSingleReload, { once: true });
    }

    // Activate waiting SW cleanly without wiping offline caches prematurely
    let activatedViaPlugin = false;
    if (globalUpdateSW) {
      try {
        await globalUpdateSW(false);
        activatedViaPlugin = true;
      } catch (swErr) {
        console.warn('globalUpdateSW error:', swErr);
      }
    }
    if (waitingWorker) {
      try {
        waitingWorker.postMessage({ type: 'SKIP_WAITING' });
      } catch (postErr) {
        console.warn('waitingWorker SKIP_WAITING failed:', postErr);
      }
    } else if (!activatedViaPlugin) {
      triggerSingleReload();
      return;
    }

    // Fallback reload if controllerchange does not fire within 1.5s
    window.setTimeout(triggerSingleReload, 1500);
  } catch (error) {
    console.error('Update check failed:', error);
    onStatusChange?.({ status: 'error', message: '檢查更新失敗，請稍後再試' });
    setTimeout(() => {
      onStatusChange?.({ status: 'idle' });
    }, 2800);
  }
};
