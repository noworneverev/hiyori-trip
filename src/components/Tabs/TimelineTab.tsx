import React, { useState, useMemo, useEffect, useRef, Suspense, lazy } from 'react';
import { Trip, DayPlan, ItineraryItem } from '../../types/itinerary';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useModalLayer } from '../../hooks/useModalHistory';

// Heavy map / overview chunks are loaded on demand so Leaflet never blocks first paint.
const LeafletMap = lazy(() => import('../Map/LeafletMap').then((m) => ({ default: m.LeafletMap })));
const ItineraryOverviewTable = lazy(() =>
  import('../Itinerary/ItineraryOverviewTable').then((m) => ({ default: m.ItineraryOverviewTable }))
);

const LazyPanelFallback: React.FC<{ height?: number }> = ({ height = 220 }) => (
  <div
    style={{ height }}
    className="w-full rounded-2xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200 dark:border-zinc-800 animate-pulse"
  />
);
import {
  calculateDistanceKm,
  formatDistance,
  estimateTravelTime,
  getGoogleMapsNavigationUrl,
  getGoogleMapsRouteUrl,
  isValidCoordinate,
} from '../../utils/geo';
import {
  formatDateSlash,
  formatMonthDaySlash,
  formatMinutesToHHMM,
  getDayOfWeek,
  isDateToday,
  addDaysLocal,
  normalizeDateKey,
  sortItineraryItemsByTime,
  getSuggestedNextStartTime,
  parseTimeToMinutes,
  isOvernightTimeRange,
  detectDayTimeConflicts,
  autoShiftDayConflicts,
  DayConflictReport,
} from '../../utils/date';
import {
  checkSpotScheduleGuard,
  formatHoursSummary,
  rippleDaySchedule,
} from '../../utils/scheduleGuard';
import { resolveDestinationTimezone } from '../../utils/timezone';
import {
  fetchTripWeatherByDay,
  DayWeatherStatus,
  getWeatherDescription,
} from '../../utils/weather';
import { Language, TRANSLATIONS } from '../../utils/i18n';
import { sanitizeExternalUrl } from '../../utils/url';
import { garbageCollectOrphanedMedia } from '../../utils/image';
import { getStoredTrips } from '../../utils/storage';
import { triggerHaptic } from '../../utils/pwaUpdater';
import { copyTextToClipboard } from '../../utils/clipboard';
import { IosActionSheet, IosModalSheet, IosNavBar, IosInsetGroup } from '../UI/IosPrimitives';
import { PullSpotSheet } from '../Modals/PullSpotSheet';
import {
  getDayAnchorCoord,
  moveSpotToDay,
  SpotMoveSource,
  stashSpotToWishlist,
  swapTripDays,
} from '../../utils/itineraryOps';
import {
  Calendar,
  Clock,
  MapPin,
  Navigation,
  Plus,
  Trash2,
  Edit2,
  CheckCircle2,
  Circle,
  Bus,
  DollarSign,
  ChevronDown,
  ChevronUp,
  Map as MapIcon,
  Footprints,
  Landmark,
  Utensils,
  Train,
  Hotel,
  Camera,
  ShoppingBag,
  Compass,
  Pin,
  Search,
  X,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Check,
  AlertTriangle,
  Umbrella,
  CloudSun,
  Sun,
  Cloud,
  CloudRain,
  Snowflake,
  CloudLightning,
  MoreHorizontal,
  Copy,
  CalendarArrowUp,
  ArrowDownToLine,
  ArrowLeftRight,
  GripVertical,
  ArrowRight,
  Phone,
  Ticket,
  Bookmark,
} from 'lucide-react';

function extractPhoneFromText(text?: string): string | undefined {
  if (!text) return undefined;
  const match = text.match(/(?:\+\d{1,3}[-\s]?)?(?:0\d{1,4}[-\s]?\d{1,4}[-\s]?\d{3,4})/);
  return match ? match[0].trim() : undefined;
}

function isLikelyDirectImageUrl(url?: string): boolean {
  if (!url) return false;
  if (url.startsWith('data:image/') || url.startsWith('media:') || url.startsWith('blob:')) return true;
  if (/photos\.app\.goo\.gl|photos\.google\.com\/share|drive\.google\.com\/file/i.test(url)) return false;
  return /\.(jpe?g|png|webp|gif|avif|heic)(\?|$)/i.test(url) || /lh\d\.googleusercontent\.com/i.test(url);
}

function renderTimelineWeatherIcon(code?: number): React.ReactNode {
  if (code === undefined) return <CloudSun className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />;
  if (code === 0) return <Sun className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />;
  if (code === 1 || code === 2) return <CloudSun className="w-3.5 h-3.5 text-amber-500 dark:text-amber-300" />;
  if (code === 3 || code === 45 || code === 48) return <Cloud className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />;
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return <CloudRain className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />;
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return <Snowflake className="w-3.5 h-3.5 text-sky-500 dark:text-sky-300" />;
  if (code >= 95) return <CloudLightning className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />;
  return <CloudSun className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />;
}
import { MediaImage } from '../UI/MediaImage';
import { scheduleDeferredMediaGc } from '../../utils/deferredMediaGc';

interface TimelineTabProps {
  trip: Trip;
  lang: Language;
  canEdit?: boolean;
  onUpdateTrip: (updatedTrip: Trip) => void;
  onShowToast?: (
    msg: string,
    options?: { undoLabel?: string; onUndo?: () => void; durationMs?: number }
  ) => void;
  onOpenAddItem: (dayNumber: number, suggestedStartTime?: string, initialSearchQuery?: string) => void;
  onOpenEditItem: (item: ItineraryItem, dayNumber: number) => void;
  isPickMode: boolean;
  onStartMapPick: () => void;
  onCancelMapPick?: () => void;
  pickedCoords: { lat: number; lng: number } | null;
  onPickLocation: (lat: number, lng: number) => void;
  onOpenMemories?: (spotId?: string) => void;
  requireAuth?: (action: () => void, reason?: string) => boolean;
  isNavHidden?: boolean;
  requestedDay?: { dayNumber: number; nonce: number } | null;
}

const CATEGORY_MAP: Record<
  string,
  { labelKey: string; fallbackLabel: string; icon: React.ComponentType<{ className?: string }>; text: string }
> = {
  spot: { labelKey: 'cat_spot', fallbackLabel: '景點', icon: Landmark, text: 'text-zinc-600 dark:text-zinc-300' },
  food: { labelKey: 'cat_food', fallbackLabel: '美食', icon: Utensils, text: 'text-zinc-600 dark:text-zinc-300' },
  transport: { labelKey: 'cat_transport', fallbackLabel: '交通', icon: Train, text: 'text-zinc-600 dark:text-zinc-300' },
  hotel: { labelKey: 'cat_hotel', fallbackLabel: '住宿', icon: Hotel, text: 'text-zinc-600 dark:text-zinc-300' },
  shopping: { labelKey: 'cat_shopping', fallbackLabel: '購物', icon: ShoppingBag, text: 'text-zinc-600 dark:text-zinc-300' },
  activity: { labelKey: 'cat_activity', fallbackLabel: '體驗', icon: Compass, text: 'text-zinc-600 dark:text-zinc-300' },
  other: { labelKey: 'cat_other', fallbackLabel: '其他', icon: Pin, text: 'text-zinc-500 dark:text-zinc-400' },
};

/**
 * Detect whether a touch target sits inside a nested horizontally scrollable element
 * (such as thumbnail photo carousels) so day-swipe never fights horizontal scroll.
 */
function isInsideHorizontalScroller(target: EventTarget | null): boolean {
  let node = target instanceof HTMLElement ? target : null;
  while (node) {
    if (node.dataset?.noDaySwipe === 'true') return true;
    const style = window.getComputedStyle(node);
    const ox = style.overflowX;
    if ((ox === 'auto' || ox === 'scroll') && node.scrollWidth > node.clientWidth + 4) {
      return true;
    }
    node = node.parentElement;
  }
  return false;
}

