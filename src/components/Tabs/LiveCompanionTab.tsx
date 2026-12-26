import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Trip, ItineraryItem, CategoryType } from '../../types/itinerary';
import {
  getGoogleMapsNavigationUrl,
  getGoogleMapsRouteUrl,
  calculateDistanceKm,
  formatDistance,
  isValidCoordinate,
} from '../../utils/geo';
import {
  formatDateSlash,
  formatMonthDaySlash,
  getTodayInTimezone,
  normalizeDateKey,
  parseTimeToMinutes,
  isOvernightTimeRange,
  getSuggestedNextStartTime,
} from '../../utils/date';
import { checkSpotScheduleGuard } from '../../utils/scheduleGuard';
import { resolveDestinationTimezone } from '../../utils/timezone';
import { Language, TRANSLATIONS } from '../../utils/i18n';
import {
  WeatherData,
  DailyWeatherForecast,
  fetchCurrentWeather,
  fetchTripWeatherByDay,
  getBrowserCoordinates,
  geocodeCity,
  getWeatherDescription,
} from '../../utils/weather';
import { convertAmount, detectTripCurrency, formatCurrencyAmount } from '../../utils/currency';
import { getExpenseAmountOnDate } from '../../utils/expenseAmortization';
import { copyTextToClipboard } from '../../utils/clipboard';
import { generateQrSvgPath } from '../../utils/qrCode';
import { triggerHaptic } from '../../utils/pwaUpdater';
import {
  getDayAnchorCoord,
  moveSpotToDay,
  SpotMoveSource,
} from '../../utils/itineraryOps';
import { PullSpotSheet } from '../Modals/PullSpotSheet';
import { OfflinePackModal } from '../Modals/OfflinePackModal';
import { isPlaceholderBookingCode } from '../Vault/BookingVaultView';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useModalLayer } from '../../hooks/useModalHistory';
import { useWakeLock } from '../../hooks/useWakeLock';
import { IosModalSheet } from '../UI/IosPrimitives';
import {
  Navigation,
  Clock,
  MapPin,
  CheckCircle2,
  Circle,
  Bookmark,
  Bus,
  HardDriveDownload,
  CloudSun,
  Sun,
  Cloud,
  CloudFog,
  CloudRain,
  Snowflake,
  CloudLightning,
  RefreshCw,
  LocateFixed,
  Umbrella,
  Info,
  FileText,
  DollarSign,
  Camera,
  ChevronDown,
  ChevronUp,
  Plus,
  Landmark,
  Utensils,
  Train,
  Hotel,
  ShoppingBag,
  Ticket,
  Copy,
  Check,
  Edit2,
  AlertCircle,
  ArrowUpRight,
  ArrowDownToLine,
  CalendarClock,
  CheckSquare,
  X,
  QrCode,
  Receipt,
} from 'lucide-react';
import { MediaImage } from '../UI/MediaImage';

interface LiveCompanionTabProps {
  trip: Trip;
  lang: Language;
  canEdit?: boolean;
  onUpdateTrip: (updatedTrip: Trip) => void;
  onShowToast?: (
    msg: string,
    options?: { undoLabel?: string; onUndo?: () => void; durationMs?: number }
  ) => void;
  onNavigateToTimelineDay?: (dayNumber: number) => void;
  onNavigateToPrep?: (subTab: 'checklist' | 'bookings') => void;
  onOpenEditItem?: (item: ItineraryItem, dayNumber: number) => void;
  onOpenAddItem?: (dayNumber: number, suggestedStartTime?: string) => void;
  onQuickLogExpense?: (item: ItineraryItem, date: string) => void;
  requireAuth?: (action: () => void, reason?: string) => boolean;
}

function renderCrispWeatherIcon(code?: number): React.ReactNode {
  if (code === undefined) return <CloudSun className="w-5 h-5 text-teal-700 dark:text-teal-400" />;
  if (code === 0) return <Sun className="w-5 h-5 text-amber-500 dark:text-amber-400" />;
  if (code === 1 || code === 2) return <CloudSun className="w-5 h-5 text-amber-500 dark:text-amber-300" />;
  if (code === 3) return <Cloud className="w-5 h-5 text-slate-500 dark:text-slate-300" />;
  if (code === 45 || code === 48) return <CloudFog className="w-5 h-5 text-slate-500 dark:text-slate-300" />;
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return <CloudRain className="w-5 h-5 text-sky-600 dark:text-sky-400" />;
  }
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) {
    return <Snowflake className="w-5 h-5 text-cyan-500 dark:text-cyan-300" />;
  }
  if (code >= 95) return <CloudLightning className="w-5 h-5 text-amber-600 dark:text-amber-400" />;
  return <CloudSun className="w-5 h-5 text-teal-700 dark:text-teal-400" />;
}

const CATEGORY_TAGS: Record<CategoryType, { label: string; Icon: React.ComponentType<{ className?: string }> }> = {
  spot: { label: '景點', Icon: Landmark },
  food: { label: '美食', Icon: Utensils },
  transport: { label: '交通', Icon: Train },
  hotel: { label: '住宿', Icon: Hotel },
  shopping: { label: '購物', Icon: ShoppingBag },
  activity: { label: '活動', Icon: Ticket },
  other: { label: '其他', Icon: Bookmark },
};

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Resolve the destination wall-clock. Prefers IANA tz; falls back to a fixed UTC offset
 * (longitude-derived) so travellers never see their HOME device clock labelled as destination time.
 */
function getDestinationNow(tz?: string, utcOffsetHours?: number): { clock: string; minutes: number; dateKey: string } {
  const now = new Date();
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).formatToParts(now);
      const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
      const hh = Number(get('hour')) % 24;
      const mm = Number(get('minute'));
      return {
        clock: `${pad2(hh)}:${pad2(mm)}`,
        minutes: hh * 60 + mm,
        dateKey: `${get('year')}-${get('month')}-${get('day')}`,
      };
    } catch {
      // fall through to offset / device clock
    }
  }
  if (typeof utcOffsetHours === 'number' && Number.isFinite(utcOffsetHours)) {
    const shifted = new Date(now.getTime() + utcOffsetHours * 3600 * 1000);
    const hh = shifted.getUTCHours();
    const mm = shifted.getUTCMinutes();
    return {
      clock: `${pad2(hh)}:${pad2(mm)}`,
      minutes: hh * 60 + mm,
      dateKey: `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`,
    };
  }
  return {
    clock: `${pad2(now.getHours())}:${pad2(now.getMinutes())}`,
    minutes: now.getHours() * 60 + now.getMinutes(),
    dateKey: `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`,
  };
}

