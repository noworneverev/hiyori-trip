import React, { useMemo, useState } from 'react';
import { Trip } from '../../types/itinerary';
import { Language } from '../../utils/i18n';
import { formatDistance } from '../../utils/geo';
import { formatMonthDaySlash } from '../../utils/date';
import {
  buildPullSpotCandidates,
  PullSpotCandidate,
  SpotMoveSource,
} from '../../utils/itineraryOps';
import { IosModalSheet, IosNavBar } from '../UI/IosPrimitives';
import { AlertTriangle, ArrowDownToLine, Search, X } from 'lucide-react';

interface PullSpotSheetProps {
  trip: Trip;
  targetDayNumber: number;
  targetDayDate: string;
  anchorCoord?: { lat: number; lng: number } | null;
  anchorLabel?: string;
  lang: Language;
  onPull: (source: SpotMoveSource) => void;
  onClose: () => void;
}

export const PullSpotSheet: React.FC<PullSpotSheetProps> = ({
  trip,
  targetDayNumber,
  targetDayDate,
  anchorCoord,
  anchorLabel,
  lang,
  onPull,
  onClose,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const [sourceFilter, setSourceFilter] = useState<'all' | 'wishlist' | number>('all');
  const [query, setQuery] = useState('');

  const allCandidates = useMemo(
    () => buildPullSpotCandidates(trip, targetDayNumber, targetDayDate, anchorCoord, lang),
    [trip, targetDayNumber, targetDayDate, anchorCoord, lang]
  );

  // Only list filter pills that actually have candidates
  const sourceTabs = useMemo(() => {
    const tabs: Array<{ key: 'all' | 'wishlist' | number; label: string; count: number }> = [
      { key: 'all', label: isZh ? '全部' : 'All', count: allCandidates.length },
    ];
    const wishlistCount = allCandidates.filter((c) => c.source.kind === 'wishlist').length;
    if (wishlistCount > 0) {
      tabs.push({ key: 'wishlist', label: isZh ? '口袋' : 'Saved', count: wishlistCount });
    }
    (trip.days || []).forEach((d) => {
      if (d.dayNumber === targetDayNumber) return;
      const cnt = allCandidates.filter(
        (c) => c.source.kind === 'day' && c.source.dayNumber === d.dayNumber
      ).length;
      if (cnt > 0) {
        tabs.push({ key: d.dayNumber, label: `D${d.dayNumber}`, count: cnt });
      }
    });
    return tabs;
  }, [allCandidates, trip.days, targetDayNumber, isZh]);

  const filteredCandidates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allCandidates.filter((c) => {
      if (sourceFilter === 'wishlist' && c.source.kind !== 'wishlist') return false;
      if (typeof sourceFilter === 'number') {
        if (c.source.kind !== 'day' || c.source.dayNumber !== sourceFilter) return false;
      }
      if (!q) return true;
      return (
        c.item.title.toLowerCase().includes(q) ||
        (c.item.locationName || '').toLowerCase().includes(q) ||
        (c.item.address || '').toLowerCase().includes(q) ||
        (c.item.notes || '').toLowerCase().includes(q)
      );
    });
  }, [allCandidates, sourceFilter, query]);

  const renderCandidateRow = (candidate: PullSpotCandidate) => {
    const { item, source, sourceLabel, distanceKm, guards } = candidate;
    const key =
      source.kind === 'wishlist'
        ? `w-${source.itemId}`
        : `d${source.dayNumber}-${source.itemId}`;

    return (
      <div
        key={key}
        className="py-3.5 px-4 flex items-start justify-between gap-3 hover:bg-zinc-50/80 dark:hover:bg-zinc-900/50 transition"
      >
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-1.5 flex-wrap text-xs text-zinc-500 dark:text-zinc-400">
            <span className="font-mono tabular-nums font-medium text-zinc-700 dark:text-zinc-300">
              {sourceLabel}
            </span>
            {distanceKm !== null && (
              <>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                <span className="font-mono tabular-nums">
                  {isZh ? `距 ${formatDistance(distanceKm, lang)}` : formatDistance(distanceKm, lang)}
                </span>
              </>
            )}
            {item.startTime && (
              <>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                <span className="font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                  {isZh ? `原 ${item.startTime}` : item.startTime}
                </span>
              </>
            )}
          </div>

          <h4 className="text-sm font-semibold text-zinc-950 dark:text-white leading-snug">
            {item.title}
          </h4>

          {(item.locationName || item.address) && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
              {item.locationName || item.address}
            </p>
          )}

          {guards.length > 0 && (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5 text-[11px] text-amber-700 dark:text-amber-400 font-medium">
              {guards.map((g, idx) => (
                <span key={idx} className="inline-flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>{g.message}</span>
                </span>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onPull(source)}
          className="mt-1 min-h-[34px] px-3 py-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0A0A0B] hover:border-zinc-900 dark:hover:border-zinc-300 hover:bg-zinc-950 hover:text-white dark:hover:bg-zinc-100 dark:hover:text-zinc-950 text-zinc-900 dark:text-zinc-100 text-xs font-medium inline-flex items-center gap-1 shrink-0 transition cursor-pointer"
        >
          <ArrowDownToLine className="w-3.5 h-3.5" />
          <span>{isZh ? `移至 D${targetDayNumber}` : `Move to D${targetDayNumber}`}</span>
        </button>
      </div>
    );
  };

  return (
    <IosModalSheet
      onClose={onClose}
      variant="surface"
      maxWidthClass="sm:max-w-lg"
      zIndexClass="z-[74]"
      ariaLabel={isZh ? `從其他天移入 Day ${targetDayNumber}` : `Move spots to Day ${targetDayNumber}`}
    >
      <IosNavBar
        title={isZh ? `移入 Day ${targetDayNumber}` : `Move to Day ${targetDayNumber}`}
        subtitle={
          isZh
            ? `${formatMonthDaySlash(targetDayDate)} · 選取後會自原日期移至此天`
            : `${formatMonthDaySlash(targetDayDate)} · Moves spot here`
        }
        leftLabel={isZh ? '關閉' : 'Close'}
        onLeftClick={onClose}
      />

      {/* Filter Strip & Compact Search */}
      <div className="px-4 py-3 border-b border-zinc-200/80 dark:border-zinc-800/80 space-y-2.5 shrink-0">
        <div className="flex items-center gap-2 px-2.5 h-9 rounded-lg bg-zinc-100/90 dark:bg-zinc-900 border border-transparent focus-within:bg-white dark:focus-within:bg-zinc-950 focus-within:border-zinc-300 dark:focus-within:border-zinc-700 transition">
          <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isZh ? '搜尋未完成景點或口袋名單...' : 'Search unvisited spots...'}
            className="w-full bg-transparent text-[16px] sm:text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-hidden"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-0.5 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
              aria-label="清除搜尋"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {sourceTabs.length > 1 && (
          <div className="flex items-center gap-1 overflow-x-auto scrollbar-none">
            {sourceTabs.map((tab) => {
              const active = sourceFilter === tab.key;
              return (
                <button
                  key={String(tab.key)}
                  type="button"
                  onClick={() => setSourceFilter(tab.key)}
                  className={`h-7 px-2.5 rounded-md text-xs shrink-0 inline-flex items-center gap-1 transition cursor-pointer ${
                    active
                      ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                      : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 font-medium'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono tabular-nums text-[10px] ${
                      active ? 'opacity-75' : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {anchorCoord && anchorLabel && (
          <p className="text-[11px] text-zinc-400 dark:text-zinc-500 truncate">
            {isZh ? `依距離「${anchorLabel}」由近到遠排序` : `Sorted nearest to ${anchorLabel}`}
          </p>
        )}
      </div>

      {/* Candidate List */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
        {filteredCandidates.length === 0 ? (
          <div className="py-16 px-4 text-center space-y-1.5">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
              {allCandidates.length === 0
                ? isZh ? '其他天與口袋名單目前沒有未完成景點' : 'No unvisited spots in other days'
                : isZh ? '找不到符合條件的景點' : 'No matching spots'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {filteredCandidates.map(renderCandidateRow)}
          </div>
        )}
      </div>
    </IosModalSheet>
  );
};
