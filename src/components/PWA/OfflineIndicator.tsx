import React, { useEffect, useRef, useState } from 'react';
import { WifiOff, Cloud, HardDrive, Smartphone, CheckCircle, Plane, X } from 'lucide-react';
import { getStorageUsage } from '../../utils/storage';
import { Language } from '../../utils/i18n';
import { IosModalSheet, IosNavBar, IosInsetGroup, IosRow } from '../UI/IosPrimitives';

interface SyncArchitectureModalProps {
  lang?: Language;
  onClose: () => void;
}

export const SyncArchitectureModal: React.FC<SyncArchitectureModalProps> = ({ lang = 'zh', onClose }) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const [storageInfo] = useState(() => getStorageUsage());

  return (
    <IosModalSheet
      onClose={onClose}
      maxWidthClass="sm:max-w-sm"
      zIndexClass="z-[85]"
      variant="grouped"
      ariaLabel={isZh ? '跨裝置同步與離線隨行' : 'Sync & Offline Mode'}
    >
      <IosNavBar
        title={isZh ? '同步與離線' : 'Sync & Offline'}
        subtitle={isZh ? '離線可用 · 免登入' : 'Offline-ready · No login required'}
        leftLabel=""
        rightLabel={isZh ? '完成' : 'Done'}
        onRightClick={onClose}
      />

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] space-y-4">
        <IosInsetGroup header={isZh ? '同步與儲存' : 'Sync & Storage'}>
          <IosRow
            icon={<Smartphone className="w-4 h-4 text-teal-700 dark:text-teal-400" />}
            label={isZh ? '跨裝置同步' : 'Cross-Device Sync'}
            subtitle={
              isZh
                ? '登入 Google 後在手機、平板與電腦自動同步。'
                : 'Sign in with Google to sync automatically across devices.'
            }
          />
          <IosRow
            icon={<HardDrive className="w-4 h-4 text-teal-700 dark:text-teal-400" />}
            label={isZh ? '本機儲存' : 'Local Storage'}
            subtitle={
              isZh
                ? `所有行程、記帳與相片會存於本機（共 ${storageInfo.count} 個旅程 · ${storageInfo.formatted}）。`
                : `Trips, expenses & photos are stored locally (${storageInfo.count} trips · ${storageInfo.formatted}).`
            }
          />
          <IosRow
            icon={<Plane className="w-4 h-4 text-teal-700 dark:text-teal-400" />}
            label={isZh ? '離線使用' : 'Offline Access'}
            subtitle={
              isZh
                ? '無網路時仍可瀏覽與編輯行程、憑證、待辦與記帳。'
                : 'Browse and edit itineraries, vouchers, to-dos & expenses without signal.'
            }
          />
        </IosInsetGroup>

        <div className="px-2 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <Cloud className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
          <span>
            {isZh
              ? '重新連線後會自動同步離線期間的變更。'
              : 'Offline edits sync automatically once you reconnect.'}
          </span>
        </div>
      </div>
    </IosModalSheet>
  );
};

/**
 * Passive, non-intrusive connectivity pill.
 * Never calls flushPendingSyncQueue directly (App.tsx owns authenticated queue flushing)
 * and listens for authoritative `hiyori_sync_completed` events instead.
 */
export const OfflineIndicator: React.FC<{ lang?: Language }> = ({ lang = 'zh' }) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [dismissedOffline, setDismissedOffline] = useState(false);
  const [showSyncSuccess, setShowSyncSuccess] = useState(false);
  const [syncedCount, setSyncedCount] = useState(0);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const clearTimer = () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      setDismissedOffline(false);
    };

    const handleOffline = () => {
      clearTimer();
      setIsOnline(false);
      setDismissedOffline(false);
      setShowSyncSuccess(false);
    };

    const handleSyncCompleted = (e: Event) => {
      const detail = (e as CustomEvent<{ count?: number }>).detail;
      const count = detail?.count ?? 0;
      if (count <= 0) return;
      clearTimer();
      setSyncedCount(count);
      setShowSyncSuccess(true);
      timerRef.current = window.setTimeout(() => {
        setShowSyncSuccess(false);
        timerRef.current = null;
      }, 3400);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('hiyori_sync_completed', handleSyncCompleted);

    return () => {
      clearTimer();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('hiyori_sync_completed', handleSyncCompleted);
    };
  }, []);

  if (showSyncSuccess) {
    return (
      <div className="fixed top-[calc(3.75rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 max-w-[calc(100vw-1.5rem)] z-[55] pointer-events-auto flex items-center gap-2 rounded-full bg-emerald-950/95 text-white pl-3.5 pr-1.5 py-1.5 shadow-xl backdrop-blur-md border border-emerald-500/40 animate-in fade-in slide-in-from-top-2 duration-200">
        <CheckCircle className="w-4 h-4 text-emerald-400 shrink-0" />
        <span className="text-xs font-semibold whitespace-nowrap truncate">
          {isZh ? `已連線 · 已自動同步 ${syncedCount} 筆離線變更` : `Back online · Synced ${syncedCount} offline edit(s)`}
        </span>
        <button
          type="button"
          onClick={() => setShowSyncSuccess(false)}
          className="min-w-[28px] min-h-[28px] rounded-full flex items-center justify-center text-emerald-200/80 hover:text-white transition cursor-pointer shrink-0"
          aria-label={isZh ? '關閉同步提示' : 'Dismiss sync notice'}
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  if (isOnline || dismissedOffline) {
    return null;
  }

  return (
    <div className="fixed top-[calc(3.75rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 max-w-[calc(100vw-1.5rem)] z-[55] flex items-center gap-2 rounded-full bg-slate-900/95 text-white pl-3.5 pr-1.5 py-1.5 shadow-xl backdrop-blur-md border border-amber-500/35 animate-in fade-in slide-in-from-top-2 duration-200">
      <WifiOff className="w-3.5 h-3.5 text-amber-400 shrink-0" />
      <span className="text-xs font-semibold text-amber-100 truncate">
        {isZh ? '離線模式 · 編輯會先保存在本機' : 'Offline · Changes saved locally'}
      </span>
      <button
        type="button"
        onClick={() => setDismissedOffline(true)}
        className="min-w-[32px] min-h-[32px] rounded-full flex items-center justify-center text-slate-400 hover:text-white transition cursor-pointer shrink-0"
        aria-label={isZh ? '收合離線提示' : 'Dismiss offline banner'}
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