export const LiveCompanionTab: React.FC<LiveCompanionTabProps> = ({
  trip,
  lang,
  canEdit = true,
  onUpdateTrip,
  onShowToast,
  onNavigateToTimelineDay,
  onNavigateToPrep,
  onOpenEditItem,
  onOpenAddItem,
  onQuickLogExpense,
  requireAuth,
}) => {
  const t = TRANSLATIONS[lang];
  const isZh = lang === 'zh' || lang === 'zh-CN';

  // Destination timezone from trip name or first valid coordinate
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

  const [destNow, setDestNow] = useState(() => getDestinationNow(destTzInfo.tz, destTzInfo.utcOffsetHours));
  const destClock = destNow.clock;
  const nowMinutes = destNow.minutes;

  useEffect(() => {
    const updateClock = () => {
      setDestNow(getDestinationNow(destTzInfo.tz, destTzInfo.utcOffsetHours));
    };
    updateClock();
    const timer = setInterval(updateClock, 30000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') updateClock();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [destTzInfo.tz, destTzInfo.utcOffsetHours]);

  const computeInitialDayNumber = (targetTrip: Trip, tz?: string) => {
    const today = tz ? getTodayInTimezone(tz) : getDestinationNow(undefined, destTzInfo.utcOffsetHours).dateKey;
    const match = (targetTrip.days || []).find((d) => normalizeDateKey(d.date) === today);
    if (match) return match.dayNumber;

    if (targetTrip.startDate && targetTrip.endDate) {
      const start = normalizeDateKey(targetTrip.startDate);
      const end = normalizeDateKey(targetTrip.endDate);
      if (today >= start && today <= end) {
        const upcoming = (targetTrip.days || []).find((d) => normalizeDateKey(d.date) >= today);
        if (upcoming) return upcoming.dayNumber;
      }
    }

    return targetTrip.days?.[0]?.dayNumber || 1;
  };

  const [selectedDayNumber, setSelectedDayNumber] = useState<number>(() =>
    computeInitialDayNumber(trip, destTzInfo.tz)
  );

  // P0 FIX: Reset to today ONLY when switching trips (`trip.id`), NOT on every edit to `trip.days`!
  const prevTripIdRef = useRef<string>(trip.id);
  useEffect(() => {
    if (prevTripIdRef.current !== trip.id) {
      prevTripIdRef.current = trip.id;
      setSelectedDayNumber(computeInitialDayNumber(trip, destTzInfo.tz));
      setIsBookingsExpanded(false);
    }
  }, [trip.id, destTzInfo.tz]);

  // Clamp cleanly only if currently viewed day was deleted
  useEffect(() => {
    if (trip.days.length > 0 && !trip.days.some((d) => d.dayNumber === selectedDayNumber)) {
      setSelectedDayNumber(trip.days[0].dayNumber);
    }
  }, [trip.days, selectedDayNumber]);

  const [expandedItemIds, setExpandedItemIds] = useState<Record<string, boolean>>({});
  const [isBookingsExpanded, setIsBookingsExpanded] = useState(false);

  // Weather States (supports live current weather AND day-specific forecasts when viewing future/past days)
  const [weather, setWeather] = useState<WeatherData | null>(null);
  const [dayForecast, setDayForecast] = useState<DailyWeatherForecast | null>(null);
  const [isWeatherLoading, setIsWeatherLoading] = useState(false);
  const [weatherError, setWeatherError] = useState<string | null>(null);
  const [weatherMode, setWeatherMode] = useState<'destination' | 'gps'>('destination');
  const [userGpsCoords, setUserGpsCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [isWeatherExpanded, setIsWeatherExpanded] = useState(false);
  const [copiedBookingKey, setCopiedBookingKey] = useState<string | null>(null);
  const weatherAbortRef = useRef<AbortController | null>(null);

  // Inline Day Theme & Notes Editing States
  const [isEditingFocus, setIsEditingFocus] = useState(false);
  const [focusThemeInput, setFocusThemeInput] = useState('');
  const [focusNotesInput, setFocusNotesInput] = useState('');

  // Spontaneous Schedule Adjustment Sheet (Pull from other days / wishlist)
  const [showPullSheet, setShowPullSheet] = useState(false);
  const [showOfflinePack, setShowOfflinePack] = useState(false);

  useEffect(() => {
    setIsEditingFocus(false);
  }, [selectedDayNumber, trip.id]);

  const handleCopyBookingCode = async (code: string, keyId: string) => {
    const ok = await copyTextToClipboard(code);
    if (ok) {
      setCopiedBookingKey(keyId);
      setTimeout(() => setCopiedBookingKey((prev) => (prev === keyId ? null : prev)), 1800);
    }
  };

  const activeDay = trip.days.find((d) => d.dayNumber === selectedDayNumber) || trip.days[0] || {
    id: 'empty',
    dayNumber: 1,
    date: trip.startDate,
    items: [],
  };

  const destTodayStr = destTzInfo.tz ? getTodayInTimezone(destTzInfo.tz) : destNow.dateKey;
  const activeDayDateKey = normalizeDateKey(activeDay.date) || destTodayStr;
  const isViewingToday = activeDayDateKey === destTodayStr;

  // Daily Budget Pacing Intelligence (when budgetTotal > 0)
  const dailyBudgetPacing = useMemo(() => {
    const budgetTotal = Number(trip.budgetTotal) || 0;
    if (budgetTotal <= 0) return null;
    const baseCur = trip.currency || detectTripCurrency(trip);
    let totalSpent = 0;
    let activeDaySpent = 0;
    (trip.expenses || []).forEach((exp) => {
      const amt = Number(exp.amount) || 0;
      if (amt <= 0) return;
      const converted = convertAmount(
        amt,
        exp.currency || baseCur,
        baseCur,
        trip.customExchangeRates
      );
      totalSpent += converted;
      activeDaySpent += getExpenseAmountOnDate(exp, activeDayDateKey, converted);
    });
    const totalDays = Math.max(1, (trip.days || []).length);
    const remainingDays = Math.max(1, totalDays - Math.max(0, activeDay.dayNumber - 1));
    const remainingBudget = budgetTotal - totalSpent;
    const remainingDailyAvg = remainingBudget / remainingDays;
    const plannedDailyAvg = budgetTotal / totalDays;
    return {
      baseCur,
      activeDaySpent,
      remainingBudget,
      remainingDailyAvg,
      isOverPace: remainingBudget < 0 || activeDaySpent > plannedDailyAvg * 1.15,
    };
  }, [trip.budgetTotal, trip.currency, trip.expenses, trip.customExchangeRates, trip.days, activeDayDateKey, activeDay.dayNumber]);

  // Pre-Trip Readiness Intelligence (shown before departure day!)
  const preTripReadiness = useMemo(() => {
    const startKey = normalizeDateKey(trip.startDate || trip.days?.[0]?.date);
    if (!startKey || destTodayStr >= startKey) return null;
    const [sy, sm, sd] = startKey.split('-').map(Number);
    const [ty, tm, td] = destTodayStr.split('-').map(Number);
    const startUtc = Date.UTC(sy, (sm || 1) - 1, sd || 1);
    const todayUtc = Date.UTC(ty, (tm || 1) - 1, td || 1);
    const daysUntil = Math.round((startUtc - todayUtc) / (24 * 60 * 60 * 1000));
    if (daysUntil <= 0) return null;

    const totalTodos = (trip.todos || []).length;
    const pendingTodos = (trip.todos || []).filter((tdItem) => !tdItem.completed).length;
    const pendingVoucherCodes = (trip.bookings || []).filter((b) =>
      isPlaceholderBookingCode(b.bookingCode)
    ).length;

    return {
      daysUntil,
      startKey,
      totalTodos,
      pendingTodos,
      pendingVoucherCodes,
    };
  }, [trip.startDate, trip.days, trip.todos, trip.bookings, destTodayStr]);

  // Flighty-standard "Now / Up Next" selection:
  // (1) unchecked item currently in progress → (2) earliest upcoming unchecked → (3) first unchecked fallback
  const getItemWindow = (it: ItineraryItem): { s: number; e: number; overnight: boolean } | null => {
    const s = parseTimeToMinutes(it.startTime);
    if (s === 99999) return null;
    const rawEnd = parseTimeToMinutes(it.endTime);
    if (rawEnd !== 99999 && isOvernightTimeRange(s, rawEnd)) return { s, e: rawEnd, overnight: true };
    const e = rawEnd !== 99999 && rawEnd >= s ? rawEnd : s + 60;
    return { s, e, overnight: false };
  };
  // On an overnight event's own calendar day (`isViewingToday`), it starts in the evening (`m >= w.s`),
  // never at 00:30 AM earlier the same morning.
  const isInWindow = (w: { s: number; e: number; overnight: boolean }, m: number) =>
    w.overnight ? m >= w.s : m >= w.s && m <= w.e;

  // Keep hero focus pinned to the first uncompleted stop in itinerary order.
  // Never auto-jump to later stops based on wall-clock time; advance only when checked off.
  const nextItem = useMemo(() => {
    const unchecked = activeDay.items.filter((it) => !it.completed);
    return unchecked[0] || null;
  }, [activeDay.items]);

  // The leg AFTER the hero spot (what comes next once you're done here)
  const followingLeg = useMemo(() => {
    if (!nextItem) return null;
    const idx = activeDay.items.findIndex((it) => it.id === nextItem.id);
    const following = activeDay.items.slice(idx + 1).find((it) => !it.completed);
    if (!following) return null;
    let distance: string | null = null;
    if (isValidCoordinate(nextItem.lat, nextItem.lng) && isValidCoordinate(following.lat, following.lng)) {
      const km = calculateDistanceKm(
        { lat: nextItem.lat!, lng: nextItem.lng! },
        { lat: following.lat!, lng: following.lng! }
      );
      distance = formatDistance(km, lang);
    }
    return { item: following, distance };
  }, [nextItem, activeDay.items, lang]);

  // Compute live schedule badge ("進行中" / "還有 X 分鐘" / "已過預定時間")
  const liveStatusChip = useMemo(() => {
    if (!nextItem || !isViewingToday) return null;
    const w = getItemWindow(nextItem);
    if (!w) return null;

    if (isInWindow(w, nowMinutes)) {
      return { kind: 'now' as const, label: isZh ? '進行中' : 'Happening Now' };
    }
    const diff = w.s - nowMinutes;
    if (diff > 0 && diff <= 180) {
      const hrs = Math.floor(diff / 60);
      const mins = diff % 60;
      const timeText = hrs > 0 ? `${hrs}h ${mins}m` : `${mins} ${isZh ? '分鐘' : 'min'}`;
      return { kind: 'soon' as const, label: isZh ? `${timeText}後開始` : `In ${timeText}` };
    }
    if (!w.overnight && nowMinutes > w.e) {
      return { kind: 'late' as const, label: isZh ? '已過預定時段' : 'Past scheduled time' };
    }
    return null;
  }, [nextItem, isViewingToday, nowMinutes, isZh]);

  const completedCount = activeDay.items.filter((it) => it.completed).length;
  const totalCount = activeDay.items.length;
  const progressPercent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
  const [showCompletedItems, setShowCompletedItems] = useState(false);
  const [previewSpotPhoto, setPreviewSpotPhoto] = useState<string | null>(null);
  const [counterBooking, setCounterBooking] = useState<{
    title: string;
    code: string;
    sub?: string;
    voucherImages?: string[];
  } | null>(null);

  // Keep screen awake when showing counter QR/voucher, and lock scroll + history back on spot photo lightbox
  useWakeLock(Boolean(counterBooking));
  useBodyScrollLock(Boolean(previewSpotPhoto));
  useModalLayer(Boolean(previewSpotPhoto), () => setPreviewSpotPhoto(null));

  const counterBookingQr = useMemo(() => {
    const code = counterBooking?.code?.trim();
    if (!code || code.length > 180 || isPlaceholderBookingCode(code)) return null;
    return generateQrSvgPath(code);
  }, [counterBooking?.code]);

  // Auto-detect tonight's hotel on multi-night stays when today doesn't already include a hotel stop
  const tonightHotel = useMemo(() => {
    if (activeDay.items.some((it) => it.category === 'hotel')) return null;
    const lastStop = activeDay.items[activeDay.items.length - 1];

    // 1. Check most recent hotel stop from earlier days (multi-night stay)
    const priorDays = [...(trip.days || [])]
      .filter((d) => d.dayNumber < activeDay.dayNumber)
      .sort((a, b) => b.dayNumber - a.dayNumber);
    for (const d of priorDays) {
      const found = [...(d.items || [])].reverse().find((it) => it.category === 'hotel');
      if (found) {
        let distance: string | null = null;
        if (lastStop && isValidCoordinate(lastStop.lat, lastStop.lng) && isValidCoordinate(found.lat, found.lng)) {
          const distKm = calculateDistanceKm(
            { lat: lastStop.lat!, lng: lastStop.lng! },
            { lat: found.lat!, lng: found.lng! }
          );
          if (distKm >= 0.05) {
            distance = formatDistance(distKm, lang);
          }
        }
        return {
          title: found.title,
          subtitle: found.locationName || found.address,
          distance,
          navUrl:
            lastStop && isValidCoordinate(lastStop.lat, lastStop.lng) && isValidCoordinate(found.lat, found.lng)
              ? getGoogleMapsRouteUrl(lastStop, found)
              : getGoogleMapsNavigationUrl(found),
        };
      }
    }

    // 2. Fallback: hotel booking spanning activeDayDateKey
    const hotelVoucher = (trip.bookings || []).find((b) => {
      if (b.category !== 'hotel') return false;
      const bStart = normalizeDateKey(b.startDate);
      const bEnd = normalizeDateKey(b.endDate);
      if (bStart && bEnd) return activeDayDateKey >= bStart && activeDayDateKey <= bEnd;
      if (bStart) return activeDayDateKey >= bStart;
      return b.dayNumber === activeDay.dayNumber;
    });
    if (hotelVoucher) {
      return {
        title: hotelVoucher.title,
        subtitle: hotelVoucher.location,
        distance: null,
        navUrl: getGoogleMapsNavigationUrl({
          title: hotelVoucher.title,
          address: hotelVoucher.location,
        }),
      };
    }
    return null;
  }, [activeDay.items, activeDay.dayNumber, activeDayDateKey, trip.days, trip.bookings, lang]);
  // Only collapse completed stops while uncompleted stops remain ahead; show all stops cleanly when the day is finished
  const shouldGroupCompleted = completedCount >= 2 && completedCount < totalCount;
  const hasDayFocus = Boolean(activeDay.theme?.trim() || activeDay.notes?.trim());

  const tripCurrency = trip.currency || detectTripCurrency(trip);

  const toggleItemExpanded = (id: string) => {
    setExpandedItemIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resolveDestinationCoords = async (
    signal?: AbortSignal
  ): Promise<{ lat: number; lng: number; name: string } | null> => {
    if (nextItem && isValidCoordinate(nextItem.lat, nextItem.lng)) {
      return { lat: nextItem.lat!, lng: nextItem.lng!, name: nextItem.locationName || nextItem.title };
    }
    const dayItemWithCoords = activeDay.items.find((i) => isValidCoordinate(i.lat, i.lng));
    if (dayItemWithCoords) {
      return {
        lat: dayItemWithCoords.lat!,
        lng: dayItemWithCoords.lng!,
        name: dayItemWithCoords.locationName || dayItemWithCoords.title,
      };
    }
    if (firstTripCoords) {
      return { lat: firstTripCoords.lat, lng: firstTripCoords.lng, name: trip.destination };
    }
    if (trip.destination) {
      const geo = await geocodeCity(trip.destination, signal);
      if (geo) return geo;
    }
    return null;
  };

  // Fetch weather (live current weather for today; day forecast for non-today dates when available)
  const loadDestinationWeather = async (forceRefresh = false) => {
    weatherAbortRef.current?.abort();
    const controller = new AbortController();
    weatherAbortRef.current = controller;

    setIsWeatherLoading(true);
    setWeatherError(null);
    setDayForecast(null);

    try {
      const destCoords = await resolveDestinationCoords(controller.signal);
      if (controller.signal.aborted) return;

      if (!destCoords) {
        setWeather(null);
        setWeatherError(isZh ? '尚無座標，請在景點中設定地點或切換 GPS' : 'No trip coordinates set');
        return;
      }

      // If viewing a non-today day, try day-specific forecast first
      if (!isViewingToday && activeDay.date) {
        const dayMap = await fetchTripWeatherByDay(
          [{ dayNumber: activeDay.dayNumber, date: activeDay.date, items: activeDay.items }],
          trip.destination,
          destTzInfo.tz,
          controller.signal
        );
        if (controller.signal.aborted) return;
        const status = dayMap[activeDay.dayNumber];
        if (status?.status === 'ok' && status.forecast) {
          setDayForecast(status.forecast);
          setWeatherMode('destination');
        }
      }

      // Always fetch/load cached current destination weather as companion reference
      const data = await fetchCurrentWeather(
        destCoords.lat,
        destCoords.lng,
        destCoords.name,
        'destination',
        { forceRefresh, signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setWeather(data);
      setWeatherMode('destination');
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      console.warn('Destination weather fetch error:', err);
      const offline = typeof navigator !== 'undefined' && !navigator.onLine;
      setWeatherError(
        offline
          ? isZh
            ? '離線狀態：連線後將自動更新氣象'
            : 'Offline: weather updates when back online'
          : isZh
            ? '暫時無法連線至氣象服務，點擊重試'
            : 'Unable to load weather'
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsWeatherLoading(false);
      }
    }
  };

  const loadGpsWeather = async (forceRefresh = false) => {
    weatherAbortRef.current?.abort();
    const controller = new AbortController();
    weatherAbortRef.current = controller;

    setIsWeatherLoading(true);
    setWeatherError(null);
    setDayForecast(null);

    try {
      const coords = await getBrowserCoordinates();
      if (controller.signal.aborted) return;
      setUserGpsCoords(coords);
      const data = await fetchCurrentWeather(
        coords.lat,
        coords.lng,
        isZh ? '目前 GPS 定位' : 'Current GPS Position',
        'gps',
        { forceRefresh, signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      setWeather(data);
      setWeatherMode('gps');
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      console.warn('Geolocation weather fetch error:', err);
      if (err?.code === 1) {
        setWeatherError(
          isZh
            ? '定位權限被拒：請於 iPhone「設定 > 隱私權與安全性 > 定位服務」開啟瀏覽器授權'
            : 'Location permission denied. Enable it in browser/device settings.'
        );
      } else if (err?.code === 3) {
        setWeatherError(isZh ? 'GPS 定位逾時，請移至戶外空曠處再試一次' : 'GPS timed out. Please retry.');
      } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setWeatherError(isZh ? '離線狀態無法更新即時 GPS 氣象' : 'Offline: cannot refresh live GPS weather');
      } else {
        setWeatherError(isZh ? '無法取得目前定位，已維持目的地氣象' : 'Unable to fetch GPS location');
      }
    } finally {
      if (!controller.signal.aborted) {
        setIsWeatherLoading(false);
      }
    }
  };

  const activeDayCoordSig = useMemo(
    () =>
      activeDay.items
        .filter((i) => isValidCoordinate(i.lat, i.lng))
        .map((i) => `${i.id}:${i.lat},${i.lng}`)
        .join('|'),
    [activeDay.items]
  );

  useEffect(() => {
    loadDestinationWeather(false);
    return () => {
      weatherAbortRef.current?.abort();
    };
  }, [selectedDayNumber, trip.id, activeDayCoordSig]);

  const handleToggleComplete = (itemId: string, e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleToggleComplete(itemId), isZh ? '標記已造訪' : 'Check off spot')) {
      return;
    }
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

  const handleStartEditFocus = () => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(handleStartEditFocus, isZh ? '編輯今日焦點與備註' : 'Edit day focus')) {
      return;
    }
    setFocusThemeInput(activeDay.theme || '');
    setFocusNotesInput(activeDay.notes || '');
    setIsEditingFocus(true);
  };

  const handleSaveDayFocus = () => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(handleSaveDayFocus, isZh ? '儲存今日焦點與備註' : 'Save day focus')) {
      return;
    }
    const trimmedTheme = focusThemeInput.trim();
    const trimmedNotes = focusNotesInput.trim();
    const updatedDays = trip.days.map((d) =>
      d.dayNumber === activeDay.dayNumber
        ? { ...d, theme: trimmedTheme || undefined, notes: trimmedNotes || undefined }
        : d
    );
    onUpdateTrip({ ...trip, days: updatedDays, updatedAt: Date.now() });
    setIsEditingFocus(false);
  };

  const canPullOtherDays = trip.days.length > 1 || (trip.wishlist || []).length > 0;

  const handlePullIntoActiveDay = (source: SpotMoveSource) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handlePullIntoActiveDay(source), isZh ? '從其他天移入景點' : 'Move spot into today')) {
      return;
    }
    const prevTripSnapshot = trip;
    const targetDayNum = activeDay.dayNumber;
    const result = moveSpotToDay(trip, source, targetDayNum, {
      forceAppend: true,
      nowHHMM: isViewingToday ? destClock : undefined,
    });
    if (!result) return;
    const sourceText =
      source.kind === 'wishlist' ? (isZh ? '口袋' : 'wishlist') : `D${source.dayNumber}`;
    triggerHaptic(12);
    onUpdateTrip(result.updatedTrip);
    setShowPullSheet(false);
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
  };

  // Distance from user's live GPS to next spot
  let gpsDistanceToSpot: string | null = null;
  if (userGpsCoords && nextItem && isValidCoordinate(nextItem.lat, nextItem.lng)) {
    const km = calculateDistanceKm(userGpsCoords, { lat: nextItem.lat!, lng: nextItem.lng! });
    gpsDistanceToSpot = formatDistance(km, lang);
  }

  // Decide displayed weather (day-specific forecast when browsing a non-today trip day, else live current weather)
  const showingDayForecast = Boolean(dayForecast && !isViewingToday && weatherMode === 'destination');
  const activeWeatherCode = showingDayForecast ? dayForecast!.weatherCode : weather?.weatherCode;
  const weatherDesc = activeWeatherCode !== undefined ? getWeatherDescription(activeWeatherCode, lang) : null;
  const activeRainProb = showingDayForecast ? dayForecast!.rainProbability : weather?.rainProbability ?? 0;

  let weatherAdvice = '';
  if (showingDayForecast && dayForecast) {
    if (dayForecast.rainProbability >= 40) {
      weatherAdvice = isZh ? '降雨機率高，建議帶傘' : 'Rain likely that day, pack an umbrella';
    } else if (dayForecast.maxTemp - dayForecast.minTemp >= 8) {
      weatherAdvice = isZh ? '溫差較大，建議添衣' : 'Large temperature swing, dress in layers';
    } else {
      weatherAdvice = isZh ? '天氣舒適' : 'Comfortable travel weather';
    }
  } else if (weather) {
    if (weather.rainProbability >= 40) {
      weatherAdvice = isZh ? '今日易雨，建議帶傘' : 'High chance of rain today, carry an umbrella';
    } else if (weather.maxTemp - weather.minTemp >= 8) {
      weatherAdvice = isZh ? '早晚較涼，建議帶外套' : 'Noticeable day-night gap, pack a light jacket';
    } else if (weather.temperature >= 30) {
      weatherAdvice = isZh ? '天氣炎熱，注意防曬補水' : 'Hot weather, stay hydrated and use sunscreen';
    } else if (weather.temperature <= 10) {
      weatherAdvice = isZh ? '氣溫較低，注意保暖' : 'Cold temperatures, dress in warm layers';
    } else {
      weatherAdvice = isZh ? '天氣舒適' : 'Mild weather';
    }
  }

  return (
    <div className="space-y-5">
      {/* 1. Borderless Editorial Day Strip + Quiet Local Clock */}
      <div className="flex items-center justify-between gap-2.5 sm:gap-3 pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800/80">
        <div className="relative flex-1 min-w-0">
          <div className="flex items-center gap-1.5 overflow-x-auto pr-10 py-1.5 -my-1 px-0.5 scrollbar-none">
            {trip.days.map((day) => {
              const isDayToday = normalizeDateKey(day.date) === destTodayStr;
              const isActive = day.dayNumber === selectedDayNumber;
              return (
                <button
                  key={day.id}
                  type="button"
                  onClick={() => setSelectedDayNumber(day.dayNumber)}
                  className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg text-xs transition shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                      : isDayToday
                        ? 'bg-zinc-100 dark:bg-zinc-900 text-zinc-950 dark:text-zinc-100 font-semibold'
                        : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 hover:bg-zinc-100/70 dark:hover:bg-zinc-900 font-medium'
                  }`}
                >
                  <span>D{day.dayNumber}</span>
                  <span className="opacity-65 font-mono tabular-nums text-[11px]">{formatMonthDaySlash(day.date)}</span>
                  {isDayToday && (
                    <span className={`w-1.5 h-1.5 rounded-full ${isActive ? 'bg-white dark:bg-zinc-950' : 'bg-zinc-900 dark:bg-zinc-100'}`} />
                  )}
                </button>
              );
            })}
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute right-0 top-0 bottom-0 w-10 bg-gradient-to-l from-[var(--bg-canvas)] via-[var(--bg-canvas)]/80 to-transparent"
          />
        </div>

        {/* Quiet Destination Clock + Pre-flight Offline Pack Trigger */}
        <div className="flex items-center gap-2 pl-1 shrink-0">
          <button
            type="button"
            onClick={() => setShowOfflinePack(true)}
            className="min-h-[30px] px-2 py-1 rounded-lg border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/80 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 inline-flex items-center gap-1 transition cursor-pointer"
            title={isZh ? '登機前離線打包（更新匯率、氣象與憑證快取）' : 'Pre-flight offline pack'}
          >
            <HardDriveDownload className="w-3 h-3 text-zinc-400 dark:text-zinc-500" />
            <span className="hidden sm:inline">{isZh ? '離線打包' : 'Offline Pack'}</span>
          </button>

          <div
            className="flex items-center gap-1.5 text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400"
            title={destTzInfo.label}
          >
            <Clock className="w-3.5 h-3.5 text-zinc-400 dark:text-zinc-500" />
            <span className="font-semibold text-zinc-900 dark:text-zinc-100">{destClock}</span>
          </div>
        </div>
      </div>

      {/* 1.4 Quiet Daily Budget Pacing Line (Shown only when trip has a budget set) */}
      {dailyBudgetPacing && (
        <div className="pb-2.5 border-b border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 flex-wrap text-xs font-mono tabular-nums">
          <span className="text-zinc-500 dark:text-zinc-400">
            <span className="font-sans mr-1.5">{isZh ? '當日花費' : 'Day spend'}</span>
            <strong className="text-zinc-900 dark:text-zinc-100">
              {formatCurrencyAmount(Math.round(dailyBudgetPacing.activeDaySpent), dailyBudgetPacing.baseCur)}
            </strong>
          </span>
          <span
            className={
              dailyBudgetPacing.isOverPace
                ? 'text-amber-700 dark:text-amber-400 font-medium'
                : 'text-zinc-500 dark:text-zinc-400'
            }
          >
            <span className="font-sans mr-1">
              {dailyBudgetPacing.remainingBudget < 0
                ? isZh
                  ? '已超支'
                  : 'Over budget'
                : isZh
                  ? '剩餘日均'
                  : 'Daily left'}
            </span>
            <strong>
              {formatCurrencyAmount(
                Math.round(
                  dailyBudgetPacing.remainingBudget < 0
                    ? Math.abs(dailyBudgetPacing.remainingBudget)
                    : dailyBudgetPacing.remainingDailyAvg
                ),
                dailyBudgetPacing.baseCur
              )}
            </strong>
            {dailyBudgetPacing.remainingBudget >= 0 && (
              <span className="font-sans text-[11px] opacity-75">{isZh ? '/天' : '/d'}</span>
            )}
          </span>
        </div>
      )}

      {/* 1.5 Quiet Pre-Trip Readiness Line (Before Departure Date) */}
      {preTripReadiness && (
        <div className="pb-3 border-b border-zinc-100 dark:border-zinc-800/80 flex items-center justify-between gap-2 flex-wrap text-xs">
          <span className="text-zinc-600 dark:text-zinc-300 font-medium tabular-nums">
            {isZh
              ? `距離出發還有 ${preTripReadiness.daysUntil} 天`
              : `${preTripReadiness.daysUntil} days to departure`}
          </span>

          <div className="flex items-center gap-3 shrink-0">
            {preTripReadiness.pendingTodos > 0 && onNavigateToPrep && (
              <button
                type="button"
                onClick={() => onNavigateToPrep('checklist')}
                className="text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
              >
                {isZh ? `待辦 ${preTripReadiness.pendingTodos}` : `Todos ${preTripReadiness.pendingTodos}`} →
              </button>
            )}
            {preTripReadiness.pendingVoucherCodes > 0 && onNavigateToPrep && (
              <button
                type="button"
                onClick={() => onNavigateToPrep('bookings')}
                className="text-xs font-medium text-amber-700 dark:text-amber-400 hover:text-amber-950 dark:hover:text-amber-200 transition cursor-pointer"
              >
                {isZh
                  ? `待補憑證 ${preTripReadiness.pendingVoucherCodes}`
                  : `${preTripReadiness.pendingVoucherCodes} pending`} →
              </button>
            )}
          </div>
        </div>
      )}

      {/* Responsive Workbench: Left Focus Column | Right Open Checklist Stream */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-start">
        <div className="lg:col-span-5 space-y-5 lg:sticky lg:top-20">
          {/* 1. Hero "Now / Up Next" Card — Single restrained editorial card */}
          {nextItem ? (
            <div className="rounded-xl bg-zinc-50/60 dark:bg-[#111113] border border-zinc-200/90 dark:border-zinc-800 text-zinc-900 dark:text-white p-5 relative overflow-hidden">
              <div className="flex items-center justify-between text-xs mb-2 flex-wrap gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                    {liveStatusChip?.kind === 'now' ? (isZh ? '目前行程' : 'Now') : t.upNext}
                  </span>
                  {liveStatusChip && (
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        liveStatusChip.kind === 'now'
                          ? 'bg-zinc-950 text-white dark:bg-zinc-100 dark:text-zinc-950'
                          : liveStatusChip.kind === 'soon'
                            ? 'bg-zinc-200/80 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200'
                            : 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {liveStatusChip.label}
                    </span>
                  )}
                  {nextItem.category && CATEGORY_TAGS[nextItem.category] && (
                    <span className="text-xs text-zinc-400 dark:text-zinc-500">
                      · {CATEGORY_TAGS[nextItem.category].label}
                    </span>
                  )}
                </div>

                {nextItem.startTime && (
                  <span className="font-mono tabular-nums text-zinc-600 dark:text-zinc-300 text-xs font-medium">
                    {nextItem.startTime}{nextItem.endTime ? `–${nextItem.endTime}` : ''}
                  </span>
                )}
              </div>

              <h3 className="font-semibold text-xl sm:text-[22px] tracking-[-0.02em] text-zinc-950 dark:text-white leading-snug">
                {nextItem.title}
              </h3>

              {(nextItem.locationName || nextItem.address) && (
                <p className="text-zinc-500 dark:text-zinc-400 text-xs sm:text-sm mt-1 truncate">
                  {nextItem.locationName || nextItem.address}
                </p>
              )}

              {(() => {
                const guards = checkSpotScheduleGuard(nextItem, activeDay.date, lang);
                if (guards.length === 0) return null;
                return (
                  <div className="mt-2 flex flex-wrap gap-2 text-xs text-amber-700 dark:text-amber-400 font-medium">
                    {guards.map((g, idx) => (
                      <span key={idx} className="inline-flex items-center gap-1">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{g.message}</span>
                      </span>
                    ))}
                  </div>
                );
              })()}

              {nextItem.notes && (
                <div className="mt-3.5 pt-3 border-t border-zinc-200/70 dark:border-zinc-800 text-xs space-y-1">
                  <div className="text-zinc-400 dark:text-zinc-500 font-medium text-[11px]">
                    {isZh ? '備註' : 'Notes'}
                  </div>
                  <p className="text-zinc-700 dark:text-zinc-300 text-xs leading-relaxed whitespace-pre-wrap">
                    {nextItem.notes}
                  </p>
                </div>
              )}

              {nextItem.transportNote && (
                <div className="mt-3 pt-3 border-t border-zinc-200/70 dark:border-zinc-800 text-xs space-y-1">
                  <div className="text-zinc-400 dark:text-zinc-500 font-medium text-[11px]">
                    {isZh ? '交通' : 'Transit'}
                  </div>
                  <p className="text-zinc-700 dark:text-zinc-300 leading-relaxed">{nextItem.transportNote}</p>
                </div>
              )}

              {(nextItem.bookingCode || (typeof nextItem.cost === 'number' && nextItem.cost > 0)) && (
                <div className="flex items-center gap-2 flex-wrap mt-3 text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {nextItem.bookingCode && (
                    <span className="text-zinc-900 dark:text-zinc-100 font-semibold">
                      #{nextItem.bookingCode}
                    </span>
                  )}
                  {nextItem.bookingCode && typeof nextItem.cost === 'number' && nextItem.cost > 0 && (
                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                  )}
                  {typeof nextItem.cost === 'number' && nextItem.cost > 0 && (
                    <span>
                      預估 {formatCurrencyAmount(nextItem.cost, trip.currency || tripCurrency)}
                    </span>
                  )}
                </div>
              )}

              {followingLeg && (
                <a
                  href={getGoogleMapsRouteUrl(nextItem, followingLeg.item)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={isZh ? '在 Google 地圖查看兩站路線' : 'Open route to next stop in Google Maps'}
                  className="mt-3 pt-3 border-t border-zinc-200/70 dark:border-zinc-800 flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white transition min-w-0 group"
                >
                  <span className="text-[11px] shrink-0">{isZh ? '下一站' : 'Then'}</span>
                  <span className="font-medium text-zinc-800 dark:text-zinc-200 group-hover:underline truncate">
                    {followingLeg.item.startTime ? `${followingLeg.item.startTime} · ` : ''}
                    {followingLeg.item.title}
                  </span>
                  <span className="ml-auto inline-flex items-center gap-1 font-mono tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500 group-hover:text-zinc-700 dark:group-hover:text-zinc-300 shrink-0">
                    {followingLeg.distance && <span>{followingLeg.distance}</span>}
                    <ArrowUpRight className="w-3 h-3" />
                  </span>
                </a>
              )}

              {/* Primary CTA + Quiet Secondary Actions */}
              <div className="mt-5 space-y-2">
                <a
                  href={getGoogleMapsNavigationUrl(nextItem)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[42px] py-2 px-4 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-medium text-xs flex items-center justify-center gap-1.5 transition"
                >
                  <Navigation className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{t.navGoogle}</span>
                </a>

                {canEdit && (
                  <div
                    className={`grid gap-2 ${
                      onOpenEditItem && onQuickLogExpense
                        ? 'grid-cols-3'
                        : onOpenEditItem || onQuickLogExpense
                          ? 'grid-cols-2'
                          : 'grid-cols-1'
                    }`}
                  >
                    {onOpenEditItem && (
                      <button
                        type="button"
                        onClick={() => onOpenEditItem(nextItem, activeDay.dayNumber)}
                        className="min-h-[38px] py-1.5 px-2.5 rounded-lg bg-white dark:bg-[#0A0A0B] hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 font-medium text-xs flex items-center justify-center gap-1 border border-zinc-200/90 dark:border-zinc-800 transition cursor-pointer"
                      >
                        <Edit2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        <span>{isZh ? '編輯' : 'Edit'}</span>
                      </button>
                    )}
                    {onQuickLogExpense && (
                      <button
                        type="button"
                        onClick={() => onQuickLogExpense(nextItem, activeDay.date)}
                        className="min-h-[38px] py-1.5 px-2.5 rounded-lg bg-white dark:bg-[#0A0A0B] hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 font-medium text-xs flex items-center justify-center gap-1 border border-zinc-200/90 dark:border-zinc-800 transition cursor-pointer"
                      >
                        <Receipt className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        <span>{isZh ? '記帳' : 'Log'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleToggleComplete(nextItem.id, e)}
                      className="min-h-[38px] py-1.5 px-2.5 rounded-lg bg-white dark:bg-[#0A0A0B] hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-medium text-xs flex items-center justify-center gap-1 border border-zinc-200/90 dark:border-zinc-800 transition cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                      <span>{t.checked}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="py-7 px-4 border-y border-zinc-200/80 dark:border-zinc-800/80 text-center space-y-2.5">
              <p className="font-semibold text-sm text-zinc-800 dark:text-zinc-100">
                {totalCount === 0 ? (isZh ? '今日尚無行程' : 'No spots planned today') : t.doneToday}
              </p>
              {totalCount > 0 ? (
                <p className="text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                  {isZh ? `已完成全部 ${totalCount} 站` : `All ${totalCount} stops completed`}
                </p>
              ) : (
                canEdit && (onOpenAddItem || canPullOtherDays) && (
                  <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                    {onOpenAddItem && (
                      <button
                        type="button"
                        onClick={() => onOpenAddItem(activeDay.dayNumber, getSuggestedNextStartTime(activeDay.items))}
                        className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t.addSpot}</span>
                      </button>
                    )}
                    {canPullOtherDays && (
                      <button
                        type="button"
                        onClick={() => setShowPullSheet(true)}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-white dark:bg-[#0A0A0B] hover:bg-zinc-50 dark:hover:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 transition cursor-pointer"
                      >
                        <ArrowDownToLine className="w-3.5 h-3.5 text-zinc-500" />
                        <span>{isZh ? '調入景點' : 'Move in'}</span>
                      </button>
                    )}
                  </div>
                )
              )}
            </div>
          )}

          {/* 2. Flat Hairline Weather Row */}
          <div className="border-y border-zinc-200/80 dark:border-zinc-800/80 transition-all duration-200">
            <div className="py-3 flex items-center justify-between gap-2.5 flex-wrap">
              <button
                type="button"
                onClick={() => setIsWeatherExpanded(!isWeatherExpanded)}
                className="flex items-center gap-2.5 min-w-0 text-left hover:opacity-80 transition group cursor-pointer flex-1"
              >
                <span className="shrink-0 select-none flex items-center justify-center text-zinc-600 dark:text-zinc-300">
                  {renderCrispWeatherIcon(activeWeatherCode)}
                </span>
                <div className="flex items-center gap-1.5 flex-wrap text-xs text-zinc-600 dark:text-zinc-300 min-w-0">
                  <span className="font-semibold font-mono tabular-nums text-sm text-zinc-950 dark:text-white">
                    {showingDayForecast
                      ? `${dayForecast!.minTemp}°–${dayForecast!.maxTemp}°C`
                      : weather
                        ? `${weather.temperature}°C`
                        : isWeatherLoading
                          ? '...'
                          : '--°C'}
                  </span>
                  <span className="text-zinc-300 dark:text-zinc-700">·</span>
                  <span className="font-medium text-zinc-700 dark:text-zinc-200">
                    {weatherDesc?.label || (isWeatherLoading ? '更新中' : '氣象')}
                  </span>
                  {(showingDayForecast || weather) && (
                    <>
                      <span className="text-zinc-300 dark:text-zinc-700">·</span>
                      <span className="text-zinc-500 dark:text-zinc-400 font-mono tabular-nums flex items-center gap-0.5">
                        <Umbrella className="w-3 h-3" />
                        <span>{activeRainProb}%</span>
                      </span>
                    </>
                  )}
                  {weather?.isStale && !showingDayForecast && (
                    <span className="text-[11px] text-amber-700 dark:text-amber-400">
                      · 離線快取
                    </span>
                  )}
                </div>
                <span className="text-zinc-400 group-hover:text-zinc-700 dark:group-hover:text-zinc-200 transition shrink-0">
                  {isWeatherExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {weatherMode === 'destination' ? (
                  <button
                    type="button"
                    onClick={() => loadGpsWeather(true)}
                    disabled={isWeatherLoading}
                    className="px-2 py-1 rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer"
                    title={t.useGpsLocation}
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    <span>GPS</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => loadDestinationWeather(true)}
                    disabled={isWeatherLoading}
                    className="px-2 py-1 rounded-md bg-zinc-100 dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer"
                    title={t.useDestination}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>景點</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => (weatherMode === 'destination' ? loadDestinationWeather(true) : loadGpsWeather(true))}
                  disabled={isWeatherLoading}
                  className="w-8 h-8 flex items-center justify-center rounded-md hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition cursor-pointer"
                  title="重新整理氣象"
                  aria-label="重新整理氣象"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isWeatherLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {weatherError && (
              <div className="py-2 border-t border-amber-200/70 dark:border-amber-900/50 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                <div className="flex items-start gap-1.5 min-w-0">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span className="leading-snug">{weatherError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => loadDestinationWeather(true)}
                  className="text-xs font-semibold underline shrink-0 cursor-pointer"
                >
                  重試
                </button>
              </div>
            )}

            {isWeatherExpanded && (
              <div className="pb-3.5 pt-2.5 border-t border-zinc-100 dark:border-zinc-800/80 space-y-2.5 animate-in fade-in duration-150">
                {isWeatherLoading && !weather && !dayForecast ? (
                  <div className="py-3 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>{t.fetchingWeather}</span>
                  </div>
                ) : showingDayForecast && dayForecast ? (
                  <>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                      <span className="truncate">{dayForecast.locationName}</span>
                      <span className="font-mono text-[10px] shrink-0">
                        {dayForecast.source === 'archive' ? '歷史同期' : `Day ${activeDay.dayNumber} 預報`}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 divide-x divide-zinc-200/80 dark:divide-zinc-800 text-xs">
                      <div className="pr-3">
                        <span className="text-zinc-400 text-[10px] block">最高 / 最低</span>
                        <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                          {dayForecast.maxTemp}° / {dayForecast.minTemp}°
                        </span>
                      </div>
                      <div className="px-3">
                        <span className="text-zinc-400 text-[10px] block">降雨機率</span>
                        <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                          {dayForecast.rainProbability}%
                        </span>
                      </div>
                      <div className="pl-3">
                        <span className="text-zinc-400 text-[10px] block">最大風速</span>
                        <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                          {dayForecast.windSpeedMax} km/h
                        </span>
                      </div>
                    </div>
                    {weatherAdvice && (
                      <p className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80 text-xs text-zinc-500 dark:text-zinc-400">
                        {weatherAdvice}
                      </p>
                    )}
                  </>
                ) : weather ? (
                  <>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center justify-between">
                      <span className="truncate">{weather.locationName}</span>
                      <span className="font-mono text-[10px] shrink-0">
                        {weatherMode === 'gps' ? 'GPS 即時' : '目的地即時'}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-y-2 sm:divide-x divide-zinc-200/80 dark:divide-zinc-800 text-xs">
                      <div className="sm:pr-3">
                        <span className="text-zinc-400 text-[10px] block">體感</span>
                        <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                          {weather.apparentTemperature}°C
                        </span>
                      </div>
                      <div className="sm:px-3">
                        <span className="text-zinc-400 text-[10px] block">最高 / 最低</span>
                        <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                          {weather.maxTemp}° / {weather.minTemp}°
                        </span>
                      </div>
                      <div className="sm:px-3">
                        <span className="text-zinc-400 text-[10px] block">濕度</span>
                        <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                          {weather.humidity}%
                        </span>
                      </div>
                      <div className="sm:pl-3">
                        <span className="text-zinc-400 text-[10px] block">風速</span>
                        <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                          {weather.windSpeed} km/h
                        </span>
                      </div>
                    </div>

                    {weatherAdvice && (
                      <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80 text-xs text-zinc-500 dark:text-zinc-400 flex items-center justify-between gap-2">
                        <span className="truncate">{weatherAdvice}</span>
                        {gpsDistanceToSpot && (
                          <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300 shrink-0 text-[11px]">
                            距下站 {gpsDistanceToSpot}
                          </span>
                        )}
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            )}
          </div>

          {/* 3. Flat Collapsible Booking Codes Section (with 1-tap Counter QR Card) */}
          {(() => {
            const dayBookings: Array<{
              id: string;
              title: string;
              code: string;
              sub?: string;
              voucherImages?: string[];
            }> = [];
            const seenCodes = new Set<string>();
            const pushUnique = (entry: {
              id: string;
              title: string;
              code: string;
              sub?: string;
              voucherImages?: string[];
            }) => {
              const key = entry.code.trim().toUpperCase();
              if (!key || seenCodes.has(key)) return;
              seenCodes.add(key);
              dayBookings.push(entry);
            };
            // Check trip.bookings first so matching voucher screenshots are preserved
            (trip.bookings || []).forEach((b) => {
              if (!b.bookingCode || !b.bookingCode.trim()) return;
              const bStart = normalizeDateKey(b.startDate);
              const bEnd = normalizeDateKey(b.endDate);
              const matchesDay = b.dayNumber === activeDay.dayNumber || (bStart && bStart === activeDayDateKey);
              const spansDay = Boolean(bStart && bEnd && activeDayDateKey >= bStart && activeDayDateKey <= bEnd);
              if (matchesDay || spansDay || (!b.dayNumber && !bStart)) {
                pushUnique({
                  id: `bk-${b.id}`,
                  title: b.title,
                  code: b.bookingCode.trim(),
                  sub: b.secondaryCode || b.timeLabel,
                  voucherImages: b.voucherImages,
                });
              }
            });
            activeDay.items.forEach((it) => {
              if (it.bookingCode && it.bookingCode.trim()) {
                pushUnique({
                  id: `it-${it.id}`,
                  title: it.title,
                  code: it.bookingCode.trim(),
                  sub: it.startTime || undefined,
                });
              }
            });

            if (dayBookings.length === 0) return null;

            return (
              <div className="border-b border-zinc-200/80 dark:border-zinc-800/80">
                <button
                  type="button"
                  onClick={() => setIsBookingsExpanded((v) => !v)}
                  className="w-full py-3 flex items-center justify-between text-xs font-medium text-zinc-900 dark:text-white hover:opacity-80 transition cursor-pointer"
                >
                  <span className="flex items-center gap-1.5">
                    <span>{isZh ? '當日訂位代號' : 'Day Booking Codes'}</span>
                    <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                      {dayBookings.length}
                    </span>
                  </span>
                  <span className="text-zinc-400">
                    {isBookingsExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </span>
                </button>
                {isBookingsExpanded && (
                  <div className="border-t border-zinc-100 dark:border-zinc-800/80 divide-y divide-zinc-100 dark:divide-zinc-800/80 animate-in fade-in duration-150">
                    {dayBookings.map((entry) => (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-2 py-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-800 dark:text-zinc-100 truncate">
                            {entry.title}
                          </div>
                          <div className="font-mono tabular-nums text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {entry.code}
                            {entry.sub ? ` · ${entry.sub}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setCounterBooking(entry)}
                            className="px-2 py-1 rounded-md text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 inline-flex items-center gap-1 transition cursor-pointer"
                            title={isZh ? '全螢幕出示憑證 / QR Code' : 'Show fullscreen card & QR'}
                          >
                            <QrCode className="w-3.5 h-3.5" />
                            <span>{isZh ? '出示' : 'Show'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopyBookingCode(entry.code, entry.id)}
                            className={`px-2 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1 transition cursor-pointer ${
                              copiedBookingKey === entry.id
                                ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                                : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                            }`}
                          >
                            {copiedBookingKey === entry.id ? (
                              <>
                                <Check className="w-3 h-3" />
                                <span>{isZh ? '已複製' : 'Copied'}</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{isZh ? '複製' : 'Copy'}</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* 4. Open Editorial Day Checklist Stream (Directly on canvas — zero outer box, zero nested stop cards) */}
        <div className="lg:col-span-7 space-y-3">
          <div className="space-y-2 pb-3 border-b border-zinc-200/80 dark:border-zinc-800/80">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-baseline gap-2.5">
                <h4 className="font-semibold text-zinc-950 dark:text-white text-lg tracking-[-0.02em]">
                  {t.day.replace('{n}', String(activeDay.dayNumber))}
                </h4>
                <span className="text-xs font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                  {formatDateSlash(activeDay.date)} · {completedCount}/{totalCount}
                </span>
              </div>
              <div className="flex items-center gap-2.5 flex-wrap shrink-0">
                {canEdit && !isEditingFocus && (
                  <button
                    type="button"
                    onClick={handleStartEditFocus}
                    className="text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                    title={isZh ? '編輯當日主題與備註' : 'Edit day focus'}
                  >
                    {hasDayFocus ? (isZh ? '編輯備註' : 'Edit') : isZh ? '當日備註' : 'Day notes'}
                  </button>
                )}
                {onNavigateToTimelineDay && (
                  <button
                    type="button"
                    onClick={() => onNavigateToTimelineDay(activeDay.dayNumber)}
                    className="text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white inline-flex items-center gap-0.5 transition cursor-pointer"
                  >
                    <span>完整行程</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {canEdit && canPullOtherDays && !isEditingFocus && (
                  <button
                    type="button"
                    onClick={() => setShowPullSheet(true)}
                    className="min-h-[32px] px-2.5 py-1 rounded-lg border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-[#0A0A0B] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 transition cursor-pointer"
                    title={isZh ? '從其他天或口袋名單移入景點至此天' : 'Move a spot from another day or wishlist'}
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                    <span>{isZh ? '調入' : 'Move in'}</span>
                  </button>
                )}
                {canEdit && onOpenAddItem && !isEditingFocus && (
                  <button
                    type="button"
                    onClick={() => onOpenAddItem(activeDay.dayNumber, getSuggestedNextStartTime(activeDay.items))}
                    className="min-h-[32px] px-3 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t.addSpot}</span>
                  </button>
                )}
              </div>
            </div>

            {isEditingFocus ? (
              <div className="space-y-2 pt-1 text-xs animate-in fade-in duration-100">
                <input
                  type="text"
                  value={focusThemeInput}
                  onChange={(e) => setFocusThemeInput(e.target.value)}
                  placeholder={isZh ? '當日主題（例：廣島城・宮島夕陽）' : 'Day focus title...'}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[16px] sm:text-xs font-medium text-zinc-950 dark:text-white outline-none focus:border-zinc-400"
                />
                <textarea
                  rows={2}
                  value={focusNotesInput}
                  onChange={(e) => setFocusNotesInput(e.target.value)}
                  placeholder={isZh ? '當日重點備註或提醒...' : 'Day notes...'}
                  className="w-full px-3 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-[16px] sm:text-xs text-zinc-700 dark:text-zinc-200 outline-none focus:border-zinc-400 resize-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsEditingFocus(false)}
                    className="min-h-[32px] px-3 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200 font-medium text-xs cursor-pointer"
                  >
                    {isZh ? '取消' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveDayFocus}
                    className="min-h-[32px] px-3.5 rounded-lg bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-medium text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{isZh ? '儲存' : 'Save'}</span>
                  </button>
                </div>
              </div>
            ) : hasDayFocus ? (
              <div className="space-y-0.5">
                {activeDay.theme?.trim() && (
                  <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
                    {activeDay.theme.trim()}
                  </p>
                )}
                {activeDay.notes && (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    {activeDay.notes}
                  </p>
                )}
              </div>
            ) : null}
          </div>

          <div className="w-full bg-zinc-100 dark:bg-zinc-900 h-0.5 overflow-hidden">
            <div
              className="bg-zinc-950 dark:bg-zinc-100 h-full transition-all duration-300"
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
            {activeDay.items
              .filter((it) => !(shouldGroupCompleted && it.completed && !showCompletedItems))
              .map((item) => {
              const isExpanded = expandedItemIds[item.id] ?? true;
              const catTag = CATEGORY_TAGS[item.category] || CATEGORY_TAGS.spot;

              return (
                <div
                  key={item.id}
                  className={`py-4 transition ${
                    item.completed
                      ? completedCount === totalCount
                        ? 'opacity-75 hover:opacity-100'
                        : 'opacity-55 hover:opacity-90'
                      : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={(e) => handleToggleComplete(item.id, e)}
                        className={`w-9 h-9 -ml-2 -mt-1 flex items-center justify-center rounded-lg shrink-0 text-zinc-400 transition ${
                          canEdit
                            ? 'hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer'
                            : 'cursor-default opacity-80'
                        }`}
                        title={item.completed ? '標記為未完成' : '標記為已造訪'}
                      >
                        {item.completed ? (
                          <CheckCircle2 className="w-[18px] h-[18px] text-zinc-900 dark:text-zinc-100" />
                        ) : (
                          <Circle className="w-[18px] h-[18px] text-zinc-300 dark:text-zinc-600" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap text-xs text-zinc-500 dark:text-zinc-400">
                          {item.startTime && (
                            <>
                              <span className="font-mono tabular-nums font-medium text-zinc-700 dark:text-zinc-300">
                                {item.startTime}{item.endTime ? `–${item.endTime}` : ''}
                              </span>
                              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                            </>
                          )}
                          <span>{catTag.label}</span>
                          {item.bookingCode && (
                            <>
                              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                              <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                                #{item.bookingCode}
                              </span>
                            </>
                          )}
                          {typeof item.cost === 'number' && item.cost > 0 && (
                            <>
                              <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                              <span className="font-mono tabular-nums">
                                {formatCurrencyAmount(item.cost, trip.currency || tripCurrency)}
                              </span>
                            </>
                          )}
                        </div>

                        <h5
                          className={`text-[15px] font-semibold mt-0.5 leading-snug transition ${
                            item.completed
                              ? 'line-through text-zinc-400 dark:text-zinc-500'
                              : 'text-zinc-950 dark:text-white'
                          }`}
                        >
                          {item.title}
                        </h5>

                        {(item.locationName || item.address) && (
                          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                            {item.locationName || item.address}
                          </p>
                        )}

                        {(() => {
                          const guards = checkSpotScheduleGuard(item, activeDay.date, lang);
                          if (guards.length === 0) return null;
                          return (
                            <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                              {guards.map((g, idx) => (
                                <span key={idx} className="inline-flex items-center gap-1">
                                  <AlertCircle className="w-3 h-3 shrink-0" />
                                  <span>{g.message}</span>
                                </span>
                              ))}
                            </div>
                          );
                        })()}
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      {canEdit && onQuickLogExpense && (
                        <button
                          type="button"
                          onClick={() => onQuickLogExpense(item, activeDay.date)}
                          className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition cursor-pointer"
                          title={isZh ? '記這筆花費' : 'Log expense'}
                          aria-label={isZh ? '記這筆花費' : 'Log expense'}
                        >
                          <Receipt className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <a
                        href={getGoogleMapsNavigationUrl(item)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition"
                        title={t.navGoogle}
                      >
                        <Navigation className="w-3.5 h-3.5" />
                      </a>
                      {canEdit && onOpenEditItem && (
                        <button
                          type="button"
                          onClick={() => onOpenEditItem(item, activeDay.dayNumber)}
                          className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition cursor-pointer"
                          title={isZh ? '編輯景點資訊' : 'Edit spot'}
                          aria-label={isZh ? '編輯景點資訊' : 'Edit spot'}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(item.notes || item.transportNote) && (
                        <button
                          type="button"
                          onClick={() => toggleItemExpanded(item.id)}
                          className="w-8 h-8 flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 transition cursor-pointer"
                          title={isExpanded ? '收合說明' : '展開說明'}
                        >
                          {isExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && (item.notes || item.transportNote || (item.memoryPhotos && item.memoryPhotos.length > 0)) && (
                    <div className="mt-2.5 pl-9 space-y-2 text-xs">
                      {item.notes && (
                        <p className="text-zinc-600 dark:text-zinc-300 leading-relaxed whitespace-pre-wrap">
                          {item.notes}
                        </p>
                      )}

                      {item.transportNote && (
                        <p className="text-zinc-500 dark:text-zinc-400 leading-relaxed">
                          <span className="font-medium text-zinc-700 dark:text-zinc-300 mr-1.5">
                            {isZh ? '交通' : 'Transit'} ·
                          </span>
                          <span>{item.transportNote}</span>
                        </p>
                      )}

                      {item.memoryPhotos && item.memoryPhotos.length > 0 && (
                        <div className="flex items-center gap-2 overflow-x-auto pt-1 scrollbar-none">
                          {item.memoryPhotos.map((photo, pIdx) => (
                            <button
                              key={pIdx}
                              type="button"
                              onClick={() => setPreviewSpotPhoto(photo)}
                              className="w-14 h-14 rounded-lg overflow-hidden border border-zinc-200/80 dark:border-zinc-800 shrink-0 cursor-pointer focus:outline-hidden"
                              aria-label={isZh ? '預覽相片' : 'Preview photo'}
                            >
                              <MediaImage
                                tripId={trip.id}
                                ownerId={trip.ownerId}
                                collabId={trip.collabId}
                                src={photo}
                                alt={item.title}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Quiet Auto Return-to-Hotel Row (multi-night stay convenience) */}
          {tonightHotel && (
            <div className="py-3 border-b border-zinc-200/70 dark:border-zinc-800/70 flex items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <Hotel className="w-4 h-4 text-zinc-400 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400">
                    <span>{isZh ? '今晚住宿' : 'Tonight'}</span>
                    {tonightHotel.distance && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{tonightHotel.distance}</span>
                      </>
                    )}
                  </div>
                  <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                    {tonightHotel.title}
                  </div>
                </div>
              </div>
              <a
                href={tonightHotel.navUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#0A0A0B] hover:bg-zinc-50 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-200 font-medium inline-flex items-center gap-1 shrink-0 transition"
              >
                <Navigation className="w-3 h-3" />
                <span>{isZh ? '回住宿' : 'Hotel'}</span>
              </a>
            </div>
          )}

          <div className="pt-2 space-y-2">
            {shouldGroupCompleted && (
              <button
                type="button"
                onClick={() => setShowCompletedItems((prev) => !prev)}
                className="w-full py-2 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <span className="tabular-nums">
                  {showCompletedItems
                    ? isZh ? `隱藏已完成 ${completedCount} 站` : `Hide ${completedCount} completed`
                    : isZh ? `顯示已完成 ${completedCount} 站` : `Show ${completedCount} completed`}
                </span>
                {showCompletedItems ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}

            {canEdit && onOpenAddItem && activeDay.items.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenAddItem(activeDay.dayNumber, getSuggestedNextStartTime(activeDay.items))}
                className="w-full py-2.5 px-3 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-50 dark:hover:bg-zinc-900 text-xs font-medium flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isZh ? `新增 Day ${activeDay.dayNumber} 景點` : `Add spot to Day ${activeDay.dayNumber}`}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Pull Spot from Other Days or Wishlist Sheet (GPS / Current Stop Distance-Sorted) */}
      {showPullSheet && (() => {
        const focusAnchor =
          nextItem && isValidCoordinate(nextItem.lat, nextItem.lng)
            ? { lat: nextItem.lat!, lng: nextItem.lng!, label: nextItem.title }
            : getDayAnchorCoord(activeDay.items);
        const anchorCoord = userGpsCoords || (focusAnchor ? { lat: focusAnchor.lat, lng: focusAnchor.lng } : null);
        const anchorLabel = userGpsCoords
          ? isZh
            ? '目前定位'
            : 'Current GPS'
          : focusAnchor?.label;
        return (
          <PullSpotSheet
            trip={trip}
            targetDayNumber={activeDay.dayNumber}
            targetDayDate={activeDay.date}
            anchorCoord={anchorCoord}
            anchorLabel={anchorLabel}
            lang={lang}
            onPull={handlePullIntoActiveDay}
            onClose={() => setShowPullSheet(false)}
          />
        );
      })()}

      {/* Pre-flight Offline Pack Readiness Modal */}
      {showOfflinePack && (
        <OfflinePackModal
          trip={trip}
          lang={lang}
          onNavigateToPrep={onNavigateToPrep}
          onClose={() => setShowOfflinePack(false)}
        />
      )}

      {/* Fullscreen Booking Counter Card (Code + QR + Screenshots) */}
      {counterBooking && (
        <IosModalSheet
          onClose={() => setCounterBooking(null)}
          maxWidthClass="sm:max-w-sm"
          zIndexClass="z-[95]"
          variant="surface"
          ariaLabel={isZh ? '訂位憑證' : 'Booking Voucher'}
        >
          <div className="p-5 sm:p-6 space-y-5 overflow-y-auto overscroll-contain bg-white text-zinc-950 rounded-t-3xl sm:rounded-2xl pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-medium text-zinc-500">
                  {isZh ? '訂位憑證' : 'Booking Voucher'}
                </div>
                <h3 className="text-lg font-semibold text-zinc-950 leading-snug mt-0.5">
                  {counterBooking.title}
                </h3>
                {counterBooking.sub && (
                  <p className="text-xs text-zinc-500 mt-0.5">{counterBooking.sub}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setCounterBooking(null)}
                className="w-9 h-9 rounded-full bg-zinc-100 hover:bg-zinc-200 text-zinc-600 flex items-center justify-center shrink-0 cursor-pointer"
                aria-label={isZh ? '關閉' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-zinc-50 border border-zinc-200 text-center space-y-1">
              <div className="text-[11px] text-zinc-500">{isZh ? '確認代號' : 'Booking Code'}</div>
              <div className="text-2xl font-bold font-mono tracking-wider text-zinc-950 break-all select-all">
                {counterBooking.code}
              </div>
            </div>

            {counterBookingQr && (
              <div className="flex flex-col items-center gap-2">
                <div className="p-3 rounded-xl bg-white border border-zinc-200">
                  <svg
                    viewBox={`0 0 ${counterBookingQr.size} ${counterBookingQr.size}`}
                    className="w-44 h-44"
                    shapeRendering="crispEdges"
                    aria-label="Booking QR Code"
                  >
                    <rect width={counterBookingQr.size} height={counterBookingQr.size} fill="#ffffff" />
                    <path d={counterBookingQr.path} fill="#09090b" />
                  </svg>
                </div>
              </div>
            )}

            {counterBooking.voucherImages && counterBooking.voucherImages.length > 0 && (
              <div className="space-y-2">
                {counterBooking.voucherImages.map((img, idx) => (
                  <MediaImage
                    key={idx}
                    tripId={trip.id}
                    ownerId={trip.ownerId}
                    collabId={trip.collabId}
                    src={img}
                    alt={`${counterBooking.title} ${idx + 1}`}
                    className="w-full rounded-xl border border-zinc-200 object-contain max-h-72"
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => handleCopyBookingCode(counterBooking.code, `counter-${counterBooking.code}`)}
              className="w-full min-h-[44px] rounded-xl bg-zinc-950 hover:bg-zinc-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              {copiedBookingKey === `counter-${counterBooking.code}` ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>{isZh ? '已複製代號' : 'Copied'}</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>{isZh ? '複製代號' : 'Copy Code'}</span>
                </>
              )}
            </button>
          </div>
        </IosModalSheet>
      )}

      {/* Spot Photo Lightbox */}
      {previewSpotPhoto &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isZh ? '景點相片預覽' : 'Spot photo preview'}
            className="fixed inset-0 z-[95] bg-black/90 flex items-center justify-center p-4"
            onClick={() => setPreviewSpotPhoto(null)}
          >
            <button
              type="button"
              onClick={() => setPreviewSpotPhoto(null)}
              className="fixed top-[max(1rem,env(safe-area-inset-top,0px))] right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center transition cursor-pointer"
              aria-label={isZh ? '關閉' : 'Close'}
            >
              <X className="w-5 h-5" />
            </button>
            <div onClick={(e) => e.stopPropagation()} className="max-w-3xl max-h-[85dvh] flex items-center justify-center">
              <MediaImage
                tripId={trip.id}
                ownerId={trip.ownerId}
                collabId={trip.collabId}
                src={previewSpotPhoto}
                alt={isZh ? '景點相片' : 'Spot photo'}
                className="max-w-full max-h-[85dvh] rounded-xl object-contain"
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
