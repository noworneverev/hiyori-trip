import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { DayPlan, ItineraryItem, CategoryType } from '../../types/itinerary';
import {
  PlaceSearchResult,
  PlaceSearchStatus,
  searchPlacesWithStatus,
  reverseGeocodeOSM,
  isValidCoordinate,
  isRawCoordinateInput,
  looksLikeGoogleMapsUrl,
  resolveGoogleMapsLink,
  formatDistance,
} from '../../utils/geo';
import {
  compressImageFile,
  storeImageAsMediaRef,
  storePhotoWithOriginal,
  extractMediaId,
  isMediaRef,
} from '../../utils/image';
import { idbDeleteMedia } from '../../utils/indexedDb';
import { sanitizeExternalUrl } from '../../utils/url';
import { canUploadImages } from '../../utils/userPermissions';
import {
  findInsertionPosition,
  checkItemTimeOverlap,
  formatMonthDaySlash,
  getDayOfWeek,
} from '../../utils/date';
import { computeSmartTargetTimes } from '../../utils/itineraryOps';
import {
  checkSpotScheduleGuard,
  formatHoursSummary,
  WEEKDAY_LABELS_ZH,
} from '../../utils/scheduleGuard';
import { Language } from '../../utils/i18n';
import { MediaImage } from '../UI/MediaImage';
import {
  IosModalSheet,
  IosNavBar,
  IosCheckmarkRow,
  IosToggleSwitch,
} from '../UI/IosPrimitives';
import {
  MapPin,
  Search,
  Check,
  Map,
  ExternalLink,
  AlertTriangle,
  X,
  ChevronDown,
  Loader2,
  Camera,
  Trash2,
} from 'lucide-react';

export type ItemEditDraft = Partial<ItineraryItem> & {
  targetDayNumber?: number;
};

interface ItemEditModalProps {
  item?: ItemEditDraft | null;
  dayNumber: number;
  dayDate?: string;
  availableDays?: DayPlan[];
  currency: string;
  lang?: Language;
  tripId?: string;
  tripDestination?: string;
  searchBiasCoords?: { lat: number; lng: number } | null;
  initialSearchQuery?: string;
  ownerId?: string;
  collabId?: string;
  canEdit?: boolean;
  onSave: (itemData: Omit<ItineraryItem, 'id'>, existingId?: string, targetDayNumber?: number) => void;
  onClose: () => void;
  onStartMapPick?: (currentDraft?: ItemEditDraft, initialPhotos?: string[]) => void;
  pickedCoords?: { lat: number; lng: number } | null;
  preservedInitialPhotos?: string[];
  existingDayItems?: ItineraryItem[];
  defaultStartTime?: string;
}

const CATEGORIES: Array<{ type: CategoryType; labelZh: string; labelEn: string }> = [
  { type: 'spot', labelZh: '景點', labelEn: 'Spot' },
  { type: 'food', labelZh: '美食', labelEn: 'Food' },
  { type: 'transport', labelZh: '交通', labelEn: 'Transit' },
  { type: 'hotel', labelZh: '住宿', labelEn: 'Stay' },
  { type: 'shopping', labelZh: '購物', labelEn: 'Shop' },
  { type: 'activity', labelZh: '體驗', labelEn: 'Activity' },
  { type: 'other', labelZh: '其他', labelEn: 'Other' },
];

const TRANSIT_CHIPS = ['步行', '地鐵', '公車', 'JR / 新幹線', '計程車'];

