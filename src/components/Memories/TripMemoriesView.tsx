import React, { useState, useRef, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useBodyScrollLock } from '../../hooks/useBodyScrollLock';
import { useModalLayer, useHasActiveModalLayer } from '../../hooks/useModalHistory';
import { Trip, TripMemoryItem, ItineraryItem, MemoryItemKind, StampBlendMode, StampCategory } from '../../types/itinerary';
import { formatDateSlash, formatMonthDaySlash, getDayOfWeek } from '../../utils/date';
import { Language } from '../../utils/i18n';
import { preparePhotoWithExif } from '../../utils/exif';
import { searchLocationOSM } from '../../utils/geo';
import {
  inferStampCategoryFromText,
  matchCastleFromText,
  STAMP_CATEGORY_META,
} from '../../utils/japanCollector';
import {
  DEFAULT_INK_STAMP_OPTIONS,
  ProcessedStampResult,
  processStampImage,
} from '../../utils/stampProcessor';
import { StampLabModal } from './StampLabModal';
import { canUploadImages, canSyncCloudMediaToFirestore } from '../../utils/userPermissions';
import { isCloudinaryResUrl, sanitizeExternalUrl, sanitizeSafeImageDownloadUrl } from '../../utils/url';
import {
  downloadLocalOriginalMedia,
  garbageCollectOrphanedMedia,
  isMediaRef,
  LocalOriginalMediaInfo,
  resolveMediaSrc,
  resolveOriginalMediaObjectUrl,
  storePhotoWithOriginalDetailed,
} from '../../utils/image';
import {
  CloudImageHostConfig,
  getCloudImageHostConfig,
  getPhotoWallSrc,
  isExternalCloudImageHostReady,
} from '../../utils/cloudImageHost';
import {
  isDuplicateMemoryPhoto,
  matchPhotoToTrip,
  resolveSmartMemoryLabels,
  suggestBestTripForBatch,
} from '../../utils/memoryMatching';
import { getStoredTrips } from '../../utils/storage';
import { scheduleDeferredMediaGc } from '../../utils/deferredMediaGc';
import { enqueueTripSave, getPendingQueue } from '../../utils/syncManager';
import {
  auth,
  checkUserTripPermission,
  connectGoogleDrive,
  getDriveAccessToken,
  hasDriveAccessToken,
  loginWithGoogle,
  saveTripToCloud,
  syncCollaborativeTrip,
} from '../../utils/firebase';
import {
  deleteDriveFile,
  downloadDriveOriginalFile,
  DriveAuthExpiredError,
  fetchDriveOriginalObjectUrl,
  formatBytesLabel,
  getCachedDriveOriginalObjectUrl,
  uploadOriginalPhotoToDrive,
} from '../../utils/googleDrive';
import { onAuthStateChanged, User } from 'firebase/auth';
import { MediaImage } from '../UI/MediaImage';
import {
  IosActionSheet,
  IosCheckmarkRow,
  IosDisclosureRow,
  IosInsetGroup,
  IosModalSheet,
  IosNavBar,
} from '../UI/IosPrimitives';
import {
  Camera,
  Upload,
  Printer,
  Trash2,
  X,
  Plus,
  MapPin,
  Calendar,
  Image as ImageIcon,
  Heart,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  Download,
  Share2,
  Check,
  Route,
  AlertCircle,
  AlertTriangle,
  Cloud,
  CloudCheck,
  CloudUpload,
  RefreshCw,
  Loader2,
  ExternalLink,
  Edit2,
  Compass,
  CheckCircle2,
  Circle,
  HardDrive,
  MoreHorizontal,
  SlidersHorizontal,
  ArrowRight,
  Stamp,
  Crop,
} from 'lucide-react';

interface TripMemoriesViewProps {
  trip: Trip;
  allTrips?: Trip[];
  lang: Language;
  canEdit?: boolean;
  onUpdateTrip: (updatedTrip: Trip) => void;
  onShowToast?: (message: string, options?: { undoLabel?: string; onUndo?: () => void }) => void;
  onSelectTrip?: (tripId: string) => void;
  onOpenGlobalHub?: () => void;
  initialSpotId?: string;
  onConsumeInitialSpot?: () => void;
  requireAuth?: (action: () => void, reason?: string) => boolean;
}

const isLikelyDirectImageUrl = (url?: string): boolean => {
  if (!url) return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('idb://') ||
    trimmed.startsWith('media:')
  ) {
    return true;
  }
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('photos.app.goo.gl') ||
    lower.includes('photos.google.com/share') ||
    lower.includes('photos.google.com/album') ||
    lower.includes('drive.google.com/file') ||
    lower.includes('drive.google.com/drive')
  ) {
    return false;
  }
  return (
    /\.(jpe?g|png|webp|gif|avif|heic|heif)(\?|#|$)/i.test(lower) ||
    lower.includes('lh3.googleusercontent.com') ||
    lower.includes('firebasestorage.googleapis.com')
  );
};

export interface PendingMemoryUpload {
  id: string;
  compressedDataUrl: string;
  /** Preserves uncropped original data URL so re-opening StampLabModal never double-crops */
  originalSourceDataUrl?: string;
  takenDate: string;
  hasExifDate: boolean;
  lat?: number;
  lng?: number;
  hasGps: boolean;
  rawFile: File;
  originalBytes?: number;
  originalWidth?: number;
  originalHeight?: number;
  originalMimeType?: string;
}

