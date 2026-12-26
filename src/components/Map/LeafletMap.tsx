import React, { useEffect, useRef, useState, useMemo } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { ItineraryItem } from '../../types/itinerary';
import { getGoogleMapsNavigationUrl, isValidCoordinate } from '../../utils/geo';
import { attachEditorialTileLayer } from '../../utils/mapTiles';
import { sanitizeExternalUrl } from '../../utils/url';
import { useModalLayer } from '../../hooks/useModalHistory';
import { MapPin, Lock, Unlock, Maximize2, X } from 'lucide-react';

function escapeHtml(str?: string | number | null): string {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface LeafletMapProps {
  items: ItineraryItem[];
  wishlistItems?: ItineraryItem[];
  onPromoteWishlistItem?: (item: ItineraryItem) => void;
  activeDayLabel?: string;
  isWishlistMode?: boolean;
  selectedItemId?: string | null;
  onSelectItem?: (item: ItineraryItem) => void;
  isPickMode?: boolean;
  onPickLocation?: (lat: number, lng: number) => void;
  onCancelPickMode?: () => void;
  pickedLocation?: { lat: number; lng: number } | null;
  defaultCenter?: { lat: number; lng: number } | null;
  heightClass?: string;
}

export const CATEGORY_COLORS: Record<string, string> = {
  spot: '#18181b',      // obsidian
  food: '#27272a',      // charcoal
  transport: '#3f3f46', // zinc-700
  hotel: '#18181b',     // obsidian
  shopping: '#27272a',  // charcoal
  activity: '#18181b',  // obsidian
  other: '#52525b',     // zinc-600
};

function isCoarseTouchDevice(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

/**
 * Compute gentle radial offsets (~15m) for pins that share identical coordinates,
 * ensuring every stacked attraction remains visible and individually tappable.
 */
function buildSpiderfiedCoords(
  entries: Array<{ item: ItineraryItem; displayNumber: number }>
): Array<{ item: ItineraryItem; displayNumber: number; lat: number; lng: number }> {
  const buckets = new Map<string, number[]>();
  entries.forEach((entry, idx) => {
    const key = `${entry.item.lat!.toFixed(5)},${entry.item.lng!.toFixed(5)}`;
    const list = buckets.get(key);
    if (list) list.push(idx);
    else buckets.set(key, [idx]);
  });

  const result = entries.map((entry) => ({
    ...entry,
    lat: entry.item.lat!,
    lng: entry.item.lng!,
  }));

  buckets.forEach((indices) => {
    if (indices.length <= 1) return;
    const radius = 0.00014; // ~15 meters
    indices.forEach((entryIdx, pos) => {
      const angle = (2 * Math.PI * pos) / indices.length - Math.PI / 2;
      result[entryIdx].lat += Math.cos(angle) * radius;
      result[entryIdx].lng += Math.sin(angle) * radius * 1.25;
    });
  });

  return result;
}

export const LeafletMap: React.FC<LeafletMapProps> = React.memo(({
  items,
  wishlistItems = [],
  onPromoteWishlistItem,
  activeDayLabel,
  isWishlistMode = false,
  selectedItemId,
  onSelectItem,
  isPickMode = false,
  onPickLocation,
  onCancelPickMode,
  pickedLocation,
  defaultCenter,
  heightClass = 'h-[360px] md:h-[460px]',
}) => {
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const wishlistLayerRef = useRef<L.LayerGroup | null>(null);
  const markersByIdRef = useRef<Map<string, { marker: L.Marker; lat: number; lng: number; displayNumber: number; item: ItineraryItem }>>(new Map());
  const routeLineRef = useRef<L.Polyline | null>(null);
  const pickMarkerRef = useRef<L.Marker | null>(null);
  const lastFittedSignatureRef = useRef<string>('');
  const isPickModeRef = useRef(isPickMode);
  isPickModeRef.current = isPickMode;

  useModalLayer(isPickMode, () => onCancelPickMode?.());

  // Keep latest callbacks in refs so parent re-renders NEVER destroy markers or reset user pan/zoom
  const onSelectItemRef = useRef(onSelectItem);
  onSelectItemRef.current = onSelectItem;
  const onPickLocationRef = useRef(onPickLocation);
  onPickLocationRef.current = onPickLocation;
  const onPromoteWishlistRef = useRef(onPromoteWishlistItem);
  onPromoteWishlistRef.current = onPromoteWishlistItem;

  // Prevent mobile scroll-trap: start locked on coarse touch devices until tapped or in pick mode
  const [isTouchDevice] = useState<boolean>(() => isCoarseTouchDevice());
  const [isTouchMapUnlocked, setIsTouchMapUnlocked] = useState<boolean>(false);
  const effectiveDragEnabled = !isTouchDevice || isTouchMapUnlocked || isPickMode;

  const validIndexedItems = useMemo(() => {
    const out: Array<{ item: ItineraryItem; displayNumber: number }> = [];
    items.forEach((item, idx) => {
      if (isValidCoordinate(item.lat, item.lng)) {
        out.push({ item, displayNumber: idx + 1 });
      }
    });
    return out;
  }, [items]);

  const validWishlistItems = useMemo(
    () => wishlistItems.filter((item) => isValidCoordinate(item.lat, item.lng)),
    [wishlistItems]
  );

  const hasAnyMapPins = validIndexedItems.length > 0 || (!isWishlistMode && validWishlistItems.length > 0);

  const buildMarkerIcon = (item: ItineraryItem, displayNumber: number, isSelected: boolean) => {
    const color = CATEGORY_COLORS[item.category] || '#18181b';
    const safeTitle = escapeHtml(item.title);
    const showLabelAlways = isSelected;
    if (isWishlistMode) {
      return L.divIcon({
        className: 'custom-itinerary-marker',
        html: `
          <div class="relative flex flex-col items-center group cursor-pointer" style="width:128px;margin-left:-44px;">
            <div class="px-2 py-0.5 mb-0.5 rounded-md text-[11px] font-semibold bg-white/95 dark:bg-zinc-900/95 text-zinc-900 dark:text-zinc-100 shadow-md border border-zinc-200 dark:border-zinc-700 truncate max-w-[124px] pointer-events-none transition-opacity ${
              showLabelAlways ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }">
              ${safeTitle}
            </div>
            <div class="w-7 h-7 rounded-full bg-white dark:bg-zinc-900 text-zinc-950 dark:text-zinc-100 flex items-center justify-center font-semibold text-[11px] shadow-md border-2 border-dashed border-zinc-900 dark:border-zinc-200 transition-transform transform ${
              isSelected ? 'scale-125 ring-2 ring-zinc-900/40 dark:ring-white/40' : 'hover:scale-110'
            }">
              ${displayNumber}
            </div>
          </div>
        `,
        iconSize: [40, 48],
        iconAnchor: [20, 44],
        popupAnchor: [0, -42],
      });
    }
    return L.divIcon({
      className: 'custom-itinerary-marker',
      html: `
        <div class="relative flex flex-col items-center group cursor-pointer" style="width:128px;margin-left:-44px;">
          <div class="px-2 py-0.5 mb-0.5 rounded-md text-[11px] font-semibold bg-white/95 dark:bg-zinc-900/95 text-zinc-900 dark:text-zinc-100 shadow-md border border-zinc-200 dark:border-zinc-700 truncate max-w-[124px] pointer-events-none transition-opacity ${
            showLabelAlways ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }">
            ${displayNumber}. ${safeTitle}
          </div>
          <div style="background-color: ${color};" class="w-8 h-8 rounded-full text-white flex items-center justify-center font-semibold text-xs shadow-md border-2 border-white dark:border-zinc-900 transition-transform transform ${
            isSelected ? 'scale-125 ring-4 ring-zinc-900/30 dark:ring-white/30 marker-pulse' : 'hover:scale-110'
          }">
            ${displayNumber}
          </div>
          <div style="border-top-color: ${color};" class="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[6px]"></div>
        </div>
      `,
      iconSize: [40, 58],
      iconAnchor: [20, 56],
      popupAnchor: [0, -54],
    });
  };

  const buildWishlistOverlayIcon = (item: ItineraryItem) => {
    const safeTitle = escapeHtml(item.title);
    return L.divIcon({
      className: 'custom-wishlist-marker',
      html: `
        <div class="relative flex flex-col items-center group cursor-pointer" style="width:124px;margin-left:-48px;">
          <div class="px-2 py-0.5 mb-0.5 rounded-md text-[10px] font-medium bg-white/95 dark:bg-zinc-900/95 text-zinc-700 dark:text-zinc-200 shadow-sm border border-zinc-200 dark:border-zinc-700 truncate max-w-[120px] pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity">
            口袋 · ${safeTitle}
          </div>
          <div class="w-5 h-5 rounded-full bg-white/95 dark:bg-zinc-900/95 text-zinc-900 dark:text-zinc-100 flex items-center justify-center shadow-sm border-2 border-dashed border-zinc-700 dark:border-zinc-300 group-hover:scale-115 transition-transform">
            <span class="w-1.5 h-1.5 rounded-full bg-zinc-700 dark:bg-zinc-300"></span>
          </div>
        </div>
      `,
      iconSize: [28, 38],
      iconAnchor: [14, 34],
      popupAnchor: [0, -30],
    });
  };

  // Initialize Map once with CartoDB Voyager (Light) / Dark Matter (Dark) editorial tiles
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const initialCenter: [number, number] =
      defaultCenter && isValidCoordinate(defaultCenter.lat, defaultCenter.lng)
        ? [defaultCenter.lat, defaultCenter.lng]
        : [35.6895, 139.6917];

    const map = L.map(mapContainerRef.current, {
      center: initialCenter,
      zoom: 13,
      zoomControl: true,
      attributionControl: false,
      dragging: !isCoarseTouchDevice(),
      tapHold: false,
    });

    const detachTiles = attachEditorialTileLayer(map);

    const wishlistGroup = L.layerGroup().addTo(map);
    const markersGroup = L.layerGroup().addTo(map);
    wishlistLayerRef.current = wishlistGroup;
    markersLayerRef.current = markersGroup;
    mapInstanceRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize({ pan: false });
    });
    resizeObserver.observe(mapContainerRef.current);

    return () => {
      detachTiles();
      resizeObserver.disconnect();
      map.remove();
      mapInstanceRef.current = null;
      markersLayerRef.current = null;
      wishlistLayerRef.current = null;
      markersByIdRef.current.clear();
    };
  }, []);

  // Sync touch dragging lock state
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (effectiveDragEnabled) {
      map.dragging.enable();
      map.touchZoom.enable();
    } else {
      map.dragging.disable();
    }
  }, [effectiveDragEnabled]);

  // Handle map click for Pick Mode
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const handleClick = (e: L.LeafletMouseEvent) => {
      if (isPickMode && onPickLocationRef.current) {
        onPickLocationRef.current(e.latlng.lat, e.latlng.lng);
      }
    };

    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [isPickMode]);

  // Update Picked Location Pin
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (pickMarkerRef.current) {
      pickMarkerRef.current.remove();
      pickMarkerRef.current = null;
    }

    if (pickedLocation && isValidCoordinate(pickedLocation.lat, pickedLocation.lng)) {
      const pickIcon = L.divIcon({
        className: 'custom-itinerary-marker',
        html: `
          <div class="relative flex items-center justify-center">
            <div class="w-9 h-9 rounded-full bg-rose-600 text-white flex items-center justify-center font-bold shadow-xl border-2 border-white marker-pulse">
              <svg class="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z"></path><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z"></path></svg>
            </div>
          </div>
        `,
        iconSize: [36, 36],
        iconAnchor: [18, 36],
      });

      const marker = L.marker([pickedLocation.lat, pickedLocation.lng], { icon: pickIcon }).addTo(map);
      marker
        .bindPopup(
          `<div class="p-2 text-xs text-slate-800 dark:text-slate-100"><b>已選擇座標</b><br><span class="font-mono">${pickedLocation.lat.toFixed(5)}, ${pickedLocation.lng.toFixed(5)}</span></div>`
        )
        .openPopup();
      pickMarkerRef.current = marker;
      map.setView([pickedLocation.lat, pickedLocation.lng], Math.max(map.getZoom(), 15));
    }
  }, [pickedLocation]);

  // Render Itinerary Pins & Connecting Route Line ONLY when items change
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersGroup = markersLayerRef.current;
    if (!map || !markersGroup) return;

    markersGroup.clearLayers();
    markersByIdRef.current.clear();
    if (routeLineRef.current) {
      routeLineRef.current.remove();
      routeLineRef.current = null;
    }

    if (validIndexedItems.length === 0) {
      if (!isWishlistMode && validWishlistItems.length > 0) {
        const wSig = 'w-only:' + validWishlistItems.map((it) => `${it.id}:${it.lat?.toFixed(5)}:${it.lng?.toFixed(5)}`).join('|');
        if (wSig !== lastFittedSignatureRef.current) {
          lastFittedSignatureRef.current = wSig;
          const bounds = L.latLngBounds(validWishlistItems.map((it) => [it.lat!, it.lng!] as [number, number]));
          map.fitBounds(bounds, { padding: [44, 44], maxZoom: 15 });
        }
      } else if (defaultCenter && isValidCoordinate(defaultCenter.lat, defaultCenter.lng)) {
        const cSig = `center:${defaultCenter.lat.toFixed(4)},${defaultCenter.lng.toFixed(4)}`;
        if (cSig !== lastFittedSignatureRef.current) {
          lastFittedSignatureRef.current = cSig;
          map.setView([defaultCenter.lat, defaultCenter.lng], 12);
        }
      }
      return;
    }

    const spiderfied = buildSpiderfiedCoords(validIndexedItems);
    const rawRouteLatLngs: L.LatLngExpression[] = validIndexedItems.map((e) => [e.item.lat!, e.item.lng!]);

    spiderfied.forEach(({ item, displayNumber, lat, lng }) => {
      const color = CATEGORY_COLORS[item.category] || '#0d9488';
      const safeTitle = escapeHtml(item.title);
      const safeLocation = escapeHtml(item.locationName);
      const safeTransport = escapeHtml(item.transportNote);
      const safeNotes = escapeHtml(item.notes);
      const safeStart = escapeHtml(item.startTime);
      const safeEnd = escapeHtml(item.endTime);

      const marker = L.marker([lat, lng], {
        icon: buildMarkerIcon(item, displayNumber, item.id === selectedItemId),
        zIndexOffset: item.id === selectedItemId ? 500 : 0,
      });

      const googleMapsUrl = escapeHtml(sanitizeExternalUrl(getGoogleMapsNavigationUrl(item)) || '#');

      const popupContent = document.createElement('div');
      popupContent.className = 'p-3 text-slate-800 dark:text-slate-100 text-xs w-[260px]';
      popupContent.innerHTML = `
        <div class="flex items-center gap-1.5 font-bold text-sm text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1.5 mb-2">
          <span class="w-5 h-5 rounded-full flex items-center justify-center text-white text-[10px] shrink-0 font-mono" style="background-color: ${color};">
            ${displayNumber}
          </span>
          <span class="truncate">${safeTitle}</span>
        </div>
        <div class="text-[11px] text-slate-600 dark:text-slate-300 space-y-1 mb-2.5">
          ${safeStart ? `<div>預定時間：<b class="text-slate-800 dark:text-slate-100 font-mono">${safeStart}${safeEnd ? ` ~ ${safeEnd}` : ''}</b></div>` : ''}
          ${safeLocation ? `<div class="truncate text-slate-700 dark:text-slate-200">${safeLocation}</div>` : ''}
          ${safeTransport ? `<div class="text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 p-1.5 rounded"><span class="font-bold">[交通]</span> ${safeTransport}</div>` : ''}
          ${safeNotes ? `<div class="text-slate-500 dark:text-slate-400 line-clamp-2">${safeNotes}</div>` : ''}
        </div>
        <div class="pt-2 border-t border-slate-100 dark:border-slate-800">
          <a href="${googleMapsUrl}" target="_blank" rel="noopener noreferrer" style="background-color: #18181b !important; color: #ffffff !important; text-decoration: none !important; white-space: nowrap !important;" class="w-full flex items-center justify-center gap-1 py-2 px-3 rounded-lg font-semibold text-[11px] hover:opacity-90 transition">
            <span style="color: #ffffff !important; font-weight: 600; white-space: nowrap !important;">Google 地圖導航</span>
          </a>
        </div>
      `;

      marker.bindPopup(popupContent, {
        maxWidth: 276,
        autoPanPaddingTopLeft: L.point(16, 64),
        autoPanPaddingBottomRight: L.point(16, 24),
      });

      marker.on('click', (ev: L.LeafletMouseEvent) => {
        if (isPickModeRef.current && onPickLocationRef.current) {
          marker.closePopup();
          onPickLocationRef.current(ev.latlng.lat, ev.latlng.lng);
          return;
        }
        if (onSelectItemRef.current) onSelectItemRef.current(item);
      });

      markersGroup.addLayer(marker);
      markersByIdRef.current.set(item.id, { marker, lat, lng, displayNumber, item });
    });

    if (!isWishlistMode && rawRouteLatLngs.length > 1) {
      const polyline = L.polyline(rawRouteLatLngs, {
        color: '#27272a',
        weight: 2.5,
        opacity: 0.68,
        dashArray: '5, 7',
      }).addTo(map);
      routeLineRef.current = polyline;
    }

    // Fit map ONLY when the day's coordinate geometry changes (never reset user zoom when checking off spots!)
    const coordSignature = `${isWishlistMode ? 'w:' : 'd:'}` + validIndexedItems
      .map((e) => `${e.item.id}:${e.item.lat?.toFixed(5)}:${e.item.lng?.toFixed(5)}`)
      .join('|');
    if (coordSignature !== lastFittedSignatureRef.current) {
      lastFittedSignatureRef.current = coordSignature;
      const bounds = L.latLngBounds(rawRouteLatLngs);
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 16 });
    }
  }, [validIndexedItems, validWishlistItems, isWishlistMode, defaultCenter]);

  // Render Unscheduled Wishlist / Rainy-Day Backup Overlay Pins (hollow dashed rings)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const wishlistGroup = wishlistLayerRef.current;
    if (!map || !wishlistGroup) return;

    wishlistGroup.clearLayers();
    if (isWishlistMode || validWishlistItems.length === 0) return;

    validWishlistItems.forEach((item) => {
      const marker = L.marker([item.lat!, item.lng!], {
        icon: buildWishlistOverlayIcon(item),
        zIndexOffset: -50,
      });

      const safeTitle = escapeHtml(item.title);
      const safeLocation = escapeHtml(item.locationName || item.address);
      const safeNotes = escapeHtml(item.notes);
      const googleMapsUrl = escapeHtml(sanitizeExternalUrl(getGoogleMapsNavigationUrl(item)) || '#');
      const dayLabel = escapeHtml(activeDayLabel || '這一天');

      const popupContent = document.createElement('div');
      popupContent.className = 'p-3 text-zinc-800 dark:text-zinc-100 text-xs w-[240px]';
      popupContent.innerHTML = `
        <div class="text-[10px] font-medium uppercase tracking-wider text-zinc-400 mb-0.5">口袋備案</div>
        <div class="font-semibold text-sm text-zinc-950 dark:text-white pb-1.5 mb-2 border-b border-zinc-100 dark:border-zinc-800 truncate">${safeTitle}</div>
        <div class="text-[11px] text-zinc-500 dark:text-zinc-400 space-y-1 mb-2.5">
          ${safeLocation ? `<div class="truncate text-zinc-700 dark:text-zinc-200">${safeLocation}</div>` : ''}
          ${safeNotes ? `<div class="line-clamp-2">${safeNotes}</div>` : ''}
        </div>
        <div class="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center gap-1.5">
          ${
            onPromoteWishlistRef.current
              ? `<button type="button" data-promote-wishlist="true" style="background-color: #18181b; color: #ffffff;" class="flex-1 py-1.5 px-2.5 rounded-lg font-medium text-[11px] hover:opacity-90 transition cursor-pointer">排進 ${dayLabel}</button>`
              : ''
          }
          <a href="${googleMapsUrl}" target="_blank" rel="noopener noreferrer" class="py-1.5 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 font-medium text-[11px] text-center hover:bg-zinc-50 dark:hover:bg-zinc-800 transition" style="text-decoration: none;">導航</a>
        </div>
      `;

      const promoteBtn = popupContent.querySelector<HTMLButtonElement>('[data-promote-wishlist="true"]');
      if (promoteBtn) {
        promoteBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          marker.closePopup();
          onPromoteWishlistRef.current?.(item);
        });
      }

      marker.bindPopup(popupContent, {
        maxWidth: 260,
        autoPanPaddingTopLeft: L.point(16, 64),
        autoPanPaddingBottomRight: L.point(16, 24),
      });

      wishlistGroup.addLayer(marker);
    });
  }, [validWishlistItems, isWishlistMode, activeDayLabel]);

  // Smoothly update selected highlight & pan WITHOUT rebuilding markers or wiping zoom
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    markersByIdRef.current.forEach((entry, id) => {
      const isSelected = id === selectedItemId;
      entry.marker.setIcon(buildMarkerIcon(entry.item, entry.displayNumber, isSelected));
      entry.marker.setZIndexOffset(isSelected ? 500 : 0);
      if (isSelected) {
        entry.marker.openPopup();
        map.panTo([entry.lat, entry.lng], { animate: true });
      }
    });
  }, [selectedItemId]);

  const handleFitBounds = () => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const pts: Array<[number, number]> =
      validIndexedItems.length > 0
        ? validIndexedItems.map((e) => [e.item.lat!, e.item.lng!])
        : !isWishlistMode
          ? validWishlistItems.map((it) => [it.lat!, it.lng!])
          : [];
    if (pts.length === 0) return;
    const bounds = L.latLngBounds(pts);
    map.fitBounds(bounds, { padding: [44, 44], maxZoom: 16 });
  };

  return (
    <div
      className={`relative isolate z-0 w-full ${heightClass} rounded-2xl overflow-hidden shadow-inner border border-[#E4E4E7] dark:border-slate-800 bg-[#FAFAFA] dark:bg-slate-950 ${
        !effectiveDragEnabled ? 'touch-pan-y' : ''
      }`}
    >
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Pick Mode Interactive Floating Bar (with explicit Cancel / Back to Form button!) */}
      {isPickMode && (
        <div className="absolute top-3 inset-x-3 z-[450] flex items-center justify-between gap-2 bg-zinc-950/95 text-white px-3.5 py-2 rounded-xl text-xs font-medium shadow-lg border border-zinc-700/80 backdrop-blur-md">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-4 h-4 text-zinc-300 shrink-0" />
            <span className="truncate">點擊地圖任意位置選取座標</span>
          </div>
          {onCancelPickMode && (
            <button
              type="button"
              onClick={onCancelPickMode}
              className="min-h-[32px] px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white font-semibold text-[11px] flex items-center gap-1 shrink-0 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>取消返回</span>
            </button>
          )}
        </div>
      )}

      {/* Mobile Scroll-Trap Protection Toggle Pill */}
      {isTouchDevice && !isPickMode && hasAnyMapPins && (
        <button
          type="button"
          onClick={() => setIsTouchMapUnlocked((prev) => !prev)}
          className={`absolute top-3 right-3 z-[450] min-h-[36px] px-3 py-1.5 rounded-full text-[11px] font-semibold shadow-md border backdrop-blur-md flex items-center gap-1.5 transition cursor-pointer ${
            isTouchMapUnlocked
              ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-800 dark:border-zinc-200'
              : 'bg-white/95 dark:bg-zinc-900/95 text-zinc-700 dark:text-zinc-200 border-zinc-200 dark:border-zinc-700'
          }`}
        >
          {isTouchMapUnlocked ? (
            <>
              <Unlock className="w-3.5 h-3.5" />
              <span>拖曳已解鎖</span>
            </>
          ) : (
            <>
              <Lock className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
              <span>點此移動地圖</span>
            </>
          )}
        </button>
      )}

      {/* Fit Bounds Button */}
      {hasAnyMapPins && !isPickMode && (
        <button
          type="button"
          onClick={handleFitBounds}
          aria-label="全景縮放"
          className="absolute bottom-3 left-3 z-[450] min-h-[36px] px-2.5 py-1.5 rounded-xl bg-white/95 dark:bg-zinc-900/95 text-zinc-700 dark:text-zinc-200 text-[11px] font-semibold shadow-md border border-zinc-200 dark:border-zinc-700 flex items-center gap-1.5 hover:bg-white dark:hover:bg-zinc-800 transition cursor-pointer"
        >
          <Maximize2 className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
          <span>全景</span>
        </button>
      )}

      {/* Empty coordinates notice (guards validIndexedItems, not just items.length) */}
      {validIndexedItems.length === 0 && (isWishlistMode || validWishlistItems.length === 0) && !isPickMode && (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-50/90 dark:bg-[#0A0A0B]/85 backdrop-blur-[2px] z-[440] p-4 text-center">
          <div className="max-w-xs">
            <p className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
              {isWishlistMode ? '口袋名單尚無座標點位' : '當天尚無座標景點'}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1">
              編輯景點時貼上 Google Maps 連結或選取座標，即可在地圖顯示位置。
            </p>
          </div>
        </div>
      )}
    </div>
  );
});