export const ItemEditModal: React.FC<ItemEditModalProps> = ({
  item,
  dayNumber,
  dayDate,
  availableDays,
  currency,
  lang = 'zh',
  tripId,
  tripDestination,
  searchBiasCoords,
  initialSearchQuery,
  ownerId,
  collabId,
  canEdit = true,
  onSave,
  onClose,
  onStartMapPick,
  pickedCoords,
  preservedInitialPhotos,
  existingDayItems = [],
  defaultStartTime,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const isExistingPersistedItem = Boolean(item?.id);
  const initialTargetDay =
    typeof item?.targetDayNumber === 'number' ? item.targetDayNumber : dayNumber;

  const [selectedDayNumber, setSelectedDayNumber] = useState<number>(initialTargetDay);
  const isWishlist = selectedDayNumber === 0;

  const [title, setTitle] = useState(item?.title || initialSearchQuery || '');
  const [category, setCategory] = useState<CategoryType>(item?.category || 'spot');
  const [startTime, setStartTime] = useState(
    item
      ? item.startTime ?? ''
      : initialTargetDay === 0
        ? ''
        : defaultStartTime ?? '09:00'
  );
  const [endTime, setEndTime] = useState(item?.endTime || '');
  const [showEndTimeInput, setShowEndTimeInput] = useState(Boolean(item?.endTime));

  // Location & coordinates
  const initialLat = pickedCoords ? pickedCoords.lat : item?.lat;
  const initialLng = pickedCoords ? pickedCoords.lng : item?.lng;
  const [locationName, setLocationName] = useState(item?.locationName || '');
  const [address, setAddress] = useState(item?.address || '');
  const [latText, setLatText] = useState<string>(
    typeof initialLat === 'number' && Number.isFinite(initialLat) ? String(initialLat) : ''
  );
  const [lngText, setLngText] = useState<string>(
    typeof initialLng === 'number' && Number.isFinite(initialLng) ? String(initialLng) : ''
  );
  const [showRawCoords, setShowRawCoords] = useState(false);

  // Notes & optional secondary details
  const [notes, setNotes] = useState(item?.notes || '');
  const [transportNote, setTransportNote] = useState(item?.transportNote || '');
  const [bookingCode, setBookingCode] = useState(item?.bookingCode || '');
  const [cost, setCost] = useState<string>(
    typeof item?.cost === 'number' && Number.isFinite(item.cost) ? String(item.cost) : ''
  );
  const [costPaid, setCostPaid] = useState(item?.costPaid || false);
  const [closedDays, setClosedDays] = useState<number[]>(item?.closedDays || []);
  const [openTime, setOpenTime] = useState<string>(item?.openTime || '');
  const [closeTime, setCloseTime] = useState<string>(item?.closeTime || '');
  const [memoryPhotos, setMemoryPhotos] = useState<string[]>(item?.memoryPhotos || []);
  const [googlePhotosUrl, setGooglePhotosUrl] = useState<string>(item?.googlePhotosUrl || '');
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSavingItem, setIsSavingItem] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  // Clean inline disclosures (only 3 total instead of 7 accordions)
  const [dayExpanded, setDayExpanded] = useState(false);
  const [timeExpanded, setTimeExpanded] = useState(false);
  const [showMoreOptions, setShowMoreOptions] = useState<boolean>(() =>
    Boolean(
      item?.transportNote ||
        item?.bookingCode ||
        (typeof item?.cost === 'number' && item.cost > 0) ||
        (item?.closedDays && item.closedDays.length > 0) ||
        item?.openTime ||
        item?.closeTime ||
        (item?.memoryPhotos && item.memoryPhotos.length > 0) ||
        item?.googlePhotosUrl
    )
  );
  const [hoursExpanded, setHoursExpanded] = useState<boolean>(() =>
    Boolean((item?.closedDays && item.closedDays.length > 0) || item?.openTime || item?.closeTime)
  );

  // Unified Place Search & Google Maps Resolver state
  const [searchResults, setSearchResults] = useState<PlaceSearchResult[]>([]);
  const [searchStatus, setSearchStatus] = useState<'idle' | 'loading' | PlaceSearchStatus>('idle');
  const [lastSearchedQuery, setLastSearchedQuery] = useState('');
  const [mapsLinkFeedback, setMapsLinkFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [isResolvingReverse, setIsResolvingReverse] = useState(false);

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchSeqRef = useRef(0);
  const lastPickedPlaceNameRef = useRef<string>(item?.locationName || '');
  const suppressAutoSearchRef = useRef<boolean>(
    Boolean(item?.id || item?.address || isValidCoordinate(initialLat, initialLng))
  );
  const initialPhotosRef = useRef<string[]>(
    preservedInitialPhotos ?? item?.memoryPhotos ?? []
  );
  const memoryPhotosRef = useRef<string[]>(memoryPhotos);
  const pendingPhotoFilesRef = useRef<globalThis.Map<string, { file: File; dataUrl: string }>>(
    new globalThis.Map()
  );
  const submittingRef = useRef(false);
  const didSaveRef = useRef(false);
  const isPickingMapRef = useRef(false);

  useEffect(() => {
    memoryPhotosRef.current = memoryPhotos;
  }, [memoryPhotos]);

  useEffect(() => {
    return () => {
      searchAbortRef.current?.abort();
    };
  }, []);

  // Compute coordinates cleanly
  const parsedLat = useMemo(() => {
    const trimmed = latText.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= -90 && n <= 90 ? n : undefined;
  }, [latText]);

  const parsedLng = useMemo(() => {
    const trimmed = lngText.trim();
    if (!trimmed) return undefined;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= -180 && n <= 180 ? n : undefined;
  }, [lngText]);

  const hasValidCoords = isValidCoordinate(parsedLat, parsedLng);
  const parsedCostNum = useMemo(() => {
    const t = cost.trim();
    if (!t) return undefined;
    const n = Number(t);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  }, [cost]);
  const hasPositiveCost = typeof parsedCostNum === 'number' && parsedCostNum > 0;

  // Apply coordinates returning from Map Pick Mode + reverse geocode when blank or pin moved
  useEffect(() => {
    if (!pickedCoords || !isValidCoordinate(pickedCoords.lat, pickedCoords.lng)) return;
    const latStr = String(Number(pickedCoords.lat.toFixed(6)));
    const lngStr = String(Number(pickedCoords.lng.toFixed(6)));
    setLatText(latStr);
    setLngText(lngStr);
    suppressAutoSearchRef.current = true;
    setSearchResults([]);
    setSearchStatus('idle');

    const pinMovedFromDraft =
      typeof item?.lat !== 'number' ||
      typeof item?.lng !== 'number' ||
      Math.abs(pickedCoords.lat - item.lat) > 0.0001 ||
      Math.abs(pickedCoords.lng - item.lng) > 0.0001;

    if ((!address.trim() && !locationName.trim()) || pinMovedFromDraft) {
      const controller = new AbortController();
      setIsResolvingReverse(true);
      reverseGeocodeOSM(pickedCoords.lat, pickedCoords.lng, controller.signal)
        .then((geo) => {
          if (!geo) return;
          if (geo.name) {
            setLocationName((prev) => (pinMovedFromDraft || !prev ? geo.name || '' : prev));
            setTitle((prev) => (prev.trim() ? prev : geo.name || ''));
          }
          if (geo.address) {
            setAddress((prev) => (pinMovedFromDraft || !prev ? geo.address || '' : prev));
          }
        })
        .catch(() => {})
        .finally(() => {
          setIsResolvingReverse(false);
        });
      return () => controller.abort();
    }
  }, [pickedCoords]);

  const runGoogleMapsResolve = useCallback(async (rawInput: string): Promise<boolean> => {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) return false;

    searchAbortRef.current?.abort();
    const seq = ++searchSeqRef.current;
    setSearchStatus('loading');
    setSearchResults([]);
    setMapsLinkFeedback(null);

    try {
      const { place, error } = await resolveGoogleMapsLink(trimmed);
      if (seq !== searchSeqRef.current) return false;

      if (error || !place) {
        setSearchStatus('idle');
        setMapsLinkFeedback({
          type: 'err',
          text: error || (isZh ? '無法解析此連結，請貼上完整網址或直接搜尋地名' : 'Unable to parse link'),
        });
        return false;
      }

      suppressAutoSearchRef.current = true;
      if (place.name) {
        lastPickedPlaceNameRef.current = place.name;
        setLocationName(place.name);
        setTitle((prev) =>
          !prev.trim() || looksLikeGoogleMapsUrl(prev) || isRawCoordinateInput(prev)
            ? place.name!
            : prev
        );
      }
      if (place.address) {
        setAddress(place.address);
      }
      if (isValidCoordinate(place.lat, place.lng)) {
        setLatText(String(Number(place.lat!.toFixed(6))));
        setLngText(String(Number(place.lng!.toFixed(6))));
        // If user pasted raw "lat, lng" without a place name, gently resolve readable name & address
        if (!place.name && !place.address) {
          setIsResolvingReverse(true);
          reverseGeocodeOSM(place.lat!, place.lng!)
            .then((geo) => {
              if (seq !== searchSeqRef.current || !geo) return;
              if (geo.name) {
                lastPickedPlaceNameRef.current = geo.name;
                setLocationName((prev) => prev || geo.name || '');
                setTitle((prev) => (!prev.trim() || isRawCoordinateInput(prev) ? geo.name! : prev));
              }
              if (geo.address) {
                setAddress((prev) => prev || geo.address || '');
              }
            })
            .catch(() => {})
            .finally(() => {
              if (seq === searchSeqRef.current) setIsResolvingReverse(false);
            });
        }
      }
      setSearchStatus('idle');
      setMapsLinkFeedback({
        type: 'ok',
        text: place.name
          ? isValidCoordinate(place.lat, place.lng)
            ? isZh ? `已帶入「${place.name}」與座標` : `Loaded "${place.name}"`
            : isZh ? `已帶入「${place.name}」` : `Loaded "${place.name}"`
          : isZh ? '已帶入座標' : 'Coordinates loaded',
      });
      return true;
    } catch {
      if (seq === searchSeqRef.current) {
        setSearchStatus('idle');
      }
      return false;
    }
  }, [isZh]);

  const runPlaceSearch = useCallback(
    async (rawQuery: string) => {
      const q = rawQuery.trim();
      if (!q) {
        searchAbortRef.current?.abort();
        setSearchResults([]);
        setSearchStatus('idle');
        setLastSearchedQuery('');
        return;
      }

      if (looksLikeGoogleMapsUrl(q) || isRawCoordinateInput(q)) {
        await runGoogleMapsResolve(q);
        return;
      }

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;
      const seq = ++searchSeqRef.current;

      setSearchStatus('loading');
      setLastSearchedQuery(q);
      setMapsLinkFeedback(null);

      const { results, status, aborted } = await searchPlacesWithStatus(q, {
        signal: controller.signal,
        biasCoords: searchBiasCoords,
        destinationHint: tripDestination,
        limit: 6,
      });

      if (aborted || seq !== searchSeqRef.current) return;

      setSearchResults(results);
      setSearchStatus(status);
    },
    [runGoogleMapsResolve, searchBiasCoords, tripDestination]
  );

  // Trigger initial search if opened from Timeline search shortcut ("+ 新增「xxx」")
  const initialQueryTriggeredRef = useRef(false);
  useEffect(() => {
    if (initialSearchQuery && initialSearchQuery.trim().length >= 2 && !initialQueryTriggeredRef.current) {
      initialQueryTriggeredRef.current = true;
      void runPlaceSearch(initialSearchQuery);
    }
  }, [initialSearchQuery, runPlaceSearch]);

  // Debounced live search as user types a new spot name (stops automatically once user locks a place)
  useEffect(() => {
    if (suppressAutoSearchRef.current) return;
    const trimmed = title.trim();
    if (trimmed.length < 2) {
      searchAbortRef.current?.abort();
      setSearchResults([]);
      setSearchStatus('idle');
      return;
    }
    if (looksLikeGoogleMapsUrl(trimmed) || isRawCoordinateInput(trimmed)) {
      return;
    }
    const timer = window.setTimeout(() => {
      void runPlaceSearch(trimmed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [title, runPlaceSearch]);

  const handleSelectSearchResult = (res: PlaceSearchResult) => {
    suppressAutoSearchRef.current = true;
    const currentTrimmed = title.trim();
    const shouldReplaceTitle =
      !currentTrimmed ||
      currentTrimmed === lastSearchedQuery ||
      currentTrimmed === lastPickedPlaceNameRef.current ||
      looksLikeGoogleMapsUrl(currentTrimmed) ||
      isRawCoordinateInput(currentTrimmed);

    if (shouldReplaceTitle) {
      setTitle(res.name);
    }
    lastPickedPlaceNameRef.current = res.name;
    setLocationName(res.name);
    setAddress(res.address);
    setLatText(String(Number(res.lat.toFixed(6))));
    setLngText(String(Number(res.lng.toFixed(6))));
    setSearchResults([]);
    setSearchStatus('idle');
    setMapsLinkFeedback(null);
  };

  const handleClearLocation = () => {
    setLocationName('');
    setAddress('');
    setLatText('');
    setLngText('');
    setMapsLinkFeedback(null);
    suppressAutoSearchRef.current = false;
  };

  const handleClose = () => {
    if (submittingRef.current) return;
    searchAbortRef.current?.abort();
    pendingPhotoFilesRef.current.clear();
    if (!didSaveRef.current && !isPickingMapRef.current) {
      memoryPhotosRef.current.forEach((ref) => {
        if (isMediaRef(ref) && !initialPhotosRef.current.includes(ref)) {
          const mid = extractMediaId(ref);
          if (mid) idbDeleteMedia(mid).catch(() => {});
        }
      });
    }
    onClose();
  };

  const canPickOnMap = Boolean(onStartMapPick && availableDays && availableDays.length > 0);

  const handleTriggerMapPick = () => {
    if (!onStartMapPick || !canPickOnMap) return;
    searchAbortRef.current?.abort();
    isPickingMapRef.current = true;
    const draft: ItemEditDraft = {
      id: item?.id,
      targetDayNumber: selectedDayNumber,
      title,
      category,
      startTime,
      endTime: showEndTimeInput && endTime ? endTime : undefined,
      locationName: locationName || undefined,
      address: address || undefined,
      lat: parsedLat,
      lng: parsedLng,
      transportNote: transportNote || undefined,
      notes: notes || undefined,
      bookingCode: bookingCode || undefined,
      cost: parsedCostNum,
      costPaid: hasPositiveCost ? costPaid : false,
      memoryPhotos: memoryPhotos.length > 0 ? memoryPhotos : undefined,
      googlePhotosUrl: googlePhotosUrl || undefined,
      closedDays: closedDays.length > 0 ? closedDays : undefined,
      openTime: openTime.trim() || undefined,
      closeTime: closeTime.trim() || undefined,
      completed: item?.completed,
    };
    onStartMapPick(draft, initialPhotosRef.current);
  };

  const handlePhotoFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !canEdit) return;
    setIsUploadingPhoto(true);
    setPhotoError(null);
    try {
      const remainingSlots = Math.max(0, 3 - memoryPhotos.length);
      if (remainingSlots <= 0) return;

      const compressedRefs: string[] = [];
      const countToProcess = Math.min(files.length, remainingSlots);
      for (let i = 0; i < countToProcess; i++) {
        const rawFile = files[i];
        const url = await compressImageFile(rawFile);
        // Keep strictly local during modal editing so Cancel never leaves orphan external CDN files
        const localRef = await storeImageAsMediaRef(tripId || 'local', url, { allowExternalHost: false });
        pendingPhotoFilesRef.current.set(localRef, { file: rawFile, dataUrl: url });
        compressedRefs.push(localRef);
      }
      setMemoryPhotos((prev) => [...prev, ...compressedRefs].slice(0, 3));
    } catch (err) {
      console.error('Failed to compress photo:', err);
      setPhotoError(err instanceof Error ? err.message : (isZh ? '照片處理失敗，請更換檔案重試' : 'Photo upload failed'));
    } finally {
      setIsUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleRemovePhoto = (idx: number) => {
    if (!canEdit) return;
    const removed = memoryPhotos[idx];
    if (removed) {
      pendingPhotoFilesRef.current.delete(removed);
      if (isMediaRef(removed) && !initialPhotosRef.current.includes(removed)) {
        const mid = extractMediaId(removed);
        if (mid) idbDeleteMedia(mid).catch(() => {});
      }
    }
    setMemoryPhotos((prev) => prev.filter((_, i) => i !== idx));
  };

  const adjustStartTime = (minutesToAdd: number) => {
    const [hStr, mStr] = (startTime || '09:00').split(':');
    const parsedH = parseInt(hStr, 10);
    const parsedM = parseInt(mStr, 10);
    const baseH = Number.isNaN(parsedH) ? 9 : parsedH;
    const baseM = Number.isNaN(parsedM) ? 0 : parsedM;
    let total = baseH * 60 + baseM + minutesToAdd;
    total = ((total % (24 * 60)) + 24 * 60) % (24 * 60);
    const h = Math.floor(total / 60);
    const m = total % 60;
    setStartTime(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`);
  };

  const appendTransitChip = (chip: string) => {
    setTransportNote((prev) => (prev ? `${prev} · ${chip}` : chip));
  };

  const activeDayObj = useMemo(
    () =>
      selectedDayNumber > 0
        ? availableDays?.find((d) => d.dayNumber === selectedDayNumber)
        : undefined,
    [availableDays, selectedDayNumber]
  );

  const effectiveDayDate = isWishlist
    ? undefined
    : activeDayObj?.date || (selectedDayNumber === dayNumber ? dayDate : undefined);

  const othersInDay = useMemo(() => {
    if (isWishlist) return [];
    const pool = activeDayObj
      ? activeDayObj.items
      : selectedDayNumber === dayNumber
        ? existingDayItems
        : [];
    return pool.filter((it) => it.id !== item?.id);
  }, [isWishlist, activeDayObj, selectedDayNumber, dayNumber, existingDayItems, item?.id]);

  const handleSelectTargetDay = (nextDayNum: number) => {
    const prevDayNum = selectedDayNumber;
    setSelectedDayNumber(nextDayNum);
    setDayExpanded(false);
    if (nextDayNum === 0) {
      setStartTime('');
      setEndTime('');
      setShowEndTimeInput(false);
      return;
    }
    if (nextDayNum !== prevDayNum) {
      const targetDay = availableDays?.find((d) => d.dayNumber === nextDayNum);
      if (targetDay) {
        const targetOthers = targetDay.items.filter((it) => it.id !== item?.id);
        const { startTime: smartStart, endTime: smartEnd } = computeSmartTargetTimes(
          {
            id: item?.id || 'draft',
            title: title || '',
            category,
            startTime,
            endTime: showEndTimeInput ? endTime : undefined,
          },
          targetOthers,
          { forceAppend: false }
        );
        setStartTime(smartStart);
        if (smartEnd) {
          setEndTime(smartEnd);
          setShowEndTimeInput(true);
        }
      }
    }
  };

  const insertionPreview = useMemo(
    () => findInsertionPosition(othersInDay, startTime),
    [othersInDay, startTime]
  );

  const timeWarnings = useMemo(() => {
    if (isWishlist) return [];
    return checkItemTimeOverlap(
      {
        id: item?.id,
        title: title || (isZh ? '此行程' : 'Spot'),
        startTime,
        endTime: showEndTimeInput ? endTime : undefined,
      },
      othersInDay,
      lang
    );
  }, [isWishlist, item?.id, title, startTime, endTime, showEndTimeInput, othersInDay, lang, isZh]);

  const scheduleGuardWarnings = useMemo(() => {
    if (isWishlist || !effectiveDayDate) return [];
    return checkSpotScheduleGuard(
      {
        id: item?.id || 'draft',
        title: title || (isZh ? '此景點' : 'Spot'),
        category,
        startTime,
        endTime: showEndTimeInput ? endTime : undefined,
        notes,
        closedDays,
        openTime,
        closeTime,
      },
      effectiveDayDate,
      lang
    );
  }, [
    isWishlist,
    effectiveDayDate,
    item?.id,
    title,
    category,
    startTime,
    endTime,
    showEndTimeInput,
    notes,
    closedDays,
    openTime,
    closeTime,
    lang,
    isZh,
  ]);

  const toggleClosedDay = (dayIdx: number) => {
    setClosedDays((prev) =>
      prev.includes(dayIdx)
        ? prev.filter((d) => d !== dayIdx)
        : [...prev, dayIdx].sort((a, b) => a - b)
    );
  };

  const hoursSummaryLabel = useMemo(() => {
    const summary = formatHoursSummary(
      {
        id: 'preview',
        title: '',
        category,
        startTime: '',
        closedDays,
        openTime,
        closeTime,
      },
      lang
    );
    return summary || (isZh ? '選填' : 'Optional');
  }, [category, closedDays, openTime, closeTime, lang, isZh]);

  const moreSummary = useMemo(() => {
    const parts: string[] = [];
    if (transportNote.trim()) parts.push(transportNote.trim());
    if (bookingCode.trim()) parts.push(`#${bookingCode.trim()}`);
    if (hasPositiveCost) parts.push(`${currency} ${parsedCostNum!.toLocaleString()}`);
    if (closedDays.length > 0 || openTime || closeTime) parts.push(hoursSummaryLabel);
    if (memoryPhotos.length > 0) parts.push(isZh ? `${memoryPhotos.length} 張相片` : `${memoryPhotos.length} photos`);
    if (parts.length > 0) return parts.join(' · ');
    return isZh ? '地址、交通、預約、費用、營業時間、相片' : 'Address, transit, booking, cost, hours, photos';
  }, [
    transportNote,
    bookingCode,
    hasPositiveCost,
    currency,
    parsedCostNum,
    closedDays.length,
    openTime,
    closeTime,
    hoursSummaryLabel,
    memoryPhotos.length,
    isZh,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !title.trim() || submittingRef.current) return;
    submittingRef.current = true;
    setIsSavingItem(true);

    try {
      const finalLat = hasValidCoords ? parsedLat : undefined;
      const finalLng = hasValidCoords ? parsedLng : undefined;

      // Upload deferred photos (to external CDN / original Blob store) ONLY upon confirm Save
      let finalizedPhotos = memoryPhotos;
      if (pendingPhotoFilesRef.current.size > 0 && memoryPhotos.length > 0) {
        const resolvedList: string[] = [];
        for (const ref of memoryPhotos) {
          const pending = pendingPhotoFilesRef.current.get(ref);
          if (!pending) {
            resolvedList.push(ref);
            continue;
          }
          try {
            const finalRef = await storePhotoWithOriginal(
              tripId || 'local',
              pending.file,
              pending.dataUrl
            );
            resolvedList.push(finalRef);
            if (finalRef !== ref && isMediaRef(ref)) {
              const oldMid = extractMediaId(ref);
              if (oldMid) idbDeleteMedia(oldMid).catch(() => {});
            }
          } catch {
            resolvedList.push(ref);
          }
        }
        finalizedPhotos = resolvedList;
        pendingPhotoFilesRef.current.clear();
      }

      didSaveRef.current = true;
      onSave(
        {
          title: title.trim(),
          category,
          startTime: startTime.trim(),
          endTime: startTime.trim() && showEndTimeInput && endTime ? endTime : undefined,
          locationName: locationName.trim() || undefined,
          address: address.trim() || undefined,
          lat: finalLat,
          lng: finalLng,
          transportNote: transportNote.trim() || undefined,
          notes: notes.trim() || undefined,
          bookingCode: bookingCode.trim() || undefined,
          cost: hasPositiveCost ? parsedCostNum : undefined,
          costPaid: hasPositiveCost ? costPaid : false,
          memoryPhotos: finalizedPhotos.length > 0 ? finalizedPhotos : undefined,
          googlePhotosUrl: sanitizeExternalUrl(googlePhotosUrl) || undefined,
          closedDays: closedDays.length > 0 ? closedDays : undefined,
          openTime: openTime.trim() || undefined,
          closeTime: closeTime.trim() || undefined,
          completed: selectedDayNumber !== dayNumber ? false : (item?.completed || false),
        },
        item?.id,
        selectedDayNumber
      );
    } finally {
      submittingRef.current = false;
      setIsSavingItem(false);
    }
  };

  const hasLocationInfo = Boolean(locationName.trim() || address.trim() || hasValidCoords);
  const googleMapsExternalUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    tripDestination && lastSearchedQuery && !lastSearchedQuery.includes(tripDestination)
      ? `${tripDestination} ${lastSearchedQuery}`
      : lastSearchedQuery || title.trim()
  )}`;

  return (
    <IosModalSheet
      onClose={handleClose}
      maxWidthClass="sm:max-w-lg"
      variant="surface"
      ariaLabel={
        isWishlist
          ? isExistingPersistedItem ? (isZh ? '編輯口袋景點' : 'Edit Saved Place') : (isZh ? '新增口袋景點' : 'Add Saved Place')
          : isExistingPersistedItem ? (isZh ? '編輯景點' : 'Edit Spot') : (isZh ? `新增 Day ${selectedDayNumber} 景點` : `Add to Day ${selectedDayNumber}`)
      }
    >
      <IosNavBar
        title={
          isWishlist
            ? isExistingPersistedItem ? (isZh ? '編輯口袋景點' : 'Edit Saved') : (isZh ? '新增口袋景點' : 'Add Saved')
            : isExistingPersistedItem ? (isZh ? '編輯景點' : 'Edit Spot') : (isZh ? '新增景點' : 'Add Spot')
        }
        subtitle={
          !isWishlist && !isExistingPersistedItem
            ? isZh
              ? `Day ${selectedDayNumber} · 第 ${insertionPreview.targetIndex + 1} 站`
              : `Day ${selectedDayNumber} · Stop #${insertionPreview.targetIndex + 1}`
            : undefined
        }
        leftLabel={isZh ? '取消' : 'Cancel'}
        onLeftClick={handleClose}
        rightLabel={isSavingItem ? (isZh ? '儲存中...' : 'Saving...') : isExistingPersistedItem ? (isZh ? '儲存' : 'Save') : (isZh ? '加入' : 'Add')}
        rightType="submit"
        rightFormId="item-edit-form"
        rightDisabled={!canEdit || !title.trim() || isUploadingPhoto || isSavingItem}
      />

      <form
        id="item-edit-form"
        onSubmit={handleSubmit}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y divide-y divide-zinc-200/80 dark:divide-zinc-800 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]"
      >
        {/* 1. Unified Spot Name + Live Place Search + Google Maps Link */}
        <div className="px-4 sm:px-5 py-3.5 space-y-2.5">
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0 flex items-center gap-2">
              <input
                ref={titleInputRef}
                type="text"
                required
                autoFocus={!isExistingPersistedItem && !item?.title}
                value={title}
                onChange={(e) => {
                  const val = e.target.value;
                  setTitle(val);
                  if (!val.trim()) {
                    suppressAutoSearchRef.current = false;
                    setSearchResults([]);
                    setSearchStatus('idle');
                    setMapsLinkFeedback(null);
                  } else if (suppressAutoSearchRef.current && val.trim() !== lastPickedPlaceNameRef.current) {
                    // If user edits title after picking, allow searching manually without hijacking their text
                    setMapsLinkFeedback(null);
                  }
                }}
                onPaste={(e) => {
                  const pasted = e.clipboardData?.getData('text') || '';
                  if (looksLikeGoogleMapsUrl(pasted) || isRawCoordinateInput(pasted)) {
                    e.preventDefault();
                    void runGoogleMapsResolve(pasted);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && title.trim()) {
                    // Only intercept Enter to search when user hasn't picked a location yet and results aren't open
                    if (!hasLocationInfo && searchResults.length === 0 && searchStatus !== 'empty') {
                      e.preventDefault();
                      void runPlaceSearch(title);
                    }
                  }
                }}
                placeholder={isZh ? '景點名稱或貼上地圖連結' : 'Place name or Maps link'}
                className="min-w-0 flex-1 bg-transparent text-[17px] sm:text-base font-semibold text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-zinc-500 outline-none"
              />
              {title && (
                <button
                  type="button"
                  onClick={() => {
                    setTitle('');
                    suppressAutoSearchRef.current = false;
                    setSearchResults([]);
                    setSearchStatus('idle');
                    setMapsLinkFeedback(null);
                    titleInputRef.current?.focus();
                  }}
                  aria-label={isZh ? '清除' : 'Clear'}
                  className="p-1 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                suppressAutoSearchRef.current = false;
                void runPlaceSearch(title);
              }}
              disabled={!title.trim() || searchStatus === 'loading'}
              title={isZh ? '搜尋地點與座標' : 'Search place'}
              className="min-h-[34px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-45 disabled:cursor-not-allowed text-zinc-700 dark:text-zinc-200 text-xs font-medium inline-flex items-center gap-1 shrink-0 transition cursor-pointer"
            >
              {searchStatus === 'loading' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Search className="w-3.5 h-3.5" />
              )}
              <span>{isZh ? '搜尋' : 'Search'}</span>
            </button>

            {canPickOnMap && (
              <button
                type="button"
                onClick={handleTriggerMapPick}
                title={isZh ? '在地圖上選點' : 'Pick on map'}
                className="min-h-[34px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-medium inline-flex items-center gap-1 shrink-0 transition cursor-pointer"
              >
                <Map className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">{isZh ? '選點' : 'Pin'}</span>
              </button>
            )}
          </div>

          {/* Selected Location Pill */}
          {(hasLocationInfo || isResolvingReverse) && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-zinc-100/80 dark:bg-zinc-900 text-xs">
              <div className="flex items-center gap-1.5 min-w-0 text-zinc-700 dark:text-zinc-300">
                {isResolvingReverse ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-400 shrink-0" />
                ) : (
                  <MapPin className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                )}
                <span className="truncate">
                  {address.trim() ||
                    locationName.trim() ||
                    (hasValidCoords
                      ? `${parsedLat!.toFixed(5)}, ${parsedLng!.toFixed(5)}`
                      : isZh
                        ? '正在讀取地址...'
                        : 'Resolving address...')}
                </span>
              </div>
              <button
                type="button"
                onClick={handleClearLocation}
                className="text-[11px] text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 shrink-0 cursor-pointer px-1"
                aria-label={isZh ? '清除地點' : 'Clear location'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Google Maps Paste Feedback */}
          {mapsLinkFeedback && (
            <div
              className={`px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5 ${
                mapsLinkFeedback.type === 'ok'
                  ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200'
                  : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
              }`}
            >
              {mapsLinkFeedback.type === 'ok' ? (
                <Check className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{mapsLinkFeedback.text}</span>
            </div>
          )}

          {/* Inline Place Search Results */}
          {searchResults.length > 0 && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#111113] divide-y divide-zinc-100 dark:divide-zinc-800/80 max-h-52 overflow-y-auto">
              {searchResults.map((res, idx) => (
                <button
                  key={`${res.lat}-${res.lng}-${idx}`}
                  type="button"
                  onClick={() => handleSelectSearchResult(res)}
                  className="w-full px-3 py-2.5 text-left hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition flex items-start justify-between gap-2.5 cursor-pointer"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                      {res.name}
                    </div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                      {res.address}
                    </div>
                  </div>
                  {typeof res.distanceKm === 'number' && res.distanceKm < 500 && (
                    <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0 pt-0.5">
                      {formatDistance(res.distanceKm, lang)}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}

          {/* Honest Empty / Offline / Error Search Feedback */}
          {(searchStatus === 'empty' || searchStatus === 'offline' || searchStatus === 'error') &&
            searchResults.length === 0 && (
              <div className="px-3 py-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 text-xs text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center justify-between gap-2">
                <span>
                  {searchStatus === 'offline'
                    ? isZh ? '離線狀態，可直接儲存名稱' : 'Offline — save name without coords'
                    : searchStatus === 'error'
                      ? isZh ? '地點搜尋暫時無回應' : 'Place search unavailable'
                      : isZh
                        ? `找不到「${lastSearchedQuery}」`
                        : `No results for "${lastSearchedQuery}"`}
                </span>
                <div className="flex items-center gap-2.5">
                  <a
                    href={googleMapsExternalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-zinc-800 dark:text-zinc-200 font-medium hover:underline inline-flex items-center gap-1"
                  >
                    <span>{isZh ? 'Google 地圖' : 'Google Maps'}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  {canPickOnMap && (
                    <button
                      type="button"
                      onClick={handleTriggerMapPick}
                      className="text-zinc-800 dark:text-zinc-200 font-medium hover:underline cursor-pointer"
                    >
                      {isZh ? '地圖選點' : 'Pick on map'}
                    </button>
                  )}
                </div>
              </div>
            )}
        </div>

        {/* 2. Single-Tap Monochrome Category Strip */}
        <div className="px-4 sm:px-5 py-2.5">
          <div className="relative">
            <div className="flex items-center gap-1.5 overflow-x-auto pr-7 scrollbar-none">
              {CATEGORIES.map((cat) => {
                const active = category === cat.type;
                return (
                  <button
                    key={cat.type}
                    type="button"
                    onClick={() => setCategory(cat.type)}
                    className={`min-h-[32px] px-3 rounded-lg text-xs shrink-0 transition cursor-pointer ${
                      active
                        ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                        : 'bg-zinc-100/80 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-zinc-100 font-medium'
                    }`}
                  >
                    {isZh ? cat.labelZh : cat.labelEn}
                  </button>
                );
              })}
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute right-0 top-0 bottom-0 w-7 bg-gradient-to-l from-white dark:from-[#161618] to-transparent"
            />
          </div>
        </div>

        {/* 3. Date Row */}
        {availableDays && availableDays.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setDayExpanded((v) => !v)}
              className="w-full min-h-[46px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition text-left cursor-pointer"
            >
              <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {isZh ? '日期' : 'Day'}
              </span>
              <span className="flex-1 min-w-0 text-right text-xs sm:text-sm font-medium font-mono tabular-nums text-zinc-900 dark:text-zinc-100 truncate">
                {isWishlist
                  ? isZh ? '口袋名單' : 'Saved Places'
                  : `Day ${selectedDayNumber}${
                      effectiveDayDate
                        ? ` · ${formatMonthDaySlash(effectiveDayDate)} (${getDayOfWeek(effectiveDayDate, lang)})`
                        : ''
                    }`}
              </span>
              <ChevronDown
                className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-150 ${
                  dayExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>

            {dayExpanded && (
              <div className="border-t border-zinc-200/70 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 divide-y divide-zinc-200/60 dark:divide-zinc-800/80 max-h-56 overflow-y-auto">
                {availableDays.map((d) => (
                  <IosCheckmarkRow
                    key={d.id}
                    label={`Day ${d.dayNumber} · ${formatMonthDaySlash(d.date)} (${getDayOfWeek(d.date, lang)})`}
                    subtitle={
                      d.theme ? `${d.theme} · ${d.items.length} 站` : `${d.items.length} 站`
                    }
                    selected={selectedDayNumber === d.dayNumber}
                    onSelect={() => handleSelectTargetDay(d.dayNumber)}
                  />
                ))}
                <IosCheckmarkRow
                  label={isZh ? '口袋名單' : 'Saved Places'}
                  subtitle={isZh ? '暫不排入日期' : 'Unscheduled'}
                  selected={selectedDayNumber === 0}
                  onSelect={() => handleSelectTargetDay(0)}
                />
              </div>
            )}
          </div>
        )}

        {/* 4. Time Row */}
        {!isWishlist && (
          <div>
            <button
              type="button"
              onClick={() => setTimeExpanded((v) => !v)}
              className="w-full min-h-[46px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition text-left cursor-pointer"
            >
              <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {isZh ? '時間' : 'Time'}
              </span>
              <div className="flex-1 min-w-0 text-right">
                <span className="text-xs sm:text-sm font-medium font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                  {startTime
                    ? `${startTime}${showEndTimeInput && endTime ? ` – ${endTime}` : ''}`
                    : isZh ? '未定' : 'Unset'}
                </span>
                {timeWarnings.length > 0 && (
                  <span className="block text-[11px] text-amber-600 dark:text-amber-400 truncate">
                    {timeWarnings[0]}
                  </span>
                )}
              </div>
              <ChevronDown
                className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-150 ${
                  timeExpanded ? 'rotate-180' : ''
                }`}
              />
            </button>

            {timeExpanded && (
              <div className="px-4 sm:px-5 py-3 border-t border-zinc-200/70 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-2.5">
                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                      {isZh ? '開始' : 'Start'}
                    </label>
                    <input
                      type="time"
                      value={startTime}
                      onChange={(e) => setStartTime(e.target.value)}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-mono tabular-nums font-medium text-[16px] sm:text-xs outline-none focus:border-zinc-500"
                    />
                  </div>

                  {showEndTimeInput ? (
                    <div className="flex-1">
                      <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                        {isZh ? '結束' : 'End'}
                      </label>
                      <div className="flex items-center gap-1">
                        <input
                          type="time"
                          value={endTime}
                          onChange={(e) => setEndTime(e.target.value)}
                          className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-mono tabular-nums font-medium text-[16px] sm:text-xs outline-none focus:border-zinc-500"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            setEndTime('');
                            setShowEndTimeInput(false);
                          }}
                          className="min-w-[34px] min-h-[34px] flex items-center justify-center text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                          aria-label={isZh ? '移除結束時間' : 'Clear end time'}
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowEndTimeInput(true)}
                      className="min-h-[40px] px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-zinc-400 text-zinc-600 dark:text-zinc-300 text-xs font-medium transition cursor-pointer shrink-0"
                    >
                      + {isZh ? '結束時間' : 'End'}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none text-[11px]">
                  {[
                    { label: '+30分', onClick: () => adjustStartTime(30) },
                    { label: '+1小時', onClick: () => adjustStartTime(60) },
                    { label: '09:00', onClick: () => setStartTime('09:00') },
                    { label: '12:00', onClick: () => setStartTime('12:00') },
                    { label: '15:00', onClick: () => setStartTime('15:00') },
                    { label: '18:00', onClick: () => setStartTime('18:00') },
                    {
                      label: isZh ? '未定' : 'Unset',
                      onClick: () => {
                        setStartTime('');
                        setEndTime('');
                        setShowEndTimeInput(false);
                      },
                    },
                  ].map((btn) => (
                    <button
                      key={btn.label}
                      type="button"
                      onClick={btn.onClick}
                      className="min-h-[30px] px-2.5 rounded-md bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 text-zinc-700 dark:text-zinc-200 font-mono tabular-nums font-medium shrink-0 cursor-pointer"
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>

                {timeWarnings.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-[11px] space-y-1">
                    {timeWarnings.map((warn, idx) => (
                      <div key={idx} className="flex items-start gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                        <span className="font-mono tabular-nums">{warn}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 5. Notes Row (always visible above the fold) */}
        <div className="px-4 sm:px-5 py-2.5 flex items-start gap-3">
          <span className="w-16 shrink-0 pt-1 text-xs font-medium text-zinc-500 dark:text-zinc-400">
            {isZh ? '備註' : 'Notes'}
          </span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder={isZh ? '備註（選填）' : 'Notes (optional)'}
            aria-label={isZh ? '備註' : 'Notes'}
            className="flex-1 min-w-0 py-0.5 bg-transparent text-[16px] sm:text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-hidden resize-none leading-snug"
          />
        </div>

        {/* 6. Single Clean "More" Section for Secondary Fields */}
        <div>
          <button
            type="button"
            onClick={() => setShowMoreOptions((v) => !v)}
            className="w-full min-h-[46px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-50 dark:hover:bg-zinc-900/50 transition text-left cursor-pointer"
          >
            <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              {isZh ? '更多' : 'More'}
            </span>
            <span className="flex-1 min-w-0 text-right text-xs text-zinc-400 dark:text-zinc-500 truncate">
              {moreSummary}
            </span>
            <ChevronDown
              className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-150 ${
                showMoreOptions ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showMoreOptions && (
            <div className="border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/45 dark:bg-zinc-900/25 divide-y divide-zinc-200/75 dark:divide-zinc-800/80">
              {/* Location details & raw coords */}
              <div className="px-4 sm:px-5 py-3 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {isZh ? '地標' : 'Place'}
                  </span>
                  <input
                    type="text"
                    value={locationName}
                    onChange={(e) => setLocationName(e.target.value)}
                    placeholder={isZh ? '地標名稱（選填）' : 'Landmark name'}
                    className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none"
                  />
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {isZh ? '地址' : 'Address'}
                  </span>
                  <input
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder={isZh ? '詳細地址（選填）' : 'Street address'}
                    className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none"
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] pt-0.5">
                  <span className="font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                    {hasValidCoords
                      ? `${parsedLat!.toFixed(5)}, ${parsedLng!.toFixed(5)}`
                      : isZh ? '未設定座標' : 'No coordinates'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowRawCoords((v) => !v)}
                    className="text-zinc-700 dark:text-zinc-300 font-medium hover:underline cursor-pointer"
                  >
                    {showRawCoords ? (isZh ? '收合座標' : 'Hide coords') : (isZh ? '輸入經緯度' : 'Edit coords')}
                  </button>
                </div>
                {showRawCoords && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={latText}
                      onChange={(e) => setLatText(e.target.value)}
                      placeholder={isZh ? '緯度 (-90 ~ 90)' : 'Lat'}
                      className="w-full min-h-[38px] px-2.5 bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-700 font-mono text-[16px] sm:text-xs outline-none focus:border-zinc-500"
                    />
                    <input
                      type="text"
                      inputMode="decimal"
                      value={lngText}
                      onChange={(e) => setLngText(e.target.value)}
                      placeholder={isZh ? '經度 (-180 ~ 180)' : 'Lng'}
                      className="w-full min-h-[38px] px-2.5 bg-white dark:bg-zinc-900 rounded-lg border border-zinc-200 dark:border-zinc-700 font-mono text-[16px] sm:text-xs outline-none focus:border-zinc-500"
                    />
                  </div>
                )}
              </div>

              {/* Transit Note */}
              <div className="px-4 sm:px-5 py-3 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {isZh ? '交通' : 'Transit'}
                  </span>
                  <input
                    type="text"
                    value={transportNote}
                    onChange={(e) => setTransportNote(e.target.value)}
                    placeholder={isZh ? '例如：7 號出口步行 3 分鐘' : 'e.g., Exit 7, 3 min walk'}
                    className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none"
                  />
                </div>
                <div className="flex items-center gap-1.5 flex-wrap pl-0 sm:pl-[76px]">
                  {TRANSIT_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => appendTransitChip(chip)}
                      className="min-h-[26px] px-2 rounded-md bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer"
                    >
                      +{chip}
                    </button>
                  ))}
                </div>
              </div>

              {/* Booking Code */}
              <div className="px-4 sm:px-5 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  {isZh ? '預約碼' : 'Booking'}
                </span>
                <input
                  type="text"
                  value={bookingCode}
                  onChange={(e) => setBookingCode(e.target.value)}
                  placeholder={isZh ? '選填' : 'Optional'}
                  className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-xs font-mono text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none"
                />
              </div>

              {/* Estimated Cost (+ conditional Paid toggle ONLY when cost > 0) */}
              <div className="px-4 sm:px-5 py-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-3 min-h-[30px]">
                  <span className="w-24 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {isZh ? `預估花費 (${currency})` : `Cost (${currency})`}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={cost}
                    onChange={(e) => setCost(e.target.value)}
                    placeholder="0"
                    className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-xs font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none"
                  />
                </div>
                {hasPositiveCost && (
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                      {isZh ? '已付款' : 'Paid'}
                    </span>
                    <IosToggleSwitch
                      checked={costPaid}
                      onChange={setCostPaid}
                      ariaLabel={isZh ? '已付款' : 'Paid'}
                    />
                  </div>
                )}
              </div>

              {/* Opening Hours & Closed Days */}
              <div>
                <button
                  type="button"
                  onClick={() => setHoursExpanded((v) => !v)}
                  className="w-full min-h-[46px] px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3 hover:bg-zinc-100/60 dark:hover:bg-zinc-800/40 transition text-left cursor-pointer"
                >
                  <span className="w-20 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {isZh ? '營業時間' : 'Hours'}
                  </span>
                  <span className="flex-1 min-w-0 text-right text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-300 truncate">
                    {hoursSummaryLabel}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-zinc-400 shrink-0 transition-transform duration-150 ${
                      hoursExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {hoursExpanded && (
                  <div className="px-4 sm:px-5 pb-3.5 pt-1 space-y-3">
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          {isZh ? '公休日' : 'Closed days'}
                        </label>
                        {closedDays.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setClosedDays([])}
                            className="text-[11px] text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
                          >
                            {isZh ? '清除' : 'Clear'}
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-7 gap-1">
                        {WEEKDAY_LABELS_ZH.map((label, dayIdx) => {
                          const active = closedDays.includes(dayIdx);
                          return (
                            <button
                              key={label}
                              type="button"
                              onClick={() => toggleClosedDay(dayIdx)}
                              className={`min-h-[32px] rounded-lg text-xs font-medium transition cursor-pointer ${
                                active
                                  ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                                  : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                          {isZh ? '開始營業' : 'Opens'}
                        </label>
                        <input
                          type="time"
                          value={openTime}
                          onChange={(e) => setOpenTime(e.target.value)}
                          className="w-full min-h-[38px] px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-mono tabular-nums text-[16px] sm:text-xs outline-none focus:border-zinc-500"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1">
                          {isZh ? '打烊時間' : 'Closes'}
                        </label>
                        <input
                          type="time"
                          value={closeTime}
                          onChange={(e) => setCloseTime(e.target.value)}
                          className="w-full min-h-[38px] px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-mono tabular-nums text-[16px] sm:text-xs outline-none focus:border-zinc-500"
                        />
                      </div>
                    </div>

                    {scheduleGuardWarnings.length > 0 && (
                      <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-[11px] space-y-1">
                        {scheduleGuardWarnings.map((w, idx) => (
                          <div key={idx} className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                            <span>{w.message}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Spot Photos + Google Photos Link */}
              <div className="px-4 sm:px-5 py-3 space-y-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {isZh ? '相片' : 'Photos'}
                  </span>
                  {canUploadImages({ canEdit }) && (
                    <>
                      <input
                        type="file"
                        ref={photoInputRef}
                        accept="image/*"
                        multiple
                        className="hidden"
                        onChange={handlePhotoFiles}
                      />
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        disabled={isUploadingPhoto || memoryPhotos.length >= 3}
                        className="min-h-[34px] px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-zinc-400 disabled:opacity-45 text-zinc-700 dark:text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ml-auto"
                      >
                        <Camera className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                        <span>
                          {isUploadingPhoto
                            ? isZh ? '處理中...' : 'Processing...'
                            : memoryPhotos.length >= 3
                              ? isZh ? '已滿 3 張' : 'Max 3'
                              : isZh ? `加入相片 (${memoryPhotos.length}/3)` : `Add (${memoryPhotos.length}/3)`}
                        </span>
                      </button>
                    </>
                  )}
                </div>

                {photoError && (
                  <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    {photoError}
                  </p>
                )}

                {memoryPhotos.length > 0 && (
                  <div className="grid grid-cols-3 gap-2">
                    {memoryPhotos.map((photo, idx) => (
                      <div
                        key={idx}
                        className="relative rounded-xl overflow-hidden border border-zinc-200 dark:border-zinc-700 aspect-square"
                      >
                        <MediaImage
                          src={photo}
                          tripId={tripId}
                          ownerId={ownerId}
                          collabId={collabId}
                          alt={`Photo ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(idx)}
                            className="absolute top-1 right-1 w-7 h-7 flex items-center justify-center bg-black/75 hover:bg-rose-600 text-white rounded-full transition cursor-pointer"
                            aria-label={isZh ? '移除相片' : 'Remove photo'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                    {isZh ? '相簿連結' : 'Album URL'}
                  </span>
                  <div className="flex-1 min-w-0 flex items-center justify-end gap-1.5">
                    <input
                      type="text"
                      inputMode="url"
                      value={googlePhotosUrl}
                      onChange={(e) => setGooglePhotosUrl(e.target.value)}
                      placeholder="https://photos.app.goo.gl/..."
                      className="min-w-0 flex-1 bg-transparent text-right text-[16px] sm:text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 outline-none"
                    />
                    {sanitizeExternalUrl(googlePhotosUrl) && (
                      <a
                        href={sanitizeExternalUrl(googlePhotosUrl)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-zinc-500 hover:text-zinc-900 dark:hover:text-white shrink-0"
                        aria-label={isZh ? '開啟連結' : 'Open link'}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </form>
    </IosModalSheet>
  );
};
