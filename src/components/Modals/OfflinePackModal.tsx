import React, { useEffect, useMemo, useState } from 'react';
import { Trip } from '../../types/itinerary';
import { Language } from '../../utils/i18n';
import { fetchLiveExchangeRates, getCachedLiveRates } from '../../utils/currency';
import { fetchTripWeatherByDay } from '../../utils/weather';
import { resolveDestinationTimezone } from '../../utils/timezone';
import { collectReferencedMediaIdsFromTrips, MEDIA_PREFIX, resolveMediaSrc } from '../../utils/image';
import { idbGetMedia } from '../../utils/indexedDb';
import { isPlaceholderBookingCode } from '../Vault/BookingVaultView';
import {
  IosInsetGroup,
  IosModalSheet,
  IosNavBar,
  IosRow,
} from '../UI/IosPrimitives';
import {
  CheckCircle2,
  CloudSun,
  Coins,
  HardDriveDownload,
  Image as ImageIcon,
  Loader2,
  AlertCircle,
  ChevronRight,
  Plane,
} from 'lucide-react';

interface OfflinePackModalProps {
  trip: Trip;
  lang: Language;
  onNavigateToPrep?: (subTab: 'checklist' | 'bookings') => void;
  onClose: () => void;
}

type StepState = 'idle' | 'running' | 'done' | 'warn';

