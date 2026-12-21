import React, { useMemo, useState } from 'react';
import { formatDateSlash } from '../../utils/date';
import { getPhotoWallSrc } from '../../utils/cloudImageHost';
import { MediaImage } from '../UI/MediaImage';
import { GalleryPhotoItem } from './travelHubTypes';
import {
  Camera,
  MapPin,
  Play,
  Star,
  ArrowRight,
  Image as ImageIcon,
} from 'lucide-react';

interface TravelHubGalleryViewProps {
  photos: GalleryPhotoItem[];
  onOpenLightbox: (photos: GalleryPhotoItem[], index: number, autoPlay?: boolean) => void;
  onSelectTrip: (tripId: string, targetSpotId?: string) => void;
  onCloseHub: () => void;
  hasActiveFilters?: boolean;
  onResetFilters: () => void;
}

export const TravelHubGalleryView: React.FC<TravelHubGalleryViewProps> = ({
  photos,
  onOpenLightbox,
  onSelectTrip,
  onCloseHub,
  hasActiveFilters = false,
  onResetFilters,
}) => {
  const [featuredOnly, setFeaturedOnly] = useState(false);

  const visiblePhotos = useMemo(() => {
    if (!featuredOnly) return photos;
    return photos.filter((p) => {
      const cap = (p.caption || '').trim();
      const title = (p.spotTitle || '').trim();
      return Boolean(cap && cap !== title);
    });
  }, [photos, featuredOnly]);

  const distinctTripsCount = useMemo(() => {
    return new Set(visiblePhotos.map((p) => p.tripId)).size;
  }, [visiblePhotos]);

  if (photos.length === 0) {
    return (
      <div className="py-16 text-center space-y-3">
        <div className="w-14 h-14 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
          <ImageIcon className="w-7 h-7" />
        </div>
        <div className="space-y-1">
          <h4 className="font-bold text-sm text-slate-800 dark:text-slate-200">
            {hasActiveFilters ? '此篩選條件下無相片' : '尚無相片'}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {hasActiveFilters ? '清除篩選條件以檢視全部相片。' : '在行程中上傳相片後會顯示於此。'}
          </p>
        </div>
        {hasActiveFilters && (
          <button
            type="button"
            onClick={onResetFilters}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold transition cursor-pointer"
          >
            重設篩選
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Editorial Story Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200/80 dark:border-slate-800">
        <div className="space-y-0.5">
          <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
            跨旅程相片牆
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {visiblePhotos.length} 張相片 · {distinctTripsCount} 趟旅程
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center p-1 bg-slate-100 dark:bg-slate-800 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => setFeaturedOnly(false)}
              className={`min-h-[34px] px-3 py-1 rounded-lg transition cursor-pointer whitespace-nowrap ${
                !featuredOnly
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              全部 ({photos.length})
            </button>
            <button
              type="button"
              onClick={() => setFeaturedOnly(true)}
              className={`min-h-[34px] px-3 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                featuredOnly
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Star className="w-3 h-3 text-amber-500" />
              <span>有備註</span>
            </button>
          </div>

          <button
            type="button"
            disabled={visiblePhotos.length === 0}
            onClick={() => onOpenLightbox(visiblePhotos, 0, true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white disabled:opacity-40 text-white dark:text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition active:scale-[0.98] cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>幻燈片播放</span>
          </button>
        </div>
      </div>

      {/* Responsive Masonry Waterfall or Filter Empty State */}
      {visiblePhotos.length === 0 ? (
        <div className="py-12 px-4 rounded-2xl bg-[#FAFAFA] dark:bg-slate-900/50 border border-[#E4E4E7] dark:border-slate-800 text-center space-y-2.5">
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            沒有含備註的相片
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            為相片加上說明後會顯示於此。
          </p>
          {featuredOnly && (
            <button
              type="button"
              onClick={() => setFeaturedOnly(false)}
              className="mt-1 min-h-[38px] px-4 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold cursor-pointer"
            >
              顯示全部 {photos.length} 張相片
            </button>
          )}
        </div>
      ) : (
      <div className="columns-2 sm:columns-3 xl:columns-4 gap-3 sm:gap-4 space-y-3 sm:space-y-4">
        {visiblePhotos.map((photo, idx) => {
          const cap = (photo.caption || '').trim();
          const title = (photo.spotTitle || '').trim();
          const showDistinctCaption = Boolean(cap && cap !== title);
          return (
          <div
            key={photo.id}
            onClick={() => onOpenLightbox(visiblePhotos, idx, false)}
            className="break-inside-avoid group relative rounded-2xl overflow-hidden bg-white dark:bg-[#111113] border border-zinc-200/80 dark:border-zinc-800 cursor-pointer transition hover:border-zinc-400 dark:hover:border-zinc-600"
          >
            <div className="relative overflow-hidden bg-zinc-100 dark:bg-zinc-900">
              <MediaImage
                src={getPhotoWallSrc(photo.url)}
                tripId={photo.tripId}
                ownerId={photo.ownerId}
                collabId={photo.collabId}
                alt={photo.spotTitle}
                loading="lazy"
                className="w-full h-auto object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-3">
                <span className="text-[11px] font-mono text-zinc-300 tabular-nums">
                  {photo.date ? formatDateSlash(photo.date) : ''} · {photo.tripDestination}
                </span>
                <p className="text-xs font-semibold text-white line-clamp-1 mt-0.5">
                  {photo.spotTitle}
                </p>
              </div>
            </div>

            {/* Clean Editorial Caption Strip */}
            <div className="p-3 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                  {photo.spotTitle}
                </h4>
              </div>

              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between gap-2">
                <span className="truncate flex items-center gap-1">
                  <MapPin className="w-3 h-3 shrink-0 opacity-70" />
                  <span className="truncate">{photo.tripDestination}</span>
                </span>
                {photo.date && (
                  <span className="font-mono tabular-nums shrink-0">
                    {formatDateSlash(photo.date)}
                  </span>
                )}
              </div>

              {showDistinctCaption && (
                <p className="text-[11px] text-zinc-600 dark:text-zinc-300 line-clamp-2 pt-1 border-t border-zinc-100 dark:border-zinc-800/80">
                  {cap}
                </p>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectTrip(photo.tripId, photo.spotId);
                  onCloseHub();
                }}
                className="pt-1 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white inline-flex items-center gap-1 cursor-pointer transition"
              >
                <Camera className="w-3 h-3" />
                <span className="truncate max-w-[140px]">{photo.tripTitle}</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
          );
        })}
      </div>
      )}
    </div>
  );
};