export const TripMemoriesView: React.FC<TripMemoriesViewProps> = ({
  trip,
  allTrips,
  lang,
  canEdit = true,
  onUpdateTrip,
  onShowToast,
  onSelectTrip,
  onOpenGlobalHub,
  initialSpotId,
  onConsumeInitialSpot,
  requireAuth,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const [viewMode, setViewMode] = useState<'itinerary' | 'gallery' | 'stamps' | 'polaroid'>(() =>
    initialSpotId ? 'itinerary' : 'gallery'
  );
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showDayFilterBar, setShowDayFilterBar] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [selectedDayFilter, setSelectedDayFilter] = useState<number | 'all' | 'custom'>('all');
  const [lightboxMemory, setLightboxMemory] = useState<TripMemoryItem | null>(null);
  const [saveSuccessToast, setSaveSuccessToast] = useState(false);
  const saveToastTimerRef = useRef<number | null>(null);
  const scheduleDismissSaveToast = (delayMs = 3500) => {
    if (saveToastTimerRef.current !== null) {
      window.clearTimeout(saveToastTimerRef.current);
    }
    setSaveSuccessToast(true);
    saveToastTimerRef.current = window.setTimeout(() => {
      setSaveSuccessToast(false);
      saveToastTimerRef.current = null;
    }, delayMs);
  };
  useEffect(() => {
    return () => {
      if (saveToastTimerRef.current !== null) {
        window.clearTimeout(saveToastTimerRef.current);
        saveToastTimerRef.current = null;
      }
    };
  }, []);
  const [toastMessage, setToastMessage] = useState('相片已同步至雲端');
  const [toastTone, setToastTone] = useState<'success' | 'warning'>('success');
  const [toastActionTripId, setToastActionTripId] = useState<string | null>(null);
  const [isSavingMemory, setIsSavingMemory] = useState(false);
  const [saveUploadProgress, setSaveUploadProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [isDraggingUpload, setIsDraggingUpload] = useState(false);
  const [currentUser, setCurrentUser] = useState<User | null>(auth.currentUser);
  const [imageHostConfig, setImageHostConfig] = useState<CloudImageHostConfig>(() => getCloudImageHostConfig());
  const [isGlobalSyncing, setIsGlobalSyncing] = useState<boolean>(false);
  const [syncingMemIds, setSyncingMemIds] = useState<Set<string>>(new Set());
  const [confirmDeleteMemId, setConfirmDeleteMemId] = useState<string | null>(null);
  const [confirmDeleteSpotPhoto, setConfirmDeleteSpotPhoto] = useState<{ spotId: string; photoUrl: string } | null>(null);
  const [isLocatingCity, setIsLocatingCity] = useState(false);
  const [driveConnected, setDriveConnected] = useState<boolean>(() => hasDriveAccessToken());
  const [isConnectingDrive, setIsConnectingDrive] = useState(false);
  const [driveUploadProgress, setDriveUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [pendingDriveDeleteMem, setPendingDriveDeleteMem] = useState<TripMemoryItem | null>(null);
  const [isDeletingDriveFile, setIsDeletingDriveFile] = useState(false);
  const [driveDeleteError, setDriveDeleteError] = useState<string | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [hasPendingSyncForTrip, setHasPendingSyncForTrip] = useState<boolean>(() =>
    getPendingQueue().some((q) => q.trip?.id === trip.id || q.tripId === trip.id)
  );
  // Memory metadata edit modal state
  const [editingMemory, setEditingMemory] = useState<TripMemoryItem | null>(null);
  const [editCaption, setEditCaption] = useState('');
  const [editLocation, setEditLocation] = useState('');
  const [editTargetTripId, setEditTargetTripId] = useState<string>(trip.id);
  const [editSpotId, setEditSpotId] = useState<string>('');
  const [editDayNumber, setEditDayNumber] = useState<number | 'all'>('all');
  const [editDate, setEditDate] = useState('');
  const [editGoogleUrl, setEditGoogleUrl] = useState('');
  const [editKind, setEditKind] = useState<MemoryItemKind>('photo');
  const [editStampCategory, setEditStampCategory] = useState<StampCategory>('station');
  const [editStampBlend, setEditStampBlend] = useState<StampBlendMode>('ink');
  const [editPicker, setEditPicker] = useState<'none' | 'trip' | 'spot' | 'day'>('none');
  const [stampLabTarget, setStampLabTarget] = useState<
    | { source: 'upload'; index: number; sourceUrl: string; titleHint?: string }
    | { source: 'edit'; memory: TripMemoryItem; sourceUrl: string; titleHint?: string }
    | null
  >(null);

  // Editable trips available for multi-trip target selection & cross-trip photo moving
  const editableTrips = useMemo(() => {
    const map = new Map<string, Trip>();
    map.set(trip.id, trip);
    (allTrips || []).forEach((tr) => {
      if (!tr?.id || map.has(tr.id)) return;
      const perm = checkUserTripPermission(tr, currentUser);
      if (!tr.isCollaborative || perm.canEdit) {
        map.set(tr.id, tr);
      }
    });
    return Array.from(map.values());
  }, [allTrips, trip, currentUser]);

  // Sync default tab & cleanly isolate ALL modal/upload/lightbox states when switching trips
  useEffect(() => {
    if (initialSpotId) {
      setViewMode('itinerary');
    } else {
      setViewMode('gallery');
    }
    setSelectedDayFilter('all');
    setShowDayFilterBar(false);
    setShowMoreMenu(false);
    setLightboxMemory(null);
    setEditingMemory(null);
    setConfirmDeleteMemId(null);
    setConfirmDeleteSpotPhoto(null);
    setPendingDriveDeleteMem(null);
    setShowUploadModal(false);
    setUploadTargetTripId(trip.id);
    setUploadImagePreviews([]);
    setUploadSpotId('');
    setUploadCaption('');
    setUploadGooglePhotosUrl('');
    setCustomLocationName('');
    setCustomDayNumber('all');
    setCustomDate('');
    setUploadLimitWarning(null);
    setActiveUploadPicker('none');
    setToastActionTripId(null);
    setHasPendingSyncForTrip(
      getPendingQueue().some((q) => q.trip?.id === trip.id || q.tripId === trip.id)
    );
  }, [trip.id, trip.tripMode, initialSpotId]);

  // Monitor online status, Firebase Auth State, Drive token & Cloud Image Host changes
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
      setDriveConnected(hasDriveAccessToken());
    });
    const syncDrive = () => setDriveConnected(hasDriveAccessToken());
    const syncHost = () => setImageHostConfig(getCloudImageHostConfig());
    window.addEventListener('hiyori_drive_auth_changed', syncDrive);
    window.addEventListener('hiyori_image_host_changed', syncHost);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      unsubscribe();
      window.removeEventListener('hiyori_drive_auth_changed', syncDrive);
      window.removeEventListener('hiyori_image_host_changed', syncHost);
    };
  }, []);

  // Listen to Global Cloud Sync Events & refresh pending queue check
  useEffect(() => {
    const refreshPending = () => {
      setHasPendingSyncForTrip(
        getPendingQueue().some((q) => q.trip?.id === trip.id || q.tripId === trip.id)
      );
    };
    const handleSyncEvent = (e: any) => {
      const status = e.detail?.status;
      if (status === 'syncing') {
        setIsGlobalSyncing(true);
      } else {
        setIsGlobalSyncing(false);
        refreshPending();
      }
    };
    refreshPending();
    window.addEventListener('cloud_sync_status', handleSyncEvent);
    return () => window.removeEventListener('cloud_sync_status', handleSyncEvent);
  }, [trip.id, trip.updatedAt]);

  const performForceSyncMemory = async (mem: TripMemoryItem) => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setToastMessage(
        lang === 'zh'
          ? '離線中，已存於本機，連線後同步'
          : 'Offline: stored locally, will sync when online'
      );
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 3200);
      return;
    }

    if (!auth.currentUser) {
      if (requireAuth) {
        requireAuth(() => performForceSyncMemory(mem), lang === 'zh' ? '同步相片至雲端' : 'Sync photo to cloud');
      } else {
        await loginWithGoogle();
      }
      return;
    }

    setSyncingMemIds((prev) => new Set(prev).add(mem.id));
    setToastMessage(lang === 'zh' ? '同步中...' : 'Syncing...');
    setSaveSuccessToast(true);

    const tripToSync: Trip = {
      ...trip,
      updatedAt: Date.now(),
    };

    try {
      await saveTripToCloud(auth.currentUser.uid, tripToSync);
      if (trip.isCollaborative && trip.collabId) {
        await syncCollaborativeTrip(
          trip.collabId,
          tripToSync,
          auth.currentUser.displayName || auth.currentUser.email || '旅伴'
        );
      }
      setHasPendingSyncForTrip(
        getPendingQueue().some((q) => q.trip?.id === trip.id || q.tripId === trip.id)
      );
      setToastMessage(
        lang === 'zh'
          ? `已同步「${mem.spotTitle || mem.caption || '相片'}」至雲端`
          : 'Synced photo to cloud'
      );
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 3000);
    } catch (err) {
      console.error('Failed to force sync memory:', err);
      enqueueTripSave(auth.currentUser.uid, tripToSync);
      setHasPendingSyncForTrip(true);
      setToastMessage(
        lang === 'zh'
          ? '雲端同步失敗，已加入待傳佇列'
          : 'Sync failed, enqueued for retry'
      );
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 3500);
    } finally {
      setSyncingMemIds((prev) => {
        const next = new Set(prev);
        next.delete(mem.id);
        return next;
      });
    }
  };

  // Manual forced sync handler for a specific memory / entire trip
  const handleForceSyncMemory = async (mem: TripMemoryItem, e: React.MouseEvent) => {
    e.stopPropagation();
    await performForceSyncMemory(mem);
  };

  // Render honest sync status badge (hidden when printing!)
  const renderSyncBadge = (mem: TripMemoryItem, className = '') => {
    const isThisSyncing = syncingMemIds.has(mem.id) || isGlobalSyncing;
    const canUseFirestoreMedia = canSyncCloudMediaToFirestore(currentUser?.email);
    const hasExternalOrDriveBackup =
      Boolean(mem.driveFileId) || (Boolean(mem.imageUrl) && /^https?:\/\//i.test(mem.imageUrl));
    const isRemoteBacked =
      hasExternalOrDriveBackup ||
      (canUseFirestoreMedia &&
        typeof trip.lastSyncedAt === 'number' &&
        trip.lastSyncedAt > 0 &&
        (!mem.createdAt || trip.lastSyncedAt >= mem.createdAt - 2000));
    const isLocalOnlyByQuota = Boolean(currentUser) && !canUseFirestoreMedia && !hasExternalOrDriveBackup;
    const isPendingOrOffline =
      Boolean(currentUser) && !isLocalOnlyByQuota && (!isOnline || hasPendingSyncForTrip || !isRemoteBacked);
    const isCloudSynced =
      Boolean(currentUser) && !isLocalOnlyByQuota && isOnline && !hasPendingSyncForTrip && !isThisSyncing && isRemoteBacked;

    // Status attributes designed for color-blind accessibility (Shape + Icon + Motion + Label)
    let IconComponent = CloudUpload;
    let iconClass = 'text-white/95 stroke-[2.2]';
    let label = isZh ? '僅本機' : 'Local';
    let statusTitle = isLocalOnlyByQuota
      ? isZh
        ? '儲存在本機，可連線個人 Google Drive 備份原圖'
        : 'Saved locally; connect your Google Drive to back up originals'
      : isZh
        ? '僅存本機，點此登入備份'
        : 'Stored locally (tap to backup)';
    let badgeBorder = 'border-white/30 bg-zinc-900/80 hover:bg-zinc-900 text-white';

    if (isThisSyncing) {
      IconComponent = RefreshCw;
      iconClass = 'text-amber-300 animate-spin stroke-[2.2]';
      label = isZh ? '備份中...' : 'Syncing...';
      statusTitle = isZh ? '同步中...' : 'Syncing...';
      badgeBorder = 'border-amber-400/50 bg-zinc-900/90 text-amber-200';
    } else if (isPendingOrOffline) {
      IconComponent = CloudUpload;
      iconClass = 'text-amber-300 stroke-[2.2]';
      label = isZh ? (!isOnline ? '離線待傳' : '待同步') : 'Pending';
      statusTitle = isZh ? '待同步，點此重試' : 'Pending sync (tap to retry)';
      badgeBorder = 'border-amber-400/50 bg-zinc-900/85 hover:bg-zinc-900 text-amber-200';
    } else if (isCloudSynced) {
      IconComponent = CloudCheck;
      iconClass = 'text-emerald-300 stroke-[2.2]';
      label = isZh ? '已備份' : 'Backed up';
      statusTitle = isZh ? '已備份至雲端' : 'Backed up to cloud';
      badgeBorder = 'border-emerald-500/40 bg-zinc-900/80 hover:bg-zinc-900 text-emerald-200';
    }

    return (
      <button
        type="button"
        onClick={(e) => handleForceSyncMemory(mem, e)}
        title={statusTitle}
        aria-label={statusTitle}
        className={`no-print px-2 py-1 rounded-full backdrop-blur-md border shadow-xs transition-all flex items-center gap-1 cursor-pointer active:scale-95 group/sync ${badgeBorder} ${className}`}
      >
        <IconComponent className={`w-3.5 h-3.5 shrink-0 ${iconClass}`} />
        <span className="text-[10px] font-bold tracking-tight whitespace-nowrap">
          {label}
        </span>
      </button>
    );
  };

  // Lock background scroll & push history layer when lightbox is open
  useBodyScrollLock(Boolean(lightboxMemory));
  useModalLayer(Boolean(lightboxMemory), () => {
    setLightboxMemory(null);
    setConfirmDeleteMemId(null);
  });

  // Form State for uploading new memory photo
  const [uploadTargetTripId, setUploadTargetTripId] = useState<string>(trip.id);
  const [uploadSpotId, setUploadSpotId] = useState<string>(initialSpotId || '');
  const [isCustomSpot, setIsCustomSpot] = useState<boolean>(!initialSpotId);
  const hasActiveModal = useHasActiveModalLayer();
  const [customLocationName, setCustomLocationName] = useState<string>('');
  const [customDayNumber, setCustomDayNumber] = useState<number | 'all'>('all');
  const [customDate, setCustomDate] = useState<string>('');
  const [uploadCaption, setUploadCaption] = useState('');
  const [uploadGooglePhotosUrl, setUploadGooglePhotosUrl] = useState('');
  const [uploadKind, setUploadKind] = useState<MemoryItemKind>('photo');
  const [uploadStampCategory, setUploadStampCategory] = useState<StampCategory>('station');
  const [uploadStampBlend, setUploadStampBlend] = useState<StampBlendMode>('ink');
  const [uploadStampCategoryTouched, setUploadStampCategoryTouched] = useState(false);
  const [uploadImagePreviews, setUploadImagePreviews] = useState<PendingMemoryUpload[]>([]);
  const [uploadBatchProgress, setUploadBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [uploadLimitWarning, setUploadLimitWarning] = useState<string | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [activeUploadPicker, setActiveUploadPicker] = useState<'none' | 'trip' | 'spot' | 'day'>('none');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const uploadTargetTrip = useMemo(
    () => editableTrips.find((tr) => tr.id === uploadTargetTripId) || trip,
    [editableTrips, uploadTargetTripId, trip]
  );

  const uploadTargetSpots = useMemo(() => {
    const list: { spot: ItineraryItem; dayNumber: number; date: string }[] = [];
    (uploadTargetTrip.days || []).forEach((day) => {
      (day.items || []).forEach((item) => {
        list.push({ spot: item, dayNumber: day.dayNumber, date: day.date });
      });
    });
    return list;
  }, [uploadTargetTrip.days]);

  const suggestedTripMatch = useMemo(
    () => suggestBestTripForBatch(uploadImagePreviews, uploadTargetTrip, editableTrips),
    [uploadImagePreviews, uploadTargetTrip, editableTrips]
  );

  const closeUploadModalAndCleanup = () => {
    setUploadImagePreviews([]);
    setUploadBatchProgress(null);
    setSaveUploadProgress(null);
    setUploadLimitWarning(null);
    setUploadCaption('');
    setUploadSpotId('');
    setUploadTargetTripId(trip.id);
    setUploadGooglePhotosUrl('');
    setUploadKind('photo');
    setUploadStampCategory('station');
    setUploadStampBlend('ink');
    setUploadStampCategoryTouched(false);
    setStampLabTarget(null);
    setIsCustomSpot(false);
    setCustomLocationName('');
    setCustomDayNumber('all');
    setCustomDate('');
    setConfirmDeleteSpotPhoto(null);
    setActiveUploadPicker('none');
    setShowUploadModal(false);
  };

  // Consume initialSpotId once when navigated from a specific spot (never reopen on trip.days updates)
  const tripDaysRef = useRef(trip.days);
  tripDaysRef.current = trip.days;
  const onConsumeInitialSpotRef = useRef(onConsumeInitialSpot);
  onConsumeInitialSpotRef.current = onConsumeInitialSpot;

  useEffect(() => {
    if (!initialSpotId) return;
    setUploadSpotId(initialSpotId);
    setIsCustomSpot(false);
    const matched = tripDaysRef.current.flatMap((d) => d.items).find((it) => it.id === initialSpotId);
    if (matched?.googlePhotosUrl) {
      setUploadGooglePhotosUrl(matched.googlePhotosUrl);
    }
    setShowUploadModal(true);
    setViewMode('itinerary');
    onConsumeInitialSpotRef.current?.();
  }, [initialSpotId]);

  // Collect all spots from the trip for the dropdown
  const allSpots = useMemo(() => {
    const list: { spot: ItineraryItem; dayNumber: number; date: string }[] = [];
    (trip.days || []).forEach((day) => {
      (day.items || []).forEach((item) => {
        list.push({ spot: item, dayNumber: day.dayNumber, date: day.date });
      });
    });
    return list;
  }, [trip.days]);

  // Aggregate memories: check both trip.memories and any spot.memoryPhotos
  const allMemories = useMemo(() => {
    const spotMap = new Map<string, ItineraryItem>();
    (trip.days || []).forEach((day) => {
      (day.items || []).forEach((item) => {
        spotMap.set(item.id, item);
      });
    });

    const items: TripMemoryItem[] = (trip.memories || []).map((m) => {
      if (!m.googlePhotosUrl && m.spotId && spotMap.has(m.spotId)) {
        return {
          ...m,
          googlePhotosUrl: spotMap.get(m.spotId)?.googlePhotosUrl,
        };
      }
      return m;
    });

    // Also pull from spot items if any exist
    (trip.days || []).forEach((day) => {
      (day.items || []).forEach((item) => {
        if (item.memoryPhotos && item.memoryPhotos.length > 0) {
          item.memoryPhotos.forEach((photoUrl, pIdx) => {
            // Avoid duplicate if already in trip.memories
            const exists = items.some((m) => m.imageUrl === photoUrl);
            if (!exists) {
              items.push({
                id: `spot-mem-${item.id}-${pIdx}`,
                imageUrl: photoUrl,
                caption: item.memoryNotes || item.title,
                spotId: item.id,
                spotTitle: item.title,
                dayNumber: day.dayNumber,
                date: day.date,
                location: item.locationName || item.title,
                googlePhotosUrl: item.googlePhotosUrl,
                createdAt: trip.createdAt + pIdx * 1000,
              });
            }
          });
        } else if (item.googlePhotosUrl && isLikelyDirectImageUrl(item.googlePhotosUrl)) {
          // Only synthesize a photo card if the URL is an actual direct image (not an HTML album share page)
          const exists = items.some((m) => m.spotId === item.id);
          if (!exists) {
            items.push({
              id: `spot-mem-gphoto-${item.id}`,
              imageUrl: item.googlePhotosUrl,
              caption: item.memoryNotes || item.title,
              spotId: item.id,
              spotTitle: item.title,
              dayNumber: day.dayNumber,
              date: day.date,
              location: item.locationName || item.title,
              googlePhotosUrl: item.googlePhotosUrl,
              createdAt: trip.createdAt + 1000,
            });
          }
        }
      });
    });

    // Sort chronologically by dayNumber or createdAt
    return items.sort((a, b) => {
      const dayA = a.dayNumber || 0;
      const dayB = b.dayNumber || 0;
      if (dayA !== dayB) return dayA - dayB;
      return a.createdAt - b.createdAt;
    });
  }, [trip.memories, trip.days, trip.createdAt]);

  const [isAuthorizedUploader, setIsAuthorizedUploader] = useState(() => canUploadImages({ canEdit }));

  useEffect(() => {
    const handleAuth = () => {
      setIsAuthorizedUploader(canUploadImages({ canEdit }));
    };
    handleAuth();
    window.addEventListener('auth_state_change', handleAuth);
    return () => window.removeEventListener('auth_state_change', handleAuth);
  }, [canEdit]);

  const canShowUploadAction = isAuthorizedUploader && canEdit;

  const handleTriggerUpload = (
    spotId?: string,
    isCustom = false,
    initialKind: MemoryItemKind = 'photo'
  ) => {
    if (!canEdit) return;
    const openUpload = () => {
      setUploadTargetTripId(trip.id);
      setUploadSpotId(spotId || '');
      setIsCustomSpot(isCustom);
      setUploadKind(initialKind);
      if (initialKind === 'stamp') {
        const spotObj = spotId ? allSpots.find((s) => s.spot.id === spotId)?.spot : undefined;
        const inferred = spotObj
          ? inferStampCategoryFromText(`${spotObj.title} ${spotObj.locationName || ''}`)
          : 'station';
        setUploadStampCategory(inferred);
        setUploadStampBlend(STAMP_CATEGORY_META[inferred].defaultBlend);
        setUploadStampCategoryTouched(false);
      }
      setShowUploadModal(true);
    };
    if (requireAuth && !requireAuth(openUpload, lang === 'zh' ? '上傳打卡相片' : 'Upload photo')) {
      return;
    }
    openUpload();
  };

  // Visited-only filter state for itinerary retrospection
  const [filterVisitedOnly, setFilterVisitedOnly] = useState(true);

  // Count of spots that are completed OR have at least one photo / googlePhotosUrl
  const visitedSpotsCount = useMemo(() => {
    const photoSpotIds = new Set(allMemories.map((m) => m.spotId).filter(Boolean));
    let count = 0;
    (trip.days || []).forEach((d) => {
      (d.items || []).forEach((it) => {
        if (it.completed || photoSpotIds.has(it.id) || (it.memoryPhotos && it.memoryPhotos.length > 0) || it.googlePhotosUrl) {
          count++;
        }
      });
    });
    return count;
  }, [allMemories, trip.days]);

  // Direct check-in toggle from photo memory view
  const performToggleSpotCompleted = (spotId: string) => {
    const updatedDays = trip.days.map((d) => ({
      ...d,
      items: d.items.map((it) => (it.id === spotId ? { ...it, completed: !it.completed } : it)),
    }));
    onUpdateTrip({
      ...trip,
      days: updatedDays,
      updatedAt: Date.now(),
    });
  };

  const handleToggleSpotCompleted = (spotId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!canEdit) return;
    if (
      requireAuth &&
      !requireAuth(
        () => performToggleSpotCompleted(spotId),
        lang === 'zh' ? '標記景點造訪狀態' : 'Update visited status'
      )
    ) {
      return;
    }
    performToggleSpotCompleted(spotId);
  };

  // Separate regular photos from physical commemorative stamps so stamps don't clutter scenic photo walls
  const photoMemories = useMemo(
    () => allMemories.filter((m) => m.kind !== 'stamp'),
    [allMemories]
  );
  const stampMemories = useMemo(
    () => allMemories.filter((m) => m.kind === 'stamp'),
    [allMemories]
  );

  // Unassigned / general trip snapshots (not bound to a specific day spot or with custom dayNumber not matching days)
  const unassignedMemories = useMemo(() => {
    return allMemories.filter(
      (m) => !m.dayNumber || !trip.days.some((d) => d.dayNumber === m.dayNumber)
    );
  }, [allMemories, trip.days]);

  // Filter memories according to active viewMode (photos vs stamps) and selectedDayFilter
  const filteredPhotoMemories = useMemo(() => {
    if (selectedDayFilter === 'all') return photoMemories;
    if (selectedDayFilter === 'custom') {
      return photoMemories.filter(
        (m) => !m.dayNumber || !trip.days.some((d) => d.dayNumber === m.dayNumber)
      );
    }
    return photoMemories.filter((m) => m.dayNumber === selectedDayFilter);
  }, [photoMemories, selectedDayFilter, trip.days]);

  const filteredStampMemories = useMemo(() => {
    if (selectedDayFilter === 'all') return stampMemories;
    if (selectedDayFilter === 'custom') {
      return stampMemories.filter(
        (m) => !m.dayNumber || !trip.days.some((d) => d.dayNumber === m.dayNumber)
      );
    }
    return stampMemories.filter((m) => m.dayNumber === selectedDayFilter);
  }, [stampMemories, selectedDayFilter, trip.days]);

  const filteredMemories = useMemo(() => {
    if (viewMode === 'stamps') return filteredStampMemories;
    return filteredPhotoMemories;
  }, [viewMode, filteredStampMemories, filteredPhotoMemories]);

  // Lightbox carousel playlist & navigation
  const lightboxPlaylist = useMemo(() => {
    if (!lightboxMemory) return [];
    if (lightboxMemory.spotId) {
      const spotMems = allMemories.filter((m) => m.spotId === lightboxMemory.spotId);
      if (spotMems.length > 1) return spotMems;
    }
    return filteredMemories.length > 0 ? filteredMemories : allMemories;
  }, [lightboxMemory, allMemories, filteredMemories]);

  const currentLightboxIndex = useMemo(() => {
    if (!lightboxMemory || lightboxPlaylist.length === 0) return -1;
    return lightboxPlaylist.findIndex((m) => m.id === lightboxMemory.id);
  }, [lightboxMemory, lightboxPlaylist]);

  const handlePrevLightbox = () => {
    if (currentLightboxIndex > 0) {
      setLightboxMemory(lightboxPlaylist[currentLightboxIndex - 1]);
    } else if (lightboxPlaylist.length > 1) {
      setLightboxMemory(lightboxPlaylist[lightboxPlaylist.length - 1]);
    }
  };

  const handleNextLightbox = () => {
    if (currentLightboxIndex >= 0 && currentLightboxIndex < lightboxPlaylist.length - 1) {
      setLightboxMemory(lightboxPlaylist[currentLightboxIndex + 1]);
    } else if (lightboxPlaylist.length > 1) {
      setLightboxMemory(lightboxPlaylist[0]);
    }
  };

  // Lightbox inline edit states, local lossless original & high-res Drive streaming
  const [isEditingLightboxUrl, setIsEditingLightboxUrl] = useState(false);
  const [lightboxEditUrl, setLightboxEditUrl] = useState('');
  const [lightboxHighResFailed, setLightboxHighResFailed] = useState(false);
  const [localOriginalInfo, setLocalOriginalInfo] = useState<LocalOriginalMediaInfo | null>(null);
  const [localOriginalFailed, setLocalOriginalFailed] = useState(false);
  const [driveOriginalUrl, setDriveOriginalUrl] = useState<string | null>(null);
  const [isLoadingDriveOriginal, setIsLoadingDriveOriginal] = useState(false);
  const [isDownloadingDriveOriginal, setIsDownloadingDriveOriginal] = useState(false);
  const [driveOriginalError, setDriveOriginalError] = useState<string | null>(null);

  // Keyboard arrow navigation inside Lightbox
  useEffect(() => {
    if (!lightboxMemory) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (editingMemory || isEditingLightboxUrl) return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handlePrevLightbox();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNextLightbox();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [lightboxMemory, editingMemory, isEditingLightboxUrl, currentLightboxIndex, lightboxPlaylist]);

  useEffect(() => {
    setIsEditingLightboxUrl(false);
    setLightboxEditUrl(lightboxMemory?.googlePhotosUrl || '');
    setLightboxHighResFailed(false);
    setLocalOriginalFailed(false);
    setDriveOriginalError(null);

    let cancelled = false;
    const imgSrc = lightboxMemory?.imageUrl;
    const fileId = lightboxMemory?.driveFileId;

    (async () => {
      // 1) Resolve local lossless original Blob first (0ms on uploading device; avoids redundant Drive download)
      let localInfo: LocalOriginalMediaInfo | null = null;
      if (imgSrc && isMediaRef(imgSrc)) {
        try {
          localInfo = await resolveOriginalMediaObjectUrl(imgSrc);
        } catch {
          localInfo = null;
        }
      }
      if (cancelled) return;
      setLocalOriginalInfo(localInfo);

      if (localInfo?.canDisplayInImg) {
        setDriveOriginalUrl(null);
        setIsLoadingDriveOriginal(false);
        return;
      }

      // 2) Resolve Google Drive original when not present locally (e.g. another synced device)
      if (!fileId) {
        setDriveOriginalUrl(null);
        setIsLoadingDriveOriginal(false);
        return;
      }

      const cached = getCachedDriveOriginalObjectUrl(fileId);
      if (cached) {
        setDriveOriginalUrl(cached);
        setIsLoadingDriveOriginal(false);
        return;
      }

      setDriveOriginalUrl(null);
      const token = getDriveAccessToken();
      if (!token) {
        setIsLoadingDriveOriginal(false);
        return;
      }

      setIsLoadingDriveOriginal(true);
      try {
        const url = await fetchDriveOriginalObjectUrl(fileId, token);
        if (!cancelled) {
          setDriveOriginalUrl(url);
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof DriveAuthExpiredError) {
            setDriveConnected(false);
          } else {
            setDriveOriginalError(err instanceof Error ? err.message : '原圖載入失敗');
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoadingDriveOriginal(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [lightboxMemory?.id, lightboxMemory?.imageUrl, lightboxMemory?.driveFileId, driveConnected]);

  const handleOpenEditMemory = (mem: TripMemoryItem, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!canEdit) return;
    const titleFallback = (mem.spotTitle || mem.location || '').trim();
    const rawCaption = (mem.caption || '').trim();
    setEditingMemory(mem);
    setEditCaption(rawCaption === titleFallback ? '' : rawCaption);
    setEditLocation(mem.location || mem.spotTitle || '');
    setEditTargetTripId(trip.id);
    setEditSpotId(mem.spotId || '');
    setEditDayNumber(mem.dayNumber && trip.days.some((d) => d.dayNumber === mem.dayNumber) ? mem.dayNumber : 'all');
    setEditDate(mem.date || '');
    setEditGoogleUrl(mem.googlePhotosUrl || '');
    const initialKind: MemoryItemKind = mem.kind === 'stamp' ? 'stamp' : 'photo';
    const inferredCat =
      mem.stampCategory ||
      inferStampCategoryFromText(`${mem.spotTitle || ''} ${mem.location || ''} ${mem.caption || ''}`);
    setEditKind(initialKind);
    setEditStampCategory(inferredCat);
    setEditStampBlend(mem.stampBlend || STAMP_CATEGORY_META[inferredCat].defaultBlend);
    setEditPicker('none');
  };

  const handleOpenEditStampLab = async () => {
    if (!editingMemory || !editingMemory.imageUrl) return;
    try {
      const resolved = await resolveMediaSrc(editingMemory.imageUrl, {
        tripId: trip.id,
        ownerId: trip.ownerId,
        collabId: trip.collabId,
      });
      const url = resolved || editingMemory.imageUrl;
      setStampLabTarget({
        source: 'edit',
        memory: editingMemory,
        sourceUrl: url,
        titleHint: editLocation || editingMemory.spotTitle || editingMemory.location,
      });
    } catch {
      setToastTone('warning');
      setToastMessage(isZh ? '無法載入此圖檔進行修整' : 'Unable to load image for stamp editing');
      scheduleDismissSaveToast(3000);
    }
  };

  const handleApplyStampLab = async (result: ProcessedStampResult, appliedMode: StampBlendMode) => {
    const target = stampLabTarget;
    setStampLabTarget(null);
    if (!target) return;

    if (target.source === 'upload') {
      setUploadStampBlend(appliedMode);
      setUploadImagePreviews((prev) =>
        prev.map((item, idx) =>
          idx === target.index
            ? {
                ...item,
                compressedDataUrl: result.dataUrl,
                rawFile: result.file,
                originalBytes: result.bytes,
                originalWidth: result.width,
                originalHeight: result.height,
                originalMimeType: result.file.type,
              }
            : item
        )
      );
      return;
    }

    // Re-processing an existing saved memory from Edit Modal
    const mem = target.memory;
    try {
      const stored = await storePhotoWithOriginalDetailed(trip.id, result.file, result.dataUrl);
      const now = Date.now();
      const updatedFields: Partial<TripMemoryItem> = {
        imageUrl: stored.ref,
        kind: 'stamp',
        stampCategory: editStampCategory,
        stampBlend: appliedMode,
        originalBytes: result.bytes,
        originalWidth: result.width,
        originalHeight: result.height,
        originalMimeType: result.file.type,
      };
      const existsInMemories = (trip.memories || []).some((m) => m.id === mem.id);
      const updatedMemories = existsInMemories
        ? (trip.memories || []).map((m) => (m.id === mem.id ? { ...m, ...updatedFields } : m))
        : [{ ...mem, ...updatedFields, id: `mem-${now}-${Math.random().toString(36).slice(2, 6)}` }, ...(trip.memories || [])];

      onUpdateTrip({
        ...trip,
        memories: updatedMemories,
        updatedAt: now,
      });
      setEditKind('stamp');
      setEditStampBlend(appliedMode);
      setEditingMemory((prev) => (prev ? { ...prev, ...updatedFields } : null));
      if (lightboxMemory?.id === mem.id) {
        setLightboxMemory((prev) => (prev ? { ...prev, ...updatedFields } : null));
      }
      setToastTone('success');
      setToastMessage(isZh ? '已套用紀念章裁切與去紙底效果' : 'Applied stamp refinement');
      scheduleDismissSaveToast(2800);
    } catch {
      setToastTone('warning');
      setToastMessage(isZh ? '套用印章失敗，請重試' : 'Failed to apply stamp refinement');
      scheduleDismissSaveToast(3000);
    }
  };

  const handleSaveEditedMemory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !editingMemory) return;
    const now = Date.now();
    const safeUrl = sanitizeExternalUrl(editGoogleUrl) || undefined;
    const destTrip = editableTrips.find((tr) => tr.id === editTargetTripId) || trip;
    const isMovingTrip = destTrip.id !== trip.id;

    const destSpots = (destTrip.days || []).flatMap((d) =>
      (d.items || []).map((it) => ({ spot: it, dayNumber: d.dayNumber, date: d.date }))
    );
    const chosenSpotObj = editSpotId ? destSpots.find((s) => s.spot.id === editSpotId) : undefined;
    const nextDayNum = chosenSpotObj
      ? chosenSpotObj.dayNumber
      : editDayNumber === 'all'
      ? undefined
      : Number(editDayNumber);
    const matchedDay = nextDayNum
      ? (destTrip.days || []).find((d) => d.dayNumber === nextDayNum)
      : undefined;
    const nextDate = editDate || chosenSpotObj?.date || matchedDay?.date || editingMemory.date;
    const nextCaption = editCaption.trim();
    const nextLocation =
      editLocation.trim() ||
      chosenSpotObj?.spot.locationName ||
      chosenSpotObj?.spot.title ||
      editingMemory.location ||
      destTrip.destination;
    const nextSpotTitle = chosenSpotObj ? chosenSpotObj.spot.title : nextLocation;

    const updatedFields: Partial<TripMemoryItem> = {
      caption: nextCaption,
      location: nextLocation,
      spotId: chosenSpotObj?.spot.id,
      spotTitle: nextSpotTitle,
      dayNumber: nextDayNum,
      date: nextDate,
      googlePhotosUrl: safeUrl,
      kind: editKind === 'stamp' ? 'stamp' : undefined,
      stampCategory: editKind === 'stamp' ? editStampCategory : undefined,
      stampBlend: editKind === 'stamp' ? editStampBlend : undefined,
    };

    if (isMovingTrip) {
      // 1) Remove memory from source trip (with tombstone so cloud sync will not resurrect it)
      const sourceDeletedIds: Record<string, number> = { ...(trip.deletedItemIds || {}) };
      if (!editingMemory.id.startsWith('spot-mem-')) {
        sourceDeletedIds[editingMemory.id] = now;
      }
      const sourceMemories = (trip.memories || []).filter((m) => m.id !== editingMemory.id);
      const sourceDays = (trip.days || []).map((d) => ({
        ...d,
        items: (d.items || []).map((item) => {
          if (item.id !== editingMemory.spotId) return item;
          const nextPhotos = (item.memoryPhotos || []).filter((p) => p !== editingMemory.imageUrl);
          return {
            ...item,
            memoryPhotos: nextPhotos.length > 0 ? nextPhotos : undefined,
          };
        }),
      }));
      onUpdateTrip({
        ...trip,
        days: sourceDays,
        memories: sourceMemories,
        deletedItemIds: sourceDeletedIds,
        updatedAt: now,
      });

      // 2) Add moved memory to destination trip
      const movedMem: TripMemoryItem = {
        ...editingMemory,
        ...updatedFields,
        id: `mem-move-${now}-${Math.random().toString(36).slice(2, 6)}`,
      };
      const destDays = chosenSpotObj
        ? (destTrip.days || []).map((d) => ({
            ...d,
            items: (d.items || []).map((item) => {
              if (item.id !== chosenSpotObj.spot.id) return item;
              const existing = item.memoryPhotos || [];
              const merged = existing.includes(movedMem.imageUrl)
                ? existing
                : [...existing, movedMem.imageUrl].slice(0, 3);
              return {
                ...item,
                completed: true,
                memoryPhotos: merged,
                memoryNotes: nextCaption || item.memoryNotes,
                googlePhotosUrl: safeUrl ?? item.googlePhotosUrl,
              };
            }),
          }))
        : destTrip.days;

      onUpdateTrip({
        ...destTrip,
        days: destDays,
        memories: [movedMem, ...(destTrip.memories || [])],
        updatedAt: now,
      });

      if (lightboxMemory?.id === editingMemory.id) {
        setLightboxMemory(null);
      }
      setEditingMemory(null);
      setToastTone('success');
      setToastActionTripId(destTrip.id);
      setToastMessage(`已移至「${destTrip.title}」`);
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 4500);
      return;
    }

    // Same-trip edit: sync spot linkage cleanly if spotId changed
    const existsInMemories = (trip.memories || []).some((m) => m.id === editingMemory.id);
    const updatedMemories = existsInMemories
      ? (trip.memories || []).map((m) => (m.id === editingMemory.id ? { ...m, ...updatedFields } : m))
      : [{ ...editingMemory, ...updatedFields, id: `mem-${now}-${Math.random().toString(36).slice(2, 6)}` }, ...(trip.memories || [])];

    const oldSpotId = editingMemory.spotId;
    const newSpotId = chosenSpotObj?.spot.id;
    let updatedDays = trip.days;
    if (oldSpotId || newSpotId) {
      updatedDays = trip.days.map((d) => ({
        ...d,
        items: d.items.map((item) => {
          if (oldSpotId && item.id === oldSpotId && oldSpotId !== newSpotId) {
            const remaining = (item.memoryPhotos || []).filter((p) => p !== editingMemory.imageUrl);
            return {
              ...item,
              memoryPhotos: remaining.length > 0 ? remaining : undefined,
            };
          }
          if (newSpotId && item.id === newSpotId) {
            const existing = item.memoryPhotos || [];
            const merged = existing.includes(editingMemory.imageUrl)
              ? existing
              : [...existing, editingMemory.imageUrl].slice(0, 3);
            return {
              ...item,
              completed: true,
              memoryPhotos: merged.length > 0 ? merged : undefined,
              memoryNotes: nextCaption || item.memoryNotes,
              googlePhotosUrl: safeUrl ?? item.googlePhotosUrl,
            };
          }
          return item;
        }),
      }));
    }

    onUpdateTrip({
      ...trip,
      days: updatedDays,
      memories: updatedMemories,
      updatedAt: now,
    });

    if (lightboxMemory?.id === editingMemory.id) {
      setLightboxMemory({ ...lightboxMemory, ...updatedFields });
    }
    setEditingMemory(null);
    setToastTone('success');
    setToastActionTripId(null);
    setToastMessage('已更新相片資訊');
    setSaveSuccessToast(true);
    setTimeout(() => setSaveSuccessToast(false), 2400);
  };

  const handleSaveLightboxGoogleUrl = () => {
    if (!canEdit || !lightboxMemory) return;
    if (
      requireAuth &&
      !requireAuth(
        () => handleSaveLightboxGoogleUrl(),
        lang === 'zh' ? '修改原圖連結' : 'Edit original photo link'
      )
    ) {
      return;
    }
    const finalUrl = sanitizeExternalUrl(lightboxEditUrl) || '';

    // 1. Update current lightboxMemory in-memory
    const updatedMem = {
      ...lightboxMemory,
      googlePhotosUrl: finalUrl || undefined,
    };
    setLightboxMemory(updatedMem);

    // 2. Update ONLY this specific memory in trip.memories (never clobber sibling spot photos!)
    const updatedMemories = (trip.memories || []).map((m) =>
      m.id === lightboxMemory.id
        ? { ...m, googlePhotosUrl: finalUrl || undefined }
        : m
    );

    // 3. Only update spot.googlePhotosUrl if this was the sole memory for that spot
    let updatedDays = trip.days;
    if (lightboxMemory.spotId) {
      const siblingCount = allMemories.filter((m) => m.spotId === lightboxMemory.spotId).length;
      if (siblingCount <= 1) {
        updatedDays = trip.days.map((d) => ({
          ...d,
          items: d.items.map((item) =>
            item.id === lightboxMemory.spotId
              ? { ...item, googlePhotosUrl: finalUrl || undefined }
              : item
          ),
        }));
      }
    }

    onUpdateTrip({
      ...trip,
      days: updatedDays,
      memories: updatedMemories,
      updatedAt: Date.now(),
    });

    setIsEditingLightboxUrl(false);
    setToastMessage('已儲存原圖連結');
    setSaveSuccessToast(true);
    setTimeout(() => setSaveSuccessToast(false), 2500);
  };

  // Touch swipe within Lightbox (single-touch + horizontal-dominance guard)
  const lightboxTouchStartRef = useRef<{ x: number; y: number } | null>(null);
  const handleLightboxTouchStart = (e: React.TouchEvent) => {
    e.stopPropagation();
    if (e.touches.length !== 1) {
      lightboxTouchStartRef.current = null;
      return;
    }
    lightboxTouchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const handleLightboxTouchEnd = (e: React.TouchEvent) => {
    e.stopPropagation();
    const start = lightboxTouchStartRef.current;
    lightboxTouchStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const deltaX = e.changedTouches[0].clientX - start.x;
    const deltaY = e.changedTouches[0].clientY - start.y;
    if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY) * 1.4) {
      if (deltaX < 0) {
        handleNextLightbox();
      } else {
        handlePrevLightbox();
      }
    }
  };

  // Shared file ingestion for both <input type="file"> and desktop drag-and-drop.
  // Local-only EXIF extraction & compression: ZERO cloud upload until user confirms Save!
  const processUploadFiles = async (rawFiles: File[]) => {
    const files = rawFiles.filter(
      (f) => f && (f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|avif)$/i.test(f.name || ''))
    );
    if (files.length === 0) return;

    const matchedSpotObj = !isCustomSpot && uploadSpotId ? uploadTargetSpots.find((s) => s.spot.id === uploadSpotId) : null;
    const existingCount = matchedSpotObj?.spot.memoryPhotos?.length || 0;
    const currentNewCount = uploadImagePreviews.length;
    const batchMax = isCustomSpot ? 24 : 3;
    const maxAllowed = isCustomSpot ? 24 : Math.max(0, 3 - existingCount);
    const availableSlots = Math.max(0, maxAllowed - currentNewCount);

    if (availableSlots <= 0) {
      setUploadLimitWarning(
        isCustomSpot
          ? '單次最多上傳 24 張，請先儲存後再加入。'
          : '此景點最多 3 張相片，請先移除既有相片。'
      );
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsProcessingImage(true);
    setUploadLimitWarning(null);

    try {
      // Skip exact duplicate files already queued in this batch (name + size + lastModified)
      const existingFileSigs = new Set(
        uploadImagePreviews
          .map((p) => (p.rawFile ? `${p.rawFile.name}|${p.rawFile.size}|${p.rawFile.lastModified}` : ''))
          .filter(Boolean)
      );
      const dedupedFiles = files.filter((f) => {
        const sig = `${f.name}|${f.size}|${f.lastModified}`;
        if (existingFileSigs.has(sig)) return false;
        existingFileSigs.add(sig);
        return true;
      });

      const filesToProcess = dedupedFiles.slice(0, availableSlots);
      const warnings: string[] = [];
      if (dedupedFiles.length < files.length) {
        warnings.push(`已略過 ${files.length - dedupedFiles.length} 張重複挑選的相片`);
      }
      if (dedupedFiles.length > availableSlots) {
        warnings.push(
          `${isCustomSpot ? '單次批次上限' : '景點照片上限'}為 ${batchMax} 張，已選取前 ${availableSlots} 張`
        );
      }

      setUploadBatchProgress({ done: 0, total: filesToProcess.length });
      const processedList: PendingMemoryUpload[] = [];
      const failedNames: string[] = [];
      let alreadyInTripCount = 0;
      const existingTargetMems = uploadTargetTrip.memories || [];

      for (let i = 0; i < filesToProcess.length; i++) {
        const file = filesToProcess[i];
        try {
          const prepared = await preparePhotoWithExif(file);
          if (isDuplicateMemoryPhoto(prepared, existingTargetMems)) {
            alreadyInTripCount++;
          } else {
            let finalDataUrl = prepared.compressedDataUrl;
            let finalFile = prepared.rawFile;
            let finalBytes = prepared.originalBytes;
            let finalW = prepared.originalWidth;
            let finalH = prepared.originalHeight;
            let finalMime = prepared.originalMimeType;

            // Auto-clean yellowish notebook paper immediately when ingesting a rubber stamp
            if (uploadKind === 'stamp' && uploadStampBlend === 'ink') {
              try {
                const cleaned = await processStampImage(
                  prepared.compressedDataUrl,
                  DEFAULT_INK_STAMP_OPTIONS,
                  customLocationName || 'stamp'
                );
                finalDataUrl = cleaned.dataUrl;
                finalFile = cleaned.file;
                finalBytes = cleaned.bytes;
                finalW = cleaned.width;
                finalH = cleaned.height;
                finalMime = cleaned.file.type;
              } catch {
                // Keep original compressed photo if auto-clean fails
              }
            }

            processedList.push({
              id: prepared.id,
              compressedDataUrl: finalDataUrl,
              originalSourceDataUrl: prepared.compressedDataUrl,
              takenDate: prepared.takenDate,
              hasExifDate: prepared.hasExifDate,
              lat: prepared.lat,
              lng: prepared.lng,
              hasGps: prepared.hasGps,
              rawFile: finalFile,
              originalBytes: finalBytes,
              originalWidth: finalW,
              originalHeight: finalH,
              originalMimeType: finalMime,
            });
          }
        } catch (fileErr) {
          console.warn(`Skipped photo "${file.name}":`, fileErr);
          failedNames.push(file.name);
        }
        setUploadBatchProgress({ done: i + 1, total: filesToProcess.length });
      }

      if (alreadyInTripCount > 0) {
        warnings.push(`已略過 ${alreadyInTripCount} 張此旅程中已存在的相同相片`);
      }
      if (failedNames.length > 0) {
        warnings.push(
          `${failedNames.length} 張相片格式不支援或超過 25MB 已略過（${failedNames.slice(0, 2).join('、')}${failedNames.length > 2 ? '…' : ''}）`
        );
      }

      // Only prefill customDate if ALL EXIF photos in this batch share ONE date;
      // otherwise leave customDate blank so each photo preserves its own EXIF date & auto-matches its Day!
      if (isCustomSpot && !customDate && processedList.length > 0) {
        const uniqueExifDates = Array.from(
          new Set(processedList.filter((p) => p.hasExifDate && p.takenDate).map((p) => p.takenDate))
        );
        if (uniqueExifDates.length === 1) {
          setCustomDate(uniqueExifDates[0]);
        }
      }

      if (processedList.length > 0) {
        setUploadImagePreviews((prev) => [...prev, ...processedList].slice(0, maxAllowed));
      }
      if (warnings.length > 0) {
        setUploadLimitWarning(warnings.join('；'));
      }
    } finally {
      setIsProcessingImage(false);
      setUploadBatchProgress(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // Handle Photo File selection (per-file error resilience, duplicate skip, multi-day EXIF auto-sort)
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    await processUploadFiles(files);
  };

  const handleRemovePreview = (index: number) => {
    setUploadImagePreviews((prev) => prev.filter((_, idx) => idx !== index));
    setUploadLimitWarning(null);
  };

  // Quick city coordinate lookup for memory-mode trips missing GPS
  const handleQuickLocateCity = async () => {
    const query = (trip.destination || trip.title || '').trim();
    if (!query || !canEdit || isLocatingCity) return;
    setIsLocatingCity(true);
    try {
      const results = await searchLocationOSM(query);
      if (results.length > 0) {
        const best = results[0];
        await onUpdateTrip({
          ...trip,
          destinationLat: best.lat,
          destinationLng: best.lng,
          updatedAt: Date.now(),
        });
        setToastMessage(`已為「${trip.destination || trip.title}」標記城市座標`);
      } else {
        setToastMessage('找不到對應城市座標，可至「編輯旅程」手動搜尋');
      }
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 3500);
    } catch {
      setToastMessage('城市座標查詢失敗，請稍後再試');
      setSaveSuccessToast(true);
      setTimeout(() => setSaveSuccessToast(false), 3000);
    } finally {
      setIsLocatingCity(false);
    }
  };

  // Delete an existing photo from a spot directly (after inline confirm)
  const handleDeleteExistingSpotPhoto = (spotId: string, photoUrl: string) => {
    if (!canEdit) return;
    if (
      requireAuth &&
      !requireAuth(
        () => handleDeleteExistingSpotPhoto(spotId, photoUrl),
        lang === 'zh' ? '移除景點照片' : 'Remove spot photo'
      )
    ) {
      return;
    }

    const matchingDriveMem = (trip.memories || []).find(
      (m) => m.imageUrl === photoUrl && Boolean(m.driveFileId)
    );
    if (matchingDriveMem) {
      setConfirmDeleteSpotPhoto(null);
      setDriveDeleteError(null);
      setPendingDriveDeleteMem(matchingDriveMem);
      return;
    }

    const prevTripSnapshot = trip;
    const now = Date.now();
    const removedMemIds = (trip.memories || []).filter((m) => m.imageUrl === photoUrl).map((m) => m.id);
    const deletedItemIds: Record<string, number> = { ...(trip.deletedItemIds || {}) };
    removedMemIds.forEach((id) => {
      deletedItemIds[id] = now;
    });

    const updatedDays = trip.days.map((d) => ({
      ...d,
      items: d.items.map((item) => {
        if (item.id === spotId && item.memoryPhotos) {
          return {
            ...item,
            memoryPhotos: item.memoryPhotos.filter((p) => p !== photoUrl),
          };
        }
        return item;
      }),
    }));

    const updatedMemories = (trip.memories || []).filter((m) => m.imageUrl !== photoUrl);

    setConfirmDeleteSpotPhoto(null);
    const updatedTrip: Trip = {
      ...trip,
      days: updatedDays,
      memories: updatedMemories,
      deletedItemIds,
      updatedAt: now,
    };
    onUpdateTrip(updatedTrip);
    const cancelGc = scheduleDeferredMediaGc(() =>
      (allTrips || getStoredTrips()).map((t) => (t.id === updatedTrip.id ? updatedTrip : t))
    );
    onShowToast?.(isZh ? '已移除相片' : 'Photo removed', {
      onUndo: () => {
        cancelGc();
        const restoredDeleted = { ...(prevTripSnapshot.deletedItemIds || {}) };
        removedMemIds.forEach((id) => delete restoredDeleted[id]);
        onUpdateTrip({
          ...prevTripSnapshot,
          deletedItemIds: Object.keys(restoredDeleted).length > 0 ? restoredDeleted : undefined,
          updatedAt: Date.now(),
        });
        onShowToast?.(isZh ? '已復原相片' : 'Photo restored');
      },
    });
  };

  const savingMemoryRef = useRef(false);

  // Submit and save new memories (performs deferred Cloudinary/R2 upload ONLY on confirm)
  const handleSaveMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || savingMemoryRef.current) return;
    const hasNewPhotos = uploadImagePreviews.length > 0;
    const safeGoogleUrl = sanitizeExternalUrl(uploadGooglePhotosUrl);
    const hasGoogleUrl = Boolean(safeGoogleUrl);
    if (!hasNewPhotos && !hasGoogleUrl && !uploadCaption.trim()) return;
    savingMemoryRef.current = true;

    const targetTrip = uploadTargetTrip;
    const targetSpots = uploadTargetSpots;
    const isCustom = isCustomSpot || !uploadSpotId;
    const matchedSpotObj = !isCustom ? targetSpots.find((s) => s.spot.id === uploadSpotId) : null;

    const chosenDayNum = !isCustom
      ? matchedSpotObj?.dayNumber
      : customDayNumber !== 'all'
      ? Number(customDayNumber)
      : undefined;

    const chosenDate = !isCustom
      ? matchedSpotObj?.date
      : customDate || (chosenDayNum ? (targetTrip.days || []).find((d) => d.dayNumber === chosenDayNum)?.date : undefined);

    const now = Date.now();
    let updatedMemories = [...(targetTrip.memories || [])];
    let nextDriveFolderId = targetTrip.driveFolderId;

    let driveUploadedCount = 0;
    let driveAttemptedCount = 0;
    let driveFailedCount = 0;
    let externalUploadedCount = 0;
    let firstExternalError: string | undefined;
    const autoLinkedSpotPhotos = new Map<string, string[]>();

    setIsSavingMemory(true);
    try {
      const createdMemoryEntries: Array<{ idx: number; memId: string; uploadedToExternal: boolean }> = [];
      const storedRefsForExplicitSpot: string[] = [];

      if (hasNewPhotos) {
        const hostReady = isExternalCloudImageHostReady(imageHostConfig);
        const progressLabel = hostReady
          ? imageHostConfig.provider === 'cloudinary'
            ? '上傳原圖'
            : '上傳'
          : '儲存';
        setSaveUploadProgress({ done: 0, total: uploadImagePreviews.length, label: progressLabel });

        const newMemories: TripMemoryItem[] = [];
        for (let idx = 0; idx < uploadImagePreviews.length; idx++) {
          const preview = uploadImagePreviews[idx];
          const stored = await storePhotoWithOriginalDetailed(
            targetTrip.id,
            preview.rawFile,
            preview.compressedDataUrl
          );
          if (stored.uploadedToExternal) {
            externalUploadedCount++;
          } else if (stored.externalError && !firstExternalError) {
            firstExternalError = stored.externalError;
          }
          setSaveUploadProgress({ done: idx + 1, total: uploadImagePreviews.length, label: progressLabel });

          const photoMatch = matchPhotoToTrip(preview, targetTrip);
          const photoDate = isCustom
            ? customDate || (preview.hasExifDate ? preview.takenDate : undefined) || chosenDate || photoMatch.matchedDayDate
            : chosenDate;
          const matchedDayByDate = !isCustom
            ? chosenDayNum
            : chosenDayNum ?? photoMatch.matchedDayNumber;

          const smartLabels = resolveSmartMemoryLabels({
            isCustom,
            customLocationName,
            explicitSpot: matchedSpotObj?.spot,
            autoMatchedSpot: isCustom ? photoMatch.matchedSpot : undefined,
            matchedDayTheme:
              (matchedDayByDate
                ? (targetTrip.days || []).find((d) => d.dayNumber === matchedDayByDate)?.theme?.trim()
                : undefined) || photoMatch.matchedDayTheme,
            tripDestination: targetTrip.destination,
            tripTitle: targetTrip.title,
          });

          const memId = `mem-${now}-${idx}-${Math.random().toString(36).slice(2, 7)}`;
          createdMemoryEntries.push({ idx, memId, uploadedToExternal: stored.uploadedToExternal });
          storedRefsForExplicitSpot.push(stored.ref);

          // If GPS auto-matched an itinerary spot during custom batch upload, also link photo (not stamps) to spot.memoryPhotos
          if (uploadKind !== 'stamp' && isCustom && smartLabels.spotId) {
            const list = autoLinkedSpotPhotos.get(smartLabels.spotId) || [];
            list.push(stored.ref);
            autoLinkedSpotPhotos.set(smartLabels.spotId, list);
          }

          const resolvedStampCategory: StampCategory | undefined =
            uploadKind === 'stamp'
              ? uploadStampCategoryTouched
                ? uploadStampCategory
                : inferStampCategoryFromText(
                    `${smartLabels.spotTitle || ''} ${smartLabels.location || ''} ${uploadCaption}`
                  )
              : undefined;

          newMemories.push({
            id: memId,
            imageUrl: stored.ref,
            caption: uploadCaption.trim(),
            spotId: smartLabels.spotId,
            spotTitle: smartLabels.spotTitle,
            dayNumber: matchedDayByDate,
            date: photoDate,
            lat: preview.lat,
            lng: preview.lng,
            location: smartLabels.location,
            googlePhotosUrl: safeGoogleUrl || undefined,
            driveFolderId: nextDriveFolderId,
            originalBytes: preview.originalBytes,
            originalWidth: preview.originalWidth,
            originalHeight: preview.originalHeight,
            originalMimeType: preview.originalMimeType,
            kind: uploadKind === 'stamp' ? 'stamp' : undefined,
            stampCategory: resolvedStampCategory,
            stampBlend: uploadKind === 'stamp' ? uploadStampBlend : undefined,
            createdAt: now + idx * 50,
          });
        }
        setSaveUploadProgress(null);
        updatedMemories = [...newMemories, ...updatedMemories];
      } else if (!isCustom && uploadSpotId) {
        const smartLabels = resolveSmartMemoryLabels({
          isCustom: false,
          customLocationName: '',
          explicitSpot: matchedSpotObj?.spot,
          tripDestination: targetTrip.destination,
          tripTitle: targetTrip.title,
        });
        const spotMems = updatedMemories.filter((m) => m.spotId === uploadSpotId);
        if (spotMems.length > 0) {
          updatedMemories = updatedMemories.map((m) =>
            m.spotId === uploadSpotId
              ? {
                  ...m,
                  googlePhotosUrl: safeGoogleUrl || m.googlePhotosUrl,
                  caption: uploadCaption.trim() || m.caption,
                }
              : m
          );
        } else if (hasGoogleUrl && safeGoogleUrl && isLikelyDirectImageUrl(safeGoogleUrl)) {
          updatedMemories.unshift({
            id: `mem-gphoto-${now}`,
            imageUrl: safeGoogleUrl,
            caption: uploadCaption.trim(),
            spotId: uploadSpotId,
            spotTitle: smartLabels.spotTitle,
            dayNumber: chosenDayNum,
            date: chosenDate,
            location: smartLabels.location,
            googlePhotosUrl: safeGoogleUrl,
            createdAt: now,
          });
        }
      } else if (hasGoogleUrl && safeGoogleUrl && isLikelyDirectImageUrl(safeGoogleUrl)) {
        const smartLabels = resolveSmartMemoryLabels({
          isCustom: true,
          customLocationName,
          tripDestination: targetTrip.destination,
          tripTitle: targetTrip.title,
        });
        updatedMemories.unshift({
          id: `mem-custom-gphoto-${now}`,
          imageUrl: safeGoogleUrl,
          caption: uploadCaption.trim(),
          dayNumber: chosenDayNum,
          date: chosenDate,
          location: smartLabels.location,
          spotTitle: smartLabels.spotTitle,
          googlePhotosUrl: safeGoogleUrl,
          createdAt: now,
        });
      }

      // Sync spot.memoryPhotos for explicitly selected spot or GPS-auto-matched spots
      let updatedDays = targetTrip.days;
      if ((!isCustom && uploadSpotId) || autoLinkedSpotPhotos.size > 0) {
        updatedDays = (targetTrip.days || []).map((d) => ({
          ...d,
          items: (d.items || []).map((item) => {
            if (!isCustom && item.id === uploadSpotId) {
              const existing = item.memoryPhotos || [];
              const merged =
                hasNewPhotos && uploadKind !== 'stamp'
                  ? [...existing, ...storedRefsForExplicitSpot].slice(0, 3)
                  : existing;
              return {
                ...item,
                completed: true,
                memoryPhotos: merged.length > 0 ? merged : undefined,
                memoryNotes: uploadCaption.trim() || item.memoryNotes,
                googlePhotosUrl: safeGoogleUrl || item.googlePhotosUrl || undefined,
              };
            }
            const autoRefs = autoLinkedSpotPhotos.get(item.id);
            if (autoRefs && autoRefs.length > 0) {
              const existing = item.memoryPhotos || [];
              const merged = [...existing, ...autoRefs].slice(0, 3);
              return {
                ...item,
                completed: true,
                memoryPhotos: merged.length > 0 ? merged : undefined,
              };
            }
            return item;
          }),
        }));
      }

      // Backfill centroid destinationLat / destinationLng if missing and uploaded photos have GPS
      let nextDestLat = targetTrip.destinationLat;
      let nextDestLng = targetTrip.destinationLng;
      if ((typeof nextDestLat !== 'number' || typeof nextDestLng !== 'number') && hasNewPhotos) {
        const gpsList = uploadImagePreviews.filter(
          (p) => typeof p.lat === 'number' && typeof p.lng === 'number'
        );
        if (gpsList.length > 0) {
          nextDestLat =
            Math.round((gpsList.reduce((acc, p) => acc + (p.lat || 0), 0) / gpsList.length) * 1000000) /
            1000000;
          nextDestLng =
            Math.round((gpsList.reduce((acc, p) => acc + (p.lng || 0), 0) / gpsList.length) * 1000000) /
            1000000;
        }
      }

      // 1) Persist memories immediately
      const baseSavedTrip: Trip = {
        ...targetTrip,
        days: updatedDays,
        memories: updatedMemories,
        destinationLat: nextDestLat,
        destinationLng: nextDestLng,
        driveFolderId: nextDriveFolderId,
        updatedAt: Date.now(),
      };
      await onUpdateTrip(baseSavedTrip);

      // 2) Back up originals to Google Drive ONLY for photos not already hosted on an external HD CDN (avoids double upload!)
      if (hasNewPhotos) {
        let driveToken = getDriveAccessToken();
        const rawEntries = createdMemoryEntries.filter(
          (entry) => !entry.uploadedToExternal && Boolean(uploadImagePreviews[entry.idx]?.rawFile)
        );
        if (driveToken && rawEntries.length > 0) {
          driveAttemptedCount = rawEntries.length;
          setDriveUploadProgress({ done: 0, total: rawEntries.length });
          let attemptedReauth = false;
          const drivePatchById = new Map<
            string,
            { driveFileId: string; driveFolderId: string; originalBytes: number; originalMimeType: string }
          >();

          for (let step = 0; step < rawEntries.length; step++) {
            const { idx, memId } = rawEntries[step];
            const preview = uploadImagePreviews[idx];
            if (preview?.rawFile && driveToken) {
              const runUpload = (tokenToUse: string) =>
                uploadOriginalPhotoToDrive(preview.rawFile!, {
                  token: tokenToUse,
                  tripId: targetTrip.id,
                  tripTitle: targetTrip.title,
                  existingFolderId: nextDriveFolderId,
                  takenDate: isCustom
                    ? customDate || preview.takenDate || chosenDate
                    : chosenDate || preview.takenDate,
                });
              try {
                const uploaded = await runUpload(driveToken);
                nextDriveFolderId = uploaded.driveFolderId;
                drivePatchById.set(memId, uploaded);
                driveUploadedCount++;
              } catch (err) {
                if (err instanceof DriveAuthExpiredError && !attemptedReauth) {
                  attemptedReauth = true;
                  const refreshed = await connectGoogleDrive().catch(() => null);
                  if (refreshed) {
                    driveToken = refreshed;
                    setDriveConnected(true);
                    try {
                      const uploaded = await runUpload(driveToken);
                      nextDriveFolderId = uploaded.driveFolderId;
                      drivePatchById.set(memId, uploaded);
                      driveUploadedCount++;
                      setDriveUploadProgress({ done: step + 1, total: rawEntries.length });
                      continue;
                    } catch {
                      // Fall through to failure counter below
                    }
                  } else {
                    setDriveConnected(false);
                    driveFailedCount += rawEntries.length - step;
                    break;
                  }
                }
                console.warn('Google Drive original photo upload skipped:', err);
                driveFailedCount++;
                if (err instanceof DriveAuthExpiredError) {
                  setDriveConnected(false);
                  driveFailedCount += rawEntries.length - step - 1;
                  break;
                }
              }
            }
            setDriveUploadProgress({ done: step + 1, total: rawEntries.length });
          }
          setDriveUploadProgress(null);

          if (drivePatchById.size > 0) {
            const patchedMemories = updatedMemories.map((m) => {
              const info = drivePatchById.get(m.id);
              if (!info) return m;
              return {
                ...m,
                driveFileId: info.driveFileId,
                driveFolderId: info.driveFolderId,
                originalBytes: info.originalBytes,
                originalMimeType: info.originalMimeType,
              };
            });
            await onUpdateTrip({
              ...baseSavedTrip,
              memories: patchedMemories,
              driveFolderId: nextDriveFolderId,
              updatedAt: Date.now(),
            });
          }
        }
      }

      const savedToDifferentTrip = targetTrip.id !== trip.id;
      setToastActionTripId(savedToDifferentTrip ? targetTrip.id : null);

      if (firstExternalError) {
        setToastTone('warning');
        setToastMessage(`${firstExternalError}（已暫存於本機 2K）`);
      } else if (externalUploadedCount > 0) {
        setToastTone('success');
        const hostName = imageHostConfig.provider === 'cloudinary' ? 'Cloudinary' : '雲端圖床';
        setToastMessage(
          savedToDifferentTrip
            ? `已上傳 ${externalUploadedCount} 張原圖至「${targetTrip.title}」（${hostName}）`
            : `已上傳 ${externalUploadedCount} 張原圖至 ${hostName}`
        );
      } else if (driveAttemptedCount > 0 && driveFailedCount > 0) {
        setToastTone('warning');
        setToastMessage(
          `已儲存，Drive 原圖完成 ${driveUploadedCount}/${driveAttemptedCount} 張（${driveFailedCount} 張待重試）`
        );
      } else if (driveAttemptedCount > 0 && driveUploadedCount === driveAttemptedCount) {
        setToastTone('success');
        setToastMessage(
          savedToDifferentTrip
            ? `已儲存至「${targetTrip.title}」並備份 Drive 原圖`
            : '相片與 Drive 原圖已備份'
        );
      } else if (savedToDifferentTrip) {
        setToastTone('success');
        setToastMessage(`已儲存至「${targetTrip.title}」`);
      } else if (auth.currentUser && isOnline) {
        setToastTone('success');
        setToastMessage('已儲存，同步中');
      } else if (auth.currentUser && !isOnline) {
        setToastTone('success');
        setToastMessage('已存於本機，連線後同步');
      } else {
        setToastTone('success');
        setToastMessage('已存於本機，登入可跨裝置同步');
      }
      scheduleDismissSaveToast(firstExternalError || savedToDifferentTrip ? 5500 : 3800);
    } catch (err) {
      console.error('Failed to save memory:', err);
      setToastTone('warning');
      setToastActionTripId(null);
      setToastMessage('儲存失敗，請確認後重試');
      scheduleDismissSaveToast(3500);
    } finally {
      savingMemoryRef.current = false;
      setIsSavingMemory(false);
      setSaveUploadProgress(null);
      setDriveUploadProgress(null);
      closeUploadModalAndCleanup();
    }
  };

  const performDeleteMemory = (memId: string) => {
    const now = Date.now();
    const targetMem = allMemories.find((m) => m.id === memId);
    const updatedMemories = (trip.memories || []).filter((m) => m.id !== memId);
    const deletedItemIds: Record<string, number> = {
      ...(trip.deletedItemIds || {}),
    };
    if (!memId.startsWith('spot-mem-')) {
      deletedItemIds[memId] = now;
    }

    // Also cleanup spot reference (including legacy spot-mem-gphoto-* virtual cards!)
    let updatedDays = trip.days;
    if (targetMem?.spotId) {
      updatedDays = trip.days.map((d) => ({
        ...d,
        items: d.items.map((item) => {
          if (item.id !== targetMem.spotId) return item;
          const nextPhotos =
            targetMem.imageUrl && item.memoryPhotos
              ? item.memoryPhotos.filter((p) => p !== targetMem.imageUrl)
              : item.memoryPhotos;
          const clearGphoto =
            memId.startsWith('spot-mem-gphoto-') ||
            (targetMem.imageUrl && item.googlePhotosUrl === targetMem.imageUrl);
          return {
            ...item,
            memoryPhotos: nextPhotos && nextPhotos.length > 0 ? nextPhotos : undefined,
            googlePhotosUrl: clearGphoto ? undefined : item.googlePhotosUrl,
          };
        }),
      }));
    }

    setConfirmDeleteMemId(null);
    if (lightboxMemory?.id === memId) {
      setLightboxMemory(null);
    }

    const updatedTrip: Trip = {
      ...trip,
      days: updatedDays,
      memories: updatedMemories,
      deletedItemIds,
      updatedAt: now,
    };
    onUpdateTrip(updatedTrip);
    garbageCollectOrphanedMedia(
      (allTrips || getStoredTrips()).map((t) => (t.id === updatedTrip.id ? updatedTrip : t))
    ).catch(() => {});
  };

  // Delete memory (explicit confirmation dialog if backed up to Google Drive)
  const handleDeleteMemory = (memId: string) => {
    if (!canEdit) return;
    if (requireAuth && !requireAuth(() => handleDeleteMemory(memId), lang === 'zh' ? '刪除回憶相片' : 'Delete photo')) {
      return;
    }

    const targetMem = allMemories.find((m) => m.id === memId);
    if (targetMem?.driveFileId) {
      setConfirmDeleteMemId(null);
      setDriveDeleteError(null);
      setPendingDriveDeleteMem(targetMem);
      return;
    }

    performDeleteMemory(memId);
  };

  const handleConfirmDriveDelete = async (alsoDeleteFromDrive: boolean) => {
    if (!pendingDriveDeleteMem) return;
    if (alsoDeleteFromDrive && pendingDriveDeleteMem.driveFileId) {
      setIsDeletingDriveFile(true);
      setDriveDeleteError(null);
      try {
        let token = getDriveAccessToken();
        if (!token) {
          token = await connectGoogleDrive();
          setDriveConnected(hasDriveAccessToken());
        }
        if (!token) {
          setDriveDeleteError('需要 Google Drive 授權才能刪除 Drive 原圖，或選擇「僅從相簿移除」。');
          setIsDeletingDriveFile(false);
          return;
        }
        await deleteDriveFile(pendingDriveDeleteMem.driveFileId, token);
      } catch (err) {
        setDriveDeleteError(
          err instanceof Error ? err.message : '刪除 Google Drive 原圖失敗，請重試或選擇僅從相簿移除。'
        );
        setIsDeletingDriveFile(false);
        return;
      } finally {
        setIsDeletingDriveFile(false);
      }
    }

    const memId = pendingDriveDeleteMem.id;
    setPendingDriveDeleteMem(null);
    setDriveDeleteError(null);
    performDeleteMemory(memId);
  };

  // Native Print Trigger for Photo Paper
  const handlePrintPolaroids = () => {
    window.print();
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-150">
      {/* Print Stylesheet for Photo Studio Polaroid Output */}
      <style>{`
        @media print {
          body * {
            visibility: hidden;
          }
          #polaroid-print-area, #polaroid-print-area * {
            visibility: visible;
          }
          #polaroid-print-area {
            position: absolute;
            left: 0;
            top: 0;
            width: 100%;
            margin: 0;
            padding: 10mm;
            background: white !important;
          }
          .no-print {
            display: none !important;
          }
          .polaroid-card {
            break-inside: avoid !important;
            page-break-inside: avoid !important;
            margin-bottom: 20px;
            box-shadow: none !important;
            border: 1px solid #d1d5db !important;
            background: #ffffff !important;
            color: #1e293b !important;
            transform: none !important;
          }
          .polaroid-card h4,
          .polaroid-card p,
          .polaroid-card span {
            color: #1e293b !important;
          }
        }
      `}</style>

      {/* 1. Apple Photos Minimalist Single-Row Header Toolbar (Clean Underline Tabs) */}
      <div className="no-print space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-200/80 dark:border-zinc-800/80">
          {/* Left: Clean Underline Sub-Tabs (相片牆 / 紀念章 / 景點足跡) */}
          <div className="flex items-center gap-4 sm:gap-5 overflow-x-auto scrollbar-none">
            <button
              type="button"
              onClick={() => setViewMode('gallery')}
              className={`relative pb-2.5 text-sm transition whitespace-nowrap cursor-pointer ${
                viewMode === 'gallery' || viewMode === 'polaroid'
                  ? 'text-zinc-950 dark:text-white font-semibold'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 font-medium'
              }`}
            >
              <span>
                {viewMode === 'polaroid'
                  ? lang === 'zh' ? '拍立得' : 'Polaroid'
                  : lang === 'zh' ? '相片牆' : 'Photos'}
              </span>
              {photoMemories.length > 0 && (
                <span className="ml-1.5 font-mono tabular-nums text-xs text-zinc-400 dark:text-zinc-500">
                  {photoMemories.length}
                </span>
              )}
              {(viewMode === 'gallery' || viewMode === 'polaroid') && (
                <span className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-zinc-950 dark:bg-white rounded-full" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setViewMode('stamps')}
              className={`relative pb-2.5 text-sm transition whitespace-nowrap cursor-pointer inline-flex items-center gap-1 ${
                viewMode === 'stamps'
                  ? 'text-zinc-950 dark:text-white font-semibold'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 font-medium'
              }`}
            >
              <span>{lang === 'zh' ? '紀念章' : 'Stamps'}</span>
              {stampMemories.length > 0 && (
                <span className="font-mono tabular-nums text-xs text-[#9E2A2B] dark:text-rose-400 font-semibold">
                  {stampMemories.length}
                </span>
              )}
              {viewMode === 'stamps' && (
                <span className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-zinc-950 dark:bg-white rounded-full" />
              )}
            </button>

            <button
              type="button"
              onClick={() => setViewMode('itinerary')}
              className={`relative pb-2.5 text-sm transition whitespace-nowrap cursor-pointer ${
                viewMode === 'itinerary'
                  ? 'text-zinc-950 dark:text-white font-semibold'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200 font-medium'
              }`}
            >
              <span>
                {lang === 'zh'
                  ? trip.tripMode === 'memory' && allSpots.length === 0
                    ? '按日整理'
                    : '景點足跡'
                  : 'Spots'}
              </span>
              {viewMode === 'itinerary' && (
                <span className="absolute inset-x-0 bottom-[-1px] h-[2px] bg-zinc-950 dark:bg-white rounded-full" />
              )}
            </button>
          </div>

          {/* Right: Desktop Primary Upload CTA + Filter Toggle + More (...) Menu */}
          <div className="flex items-center gap-1.5 shrink-0 pb-1.5">
            {viewMode === 'polaroid' && (
              <button
                type="button"
                onClick={handlePrintPolaroids}
                className="px-2.5 py-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-900 text-zinc-700 dark:text-zinc-300 text-xs font-medium inline-flex items-center gap-1 cursor-pointer transition"
                title="列印拍立得"
              >
                <Printer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">列印</span>
              </button>
            )}

            {(allMemories.length > 0 || viewMode === 'itinerary') && trip.days.length > 1 && (
              <button
                type="button"
                onClick={() => setShowDayFilterBar((v) => !v)}
                className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  showDayFilterBar || selectedDayFilter !== 'all'
                    ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900'
                }`}
                title={lang === 'zh' ? '依天數篩選' : 'Filter by day'}
                aria-label={lang === 'zh' ? '依天數篩選' : 'Filter by day'}
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowMoreMenu(true)}
              className="w-8 h-8 rounded-lg text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center justify-center transition cursor-pointer"
              title={lang === 'zh' ? '更多相簿選項' : 'More options'}
              aria-label={lang === 'zh' ? '更多相簿選項' : 'More options'}
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {canShowUploadAction && (
              <>
                {viewMode !== 'stamps' && (
                  <button
                    type="button"
                    onClick={() => handleTriggerUpload('', true, 'stamp')}
                    className="hidden md:inline-flex min-h-[34px] px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-200 text-xs font-medium items-center gap-1.5 transition cursor-pointer"
                  >
                    <Stamp className="w-3.5 h-3.5 text-[#9E2A2B] dark:text-rose-400" />
                    <span>{lang === 'zh' ? '收錄紀念章' : 'Add Stamp'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleTriggerUpload('', true, viewMode === 'stamps' ? 'stamp' : 'photo')
                  }
                  className="hidden sm:inline-flex min-h-[34px] px-3.5 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold items-center gap-1.5 transition cursor-pointer ml-0.5"
                >
                  {viewMode === 'stamps' ? (
                    <Stamp className="w-3.5 h-3.5" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {viewMode === 'stamps'
                      ? lang === 'zh' ? '收錄紀念章' : 'Add Stamp'
                      : lang === 'zh' ? '上傳相片' : 'Add Photos'}
                  </span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Collapsible Day Filter Strip */}
        {(showDayFilterBar || selectedDayFilter !== 'all') && (allMemories.length > 0 || viewMode === 'itinerary') && (
          <div className="flex items-center gap-1.5 overflow-x-auto py-1.5 -my-1 px-0.5 no-scrollbar scroll-smooth animate-in fade-in duration-150">
            <button
              type="button"
              onClick={() => setSelectedDayFilter('all')}
              className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold tabular-nums transition shrink-0 cursor-pointer ${
                selectedDayFilter === 'all'
                  ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                  : 'bg-white dark:bg-[#161618] text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800'
              }`}
            >
              全部 ({allMemories.length})
            </button>
            {unassignedMemories.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedDayFilter('custom')}
                className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold tabular-nums transition shrink-0 cursor-pointer ${
                  selectedDayFilter === 'custom'
                    ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                    : 'bg-white dark:bg-[#161618] text-zinc-700 dark:text-zinc-300 border border-zinc-200 dark:border-zinc-800'
                }`}
              >
                隨拍 ({unassignedMemories.length})
              </button>
            )}
            {trip.days.map((day) => {
              const countInDay = allMemories.filter((m) => m.dayNumber === day.dayNumber).length;
              return (
                <button
                  key={day.dayNumber}
                  type="button"
                  onClick={() => setSelectedDayFilter(day.dayNumber)}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold tabular-nums transition shrink-0 cursor-pointer ${
                    selectedDayFilter === day.dayNumber
                      ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
                      : 'bg-white dark:bg-[#161618] text-zinc-600 dark:text-zinc-400 border border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  D{day.dayNumber}{countInDay > 0 ? ` (${countInDay})` : ''}
                </button>
              );
            })}
          </div>
        )}

        {/* Optional World Footprint Coordinate Hint for Memory Trips missing GPS */}
        {trip.tripMode === 'memory' &&
          typeof trip.destinationLat !== 'number' &&
          !allMemories.some((m) => typeof m.lat === 'number' && typeof m.lng === 'number') && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-white dark:bg-[#161618] border border-[#E4E4E7] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                <MapPin className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400 shrink-0" />
                <span>
                  {lang === 'zh'
                    ? '補上城市座標後即可在地圖顯示。'
                    : 'Add city coordinates to pin this trip on the World Footprint Map.'}
                </span>
              </div>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleQuickLocateCity}
                  disabled={isLocatingCity}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-[#FAFAFA] dark:bg-slate-800 border border-[#E4E4E7] dark:border-slate-700 hover:border-teal-600 text-teal-700 dark:text-teal-300 font-bold text-[11px] flex items-center gap-1.5 shrink-0 self-start sm:self-auto transition cursor-pointer disabled:opacity-50"
                >
                  {isLocatingCity ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}
                  <span>{isLocatingCity ? '定位中...' : `定位「${trip.destination || trip.title}」`}</span>
                </button>
              )}
            </div>
          )}
      </div>

      {/* Global Cloud/Local Save Toast */}
      {saveSuccessToast && (
        <div
          className={`p-3 rounded-xl font-medium text-xs flex items-center justify-between gap-2 shadow-lg animate-in fade-in slide-in-from-top duration-200 ${
            toastTone === 'warning'
              ? 'bg-amber-950 text-amber-100 border border-amber-800/70'
              : 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {toastTone === 'warning' ? (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
            )}
            <span className="leading-snug">{toastMessage}</span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {toastActionTripId && onSelectTrip && (
              <button
                type="button"
                onClick={() => {
                  const target = toastActionTripId;
                  setSaveSuccessToast(false);
                  setToastActionTripId(null);
                  onSelectTrip(target);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 dark:bg-black/10 dark:hover:bg-black/20 font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer transition"
              >
                <span>前往查看</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSaveSuccessToast(false)}
              className="opacity-70 hover:opacity-100 p-1 rounded-lg cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* 2. Main Content Views */}
      {viewMode === 'itinerary' ? (
        /* ================= 2A. ITINERARY SPOTS CHECK-IN & RETROSPECTIVE VIEW ================= */
        <div className="space-y-4 pb-24">
          {/* Quiet Inline Visited/All Filter Row (No bulky progress bar or duplicate add button) */}
          {allSpots.length > 0 && (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="inline-flex items-center p-0.5 bg-zinc-100 dark:bg-zinc-900 rounded-lg text-xs font-medium">
                <button
                  type="button"
                  onClick={() => setFilterVisitedOnly(true)}
                  className={`min-h-[32px] px-3 py-1 rounded-md transition cursor-pointer flex items-center gap-1 text-[11px] font-mono tabular-nums ${
                    filterVisitedOnly
                      ? 'bg-white dark:bg-[#161618] text-zinc-950 dark:text-white font-semibold shadow-2xs'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  <Check className="w-3 h-3 stroke-[2.5]" />
                  <span>已造訪 ({visitedSpotsCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFilterVisitedOnly(false)}
                  className={`min-h-[32px] px-3 py-1 rounded-md transition cursor-pointer flex items-center gap-1 text-[11px] font-mono tabular-nums ${
                    !filterVisitedOnly
                      ? 'bg-white dark:bg-[#161618] text-zinc-950 dark:text-white font-semibold shadow-2xs'
                      : 'text-zinc-500 hover:text-zinc-900 dark:hover:text-white'
                  }`}
                >
                  <span>全部 ({allSpots.length})</span>
                </button>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {visitedSpotsCount}/{allSpots.length}
              </span>
            </div>
          )}

          {/* Unassigned / All-trip Custom Snapshots (honors selectedDayFilter) */}
          {unassignedMemories.length > 0 && (selectedDayFilter === 'all' || selectedDayFilter === 'custom') && (
            <div className="rounded-2xl bg-white dark:bg-[#161618] border border-zinc-200 dark:border-zinc-800 p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-[#E4E4E7] dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="w-8 h-8 rounded-xl bg-zinc-100 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 flex items-center justify-center">
                    <Camera className="w-4 h-4" />
                  </span>
                  <div>
                    <h4 className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>未歸類相片</span>
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">·</span>
                      <span className="text-xs font-mono tabular-nums text-zinc-600 dark:text-zinc-400 font-semibold">
                        {unassignedMemories.length} 張
                      </span>
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      未指定行程景點的相片
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {unassignedMemories.map((m) => {
                  const titleText = (m.spotTitle || m.location || '').trim();
                  const captionText = (m.caption || '').trim();
                  return (
                  <div
                    key={m.id}
                    className="p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900/60 border border-zinc-200/80 dark:border-zinc-800 flex items-center gap-3 group"
                  >
                    <div className="relative shrink-0">
                      <MediaImage
                        tripId={trip.id}
                        ownerId={trip.ownerId}
                        collabId={trip.collabId}
                        src={getPhotoWallSrc(m.imageUrl)}
                        alt={m.caption}
                        className="w-16 h-16 rounded-lg object-cover cursor-pointer transition-transform group-hover:scale-105"
                        onClick={() => setLightboxMemory(m)}
                      />
                      <div className="absolute top-1 right-1 z-10 scale-75 origin-top-right">
                        {renderSyncBadge(m)}
                      </div>
                    </div>
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {titleText || trip.destination}
                        </span>
                      </div>
                      {captionText && captionText !== titleText && (
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                          {captionText}
                        </p>
                      )}
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-0.5">
                        <span>{m.date ? formatMonthDaySlash(m.date) : '未歸類'}</span>
                        {canShowUploadAction && (confirmDeleteMemId === m.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteMemory(m.id)}
                              className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-semibold text-[10px] cursor-pointer"
                            >
                              刪除
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMemId(null)}
                              className="px-2 py-0.5 rounded-md bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-[10px] cursor-pointer"
                            >
                              取消
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => handleOpenEditMemory(m, e)}
                              className="px-1.5 py-0.5 rounded-md text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                            >
                              編輯
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMemId(m.id)}
                              className="px-1.5 py-0.5 rounded-md text-zinc-400 hover:text-rose-600 transition cursor-pointer"
                            >
                              刪除
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Days Loop (honors selectedDayFilter) */}
          {(selectedDayFilter === 'all'
            ? trip.days
            : selectedDayFilter === 'custom'
            ? []
            : trip.days.filter((d) => d.dayNumber === selectedDayFilter)
          ).map((day) => {
            const daySpots = day.items || [];
            const dayMemories = allMemories.filter((m) => m.dayNumber === day.dayNumber);
            const customDayMemories = dayMemories.filter((m) => !daySpots.some((s) => s.id === m.spotId));

            return (
              <div key={day.dayNumber} className="space-y-3">
                {/* Day Header */}
                <div className="flex items-center justify-between pb-1.5 border-b border-zinc-200/80 dark:border-zinc-800">
                  <div className="flex items-center gap-2">
                    <span className="font-mono tabular-nums font-semibold text-xs text-zinc-900 dark:text-zinc-100">
                      Day {day.dayNumber}
                    </span>
                    <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">·</span>
                    <span className="font-semibold text-sm text-zinc-800 dark:text-zinc-100">
                      {formatDateSlash(day.date)} ({getDayOfWeek(day.date, lang)})
                    </span>
                  </div>
                  {canShowUploadAction && (
                    <button
                      type="button"
                      onClick={() => {
                        setUploadSpotId('');
                        setIsCustomSpot(true);
                        setCustomDayNumber(day.dayNumber);
                        setCustomDate(day.date);
                        setShowUploadModal(true);
                      }}
                      className="min-h-[36px] px-2.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900 flex items-center gap-1 transition cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>新增相片</span>
                    </button>
                  )}
                </div>

                {/* Day Spots Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {daySpots.map((spot) => {
                    const spotMems = allMemories.filter((m) => m.spotId === spot.id);
                    const hasPhotos = spotMems.length > 0;
                    const isVisited = spot.completed || hasPhotos || !!spot.googlePhotosUrl;

                    if (filterVisitedOnly && !isVisited) {
                      return null;
                    }

                    if (hasPhotos) {
                      const firstPhoto = spotMems.find((m) => m.kind !== 'stamp') || spotMems[0];
                      const spotHasStamp = spotMems.some((m) => m.kind === 'stamp');
                      const isFirstStampOnly = firstPhoto.kind === 'stamp';
                      return (
                        <div
                          key={spot.id}
                          className="group rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 overflow-hidden hover:border-zinc-300 dark:hover:border-zinc-700 transition flex flex-col"
                        >
                          <div
                            className={`relative aspect-16/10 overflow-hidden cursor-pointer ${
                              isFirstStampOnly
                                ? 'passport-paper flex items-center justify-center p-3'
                                : 'bg-slate-100 dark:bg-slate-800'
                            }`}
                            onClick={() => setLightboxMemory(firstPhoto)}
                          >
                            <MediaImage
                              tripId={trip.id}
                              ownerId={trip.ownerId}
                              collabId={trip.collabId}
                              src={getPhotoWallSrc(firstPhoto.imageUrl)}
                              alt={spot.title}
                              className={
                                isFirstStampOnly
                                  ? `max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105 ${
                                      firstPhoto.stampBlend !== 'original' ? 'mix-blend-multiply' : ''
                                    }`
                                  : 'w-full h-full object-cover transition-transform duration-500 group-hover:scale-105'
                              }
                            />
                            <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                              {canEdit && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleToggleSpotCompleted(spot.id, e);
                                  }}
                                  className={`p-1.5 rounded-full backdrop-blur-md transition cursor-pointer ${
                                    spot.completed
                                      ? 'bg-emerald-600/90 text-white'
                                      : 'bg-black/50 text-white/80 hover:bg-black/70'
                                  }`}
                                  title={spot.completed ? '已造訪' : '標記造訪'}
                                >
                                  <Check className="w-3 h-3 stroke-[3]" />
                                </button>
                              )}
                              {spotHasStamp && (
                                <span
                                  className="px-2 py-0.5 rounded-full bg-[#9E2A2B]/90 text-white text-[10px] font-semibold inline-flex items-center gap-1 backdrop-blur-md"
                                  title={isZh ? '已收錄紀念章' : 'Commemorative stamp collected'}
                                >
                                  <Stamp className="w-2.5 h-2.5" />
                                  <span>{isZh ? '已蓋章' : 'Stamped'}</span>
                                </span>
                              )}
                            </div>
                            {/* Sync Status Badge (Click to force sync) */}
                            <div className="absolute top-2.5 right-2.5 z-10">
                              {renderSyncBadge(firstPhoto)}
                            </div>
                            <div className="absolute bottom-2.5 right-2.5 opacity-0 group-hover:opacity-100 transition p-1.5 rounded-xl bg-slate-900/70 text-white">
                              <ZoomIn className="w-3.5 h-3.5" />
                            </div>
                          </div>

                          {/* Multiple photos thumbnail strip */}
                          {spotMems.length > 1 && (
                            <div className="px-3.5 pt-2.5 space-y-2">
                              <div className="flex items-center gap-2">
                                {spotMems.slice(0, 3).map((pm) => (
                                  <div
                                    key={pm.id}
                                    className="relative w-12 h-12 rounded-lg overflow-hidden border-2 border-zinc-200 dark:border-zinc-700 hover:border-zinc-900 dark:hover:border-white cursor-pointer group/thumb shrink-0 transition"
                                    onClick={() => setLightboxMemory(pm)}
                                    title="放大相片"
                                  >
                                    <MediaImage
                                      tripId={trip.id}
                                      ownerId={trip.ownerId}
                                      collabId={trip.collabId}
                                      src={getPhotoWallSrc(pm.imageUrl)}
                                      alt=""
                                      className="w-full h-full object-cover group-hover/thumb:scale-110 transition"
                                    />
                                    <div className="absolute bottom-0.5 left-0.5 z-10 scale-75 origin-bottom-left">
                                      {renderSyncBadge(pm)}
                                    </div>
                                    {canShowUploadAction && (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setConfirmDeleteMemId(pm.id);
                                        }}
                                        className="absolute top-0.5 right-0.5 w-6 h-6 sm:w-5 sm:h-5 rounded bg-black/75 hover:bg-rose-600 text-white flex items-center justify-center transition opacity-90 sm:opacity-0 sm:pointer-events-none sm:group-hover/thumb:opacity-100 sm:group-hover/thumb:pointer-events-auto z-10 cursor-pointer"
                                        title="刪除"
                                      >
                                        <Trash2 className="w-3 h-3 text-rose-300 hover:text-white" />
                                      </button>
                                    )}
                                  </div>
                                ))}
                                {spotMems.length > 3 && (
                                  <button
                                    type="button"
                                    onClick={() => setLightboxMemory(spotMems[3])}
                                    className="w-12 h-12 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 hover:border-zinc-400 text-zinc-700 dark:text-zinc-200 font-mono font-semibold text-xs flex items-center justify-center shrink-0 transition cursor-pointer"
                                    title={`查看全部 ${spotMems.length} 張相片`}
                                  >
                                    +{spotMems.length - 3}
                                  </button>
                                )}
                              </div>
                              {spotMems.some((pm) => pm.id === confirmDeleteMemId) && (
                                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 text-[11px]">
                                  <span className="font-semibold text-rose-700 dark:text-rose-300">刪除此相片？</span>
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => confirmDeleteMemId && handleDeleteMemory(confirmDeleteMemId)}
                                      className="px-2.5 py-1 rounded-lg bg-rose-600 text-white font-bold cursor-pointer"
                                    >
                                      刪除
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMemId(null)}
                                      className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer"
                                    >
                                      取消
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          <div className="p-3.5 flex-1 flex flex-col justify-between space-y-2">
                            <div>
                              <h5 className="font-semibold text-xs text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5 truncate">
                                <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                                <span className="truncate">{spot.title}</span>
                              </h5>
                              {firstPhoto.caption && firstPhoto.caption.trim() !== spot.title.trim() && (
                                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-1 line-clamp-2">
                                  {firstPhoto.caption}
                                </p>
                              )}
                            </div>
                            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-[11px]">
                              <div className="flex items-center gap-2.5">
                                {canShowUploadAction && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setUploadSpotId(spot.id);
                                        setIsCustomSpot(false);
                                        setUploadGooglePhotosUrl(spot.googlePhotosUrl || firstPhoto.googlePhotosUrl || '');
                                        setShowUploadModal(true);
                                      }}
                                      className="text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white font-medium inline-flex items-center gap-1 transition cursor-pointer"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>管理相片</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => handleOpenEditMemory(firstPhoto, e)}
                                      className="text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white font-medium inline-flex items-center gap-1 transition cursor-pointer"
                                    >
                                      <Edit2 className="w-3 h-3" />
                                      <span>編輯</span>
                                    </button>
                                  </>
                                )}
                                {sanitizeExternalUrl(spot.googlePhotosUrl || firstPhoto.googlePhotosUrl) && (
                                  <a
                                    href={sanitizeExternalUrl(spot.googlePhotosUrl || firstPhoto.googlePhotosUrl)}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={(e) => e.stopPropagation()}
                                    className="text-zinc-600 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white font-medium inline-flex items-center gap-1 text-[11px] transition"
                                    title="開啟 Google 相簿原圖"
                                  >
                                    <ExternalLink className="w-3 h-3" />
                                    <span>相簿</span>
                                  </a>
                                )}
                              </div>
                              {canShowUploadAction && (
                                confirmDeleteMemId === firstPhoto.id ? (
                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteMemory(firstPhoto.id)}
                                      className="px-2 py-1 rounded-lg bg-rose-600 text-white font-bold text-[10px] cursor-pointer"
                                    >
                                      刪除
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMemId(null)}
                                      className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] cursor-pointer"
                                    >
                                      取消
                                    </button>
                                  </div>
                                ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteMemId(firstPhoto.id)}
                                      className="min-w-[44px] min-h-[44px] sm:min-w-[36px] sm:min-h-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                                      title="刪除主照"
                                    >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    }

                    // Spot with NO photos yet
                    if (spot.completed) {
                      // Visited spot without photos
                      return (
                        <div
                          key={spot.id}
                          onClick={() => {
                            if (canShowUploadAction) {
                              setUploadSpotId(spot.id);
                              setIsCustomSpot(false);
                              setUploadGooglePhotosUrl(spot.googlePhotosUrl || '');
                              setShowUploadModal(true);
                            }
                          }}
                          className={`rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 transition flex flex-col justify-between min-h-[130px] group bg-white dark:bg-[#161618] ${
                            canShowUploadAction ? 'hover:border-zinc-400 dark:hover:border-zinc-600 cursor-pointer' : ''
                          }`}
                        >
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400 font-medium">{spot.startTime || '已造訪'}</span>
                              {canEdit ? (
                                <button
                                  type="button"
                                  onClick={(e) => handleToggleSpotCompleted(spot.id, e)}
                                  className="p-1 rounded-lg text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition cursor-pointer"
                                  title="已造訪（點擊切換）"
                                >
                                  <CheckCircle2 className="w-4 h-4" />
                                </button>
                              ) : (
                                <CheckCircle2 className="w-4 h-4 text-zinc-900 dark:text-zinc-100" />
                              )}
                            </div>
                            <h5 className="font-semibold text-xs sm:text-sm text-zinc-950 dark:text-white transition">
                              {spot.title}
                            </h5>
                            {spot.locationName && (
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate flex items-center gap-1">
                                <MapPin className="w-3 h-3 shrink-0 opacity-70" />
                                <span className="truncate">{spot.locationName}</span>
                              </p>
                            )}
                          </div>
                          {canShowUploadAction && (
                            <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between text-xs text-zinc-700 dark:text-zinc-300 font-medium">
                              <span className="flex items-center gap-1 text-[11px]">
                                <Camera className="w-3.5 h-3.5" />
                                <span>新增相片</span>
                              </span>
                              <Plus className="w-3.5 h-3.5 text-zinc-400" />
                            </div>
                          )}
                        </div>
                      );
                    }

                    // Uncompleted spot (only shown when filterVisitedOnly is false)
                    return (
                      <div
                        key={spot.id}
                        className="rounded-2xl border border-zinc-200/70 dark:border-zinc-800/70 p-4 transition flex flex-col justify-between min-h-[130px] group bg-zinc-50/50 dark:bg-zinc-900/40 opacity-75 hover:opacity-100"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs text-slate-400">
                            <span className="font-mono text-[10px]">{spot.startTime || '行程安排'}</span>
                            {canEdit && (
                              <button
                                type="button"
                                onClick={(e) => handleToggleSpotCompleted(spot.id, e)}
                                className="p-1 rounded-lg text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                                title="標記造訪"
                              >
                                <Circle className="w-4 h-4 stroke-[1.5]" />
                              </button>
                            )}
                          </div>
                          <h5 className="font-bold text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                            {spot.title}
                          </h5>
                          {spot.locationName && (
                            <p className="text-[11px] text-slate-400 truncate flex items-center gap-1">
                              <MapPin className="w-3 h-3 shrink-0 opacity-70" />
                              <span className="truncate">{spot.locationName}</span>
                            </p>
                          )}
                        </div>
                        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={(e) => handleToggleSpotCompleted(spot.id, e)}
                              className="text-xs font-semibold text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-1 transition"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>造訪</span>
                            </button>
                          )}
                          {canShowUploadAction && (
                            <button
                              type="button"
                              onClick={() => {
                                setUploadSpotId(spot.id);
                                setIsCustomSpot(false);
                                setUploadGooglePhotosUrl(spot.googlePhotosUrl || '');
                                setShowUploadModal(true);
                              }}
                              className="text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white font-medium flex items-center gap-1 text-[11px] transition cursor-pointer"
                            >
                              <Camera className="w-3 h-3" />
                              <span>新增相片</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {filterVisitedOnly &&
                    daySpots.filter((s) => s.completed || allMemories.some((m) => m.spotId === s.id) || !!s.googlePhotosUrl).length === 0 &&
                    customDayMemories.length === 0 && (
                      <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200/60 dark:border-slate-800 text-center col-span-full">
                        <p className="text-xs text-slate-400">
                          尚無已造訪景點
                        </p>
                      </div>
                    )}
                </div>

                {/* Custom Day Memories */}
                {customDayMemories.length > 0 && (
                  <div className="pt-2">
                    <span className="text-[11px] font-semibold text-slate-400 block mb-2">
                      Day {day.dayNumber} 其他相片
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                      {customDayMemories.map((m) => {
                        const titleText = (m.spotTitle || m.location || '').trim();
                        const captionText = (m.caption || '').trim();
                        return (
                        <div
                          key={m.id}
                          className="p-3 rounded-xl bg-white dark:bg-[#161618] border border-zinc-200/80 dark:border-zinc-800 flex items-center gap-3 group"
                        >
                          <MediaImage
                            tripId={trip.id}
                            ownerId={trip.ownerId}
                            collabId={trip.collabId}
                            src={getPhotoWallSrc(m.imageUrl)}
                            alt={m.caption}
                            className="w-16 h-16 rounded-lg object-cover shrink-0 cursor-pointer"
                            onClick={() => setLightboxMemory(m)}
                          />
                          <div className="flex-1 min-w-0 space-y-1">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                {titleText || trip.destination}
                              </span>
                            </div>
                            {captionText && captionText !== titleText && (
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                                {captionText}
                              </p>
                            )}
                            <div className="flex items-center justify-between text-[11px] text-zinc-400">
                              <span>{m.date ? formatMonthDaySlash(m.date) : `Day ${day.dayNumber}`}</span>
                              {canShowUploadAction && (confirmDeleteMemId === m.id ? (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMemory(m.id)}
                                    className="px-2 py-0.5 rounded-md bg-rose-600 text-white font-semibold text-[10px] cursor-pointer"
                                  >
                                    刪除
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteMemId(null)}
                                    className="px-2 py-0.5 rounded-md bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-[10px] cursor-pointer"
                                  >
                                    取消
                                  </button>
                                </div>
                              ) : (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={(e) => handleOpenEditMemory(m, e)}
                                    className="px-1.5 py-0.5 rounded-md text-zinc-500 hover:text-zinc-950 dark:hover:text-white transition cursor-pointer"
                                  >
                                    編輯
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteMemId(m.id)}
                                    className="px-1.5 py-0.5 rounded-md text-zinc-400 hover:text-rose-600 transition cursor-pointer"
                                  >
                                    刪除
                                  </button>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : viewMode === 'stamps' ? (
        /* ================= 2S. ARCHIVAL COMMEMORATIVE STAMPS SPECIMEN GRID ================= */
        filteredStampMemories.length === 0 ? (
          <div className="px-6 py-20 text-center space-y-3 mb-24">
            <div className="w-12 h-12 rounded-2xl bg-stone-100 dark:bg-zinc-900 border border-stone-200 dark:border-zinc-800 text-[#9E2A2B] dark:text-rose-400 flex items-center justify-center mx-auto">
              <Stamp className="w-5 h-5" />
            </div>
            <h4 className="font-medium text-sm text-zinc-800 dark:text-zinc-200">
              {isZh ? '尚未收錄紀念章' : 'No commemorative stamps yet'}
            </h4>
            <p className="text-xs text-zinc-400 dark:text-zinc-500 max-w-xs mx-auto leading-relaxed">
              {isZh
                ? '拍下車站章、日本百名城／續百名城章或御朱印，可一鍵去紙底裁切，並自動收錄進旅行護照集章頁。'
                : 'Capture station stamps, Japan 100/Continued 100 Castle stamps, or Goshuin to clean paper backgrounds and display them in your Travel Passport.'}
            </p>
            {canShowUploadAction && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => handleTriggerUpload('', true, 'stamp')}
                  className="min-h-[38px] px-4 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
                >
                  <Stamp className="w-3.5 h-3.5" />
                  <span>{isZh ? '收錄紀念章' : 'Add Stamp'}</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3 pb-24">
            <div className="flex items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400 px-0.5">
              <span>
                {isZh
                  ? `已收錄 ${filteredStampMemories.length} 枚實體紀念章 · 同步顯示於「所有足跡 → 旅行護照」`
                  : `${filteredStampMemories.length} stamps collected · Synced to Travel Passport`}
              </span>
              {onOpenGlobalHub && (
                <button
                  type="button"
                  onClick={onOpenGlobalHub}
                  className="text-zinc-700 dark:text-zinc-300 hover:text-zinc-950 dark:hover:text-white font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <span>{isZh ? '開啟護照冊' : 'Open Passport'}</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
              {filteredStampMemories.map((mem) => {
                const headingText = (mem.location || mem.spotTitle || trip.destination || '').trim();
                const captionText = (mem.caption || '').trim();
                const showDistinctCaption = Boolean(captionText && captionText !== headingText);
                const cat =
                  mem.stampCategory ||
                  inferStampCategoryFromText(`${mem.spotTitle || ''} ${mem.location || ''} ${mem.caption || ''}`);
                const catMeta = STAMP_CATEGORY_META[cat];
                const isInkBlend = (mem.stampBlend || catMeta.defaultBlend) !== 'original';
                const matchedCastle = matchCastleFromText(
                  `${mem.spotTitle || ''} ${mem.location || ''} ${mem.caption || ''}`
                );

                return (
                  <div
                    key={mem.id}
                    className="group rounded-xl bg-white dark:bg-[#111113] border border-zinc-200/80 dark:border-zinc-800 overflow-hidden flex flex-col"
                  >
                    {/* Archival Specimen Paper Frame */}
                    <div
                      onClick={() => setLightboxMemory(mem)}
                      className="passport-paper relative aspect-square p-4 sm:p-5 flex items-center justify-center overflow-hidden cursor-pointer border-b border-stone-200/80 dark:border-zinc-800"
                    >
                      <MediaImage
                        tripId={trip.id}
                        ownerId={trip.ownerId}
                        collabId={trip.collabId}
                        src={getPhotoWallSrc(mem.imageUrl)}
                        alt={headingText}
                        loading="lazy"
                        className={`max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-[1.04] ${
                          isInkBlend ? 'mix-blend-multiply' : 'rounded-md shadow-xs'
                        }`}
                      />
                      <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-[5px] bg-stone-900/10 text-stone-700 text-[10px] font-mono font-semibold">
                        {isZh ? catMeta.shortZh : catMeta.labelEn}
                      </span>
                      <div className="absolute top-2 right-2 z-10">{renderSyncBadge(mem)}</div>
                    </div>

                    {/* Specimen Caption Footer */}
                    <div className="p-3 flex-1 flex flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-1.5">
                          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                            {headingText}
                          </span>
                          <span className="text-[10px] font-mono tabular-nums text-zinc-400 shrink-0">
                            {mem.date ? formatMonthDaySlash(mem.date) : mem.dayNumber ? `D${mem.dayNumber}` : ''}
                          </span>
                        </div>
                        {matchedCastle && (
                          <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1E3A5F]/10 dark:bg-sky-950/60 text-[#1E3A5F] dark:text-sky-300 text-[10px] font-mono font-semibold">
                            <span>#{String(matchedCastle.no).padStart(2, '0')}</span>
                            <span className="font-sans">{matchedCastle.nameZh}</span>
                            <span className="opacity-70 font-sans">
                              {matchedCastle.series === 'zoku100'
                                ? isZh ? '· 續百名城' : '· Cont.'
                                : isZh ? '· 百名城' : '· Top 100'}
                            </span>
                          </div>
                        )}
                        {showDistinctCaption && (
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-2">
                            {captionText}
                          </p>
                        )}
                      </div>

                      {canShowUploadAction && (
                        <div className="pt-1.5 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-end gap-1 text-xs">
                          {confirmDeleteMemId === mem.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleDeleteMemory(mem.id)}
                                className="px-2 py-0.5 rounded bg-rose-600 text-white font-semibold text-[11px] cursor-pointer"
                              >
                                刪除
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMemId(null)}
                                className="px-2 py-0.5 rounded bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[11px] cursor-pointer"
                              >
                                取消
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={(e) => handleOpenEditMemory(mem, e)}
                                className="px-2 py-0.5 rounded text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1 transition cursor-pointer text-[11px]"
                              >
                                <Edit2 className="w-3 h-3" />
                                <span>編輯</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMemId(mem.id)}
                                className="px-2 py-0.5 rounded text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1 transition cursor-pointer text-[11px]"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>刪除</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : filteredMemories.length === 0 ? (
        <div className="px-6 py-20 text-center space-y-3 mb-24">
          <h4 className="font-medium text-sm text-zinc-800 dark:text-zinc-200">
            {lang === 'zh' ? '尚無相片' : 'No photos yet'}
          </h4>
          <p className="text-xs text-zinc-400 dark:text-zinc-500 max-w-xs mx-auto leading-relaxed">
            {lang === 'zh'
              ? '上傳相片後會依拍攝時間與地點自動歸類到對應天數。'
              : 'Uploaded photos are sorted automatically by date and location.'}
          </p>
          {canShowUploadAction && (
            <div className="pt-1">
              <button
                type="button"
                onClick={() => handleTriggerUpload('', true)}
                className="min-h-[38px] px-4 py-1.5 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'zh' ? '上傳相片' : 'Add Photos'}</span>
              </button>
            </div>
          )}
        </div>
      ) : viewMode === 'gallery' ? (
        /* ================= 2A. APPLE PHOTOS STYLE GALLERY GRID ================= */
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4 pb-24">
          {filteredMemories.map((mem) => {
            const headingText = (mem.location || mem.spotTitle || trip.destination || '').trim();
            const captionText = (mem.caption || '').trim();
            const showDistinctCaption = Boolean(captionText && captionText !== headingText);
            return (
            <div
              key={mem.id}
              className="group rounded-xl bg-white dark:bg-[#111113] border border-zinc-200/80 dark:border-zinc-800 overflow-hidden transition flex flex-col"
            >
              {/* Image Container: Crisp Apple Photos square tile on mobile, 4:3 editorial on sm+ */}
              <div
                className="relative aspect-square sm:aspect-4/3 bg-zinc-100 dark:bg-zinc-900 overflow-hidden cursor-pointer"
                onClick={() => setLightboxMemory(mem)}
              >
                <MediaImage
                  tripId={trip.id}
                  ownerId={trip.ownerId}
                  collabId={trip.collabId}
                  src={getPhotoWallSrc(mem.imageUrl)}
                  alt={captionText || headingText}
                  className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
                  loading="lazy"
                />

                {/* Sync Status Badge (Click to force sync) */}
                <div className="absolute top-2 right-2 sm:top-3 sm:right-3 z-10">
                  {renderSyncBadge(mem)}
                </div>

                {/* Mobile Bottom Gradient Overlay (Apple Photos clean metadata) */}
                <div className="sm:hidden absolute inset-x-0 bottom-0 px-2.5 pt-6 pb-2 bg-gradient-to-t from-black/75 via-black/30 to-transparent pointer-events-none flex items-end justify-between gap-1.5 text-white">
                  <span className="text-[11px] font-bold truncate drop-shadow-xs">
                    {headingText}
                  </span>
                  {mem.dayNumber && (
                    <span className="text-[10px] font-mono tabular-nums font-bold px-1.5 py-0.5 rounded-md bg-black/45 backdrop-blur-xs shrink-0">
                      D{mem.dayNumber}
                    </span>
                  )}
                </div>

                {/* Desktop Quick Expand Icon */}
                <div className="hidden sm:block absolute bottom-3 right-3 opacity-0 group-hover:opacity-100 transition p-2 rounded-lg bg-zinc-950/75 text-white backdrop-blur-md">
                  <ZoomIn className="w-4 h-4" />
                </div>
              </div>

              {/* Mobile Minimal 1-Line Caption (Tap opens Lightbox with full Edit/Delete/Download) */}
              {showDistinctCaption && (
                <div
                  onClick={() => setLightboxMemory(mem)}
                  className="sm:hidden px-2.5 py-1.5 text-[11px] text-zinc-600 dark:text-zinc-300 truncate cursor-pointer"
                >
                  {captionText}
                </div>
              )}

              {/* Desktop / Tablet Editorial Caption & Action Footer */}
              <div className="hidden sm:flex p-3.5 flex-1 flex-col justify-between gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1 truncate min-w-0">
                      <MapPin className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      <span className="truncate">{headingText}</span>
                    </span>
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 font-mono tabular-nums shrink-0">
                      {mem.dayNumber && (
                        <span className="font-semibold text-zinc-600 dark:text-zinc-300">
                          D{mem.dayNumber}
                        </span>
                      )}
                      {mem.date && <span>{formatMonthDaySlash(mem.date)}</span>}
                    </div>
                  </div>

                  {showDistinctCaption && (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed line-clamp-2">
                      {captionText}
                    </p>
                  )}
                </div>

                {/* Card Action footer */}
                {canShowUploadAction && (
                  <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800/80 flex items-center justify-end text-xs">
                    {confirmDeleteMemId === mem.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDeleteMemory(mem.id)}
                          className="px-2.5 py-1 rounded-md bg-rose-600 text-white font-semibold text-[11px] cursor-pointer"
                        >
                          刪除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMemId(null)}
                          className="px-2 py-1 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-[11px] cursor-pointer"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={(e) => handleOpenEditMemory(mem, e)}
                          className="px-2 py-1 rounded-md text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-800/80 inline-flex items-center gap-1 transition cursor-pointer"
                          title="編輯相片資訊"
                        >
                          <Edit2 className="w-3 h-3" />
                          <span>編輯</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteMemId(mem.id)}
                          className="px-2 py-1 rounded-md text-zinc-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 inline-flex items-center gap-1 transition cursor-pointer"
                          title="刪除此相片"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>刪除</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
            );
          })}
        </div>
      ) : (
        /* ================= 2B. AUTHENTIC POLAROID STUDIO PRINT MODE ================= */
        <div id="polaroid-print-area">
          {/* Print Notice (Screen only) */}
          <div className="no-print p-4 rounded-2xl bg-[#FAFAFA] dark:bg-[#161618] border border-[#E4E4E7] dark:border-slate-800 text-slate-800 dark:text-slate-200 text-xs flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2.5">
              <Printer className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <div>
                <p className="font-bold">拍立得沖印模式</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  支援 A4、4×6 相片紙直接列印。
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handlePrintPolaroids}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-semibold text-xs shrink-0 cursor-pointer transition"
            >
              列印
            </button>
          </div>

          {/* Polaroid Cards Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 sm:gap-8 justify-items-center">
            {filteredMemories.map((mem, index) => (
              <div
                key={mem.id}
                className="polaroid-card w-full max-w-[290px] bg-[#fbfaf5] dark:bg-[#161618] p-3.5 pb-8 rounded-xs shadow-xl border border-[#E4E4E7] dark:border-slate-800 transition-transform duration-300 hover:scale-[1.02] flex flex-col relative group"
                style={{
                  transform: `rotate(${(index % 3 - 1) * 0.8}deg)`,
                }}
              >
                {/* Washi Tape / Retro Clip effect at top */}
                <div className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-16 h-5 bg-[#EAE6DC]/90 dark:bg-slate-700/80 border border-[#D8D3C6] dark:border-slate-600 backdrop-blur-xs rounded-xs shadow-2xs rotate-[-1deg] no-print" />

                {/* Photo Window (Square with film border effect) */}
                <div className="relative aspect-square w-full bg-slate-900 overflow-hidden rounded-xs border border-slate-300/40 dark:border-slate-800 shadow-inner">
                  <MediaImage
                    tripId={trip.id}
                    ownerId={trip.ownerId}
                    collabId={trip.collabId}
                    src={mem.imageUrl}
                    alt={mem.caption}
                    className="w-full h-full object-cover filter contrast-[1.04] saturate-[1.05]"
                  />

                  {/* Sync Status Badge (Click to force sync) */}
                  <div className="absolute top-2 left-2 z-10">
                    {renderSyncBadge(mem)}
                  </div>
                </div>

                {/* Polaroid Signature Bottom Margin with Authentic Handwritten Layout */}
                <div className="mt-4 px-1 space-y-1.5 text-center flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    {/* Spot Title in stylized title style */}
                    <h4 className="font-bold text-sm text-zinc-800 dark:text-zinc-100 tracking-tight leading-snug">
                      {mem.spotTitle || mem.location || trip.destination}
                    </h4>

                    {/* Handwritten Style Caption (skip when identical to spot title) */}
                    {mem.caption &&
                      mem.caption.trim() !== (mem.spotTitle || mem.location || trip.destination || '').trim() && (
                        <p className="text-xs text-zinc-600 dark:text-zinc-300 font-serif italic leading-relaxed px-1">
                          "{mem.caption}"
                        </p>
                      )}
                  </div>

                  {/* Bottom Meta & Watermark */}
                  <div className="pt-2 border-t border-[#ebe6da] dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-400 font-mono">
                    <span>
                      {mem.dayNumber ? `Day ${mem.dayNumber}` : 'Trip'} · {mem.date ? formatMonthDaySlash(mem.date) : ''}
                    </span>
                    <span className="font-medium tracking-wider text-[9px] text-zinc-400 dark:text-zinc-500">
                      Hiyori
                    </span>
                  </div>
                </div>

                {/* Floating delete button / inline confirm (screen only) */}
                {canShowUploadAction && (confirmDeleteMemId === mem.id ? (
                  <div className="no-print absolute inset-x-3 bottom-2 z-20 flex items-center justify-center gap-2 p-2 rounded-xl bg-slate-900/95 text-white shadow-lg">
                    <span className="text-[11px] font-bold">刪除此拍立得？</span>
                    <button
                      type="button"
                      onClick={() => handleDeleteMemory(mem.id)}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] cursor-pointer"
                    >
                      刪除
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMemId(null)}
                      className="px-2 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-200 text-[11px] cursor-pointer"
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteMemId(mem.id)}
                    className="no-print absolute top-2 right-2 z-20 opacity-90 sm:opacity-0 sm:pointer-events-none sm:group-hover:opacity-100 sm:group-hover:pointer-events-auto focus-visible:opacity-100 focus-visible:pointer-events-auto min-w-[40px] min-h-[40px] sm:min-w-[34px] sm:min-h-[34px] flex items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-rose-600 transition shadow-md cursor-pointer"
                    title="刪除"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ================= 3. UPLOAD MEMORY PHOTO MODAL (iOS Grouped Form Sheet) ================= */}
      {showUploadModal && canShowUploadAction && (
        <IosModalSheet
          variant="grouped"
          fullHeightOnMobile
          maxWidthClass="sm:max-w-lg"
          zIndexClass="z-[70]"
          disableBackdropClose={isSavingMemory || isProcessingImage}
          onClose={() => {
            if (!isSavingMemory && !isProcessingImage) {
              closeUploadModalAndCleanup();
            }
          }}
          ariaLabel={
            uploadKind === 'stamp'
              ? lang === 'zh' ? '收錄紀念章' : 'Add Stamp'
              : lang === 'zh' ? '新增相片' : 'Add Photo'
          }
        >
          <IosNavBar
            title={
              uploadKind === 'stamp'
                ? lang === 'zh' ? '收錄紀念章' : 'Add Stamp'
                : lang === 'zh' ? '新增相片' : 'Add Photo'
            }
            leftLabel="取消"
            leftDisabled={isSavingMemory || isProcessingImage}
            onLeftClick={() => {
              if (!isSavingMemory && !isProcessingImage) closeUploadModalAndCleanup();
            }}
            rightLabel={
              isSavingMemory
                ? saveUploadProgress
                  ? `${saveUploadProgress.label} ${saveUploadProgress.done}/${saveUploadProgress.total}`
                  : driveUploadProgress
                  ? `Drive ${driveUploadProgress.done}/${driveUploadProgress.total}`
                  : '儲存中...'
                : '儲存'
            }
            rightType="submit"
            rightFormId="memory-upload-form"
            rightLoading={isSavingMemory}
            rightDisabled={
              (uploadImagePreviews.length === 0 &&
                !sanitizeExternalUrl(uploadGooglePhotosUrl) &&
                !uploadCaption.trim()) ||
              isProcessingImage ||
              isSavingMemory
            }
          />

          <form
            id="memory-upload-form"
            onSubmit={handleSaveMemory}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 space-y-4 text-xs pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]"
          >
            {/* Kind Switcher: Travel Photo vs Commemorative Stamp */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 p-1 rounded-xl bg-zinc-200/75 dark:bg-zinc-900 gap-1">
                <button
                  type="button"
                  onClick={() => setUploadKind('photo')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    uploadKind === 'photo'
                      ? 'bg-white dark:bg-[#161618] text-zinc-950 dark:text-white shadow-2xs'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{isZh ? '旅遊相片' : 'Travel Photo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUploadKind('stamp')}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    uploadKind === 'stamp'
                      ? 'bg-white dark:bg-[#161618] text-zinc-950 dark:text-white shadow-2xs'
                      : 'text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  <Stamp className="w-3.5 h-3.5 text-[#9E2A2B] dark:text-rose-400" />
                  <span>{isZh ? '實體紀念章' : 'Commemorative Stamp'}</span>
                </button>
              </div>

              {uploadKind === 'stamp' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['station', 'castle', 'shrine', 'spot'] as StampCategory[]).map((cat) => {
                      const meta = STAMP_CATEGORY_META[cat];
                      const active = uploadStampCategory === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => {
                            setUploadStampCategory(cat);
                            setUploadStampCategoryTouched(true);
                            setUploadStampBlend(meta.defaultBlend);
                          }}
                          className={`min-h-[34px] px-2 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                            active
                              ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                              : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                          }`}
                        >
                          {isZh ? meta.labelZh : meta.labelEn}
                        </button>
                      );
                    })}
                  </div>
                  {(() => {
                    const spotObj =
                      !isCustomSpot && uploadSpotId
                        ? uploadTargetSpots.find((s) => s.spot.id === uploadSpotId)?.spot
                        : undefined;
                    const candidateText = `${spotObj?.title || ''} ${spotObj?.locationName || ''} ${customLocationName} ${uploadCaption}`;
                    const matched = matchCastleFromText(candidateText);
                    if (!matched) return null;
                    return (
                      <div className="px-3 py-2 rounded-xl bg-[#1E3A5F]/[0.08] dark:bg-sky-950/40 border border-[#1E3A5F]/25 dark:border-sky-800/60 text-[#1E3A5F] dark:text-sky-200 text-[11px] flex items-center justify-between gap-2">
                        <span>
                          {isZh
                            ? `自動連動旅行護照：#${matched.no} ${matched.nameZh}（${matched.series === 'zoku100' ? '續百名城' : '日本百名城'}）`
                            : `Auto-links to Passport: #${matched.no} ${matched.nameZh}`}
                        </span>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>

            {/* Photos Picker & Previews Group (Always first!) */}
            <IosInsetGroup header={uploadKind === 'stamp' ? (isZh ? '印章影像（可點擊修整裁切／去紙底）' : 'Stamp Image') : '相片'}>
              <div className="p-3.5 space-y-3">
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  className="hidden"
                />

                {/* Existing Spot Photos Management */}
                {!isCustomSpot &&
                  uploadSpotId &&
                  uploadTargetTrip.id === trip.id &&
                  (() => {
                    const currentSpot = uploadTargetSpots.find((s) => s.spot.id === uploadSpotId)?.spot;
                    const existingPhotos = currentSpot?.memoryPhotos || [];
                    if (existingPhotos.length === 0) return null;
                    return (
                      <div className="p-3 rounded-xl bg-[#FAFAFA] dark:bg-slate-800/60 border border-[#E4E4E7] dark:border-slate-700/80 space-y-2">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-slate-700 dark:text-slate-300">
                            已儲存照片 ({existingPhotos.length})
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          {existingPhotos.map((photoUrl, pIdx) => {
                            const isConfirming =
                              confirmDeleteSpotPhoto?.spotId === uploadSpotId &&
                              confirmDeleteSpotPhoto?.photoUrl === photoUrl;
                            return (
                              <div
                                key={pIdx}
                                className="relative aspect-square rounded-xl overflow-hidden border border-[#E4E4E7] dark:border-slate-700 group"
                              >
                                <MediaImage
                                  tripId={trip.id}
                                  ownerId={trip.ownerId}
                                  collabId={trip.collabId}
                                  src={photoUrl}
                                  alt=""
                                  className="w-full h-full object-cover"
                                />
                                {isConfirming ? (
                                  <div className="absolute inset-0 bg-slate-900/85 flex flex-col items-center justify-center gap-1.5 p-1.5 z-20">
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteExistingSpotPhoto(uploadSpotId, photoUrl)}
                                      className="w-full py-1 rounded-lg bg-rose-600 text-white font-bold text-[10px] cursor-pointer"
                                    >
                                      移除
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteSpotPhoto(null)}
                                      className="w-full py-1 rounded-lg bg-slate-700 text-slate-200 text-[10px] cursor-pointer"
                                    >
                                      取消
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteSpotPhoto({ spotId: uploadSpotId, photoUrl })}
                                    className="absolute top-1 right-1 w-8 h-8 rounded-lg bg-black/70 hover:bg-rose-600 text-white flex items-center justify-center transition z-10 cursor-pointer"
                                    title="移除此照片"
                                  >
                                    <Trash2 className="w-3.5 h-3.5 text-rose-300 hover:text-white" />
                                  </button>
                                )}
                                <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded-md bg-black/70 text-[9px] text-white font-mono tabular-nums">
                                  #{pIdx + 1}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}

                {/* Limit Warning Alert */}
                {uploadLimitWarning && (
                  <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-200 text-[11px] flex items-center gap-1.5">
                    <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    <span>{uploadLimitWarning}</span>
                  </div>
                )}

                {/* Smart Cross-Trip Mismatch Suggestion Banner */}
                {suggestedTripMatch && (
                  <div className="p-3 rounded-xl bg-zinc-100 dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 text-[11px] flex items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2 min-w-0">
                      <Compass className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-300 shrink-0 mt-0.5" />
                      <span className="leading-relaxed">
                        這批相片拍攝{suggestedTripMatch.reason === 'date' ? '日期' : '位置'}符合「
                        <strong className="font-semibold">{suggestedTripMatch.trip.title}</strong>」
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setUploadTargetTripId(suggestedTripMatch.trip.id);
                        setUploadSpotId('');
                        setCustomDayNumber('all');
                        setActiveUploadPicker('none');
                      }}
                      className="px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 font-semibold text-[11px] shrink-0 cursor-pointer transition"
                    >
                      改存至此旅程
                    </button>
                  </div>
                )}

                {/* Previews Grid or Upload Dropzone */}
                {uploadImagePreviews.length > 0 ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-2 max-h-64 overflow-y-auto pr-0.5">
                      {uploadImagePreviews.map((preview, idx) => {
                        const matchInfo = isCustomSpot ? matchPhotoToTrip(preview, uploadTargetTrip) : null;
                        const badgeText = matchInfo?.matchedSpot
                          ? `D${matchInfo.matchedDayNumber || ''}·${matchInfo.matchedSpot.title}`
                          : matchInfo?.matchedDayNumber
                          ? `D${matchInfo.matchedDayNumber} · ${preview.takenDate.slice(5)}`
                          : preview.hasExifDate
                          ? preview.takenDate.slice(5)
                          : '';
                        return (
                          <div
                            key={preview.id}
                            className={`relative aspect-square rounded-xl overflow-hidden border border-zinc-300 dark:border-zinc-700 group ${
                              uploadKind === 'stamp'
                                ? 'passport-paper flex items-center justify-center p-2'
                                : 'bg-zinc-100 dark:bg-zinc-900'
                            }`}
                          >
                            <img
                              src={preview.compressedDataUrl}
                              alt={`預覽 ${idx + 1}`}
                              className={
                                uploadKind === 'stamp'
                                  ? `max-h-full max-w-full object-contain ${
                                      uploadStampBlend === 'ink' ? 'mix-blend-multiply' : ''
                                    }`
                                  : 'w-full h-full object-cover'
                              }
                            />
                            <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-zinc-950/80 text-[9px] text-white font-semibold font-mono tabular-nums">
                              #{idx + 1}
                            </span>
                            {uploadKind === 'stamp' ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setStampLabTarget({
                                    source: 'upload',
                                    index: idx,
                                    sourceUrl: preview.originalSourceDataUrl || preview.compressedDataUrl,
                                    titleHint: customLocationName || uploadTargetTrip.destination,
                                  })
                                }
                                className="absolute bottom-1 left-1 right-1 py-1 px-1.5 rounded-md bg-zinc-950/85 hover:bg-zinc-900 text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition"
                              >
                                <Crop className="w-3 h-3" />
                                <span>{isZh ? '修整去紙底' : 'Refine'}</span>
                              </button>
                            ) : (
                              badgeText && (
                                <span
                                  className={`absolute bottom-1 left-1 right-1 px-1.5 py-0.5 rounded-md text-[9px] font-mono tabular-nums flex items-center gap-1 truncate ${
                                    matchInfo?.dateOutsideTrip
                                      ? 'bg-amber-950/90 text-amber-200'
                                      : 'bg-zinc-950/80 text-white'
                                  }`}
                                  title={badgeText}
                                >
                                  {(preview.hasGps || matchInfo?.matchedSpot) && (
                                    <MapPin className="w-2.5 h-2.5 shrink-0 opacity-80" />
                                  )}
                                  <span className="truncate">{badgeText}</span>
                                </span>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => handleRemovePreview(idx)}
                              className="absolute top-1 right-1 w-8 h-8 sm:w-6 sm:h-6 flex items-center justify-center rounded-full bg-zinc-950/80 text-white hover:bg-rose-600 transition cursor-pointer"
                              title="移除此張"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}

                      {(() => {
                        const curSpot =
                          !isCustomSpot && uploadSpotId
                            ? uploadTargetSpots.find((s) => s.spot.id === uploadSpotId)?.spot
                            : null;
                        const existingCount = curSpot?.memoryPhotos?.length || 0;
                        const cap = isCustomSpot ? 24 : 3;
                        const total = (isCustomSpot ? 0 : existingCount) + uploadImagePreviews.length;
                        if (total < cap) {
                          return (
                            <div
                              onClick={() => !isProcessingImage && fileInputRef.current?.click()}
                              className="aspect-square rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 bg-zinc-50 dark:bg-zinc-900 flex flex-col items-center justify-center p-2 text-center cursor-pointer transition hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              {isProcessingImage && uploadBatchProgress ? (
                                <>
                                  <Loader2 className="w-5 h-5 text-zinc-600 dark:text-zinc-300 animate-spin mb-1" />
                                  <span className="text-[10px] font-semibold font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                                    {uploadBatchProgress.done}/{uploadBatchProgress.total}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-5 h-5 text-zinc-500 dark:text-zinc-400 mb-1" />
                                  <span className="text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
                                    新增相片
                                  </span>
                                </>
                              )}
                            </div>
                          );
                        }
                        return null;
                      })()}
                    </div>

                    {/* Auto-match Summary Strip (helps user verify EXIF day & GPS spot matching before Save) */}
                    {isCustomSpot && (() => {
                      const matches = uploadImagePreviews.map((p) => matchPhotoToTrip(p, uploadTargetTrip));
                      const spotMatched = matches.filter((m) => Boolean(m.matchedSpot)).length;
                      const dayMatched = matches.filter((m) => Boolean(m.matchedDayNumber)).length;
                      const outsideCount = matches.filter((m) => m.dateOutsideTrip).length;
                      if (spotMatched === 0 && dayMatched === 0 && outsideCount === 0) return null;
                      return (
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {dayMatched > 0 && (
                            <span>自動歸類 {dayMatched}/{uploadImagePreviews.length} 張至對應天數</span>
                          )}
                          {spotMatched > 0 && (
                            <span>· GPS 自動匹配 {spotMatched} 處景點</span>
                          )}
                          {outsideCount > 0 && (
                            <span className="text-amber-600 dark:text-amber-400">
                              · {outsideCount} 張日期超出「{uploadTargetTrip.title}」
                            </span>
                          )}
                        </div>
                      );
                    })()}

                    <div className="flex items-center justify-between text-[11px]">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={(() => {
                          if (isProcessingImage) return true;
                          const curSpot =
                            !isCustomSpot && uploadSpotId
                              ? uploadTargetSpots.find((s) => s.spot.id === uploadSpotId)?.spot
                              : null;
                          const existingCount = curSpot?.memoryPhotos?.length || 0;
                          const cap = isCustomSpot ? 24 : 3;
                          return (isCustomSpot ? 0 : existingCount) + uploadImagePreviews.length >= cap;
                        })()}
                        className="min-h-[36px] text-zinc-800 dark:text-zinc-200 font-semibold hover:underline disabled:opacity-40 disabled:hover:no-underline cursor-pointer"
                      >
                        {isProcessingImage && uploadBatchProgress
                          ? `正在讀取拍攝日期與 GPS (${uploadBatchProgress.done}/${uploadBatchProgress.total})...`
                          : `＋ 挑選更多照片 (${uploadImagePreviews.length}/${isCustomSpot ? 24 : 3})`}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setUploadImagePreviews([]);
                          setUploadLimitWarning(null);
                        }}
                        className="min-h-[36px] text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                      >
                        清空已選
                      </button>
                    </div>
                  </div>
                ) : (
                  (() => {
                    const curSpot =
                      !isCustomSpot && uploadSpotId
                        ? uploadTargetSpots.find((s) => s.spot.id === uploadSpotId)?.spot
                        : null;
                    const existingCount = curSpot?.memoryPhotos?.length || 0;
                    if (!isCustomSpot && uploadSpotId && existingCount >= 3) {
                      return (
                        <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-center space-y-1">
                          <p className="font-semibold text-zinc-800 dark:text-zinc-200 text-xs flex items-center justify-center gap-1.5">
                            <Check className="w-3.5 h-3.5 text-zinc-600 dark:text-zinc-300" />
                            <span>景點相片已達 3 張上限</span>
                          </p>
                          <p className="text-[11px] text-zinc-500">
                            可在下方更新說明或 Google 相簿連結。
                          </p>
                        </div>
                      );
                    }
                    return (
                      <button
                        type="button"
                        onClick={() => !isProcessingImage && fileInputRef.current?.click()}
                        onDragOver={(e) => {
                          e.preventDefault();
                          if (!isProcessingImage) setIsDraggingUpload(true);
                        }}
                        onDragLeave={() => setIsDraggingUpload(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setIsDraggingUpload(false);
                          if (isProcessingImage) return;
                          const droppedFiles = Array.from(e.dataTransfer?.files || []);
                          if (droppedFiles.length > 0) {
                            processUploadFiles(droppedFiles);
                          }
                        }}
                        className={`w-full py-7 rounded-xl border flex flex-col items-center justify-center p-5 text-center cursor-pointer transition ${
                          isDraggingUpload
                            ? 'border-zinc-900 dark:border-white bg-zinc-100 dark:bg-zinc-800/90'
                            : 'border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 bg-zinc-50/80 dark:bg-zinc-900/60 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60'
                        }`}
                      >
                        <div className="w-10 h-10 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 flex items-center justify-center mb-2">
                          {isProcessingImage ? <Loader2 className="w-5 h-5 animate-spin" /> : <Camera className="w-5 h-5" />}
                        </div>
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100 text-xs">
                          {isProcessingImage && uploadBatchProgress
                            ? `讀取 EXIF 中 (${uploadBatchProgress.done}/${uploadBatchProgress.total})...`
                            : isProcessingImage
                            ? '相片處理中...'
                            : isDraggingUpload
                            ? '放開即可匯入相片'
                            : isCustomSpot
                            ? '選擇或拖曳相片（最多 24 張）'
                            : '選擇或拖曳相片'}
                        </p>
                      </button>
                    );
                  })()
                )}
              </div>
            </IosInsetGroup>

            {/* Association Mode & Spot/Day Selection Group */}
            <IosInsetGroup header="時間與地點">
              {editableTrips.length > 1 && (
                <IosDisclosureRow
                  label="目標旅程"
                  value={uploadTargetTrip.title}
                  valueAccent={uploadTargetTrip.id !== trip.id}
                  expanded={activeUploadPicker === 'trip'}
                  onToggle={() => setActiveUploadPicker((prev) => (prev === 'trip' ? 'none' : 'trip'))}
                >
                  <div className="max-h-48 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800">
                    {editableTrips.map((tr) => (
                      <IosCheckmarkRow
                        key={tr.id}
                        label={tr.title}
                        subtitle={`${tr.destination} · ${formatDateSlash(tr.startDate)}`}
                        selected={uploadTargetTrip.id === tr.id}
                        onSelect={() => {
                          setUploadTargetTripId(tr.id);
                          setUploadSpotId('');
                          setCustomDayNumber('all');
                          setActiveUploadPicker('none');
                        }}
                      />
                    ))}
                  </div>
                </IosDisclosureRow>
              )}

              {/* iOS Segmented Mode Switcher */}
              <div className="px-3.5 py-2.5">
                <div className="grid grid-cols-2 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomSpot(false);
                      setActiveUploadPicker('none');
                      const matched = uploadSpotId ? uploadTargetSpots.find((s) => s.spot.id === uploadSpotId) : null;
                      const existingCount = matched?.spot.memoryPhotos?.length || 0;
                      const maxAllowed = Math.max(0, 3 - existingCount);
                      if (uploadImagePreviews.length > maxAllowed) {
                        setUploadImagePreviews((prev) => prev.slice(0, maxAllowed));
                        setUploadLimitWarning(
                          `單一行程景點最多保留 3 張相片，已保留前 ${maxAllowed} 張（大量相片請改用「自訂地點」）。`
                        );
                      }
                    }}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      !isCustomSpot
                        ? 'bg-white dark:bg-[#161618] text-zinc-950 dark:text-white shadow-2xs'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    <Route className="w-3.5 h-3.5" />
                    <span>行程景點</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomSpot(true);
                      setUploadSpotId('');
                      setActiveUploadPicker('none');
                    }}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                      isCustomSpot
                        ? 'bg-white dark:bg-[#161618] text-zinc-950 dark:text-white shadow-2xs'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    <span>自訂地點</span>
                  </button>
                </div>
              </div>

              {!isCustomSpot ? (
                <IosDisclosureRow
                  label="對應行程景點"
                  value={(() => {
                    if (!uploadSpotId) return '不指定景點';
                    const matched = uploadTargetSpots.find((s) => s.spot.id === uploadSpotId);
                    return matched ? `Day ${matched.dayNumber} · ${matched.spot.title}` : '不指定景點';
                  })()}
                  valueAccent={Boolean(uploadSpotId)}
                  expanded={activeUploadPicker === 'spot'}
                  onToggle={() => setActiveUploadPicker((prev) => (prev === 'spot' ? 'none' : 'spot'))}
                >
                  <div className="max-h-56 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800">
                    <IosCheckmarkRow
                      label="不指定景點"
                      selected={!uploadSpotId}
                      onSelect={() => {
                        setUploadSpotId('');
                        setActiveUploadPicker('none');
                      }}
                    />
                    {uploadTargetSpots.map((item) => (
                      <IosCheckmarkRow
                        key={item.spot.id}
                        label={item.spot.title}
                        subtitle={`Day ${item.dayNumber} · ${formatMonthDaySlash(item.date)}`}
                        selected={uploadSpotId === item.spot.id}
                        onSelect={() => {
                          setUploadSpotId(item.spot.id);
                          setActiveUploadPicker('none');
                        }}
                      />
                    ))}
                  </div>
                </IosDisclosureRow>
              ) : (
                <>
                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 min-h-[48px]">
                    <label
                      htmlFor="mem-custom-loc"
                      className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 shrink-0"
                    >
                      拍攝地點
                    </label>
                    <input
                      id="mem-custom-loc"
                      type="text"
                      value={customLocationName}
                      onChange={(e) => setCustomLocationName(e.target.value)}
                      placeholder="留空將自動依 GPS 匹配景點"
                      className="flex-1 min-w-0 text-right bg-transparent text-[16px] sm:text-xs font-medium text-zinc-900 dark:text-white outline-none placeholder:text-zinc-400"
                    />
                  </div>

                  <IosDisclosureRow
                    label="歸屬日程天數"
                    value={(() => {
                      if (customDayNumber === 'all') return '自動依照片日期 / 全行程';
                      const matchedDay = (uploadTargetTrip.days || []).find((d) => d.dayNumber === customDayNumber);
                      return matchedDay
                        ? `Day ${matchedDay.dayNumber} (${formatMonthDaySlash(matchedDay.date)})`
                        : `Day ${customDayNumber}`;
                    })()}
                    valueAccent={customDayNumber !== 'all'}
                    expanded={activeUploadPicker === 'day'}
                    onToggle={() => setActiveUploadPicker((prev) => (prev === 'day' ? 'none' : 'day'))}
                  >
                    <div className="max-h-52 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800">
                      <IosCheckmarkRow
                        label="自動依照片日期 / 全行程"
                        subtitle="多天批次上傳時自動對應行程天數"
                        selected={customDayNumber === 'all'}
                        onSelect={() => {
                          setCustomDayNumber('all');
                          setActiveUploadPicker('none');
                        }}
                      />
                      {(uploadTargetTrip.days || []).map((d) => (
                        <IosCheckmarkRow
                          key={d.dayNumber}
                          label={`Day ${d.dayNumber} (${formatMonthDaySlash(d.date)})`}
                          selected={customDayNumber === d.dayNumber}
                          onSelect={() => {
                            setCustomDayNumber(d.dayNumber);
                            setActiveUploadPicker('none');
                          }}
                        />
                      ))}
                    </div>
                  </IosDisclosureRow>

                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 min-h-[48px]">
                    <label
                      htmlFor="mem-custom-date"
                      className="text-xs font-semibold text-slate-600 dark:text-slate-400 shrink-0"
                    >
                      拍攝日期
                    </label>
                    <input
                      id="mem-custom-date"
                      type="date"
                      value={customDate}
                      onChange={(e) => setCustomDate(e.target.value)}
                      className="bg-transparent text-right text-[16px] sm:text-xs font-mono tabular-nums text-slate-900 dark:text-white outline-none"
                    />
                  </div>
                </>
              )}
            </IosInsetGroup>

            {/* Caption & Google Photos URL Group */}
            <IosInsetGroup header="相片備註">
              <div className="px-4 py-3 space-y-1.5">
                <label
                  htmlFor="mem-caption"
                  className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400"
                >
                  文字說明
                </label>
                <textarea
                  id="mem-caption"
                  rows={2}
                  value={uploadCaption}
                  onChange={(e) => setUploadCaption(e.target.value)}
                  placeholder="寫下拍攝地點或備註..."
                  className="w-full bg-transparent text-[16px] sm:text-xs text-slate-900 dark:text-white outline-none resize-none placeholder:text-slate-400 leading-relaxed"
                />
              </div>

              <div className="px-4 py-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="mem-gphoto-url"
                    className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400"
                  >
                    Google 相簿連結（選填）
                  </label>
                  {sanitizeExternalUrl(uploadGooglePhotosUrl) && (
                    <a
                      href={sanitizeExternalUrl(uploadGooglePhotosUrl)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 font-semibold"
                    >
                      <span>開啟連結</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
                <input
                  id="mem-gphoto-url"
                  type="text"
                  inputMode="url"
                  value={uploadGooglePhotosUrl}
                  onChange={(e) => setUploadGooglePhotosUrl(e.target.value)}
                  placeholder="https://photos.app.goo.gl/..."
                  className="w-full bg-transparent text-[16px] sm:text-xs text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
                />
              </div>
            </IosInsetGroup>
            {/* Honest Storage Destination Footer */}
            {(() => {
              const externalHostActive = isExternalCloudImageHostReady(imageHostConfig);
              return (
                <div className="px-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <HardDrive className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {externalHostActive
                        ? imageHostConfig.provider === 'cloudinary'
                          ? 'Cloudinary 原圖託管 · 跨裝置原畫質'
                          : 'Cloudflare R2 原圖託管 · 跨裝置原畫質'
                        : !currentUser
                        ? '本機模式（原圖保存於本機）'
                        : driveConnected
                        ? 'Google Drive 已連線 · 保留原圖'
                        : '雲端同步 2K · 本機保留原圖'}
                    </span>
                  </div>
                  {!externalHostActive && !currentUser ? (
                    <button
                      type="button"
                      onClick={loginWithGoogle}
                      className="text-zinc-800 dark:text-zinc-200 font-semibold hover:underline cursor-pointer shrink-0"
                    >
                      登入備份
                    </button>
                  ) : !externalHostActive && !driveConnected ? (
                    <button
                      type="button"
                      disabled={isConnectingDrive}
                      onClick={async () => {
                        setIsConnectingDrive(true);
                        try {
                          const token = await connectGoogleDrive();
                          const ok = Boolean(token) || hasDriveAccessToken();
                          setDriveConnected(ok);
                          if (!ok) {
                            setUploadLimitWarning('Google Drive 未完成授權，原圖將保留於本機。');
                          }
                        } finally {
                          setIsConnectingDrive(false);
                        }
                      }}
                      className="text-zinc-800 dark:text-zinc-200 font-semibold hover:underline cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {isConnectingDrive ? '授權中...' : '連線 Drive 原圖'}
                    </button>
                  ) : null}
                </div>
              );
            })()}
          </form>
        </IosModalSheet>
      )}

      {/* ================= 4. FULLSCREEN LIGHTBOX PREVIEW (Portaled) ================= */}
      {lightboxMemory && typeof document !== 'undefined' && createPortal(
        <div
          data-hiyori-lightbox="true"
          className="fixed inset-0 z-[95] flex items-center justify-center px-2 sm:p-6 pt-[max(0.75rem,env(safe-area-inset-top,0px))] pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] bg-black/95 backdrop-blur-md animate-in fade-in duration-150"
          onClick={() => {
            setLightboxMemory(null);
            setConfirmDeleteMemId(null);
          }}
          onTouchStart={(e) => e.stopPropagation()}
          onTouchEnd={(e) => e.stopPropagation()}
        >
          <div
            className="max-w-5xl w-full bg-[#111113] rounded-2xl overflow-hidden shadow-2xl border border-zinc-800 flex flex-col max-h-full sm:max-h-[94dvh]"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={handleLightboxTouchStart}
            onTouchEnd={handleLightboxTouchEnd}
          >
            {/* Dedicated Top Header Bar — Never overlaps the photo frame */}
            <div className="px-3.5 sm:px-4 py-2.5 bg-[#111113] border-b border-zinc-800/80 flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                {lightboxPlaylist.length > 1 && currentLightboxIndex >= 0 && (
                  <span className="text-xs font-mono tabular-nums text-zinc-400 shrink-0">
                    {currentLightboxIndex + 1} / {lightboxPlaylist.length}
                  </span>
                )}
                {renderSyncBadge(lightboxMemory)}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {canShowUploadAction && (
                  <button
                    type="button"
                    onClick={() => handleOpenEditMemory(lightboxMemory)}
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 hover:text-white text-xs font-medium transition flex items-center gap-1.5 border border-zinc-800 cursor-pointer"
                    title="編輯相片說明、地點與日期"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">編輯資訊</span>
                  </button>
                )}
                {sanitizeExternalUrl(lightboxMemory.googlePhotosUrl || trip.googlePhotosAlbumUrl) && (
                  <a
                    href={sanitizeExternalUrl(lightboxMemory.googlePhotosUrl || trip.googlePhotosAlbumUrl)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-zinc-200 hover:text-white text-xs font-medium transition flex items-center gap-1.5 border border-zinc-800"
                    title="開啟 Google 相簿"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Google 相簿</span>
                  </a>
                )}
                {canShowUploadAction && (
                  confirmDeleteMemId === lightboxMemory.id ? (
                    <div className="flex items-center gap-1.5 bg-zinc-900 px-2 py-1 rounded-lg border border-rose-500/40">
                      <button
                        type="button"
                        onClick={() => handleDeleteMemory(lightboxMemory.id)}
                        className="min-h-[28px] px-2.5 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold cursor-pointer"
                      >
                        刪除
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteMemId(null)}
                        className="min-h-[28px] px-2 py-0.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteMemId(lightboxMemory.id)}
                      className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-rose-400 hover:bg-zinc-900 transition cursor-pointer"
                      title="刪除此相片"
                      aria-label="刪除此相片"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )
                )}
                <button
                  type="button"
                  onClick={() => {
                    setLightboxMemory(null);
                    setConfirmDeleteMemId(null);
                  }}
                  className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 transition cursor-pointer"
                  title="關閉 (Esc)"
                  aria-label="關閉"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Quick Inline Edit Bar for Google Photos URL */}
            {isEditingLightboxUrl && (
              <div className="p-3 bg-zinc-900 border-b border-zinc-800 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                <input
                  type="url"
                  value={lightboxEditUrl}
                  onChange={(e) => setLightboxEditUrl(e.target.value)}
                  placeholder="貼上 Google 相簿分享或原始照片連結 (如 https://photos.app.goo.gl/...)"
                  className="flex-1 min-h-[40px] px-3 py-1.5 rounded-lg bg-zinc-950 border border-zinc-700 text-white text-[16px] sm:text-xs outline-none focus:border-zinc-400 placeholder:text-zinc-500"
                />
                <div className="flex items-center gap-2 justify-end">
                  <button
                    type="button"
                    onClick={handleSaveLightboxGoogleUrl}
                    className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 text-xs font-semibold transition flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>儲存連結</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsEditingLightboxUrl(false)}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs transition cursor-pointer"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {/* Main Image Area with Prev/Next Controls — 100% Unobstructed */}
            <div className="relative flex-1 bg-black flex items-center justify-center overflow-hidden min-h-[280px] py-2 select-none">
              {/* Prev Button */}
              {lightboxPlaylist.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handlePrevLightbox();
                  }}
                  className="absolute left-2 sm:left-4 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-zinc-900/75 hover:bg-zinc-800 text-white flex items-center justify-center transition active:scale-95 border border-white/10 cursor-pointer"
                  title="上一張"
                  aria-label="上一張"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              {/* Display Drive Original -> Local Lossless Original -> Google Photos URL -> 2K WebP / External Full-Res */}
              {(() => {
                const isStampView = lightboxMemory.kind === 'stamp';
                const isInkStamp = isStampView && lightboxMemory.stampBlend !== 'original';
                const wrapClass = isStampView
                  ? 'passport-paper relative flex items-center justify-center max-h-[66vh] sm:max-h-[68vh] p-5 sm:p-8 rounded-2xl border border-stone-300/70 shadow-2xl mx-3'
                  : 'relative flex items-center justify-center max-h-[68vh] sm:max-h-[70vh] px-2';
                const imgClass = isStampView
                  ? `max-h-[56vh] sm:max-h-[58vh] w-auto max-w-[78vw] sm:max-w-[520px] object-contain pointer-events-none ${
                      isInkStamp ? 'mix-blend-multiply' : 'rounded-lg'
                    }`
                  : 'max-h-[68vh] sm:max-h-[70vh] w-auto max-w-full object-contain pointer-events-none';

                if (driveOriginalUrl) {
                  return (
                    <div className={wrapClass}>
                      <MediaImage
                        tripId={trip.id}
                        ownerId={trip.ownerId}
                        collabId={trip.collabId}
                        src={driveOriginalUrl}
                        alt={lightboxMemory.caption}
                        className={imgClass}
                      />
                    </div>
                  );
                }
                if (localOriginalInfo?.canDisplayInImg && !localOriginalFailed) {
                  return (
                    <div className={wrapClass}>
                      <img
                        src={localOriginalInfo.url}
                        alt={lightboxMemory.caption}
                        onError={() => setLocalOriginalFailed(true)}
                        className={imgClass}
                      />
                    </div>
                  );
                }
                if (sanitizeExternalUrl(lightboxMemory.googlePhotosUrl) && !lightboxHighResFailed) {
                  return (
                    <div className={wrapClass}>
                      <MediaImage
                        tripId={trip.id}
                        ownerId={trip.ownerId}
                        collabId={trip.collabId}
                        src={sanitizeExternalUrl(lightboxMemory.googlePhotosUrl)!}
                        alt={lightboxMemory.caption}
                        onError={() => setLightboxHighResFailed(true)}
                        className={imgClass}
                      />
                    </div>
                  );
                }
                return (
                  <div className={wrapClass}>
                    <MediaImage
                      tripId={trip.id}
                      ownerId={trip.ownerId}
                      collabId={trip.collabId}
                      src={lightboxMemory.imageUrl}
                      alt={lightboxMemory.caption}
                      className={imgClass}
                    />
                  </div>
                );
              })()}

              {/* Next Button */}
              {lightboxPlaylist.length > 1 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleNextLightbox();
                  }}
                  className="absolute right-2 sm:right-4 z-10 w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-zinc-900/75 hover:bg-zinc-800 text-white flex items-center justify-center transition active:scale-95 border border-white/10 cursor-pointer"
                  title="下一張"
                  aria-label="下一張"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>

            {/* Thumbnail Strip for Multi-Photo Switching */}
            {lightboxPlaylist.length > 1 && (
              <div className="px-4 py-2 bg-[#0A0A0B] border-t border-zinc-800/80 flex items-center justify-center gap-2 overflow-x-auto shrink-0">
                {lightboxPlaylist.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxMemory(m);
                    }}
                    className={`relative w-11 h-11 rounded-lg overflow-hidden shrink-0 transition border-2 cursor-pointer ${
                      m.id === lightboxMemory.id
                        ? 'border-white scale-105'
                        : 'border-transparent opacity-50 hover:opacity-90'
                    }`}
                  >
                    <MediaImage tripId={trip.id} ownerId={trip.ownerId} collabId={trip.collabId} src={m.imageUrl} alt="" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            )}

            {/* Caption & Info Bar */}
            {(() => {
              const headingText = (lightboxMemory.spotTitle || lightboxMemory.location || trip.destination || '').trim();
              const captionText = (lightboxMemory.caption || '').trim();
              const showDistinctCaption = Boolean(captionText && captionText !== headingText);
              const isExternalDirectHost =
                Boolean(lightboxMemory.imageUrl) &&
                !isMediaRef(lightboxMemory.imageUrl) &&
                /^https?:\/\//i.test(lightboxMemory.imageUrl);
              const hasActiveOriginal = Boolean(
                driveOriginalUrl ||
                  (localOriginalInfo?.canDisplayInImg && !localOriginalFailed) ||
                  isExternalDirectHost
              );
              const canDownloadOriginal = Boolean(
                lightboxMemory.driveFileId || localOriginalInfo || isExternalDirectHost
              );
              const effectiveBytes = lightboxMemory.originalBytes || localOriginalInfo?.byteSize;
              const qualityLabel = isLoadingDriveOriginal
                ? null
                : driveOriginalUrl
                ? 'Drive 原畫質'
                : localOriginalInfo?.canDisplayInImg && !localOriginalFailed
                ? '本機原畫質'
                : isExternalDirectHost
                ? '雲端原畫質'
                : lightboxMemory.driveFileId
                ? '2K 預覽（可載入 Drive 原圖）'
                : '2K 同步畫質';

              return (
                <div className="px-4 py-3 bg-[#111113] text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-zinc-800/80 shrink-0">
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <h4 className="font-semibold text-sm text-white truncate">
                        {headingText}
                      </h4>
                      {lightboxMemory.dayNumber && (
                        <>
                          <span aria-hidden="true" className="text-zinc-600">·</span>
                          <span className="text-xs font-mono tabular-nums text-zinc-400 shrink-0">
                            Day {lightboxMemory.dayNumber}
                          </span>
                        </>
                      )}
                      {lightboxMemory.date && (
                        <>
                          <span aria-hidden="true" className="text-zinc-600 hidden sm:inline">·</span>
                          <span className="text-xs font-mono tabular-nums text-zinc-500 shrink-0 hidden sm:inline">
                            {formatDateSlash(lightboxMemory.date)}
                          </span>
                        </>
                      )}
                    </div>
                    {showDistinctCaption && (
                      <p className="text-xs text-zinc-300 whitespace-pre-wrap break-words leading-relaxed">
                        {captionText}
                      </p>
                    )}
                    <div className="text-[11px] font-mono tabular-nums text-zinc-400 flex items-center gap-1.5 flex-wrap">
                      {(hasActiveOriginal || canDownloadOriginal) && lightboxMemory.originalWidth && lightboxMemory.originalHeight && (
                        <>
                          <span>
                            {lightboxMemory.originalWidth} × {lightboxMemory.originalHeight}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      {(hasActiveOriginal || canDownloadOriginal) && effectiveBytes && (
                        <>
                          <span>{formatBytesLabel(effectiveBytes)}</span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      {isLoadingDriveOriginal ? (
                        <span className="font-sans text-zinc-300 inline-flex items-center gap-1">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>載入 Drive 原圖中...</span>
                        </span>
                      ) : driveOriginalError ? (
                        <span className="font-sans text-amber-300">{driveOriginalError}</span>
                      ) : (
                        <span className="font-sans text-zinc-400">{qualityLabel}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 flex-wrap">
                    {lightboxMemory.driveFileId && !driveOriginalUrl && !localOriginalInfo?.canDisplayInImg && !isLoadingDriveOriginal && !driveConnected && (
                      <button
                        type="button"
                        disabled={isConnectingDrive}
                        onClick={async () => {
                          setIsConnectingDrive(true);
                          try {
                            const token = await connectGoogleDrive();
                            const ok = Boolean(token) || hasDriveAccessToken();
                            setDriveConnected(ok);
                            if (!ok) {
                              setDriveOriginalError('Google Drive 授權未完成或被瀏覽器阻擋');
                            }
                          } finally {
                            setIsConnectingDrive(false);
                          }
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                      >
                        <HardDrive className="w-3.5 h-3.5" />
                        <span>{isConnectingDrive ? '授權中...' : '載入 Drive 原圖'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={isDownloadingDriveOriginal}
                      onClick={async () => {
                        const mime = (
                          lightboxMemory.originalMimeType ||
                          localOriginalInfo?.mimeType ||
                          ''
                        ).toLowerCase();
                        const ext = mime.includes('png')
                          ? 'png'
                          : mime.includes('webp')
                          ? 'webp'
                          : mime.includes('heic') || mime.includes('heif')
                          ? 'heic'
                          : mime.includes('gif')
                          ? 'gif'
                          : 'jpg';
                        const safeName = `${lightboxMemory.date || 'hiyori'}_${lightboxMemory.spotTitle || 'photo'}.${ext}`.replace(
                          /[\\/:*?"<>|]/g,
                          '_'
                        );

                        // 1) Local lossless original when present on this device
                        if (localOriginalInfo && lightboxMemory.imageUrl) {
                          const ok = await downloadLocalOriginalMedia(lightboxMemory.imageUrl, safeName);
                          if (ok) return;
                        }

                        // 2) Google Drive lossless original when linked
                        if (lightboxMemory.driveFileId) {
                          let token = getDriveAccessToken();
                          if (!token) {
                            token = await connectGoogleDrive();
                            setDriveConnected(Boolean(token) || hasDriveAccessToken());
                          }
                          if (!token) {
                            setDriveOriginalError('需要 Google Drive 授權才能下載未壓縮原圖');
                            return;
                          }
                          setIsDownloadingDriveOriginal(true);
                          try {
                            await downloadDriveOriginalFile(lightboxMemory.driveFileId, safeName, token);
                            return;
                          } catch (err) {
                            setDriveOriginalError(err instanceof Error ? err.message : '下載原圖失敗');
                            return;
                          } finally {
                            setIsDownloadingDriveOriginal(false);
                          }
                        }

                        // 3) External CDN (Cloudinary / R2) or resolved 2K media fallback
                        const resolved = await resolveMediaSrc(lightboxMemory.imageUrl, {
                          tripId: trip.id,
                          ownerId: trip.ownerId,
                          collabId: trip.collabId,
                        });
                        const safeResolved = sanitizeSafeImageDownloadUrl(resolved);
                        if (!safeResolved) return;

                        if (/^https?:\/\//i.test(safeResolved)) {
                          // Cloudinary native untouched original download via fl_attachment
                          if (isCloudinaryResUrl(safeResolved) && safeResolved.includes('/upload/')) {
                            const rawUrl = safeResolved
                              .replace('/upload/f_auto,q_auto:best/', '/upload/fl_attachment/')
                              .replace('/upload/f_auto,q_auto:good/', '/upload/fl_attachment/');
                            const a = document.createElement('a');
                            a.href = rawUrl.includes('/upload/fl_attachment/')
                              ? rawUrl
                              : safeResolved.replace('/upload/', '/upload/fl_attachment/');
                            a.download = safeName;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            return;
                          }
                          // Generic HTTPS host: fetch Blob so browser respects download filename
                          try {
                            setIsDownloadingDriveOriginal(true);
                            const resp = await fetch(safeResolved);
                            if (resp.ok) {
                              const blob = await resp.blob();
                              const objUrl = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = objUrl;
                              a.download = safeName;
                              document.body.appendChild(a);
                              a.click();
                              document.body.removeChild(a);
                              window.setTimeout(() => URL.revokeObjectURL(objUrl), 3000);
                              return;
                            }
                          } catch {
                            window.open(safeResolved, '_blank', 'noopener,noreferrer');
                            return;
                          } finally {
                            setIsDownloadingDriveOriginal(false);
                          }
                        }

                        const a = document.createElement('a');
                        a.href = safeResolved;
                        a.download = safeName;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                      }}
                      className="min-h-[36px] px-3.5 py-1.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-xs font-semibold flex items-center gap-1.5 transition active:scale-95 cursor-pointer disabled:opacity-50"
                      title={canDownloadOriginal ? '下載原圖' : '下載相片'}
                    >
                      {isDownloadingDriveOriginal ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Download className="w-3.5 h-3.5" />
                      )}
                      <span>{canDownloadOriginal ? '下載原圖' : '下載相片'}</span>
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>,
        document.body
      )}

      {/* ================= 4.5 EDIT MEMORY METADATA MODAL ================= */}
      {editingMemory && canEdit && (
        <IosModalSheet
          variant="grouped"
          maxWidthClass="sm:max-w-lg"
          zIndexClass="z-[105]"
          onClose={() => setEditingMemory(null)}
          ariaLabel="編輯回憶相片資訊"
        >
          <IosNavBar
            title="編輯相片"
            leftLabel="取消"
            onLeftClick={() => setEditingMemory(null)}
            rightLabel="儲存"
            rightType="submit"
            rightFormId="memory-edit-form"
          />
          <form
            id="memory-edit-form"
            onSubmit={handleSaveEditedMemory}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 space-y-5 text-xs pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]"
          >
            {(() => {
              const editDestTrip = editableTrips.find((tr) => tr.id === editTargetTripId) || trip;
              const editDestSpots = (editDestTrip.days || []).flatMap((d) =>
                (d.items || []).map((it) => ({ spot: it, dayNumber: d.dayNumber, date: d.date }))
              );
              return (
                <IosInsetGroup header="旅程、景點與時間">
                  {editableTrips.length > 1 && (
                    <IosDisclosureRow
                      label="所屬旅程"
                      value={editDestTrip.title}
                      valueAccent={editDestTrip.id !== trip.id}
                      expanded={editPicker === 'trip'}
                      onToggle={() => setEditPicker((p) => (p === 'trip' ? 'none' : 'trip'))}
                    >
                      <div className="max-h-48 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800">
                        {editableTrips.map((tr) => (
                          <IosCheckmarkRow
                            key={tr.id}
                            label={tr.title}
                            subtitle={`${tr.destination} · ${formatDateSlash(tr.startDate)}`}
                            selected={editDestTrip.id === tr.id}
                            onSelect={() => {
                              setEditTargetTripId(tr.id);
                              setEditSpotId('');
                              const matchingDay = editDate
                                ? (tr.days || []).find((d) => d.date === editDate)
                                : undefined;
                              setEditDayNumber(matchingDay ? matchingDay.dayNumber : 'all');
                              setEditPicker('none');
                            }}
                          />
                        ))}
                      </div>
                    </IosDisclosureRow>
                  )}

                  {editDestSpots.length > 0 && (
                    <IosDisclosureRow
                      label="對應行程景點"
                      value={(() => {
                        if (!editSpotId) return '不指定景點';
                        const found = editDestSpots.find((s) => s.spot.id === editSpotId);
                        return found ? `Day ${found.dayNumber} · ${found.spot.title}` : '不指定景點';
                      })()}
                      valueAccent={Boolean(editSpotId)}
                      expanded={editPicker === 'spot'}
                      onToggle={() => setEditPicker((p) => (p === 'spot' ? 'none' : 'spot'))}
                    >
                      <div className="max-h-52 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800">
                        <IosCheckmarkRow
                          label="不指定景點"
                          selected={!editSpotId}
                          onSelect={() => {
                            setEditSpotId('');
                            setEditPicker('none');
                          }}
                        />
                        {editDestSpots.map((s) => (
                          <IosCheckmarkRow
                            key={s.spot.id}
                            label={s.spot.title}
                            subtitle={`Day ${s.dayNumber} · ${formatMonthDaySlash(s.date)}`}
                            selected={editSpotId === s.spot.id}
                            onSelect={() => {
                              setEditSpotId(s.spot.id);
                              setEditDayNumber(s.dayNumber);
                              setEditDate(s.date);
                              setEditLocation(s.spot.locationName || s.spot.title);
                              setEditPicker('none');
                            }}
                          />
                        ))}
                      </div>
                    </IosDisclosureRow>
                  )}

                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 min-h-[48px]">
                    <label htmlFor="edit-mem-loc" className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 shrink-0">
                      地點名稱
                    </label>
                    <input
                      id="edit-mem-loc"
                      type="text"
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      placeholder="輸入地點名稱"
                      className="flex-1 min-w-0 text-right bg-transparent text-[16px] sm:text-xs font-medium text-zinc-900 dark:text-white outline-none placeholder:text-zinc-400"
                    />
                  </div>

                  <IosDisclosureRow
                    label="歸屬日程"
                    value={
                      editDayNumber === 'all'
                        ? '不指定天數'
                        : (() => {
                            const matched = (editDestTrip.days || []).find((d) => d.dayNumber === editDayNumber);
                            return matched ? `Day ${matched.dayNumber} (${formatMonthDaySlash(matched.date)})` : `Day ${editDayNumber}`;
                          })()
                    }
                    valueAccent={editDayNumber !== 'all'}
                    expanded={editPicker === 'day'}
                    onToggle={() => setEditPicker((p) => (p === 'day' ? 'none' : 'day'))}
                  >
                    <div className="max-h-48 overflow-y-auto divide-y divide-zinc-200/70 dark:divide-zinc-800">
                      <IosCheckmarkRow
                        label="不指定天數"
                        selected={editDayNumber === 'all'}
                        onSelect={() => {
                          setEditDayNumber('all');
                          setEditPicker('none');
                        }}
                      />
                      {(editDestTrip.days || []).map((d) => (
                        <IosCheckmarkRow
                          key={d.dayNumber}
                          label={`Day ${d.dayNumber} (${formatMonthDaySlash(d.date)})`}
                          selected={editDayNumber === d.dayNumber}
                          onSelect={() => {
                            setEditDayNumber(d.dayNumber);
                            setEditDate(d.date);
                            setEditPicker('none');
                          }}
                        />
                      ))}
                    </div>
                  </IosDisclosureRow>

                  <div className="px-4 py-2.5 flex items-center justify-between gap-3 min-h-[48px]">
                    <label htmlFor="edit-mem-date" className="text-xs font-semibold text-zinc-600 dark:text-zinc-400 shrink-0">
                      拍攝日期
                    </label>
                    <input
                      id="edit-mem-date"
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="bg-transparent text-right text-[16px] sm:text-xs font-mono tabular-nums text-zinc-900 dark:text-white outline-none"
                    />
                  </div>
                </IosInsetGroup>
              );
            })()}

            <IosInsetGroup header={isZh ? '類型與印章呈現' : 'Type & Stamp'}>
              <div className="p-3 space-y-2.5">
                <div className="grid grid-cols-2 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-900 gap-1">
                  <button
                    type="button"
                    onClick={() => setEditKind('photo')}
                    className={`min-h-[34px] rounded-lg text-xs font-semibold transition cursor-pointer ${
                      editKind === 'photo'
                        ? 'bg-white dark:bg-[#161618] text-zinc-950 dark:text-white shadow-2xs'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {isZh ? '旅遊相片' : 'Photo'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditKind('stamp')}
                    className={`min-h-[34px] rounded-lg text-xs font-semibold transition inline-flex items-center justify-center gap-1 cursor-pointer ${
                      editKind === 'stamp'
                        ? 'bg-white dark:bg-[#161618] text-zinc-950 dark:text-white shadow-2xs'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    <Stamp className="w-3.5 h-3.5 text-[#9E2A2B] dark:text-rose-400" />
                    <span>{isZh ? '實體紀念章' : 'Stamp'}</span>
                  </button>
                </div>

                {editKind === 'stamp' && (
                  <>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(['station', 'castle', 'shrine', 'spot'] as StampCategory[]).map((cat) => {
                        const meta = STAMP_CATEGORY_META[cat];
                        const active = editStampCategory === cat;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => {
                              setEditStampCategory(cat);
                              setEditStampBlend(meta.defaultBlend);
                            }}
                            className={`min-h-[32px] px-2 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                              active
                                ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-950 dark:border-zinc-100'
                                : 'bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300 border-zinc-200 dark:border-zinc-800'
                            }`}
                          >
                            {isZh ? meta.labelZh : meta.labelEn}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEditStampBlend('ink')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                            editStampBlend === 'ink'
                              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-900 dark:border-zinc-100'
                              : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          {isZh ? '去紙底疊印' : 'Ink Multiply'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditStampBlend('original')}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-medium border cursor-pointer ${
                            editStampBlend === 'original'
                              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 border-zinc-900 dark:border-zinc-100'
                              : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'
                          }`}
                        >
                          {isZh ? '原色保留' : 'Original'}
                        </button>
                      </div>

                      {editingMemory.imageUrl && (
                        <button
                          type="button"
                          onClick={handleOpenEditStampLab}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition"
                        >
                          <Crop className="w-3 h-3" />
                          <span>{isZh ? '裁切／去紙底' : 'Refine'}</span>
                        </button>
                      )}
                    </div>
                  </>
                )}
              </div>
            </IosInsetGroup>

            <IosInsetGroup header="文字說明與相簿連結">
              <div className="px-4 py-3 space-y-1.5">
                <label htmlFor="edit-mem-caption" className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  文字說明
                </label>
                <textarea
                  id="edit-mem-caption"
                  rows={3}
                  value={editCaption}
                  onChange={(e) => setEditCaption(e.target.value)}
                  placeholder="寫下相片說明或備註..."
                  className="w-full bg-transparent text-[16px] sm:text-xs text-slate-900 dark:text-white outline-none resize-none placeholder:text-slate-400 leading-relaxed"
                />
              </div>

              <div className="px-4 py-3 space-y-1.5">
                <label htmlFor="edit-mem-gurl" className="block text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Google 相簿原圖連結（選填）
                </label>
                <input
                  id="edit-mem-gurl"
                  type="text"
                  inputMode="url"
                  value={editGoogleUrl}
                  onChange={(e) => setEditGoogleUrl(e.target.value)}
                  placeholder="https://photos.app.goo.gl/..."
                  className="w-full bg-transparent text-[16px] sm:text-xs text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
                />
              </div>
            </IosInsetGroup>
            {/* Honest Storage Status Footer in Edit Modal */}
            {(() => {
              const externalHostActive = isExternalCloudImageHostReady(imageHostConfig);
              const isThisPhotoExternal =
                Boolean(editingMemory.imageUrl) && /^https?:\/\//i.test(editingMemory.imageUrl);
              return (
                <div className="px-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <HardDrive className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      {isThisPhotoExternal
                        ? '雲端原圖託管 · 跨裝置原畫質'
                        : externalHostActive
                        ? imageHostConfig.provider === 'cloudinary'
                          ? '已啟用 Cloudinary 原圖託管'
                          : '已啟用 Cloudflare R2 原圖託管'
                        : !currentUser
                        ? '本機模式（原圖保存於本機）'
                        : driveConnected
                        ? 'Google Drive 已連線 · 保留原圖'
                        : '雲端同步 2K · 本機保留原圖'}
                    </span>
                  </div>
                </div>
              );
            })()}
          </form>
        </IosModalSheet>
      )}

      {/* ================= 5. EXPLICIT GOOGLE DRIVE DELETE CONFIRMATION (iOS Action Sheet) ================= */}
      {pendingDriveDeleteMem && (
        <IosActionSheet
          title="刪除相片？"
          message={
            driveDeleteError
              ? `此相片在 Google Drive 存有原圖。\n${driveDeleteError}`
              : '此相片在 Google Drive 存有原圖，是否一併刪除？'
          }
          cancelLabel="取消"
          onClose={() => {
            if (!isDeletingDriveFile) {
              setPendingDriveDeleteMem(null);
              setDriveDeleteError(null);
            }
          }}
          options={[
            {
              label: isDeletingDriveFile
                ? '刪除中...'
                : '刪除相片與 Drive 原圖',
              tone: 'destructive',
              disabled: isDeletingDriveFile,
              onClick: () => handleConfirmDriveDelete(true),
            },
            {
              label: '僅從相簿移除',
              tone: 'default',
              disabled: isDeletingDriveFile,
              onClick: () => handleConfirmDriveDelete(false),
            },
          ]}
        />
      )}

      {/* ================= 6. APPLE PHOTOS MORE (...) ACTION SHEET ================= */}
      {showMoreMenu && (
        <IosActionSheet
          title={lang === 'zh' ? '相簿選項' : 'Album Options'}
          message={`${allMemories.length} 張相片 · ${visitedSpotsCount} 處景點 · ${
            driveConnected ? 'Google Drive 原圖已連線' : currentUser ? '雲端同步中' : '本機模式'
          }`}
          cancelLabel={lang === 'zh' ? '取消' : 'Cancel'}
          onClose={() => setShowMoreMenu(false)}
          options={[
            ...(canShowUploadAction
              ? [
                  {
                    label: lang === 'zh' ? '收錄實體紀念章' : 'Add Commemorative Stamp',
                    onClick: () => {
                      setShowMoreMenu(false);
                      handleTriggerUpload('', true, 'stamp');
                    },
                  },
                ]
              : []),
            ...(onOpenGlobalHub
              ? [
                  {
                    label: lang === 'zh' ? '所有足跡' : 'All Footprints',
                    onClick: () => {
                      setShowMoreMenu(false);
                      onOpenGlobalHub();
                    },
                  },
                ]
              : []),
            ...(allMemories.length > 0
              ? [
                  {
                    label:
                      viewMode === 'polaroid'
                        ? lang === 'zh' ? '相片牆' : 'Photos Grid'
                        : lang === 'zh' ? '拍立得模式' : 'Polaroid View',
                    onClick: () => {
                      setShowMoreMenu(false);
                      setViewMode((prev) => (prev === 'polaroid' ? 'gallery' : 'polaroid'));
                    },
                  },
                ]
              : []),
            ...(!driveConnected
              ? [
                  {
                    label: isConnectingDrive
                      ? '連線中...'
                      : lang === 'zh' ? '連線 Google Drive' : 'Connect Google Drive',
                    disabled: isConnectingDrive,
                    onClick: async () => {
                      setShowMoreMenu(false);
                      setIsConnectingDrive(true);
                      try {
                        const token = await connectGoogleDrive();
                        const ok = Boolean(token) || hasDriveAccessToken();
                        setDriveConnected(ok);
                        if (!ok) {
                          setToastMessage('Google Drive 授權未完成或被瀏覽器阻擋，請允許彈出視窗後重試');
                          setSaveSuccessToast(true);
                          setTimeout(() => setSaveSuccessToast(false), 3500);
                        }
                      } finally {
                        setIsConnectingDrive(false);
                      }
                    },
                  },
                ]
              : []),
            ...(sanitizeExternalUrl(trip.googlePhotosAlbumUrl)
              ? [
                  {
                    label: lang === 'zh' ? '開啟 Google 相簿' : 'Open Google Photos',
                    onClick: () => {
                      setShowMoreMenu(false);
                      const url = sanitizeExternalUrl(trip.googlePhotosAlbumUrl);
                      if (url) window.open(url, '_blank', 'noopener,noreferrer');
                    },
                  },
                ]
              : []),
          ]}
        />
      )}

      {/* ================= 7. UNIFIED BOTTOM-RIGHT FLOATING (+) UPLOAD BUTTON ================= */}
      {canShowUploadAction &&
        allMemories.length > 0 &&
        !hasActiveModal &&
        !showUploadModal &&
        !lightboxMemory &&
        !editingMemory &&
        !showMoreMenu &&
        !pendingDriveDeleteMem &&
        typeof document !== 'undefined' &&
        createPortal(
          <button
            type="button"
            onClick={() => handleTriggerUpload('', true, viewMode === 'stamps' ? 'stamp' : 'photo')}
            aria-label={
              viewMode === 'stamps'
                ? lang === 'zh' ? '收錄紀念章' : 'Add stamp'
                : lang === 'zh' ? '上傳相片' : 'Add photo'
            }
            title={
              viewMode === 'stamps'
                ? lang === 'zh' ? '收錄紀念章' : 'Add stamp'
                : lang === 'zh' ? '上傳相片' : 'Add photo'
            }
            className="no-print sm:hidden fixed right-4 bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] z-40 w-13 h-13 rounded-full bg-zinc-900 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 shadow-lg flex items-center justify-center transition-transform active:scale-95 cursor-pointer"
          >
            {viewMode === 'stamps' ? (
              <Stamp className="w-5 h-5" />
            ) : (
              <Plus className="w-6 h-6 stroke-[2.5]" />
            )}
          </button>,
          document.body
        )}

      {/* ================= 8. PURE-CANVAS STAMP CROP & PAPER-CLEAN LAB ================= */}
      {stampLabTarget && (
        <StampLabModal
          sourceUrl={stampLabTarget.sourceUrl}
          initialMode={stampLabTarget.source === 'upload' ? uploadStampBlend : editStampBlend}
          lang={lang}
          titleHint={stampLabTarget.titleHint}
          onCancel={() => setStampLabTarget(null)}
          onApply={handleApplyStampLab}
        />
      )}
    </div>
  );
};