export const OfflinePackModal: React.FC<OfflinePackModalProps> = ({
  trip,
  lang,
  onNavigateToPrep,
  onClose,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const [isPacking, setIsPacking] = useState(false);
  const [fxStatus, setFxStatus] = useState<StepState>(() => {
    const cached = getCachedLiveRates();
    return cached && cached.updatedAt > 0 && Date.now() - cached.updatedAt < 6 * 3600 * 1000
      ? 'done'
      : 'idle';
  });
  const [weatherStatus, setWeatherStatus] = useState<StepState>('idle');
  const [mediaStatus, setMediaStatus] = useState<StepState>('idle');
  const [mediaStats, setMediaStats] = useState<{ cached: number; total: number }>({
    cached: 0,
    total: 0,
  });
  const [packError, setPackError] = useState<string | null>(null);

  const referencedMediaIds = useMemo(
    () => Array.from(collectReferencedMediaIdsFromTrips([trip])),
    [trip]
  );

  const pendingVoucherCodes = useMemo(
    () => (trip.bookings || []).filter((b) => isPlaceholderBookingCode(b.bookingCode)),
    [trip.bookings]
  );

  const uncheckedEssentialTodos = useMemo(
    () => (trip.todos || []).filter((t) => !t.completed && t.essential),
    [trip.todos]
  );

  const uncheckedAllTodosCount = useMemo(
    () => (trip.todos || []).filter((t) => !t.completed).length,
    [trip.todos]
  );

  // Inspect existing local IDB media cache coverage on open
  useEffect(() => {
    let active = true;
    const inspect = async () => {
      if (referencedMediaIds.length === 0) {
        if (active) {
          setMediaStats({ cached: 0, total: 0 });
          setMediaStatus('done');
        }
        return;
      }
      let cached = 0;
      for (const id of referencedMediaIds) {
        const rec = await idbGetMedia(id).catch(() => null);
        if (rec?.dataUrl) cached++;
      }
      if (!active) return;
      setMediaStats({ cached, total: referencedMediaIds.length });
      if (cached === referencedMediaIds.length) {
        setMediaStatus('done');
      }
    };
    inspect();
    return () => {
      active = false;
    };
  }, [referencedMediaIds]);

  const handlePackNow = async () => {
    if (isPacking) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setPackError(
        isZh
          ? '目前為離線狀態，請先連上網路再進行登機前預先打包。'
          : 'You are currently offline. Reconnect to refresh offline caches.'
      );
      return;
    }

    setIsPacking(true);
    setPackError(null);

    // 1) Refresh exchange rates
    setFxStatus('running');
    try {
      const fx = await fetchLiveExchangeRates(true);
      setFxStatus(fx.updatedAt > 0 ? 'done' : 'warn');
    } catch {
      setFxStatus('warn');
    }

    // 2) Refresh destination weather
    setWeatherStatus('running');
    try {
      const tzInfo = resolveDestinationTimezone(trip.destination);
      const dayPayload = (trip.days || []).map((d) => ({
        dayNumber: d.dayNumber,
        date: d.date,
        items: d.items || [],
      }));
      const res = await fetchTripWeatherByDay(dayPayload, trip.destination, tzInfo.tz);
      const anyOk = Object.values(res || {}).some((r) => r?.status === 'ok');
      setWeatherStatus(anyOk || dayPayload.length === 0 ? 'done' : 'warn');
    } catch {
      setWeatherStatus('warn');
    }

    // 3) Prefetch any uncached media:// photos, receipts & vouchers into local IndexedDB
    if (referencedMediaIds.length === 0) {
      setMediaStats({ cached: 0, total: 0 });
      setMediaStatus('done');
    } else {
      setMediaStatus('running');
      let cached = 0;
      for (const id of referencedMediaIds) {
        const existing = await idbGetMedia(id).catch(() => null);
        if (existing?.dataUrl) {
          cached++;
        } else {
          const resolved = await resolveMediaSrc(`${MEDIA_PREFIX}${id}`, {
            tripId: trip.id,
            ownerId: trip.ownerId,
            collabId: trip.collabId,
          }).catch(() => '');
          if (resolved) cached++;
        }
        setMediaStats({ cached, total: referencedMediaIds.length });
      }
      setMediaStatus(cached === referencedMediaIds.length ? 'done' : 'warn');
    }

    setIsPacking(false);
  };

  const renderBadge = (status: StepState, doneText: string, idleText: string) => {
    if (status === 'running') {
      return <Loader2 className="w-4 h-4 animate-spin text-zinc-500" />;
    }
    if (status === 'done') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{doneText}</span>
        </span>
      );
    }
    if (status === 'warn') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400">
          <AlertCircle className="w-3.5 h-3.5" />
          <span>{isZh ? '部分使用快取' : 'Partial'}</span>
        </span>
      );
    }
    return <span className="text-xs text-zinc-400">{idleText}</span>;
  };

  const allReady = fxStatus === 'done' && weatherStatus === 'done' && mediaStatus === 'done';

  return (
    <IosModalSheet
      onClose={onClose}
      maxWidthClass="sm:max-w-md"
      variant="grouped"
      ariaLabel={isZh ? '登機前離線打包' : 'Pre-flight Offline Pack'}
    >
      <IosNavBar
        title={isZh ? '登機前離線打包' : 'Pre-flight Offline Pack'}
        subtitle={trip.destination || trip.title}
        leftLabel={isZh ? '關閉' : 'Close'}
        onLeftClick={onClose}
        rightLabel={isZh ? '完成' : 'Done'}
        onRightClick={onClose}
      />

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] space-y-4">
        {packError && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300 text-xs">
            {packError}
          </div>
        )}

        <IosInsetGroup
          header={isZh ? '離線快取項目' : 'Offline Caches'}
          footer={
            isZh
              ? '完成打包後，在飛機上或無網路環境也能查詢最新匯率、氣象與憑證圖片。'
              : 'Once packed, exchange rates, weather, and vouchers remain available without internet.'
          }
        >
          <IosRow
            icon={<Coins className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />}
            label={isZh ? '即時匯率' : 'Exchange Rates'}
            subtitle={isZh ? '13 種旅遊幣別基準' : '13 travel currencies'}
            trailing={renderBadge(fxStatus, isZh ? '最新' : 'Fresh', isZh ? '待更新' : 'Pending')}
          />
          <IosRow
            icon={<CloudSun className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />}
            label={isZh ? '目的地氣象預報' : 'Weather Forecast'}
            subtitle={trip.destination || (isZh ? '依景點座標' : 'By trip coordinates')}
            trailing={renderBadge(weatherStatus, isZh ? '已快取' : 'Cached', isZh ? '待更新' : 'Pending')}
          />
          <IosRow
            icon={<ImageIcon className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />}
            label={isZh ? '相片、發票與憑證圖檔' : 'Photos, Receipts & Vouchers'}
            subtitle={
              mediaStats.total > 0
                ? `${mediaStats.cached} / ${mediaStats.total} ${isZh ? '已存本機' : 'cached locally'}`
                : isZh
                  ? '此旅程無待快取本機媒體'
                  : 'No local media assets to prefetch'
            }
            trailing={renderBadge(mediaStatus, isZh ? '齊全' : 'Ready', isZh ? '待補抓' : 'Pending')}
          />
        </IosInsetGroup>

        <IosInsetGroup header={isZh ? '出發前檢查' : 'Pre-departure Checks'}>
          <IosRow
            icon={<Plane className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />}
            label={isZh ? '待補訂位代號' : 'Placeholder Booking Codes'}
            subtitle={
              pendingVoucherCodes.length > 0
                ? isZh
                  ? `尚有 ${pendingVoucherCodes.length} 筆憑證代號待確認`
                  : `${pendingVoucherCodes.length} voucher code(s) need confirmation`
                : isZh
                  ? '所有訂位憑證皆已填寫正式代號'
                  : 'All booking codes look valid'
            }
            onClick={
              pendingVoucherCodes.length > 0 && onNavigateToPrep
                ? () => {
                    onClose();
                    onNavigateToPrep('bookings');
                  }
                : undefined
            }
            trailing={
              pendingVoucherCodes.length > 0 ? (
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                  <span>{pendingVoucherCodes.length}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              )
            }
          />
          <IosRow
            icon={<CheckCircle2 className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />}
            label={isZh ? '行前待辦清單' : 'Pre-trip To-Dos'}
            subtitle={
              uncheckedEssentialTodos.length > 0
                ? isZh
                  ? `還有 ${uncheckedEssentialTodos.length} 項必備待辦未勾選`
                  : `${uncheckedEssentialTodos.length} essential item(s) unchecked`
                : uncheckedAllTodosCount > 0
                  ? isZh
                    ? `尚有 ${uncheckedAllTodosCount} 項一般待辦`
                    : `${uncheckedAllTodosCount} item(s) remaining`
                  : isZh
                    ? '待辦清單已全數完成'
                    : 'All to-dos completed'
            }
            onClick={
              uncheckedAllTodosCount > 0 && onNavigateToPrep
                ? () => {
                    onClose();
                    onNavigateToPrep('checklist');
                  }
                : undefined
            }
            trailing={
              uncheckedAllTodosCount > 0 ? (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500">
                  <span>{uncheckedAllTodosCount}</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              )
            }
          />
        </IosInsetGroup>

        <button
          type="button"
          disabled={isPacking}
          onClick={handlePackNow}
          className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold flex items-center justify-center gap-2 transition active:scale-[0.99] cursor-pointer disabled:opacity-55"
        >
          {isPacking ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{isZh ? '正在離線打包...' : 'Packing offline caches...'}</span>
            </>
          ) : (
            <>
              <HardDriveDownload className="w-4 h-4" />
              <span>
                {allReady
                  ? isZh
                    ? '重新更新離線快取'
                    : 'Refresh Offline Pack'
                  : isZh
                    ? '一鍵離線打包'
                    : 'Pack Everything for Offline'}
              </span>
            </>
          )}
        </button>
      </div>
    </IosModalSheet>
  );
};