export const TimelineTab: React.FC<TimelineTabProps> = ({
  trip,
  lang,
  canEdit = true,
  onUpdateTrip,
  onShowToast,
  onOpenAddItem,
  onOpenEditItem,
  isPickMode,
  onCancelMapPick,
  pickedCoords,
  onPickLocation,
  onOpenMemories,
  requireAuth,
  isNavHidden = false,
  requestedDay = null,
}) => {
  const t = TRANSLATIONS[lang];
  const isZh = lang === 'zh' || lang === 'zh-CN';

  // Resolve destination timezone for accurate Today highlighting & weather splitting
  const firstTripCoords = useMemo(() => {
    if (isValidCoordinate(trip.destinationLat, trip.destinationLng)) {
      return { lat: trip.destinationLat!, lng: trip.destinationLng! };
    }
    for (const d of trip.days || []) {
      const it = d.items.find((i) => isValidCoordinate(i.lat, i.lng));
      if (it) return { lat: it.lat!, lng: it.lng! };
    }
    return null;
  }, [trip.destinationLat, trip.destinationLng, trip.days]);

  const destTzInfo = useMemo(
    () => resolveDestinationTimezone(trip.destination, firstTripCoords),
    [trip.destination, firstTripCoords]
  );

  const [timelineViewMode, setTimelineViewMode] = useState<'daily' | 'overview' | 'wishlist'>('daily');
  const [selectedDayNumber, setSelectedDayNumber] = useState<number>(() => {
    const todayInTrip = (trip.days || []).find((d) => isDateToday(d.date, destTzInfo.tz));
    return todayInTrip ? todayInTrip.dayNumber : trip.days[0]?.dayNumber || 1;
  });
  const [promoteWishlistItem, setPromoteWishlistItem] = useState<ItineraryItem | null>(null);
  const [rippleOfferDay, setRippleOfferDay] = useState<number | null>(null);
  const wishlistItems = trip.wishlist || [];

  // Pointer Drag-to-Reorder state (zero-dependency, iOS Safari PWA friendly)
  const [dragState, setDragState] = useState<{ fromIndex: number; overIndex: number } | null>(null);
  const dragStateRef = useRef<{ fromIndex: number; overIndex: number } | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const handleReorderRef = useRef<(from: number, to: number) => void>(() => {});

  useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  // Always release global pointer listeners & timers on unmount
  useEffect(() => {
    return () => {
      dragCleanupRef.current?.();
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [expandedNoteIds, setExpandedNoteIds] = useState<Record<string, boolean>>({});
  const [isMapExpanded, setIsMapExpanded] = useState<boolean>(
    () => typeof window !== 'undefined' && window.innerWidth >= 1024
  );
  const [spotSearchQuery, setSpotSearchQuery] = useState('');
  const [dayWeatherMap, setDayWeatherMap] = useState<Record<number, DayWeatherStatus>>({});
  const [isWeatherLoading, setIsWeatherLoading] = useState(false);

  // Read-Only Spot Detail Sheet (prevents accidental edits while walking)
  const [detailSpot, setDetailSpot] = useState<{ item: ItineraryItem; index: number } | null>(null);
  const [copiedDetailField, setCopiedDetailField] = useState<'address' | 'code' | 'phone' | null>(null);

  // Inline Day Theme & Notes Editor
  const [isEditingDayHeader, setIsEditingDayHeader] = useState(false);
  const [dayThemeDraft, setDayThemeDraft] = useState('');
  const [dayNotesDraft, setDayNotesDraft] = useState('');

  // Commercial Action Sheets: Spot More Menu, Move-to-Day Picker, Pull Spot Sheet, Swap Day Sheet, Delete Confirms
  const [actionMenuItem, setActionMenuItem] = useState<{ item: ItineraryItem; index: number } | null>(null);
  const [moveDayItem, setMoveDayItem] = useState<ItineraryItem | null>(null);
  const [showPullSheet, setShowPullSheet] = useState(false);
  const [showSwapDaySheet, setShowSwapDaySheet] = useState(false);
  const [confirmDeleteItem, setConfirmDeleteItem] = useState<ItineraryItem | null>(null);
  const [confirmDeleteDay, setConfirmDeleteDay] = useState<DayPlan | null>(null);

  // Reset selectedDayNumber cleanly when switching trips
  const prevTripIdRef = useRef<string>(trip.id);
  useEffect(() => {
    if (prevTripIdRef.current !== trip.id) {
      prevTripIdRef.current = trip.id;
      const todayInTrip = (trip.days || []).find((d) => isDateToday(d.date, destTzInfo.tz));
      setSelectedDayNumber(todayInTrip ? todayInTrip.dayNumber : trip.days[0]?.dayNumber || 1);
      setSelectedItemId(null);
      setSpotSearchQuery('');
      setIsEditingDayHeader(false);
    }
  }, [trip.id, trip.days, destTzInfo.tz]);

  // Clamp selectedDayNumber if days array shrinks (e.g. after deleting a day or shortening trip)
  useEffect(() => {
    if (trip.days.length > 0 && !trip.days.some((d) => d.dayNumber === selectedDayNumber)) {
      setSelectedDayNumber(trip.days[trip.days.length - 1].dayNumber);
    }
  }, [trip.days, selectedDayNumber]);

  // P0 FIX: Auto-expand map and exit overview whenever Map Pick Mode is activated
  useEffect(() => {
    if (isPickMode) {
      setTimelineViewMode('daily');
      setIsMapExpanded(true);
      setTimeout(() => {
        document.getElementById('timeline-day-map')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 80);
    }
  }, [isPickMode]);

  // Jump cleanly when another tab requests a specific day
  useEffect(() => {
    if (requestedDay && requestedDay.dayNumber > 0) {
      setSelectedDayNumber(requestedDay.dayNumber);
      setTimelineViewMode('daily');
    }
  }, [requestedDay?.dayNumber, requestedDay?.nonce]);

  // Multi-day Open-Meteo Weather Forecast (Timezone-aware, cached locally)
  const weatherSignature = useMemo(() => {
    return (trip.days || [])
      .map((d) => {
        const firstGeo = (d.items || []).find((it) => isValidCoordinate(it.lat, it.lng));
        return `${d.dayNumber}:${d.date}:${firstGeo ? `${firstGeo.lat?.toFixed(2)},${firstGeo.lng?.toFixed(2)}` : 'none'}`;
      })
      .join('|');
  }, [trip.days]);

  useEffect(() => {
    const controller = new AbortController();
    if (!trip.days || trip.days.length === 0) return;
    setIsWeatherLoading(true);
    fetchTripWeatherByDay(
      trip.days.map((d) => ({ dayNumber: d.dayNumber, date: d.date, items: d.items || [] })),
      trip.destination,
      destTzInfo.tz,
      controller.signal
    )
      .then((res) => {
        if (!controller.signal.aborted) setDayWeatherMap(res);
      })
      .catch(() => {
        // Silent graceful degradation
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsWeatherLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [trip.id, trip.destination, destTzInfo.tz, weatherSignature]);

  // Per-day time conflict analysis
  const dayConflictReports = useMemo<Record<number, DayConflictReport>>(() => {
    const map: Record<number, DayConflictReport> = {};
    (trip.days || []).forEach((d) => {
      map[d.dayNumber] = detectDayTimeConflicts(d.items || [], isZh ? 'zh' : 'en');
    });
    return map;
  }, [trip.days, isZh]);

  const [dismissedConflictKeys, setDismissedConflictKeys] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem('hiyori_dismissed_conflicts_v1');
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });

  const getConflictKey = (dayNumber: number, report?: DayConflictReport): string => {
    if (!report || report.conflicts.length === 0) return '';
    return `${trip.id}:d${dayNumber}:${report.conflicts.map((c) => c.id).join('|')}`;
  };

  const handleDismissDayConflict = (dayNumber: number, report?: DayConflictReport) => {
    const key = getConflictKey(dayNumber, report);
    if (!key) return;
    setDismissedConflictKeys((prev) => {
      const entries = Object.entries({ ...prev, [key]: true }).slice(-40);
      const next = Object.fromEntries(entries);
      try {
        localStorage.setItem('hiyori_dismissed_conflicts_v1', JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleAutoResolveDayConflicts = (dayNumber: number) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleAutoResolveDayConflicts(dayNumber), isZh ? '自動順延衝突時段' : 'Auto-resolve schedule conflicts')) {
      return;
    }
    const updatedDays = trip.days.map((d) => {
      if (d.dayNumber !== dayNumber) return d;
      return {
        ...d,
        items: autoShiftDayConflicts(d.items || [], 15),
      };
    });
    onUpdateTrip({ ...trip, days: updatedDays, updatedAt: Date.now() });
  };

  // Horizontal Day Strip scroll & compact header state
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const scrollToCenterChip = (elementId: string) => {
    const activeBtn = document.getElementById(elementId);
    const container = scrollContainerRef.current;
    if (activeBtn && container) {
      const containerWidth = container.clientWidth;
      const btnLeft = activeBtn.offsetLeft;
      const btnWidth = activeBtn.offsetWidth;
      const targetScrollLeft = btnLeft - containerWidth / 2 + btnWidth / 2;
      container.scrollTo({ left: Math.max(0, targetScrollLeft), behavior: 'smooth' });
    }
  };

  const checkScroll = () => {
    if (!scrollContainerRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
    setCanScrollLeft(scrollLeft > 6);
    setCanScrollRight(scrollLeft + clientWidth < scrollWidth - 6);
  };

  useEffect(() => {
    checkScroll();
    const el = scrollContainerRef.current;
    if (!el) return;
    el.addEventListener('scroll', checkScroll, { passive: true });
    window.addEventListener('resize', checkScroll);
    window.addEventListener('accessibility_scale_changed', checkScroll);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(checkScroll) : null;
    ro?.observe(el);
    document.fonts?.ready.then(checkScroll).catch(() => {});
    return () => {
      el.removeEventListener('scroll', checkScroll);
      window.removeEventListener('resize', checkScroll);
      window.removeEventListener('accessibility_scale_changed', checkScroll);
      ro?.disconnect();
    };
  }, [trip.days.length, wishlistItems.length]);

  useEffect(() => {
    const targetId =
      timelineViewMode === 'daily'
        ? `day-filter-chip-${selectedDayNumber}`
        : timelineViewMode === 'wishlist'
          ? 'day-filter-chip-wishlist'
          : 'day-filter-chip-overview';
    scrollToCenterChip(targetId);
  }, [selectedDayNumber, timelineViewMode]);

  const handleScrollDays = (direction: 'left' | 'right') => {
    if (!scrollContainerRef.current) return;
    scrollContainerRef.current.scrollBy({ left: direction === 'left' ? -240 : 240, behavior: 'smooth' });
  };

  // Identify Today in destination timezone
  const todayDay = useMemo(() => {
    return trip.days.find((d) => isDateToday(d.date, destTzInfo.tz));
  }, [trip.days, destTzInfo.tz]);

  const handleJumpToToday = () => {
    if (!todayDay) return;
    triggerHaptic(10);
    handleSelectDay(todayDay.dayNumber);
    setTimelineViewMode('daily');
    scrollToCenterChip(`day-filter-chip-${todayDay.dayNumber}`);
  };

  // High-Resolution Photo Overlay State
  const [overlaySpotPhoto, setOverlaySpotPhoto] = useState<{
    item: ItineraryItem;
    photoIndex: number;
  } | null>(null);
  const [overlayHighResFailed, setOverlayHighResFailed] = useState(false);
  const [isEditingOverlayGoogleUrl, setIsEditingOverlayGoogleUrl] = useState(false);
  const [overlayEditUrl, setOverlayEditUrl] = useState('');

  useBodyScrollLock(Boolean(overlaySpotPhoto));
  useModalLayer(Boolean(overlaySpotPhoto), () => setOverlaySpotPhoto(null));

  useEffect(() => {
    setOverlayHighResFailed(false);
    setIsEditingOverlayGoogleUrl(false);
    setOverlayEditUrl(overlaySpotPhoto?.item.googlePhotosUrl || '');
  }, [overlaySpotPhoto?.item.id, overlaySpotPhoto?.photoIndex]);

  const handleSaveOverlayGoogleUrl = () => {
    if (!canEdit || !overlaySpotPhoto) return;
    if (requireAuth && !requireAuth(handleSaveOverlayGoogleUrl, isZh ? '修改相片連結' : 'Edit photo link')) {
      return;
    }
    const finalUrl = sanitizeExternalUrl(overlayEditUrl) || '';
    const targetItemId = overlaySpotPhoto.item.id;

    const updatedDays = trip.days.map((d) => ({
      ...d,
      items: d.items.map((it) => (it.id === targetItemId ? { ...it, googlePhotosUrl: finalUrl || undefined } : it)),
    }));

    const updatedMemories = (trip.memories || []).map((m) =>
      m.spotId === targetItemId ? { ...m, googlePhotosUrl: finalUrl || undefined } : m
    );

    onUpdateTrip({
      ...trip,
      days: updatedDays,
      memories: updatedMemories,
      updatedAt: Date.now(),
    });

    setOverlaySpotPhoto({
      ...overlaySpotPhoto,
      item: { ...overlaySpotPhoto.item, googlePhotosUrl: finalUrl || undefined },
    });
    setIsEditingOverlayGoogleUrl(false);
  };

  // Global search matching across all scheduled days AND unscheduled wishlist
  const matchingSpots = useMemo(() => {
    if (!spotSearchQuery.trim()) return [];
    const q = spotSearchQuery.toLowerCase().trim();
    const results: { dayNumber: number; date: string; item: ItineraryItem }[] = [];
    trip.days.forEach((day) => {
      day.items.forEach((item) => {
        const titleMatch = item.title?.toLowerCase().includes(q);
        const locMatch = (item.locationName || item.address)?.toLowerCase().includes(q);
        const notesMatch = item.notes?.toLowerCase().includes(q);
        const catMatch = item.category?.toLowerCase().includes(q);
        if (titleMatch || locMatch || notesMatch || catMatch) {
          results.push({ dayNumber: day.dayNumber, date: day.date, item });
        }
      });
    });
    (trip.wishlist || []).forEach((item) => {
      const titleMatch = item.title?.toLowerCase().includes(q);
      const locMatch = (item.locationName || item.address)?.toLowerCase().includes(q);
      const notesMatch = item.notes?.toLowerCase().includes(q);
      const catMatch = item.category?.toLowerCase().includes(q);
      if (titleMatch || locMatch || notesMatch || catMatch) {
        results.push({ dayNumber: 0, date: '', item });
      }
    });
    return results;
  }, [trip.days, trip.wishlist, spotSearchQuery]);

  const handleJumpToSpot = (dayNumber: number, itemId: string) => {
    if (dayNumber === 0) {
      setSelectedItemId(itemId);
      setTimelineViewMode('wishlist');
      setSpotSearchQuery('');
      return;
    }
    setSelectedDayNumber(dayNumber);
    setSelectedItemId(itemId);
    setTimelineViewMode('daily');
    setSpotSearchQuery('');
    setTimeout(() => {
      const el = document.getElementById(`spot-card-${itemId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('ring-2', 'ring-zinc-400');
        setTimeout(() => el.classList.remove('ring-2', 'ring-zinc-400'), 1600);
      }
    }, 120);
  };

  const activeDay = trip.days.find((d) => d.dayNumber === selectedDayNumber) || trip.days[0] || {
    id: 'empty',
    dayNumber: 1,
    date: trip.startDate,
    items: [],
  };

  // Safe clamped insertion midpoint time (NEVER outputs 24:xx!)
  const getBetweenTime = (prevItem: ItineraryItem, nextItem?: ItineraryItem): string => {
    if (!nextItem) return getSuggestedNextStartTime([prevItem]);
    const prevEnd = parseTimeToMinutes(prevItem.endTime || prevItem.startTime);
    const nextStart = parseTimeToMinutes(nextItem.startTime);
    if (prevEnd !== 99999 && nextStart !== 99999 && nextStart > prevEnd) {
      const midMinutes = Math.floor((prevEnd + nextStart) / 2 / 15) * 15;
      return formatMinutesToHHMM(Math.min(23 * 60 + 55, midMinutes));
    }
    if (prevEnd !== 99999) {
      return formatMinutesToHHMM(Math.min(23 * 60 + 55, prevEnd + 30));
    }
    return '12:00';
  };

  const [slideDirection, setSlideDirection] = useState<'left' | 'right' | null>(null);
  const touchStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const handleSelectDay = (dayNum: number, dir?: 'left' | 'right') => {
    if (dayNum === selectedDayNumber) return;
    setSlideDirection(dir || (dayNum > selectedDayNumber ? 'left' : 'right'));
    setSelectedDayNumber(dayNum);
    setSelectedItemId(null);
    setIsEditingDayHeader(false);
  };

  const handlePrevDay = () => {
    if (selectedDayNumber > 1) {
      triggerHaptic(10);
      handleSelectDay(selectedDayNumber - 1, 'right');
    }
  };

  const handleNextDay = () => {
    if (selectedDayNumber < trip.days.length) {
      triggerHaptic(10);
      handleSelectDay(selectedDayNumber + 1, 'left');
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    if (dragStateRef.current) {
      touchStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    // Preserve iOS Safari edge-swipe back/forward gestures (24px edge guard)
    if (
      typeof window !== 'undefined' &&
      (touch.clientX < 24 || touch.clientX > window.innerWidth - 24)
    ) {
      touchStartRef.current = null;
      return;
    }
    if (isInsideHorizontalScroller(e.target)) {
      touchStartRef.current = null;
      return;
    }
    touchStartRef.current = { x: touch.clientX, y: touch.clientY, time: Date.now() };
  };

  const handleTouchCancel = () => {
    touchStartRef.current = null;
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!touchStartRef.current) return;
    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - touchStartRef.current.x;
    const deltaY = touch.clientY - touchStartRef.current.y;
    const deltaTime = Date.now() - touchStartRef.current.time;
    touchStartRef.current = null;

    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    if (absX >= 52 && absX > absY * 1.45 && (deltaTime < 700 || absX > 90)) {
      if (deltaX < 0) handleNextDay();
      else handlePrevDay();
    }
  };

  const handleToggleComplete = (itemId: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleToggleComplete(itemId), isZh ? '標記景點完成狀態' : 'Mark spot completed')) {
      return;
    }
    triggerHaptic(8);
    const updatedDays = trip.days.map((day) =>
      day.dayNumber === activeDay.dayNumber
        ? {
            ...day,
            items: day.items.map((it) => (it.id === itemId ? { ...it, completed: !it.completed } : it)),
          }
        : day
    );
    onUpdateTrip({ ...trip, days: updatedDays, updatedAt: Date.now() });
  };

  const executeDeleteItem = (itemId: string) => {
    if (!canEdit) return;
    const targetItem = activeDay.items.find((it) => it.id === itemId);
    const prevTripSnapshot = trip;
    const now = Date.now();
    // Guard against legacy duplicate IDs across days: only tombstone & strip linked memories
    // when no other day or wishlist still owns an item with the same ID.
    const existsElsewhere =
      trip.days.some(
        (day) => day.dayNumber !== activeDay.dayNumber && day.items.some((it) => it.id === itemId)
      ) || (trip.wishlist || []).some((w) => w.id === itemId);

    const removedMemIds = existsElsewhere
      ? []
      : (trip.memories || []).filter((m) => m.spotId === itemId).map((m) => m.id);
    const deletedItemIds: Record<string, number> = {
      ...(trip.deletedItemIds || {}),
      ...(!existsElsewhere ? { [itemId]: now } : {}),
    };
    removedMemIds.forEach((id) => {
      deletedItemIds[id] = now;
    });
    const updatedDays = trip.days.map((day) => {
      if (day.dayNumber !== activeDay.dayNumber) return day;
      return {
        ...day,
        items: day.items.filter((it) => it.id !== itemId),
      };
    });
    const updatedMemories = existsElsewhere
      ? trip.memories || []
      : (trip.memories || []).filter((m) => m.spotId !== itemId);
    const updatedTrip: Trip = {
      ...trip,
      days: updatedDays,
      memories: updatedMemories,
      deletedItemIds: Object.keys(deletedItemIds).length > 0 ? deletedItemIds : undefined,
      updatedAt: now,
    };
    onUpdateTrip(updatedTrip);
    setConfirmDeleteItem(null);
    const cancelGc = scheduleDeferredMediaGc(() =>
      getStoredTrips().map((stored) => (stored.id === updatedTrip.id ? updatedTrip : stored))
    );
    onShowToast?.(
      isZh
        ? `已刪除「${targetItem?.title || '景點'}」`
        : `Deleted "${targetItem?.title || 'spot'}"`,
      {
        onUndo: () => {
          cancelGc();
          const restoredDeleted = { ...(prevTripSnapshot.deletedItemIds || {}) };
          delete restoredDeleted[itemId];
          removedMemIds.forEach((mid) => delete restoredDeleted[mid]);
          onUpdateTrip({
            ...prevTripSnapshot,
            deletedItemIds: Object.keys(restoredDeleted).length > 0 ? restoredDeleted : undefined,
            updatedAt: Date.now(),
          });
          onShowToast?.(isZh ? '已復原景點' : 'Spot restored');
        },
      }
    );
  };

  /**
   * Smart duration-preserving reorder:
   * - If both items have different valid startTimes, swaps their startTimes while preserving EACH item's own duration.
   * - If only one or neither has a startTime (or same startTime), swaps their relative order cleanly.
   */
  const handleMoveItem = (index: number, direction: 'up' | 'down') => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleMoveItem(index, direction), isZh ? '調整景點順序' : 'Reorder spots')) {
      return;
    }
    const items = [...activeDay.items];
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= items.length) return;

    const cur = { ...items[index] };
    const target = { ...items[targetIdx] };

    const curStart = parseTimeToMinutes(cur.startTime);
    const targetStart = parseTimeToMinutes(target.startTime);

    const calcDuration = (it: ItineraryItem, sM: number): number | null => {
      const eM = parseTimeToMinutes(it.endTime);
      if (sM === 99999 || eM === 99999) return null;
      if (isOvernightTimeRange(sM, eM)) return 24 * 60 - sM + eM;
      return eM >= sM ? eM - sM : null;
    };

    if (curStart !== 99999 && targetStart !== 99999 && curStart !== targetStart) {
      const curDur = calcDuration(cur, curStart);
      const targetDur = calcDuration(target, targetStart);

      cur.startTime = formatMinutesToHHMM(targetStart);
      if (curDur !== null) {
        cur.endTime = formatMinutesToHHMM((targetStart + curDur) % (24 * 60));
      }

      target.startTime = formatMinutesToHHMM(curStart);
      if (targetDur !== null) {
        target.endTime = formatMinutesToHHMM((curStart + targetDur) % (24 * 60));
      }
    }

    items[index] = target;
    items[targetIdx] = cur;

    const sorted = sortItineraryItemsByTime(items);
    const updatedDays = trip.days.map((day) => {
      if (day.dayNumber !== activeDay.dayNumber) return day;
      return { ...day, items: sorted };
    });
    triggerHaptic(8);
    onUpdateTrip({ ...trip, days: updatedDays, updatedAt: Date.now() });
  };

  /**
   * Drag-and-drop arbitrary reorder: moves item from `fromIndex` to `toIndex`,
   * reassigning existing startTime slots across the affected slice while preserving each item's own duration.
   */
  const handleReorderItem = (fromIndex: number, toIndex: number) => {
    if (!canEdit || fromIndex === toIndex) return;
    if (requireAuth && !requireAuth(() => handleReorderItem(fromIndex, toIndex), isZh ? '拖曳調整景點順序' : 'Reorder spots')) {
      return;
    }
    const items = [...activeDay.items];
    if (fromIndex < 0 || fromIndex >= items.length || toIndex < 0 || toIndex >= items.length) return;

    const minIdx = Math.min(fromIndex, toIndex);
    const maxIdx = Math.max(fromIndex, toIndex);
    const originalStarts = items.slice(minIdx, maxIdx + 1).map((it) => parseTimeToMinutes(it.startTime));
    const allHaveValidTimes = originalStarts.every((m) => m !== 99999);

    const calcDuration = (it: ItineraryItem): number | null => {
      const sM = parseTimeToMinutes(it.startTime);
      const eM = parseTimeToMinutes(it.endTime);
      if (sM === 99999 || eM === 99999) return null;
      if (isOvernightTimeRange(sM, eM)) return 24 * 60 - sM + eM;
      return eM >= sM ? eM - sM : null;
    };

    const [moved] = items.splice(fromIndex, 1);
    items.splice(toIndex, 0, moved);

    if (allHaveValidTimes) {
      for (let i = minIdx; i <= maxIdx; i++) {
        const slotStart = originalStarts[i - minIdx];
        const dur = calcDuration(items[i]);
        items[i] = {
          ...items[i],
          startTime: formatMinutesToHHMM(slotStart),
          endTime: dur !== null ? formatMinutesToHHMM((slotStart + dur) % (24 * 60)) : items[i].endTime,
        };
      }
    }

    const updatedDays = trip.days.map((day) =>
      day.dayNumber === activeDay.dayNumber ? { ...day, items } : day
    );
    triggerHaptic(12);
    onUpdateTrip({ ...trip, days: updatedDays, updatedAt: Date.now() });
    if (items.length >= 2) {
      setRippleOfferDay(activeDay.dayNumber);
    }
  };

  // Auto-Ripple recalculate times across the active day after drag-reordering
  const handleApplyAutoRipple = () => {
    if (!canEdit || activeDay.items.length < 2) return;
    if (requireAuth && !requireAuth(handleApplyAutoRipple, isZh ? '自動重排當日時程' : 'Auto-recalculate times')) {
      return;
    }
    const prevTripSnapshot = trip;
    const rippled = rippleDaySchedule(activeDay.items);
    const updatedDays = trip.days.map((day) =>
      day.dayNumber === activeDay.dayNumber ? { ...day, items: rippled } : day
    );
    triggerHaptic(10);
    onUpdateTrip({ ...trip, days: updatedDays, updatedAt: Date.now() });
    setRippleOfferDay(null);
    onShowToast?.(
      isZh ? `已重排 Day ${activeDay.dayNumber} 時間` : `Recalculated Day ${activeDay.dayNumber} times`,
      {
        onUndo: () => {
          onUpdateTrip({ ...prevTripSnapshot, updatedAt: Date.now() });
          onShowToast?.(isZh ? '已復原時間' : 'Undone');
        },
      }
    );
  };

  // Stash an existing scheduled spot into the unscheduled Wishlist / Rainy-Day Backup Pool
  const handleStashItemToWishlist = (item: ItineraryItem) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleStashItemToWishlist(item), isZh ? '移至口袋備案' : 'Move to wishlist')) {
      return;
    }
    const prevTripSnapshot = trip;
    const result = stashSpotToWishlist(trip, activeDay.dayNumber, item.id);
    if (!result) return;
    triggerHaptic(10);
    onUpdateTrip(result.updatedTrip);
    onShowToast?.(
      isZh ? `已將「${item.title}」移至口袋備案` : `Moved "${item.title}" to wishlist`,
      {
        onUndo: () => {
          onUpdateTrip({ ...prevTripSnapshot, updatedAt: Date.now() });
          onShowToast?.(isZh ? '已復原變更' : 'Undone');
        },
      }
    );
  };

  // Promote a Wishlist item into a specific Day at its suggested next available time
  const handlePromoteWishlistToDay = (item: ItineraryItem, targetDayNum: number) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handlePromoteWishlistToDay(item, targetDayNum), isZh ? '將口袋景點排進行程' : 'Schedule wishlist spot')) {
      return;
    }
    const prevTripSnapshot = trip;
    const result = moveSpotToDay(
      trip,
      { kind: 'wishlist', itemId: item.id },
      targetDayNum,
      { forceAppend: true }
    );
    if (!result) return;
    triggerHaptic(12);
    onUpdateTrip(result.updatedTrip);
    setPromoteWishlistItem(null);
    setSelectedDayNumber(targetDayNum);
    setSelectedItemId(result.movedItem.id);
    setTimelineViewMode('daily');
    onShowToast?.(
      isZh ? `已將「${item.title}」排入 Day ${targetDayNum}` : `Scheduled "${item.title}" to Day ${targetDayNum}`,
      {
        onUndo: () => {
          onUpdateTrip({ ...prevTripSnapshot, updatedAt: Date.now() });
          onShowToast?.(isZh ? '已復原變更' : 'Undone');
        },
      }
    );
  };

  const handleDeleteWishlistItem = (itemId: string) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleDeleteWishlistItem(itemId), isZh ? '刪除口袋景點' : 'Delete wishlist spot')) {
      return;
    }
    const target = (trip.wishlist || []).find((w) => w.id === itemId);
    const prevSnapshot = trip;
    const now = Date.now();
    const nextWishlist = (trip.wishlist || []).filter((w) => w.id !== itemId);
    onUpdateTrip({
      ...trip,
      wishlist: nextWishlist,
      deletedItemIds: { ...(trip.deletedItemIds || {}), [itemId]: now },
      updatedAt: now,
    });
    onShowToast?.(
      target
        ? isZh ? `已移除「${target.title}」` : `Removed "${target.title}"`
        : isZh ? '已移除口袋景點' : 'Removed',
      {
        onUndo: () => {
          onUpdateTrip({ ...prevSnapshot, updatedAt: Date.now() });
          onShowToast?.(isZh ? '已復原變更' : 'Undone');
        },
      }
    );
  };

  // Keep a ref to the latest reorder handler so pointer listeners never act on a stale `trip` closure
  handleReorderRef.current = handleReorderItem;

  // Pointer drag-to-reorder listener lifecycle (works seamlessly on Desktop mouse + iOS Safari touch)
  const beginDragReorder = (fromIndex: number) => {
    if (!canEdit || activeDay.items.length < 2) return;
    dragCleanupRef.current?.();
    triggerHaptic(14);
    const initial = { fromIndex, overIndex: fromIndex };
    dragStateRef.current = initial;
    setDragState(initial);
    suppressClickRef.current = true;

    let autoScrollRaf: number | null = null;
    let lastPointerY = -1;

    const runAutoScroll = () => {
      autoScrollRaf = null;
      if (!dragStateRef.current || lastPointerY < 0) return;
      const edge = 88;
      let delta = 0;
      if (lastPointerY < edge) delta = -Math.ceil((edge - lastPointerY) / 8) - 2;
      else if (lastPointerY > window.innerHeight - edge) delta = Math.ceil((lastPointerY - (window.innerHeight - edge)) / 8) + 2;
      if (delta !== 0) {
        window.scrollBy(0, delta);
        autoScrollRaf = window.requestAnimationFrame(runAutoScroll);
      }
    };

    const onPointerMove = (ev: PointerEvent) => {
      const current = dragStateRef.current;
      if (!current) return;
      if (ev.cancelable) ev.preventDefault();
      lastPointerY = ev.clientY;
      if (autoScrollRaf === null) autoScrollRaf = window.requestAnimationFrame(runAutoScroll);

      // Directional hit-testing: crossing ~35% into a neighbour card swaps position (Reminders-style)
      const cards = document.querySelectorAll<HTMLElement>('[data-timeline-spot-index]');
      let nextOver = current.fromIndex;
      cards.forEach((el) => {
        const idx = Number(el.dataset.timelineSpotIndex);
        if (!Number.isFinite(idx) || idx === current.fromIndex) return;
        const rect = el.getBoundingClientRect();
        if (idx > current.fromIndex && ev.clientY > rect.top + rect.height * 0.35) {
          nextOver = Math.max(nextOver, idx);
        } else if (idx < current.fromIndex && ev.clientY < rect.bottom - rect.height * 0.35) {
          nextOver = nextOver === current.fromIndex ? idx : Math.min(nextOver, idx);
        }
      });
      if (nextOver !== current.overIndex) {
        triggerHaptic(6);
        const updated = { ...current, overIndex: nextOver };
        dragStateRef.current = updated;
        setDragState(updated);
      }
    };

    const onTouchMovePreventScroll = (ev: TouchEvent) => {
      if (dragStateRef.current && ev.cancelable) {
        ev.preventDefault();
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('touchmove', onTouchMovePreventScroll);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerCancel);
      if (autoScrollRaf !== null) window.cancelAnimationFrame(autoScrollRaf);
      autoScrollRaf = null;
      dragCleanupRef.current = null;
    };

    const finish = (commit: boolean) => {
      cleanup();
      const finalState = dragStateRef.current;
      dragStateRef.current = null;
      setDragState(null);
      // Swallow the synthetic click fired right after pointerup so dropping never opens the map
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 80);
      if (commit && finalState && finalState.fromIndex !== finalState.overIndex) {
        handleReorderRef.current(finalState.fromIndex, finalState.overIndex);
      }
    };

    const onPointerEnd = () => finish(true);
    const onPointerCancel = () => finish(false);

    dragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('touchmove', onTouchMovePreventScroll, { passive: false });
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerCancel);
  };

  const clearLongPress = () => {
    longPressOriginRef.current = null;
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // Commercial Workflow: Duplicate spot
  const handleDuplicateItem = (source: ItineraryItem) => {
    if (!canEdit) return;
    const sM = parseTimeToMinutes(source.startTime);
    const eM = parseTimeToMinutes(source.endTime);
    const shiftedStart = sM !== 99999 ? Math.min(23 * 60 + 45, sM + 30) : 99999;
    const newStartTime = shiftedStart !== 99999 ? formatMinutesToHHMM(shiftedStart) : source.startTime;
    let dur: number | null = null;
    if (sM !== 99999 && eM !== 99999) {
      dur = isOvernightTimeRange(sM, eM) ? 24 * 60 - sM + eM : eM >= sM ? eM - sM : null;
    }
    const newEndTime =
      dur !== null && shiftedStart !== 99999
        ? formatMinutesToHHMM((shiftedStart + dur) % (24 * 60))
        : source.endTime;

    const copyItem: ItineraryItem = {
      ...source,
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: `${source.title} (${isZh ? '複本' : 'Copy'})`,
      startTime: newStartTime,
      endTime: newEndTime,
      completed: false,
      memoryPhotos: undefined,
      memoryNotes: undefined,
    };

    const updatedDays = trip.days.map((d) =>
      d.dayNumber === activeDay.dayNumber
        ? { ...d, items: sortItineraryItemsByTime([...d.items, copyItem]) }
        : d
    );
    triggerHaptic(10);
    onUpdateTrip({ ...trip, days: updatedDays, updatedAt: Date.now() });
  };

  // Commercial Workflow: Move spot to another Day (collision-free smart time)
  const handleMoveItemToDay = (item: ItineraryItem, targetDayNumber: number) => {
    if (!canEdit || targetDayNumber === activeDay.dayNumber) {
      setMoveDayItem(null);
      return;
    }
    if (requireAuth && !requireAuth(() => handleMoveItemToDay(item, targetDayNumber), isZh ? '移動景點至其他天' : 'Move spot to another day')) {
      return;
    }
    const prevTripSnapshot = trip;
    const prevDayNum = activeDay.dayNumber;
    const result = moveSpotToDay(
      trip,
      { kind: 'day', dayNumber: activeDay.dayNumber, itemId: item.id },
      targetDayNumber,
      { forceAppend: false }
    );
    if (!result) {
      setMoveDayItem(null);
      return;
    }
    triggerHaptic(12);
    onUpdateTrip(result.updatedTrip);
    setMoveDayItem(null);
    setSelectedDayNumber(targetDayNumber);
    setSelectedItemId(result.movedItem.id);
    onShowToast?.(
      isZh ? `已將「${item.title}」移至 Day ${targetDayNumber}` : `Moved "${item.title}" to Day ${targetDayNumber}`,
      {
        onUndo: () => {
          onUpdateTrip({ ...prevTripSnapshot, updatedAt: Date.now() });
          setSelectedDayNumber(prevDayNum);
          onShowToast?.(isZh ? '已復原變更' : 'Undone');
        },
      }
    );
  };

  // Spontaneous Workflow: Pull a spot from another day or wishlist into the active day
  const handlePullSpotToActiveDay = (source: SpotMoveSource) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handlePullSpotToActiveDay(source), isZh ? '從其他天移入景點' : 'Move spot into day')) {
      return;
    }
    const prevTripSnapshot = trip;
    const targetDayNum = activeDay.dayNumber;
    const result = moveSpotToDay(trip, source, targetDayNum, { forceAppend: true });
    if (!result) return;
    const sourceText =
      source.kind === 'wishlist' ? (isZh ? '口袋' : 'wishlist') : `D${source.dayNumber}`;
    triggerHaptic(12);
    onUpdateTrip(result.updatedTrip);
    setShowPullSheet(false);
    setSelectedItemId(result.movedItem.id);
    onShowToast?.(
      isZh
        ? `已將「${result.movedItem.title}」從 ${sourceText} 移至 D${targetDayNum}`
        : `Moved "${result.movedItem.title}" to D${targetDayNum}`,
      {
        onUndo: () => {
          onUpdateTrip({ ...prevTripSnapshot, updatedAt: Date.now() });
          onShowToast?.(isZh ? '已復原變更' : 'Undone');
        },
      }
    );
    window.setTimeout(() => {
      document.getElementById(`spot-card-${result.movedItem.id}`)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 120);
  };

  // Rainy-Day Workflow: Swap entire schedule (theme, notes, items) with another day while preserving dates
  const handleSwapWithDay = (otherDayNumber: number) => {
    if (!canEdit || otherDayNumber === activeDay.dayNumber) {
      setShowSwapDaySheet(false);
      return;
    }
    if (requireAuth && !requireAuth(() => handleSwapWithDay(otherDayNumber), isZh ? '對調兩天行程' : 'Swap two days')) {
      return;
    }
    const prevTripSnapshot = trip;
    const curDayNum = activeDay.dayNumber;
    const swapped = swapTripDays(trip, curDayNum, otherDayNumber);
    if (!swapped) {
      setShowSwapDaySheet(false);
      return;
    }
    triggerHaptic(12);
    onUpdateTrip(swapped);
    setShowSwapDaySheet(false);
    setIsEditingDayHeader(false);
    onShowToast?.(
      isZh
        ? `已對調 Day ${curDayNum} 與 Day ${otherDayNumber}`
        : `Swapped Day ${curDayNum} and Day ${otherDayNumber}`,
      {
        onUndo: () => {
          onUpdateTrip({ ...prevTripSnapshot, updatedAt: Date.now() });
          onShowToast?.(isZh ? '已復原對調' : 'Undone');
        },
      }
    );
  };

  const handleAddDay = () => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(handleAddDay, isZh ? '增加行程天數' : 'Add day')) {
      return;
    }
    const newDayNum = trip.days.length + 1;
    const lastDay = trip.days[trip.days.length - 1];
    let nextDate = trip.endDate || trip.startDate;
    if (lastDay) {
      nextDate = addDaysLocal(lastDay.date, 1);
    }

    const newDay: DayPlan = {
      id: `day-${Date.now()}-${newDayNum}`,
      dayNumber: newDayNum,
      date: nextDate,
      theme: isZh ? `第 ${newDayNum} 天行程` : `Day ${newDayNum} Schedule`,
      items: [],
    };

    onUpdateTrip({
      ...trip,
      days: [...trip.days, newDay],
      endDate: nextDate,
      updatedAt: Date.now(),
    });
    setSelectedDayNumber(newDayNum);
  };

  // Commercial Workflow: Delete Day (renumbers days & dates cleanly + tracks tombstones)
  const executeDeleteDay = (dayToDelete: DayPlan) => {
    if (!canEdit || trip.days.length <= 1) {
      setConfirmDeleteDay(null);
      return;
    }
    const now = Date.now();
    const deletedItemIds: Record<string, number> = { ...(trip.deletedItemIds || {}) };
    const removedSpotIds = new Set(dayToDelete.items.map((i) => i.id));
    removedSpotIds.forEach((id) => {
      deletedItemIds[id] = now;
    });
    (trip.memories || []).forEach((m) => {
      if (m.spotId && removedSpotIds.has(m.spotId)) {
        deletedItemIds[m.id] = now;
      }
    });

    const baseStart = normalizeDateKey(trip.startDate) || normalizeDateKey(trip.days[0]?.date);
    const remainingDays = trip.days
      .filter((d) => d.id !== dayToDelete.id)
      .map((d, idx) => ({
        ...d,
        dayNumber: idx + 1,
        date: baseStart ? addDaysLocal(baseStart, idx) : d.date,
      }));

    const deletedDayNum = dayToDelete.dayNumber;
    const updatedMemories = (trip.memories || [])
      .filter((m) => !(m.spotId && removedSpotIds.has(m.spotId)))
      .map((m) => {
        if (!m.dayNumber) return m;
        if (m.dayNumber === deletedDayNum) return { ...m, dayNumber: undefined };
        if (m.dayNumber > deletedDayNum) return { ...m, dayNumber: m.dayNumber - 1 };
        return m;
      });

    const newEndDate = remainingDays[remainingDays.length - 1]?.date || trip.endDate;

    // Keep expenses / bookings / memories attached to the same physical day after renumbering
    const dateRemap = new Map<string, string>();
    const dayNumRemap = new Map<number, number>();
    trip.days
      .filter((d) => d.id !== dayToDelete.id)
      .forEach((d, idx) => {
        const oldKey = normalizeDateKey(d.date);
        const newKey = normalizeDateKey(remainingDays[idx].date);
        if (oldKey && newKey && oldKey !== newKey) dateRemap.set(oldKey, newKey);
        dayNumRemap.set(d.dayNumber, idx + 1);
      });
    const deletedDateKey = normalizeDateKey(dayToDelete.date);
    const remapDate = (value?: string) => {
      if (!value) return value;
      const key = normalizeDateKey(value);
      if (key && key === deletedDateKey) return value;
      return (key && dateRemap.get(key)) || value;
    };
    const remapDayNum = (n?: number) => {
      if (!n) return n;
      if (n === deletedDayNum) return undefined;
      return dayNumRemap.get(n) ?? n;
    };

    const updatedExpenses = (trip.expenses || []).map((e) => {
      const nextDate = remapDate(e.date) || e.date;
      const nextDayNum = remapDayNum(e.dayNumber);
      if (nextDate === e.date && nextDayNum === e.dayNumber) return e;
      const copy = { ...e, date: nextDate };
      if (nextDayNum === undefined) delete copy.dayNumber;
      else copy.dayNumber = nextDayNum;
      return copy;
    });

    const updatedBookings = (trip.bookings || []).map((b) => {
      const nextStart = remapDate(b.startDate);
      const nextEnd = remapDate(b.endDate);
      const nextDayNum = remapDayNum(b.dayNumber);
      if (nextStart === b.startDate && nextEnd === b.endDate && nextDayNum === b.dayNumber) return b;
      const copy = { ...b };
      if (nextStart !== undefined) copy.startDate = nextStart;
      if (nextEnd !== undefined) copy.endDate = nextEnd;
      if (nextDayNum === undefined) delete copy.dayNumber;
      else copy.dayNumber = nextDayNum;
      return copy;
    });

    const prevTripSnapshot = trip;
    const prevSelectedDayNum = selectedDayNumber;
    const updatedTrip: Trip = {
      ...trip,
      days: remainingDays,
      memories: updatedMemories,
      expenses: trip.expenses ? updatedExpenses : trip.expenses,
      bookings: trip.bookings ? updatedBookings : trip.bookings,
      endDate: newEndDate,
      deletedItemIds,
      updatedAt: now,
    };
    onUpdateTrip(updatedTrip);
    setConfirmDeleteDay(null);
    setSelectedDayNumber(Math.min(deletedDayNum, remainingDays.length));
    const cancelGc = scheduleDeferredMediaGc(() =>
      getStoredTrips().map((stored) => (stored.id === updatedTrip.id ? updatedTrip : stored))
    );
    onShowToast?.(
      isZh ? `已刪除 Day ${deletedDayNum}` : `Deleted Day ${deletedDayNum}`,
      {
        onUndo: () => {
          cancelGc();
          onUpdateTrip({
            ...prevTripSnapshot,
            updatedAt: Date.now(),
          });
          setSelectedDayNumber(prevSelectedDayNum);
          onShowToast?.(isZh ? `已復原 Day ${deletedDayNum}` : `Restored Day ${deletedDayNum}`);
        },
      }
    );
  };

  // Inline Day Theme & Notes save
  const handleStartEditDayHeader = () => {
    if (!canEdit) return;
    setDayThemeDraft(activeDay.theme || '');
    setDayNotesDraft(activeDay.notes || '');
    setIsEditingDayHeader(true);
  };

  const handleSaveDayHeader = () => {
    if (!canEdit) return;
    const updatedDays = trip.days.map((d) =>
      d.dayNumber === activeDay.dayNumber
        ? {
            ...d,
            theme: dayThemeDraft.trim() || undefined,
            notes: dayNotesDraft.trim() || undefined,
          }
        : d
    );
    onUpdateTrip({ ...trip, days: updatedDays, updatedAt: Date.now() });
    setIsEditingDayHeader(false);
  };

  const isPureMemoryArchive =
    trip.tripMode === 'memory' &&
    (trip.days || []).every((d) => (d.items || []).length === 0);

  if (isPureMemoryArchive) {
    const memoriesCount = (trip.memories || []).length;
    const gpsPinCount = (trip.memories || []).filter((m) => isValidCoordinate(m.lat, m.lng)).length;
    const hasCityCoord = isValidCoordinate(trip.destinationLat, trip.destinationLng);

    return (
      <div className="py-6 sm:py-10 px-2">
        <div className="max-w-lg mx-auto rounded-2xl bg-white dark:bg-[#161618] border border-zinc-200 dark:border-zinc-800 p-6 sm:p-8 space-y-6">
          <div className="flex items-start gap-3.5">
            <div className="w-11 h-11 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 flex items-center justify-center shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <h3 className="font-semibold text-zinc-950 dark:text-white text-base sm:text-lg">
                {isZh ? '相簿模式' : 'Photo Archive'}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                {isZh
                  ? '目前為相簿模式，尚未建立每日行程。'
                  : 'This trip focuses on photos and map footprints without a day-by-day schedule.'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-center">
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">相片</div>
              <div className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-white mt-0.5">
                {memoriesCount}
              </div>
            </div>
            <div className="border-x border-zinc-200 dark:border-zinc-800 px-1">
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">座標</div>
              <div className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-white mt-0.5">
                {gpsPinCount > 0 ? `${gpsPinCount} 點` : hasCityCoord ? '已定位' : '未設定'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">年份</div>
              <div className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-white mt-0.5">
                {trip.startDate ? trip.startDate.slice(0, 4) : '—'}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            {onOpenMemories && (
              <button
                type="button"
                onClick={() => onOpenMemories()}
                className="flex-1 min-h-[44px] px-5 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 transition active:scale-95 cursor-pointer"
              >
                <Camera className="w-4 h-4" />
                <span>{isZh ? '開啟相簿' : 'Open Photos'}</span>
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  onUpdateTrip({
                    ...trip,
                    tripMode: 'planner',
                    updatedAt: Date.now(),
                  });
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-xl border border-[#E4E4E7] dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-teal-600 text-slate-700 dark:text-slate-200 font-semibold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Calendar className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                <span>{isZh ? '啟用行程規劃' : 'Switch to Planner'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const activeDayWeather = dayWeatherMap[activeDay.dayNumber];

  return (
    <div className="space-y-4">
      {/* 1. Unified Borderless Day Bar + Compact Inline Search & Map Toggle (Zero Box-in-Box!) */}
      <div
        className={`sticky ${
          isNavHidden
            ? 'max-sm:top-[env(safe-area-inset-top,0px)] sm:top-14'
            : 'top-[calc(3.5rem+env(safe-area-inset-top,0px))] sm:top-14'
        } z-20 group/filter -mx-3.5 sm:-mx-6 px-3.5 sm:px-6 py-2 bg-white dark:bg-[#0A0A0B] border-b border-zinc-200/80 dark:border-zinc-800/80 transition-all duration-150`}
        style={{ overflowAnchor: 'none' }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          {/* Left: Clean Borderless Horizontal Day Selector */}
          <div className="relative flex items-center min-w-0 flex-1">
            {canScrollLeft && (
              <button
                type="button"
                onClick={() => handleScrollDays('left')}
                className="hidden sm:flex absolute left-0 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-white/95 dark:bg-zinc-900/95 shadow-sm border border-zinc-200 dark:border-zinc-700 items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 transition cursor-pointer opacity-0 pointer-events-none group-hover/filter:opacity-100 group-hover/filter:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto"
                aria-label="往左捲動天數"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            )}

            <div
              ref={scrollContainerRef}
              data-no-day-swipe="true"
              className="flex items-center gap-1 overflow-x-auto scrollbar-none snap-x snap-mandatory w-full"
            >
              {/* Overview tab */}
              <button
                type="button"
                id="day-filter-chip-overview"
                onClick={() => {
                  triggerHaptic(8);
                  setTimelineViewMode('overview');
                  scrollToCenterChip('day-filter-chip-overview');
                }}
                className={`h-8 px-2.5 rounded-lg text-xs shrink-0 snap-center cursor-pointer select-none transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                  timelineViewMode === 'overview'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 font-medium'
                }`}
              >
                <span>{isZh ? '總覽' : 'All'}</span>
              </button>

              {/* Wishlist / Rainy-Day Backup Pool tab */}
              <button
                type="button"
                id="day-filter-chip-wishlist"
                onClick={() => {
                  triggerHaptic(8);
                  setTimelineViewMode('wishlist');
                  scrollToCenterChip('day-filter-chip-wishlist');
                }}
                className={`h-8 px-2.5 rounded-lg text-xs shrink-0 snap-center cursor-pointer select-none transition-colors flex items-center gap-1 whitespace-nowrap ${
                  timelineViewMode === 'wishlist'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 font-medium'
                }`}
              >
                <span>{isZh ? '口袋' : 'Saved'}</span>
                {wishlistItems.length > 0 && (
                  <span
                    className={`font-mono tabular-nums text-[11px] ${
                      timelineViewMode === 'wishlist'
                        ? 'text-zinc-300 dark:text-zinc-600'
                        : 'text-zinc-400 dark:text-zinc-500'
                    }`}
                  >
                    {wishlistItems.length}
                  </span>
                )}
              </button>

              {/* Individual Day tabs (Clean typography — zero nested borders!) */}
              {trip.days.map((day) => {
                const isCurrent = timelineViewMode === 'daily' && day.dayNumber === selectedDayNumber;
                const dateStr = formatMonthDaySlash(day.date);
                const isToday = isDateToday(day.date, destTzInfo.tz);

                return (
                  <button
                    key={day.id}
                    id={`day-filter-chip-${day.dayNumber}`}
                    type="button"
                    onClick={() => {
                      triggerHaptic(8);
                      handleSelectDay(day.dayNumber);
                      setTimelineViewMode('daily');
                      scrollToCenterChip(`day-filter-chip-${day.dayNumber}`);
                    }}
                    className={`h-8 px-2.5 rounded-lg text-xs shrink-0 snap-center cursor-pointer select-none transition-colors flex items-center gap-1.5 whitespace-nowrap ${
                      isCurrent
                        ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                        : isToday
                          ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-950 dark:text-white font-semibold'
                          : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 font-medium'
                    }`}
                  >
                    <span className="tabular-nums">D{day.dayNumber}</span>
                    <span className={`text-[11px] tabular-nums ${isCurrent ? 'text-zinc-300 dark:text-zinc-600' : 'text-zinc-400 dark:text-zinc-500'}`}>
                      {dateStr}
                    </span>
                    {isToday && (
                      <span className={`w-1.5 h-1.5 rounded-full ${isCurrent ? 'bg-white dark:bg-zinc-950' : 'bg-zinc-900 dark:bg-zinc-100'}`} />
                    )}
                  </button>
                );
              })}

              {canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(8);
                    handleAddDay();
                  }}
                  className="h-8 px-2 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 text-xs font-medium flex items-center gap-1 shrink-0 snap-center transition cursor-pointer whitespace-nowrap"
                  title={isZh ? '增加一天' : 'Add Day'}
                  aria-label="增加一天"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span className="text-[11px]">{isZh ? '加天' : 'Day'}</span>
                </button>
              )}
            </div>

            {canScrollRight && (
              <>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute right-0 inset-y-0 w-10 bg-gradient-to-l from-white via-white/90 dark:from-[#0A0A0B] dark:via-[#0A0A0B]/90 to-transparent z-[5]"
                />
                <button
                  type="button"
                  onClick={() => handleScrollDays('right')}
                  className="hidden sm:flex absolute right-0 top-1/2 -translate-y-1/2 z-10 w-7 h-7 rounded-full bg-white dark:bg-zinc-900 shadow-xs border border-zinc-200 dark:border-zinc-700 items-center justify-center text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                  aria-label="往右捲動天數"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>

          {/* Right: Compact Search + Quiet Map Toggle (Inline instead of full-width admin bar!) */}
          <div className="relative flex items-center gap-1.5 shrink-0">
            <div className="flex-1 sm:flex-initial sm:w-48 lg:w-56 flex items-center gap-1.5 px-2.5 h-8 rounded-lg bg-zinc-100/90 dark:bg-zinc-900 border border-transparent focus-within:bg-white dark:focus-within:bg-zinc-950 focus-within:border-zinc-300 dark:focus-within:border-zinc-700 transition">
              <Search className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
              <input
                type="text"
                value={spotSearchQuery}
                onChange={(e) => setSpotSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setSpotSearchQuery('');
                    (e.target as HTMLInputElement).blur();
                  } else if (e.key === 'Enter' && matchingSpots.length > 0) {
                    handleJumpToSpot(matchingSpots[0].dayNumber, matchingSpots[0].item.id);
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                enterKeyHint="search"
                placeholder={isZh ? '搜尋景點...' : 'Search...'}
                className="w-full bg-transparent text-[15px] sm:text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-hidden"
              />
              {spotSearchQuery && (
                <button
                  type="button"
                  onClick={() => setSpotSearchQuery('')}
                  className="w-5 h-5 flex items-center justify-center rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition shrink-0 cursor-pointer"
                  aria-label="清除搜尋"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {todayDay && (timelineViewMode !== 'daily' || selectedDayNumber !== todayDay.dayNumber) && (
              <button
                type="button"
                onClick={handleJumpToToday}
                className="h-8 px-2.5 rounded-lg bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700 text-zinc-800 dark:text-zinc-200 text-xs font-medium shrink-0 cursor-pointer transition"
              >
                {isZh ? '今日' : 'Today'}
              </button>
            )}

            {(timelineViewMode === 'daily' || timelineViewMode === 'wishlist') && trip.days.length > 0 && (
              <button
                type="button"
                onClick={() => setIsMapExpanded((prev) => !prev)}
                className={`h-8 flex items-center gap-1.5 px-2.5 rounded-lg text-xs font-medium shrink-0 transition cursor-pointer ${
                  isMapExpanded
                    ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800/70'
                }`}
                title={isMapExpanded ? (isZh ? '隱藏地圖' : 'Hide map') : (isZh ? '顯示地圖' : 'Show map')}
              >
                <MapIcon className="w-3.5 h-3.5" />
                <span>{isZh ? '地圖' : 'Map'}</span>
              </button>
            )}

            {/* Instant Search Results Dropdown */}
            {spotSearchQuery.trim() && (
              <div className="absolute top-full right-0 left-0 sm:left-auto sm:w-80 mt-1.5 z-30 max-h-80 overflow-y-auto rounded-xl bg-white dark:bg-[#141416] border border-zinc-200 dark:border-zinc-800 shadow-xl p-1.5 space-y-0.5 animate-in fade-in slide-in-from-top-1 duration-150">
                <div className="px-2.5 py-1.5 text-[11px] font-medium text-zinc-400 flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800">
                  <span className="tabular-nums">搜尋結果 ({matchingSpots.length})</span>
                </div>

                {matchingSpots.length === 0 ? (
                  <div className="py-4 px-2.5 text-center space-y-2.5">
                    <p className="text-xs text-zinc-400">
                      {isZh ? `行程內找不到「${spotSearchQuery.trim()}」` : `No match for "${spotSearchQuery.trim()}"`}
                    </p>
                  </div>
                ) : (
                  matchingSpots.map(({ dayNumber, item }) => {
                    const cat = CATEGORY_MAP[item.category] || CATEGORY_MAP.other;
                    const CatIcon = cat.icon;
                    return (
                      <button
                        key={`${dayNumber}-${item.id}`}
                        type="button"
                        onClick={() => handleJumpToSpot(dayNumber, item.id)}
                        className="w-full text-left p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800/70 flex items-center justify-between gap-2.5 transition cursor-pointer"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <CatIcon className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          <div className="min-w-0">
                            <span className="text-xs font-medium text-zinc-900 dark:text-zinc-100 block truncate">
                              {item.title}
                            </span>
                            <span className="text-[11px] tabular-nums text-zinc-400 block truncate">
                              {dayNumber === 0
                                ? (isZh ? '口袋名單' : 'Saved')
                                : `D${dayNumber}${item.startTime ? ` · ${item.startTime}` : ''}`}
                            </span>
                          </div>
                        </div>
                        <ArrowRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      </button>
                    );
                  })
                )}

                {canEdit && (
                  <div className="pt-1 mt-1 border-t border-zinc-100 dark:border-zinc-800">
                    <button
                      type="button"
                      onClick={() => {
                        const q = spotSearchQuery.trim();
                        setSpotSearchQuery('');
                        const targetDayNum =
                          timelineViewMode === 'wishlist' || trip.days.length === 0
                            ? 0
                            : activeDay.dayNumber;
                        const suggestedTime =
                          targetDayNum > 0 ? getSuggestedNextStartTime(activeDay.items) : '';
                        onOpenAddItem(targetDayNum, suggestedTime, q);
                      }}
                      className="w-full p-2 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800/70 text-xs font-medium text-zinc-900 dark:text-zinc-100 flex items-center gap-2 transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span className="truncate">
                        {isZh ? `搜尋並新增「${spotSearchQuery.trim()}」` : `Search & add "${spotSearchQuery.trim()}"`}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3. Main View Body */}
      {trip.days.length === 0 ? (
        <div className="py-12 px-6 text-center rounded-2xl bg-white dark:bg-[#161618] border border-zinc-200 dark:border-zinc-800 max-w-md mx-auto my-6 space-y-4">
          {isPickMode && onCancelMapPick && (
            <div className="pb-2">
              <button
                type="button"
                onClick={onCancelMapPick}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer"
              >
                {isZh ? '取消選點並返回表單' : 'Cancel map pick'}
              </button>
            </div>
          )}
          <div className="w-12 h-12 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 flex items-center justify-center mx-auto">
            <Calendar className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <h3 className="font-semibold text-zinc-950 dark:text-white text-base">
              {isZh ? '尚無行程天數' : 'No itinerary days yet'}
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
              {isZh
                ? '建立第 1 天開始規劃行程。'
                : 'Create Day 1 to start planning.'}
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={handleAddDay}
              className="min-h-[44px] inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-semibold text-xs active:scale-95 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{isZh ? '建立第 1 天' : 'Create Day 1'}</span>
            </button>
          )}
        </div>
      ) : timelineViewMode === 'overview' ? (
        <Suspense fallback={<LazyPanelFallback height={320} />}>
          <ItineraryOverviewTable
            trip={trip}
            onSelectDay={(dayNum) => {
              handleSelectDay(dayNum);
              setTimelineViewMode('daily');
            }}
            lang={lang}
            defaultExpanded={true}
          />
        </Suspense>
      ) : timelineViewMode === 'wishlist' ? (
        /* Wanderlog-style Unscheduled Wishlist / Rainy-Day Backup Pool Split View */
        <div
          className={
            isMapExpanded && wishlistItems.length > 0
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start'
              : 'space-y-3'
          }
        >
          {isMapExpanded && wishlistItems.length > 0 && (
            <div id="timeline-day-map" className="scroll-mt-28 lg:col-span-5 lg:order-2 lg:sticky lg:top-28">
              <Suspense fallback={<LazyPanelFallback height={340} />}>
                <LeafletMap
                  items={wishlistItems}
                  isWishlistMode={true}
                  selectedItemId={selectedItemId}
                  onSelectItem={(it) => setSelectedItemId(it.id)}
                  isPickMode={isPickMode}
                  onPickLocation={onPickLocation}
                  onCancelPickMode={onCancelMapPick}
                  pickedLocation={pickedCoords}
                  defaultCenter={firstTripCoords}
                  heightClass="h-[300px] sm:h-[360px] lg:h-[calc(100vh-8.5rem)] lg:min-h-[480px]"
                />
              </Suspense>
            </div>
          )}

          <div className={isMapExpanded && wishlistItems.length > 0 ? 'lg:col-span-7 lg:order-1 min-w-0' : 'max-w-3xl'}>
            {/* Editorial Wishlist Header */}
            <div className="pb-4 border-b border-zinc-200/80 dark:border-zinc-800/80 flex items-end justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-zinc-400 dark:text-zinc-500 font-mono tabular-nums">
                  {isZh ? `${wishlistItems.length} 處` : `${wishlistItems.length} places`}
                </div>
                <h3 className="font-semibold text-zinc-950 dark:text-white text-xl sm:text-[22px] tracking-[-0.02em] leading-snug mt-0.5">
                  {isZh ? '口袋名單' : 'Saved Places'}
                </h3>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => onOpenAddItem(0, '')}
                  className="min-h-[38px] px-3.5 py-2 bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{isZh ? '新增景點' : 'Add Place'}</span>
                </button>
              )}
            </div>

            {wishlistItems.length === 0 ? (
              <div className="py-16 text-center space-y-1.5">
                <p className="text-sm font-medium text-zinc-700 dark:text-zinc-200">
                  {isZh ? '尚無口袋景點' : 'No saved places'}
                </p>
                <p className="text-xs text-zinc-400 dark:text-zinc-500">
                  {isZh
                    ? '點右上角新增，或從行程的「⋯」移入。'
                    : 'Add places here or move spots from any day.'}
                </p>
              </div>
            ) : (
              <div>
                {wishlistItems.map((item, idx) => {
                  const cat = CATEGORY_MAP[item.category] || CATEGORY_MAP.other;
                  const catLabel = (t as any)[cat.labelKey] || cat.fallbackLabel;
                  const hoursLabel = formatHoursSummary(item, lang);
                  const isSelected = item.id === selectedItemId;

                  return (
                    <div
                      key={item.id}
                      onClick={() => setSelectedItemId(item.id)}
                      className={`group/wish py-4 border-b border-zinc-100 dark:border-zinc-800/80 -mx-2.5 px-2.5 rounded-xl transition-colors cursor-pointer ${
                        isSelected
                          ? 'bg-zinc-50 dark:bg-zinc-900/70'
                          : 'hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <div className="w-6 h-6 mt-0.5 rounded-full border-[1.5px] border-dashed border-zinc-400 dark:border-zinc-600 text-zinc-600 dark:text-zinc-300 flex items-center justify-center font-mono tabular-nums text-[11px] font-medium shrink-0">
                            {idx + 1}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 flex-wrap">
                              <span>{catLabel}</span>
                              {hoursLabel && (
                                <>
                                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                                  <span className="font-mono tabular-nums">{hoursLabel}</span>
                                </>
                              )}
                              {typeof item.cost === 'number' && item.cost > 0 && (
                                <>
                                  <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                                  <span className="font-mono tabular-nums">
                                    {trip.currency} {item.cost.toLocaleString()}
                                  </span>
                                </>
                              )}
                            </div>

                            <h4 className="text-[15px] font-semibold text-zinc-950 dark:text-white leading-snug">
                              {item.title}
                            </h4>

                            {(item.locationName || item.address) && (
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                {item.locationName || item.address}
                              </p>
                            )}

                            {item.notes && (
                              <p className="text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-relaxed line-clamp-2">
                                {item.notes}
                              </p>
                            )}

                            <div className="pt-1.5 flex items-center gap-3 flex-wrap text-xs" onClick={(e) => e.stopPropagation()}>
                              {canEdit && trip.days.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => setPromoteWishlistItem(item)}
                                  className="px-2.5 py-1 rounded-md border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0A0A0B] hover:border-zinc-400 dark:hover:border-zinc-600 text-zinc-900 dark:text-zinc-100 font-medium text-xs inline-flex items-center gap-1 transition cursor-pointer"
                                >
                                  <CalendarArrowUp className="w-3.5 h-3.5 text-zinc-500" />
                                  <span>{isZh ? '排入行程' : 'Schedule'}</span>
                                </button>
                              )}

                              <a
                                href={getGoogleMapsNavigationUrl(item)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white transition"
                              >
                                <Navigation className="w-3 h-3" />
                                <span>{isZh ? '導航' : 'Nav'}</span>
                              </a>

                              {canEdit && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onOpenEditItem(item, 0)}
                                    className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                                  >
                                    {isZh ? '編輯' : 'Edit'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteWishlistItem(item.id)}
                                    className="text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 transition cursor-pointer"
                                  >
                                    {isZh ? '刪除' : 'Remove'}
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div
          className={
            isMapExpanded
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-5 items-start'
              : 'space-y-3'
          }
        >
          {/* Interactive Map — Mobile: top collapsible; Desktop (>=1024px): clean full-height sticky right pane */}
          {isMapExpanded && (
            <div
              id="timeline-day-map"
              className="scroll-mt-28 lg:col-span-5 lg:order-2 lg:sticky lg:top-28"
            >
              <Suspense fallback={<LazyPanelFallback height={340} />}>
                <LeafletMap
                  items={activeDay.items}
                  wishlistItems={wishlistItems}
                  activeDayLabel={`Day ${activeDay.dayNumber}`}
                  onPromoteWishlistItem={canEdit ? (it) => handlePromoteWishlistToDay(it, activeDay.dayNumber) : undefined}
                  selectedItemId={selectedItemId}
                  onSelectItem={(it) => setSelectedItemId(it.id)}
                  isPickMode={isPickMode}
                  onPickLocation={onPickLocation}
                  onCancelPickMode={onCancelMapPick}
                  pickedLocation={pickedCoords}
                  defaultCenter={firstTripCoords}
                  heightClass="h-[300px] sm:h-[360px] lg:h-[calc(100vh-8.5rem)] lg:min-h-[480px]"
                />
              </Suspense>
            </div>
          )}

          {/* Swipeable Editorial Daily Schedule Body */}
          <div
            className={`touch-pan-y ${isMapExpanded ? 'lg:col-span-7 lg:order-1 min-w-0' : ''}`}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchCancel}
          >
            <div
              key={activeDay.dayNumber}
              className={`space-y-2 animate-in fade-in duration-150 ${
                slideDirection === 'left'
                  ? 'slide-in-from-right-4'
                  : slideDirection === 'right'
                    ? 'slide-in-from-left-4'
                    : ''
              }`}
            >
              {/* Open Editorial Day Header (Directly on white paper canvas — ZERO bordered card box!) */}
              <div
                id="day-schedule-section"
                className="pb-4 border-b border-zinc-200/80 dark:border-zinc-800/80 scroll-mt-28"
              >
                {isEditingDayHeader ? (
                  <div className="space-y-2.5 text-xs animate-in fade-in duration-100">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-teal-700 dark:text-teal-400">
                        編輯 Day {activeDay.dayNumber} 主題與備註
                      </span>
                      <button
                        type="button"
                        onClick={() => setIsEditingDayHeader(false)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 px-2 py-1 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                    <input
                      type="text"
                      value={dayThemeDraft}
                      onChange={(e) => setDayThemeDraft(e.target.value)}
                      placeholder="今日主題（例如：金澤兼六園・東茶屋街漫步）"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#FAFAFA] dark:bg-slate-900 border border-[#E4E4E7] dark:border-slate-700 text-[15px] sm:text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-teal-600"
                    />
                    <textarea
                      rows={2}
                      value={dayNotesDraft}
                      onChange={(e) => setDayNotesDraft(e.target.value)}
                      placeholder="當日提醒事項或住宿／票券備註..."
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAFA] dark:bg-slate-900 border border-[#E4E4E7] dark:border-slate-700 text-[15px] sm:text-xs text-slate-700 dark:text-slate-200 outline-none focus:border-teal-600 resize-none"
                    />
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      {trip.days.length > 1 ? (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setShowSwapDaySheet(true)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 font-semibold text-xs flex items-center gap-1.5 transition cursor-pointer"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                            <span>{isZh ? '與其他天對調' : 'Swap day'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setIsEditingDayHeader(false);
                              setConfirmDeleteDay(activeDay);
                            }}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold text-xs flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>刪除此天</span>
                          </button>
                        </div>
                      ) : (
                        <span />
                      )}
                      <button
                        type="button"
                        onClick={handleSaveDayHeader}
                        className="min-h-[38px] px-4 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-semibold text-xs flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>儲存</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {/* Responsive Editorial Day Header: keeps Day meta + Theme together on mobile; right-aligns CTAs on desktop */}
                    <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap text-xs text-slate-500 dark:text-slate-400 min-w-0">
                          <span className="font-extrabold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                            Day {activeDay.dayNumber}
                          </span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {formatMonthDaySlash(activeDay.date)} ({getDayOfWeek(activeDay.date, lang)})
                          </span>

                          {activeDayWeather?.status === 'ok' && activeDayWeather.forecast && (
                            <span
                              className="inline-flex items-center gap-1 font-mono tabular-nums text-zinc-700 dark:text-zinc-200 font-medium whitespace-nowrap"
                              title={`${activeDayWeather.forecast.locationName} (${activeDayWeather.forecast.source === 'archive' ? '歷史氣候' : 'Open-Meteo'})`}
                            >
                              <span aria-hidden="true" className="hidden sm:inline text-zinc-300 dark:text-zinc-700 mr-0.5">·</span>
                              {renderTimelineWeatherIcon(activeDayWeather.forecast.weatherCode)}
                              <span>
                                {activeDayWeather.forecast.minTemp}°–{activeDayWeather.forecast.maxTemp}°
                              </span>
                              {activeDayWeather.forecast.rainProbability > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-zinc-500 dark:text-zinc-400 text-[11px]">
                                  <Umbrella className="w-3 h-3" />
                                  {activeDayWeather.forecast.rainProbability}%
                                </span>
                              )}
                            </span>
                          )}

                          {activeDayWeather?.status === 'too_far_future' && (
                            <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400 whitespace-nowrap">
                              <span aria-hidden="true" className="hidden sm:inline text-zinc-300 dark:text-zinc-700 mr-0.5">·</span>
                              <CloudSun className="w-3 h-3" />
                              <span>{activeDayWeather.daysUntilForecast}天後開放預報</span>
                            </span>
                          )}

                          {isWeatherLoading && !activeDayWeather && (
                            <span className="text-[10px] text-slate-400">· 氣象更新中</span>
                          )}
                        </div>

                        {/* Editorial Day Title + Subtle Edit Trigger */}
                        <div className="flex items-center gap-1.5">
                          <h3 className="font-semibold text-zinc-950 dark:text-white text-xl sm:text-[22px] tracking-[-0.02em] leading-snug">
                            {activeDay.theme || t.day.replace('{n}', String(activeDay.dayNumber))}
                          </h3>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={handleStartEditDayHeader}
                              className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 shrink-0 transition cursor-pointer"
                              title={isZh ? '編輯主題、備註或與其他天對調' : 'Edit theme, notes, or swap day'}
                              aria-label="編輯當日主題"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {canEdit && (
                        <div className="flex items-center gap-1.5 shrink-0 sm:pt-0.5">
                          {(trip.days.length > 1 || wishlistItems.length > 0) && (
                            <button
                              type="button"
                              onClick={() => setShowPullSheet(true)}
                              className="min-h-[38px] px-2.5 sm:px-3 py-2 bg-white hover:bg-zinc-50 dark:bg-[#0A0A0B] dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200/90 dark:border-zinc-800 rounded-lg text-xs font-medium flex items-center justify-center gap-1 transition active:scale-95 shrink-0 cursor-pointer"
                              title={isZh ? '從其他天或口袋名單移入景點至此天' : 'Move a spot from another day or wishlist'}
                            >
                              <ArrowDownToLine className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                              <span>{isZh ? '調入景點' : 'Move in'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenAddItem(activeDay.dayNumber, getSuggestedNextStartTime(activeDay.items))}
                            className="min-h-[38px] px-3.5 py-2 bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition active:scale-95 shrink-0 cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                            <span>{t.addSpot}</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {activeDay.notes && (
                      <p className="text-zinc-500 dark:text-zinc-400 text-[13px] leading-relaxed">
                        {activeDay.notes}
                      </p>
                    )}

                    {/* Quiet Full-Width Inline Daily Stats */}
                    {activeDay.items.length > 0 && (() => {
                      const doneCount = activeDay.items.filter((i) => i.completed).length;
                      const unpaidCost = activeDay.items.reduce(
                        (acc, i) => acc + (typeof i.cost === 'number' && i.cost > 0 && !i.costPaid ? i.cost : 0),
                        0
                      );
                      return (
                        <div className="flex items-center gap-x-2 gap-y-1 flex-wrap pt-1 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                          <span>
                            {isZh ? `${activeDay.items.length} 站` : `${activeDay.items.length} stops`}
                          </span>
                          {doneCount > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-zinc-900 dark:text-zinc-100 font-medium">
                                {isZh ? `已完成 ${doneCount}/${activeDay.items.length}` : `${doneCount}/${activeDay.items.length} done`}
                              </span>
                            </>
                          )}
                          {unpaidCost > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                {isZh ? '預估現場' : 'Est.'} {trip.currency} {unpaidCost.toLocaleString()}
                              </span>
                            </>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* Day Memories Quiet Link (if any exist) */}
              {(() => {
                const dayMems = (trip.memories || []).filter((m) => m.dayNumber === activeDay.dayNumber);
                if (dayMems.length === 0) return null;
                return (
                  <button
                    type="button"
                    onClick={() => onOpenMemories?.()}
                    className="w-full py-2.5 border-b border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between cursor-pointer hover:opacity-80 transition"
                  >
                    <div className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                      <Camera className="w-3.5 h-3.5 text-zinc-400" />
                      <span className="font-medium font-mono tabular-nums">
                        Day {activeDay.dayNumber} 相片 ({dayMems.length})
                      </span>
                    </div>
                    <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">相簿</span>
                  </button>
                );
              })()}

              {/* Subtle, Dismissible Auto-Ripple Schedule Recalc Prompt (after Drag Reorder) */}
              {canEdit && rippleOfferDay === activeDay.dayNumber && activeDay.items.length >= 2 && (
                <div className="py-2.5 border-b border-zinc-200/80 dark:border-zinc-800/80 flex items-center justify-between gap-2 flex-wrap text-xs">
                  <span className="text-zinc-600 dark:text-zinc-300">
                    {isZh ? '順序已變更，要自動重排時間嗎？' : 'Order updated. Recalculate times?'}
                  </span>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleApplyAutoRipple}
                      className="px-2.5 py-1 rounded-md bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-medium text-[11px] transition cursor-pointer"
                    >
                      {isZh ? '重排時間' : 'Recalculate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setRippleOfferDay(null)}
                      className="text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 text-[11px] font-medium cursor-pointer"
                    >
                      {isZh ? '保留' : 'Keep'}
                    </button>
                  </div>
                </div>
              )}

              {/* Subtle, Dismissible Schedule Time Overlap Strip */}
              {(() => {
                const report = dayConflictReports[activeDay.dayNumber];
                if (!report || report.conflicts.length === 0) return null;
                const key = getConflictKey(activeDay.dayNumber, report);
                if (dismissedConflictKeys[key]) return null;
                return (
                  <div className="rounded-lg px-3.5 py-2.5 bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200/80 dark:border-amber-900/50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="flex items-start sm:items-center gap-2 min-w-0">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                      <p className="text-amber-950 dark:text-amber-200 font-medium truncate">
                        {report.conflicts.length === 1
                          ? report.conflicts[0].message
                          : isZh
                            ? `有 ${report.conflicts.length} 組時段重疊（如：${report.conflicts[0].message}）`
                            : `${report.conflicts.length} overlapping times (e.g. ${report.conflicts[0].message})`}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                      {canEdit && report.hasFixableOverlap && (
                        <button
                          type="button"
                          onClick={() => handleAutoResolveDayConflicts(activeDay.dayNumber)}
                          className="min-h-[30px] px-2.5 py-1 rounded-md border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-medium text-[11px] transition cursor-pointer"
                        >
                          {isZh ? '自動順延' : 'Auto-Shift'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDismissDayConflict(activeDay.dayNumber, report)}
                        className="min-h-[30px] px-2 py-1 rounded-md text-amber-700/70 dark:text-amber-300/70 hover:text-amber-900 dark:hover:text-amber-100 text-[11px] flex items-center gap-1 transition cursor-pointer"
                        aria-label="忽略此提醒"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Timeline Items List */}
              {activeDay.items.length === 0 ? (
                <div className="py-14 text-center">
                  <p className="text-zinc-500 dark:text-zinc-400 text-xs">
                    {isZh ? '這天尚無行程' : 'No schedule yet.'}
                  </p>
                  {canEdit && (
                    <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenAddItem(activeDay.dayNumber, '09:00')}
                        className="min-h-[38px] px-4 py-1.5 bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t.addSpot}</span>
                      </button>
                      {(trip.days.length > 1 || wishlistItems.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setShowPullSheet(true)}
                          className="min-h-[38px] px-3.5 py-1.5 bg-white hover:bg-zinc-50 dark:bg-[#0A0A0B] dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-800 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5 text-zinc-500" />
                          <span>{isZh ? '從其他天／口袋移入' : 'Move from other days'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div>
                  {activeDay.items.map((item, index) => {
                    const cat = CATEGORY_MAP[item.category] || CATEGORY_MAP.other;
                    const catLabel = (t as any)[cat.labelKey] || cat.fallbackLabel;
                    const isSelected = item.id === selectedItemId;

                    const nextItem = activeDay.items[index + 1];
                    let distanceInfo: { km: number; distStr: string; walkingMin: number; transitMin: number } | null = null;
                    if (
                      isValidCoordinate(item.lat, item.lng) &&
                      nextItem &&
                      isValidCoordinate(nextItem.lat, nextItem.lng)
                    ) {
                      const km = calculateDistanceKm(
                        { lat: item.lat!, lng: item.lng! },
                        { lat: nextItem.lat!, lng: nextItem.lng! }
                      );
                      const times = estimateTravelTime(km);
                      distanceInfo = {
                        km,
                        distStr: formatDistance(km, lang),
                        walkingMin: times.walkingMin,
                        transitMin: times.transitMin,
                      };
                    }

                    const spotPhone = extractPhoneFromText(item.notes) || extractPhoneFromText(item.transportNote);

                    const isDraggingThis = dragState?.fromIndex === index;
                    const isDropTarget =
                      dragState !== null &&
                      dragState.fromIndex !== index &&
                      dragState.overIndex === index;
                    const routeUrl = nextItem ? getGoogleMapsRouteUrl(item, nextItem) : null;

                    return (
                      <div
                        key={item.id}
                        data-timeline-spot-index={index}
                        className="relative"
                      >
                        {isDropTarget && dragState.fromIndex > index && (
                          <div className="h-1 rounded-full bg-teal-600 dark:bg-teal-400 mx-2 animate-pulse" />
                        )}
                        {/* Editorial Hairline Spot Row (No stacked card boxes, no 5 competing solid black buttons!) */}
                        <div
                          id={`spot-card-${item.id}`}
                          onClick={() => {
                            if (dragState || suppressClickRef.current) return;
                            setSelectedItemId(item.id);
                            setDetailSpot({ item, index });
                          }}
                          className={`group/spot scroll-mt-28 py-4 border-b border-zinc-100 dark:border-zinc-800/80 -mx-2.5 px-2.5 rounded-xl transition-colors cursor-pointer ${
                            isDraggingThis
                              ? 'bg-zinc-100 dark:bg-zinc-800/80 ring-1 ring-zinc-400 select-none opacity-90'
                              : isSelected
                              ? 'bg-zinc-50 dark:bg-zinc-900/70'
                              : item.completed
                                ? 'opacity-65 hover:opacity-90 hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40'
                                : 'hover:bg-zinc-50/80 dark:hover:bg-zinc-900/40'
                          }`}
                        >
                          {/* Top Line: Numbered Pin + Quiet Time/Category Typography + Minimal Controls */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              {canEdit && activeDay.items.length > 1 && (
                                <button
                                  type="button"
                                  data-no-day-swipe="true"
                                  onClick={(e) => e.stopPropagation()}
                                  onPointerDown={(e) => {
                                    e.stopPropagation();
                                    e.preventDefault();
                                    beginDragReorder(index);
                                  }}
                                  className="flex touch-none -ml-1.5 w-7 h-9 sm:w-5 sm:h-7 rounded items-center justify-center text-zinc-300 hover:text-zinc-600 dark:text-zinc-600 dark:hover:text-zinc-300 sm:opacity-45 sm:group-hover/spot:opacity-100 cursor-grab active:cursor-grabbing shrink-0 transition"
                                  title={isZh ? '拖曳調整順序' : 'Drag to reorder'}
                                  aria-label={isZh ? '拖曳調整順序' : 'Drag to reorder'}
                                >
                                  <GripVertical className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                data-no-day-swipe="true"
                                onPointerDown={(e) => {
                                  if (!canEdit || activeDay.items.length < 2) return;
                                  clearLongPress();
                                  const targetEl = e.currentTarget;
                                  longPressOriginRef.current = { x: e.clientX, y: e.clientY };
                                  longPressTimerRef.current = window.setTimeout(() => {
                                    longPressTimerRef.current = null;
                                    longPressOriginRef.current = null;
                                    targetEl.blur();
                                    beginDragReorder(index);
                                  }, 380);
                                }}
                                onPointerMove={(e) => {
                                  const origin = longPressOriginRef.current;
                                  if (!origin || longPressTimerRef.current === null) return;
                                  if (Math.abs(e.clientX - origin.x) > 8 || Math.abs(e.clientY - origin.y) > 8) {
                                    clearLongPress();
                                  }
                                }}
                                onPointerUp={clearLongPress}
                                onPointerLeave={clearLongPress}
                                onPointerCancel={clearLongPress}
                                onContextMenu={(e) => {
                                  if (canEdit) e.preventDefault();
                                }}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (dragState || suppressClickRef.current) return;
                                  setSelectedItemId(item.id);
                                  setIsMapExpanded(true);
                                  setTimeout(() => {
                                    document.getElementById('timeline-day-map')?.scrollIntoView({
                                      behavior: 'smooth',
                                      block: 'center',
                                    });
                                  }, 80);
                                }}
                                title={isZh ? `在地圖定位第 ${index + 1} 站` : `Locate stop #${index + 1}`}
                                className="relative shrink-0 flex items-center justify-center group/pin transition-transform active:scale-95 cursor-pointer select-none"
                              >
                                <div
                                  className={`w-6 h-6 rounded-full flex items-center justify-center font-mono tabular-nums font-semibold text-[11px] transition-transform ${
                                    item.completed
                                      ? 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
                                      : 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                                  } ${
                                    isSelected ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-white dark:ring-offset-[#0A0A0B]' : 'group-hover/pin:scale-105'
                                  }`}
                                >
                                  <span>{index + 1}</span>
                                </div>
                              </button>

                              {/* Clean Typographic Metadata Line (Zero icon-before-every-word clutter!) */}
                              <div className="flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400 flex-wrap min-w-0">
                                {item.startTime && (
                                  <>
                                    <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-200 font-medium">
                                      {item.startTime}
                                      {item.endTime ? `–${item.endTime}` : ''}
                                    </span>
                                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                                  </>
                                )}
                                <span className="text-zinc-500 dark:text-zinc-400">{catLabel}</span>
                                {item.bookingCode && (
                                  <>
                                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                                    <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300 truncate max-w-[110px]">
                                      #{item.bookingCode}
                                    </span>
                                  </>
                                )}
                                {(() => {
                                  const report = dayConflictReports[activeDay.dayNumber];
                                  const key = getConflictKey(activeDay.dayNumber, report);
                                  if (!report || dismissedConflictKeys[key] || !report.conflictedItemIds.includes(item.id)) return null;
                                  return (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                                        <AlertTriangle className="w-3 h-3 shrink-0" />
                                        <span>{isZh ? '時段重疊' : 'Overlap'}</span>
                                      </span>
                                    </>
                                  );
                                })()}
                              </div>
                            </div>

                            {/* Quiet Borderless Right Actions */}
                            {canEdit ? (
                              <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  onClick={(e) => handleToggleComplete(item.id, e)}
                                  className={`w-8 h-8 rounded-full transition cursor-pointer flex items-center justify-center ${
                                    item.completed
                                      ? 'text-zinc-900 dark:text-white'
                                      : 'text-zinc-300 dark:text-zinc-600 hover:text-zinc-700 dark:hover:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                  }`}
                                  title={item.completed ? '已造訪（點擊取消）' : '標記已造訪'}
                                  aria-label={item.completed ? '已造訪' : '未造訪'}
                                >
                                  {item.completed ? (
                                    <CheckCircle2 className="w-[18px] h-[18px] stroke-[2.2]" />
                                  ) : (
                                    <Circle className="w-[18px] h-[18px] stroke-[1.75]" />
                                  )}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => onOpenEditItem(item, activeDay.dayNumber)}
                                  className="hidden sm:flex w-8 h-8 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 sm:opacity-70 sm:group-hover/spot:opacity-100 focus-visible:opacity-100 transition cursor-pointer"
                                  title="編輯"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => setActionMenuItem({ item, index })}
                                  className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 sm:opacity-70 sm:group-hover/spot:opacity-100 transition cursor-pointer"
                                  title="更多操作"
                                  aria-label="更多景點操作"
                                >
                                  <MoreHorizontal className="w-4 h-4" />
                                </button>
                              </div>
                            ) : item.completed ? (
                              <CheckCircle2 className="w-4 h-4 text-zinc-700 dark:text-zinc-300 shrink-0" />
                            ) : null}
                          </div>

                          {/* Editorial Content Body */}
                          <div className="mt-1.5 pl-8 sm:pl-9 space-y-1.5">
                            <h4
                              className={`text-[15px] sm:text-base font-semibold tracking-[-0.01em] leading-snug ${
                                item.completed
                                  ? 'line-through text-zinc-400 dark:text-zinc-500'
                                  : 'text-zinc-950 dark:text-zinc-100'
                              }`}
                            >
                              {item.title}
                            </h4>

                            {(item.locationName || item.address) && (
                              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                                {item.locationName || item.address}
                              </p>
                            )}

                            {/* ChicTrip-style Opening Hours & Closed-Day Guard */}
                            {(() => {
                              const guards = checkSpotScheduleGuard(item, activeDay.date, lang);
                              const hoursText = formatHoursSummary(item, lang);
                              if (guards.length === 0 && !hoursText) return null;
                              return (
                                <div className="flex items-center gap-2 flex-wrap pt-0.5 text-[11px]">
                                  {guards.map((g, gIdx) => (
                                    <span
                                      key={gIdx}
                                      className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-medium"
                                    >
                                      <AlertTriangle className="w-3 h-3 shrink-0" />
                                      <span>{g.message}</span>
                                    </span>
                                  ))}
                                  {guards.length === 0 && hoursText && (
                                    <span className="text-zinc-400 dark:text-zinc-500 font-mono tabular-nums">
                                      {isZh ? `營業 ${hoursText}` : hoursText}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}

                            {item.transportNote && (
                              <p className="text-[12.5px] text-zinc-700 dark:text-zinc-300 leading-relaxed pt-0.5">
                                {item.transportNote}
                              </p>
                            )}

                            {item.notes && (() => {
                              const isLong = item.notes.length > 110 || item.notes.split('\n').length > 3;
                              const isNotesOpen = Boolean(expandedNoteIds[item.id]);
                              return (
                                <div>
                                  <p
                                    className={`text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-relaxed whitespace-pre-wrap break-words ${
                                      isLong && !isNotesOpen ? 'line-clamp-3' : ''
                                    }`}
                                  >
                                    {item.notes}
                                  </p>
                                  {isLong && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setExpandedNoteIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
                                      }}
                                      className="mt-0.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                                    >
                                      {isNotesOpen ? (isZh ? '收合' : 'Less') : (isZh ? '展開' : 'More')}
                                    </button>
                                  )}
                                </div>
                              );
                            })()}

                            {/* Spot Memory Thumbnails */}
                            {((item.memoryPhotos && item.memoryPhotos.length > 0) || item.googlePhotosUrl) && (
                              <div className="flex items-center gap-2 pt-1.5 flex-wrap" data-no-day-swipe="true">
                                {item.memoryPhotos && item.memoryPhotos.length > 0 && (
                                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 select-none">
                                    {item.memoryPhotos.map((photo, pIdx) => (
                                      <button
                                        key={pIdx}
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setOverlaySpotPhoto({ item, photoIndex: pIdx });
                                        }}
                                        className="relative cursor-pointer transition hover:scale-105 active:scale-95 shrink-0"
                                        title="點擊開啟高畫質大圖檢視"
                                      >
                                        <MediaImage
                                          tripId={trip.id}
                                          ownerId={trip.ownerId}
                                          collabId={trip.collabId}
                                          src={photo}
                                          alt="Spot memory"
                                          className="w-10 h-10 rounded-lg object-cover border border-[#E4E4E7] dark:border-slate-700 shadow-xs"
                                        />
                                      </button>
                                    ))}
                                  </div>
                                )}
                                {item.googlePhotosUrl && sanitizeExternalUrl(item.googlePhotosUrl) && (
                                  isLikelyDirectImageUrl(item.googlePhotosUrl) || (item.memoryPhotos && item.memoryPhotos.length > 0) ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOverlaySpotPhoto({ item, photoIndex: 0 });
                                      }}
                                      className="min-h-[34px] px-2 inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white text-xs font-medium transition cursor-pointer"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      <span>相簿原圖</span>
                                    </button>
                                  ) : (
                                    <a
                                      href={sanitizeExternalUrl(item.googlePhotosUrl)!}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      className="min-h-[34px] px-2 inline-flex items-center gap-1 text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white text-xs font-medium transition"
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                      <span>相簿原圖</span>
                                    </a>
                                  )
                                )}
                              </div>
                            )}

                            {/* Quiet Inline Cost, Phone & Utility Links (Zero heavy per-row black buttons!) */}
                            <div className="pt-1.5 flex items-center flex-wrap gap-x-3.5 gap-y-1.5 text-xs">
                              {typeof item.cost === 'number' && item.cost > 0 && (
                                <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                                  {trip.currency} {item.cost.toLocaleString()}
                                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500 ml-1 font-sans">
                                    {item.costPaid ? (isZh ? '已付' : 'Paid') : (isZh ? '現場' : 'On-site')}
                                  </span>
                                </span>
                              )}

                              {spotPhone && (
                                <a
                                  href={`tel:${spotPhone.replace(/[^\d+]/g, '')}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 font-mono tabular-nums text-zinc-700 dark:text-zinc-300 hover:underline"
                                >
                                  <Phone className="w-3 h-3 text-zinc-400" />
                                  <span>{spotPhone}</span>
                                </a>
                              )}

                              <div className="flex items-center gap-3 sm:ml-auto">
                                <a
                                  href={getGoogleMapsNavigationUrl(item)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1 font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white transition"
                                >
                                  <Navigation className="w-3 h-3" />
                                  <span>{isZh ? '導航' : 'Navigate'}</span>
                                </a>

                                {onOpenMemories && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenMemories(item.id);
                                    }}
                                    className="inline-flex items-center gap-1 font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                                  >
                                    <Camera className="w-3 h-3" />
                                    <span>
                                      {item.memoryPhotos && item.memoryPhotos.length > 0
                                        ? `${item.memoryPhotos.length} 張`
                                        : isZh ? '相片' : 'Photos'}
                                    </span>
                                  </button>
                                )}

                                {isValidCoordinate(item.lat, item.lng) && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedItemId(item.id);
                                      setIsMapExpanded(true);
                                      setTimeout(() => {
                                        document.getElementById('timeline-day-map')?.scrollIntoView({
                                          behavior: 'smooth',
                                          block: 'center',
                                        });
                                      }, 80);
                                    }}
                                    className="inline-flex items-center gap-1 font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                                  >
                                    <MapPin className="w-3 h-3" />
                                    <span>{isZh ? '地圖' : 'Map'}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        </div>

                        {isDropTarget && dragState.fromIndex < index && (
                          <div className="h-0.5 rounded-full bg-zinc-900 dark:bg-zinc-100 mx-2" />
                        )}

                        {/* Quiet Inline Route Connector (Zero floating bordered capsules between rows!) */}
                        {index < activeDay.items.length - 1 && (
                          <div className="pl-8 sm:pl-9 py-1.5 flex flex-wrap items-center justify-between gap-2 group/connector text-[11px] text-zinc-400 dark:text-zinc-500">
                            {routeUrl ? (() => {
                              const km = distanceInfo?.km ?? 0;
                              const isLongIntercity = km > 30;
                              const isMediumTransit = km >= 2.5 && km <= 30;
                              const summaryLabel = distanceInfo
                                ? isLongIntercity
                                  ? `${distanceInfo.distStr} · ${isZh ? '跨城移動' : 'Intercity'}`
                                  : isMediumTransit
                                    ? `${distanceInfo.distStr} · ${t.driveMin.replace('{m}', String(distanceInfo.transitMin))}`
                                    : `${distanceInfo.distStr} · ${t.walkMin.replace('{m}', String(distanceInfo.walkingMin))}`
                                : isZh
                                  ? '路線'
                                  : 'Route';

                              return (
                                <a
                                  href={routeUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  className="inline-flex items-center gap-1.5 hover:text-zinc-900 dark:hover:text-zinc-200 transition tabular-nums"
                                >
                                  <span>{summaryLabel}</span>
                                  <span className="text-zinc-500 dark:text-zinc-400 font-medium inline-flex items-center gap-0.5">
                                    <span>{isZh ? '路線' : 'Route'}</span>
                                    <ArrowRight className="w-3 h-3" />
                                  </span>
                                </a>
                              );
                            })() : <span />}
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => onOpenAddItem(activeDay.dayNumber, getBetweenTime(item, nextItem))}
                                className="opacity-70 sm:opacity-45 sm:group-hover/connector:opacity-100 hover:opacity-100 transition inline-flex items-center gap-0.5 text-zinc-500 hover:text-zinc-950 dark:hover:text-white font-medium cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>{isZh ? '插入' : 'Insert'}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {canEdit && (
                    <div className="pt-3 pl-8 sm:pl-9 flex items-center gap-5 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenAddItem(activeDay.dayNumber, getSuggestedNextStartTime(activeDay.items))}
                        className="inline-flex items-center gap-1.5 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white transition cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{isZh ? `新增第 ${activeDay.items.length + 1} 站` : 'Add stop'}</span>
                      </button>
                      {(trip.days.length > 1 || wishlistItems.length > 0) && (
                        <button
                          type="button"
                          onClick={() => setShowPullSheet(true)}
                          className="inline-flex items-center gap-1.5 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-white transition cursor-pointer"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" />
                          <span>{isZh ? '從其他天／口袋移入' : 'Move from other days'}</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Read-Only Spot Detail Sheet (Tap card to read comfortably without accidental edits) */}
      {detailSpot && (() => {
        const liveItem = activeDay.items.find((it) => it.id === detailSpot.item.id) || detailSpot.item;
        const detailCat = CATEGORY_MAP[liveItem.category] || CATEGORY_MAP.other;
        const detailCatLabel = (t as any)[detailCat.labelKey] || detailCat.fallbackLabel;
        const detailPhone = extractPhoneFromText(liveItem.notes) || extractPhoneFromText(liveItem.transportNote);
        const copyDetail = async (val: string, field: 'address' | 'code' | 'phone') => {
          const ok = await copyTextToClipboard(val);
          if (ok) {
            setCopiedDetailField(field);
            window.setTimeout(() => setCopiedDetailField((p) => (p === field ? null : p)), 1600);
          }
        };

        return (
          <IosModalSheet
            onClose={() => setDetailSpot(null)}
            variant="grouped"
            maxWidthClass="sm:max-w-lg"
            zIndexClass="z-[72]"
            ariaLabel={liveItem.title}
          >
            <IosNavBar
              title={`Day ${activeDay.dayNumber} · 第 ${detailSpot.index + 1} 站`}
              subtitle={liveItem.startTime ? `${liveItem.startTime}${liveItem.endTime ? ` ~ ${liveItem.endTime}` : ''}` : undefined}
              leftLabel={isZh ? '關閉' : 'Close'}
              onLeftClick={() => setDetailSpot(null)}
              rightLabel={canEdit ? (isZh ? '編輯' : 'Edit') : undefined}
              onRightClick={
                canEdit
                  ? () => {
                      const target = liveItem;
                      setDetailSpot(null);
                      onOpenEditItem(target, activeDay.dayNumber);
                    }
                  : undefined
              }
            />

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
              <div className="rounded-2xl bg-white dark:bg-[#161618] border border-[#E4E4E7] dark:border-slate-800 p-4 space-y-2">
                <div className="flex items-center gap-2 flex-wrap text-xs">
                  <span className={`inline-flex items-center gap-1 font-bold ${detailCat.text}`}>
                    <detailCat.icon className="w-3.5 h-3.5" />
                    <span>{detailCatLabel}</span>
                  </span>
                  {liveItem.completed && (
                    <span className="px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-bold text-[10px]">
                      {isZh ? '已造訪' : 'Completed'}
                    </span>
                  )}
                </div>
                <h3 className="text-lg font-black text-slate-900 dark:text-white leading-snug">
                  {liveItem.title}
                </h3>
                {(liveItem.locationName || liveItem.address) && (
                  <div className="pt-2 border-t border-[#E4E4E7]/70 dark:border-slate-800 flex items-start justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <div className="flex items-start gap-1.5 min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 space-y-0.5">
                        {liveItem.locationName && <p className="font-semibold text-slate-800 dark:text-slate-100">{liveItem.locationName}</p>}
                        {liveItem.address && liveItem.address !== liveItem.locationName && (
                          <p className="text-slate-500 dark:text-slate-400 break-words">{liveItem.address}</p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyDetail(liveItem.address || liveItem.locationName || liveItem.title, 'address')}
                      className="min-h-[32px] px-2.5 rounded-lg bg-[#FAFAFA] dark:bg-slate-800 border border-[#E4E4E7] dark:border-slate-700 text-[11px] font-bold text-teal-700 dark:text-teal-400 shrink-0 cursor-pointer"
                    >
                      {copiedDetailField === 'address' ? (isZh ? '已複製' : 'Copied') : isZh ? '複製' : 'Copy'}
                    </button>
                  </div>
                )}
              </div>

              {(liveItem.transportNote || liveItem.notes) && (
                <IosInsetGroup header={isZh ? '交通與重點備註' : 'Transit & Notes'}>
                  {liveItem.transportNote && (
                    <div className="p-3.5 flex items-start gap-2 text-xs text-teal-900 dark:text-teal-200 leading-relaxed">
                      <Bus className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-[11px] text-teal-700 dark:text-teal-400 block mb-0.5">
                          {isZh ? '交通方式' : 'Transit'}
                        </span>
                        <span>{liveItem.transportNote}</span>
                      </div>
                    </div>
                  )}
                  {liveItem.notes && (
                    <div className="p-3.5 text-xs text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap break-words">
                      {liveItem.notes}
                    </div>
                  )}
                </IosInsetGroup>
              )}

              {(liveItem.bookingCode || detailPhone || (typeof liveItem.cost === 'number' && liveItem.cost > 0)) && (
                <IosInsetGroup header={isZh ? '預約、電話與花費' : 'Booking, Phone & Cost'}>
                  {liveItem.bookingCode && (
                    <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-mono font-bold text-slate-800 dark:text-slate-100">
                        <Bookmark className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        <span>#{liveItem.bookingCode}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => copyDetail(liveItem.bookingCode!, 'code')}
                        className="min-h-[32px] px-2.5 rounded-lg bg-[#FAFAFA] dark:bg-slate-800 border border-[#E4E4E7] dark:border-slate-700 text-[11px] font-bold text-teal-700 dark:text-teal-400 cursor-pointer"
                      >
                        {copiedDetailField === 'code' ? (isZh ? '已複製' : 'Copied') : isZh ? '複製代號' : 'Copy'}
                      </button>
                    </div>
                  )}
                  {detailPhone && (
                    <div className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5 font-mono font-bold text-slate-800 dark:text-slate-100">
                        <Phone className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                        <span>{detailPhone}</span>
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => copyDetail(detailPhone, 'phone')}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#FAFAFA] dark:bg-slate-800 border border-[#E4E4E7] dark:border-slate-700 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          {copiedDetailField === 'phone' ? (isZh ? '已複製' : 'Copied') : isZh ? '複製' : 'Copy'}
                        </button>
                        <a
                          href={`tel:${detailPhone.replace(/[^\d+]/g, '')}`}
                          className="min-h-[32px] px-3 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3" />
                          <span>{isZh ? '撥打' : 'Call'}</span>
                        </a>
                      </div>
                    </div>
                  )}
                  {typeof liveItem.cost === 'number' && liveItem.cost > 0 && (
                    <div className="px-4 py-3 flex items-center justify-between text-xs font-mono tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400 font-sans">
                        {isZh ? '預估花費' : 'Estimated Cost'}
                      </span>
                      <span className="font-bold text-slate-900 dark:text-white">
                        {trip.currency} {liveItem.cost.toLocaleString()} ·{' '}
                        {liveItem.costPaid ? (isZh ? '已付款' : 'Paid') : isZh ? '現場付' : 'Unpaid'}
                      </span>
                    </div>
                  )}
                </IosInsetGroup>
              )}

              {/* Primary Bottom Actions */}
              <div className="space-y-2 pt-1">
                <a
                  href={getGoogleMapsNavigationUrl(liveItem)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[46px] px-3.5 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-semibold text-xs flex items-center justify-center gap-1.5 transition active:scale-95"
                >
                  <Navigation className="w-4 h-4" />
                  <span>{t.navGoogle}</span>
                </a>
                {canEdit && (
                  <button
                    type="button"
                    onClick={(e) => handleToggleComplete(liveItem.id, e)}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-white dark:bg-slate-800 border border-[#E4E4E7] dark:border-slate-700 hover:border-teal-600 text-slate-800 dark:text-slate-100 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4 text-teal-700 dark:text-teal-400" />
                    <span>
                      {liveItem.completed
                        ? isZh ? '標記未去' : 'Mark Incomplete'
                        : isZh ? '標記已去' : 'Mark Completed'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </IosModalSheet>
        );
      })()}

      {/* Spot More Actions Sheet */}
      {actionMenuItem && (
        <IosActionSheet
          onClose={() => setActionMenuItem(null)}
          title={actionMenuItem.item.title}
          message={
            actionMenuItem.item.startTime
              ? `Day ${activeDay.dayNumber} · ${actionMenuItem.item.startTime}${actionMenuItem.item.endTime ? ` ~ ${actionMenuItem.item.endTime}` : ''}`
              : `Day ${activeDay.dayNumber}`
          }
          options={[
            {
              label: isZh ? '編輯' : 'Edit',
              tone: 'primary',
              onClick: () => {
                const target = actionMenuItem.item;
                setActionMenuItem(null);
                onOpenEditItem(target, activeDay.dayNumber);
              },
            },
            ...(actionMenuItem.index > 0
              ? [
                  {
                    label: isZh ? '上移' : 'Move Up',
                    onClick: () => {
                      const idx = actionMenuItem.index;
                      setActionMenuItem(null);
                      handleMoveItem(idx, 'up');
                    },
                  },
                ]
              : []),
            ...(actionMenuItem.index < activeDay.items.length - 1
              ? [
                  {
                    label: isZh ? '下移' : 'Move Down',
                    onClick: () => {
                      const idx = actionMenuItem.index;
                      setActionMenuItem(null);
                      handleMoveItem(idx, 'down');
                    },
                  },
                ]
              : []),
            {
              label: isZh ? '複製' : 'Duplicate',
              onClick: () => {
                const target = actionMenuItem.item;
                setActionMenuItem(null);
                handleDuplicateItem(target);
              },
            },
            {
              label: isZh ? '移至口袋' : 'Move to Wishlist',
              onClick: () => {
                const target = actionMenuItem.item;
                setActionMenuItem(null);
                handleStashItemToWishlist(target);
              },
            },
            ...(trip.days.length > 1
              ? [
                  {
                    label: isZh ? '移至其他天' : 'Move to Another Day',
                    onClick: () => {
                      const target = actionMenuItem.item;
                      setActionMenuItem(null);
                      setMoveDayItem(target);
                    },
                  },
                ]
              : []),
            {
              label: isZh ? '刪除' : 'Delete',
              tone: 'destructive',
              onClick: () => {
                const target = actionMenuItem.item;
                setActionMenuItem(null);
                setConfirmDeleteItem(target);
              },
            },
          ]}
        />
      )}

      {/* Promote Wishlist Spot to Specific Day Sheet */}
      {promoteWishlistItem && (
        <IosActionSheet
          onClose={() => setPromoteWishlistItem(null)}
          title={isZh ? '排入哪一天？' : 'Schedule to which day?'}
          message={promoteWishlistItem.title}
          options={trip.days.map((d) => ({
            label: `Day ${d.dayNumber} · ${formatMonthDaySlash(d.date)}${d.theme ? ` (${d.theme})` : ''}`,
            onClick: () => handlePromoteWishlistToDay(promoteWishlistItem, d.dayNumber),
          }))}
        />
      )}

      {/* Move Spot to Another Day Sheet */}
      {moveDayItem && (
        <IosActionSheet
          onClose={() => setMoveDayItem(null)}
          title={isZh ? '移至哪一天？' : 'Move to which day?'}
          message={moveDayItem.title}
          options={trip.days
            .filter((d) => d.dayNumber !== activeDay.dayNumber)
            .map((d) => ({
              label: `Day ${d.dayNumber} · ${formatMonthDaySlash(d.date)}${d.theme ? ` (${d.theme})` : ''}`,
              onClick: () => handleMoveItemToDay(moveDayItem, d.dayNumber),
            }))}
        />
      )}

      {/* Pull Spot from Other Days or Wishlist Sheet */}
      {showPullSheet && (() => {
        const dayAnchor = getDayAnchorCoord(activeDay.items);
        return (
          <PullSpotSheet
            trip={trip}
            targetDayNumber={activeDay.dayNumber}
            targetDayDate={activeDay.date}
            anchorCoord={dayAnchor ? { lat: dayAnchor.lat, lng: dayAnchor.lng } : null}
            anchorLabel={dayAnchor?.label}
            lang={lang}
            onPull={handlePullSpotToActiveDay}
            onClose={() => setShowPullSheet(false)}
          />
        );
      })()}

      {/* Swap Entire Day Schedule Sheet (Rainy-Day Swap) */}
      {showSwapDaySheet && (
        <IosActionSheet
          onClose={() => setShowSwapDaySheet(false)}
          title={
            isZh
              ? `將 Day ${activeDay.dayNumber} 與哪一天對調？`
              : `Swap Day ${activeDay.dayNumber} with which day?`
          }
          message={
            isZh
              ? '將對調兩天內容，日期不變。'
              : 'Themes, notes, and stops swap between the two days while calendar dates stay fixed.'
          }
          options={trip.days
            .filter((d) => d.dayNumber !== activeDay.dayNumber)
            .map((d) => ({
              label: `Day ${d.dayNumber} · ${formatMonthDaySlash(d.date)}${d.theme ? ` (${d.theme})` : ''} · ${d.items.length}${isZh ? ' 站' : ' stops'}`,
              onClick: () => handleSwapWithDay(d.dayNumber),
            }))}
        />
      )}

      {/* Confirm Delete Spot Sheet (protects attached memories from accidental 1-tap loss!) */}
      {confirmDeleteItem && (
        <IosActionSheet
          onClose={() => setConfirmDeleteItem(null)}
          title={isZh ? `刪除「${confirmDeleteItem.title}」？` : `Delete "${confirmDeleteItem.title}"?`}
          message={
            (trip.memories || []).some((m) => m.spotId === confirmDeleteItem.id)
              ? isZh
                ? '關聯相片會一併移除。'
                : 'Attached photos for this spot will also be removed.'
              : isZh
                ? '刪除後無法復原。'
                : 'This action cannot be undone.'
          }
          options={[
            {
              label: isZh ? '刪除' : 'Delete',
              tone: 'destructive',
              onClick: () => executeDeleteItem(confirmDeleteItem.id),
            },
          ]}
        />
      )}

      {/* Confirm Delete Day Sheet */}
      {confirmDeleteDay && (
        <IosActionSheet
          onClose={() => setConfirmDeleteDay(null)}
          title={isZh ? `刪除 Day ${confirmDeleteDay.dayNumber}？` : `Delete Day ${confirmDeleteDay.dayNumber}?`}
          message={
            isZh
              ? `將移除 ${confirmDeleteDay.items.length} 個景點，並重排後續天數。`
              : `This removes ${confirmDeleteDay.items.length} spot(s) and renumbers subsequent days.`
          }
          options={[
            {
              label: isZh ? `刪除 Day ${confirmDeleteDay.dayNumber}` : `Delete Day ${confirmDeleteDay.dayNumber}`,
              tone: 'destructive',
              onClick: () => executeDeleteDay(confirmDeleteDay),
            },
          ]}
        />
      )}

      {/* High-Resolution Photo Overlay */}
      {overlaySpotPhoto && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center px-2 sm:p-6 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] bg-black/95 backdrop-blur-md animate-in fade-in duration-150"
          onClick={() => setOverlaySpotPhoto(null)}
        >
          <div
            className="max-w-4xl w-full bg-[#161618] rounded-2xl overflow-hidden shadow-2xl border border-zinc-800 flex flex-col max-h-full sm:max-h-[95dvh] relative"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="absolute top-3 right-3 z-20 flex items-center gap-2">
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setIsEditingOverlayGoogleUrl(!isEditingOverlayGoogleUrl)}
                  className="min-h-[40px] px-3 py-1.5 rounded-full bg-black/60 hover:bg-black/90 text-zinc-200 hover:text-white text-xs font-medium transition flex items-center gap-1.5 border border-white/20 cursor-pointer"
                >
                  <Edit2 className="w-3 h-3" />
                  <span className="hidden sm:inline">{isEditingOverlayGoogleUrl ? '收合' : '編輯連結'}</span>
                </button>
              )}

              {sanitizeExternalUrl(overlaySpotPhoto.item.googlePhotosUrl) && (
                <a
                  href={sanitizeExternalUrl(overlaySpotPhoto.item.googlePhotosUrl)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-3 py-1.5 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 text-xs font-semibold transition flex items-center gap-1.5 shadow-md"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Google 相簿</span>
                  <span className="sm:hidden">原圖</span>
                </a>
              )}

              <button
                type="button"
                onClick={() => setOverlaySpotPhoto(null)}
                className="w-10 h-10 flex items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/90 transition cursor-pointer"
                aria-label="關閉"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isEditingOverlayGoogleUrl && (
              <div className="p-3 bg-slate-900 border-b border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 z-20 mt-14">
                <input
                  type="url"
                  value={overlayEditUrl}
                  onChange={(e) => setOverlayEditUrl(e.target.value)}
                  placeholder="貼上 Google 相簿分享連結 (https://photos.app.goo.gl/...)"
                  className="flex-1 min-h-[44px] sm:min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-700 text-white text-[16px] sm:text-xs outline-none focus:ring-2 focus:ring-teal-500 placeholder:text-slate-500"
                />
                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    onClick={handleSaveOverlayGoogleUrl}
                    className="min-h-[40px] px-4 py-1.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold transition flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>儲存連結</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingOverlayGoogleUrl(false)}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs transition cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden min-h-[280px] select-none p-2 sm:p-4">
              {overlaySpotPhoto.item.memoryPhotos && overlaySpotPhoto.item.memoryPhotos.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const photos = overlaySpotPhoto.item.memoryPhotos!;
                    const nextIdx = (overlaySpotPhoto.photoIndex - 1 + photos.length) % photos.length;
                    setOverlaySpotPhoto({ ...overlaySpotPhoto, photoIndex: nextIdx });
                  }}
                  className="absolute left-2 sm:left-4 z-10 w-11 h-11 rounded-full bg-black/60 hover:bg-black/90 text-white flex items-center justify-center transition border border-white/10 cursor-pointer"
                >
                  <ChevronLeft className="w-6 h-6" />
                </button>
              )}

              {(() => {
                const currentLocal = overlaySpotPhoto.item.memoryPhotos?.[overlaySpotPhoto.photoIndex];
                const highResUrl = sanitizeExternalUrl(overlaySpotPhoto.item.googlePhotosUrl);
                const canUseHighRes = Boolean(highResUrl) && !overlayHighResFailed && !currentLocal;
                const activeSrc = currentLocal || (canUseHighRes ? highResUrl! : '');

                return (
                  <div className="relative flex items-center justify-center max-h-[65vh]">
                    <MediaImage
                      tripId={trip.id}
                      ownerId={trip.ownerId}
                      collabId={trip.collabId}
                      src={activeSrc}
                      alt={overlaySpotPhoto.item.title}
                      onError={() => {
                        if (canUseHighRes) setOverlayHighResFailed(true);
                      }}
                      className="max-h-[65vh] w-auto max-w-full object-contain rounded-xl"
                    />
                  </div>
                );
              })()}

              {overlaySpotPhoto.item.memoryPhotos && overlaySpotPhoto.item.memoryPhotos.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const photos = overlaySpotPhoto.item.memoryPhotos!;
                    const nextIdx = (overlaySpotPhoto.photoIndex + 1) % photos.length;
                    setOverlaySpotPhoto({ ...overlaySpotPhoto, photoIndex: nextIdx });
                  }}
                  className="absolute right-2 sm:right-4 z-10 w-11 h-11 rounded-full bg-black/60 hover:bg-black/90 text-white flex items-center justify-center transition border border-white/10 cursor-pointer"
                >
                  <ChevronRight className="w-6 h-6" />
                </button>
              )}
            </div>

            {overlaySpotPhoto.item.memoryPhotos && overlaySpotPhoto.item.memoryPhotos.length > 1 && (
              <div className="px-4 py-2 bg-slate-950/90 border-t border-slate-800 flex items-center justify-center gap-2 overflow-x-auto">
                {overlaySpotPhoto.item.memoryPhotos.map((photo, pIdx) => (
                  <button
                    key={pIdx}
                    type="button"
                    onClick={() => setOverlaySpotPhoto({ ...overlaySpotPhoto, photoIndex: pIdx })}
                    className={`relative w-12 h-12 rounded-xl overflow-hidden shrink-0 transition border-2 cursor-pointer ${
                      pIdx === overlaySpotPhoto.photoIndex
                        ? 'border-teal-400 scale-105'
                        : 'border-transparent opacity-60 hover:opacity-100'
                    }`}
                  >
                    <MediaImage
                      tripId={trip.id}
                      ownerId={trip.ownerId}
                      collabId={trip.collabId}
                      src={photo}
                      alt=""
                      className="w-full h-full object-cover"
                    />
                  </button>
                ))}
              </div>
            )}

            <div className="p-3.5 sm:p-4 bg-[#161618] text-white flex items-center justify-between gap-3 border-t border-slate-800">
              <div className="space-y-0.5 min-w-0">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-sm text-white truncate">{overlaySpotPhoto.item.title}</h4>
                </div>
                {(overlaySpotPhoto.item.notes || overlaySpotPhoto.item.memoryNotes) && (
                  <p className="text-xs text-zinc-300 line-clamp-2 sm:line-clamp-none">
                    {overlaySpotPhoto.item.memoryNotes || overlaySpotPhoto.item.notes}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onOpenMemories && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = overlaySpotPhoto.item.id;
                      setOverlaySpotPhoto(null);
                      onOpenMemories(id);
                    }}
                    className="min-h-[40px] px-3 py-1.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium shrink-0 transition flex items-center gap-1.5 cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5 text-zinc-300" />
                    <span>相簿</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOverlaySpotPhoto(null)}
                  className="min-h-[40px] px-4 py-1.5 rounded-xl bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold shrink-0 transition cursor-pointer"
                >
                  關閉
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
