import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { Trip } from '../../types/itinerary';
import { Language } from '../../utils/i18n';
import { formatDateSlash, getTodayLocal } from '../../utils/date';
import { triggerHaptic } from '../../utils/pwaUpdater';
import { useIsMobileViewport } from '../../hooks/useIsMobileViewport';
import {
  buildPassportMrz,
  inferStampGeo,
  loadPassportState,
  ManualPassportStamp,
  NATIONALITY_CODES,
  PASSPORT_COVER_THEMES,
  PASSPORT_INK_PALETTE,
  PASSPORT_STAMP_SHAPES,
  PassportCoverTheme,
  PassportStampInk,
  PassportStampShape,
  PassportState,
  resolveAllPassportStamps,
  ResolvedPassportStamp,
  savePassportState,
} from '../../utils/travelPassport';
import {
  collectPhysicalStamps,
  CollectedPhysicalStamp,
  computeJapanCollection,
  JAPAN_47_PREFECTURES,
  JAPAN_REGION_META,
  STAMP_CATEGORY_META,
} from '../../utils/japanCollector';
import { getPhotoWallSrc } from '../../utils/cloudImageHost';
import { MediaImage } from '../UI/MediaImage';
import { PassportStampSvg } from './PassportStampSvg';
import {
  IosInsetGroup,
  IosModalSheet,
  IosNavBar,
} from '../UI/IosPrimitives';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Stamp,
  Trash2,
} from 'lucide-react';

interface TravelPassportViewProps {
  trips: Trip[];
  currentUser?: User | null;
  lang?: Language;
  onShowToast?: (message: string, options?: { undoLabel?: string; onUndo?: () => void }) => void;
  onSelectTrip: (tripId: string, targetSpotId?: string) => void;
  onCloseHub: () => void;
}

interface PageTurnState {
  from: number;
  to: number;
  direction: 'forward' | 'backward';
  nonce: number;
}

const STAMPS_PER_PAGE = 4;
const DESKTOP_TURN_MS = 560;
const MOBILE_TURN_MS = 440;

export const TravelPassportView: React.FC<TravelPassportViewProps> = ({
  trips,
  currentUser = null,
  lang = 'zh',
  onShowToast,
  onSelectTrip,
  onCloseHub,
}) => {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const isMobile = useIsMobileViewport();
  const [passportState, setPassportState] = useState<PassportState>(() => loadPassportState());
  const [pageIdx, setPageIdx] = useState<number>(0);
  const [pageTurn, setPageTurn] = useState<PageTurnState | null>(null);
  const [bookTransition, setBookTransition] = useState<'open' | 'close' | null>(null);
  const [justStampedId, setJustStampedId] = useState<string | null>(null);
  const [inspectStampId, setInspectStampId] = useState<string | null>(null);
  const [inspectPhysicalStamp, setInspectPhysicalStamp] = useState<CollectedPhysicalStamp | null>(null);
  const [showAddStamp, setShowAddStamp] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [isExportingPng, setIsExportingPng] = useState(false);
  const bookStageRef = useRef<HTMLDivElement | null>(null);

  // Reflect cloud-synced or backup-restored PassportState live (no-op if state is identical)
  useEffect(() => {
    const syncLocal = () => {
      const fresh = loadPassportState();
      setPassportState((prev) => (JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh));
    };
    window.addEventListener('hiyori_passport_changed', syncLocal);
    return () => window.removeEventListener('hiyori_passport_changed', syncLocal);
  }, []);

  const physicalStamps = useMemo(() => collectPhysicalStamps(trips), [trips]);

  const japanCollection = useMemo(
    () => computeJapanCollection(trips, passportState.manualStamps),
    [trips, passportState.manualStamps]
  );

  const handleExportSpreadPng = async () => {
    if (isExportingPng || !bookStageRef.current) return;
    setIsExportingPng(true);
    try {
      const html2canvasMod = await import('html2canvas');
      const html2canvas = html2canvasMod.default || html2canvasMod;
      const canvas = await html2canvas(bookStageRef.current, {
        scale: 2,
        backgroundColor: null,
        useCORS: true,
        logging: false,
      });
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `hiyori-passport-p${displayedPageIdx}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      onShowToast?.(isZh ? '已匯出護照 PNG 圖檔' : 'Exported passport spread PNG');
    } catch (err) {
      console.warn('Passport PNG export failed:', err);
      onShowToast?.(isZh ? '匯出圖檔失敗，請稍後再試' : 'PNG export failed');
    } finally {
      setIsExportingPng(false);
    }
  };

  // Manual stamp creation form state
  const [newDestination, setNewDestination] = useState('');
  const [newCode, setNewCode] = useState('');
  const [codeEditedManually, setCodeEditedManually] = useState(false);
  const [newCountry, setNewCountry] = useState('');
  const [countryEditedManually, setCountryEditedManually] = useState(false);
  const [newDate, setNewDate] = useState(() => getTodayLocal());
  const [newDays, setNewDays] = useState('5');
  const [newNote, setNewNote] = useState('');
  const [newShape, setNewShape] = useState<PassportStampShape>('rect');
  const [newInk, setNewInk] = useState<PassportStampInk>('vermilion');

  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const turnTimerRef = useRef<number | null>(null);
  const bookAnimTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (turnTimerRef.current) window.clearTimeout(turnTimerRef.current);
      if (bookAnimTimerRef.current) window.clearTimeout(bookAnimTimerRef.current);
    };
  }, []);

  const updateState = (updater: (prev: PassportState) => PassportState) => {
    setPassportState((prev) => {
      const next = updater(prev);
      savePassportState(next);
      return next;
    });
  };

  const allStamps = useMemo(
    () => resolveAllPassportStamps(trips, passportState),
    [trips, passportState]
  );

  const stampedStamps = useMemo(
    () => allStamps.filter((s) => s.isStamped),
    [allStamps]
  );

  const unstampedTripsCount = useMemo(
    () => allStamps.filter((s) => !s.isStamped).length,
    [allStamps]
  );

  const inspectedStamp = useMemo(
    () => (inspectStampId ? allStamps.find((s) => s.id === inspectStampId) || null : null),
    [allStamps, inspectStampId]
  );

  // Aggregate passport summary stats
  const summaryStats = useMemo(() => {
    const regions = new Set<string>();
    let totalDays = 0;
    let totalSpotsVisited = 0;
    let totalPhotos = 0;

    stampedStamps.forEach((s) => {
      if (s.regionCode) regions.add(s.regionCode);
      totalDays += s.days;
      totalSpotsVisited += s.spotsVisited;
      totalPhotos += s.photosCount;
    });

    const datedStamps = stampedStamps.filter((s) => s.date).map((s) => s.date).sort();
    const firstYear =
      datedStamps[0]?.slice(0, 4) ||
      trips.find((t) => t.startDate)?.startDate?.slice(0, 4) ||
      String(new Date().getFullYear());
    const latestStamp = stampedStamps[stampedStamps.length - 1] || null;

    return {
      stampedCount: stampedStamps.length,
      regionsCount: regions.size,
      totalDays,
      totalSpotsVisited,
      totalPhotos,
      issueYear: firstYear,
      latestStamp,
    };
  }, [stampedStamps, trips]);

  // Split stamps into physical 4-slot pages (minimum 2 pages; even count on desktop)
  const stampPages = useMemo<ResolvedPassportStamp[][]>(() => {
    const pages: ResolvedPassportStamp[][] = [];
    for (let i = 0; i < allStamps.length; i += STAMPS_PER_PAGE) {
      pages.push(allStamps.slice(i, i + STAMPS_PER_PAGE));
    }
    while (pages.length < 2) {
      pages.push([]);
    }
    if (!isMobile && pages.length % 2 !== 0) {
      pages.push([]);
    }
    return pages;
  }, [allStamps, isMobile]);

  // Split physical commemorative stamps into 4-slot archival pages (min 1 mobile / 2 desktop)
  const physicalStampPages = useMemo<CollectedPhysicalStamp[][]>(() => {
    const pages: CollectedPhysicalStamp[][] = [];
    for (let i = 0; i < physicalStamps.length; i += STAMPS_PER_PAGE) {
      pages.push(physicalStamps.slice(i, i + STAMPS_PER_PAGE));
    }
    if (pages.length === 0) {
      pages.push([]);
    }
    if (!isMobile && pages.length % 2 !== 0) {
      pages.push([]);
    }
    return pages;
  }, [physicalStamps, isMobile]);

  const visaNavCount = isMobile ? stampPages.length : stampPages.length / 2;
  const physicalNavStartIdx = 2 + visaNavCount;
  const physicalNavCount = isMobile ? physicalStampPages.length : physicalStampPages.length / 2;

  const navItems = useMemo(() => {
    const items: Array<{ idx: number; label: string }> = [
      { idx: 0, label: isZh ? '封面' : 'Cover' },
      { idx: 1, label: isZh ? '個資' : 'Bio' },
    ];
    if (isMobile) {
      stampPages.forEach((_, i) => {
        items.push({ idx: i + 2, label: `P.${String(i + 2).padStart(2, '0')}` });
      });
      physicalStampPages.forEach((_, i) => {
        const label =
          physicalStampPages.length > 1
            ? isZh
              ? `實拍章 ${i + 1}`
              : `Stamps ${i + 1}`
            : isZh
              ? '實拍章'
              : 'Stamps';
        items.push({ idx: physicalNavStartIdx + i, label });
      });
      items.push({ idx: physicalNavStartIdx + physicalNavCount, label: isZh ? '日本 47' : 'Japan 47' });
    } else {
      for (let i = 0; i < stampPages.length; i += 2) {
        const leftNum = String(i + 3).padStart(2, '0');
        const rightNum = String(i + 4).padStart(2, '0');
        items.push({ idx: 2 + i / 2, label: `P.${leftNum}–${rightNum}` });
      }
      for (let i = 0; i < physicalStampPages.length; i += 2) {
        const spreadNo = i / 2 + 1;
        const label =
          physicalNavCount > 1
            ? isZh
              ? `實拍章 ${spreadNo}`
              : `Stamps ${spreadNo}`
            : isZh
              ? '實拍章'
              : 'Stamps';
        items.push({ idx: physicalNavStartIdx + i / 2, label });
      }
      items.push({ idx: physicalNavStartIdx + physicalNavCount, label: isZh ? '日本 47' : 'Japan 47' });
    }
    return items;
  }, [stampPages, physicalStampPages, physicalNavStartIdx, physicalNavCount, isMobile, isZh]);

  const japanAppendixIdx = navItems.length - 1;

  const maxPageIdx = navItems.length - 1;
  const safePageIdx = Math.min(pageIdx, maxPageIdx);
  const displayedPageIdx = pageTurn ? pageTurn.to : safePageIdx;

  useEffect(() => {
    if (pageIdx > maxPageIdx) {
      setPageIdx(maxPageIdx);
      setPageTurn(null);
    }
  }, [pageIdx, maxPageIdx]);

  // Clear any mid-flight turn if viewport switches between desktop spread and mobile single-page
  useEffect(() => {
    if (turnTimerRef.current) {
      window.clearTimeout(turnTimerRef.current);
      turnTimerRef.current = null;
    }
    setPageTurn(null);
  }, [isMobile]);

  // Real physical 3D page turn coordinator
  const navigateToPage = useCallback(
    (rawTarget: number) => {
      const target = Math.max(0, Math.min(maxPageIdx, rawTarget));
      const current = pageTurn ? pageTurn.to : safePageIdx;
      if (target === current) return;

      if (turnTimerRef.current) {
        window.clearTimeout(turnTimerRef.current);
        turnTimerRef.current = null;
      }
      if (bookAnimTimerRef.current) {
        window.clearTimeout(bookAnimTimerRef.current);
        bookAnimTimerRef.current = null;
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

      triggerHaptic(8);

      if (prefersReducedMotion) {
        setPageTurn(null);
        setBookTransition(null);
        setPageIdx(target);
        return;
      }

      // Opening from closed cover -> inside booklet
      if (current === 0 && target >= 1) {
        setPageTurn(null);
        setPageIdx(target);
        setBookTransition('open');
        bookAnimTimerRef.current = window.setTimeout(() => setBookTransition(null), 450);
        return;
      }

      // Closing inside booklet -> closed cover
      if (current >= 1 && target === 0) {
        setPageTurn(null);
        setPageIdx(0);
        setBookTransition('close');
        bookAnimTimerRef.current = window.setTimeout(() => setBookTransition(null), 430);
        return;
      }

      // Open page-to-page true 3D hinged leaf flip
      setBookTransition(null);
      if (pageTurn) {
        // Snap previous target first so the new turn launches cleanly from `current`
        setPageIdx(current);
      }
      const direction: 'forward' | 'backward' = target > current ? 'forward' : 'backward';
      setPageTurn({
        from: current,
        to: target,
        direction,
        nonce: Date.now(),
      });

      const duration = isMobile ? MOBILE_TURN_MS : DESKTOP_TURN_MS;
      turnTimerRef.current = window.setTimeout(() => {
        setPageIdx(target);
        setPageTurn(null);
        turnTimerRef.current = null;
      }, duration);
    },
    [maxPageIdx, pageTurn, safePageIdx, isMobile]
  );

  // Keyboard arrow flipping when no sub-modal is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showAddStamp || showSettings || inspectStampId || inspectPhysicalStamp) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        navigateToPage(displayedPageIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        navigateToPage(displayedPageIdx - 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [displayedPageIdx, navigateToPage, showAddStamp, showSettings, inspectStampId, inspectPhysicalStamp]);

  useEffect(() => {
    if (!justStampedId) return;
    const timer = window.setTimeout(() => setJustStampedId(null), 950);
    return () => window.clearTimeout(timer);
  }, [justStampedId]);

  const cover = PASSPORT_COVER_THEMES[passportState.coverTheme] || PASSPORT_COVER_THEMES.obsidian;
  const holderDisplayName =
    passportState.holderName.trim() ||
    currentUser?.displayName?.trim() ||
    '日和旅人';
  const holderInitial = holderDisplayName.slice(0, 1).toUpperCase();

  const [mrzLine1, mrzLine2] = useMemo(
    () =>
      buildPassportMrz({
        nationalityCode: passportState.nationalityCode,
        holderName: passportState.holderName.trim() || currentUser?.displayName || 'HIYORI TRAVELER',
        passportNo: passportState.passportNo,
        issueYear: summaryStats.issueYear,
        stampedCount: summaryStats.stampedCount,
      }),
    [
      passportState.nationalityCode,
      passportState.holderName,
      passportState.passportNo,
      currentUser?.displayName,
      summaryStats.issueYear,
      summaryStats.stampedCount,
    ]
  );

  const handleStampTrip = (stamp: ResolvedPassportStamp) => {
    if (!stamp.tripId) return;
    triggerHaptic(18);
    updateState((prev) => {
      const nextUnstamped = { ...prev.unstampedTripIds };
      delete nextUnstamped[stamp.tripId!];
      return {
        ...prev,
        stampedTripIds: {
          ...prev.stampedTripIds,
          [stamp.tripId!]: Date.now(),
        },
        unstampedTripIds: nextUnstamped,
      };
    });
    setJustStampedId(stamp.id);
  };

  const handleUnstampTrip = (tripId: string) => {
    updateState((prev) => {
      const nextStamped = { ...prev.stampedTripIds };
      delete nextStamped[tripId];
      return {
        ...prev,
        stampedTripIds: nextStamped,
        unstampedTripIds: {
          ...prev.unstampedTripIds,
          [tripId]: true,
        },
      };
    });
    setInspectStampId(null);
  };

  const handleCustomizeStamp = (
    stamp: ResolvedPassportStamp,
    patch: { ink?: PassportStampInk; shape?: PassportStampShape }
  ) => {
    if (stamp.source === 'trip' && stamp.tripId) {
      updateState((prev) => ({
        ...prev,
        tripStampOverrides: {
          ...prev.tripStampOverrides,
          [stamp.tripId!]: {
            ...(prev.tripStampOverrides[stamp.tripId!] || {}),
            ...patch,
          },
        },
      }));
    } else if (stamp.source === 'manual') {
      updateState((prev) => ({
        ...prev,
        manualStamps: prev.manualStamps.map((m) =>
          m.id === stamp.id ? { ...m, ...patch } : m
        ),
      }));
    }
  };

  const handleDeleteManualStamp = (id: string) => {
    const removed = passportState.manualStamps.find((m) => m.id === id);
    const prevManual = passportState.manualStamps;
    updateState((prev) => ({
      ...prev,
      manualStamps: prev.manualStamps.filter((m) => m.id !== id),
    }));
    setInspectStampId(null);
    if (removed) {
      onShowToast?.(
        isZh ? `已刪除「${removed.destination}」印章` : `Deleted "${removed.destination}" stamp`,
        {
          onUndo: () => {
            updateState((prev) => ({
              ...prev,
              manualStamps: prevManual,
            }));
            onShowToast?.(isZh ? '已復原護照印章' : 'Stamp restored');
          },
        }
      );
    }
  };

  const openAddManualStamp = () => {
    setNewDestination('');
    setNewCode('');
    setCodeEditedManually(false);
    setNewCountry('');
    setCountryEditedManually(false);
    setNewDate(getTodayLocal());
    setNewDays('5');
    setNewNote('');
    setNewShape('rect');
    setNewInk('vermilion');
    setShowAddStamp(true);
  };

  const handleDestinationInputChange = (val: string) => {
    setNewDestination(val);
    const inferred = inferStampGeo(val);
    if (!codeEditedManually) setNewCode(val.trim() ? inferred.regionCode : '');
    if (!countryEditedManually) setNewCountry(val.trim() ? inferred.countryLabel : '');
  };

  const handleCommitManualStamp = () => {
    const dest = newDestination.trim();
    if (!dest) return;
    const inferred = inferStampGeo(dest);
    const created: ManualPassportStamp = {
      id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      destination: dest,
      regionCode: (newCode.trim() || inferred.regionCode).toUpperCase().slice(0, 4),
      countryLabel: (newCountry.trim() || inferred.countryLabel).toUpperCase().slice(0, 18),
      date: newDate || getTodayLocal(),
      days: Math.max(1, Math.min(99, parseInt(newDays, 10) || 1)),
      note: newNote.trim() || undefined,
      shape: newShape,
      ink: newInk,
      stampedAt: Date.now(),
    };

    triggerHaptic(20);
    const nextState: PassportState = {
      ...passportState,
      manualStamps: [...passportState.manualStamps, created],
    };
    setPassportState(nextState);
    savePassportState(nextState);
    setShowAddStamp(false);
    setJustStampedId(created.id);

    const nextResolved = resolveAllPassportStamps(trips, nextState);
    const newIndex = nextResolved.findIndex((s) => s.id === created.id);
    const targetPage =
      newIndex >= 0
        ? isMobile
          ? 2 + Math.floor(newIndex / STAMPS_PER_PAGE)
          : 2 + Math.floor(Math.floor(newIndex / STAMPS_PER_PAGE) / 2)
        : 2;

    if (targetPage !== displayedPageIdx) {
      navigateToPage(targetPage);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) return;
    swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && displayedPageIdx < maxPageIdx) navigateToPage(displayedPageIdx + 1);
      if (dx > 0 && displayedPageIdx > 0) navigateToPage(displayedPageIdx - 1);
    }
  };

  // Delicate paper corner ornaments & inner spine curvature shading shared across all inside pages
  const renderPageSpineEffects = (side: 'left' | 'right' | 'single') => (
    <>
      {side === 'left' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-12 bg-gradient-to-l from-stone-950/[0.15] via-stone-900/[0.045] to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-8 w-8 bg-gradient-to-l from-white/[0.22] to-transparent"
          />
        </>
      )}
      {side === 'right' && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-12 bg-gradient-to-r from-stone-950/[0.15] via-stone-900/[0.045] to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-8 w-8 bg-gradient-to-r from-white/[0.22] to-transparent"
          />
        </>
      )}
      {side === 'single' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-stone-950/[0.1] to-transparent"
        />
      )}
      {/* Subtle archival paper security frame hairlines */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-2.5 border border-stone-400/20 rounded-[10px]"
      />
    </>
  );

  // Render a single archival passport stamp page (4 slots in 2x2 grid)
  const renderStampPage = (
    stamps: ResolvedPassportStamp[],
    pageNumber: number,
    side: 'left' | 'right' | 'single',
    showAddSlot: boolean,
    interactive = true
  ) => {
    return (
      <div
        className={`passport-paper relative flex flex-col justify-between p-4 sm:p-6 min-h-[370px] sm:min-h-[455px] h-full text-stone-800 select-none overflow-hidden ${
          side === 'left'
            ? 'rounded-l-[12px] border-r border-stone-400/35'
            : side === 'right'
              ? 'rounded-r-[12px]'
              : 'rounded-[14px]'
        }`}
      >
        {renderPageSpineEffects(side)}

        {/* Delicate archival security compass watermark */}
        <svg
          aria-hidden="true"
          viewBox="0 0 220 220"
          className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-56 h-56 text-stone-500/[0.06]"
          fill="none"
        >
          <circle cx="110" cy="110" r="96" stroke="currentColor" strokeWidth="1" />
          <circle cx="110" cy="110" r="78" stroke="currentColor" strokeWidth="0.8" strokeDasharray="3 4" />
          <circle cx="110" cy="110" r="24" stroke="currentColor" strokeWidth="0.9" />
          <line x1="14" y1="110" x2="206" y2="110" stroke="currentColor" strokeWidth="0.7" />
          <line x1="110" y1="14" x2="110" y2="206" stroke="currentColor" strokeWidth="0.7" />
        </svg>

        {/* Top security header */}
        <div className="relative z-10 flex items-center justify-between text-[10px] font-mono tracking-[0.22em] text-stone-400 pb-2 border-b border-stone-400/35">
          <span>VISAS · 出入境紀錄</span>
          <span>HIYORI</span>
        </div>

        {/* 2x2 Stamp Grid */}
        <div className="relative z-10 flex-1 grid grid-cols-2 gap-3 sm:gap-4 py-4 place-items-center">
          {Array.from({ length: STAMPS_PER_PAGE }).map((_, idx) => {
            const stamp = stamps[idx];
            if (stamp) {
              const isJustStamped = interactive && justStampedId === stamp.id;
              return (
                <button
                  key={stamp.id}
                  type="button"
                  disabled={!interactive}
                  onClick={() => {
                    if (!interactive) return;
                    if (!stamp.isStamped) {
                      handleStampTrip(stamp);
                    } else {
                      setInspectStampId(stamp.id);
                    }
                  }}
                  title={
                    stamp.isStamped
                      ? `${stamp.title} · 查看或調整印章`
                      : `${stamp.title} · 點擊蓋上護照印章`
                  }
                  className="group relative w-full max-w-[168px] flex flex-col items-center justify-center p-1.5 rounded-xl focus-visible:outline-2 focus-visible:outline-stone-500 cursor-pointer transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] disabled:pointer-events-none"
                >
                  <div
                    style={{
                      transform: `translate(${stamp.offsetX}px, ${stamp.offsetY}px) rotate(${stamp.rotationDeg}deg)`,
                    }}
                    className="w-full"
                  >
                    <div
                      className={`w-full ${
                        stamp.isStamped ? 'mix-blend-multiply' : ''
                      } ${isJustStamped ? 'passport-stamp-press' : ''}`}
                    >
                      <PassportStampSvg
                        regionCode={stamp.regionCode}
                        countryLabel={stamp.countryLabel}
                        destination={stamp.destination}
                        date={stamp.date}
                        days={stamp.days}
                        shape={stamp.shape}
                        ink={stamp.ink}
                        ghost={!stamp.isStamped}
                        className="w-full h-auto max-h-[128px]"
                      />
                    </div>
                  </div>

                  {!stamp.isStamped && (
                    <span className="mt-1.5 inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-stone-900 text-stone-50 text-[10px] font-semibold tracking-wide shadow-xs group-hover:bg-stone-800 transition">
                      <Stamp className="w-3 h-3" />
                      <span>蓋上印章</span>
                    </span>
                  )}
                </button>
              );
            }

            const isFirstEmptySlot = showAddSlot && idx === stamps.length;
            if (isFirstEmptySlot) {
              return (
                <button
                  key={`add-slot-${pageNumber}-${idx}`}
                  type="button"
                  disabled={!interactive}
                  onClick={() => interactive && openAddManualStamp()}
                  className="w-full max-w-[152px] aspect-[4/3] rounded-xl border border-stone-400/35 hover:border-stone-500/65 bg-stone-300/15 hover:bg-stone-300/35 flex flex-col items-center justify-center gap-1.5 text-stone-500 hover:text-stone-800 transition cursor-pointer disabled:pointer-events-none"
                >
                  <Plus className="w-4 h-4" />
                  <span className="text-[11px] font-medium">手動補蓋印章</span>
                </button>
              );
            }

            return (
              <div
                key={`empty-${pageNumber}-${idx}`}
                aria-hidden="true"
                className="w-full max-w-[152px] aspect-[4/3]"
              />
            );
          })}
        </div>

        {/* Bottom page folio */}
        <div
          className={`relative z-10 flex items-center text-[10px] font-mono tabular-nums tracking-[0.2em] text-stone-400 pt-2 border-t border-stone-400/30 ${
            side === 'right' ? 'justify-end' : side === 'left' ? 'justify-start' : 'justify-between'
          }`}
        >
          {side === 'single' && <span>{passportState.passportNo}</span>}
          <span>{String(pageNumber).padStart(2, '0')}</span>
        </div>
      </div>
    );
  };

  // Render the Biodata Page
  const renderBioDataPage = (isRightOfSpread: boolean) => (
    <div
      className={`passport-paper relative flex flex-col justify-between p-4 sm:p-6 min-h-[370px] sm:min-h-[455px] h-full text-stone-800 overflow-hidden ${
        isRightOfSpread ? 'rounded-r-[12px]' : 'rounded-[14px]'
      }`}
    >
      {renderPageSpineEffects(isRightOfSpread ? 'right' : 'single')}

      {/* Subtle watermark */}
      <svg
        aria-hidden="true"
        viewBox="0 0 180 180"
        className="pointer-events-none absolute right-5 top-14 w-36 h-36 text-stone-500/[0.06]"
        fill="none"
      >
        <circle cx="90" cy="90" r="80" stroke="currentColor" strokeWidth="1" />
        <circle cx="90" cy="64" r="14" stroke="currentColor" strokeWidth="1.2" />
        <path d="M36 122C58 98 74 90 90 90C106 90 122 98 144 122" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>

      <div className="relative z-10 space-y-4">
        <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-stone-400/45">
          <div>
            <div className="text-[10px] font-mono tracking-[0.22em] text-stone-500">
              HIYORI TRAVEL JOURNAL
            </div>
            <h3 className="text-sm font-bold tracking-[0.12em] text-stone-900 mt-0.5">
              PASSPORT · 旅行護照
            </h3>
          </div>
          <div className="text-right font-mono tabular-nums">
            <div className="text-[9px] tracking-[0.16em] text-stone-400">PASSPORT NO.</div>
            <div className="text-xs font-bold text-stone-900 tracking-wider">
              {passportState.passportNo}
            </div>
          </div>
        </div>

        <div className="flex items-start gap-3.5">
          <div className="w-[80px] h-[102px] sm:w-[84px] sm:h-[106px] shrink-0 rounded-lg border border-stone-400/55 bg-stone-200/60 overflow-hidden flex flex-col items-center justify-center relative shadow-2xs">
            {currentUser?.photoURL ? (
              <img
                src={currentUser.photoURL}
                alt={holderDisplayName}
                className="w-full h-full object-cover grayscale contrast-110"
              />
            ) : (
              <>
                <span className="text-2xl font-serif font-semibold text-stone-700">
                  {holderInitial}
                </span>
                <span className="text-[9px] font-mono tracking-[0.18em] text-stone-500 mt-1">
                  TRAVELER
                </span>
              </>
            )}
            <div className="absolute inset-0 ring-1 ring-inset ring-black/10 pointer-events-none" />
          </div>

          <div className="flex-1 min-w-0 space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-x-2">
              <div className="min-w-0">
                <div className="text-[8.5px] font-mono tracking-[0.06em] text-stone-400 whitespace-nowrap">TYPE / 種類</div>
                <div className="font-mono font-bold text-stone-900">P</div>
              </div>
              <div className="min-w-0">
                <div className="text-[8.5px] font-mono tracking-[0.06em] text-stone-400 whitespace-nowrap">CODE / 代碼</div>
                <div className="font-mono font-bold text-stone-900">{passportState.nationalityCode}</div>
              </div>
            </div>

            <div className="min-w-0">
              <div className="text-[8.5px] font-mono tracking-[0.06em] text-stone-400 whitespace-nowrap">HOLDER / 持照人</div>
              <div className="font-semibold text-sm text-stone-950 truncate mt-0.5">
                {holderDisplayName}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-2">
              <div className="min-w-0">
                <div className="text-[8.5px] font-mono tracking-[0.06em] text-stone-400 whitespace-nowrap">ISSUED / 發照</div>
                <div className="font-mono tabular-nums font-semibold text-stone-800">
                  {summaryStats.issueYear}
                </div>
              </div>
              <div className="min-w-0">
                <div className="text-[8.5px] font-mono tracking-[0.06em] text-stone-400 whitespace-nowrap">STAMPS / 印章</div>
                <div className="font-mono tabular-nums font-semibold text-stone-800">
                  {summaryStats.stampedCount} 枚
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-stone-400/35 font-mono tabular-nums">
          <div className="rounded-lg bg-stone-900/[0.04] px-2.5 py-2">
            <div className="text-[9px] font-sans text-stone-500">造訪地區</div>
            <div className="text-sm font-bold text-stone-900 mt-0.5">{summaryStats.regionsCount}</div>
          </div>
          <div className="rounded-lg bg-stone-900/[0.04] px-2.5 py-2">
            <div className="text-[9px] font-sans text-stone-500">累計天數</div>
            <div className="text-sm font-bold text-stone-900 mt-0.5">{summaryStats.totalDays}</div>
          </div>
          <div className="rounded-lg bg-stone-900/[0.04] px-2.5 py-2">
            <div className="text-[9px] font-sans text-stone-500">收錄相片</div>
            <div className="text-sm font-bold text-stone-900 mt-0.5">{summaryStats.totalPhotos}</div>
          </div>
        </div>

        {summaryStats.latestStamp && (
          <div className="flex items-center justify-between gap-2 text-[11px] text-stone-600 pt-0.5">
            <span className="font-mono text-[9px] tracking-[0.14em] text-stone-400 shrink-0">
              LATEST STAMP
            </span>
            <span className="truncate font-medium text-stone-800">
              {summaryStats.latestStamp.destination} · {formatDateSlash(summaryStats.latestStamp.date)}
            </span>
          </div>
        )}
      </div>

      {/* Bottom ICAO Machine Readable Zone (MRZ) */}
      <div className="relative z-10 mt-4 pt-3 border-t border-stone-400/40">
        <div className="rounded-md bg-stone-900/[0.045] px-2 py-2 font-mono text-[8.5px] sm:text-[8.75px] leading-[1.55] tracking-[0.015em] sm:tracking-[0.02em] text-stone-700 overflow-x-auto scrollbar-none select-all">
          <div className="whitespace-nowrap">{mrzLine1}</div>
          <div className="whitespace-nowrap">{mrzLine2}</div>
        </div>
      </div>
    </div>
  );

  // Desktop Left Page of Spread 1 (Inside Front Endpaper)
  const renderPrefaceLeftPage = (interactive = true) => (
    <div className="passport-paper relative flex flex-col justify-between p-6 min-h-[455px] h-full rounded-l-[12px] border-r border-stone-400/35 text-stone-800 overflow-hidden select-none">
      {renderPageSpineEffects('left')}

      <div className="relative z-10 flex items-center justify-between text-[10px] font-mono tracking-[0.22em] text-stone-400 pb-2 border-b border-stone-400/35">
        <span>HIYORI · 日和手帳</span>
        <span>01</span>
      </div>

      <div className="relative z-10 my-auto py-6 flex flex-col items-center text-center space-y-4">
        <div className="w-16 h-16 rounded-full border border-stone-400/60 flex items-center justify-center text-stone-700">
          <svg viewBox="0 0 32 32" className="w-8 h-8" fill="none" xmlns="http://www.w3.org/2000/svg">
            <circle cx="16" cy="11" r="3.4" fill="currentColor" />
            <path
              d="M5 24.5C9.4 19.6 12.8 18 16 18C19.2 18 22.6 19.6 27 24.5"
              stroke="currentColor"
              strokeWidth="2.1"
              strokeLinecap="round"
            />
          </svg>
        </div>

        <div className="space-y-1.5 max-w-[230px]">
          <p className="text-[10px] font-mono tracking-[0.26em] text-stone-400 uppercase">
            HIYORI JOURNAL
          </p>
          <p className="text-base font-semibold tracking-[0.14em] text-stone-900">
            {passportState.holderMotto.trim() || '日和旅途'}
          </p>
          <div className="pt-2 flex items-center justify-center gap-3 text-[11px] font-mono tabular-nums text-stone-500">
            <span>{summaryStats.issueYear}</span>
            <span aria-hidden="true">·</span>
            <span>{summaryStats.stampedCount} 枚印章</span>
          </div>
        </div>

        <button
          type="button"
          disabled={!interactive}
          onClick={() => interactive && navigateToPage(2)}
          className="mt-2 min-h-[34px] px-4 py-1.5 rounded-full border border-stone-400/70 hover:border-stone-900 hover:bg-stone-900 hover:text-stone-50 text-stone-800 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer disabled:pointer-events-none"
        >
          <span>印章頁</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="relative z-10 flex items-center justify-between text-[10px] font-mono tracking-[0.16em] text-stone-400 pt-2 border-t border-stone-400/30">
        <span>{trips.length} TRIPS LINKED</span>
        {unstampedTripsCount > 0 ? (
          <span className="text-stone-600 font-semibold">{unstampedTripsCount} 待蓋章</span>
        ) : (
          <span>ALL STAMPED</span>
        )}
      </div>
    </div>
  );

  // Render Physical Collected Commemorative Stamps Page (4 real stamps per archival paper page)
  const renderPhysicalStampsPage = (
    items: CollectedPhysicalStamp[],
    pageNum: number,
    side: 'left' | 'right' | 'single',
    isFirstPhysicalPage: boolean,
    interactive = true
  ) => {
    return (
      <div
        className={`passport-paper relative flex flex-col justify-between p-4 sm:p-6 min-h-[370px] sm:min-h-[455px] h-full text-stone-800 overflow-hidden select-none ${
          side === 'left'
            ? 'rounded-l-[12px] border-r border-stone-400/35 sm:pr-7'
            : side === 'right'
              ? 'rounded-r-[12px] sm:pl-7'
              : 'rounded-[14px]'
        }`}
      >
        {renderPageSpineEffects(side)}

        <div className="relative z-10 flex items-center justify-between text-[10px] font-mono tracking-[0.18em] text-stone-400 border-b border-stone-400/35 pb-2">
          <span>{isZh ? 'COLLECTED STAMPS · 實拍紀念章' : 'COLLECTED STAMPS'}</span>
          <span className="font-semibold text-[#9E2A2B] tabular-nums">
            {physicalStamps.length} {isZh ? '枚' : ''}
          </span>
        </div>

        <div className="relative z-10 flex-1 py-3 flex flex-col justify-center">
          {items.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4 space-y-2">
              <div className="w-11 h-11 rounded-full border border-dashed border-stone-400/70 flex items-center justify-center text-stone-400">
                <Stamp className="w-4 h-4" />
              </div>
              <div className="text-xs font-serif font-semibold text-stone-700">
                {isFirstPhysicalPage
                  ? isZh
                    ? '尚未收錄實體紀念章'
                    : 'No Physical Stamps Yet'
                  : isZh
                    ? '留白集章頁'
                    : 'Blank Stamp Page'}
              </div>
              <p className="text-[11px] text-stone-500 leading-relaxed max-w-[230px]">
                {isFirstPhysicalPage
                  ? isZh
                    ? '在任一旅程的「回憶 → 紀念章」拍下車站章、百名城／續百名城章或御朱印，系統將自動壓印收錄於此。'
                    : 'Add station stamps, Japan castle stamps, or Goshuin inside any trip’s Memories tab to print them here.'
                  : isZh
                    ? '繼續收集旅途中的車站與景點紀念章，這裡會自動填滿。'
                    : 'Collect more physical stamps on your next journey to fill this page.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:gap-3.5 h-full content-start">
              {items.map((ps, idx) => {
                const catMeta = STAMP_CATEGORY_META[ps.stampCategory];
                const isInk = ps.stampBlend !== 'original';
                const subtleTilt = isInk ? ((idx % 2 === 0 ? -1 : 1) * (1.2 + (idx % 3) * 0.6)) : 0;
                return (
                  <button
                    key={ps.id}
                    type="button"
                    disabled={!interactive}
                    onClick={() => interactive && setInspectPhysicalStamp(ps)}
                    className="group flex flex-col items-center text-center p-1.5 rounded-xl hover:bg-stone-900/[0.04] transition cursor-pointer disabled:pointer-events-none"
                  >
                    <div className="w-full aspect-square max-h-[126px] sm:max-h-[138px] flex items-center justify-center p-1 overflow-hidden">
                      <MediaImage
                        tripId={ps.tripId}
                        ownerId={ps.ownerId}
                        collabId={ps.collabId}
                        src={getPhotoWallSrc(ps.imageUrl)}
                        alt={ps.title}
                        loading="lazy"
                        style={{ transform: subtleTilt ? `rotate(${subtleTilt}deg)` : undefined }}
                        className={`max-h-full max-w-full object-contain transition-transform duration-300 group-hover:scale-105 ${
                          isInk ? 'mix-blend-multiply' : 'rounded-md shadow-xs border border-stone-300/60'
                        }`}
                      />
                    </div>
                    <div className="mt-1 w-full space-y-0.5 px-0.5">
                      <div className="text-[11px] font-semibold text-stone-800 truncate leading-tight">
                        {ps.matchedCastle ? `#${ps.matchedCastle.no} ${ps.matchedCastle.nameZh}` : ps.title}
                      </div>
                      <div className="text-[9px] font-mono tabular-nums text-stone-500 flex items-center justify-center gap-1 truncate">
                        <span>{isZh ? catMeta.shortZh : catMeta.labelEn}</span>
                        {ps.date && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{formatDateSlash(ps.date)}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="relative z-10 pt-2 border-t border-stone-400/30 flex items-center justify-between text-[10px] font-mono text-stone-400">
          <span>{isZh ? '車站 · 名城 · 御朱印 · 景點' : 'STATION · CASTLE · GOSHUIN'}</span>
          <span>P.{String(pageNum).padStart(2, '0')}</span>
        </div>
      </div>
    );
  };

  // Render Archival Appendix Left Page: Japan 47 Prefectures Auto-Collector
  const renderJapanPrefecturesPage = (pageNum: number, side: 'left' | 'single') => {
    const visitedCount = japanCollection.visitedPrefCodes.size;
    return (
      <div
        className={`passport-paper relative flex flex-col justify-between p-4 sm:p-6 min-h-[370px] sm:min-h-[455px] h-full text-stone-800 overflow-hidden select-none ${
          side === 'left'
            ? 'rounded-l-[12px] border-r border-stone-400/35 sm:pr-7'
            : 'rounded-[14px]'
        }`}
      >
        {renderPageSpineEffects(side)}

        <div className="relative z-10 flex items-center justify-between text-[10px] font-mono tracking-[0.18em] text-stone-400 border-b border-stone-400/35 pb-2">
          <span>JAPAN 47 ATLAS</span>
          <span className="font-semibold text-[#9E2A2B] tabular-nums">
            {visitedCount} / 47 {isZh ? '都道府縣' : 'PREF'}
          </span>
        </div>

        <div className="relative z-10 flex-1 py-2.5 space-y-2 overflow-y-auto">
          {JAPAN_REGION_META.map((reg) => {
            const prefs = JAPAN_47_PREFECTURES.filter((p) => p.region === reg.key);
            return (
              <div key={reg.key} className="space-y-1">
                <div className="text-[9px] font-mono tracking-[0.14em] uppercase text-stone-500">
                  {isZh ? reg.labelZh : reg.labelEn}
                </div>
                <div className="flex flex-wrap gap-1">
                  {prefs.map((pref) => {
                    const lit = japanCollection.visitedPrefCodes.has(pref.code);
                    const matchedTrips = japanCollection.prefTripMap.get(pref.code);
                    return (
                      <span
                        key={pref.code}
                        title={
                          lit && matchedTrips?.length
                            ? `${pref.nameZh} (${matchedTrips.join('、')})`
                            : `${pref.nameZh} (${pref.nameEn})`
                        }
                        className={`px-1.5 py-0.5 rounded-[5px] text-[10px] leading-tight font-medium border transition ${
                          lit
                            ? 'bg-[#9E2A2B]/12 border-[#9E2A2B]/55 text-[#8A1F20] font-semibold'
                            : 'bg-stone-200/55 border-stone-300/85 text-stone-500'
                        }`}
                      >
                        {isZh ? pref.nameZh : pref.nameEn}
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="relative z-10 pt-2 border-t border-stone-400/30 flex items-center justify-between text-[10px] font-mono text-stone-400">
          <span>{isZh ? '依行程地點與 GPS 自動點亮' : 'Auto-lit from trips & GPS'}</span>
          <span>P.{String(pageNum).padStart(2, '0')}</span>
        </div>
      </div>
    );
  };

  // Render Archival Appendix Right Page: Japan 100 Famous Castles + Continued 100 Famous Castles Collector
  const renderJapanCastlesPage = (pageNum: number, side: 'right' | 'single', interactive = true) => {
    const castles100 = japanCollection.visitedCastles;
    const castlesZoku = japanCollection.visitedZokuCastles;
    const totalCollected = castles100.length + castlesZoku.length;
    const renderCastleChip = (c: (typeof castles100)[number]) => {
      const linkedStamp = japanCollection.castleStampMap.get(c.no);
      const isZoku = c.series === 'zoku100';
      const toneClass = isZoku
        ? 'border-[#1F4D3F]/45 bg-[#1F4D3F]/[0.07] text-[#1F4D3F]'
        : 'border-[#1E3A5F]/40 bg-[#1E3A5F]/[0.07] text-[#1E3A5F]';

      if (linkedStamp && interactive) {
        return (
          <button
            key={c.no}
            type="button"
            onClick={() => setInspectPhysicalStamp(linkedStamp)}
            title={isZh ? `點擊查看實拍名城章：${c.nameZh}` : `View collected stamp: ${c.nameZh}`}
            className={`px-2.5 py-1 rounded-md border ${toneClass} hover:ring-1 hover:ring-[#9E2A2B]/60 flex items-center gap-1.5 transition cursor-pointer`}
          >
            <span className="text-[9px] font-mono font-bold opacity-75">
              #{String(c.no).padStart(2, '0')}
            </span>
            <span className="text-[11px] font-semibold tracking-tight">{c.nameZh}</span>
            <Stamp className="w-2.5 h-2.5 text-[#9E2A2B] shrink-0" />
          </button>
        );
      }

      return (
        <div
          key={c.no}
          className={`px-2.5 py-1 rounded-md border ${toneClass} flex items-center gap-1.5`}
        >
          <span className="text-[9px] font-mono font-bold opacity-75">
            #{String(c.no).padStart(2, '0')}
          </span>
          <span className="text-[11px] font-semibold tracking-tight">{c.nameZh}</span>
          {linkedStamp && <Stamp className="w-2.5 h-2.5 text-[#9E2A2B] shrink-0" />}
        </div>
      );
    };

    return (
      <div
        className={`passport-paper relative flex flex-col justify-between p-4 sm:p-6 min-h-[370px] sm:min-h-[455px] h-full text-stone-800 overflow-hidden select-none ${
          side === 'right' ? 'rounded-r-[12px] sm:pl-7' : 'rounded-[14px]'
        }`}
      >
        {renderPageSpineEffects(side)}

        <div className="relative z-10 flex items-center justify-between gap-2 text-[10px] font-mono tracking-[0.14em] text-stone-400 border-b border-stone-400/35 pb-2">
          <span>JAPAN CASTLES</span>
          <span className="font-semibold tabular-nums flex items-center gap-1.5">
            <span className="text-[#1E3A5F]">
              {isZh ? '百' : '100'} {castles100.length}/100
            </span>
            <span className="text-stone-400">·</span>
            <span className="text-[#1F4D3F]">
              {isZh ? '續' : 'Zoku'} {castlesZoku.length}/100
            </span>
          </span>
        </div>

        <div className="relative z-10 flex-1 py-3 flex flex-col">
          {totalCollected === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4 space-y-1.5">
              <div className="text-xs font-serif font-semibold text-stone-700">
                {isZh ? '尚未收錄日本百名城／續百名城' : 'No Famous Castles Collected Yet'}
              </div>
              <p className="text-[11px] text-stone-500 leading-relaxed max-w-[240px]">
                {isZh
                  ? '行程景點或回憶包含日本 100 名城（#01–100）或續 100 名城（#101–200，如備中高松城、小倉城），將自動點亮並連動你的實拍名城章。'
                  : 'Add any Japan 100 or Continued 100 Famous Castle to light up your ledger and link your collected stamps.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3 overflow-y-auto max-h-[350px] pr-0.5">
              {castles100.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[9px] font-mono tracking-[0.14em] text-[#1E3A5F]/80 uppercase">
                    {isZh ? `日本百名城 (${castles100.length}/100)` : `TOP 100 CASTLES (${castles100.length}/100)`}
                  </div>
                  <div className="flex flex-wrap gap-1.5 content-start">
                    {castles100.map(renderCastleChip)}
                  </div>
                </div>
              )}

              {castlesZoku.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[9px] font-mono tracking-[0.14em] text-[#1F4D3F]/85 uppercase">
                    {isZh ? `續日本百名城 (${castlesZoku.length}/100)` : `CONTINUED 100 CASTLES (${castlesZoku.length}/100)`}
                  </div>
                  <div className="flex flex-wrap gap-1.5 content-start">
                    {castlesZoku.map(renderCastleChip)}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="relative z-10 pt-2 border-t border-stone-400/30 flex items-center justify-between text-[10px] font-mono text-stone-400">
          <span>
            {japanCollection.castleStampMap.size > 0
              ? isZh
                ? '帶紅章記號可點擊看實拍章'
                : 'Tap stamped castle to inspect'
              : '日本城郭協會 · 100＋續100 名城'}
          </span>
          <span>P.{String(pageNum).padStart(2, '0')}</span>
        </div>
      </div>
    );
  };

  // Resolve Desktop Left + Right faces for any open spread index (>= 1)
  const getDesktopSpreadFaces = (spreadIndex: number, interactive: boolean) => {
    if (spreadIndex <= 1) {
      return {
        left: renderPrefaceLeftPage(interactive),
        right: renderBioDataPage(true),
      };
    }
    if (spreadIndex === japanAppendixIdx) {
      const baseNum = stampPages.length + physicalStampPages.length + 3;
      return {
        left: renderJapanPrefecturesPage(baseNum, 'left'),
        right: renderJapanCastlesPage(baseNum + 1, 'right', interactive),
      };
    }
    if (spreadIndex >= physicalNavStartIdx && spreadIndex < japanAppendixIdx) {
      const physSpread = spreadIndex - physicalNavStartIdx;
      const leftIdx = physSpread * 2;
      const rightIdx = physSpread * 2 + 1;
      const baseNum = stampPages.length + 3;
      return {
        left: renderPhysicalStampsPage(
          physicalStampPages[leftIdx] || [],
          baseNum + leftIdx,
          'left',
          leftIdx === 0,
          interactive
        ),
        right: renderPhysicalStampsPage(
          physicalStampPages[rightIdx] || [],
          baseNum + rightIdx,
          'right',
          false,
          interactive
        ),
      };
    }
    const stampSpread = spreadIndex - 2;
    const leftIdx = stampSpread * 2;
    const rightIdx = stampSpread * 2 + 1;
    return {
      left: renderStampPage(
        stampPages[leftIdx] || [],
        leftIdx + 3,
        'left',
        leftIdx === stampPages.length - 1,
        interactive
      ),
      right: renderStampPage(
        stampPages[rightIdx] || [],
        rightIdx + 3,
        'right',
        rightIdx === stampPages.length - 1,
        interactive
      ),
    };
  };

  // Resolve Mobile Single Page for any open page index (>= 1)
  const getMobilePageFace = (idx: number, interactive: boolean) => {
    if (idx <= 1) {
      return renderBioDataPage(false);
    }
    if (idx === japanAppendixIdx) {
      const castles100 = japanCollection.visitedCastles;
      const castlesZoku = japanCollection.visitedZokuCastles;
      const hasAnyCastle = castles100.length > 0 || castlesZoku.length > 0;
      const pageBase = stampPages.length + physicalStampPages.length + 2;
      return (
        <div className="space-y-3">
          {renderJapanPrefecturesPage(pageBase, 'single')}
          {hasAnyCastle && (
            <div className="passport-paper relative rounded-[14px] p-4 text-stone-800 border border-stone-400/35 space-y-2.5 overflow-hidden">
              {renderPageSpineEffects('single')}
              <div className="relative z-10 flex items-center justify-between text-[10px] font-mono font-semibold pb-1.5 border-b border-stone-400/30">
                <span className="text-stone-600">{isZh ? '日本名城登城錄' : 'JAPAN CASTLES'}</span>
                <span className="tabular-nums flex items-center gap-1.5">
                  <span className="text-[#1E3A5F]">百 {castles100.length}/100</span>
                  <span className="text-stone-400">·</span>
                  <span className="text-[#1F4D3F]">續 {castlesZoku.length}/100</span>
                </span>
              </div>
              {castles100.length > 0 && (
                <div className="relative z-10 flex flex-wrap gap-1.5">
                  {castles100.map((c) => {
                    const linkedStamp = japanCollection.castleStampMap.get(c.no);
                    return linkedStamp && interactive ? (
                      <button
                        key={c.no}
                        type="button"
                        onClick={() => setInspectPhysicalStamp(linkedStamp)}
                        className="px-2 py-0.5 rounded border border-[#1E3A5F]/40 bg-[#1E3A5F]/[0.07] text-[#1E3A5F] text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>#{String(c.no).padStart(2, '0')} {c.nameZh}</span>
                        <Stamp className="w-2.5 h-2.5 text-[#9E2A2B]" />
                      </button>
                    ) : (
                      <span
                        key={c.no}
                        className="px-2 py-0.5 rounded border border-[#1E3A5F]/40 bg-[#1E3A5F]/[0.07] text-[#1E3A5F] text-[10px] font-semibold"
                      >
                        #{String(c.no).padStart(2, '0')} {c.nameZh}
                      </span>
                    );
                  })}
                </div>
              )}
              {castlesZoku.length > 0 && (
                <div className="relative z-10 space-y-1 pt-1 border-t border-stone-400/20">
                  <div className="text-[9px] font-mono text-[#1F4D3F]/80">
                    {isZh ? '續日本百名城' : 'CONTINUED 100'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {castlesZoku.map((c) => {
                      const linkedStamp = japanCollection.castleStampMap.get(c.no);
                      return linkedStamp && interactive ? (
                        <button
                          key={c.no}
                          type="button"
                          onClick={() => setInspectPhysicalStamp(linkedStamp)}
                          className="px-2 py-0.5 rounded border border-[#1F4D3F]/45 bg-[#1F4D3F]/[0.07] text-[#1F4D3F] text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>#{c.no} {c.nameZh}</span>
                          <Stamp className="w-2.5 h-2.5 text-[#9E2A2B]" />
                        </button>
                      ) : (
                        <span
                          key={c.no}
                          className="px-2 py-0.5 rounded border border-[#1F4D3F]/45 bg-[#1F4D3F]/[0.07] text-[#1F4D3F] text-[10px] font-semibold"
                        >
                          #{c.no} {c.nameZh}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      );
    }
    if (idx >= physicalNavStartIdx && idx < japanAppendixIdx) {
      const physIdx = idx - physicalNavStartIdx;
      return renderPhysicalStampsPage(
        physicalStampPages[physIdx] || [],
        stampPages.length + 2 + physIdx,
        'single',
        physIdx === 0,
        interactive
      );
    }
    const stampIdx = idx - 2;
    return renderStampPage(
      stampPages[stampIdx] || [],
      stampIdx + 2,
      'single',
      stampIdx === stampPages.length - 1,
      interactive
    );
  };

  // Dynamic physical page-stack thickness on left vs right edges as user flips through the passport
  const leftStackPx = displayedPageIdx <= 1 ? 3 : Math.min(8, 3 + (displayedPageIdx - 1) * 2);
  const rightStackPx = displayedPageIdx >= maxPageIdx ? 3 : Math.min(8, 3 + (maxPageIdx - displayedPageIdx) * 2);

  return (
    <div className="space-y-3.5 pb-2">
      {/* Minimalist Top Utility Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-zinc-200/80 dark:border-zinc-800">
        <div className="flex items-center gap-3 min-w-0">
          <div>
            <h3 className="text-base font-semibold text-zinc-950 dark:text-white tracking-tight">
              旅行護照
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              已蓋 {summaryStats.stampedCount} 枚
              {physicalStamps.length > 0 ? ` · ${physicalStamps.length} 枚實拍章` : ''}
              {unstampedTripsCount > 0 ? ` · ${unstampedTripsCount} 趟待蓋章` : ''}
              {summaryStats.regionsCount > 0 ? ` · ${summaryStats.regionsCount} 個地區` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Direct 1-Tap Cover Finish Swatches */}
          <div
            className="inline-flex items-center gap-1.5 px-2 py-1.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800"
            role="radiogroup"
            aria-label="護照封面色系"
          >
            {(Object.keys(PASSPORT_COVER_THEMES) as PassportCoverTheme[]).map((key) => {
              const t = PASSPORT_COVER_THEMES[key];
              const selected = passportState.coverTheme === key;
              return (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={`封面：${t.label}`}
                  title={`封面：${t.label}`}
                  onClick={() => updateState((prev) => ({ ...prev, coverTheme: key }))}
                  className={`w-5 h-5 rounded-full transition cursor-pointer flex items-center justify-center ${
                    selected
                      ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-zinc-100 dark:ring-offset-zinc-900 scale-105'
                      : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: t.swatch }}
                />
              );
            })}
          </div>

          <button
            type="button"
            disabled={isExportingPng}
            onClick={handleExportSpreadPng}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
          >
            {isExportingPng ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
            ) : (
              <Download className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
            )}
            <span>{isZh ? '匯出圖檔' : 'PNG'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
            <span>{isZh ? '持照資訊' : 'Holder'}</span>
          </button>

          <button
            type="button"
            onClick={openAddManualStamp}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <Stamp className="w-3.5 h-3.5" />
            <span>{isZh ? '手動補蓋' : 'Add Stamp'}</span>
          </button>
        </div>
      </div>

      {/* Physical Booklet Center Stage */}
      <div
        ref={bookStageRef}
        className="flex flex-col items-center justify-center py-1 sm:py-2"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {safePageIdx === 0 && !pageTurn ? (
          /* ================= COVER PAGE (CLOSED PEBBLE-LEATHER EMBOSSED PASSPORT) ================= */
          <div
            key="passport-cover"
            className={`w-full max-w-[300px] sm:max-w-[328px] ${
              bookTransition === 'close' ? 'passport-cover-close' : 'passport-page-reveal'
            }`}
          >
            <button
              type="button"
              onClick={() => navigateToPage(1)}
              aria-label="翻開旅行護照"
              className="group relative w-full aspect-[3/4.2] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-zinc-500 rounded-r-[22px] rounded-l-[6px] transition-transform duration-300 hover:-translate-y-1 active:scale-[0.99]"
            >
              {/* Multi-leaf striated archival paper block protruding along right & bottom */}
              <div
                aria-hidden="true"
                className="passport-page-stack-right absolute inset-y-[5px] -right-[9px] w-[11px] rounded-r-[16px] border-y border-r border-stone-500/35 shadow-lg"
              />
              <div
                aria-hidden="true"
                className="absolute inset-x-[12px] -bottom-[5px] h-[6px] rounded-b-[10px] bg-gradient-to-b from-[#DFD7C4] to-[#C8BEA8] border-x border-b border-stone-500/30"
              />

              {/* Leather-grained Embossed Hardcover */}
              <div
                className="relative w-full h-full rounded-r-[20px] rounded-l-[6px] p-6 sm:p-7 flex flex-col justify-between overflow-hidden"
                style={{
                  background: `radial-gradient(circle at 22% 16%, rgba(255,255,255,0.095), transparent 54%), linear-gradient(155deg, ${cover.bg} 0%, ${cover.bgDeep} 100%)`,
                  boxShadow:
                    '0 26px 50px -16px rgba(0,0,0,0.52), 0 8px 18px -6px rgba(0,0,0,0.32), inset 14px 0 22px -12px rgba(0,0,0,0.62), inset -2px 0 4px rgba(255,255,255,0.06), inset 0 1px 0 rgba(255,255,255,0.12)',
                }}
              >
                {/* Fine Pebble-Grain Leather Texture */}
                <div
                  aria-hidden="true"
                  className="passport-leather-grain pointer-events-none absolute inset-0 opacity-90 mix-blend-overlay"
                />

                {/* Left Book-Spine Double Binding Groove */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-3.5 w-[2px] bg-gradient-to-r from-black/45 to-transparent"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-[17px] w-[1px] bg-white/[0.08]"
                />

                {/* Blind-Debossed Perimeter Frame + Subtle Fine Stitching */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-3.5 left-6 rounded-r-[13px] rounded-l-[3px] border border-dashed border-white/[0.09]"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-5 left-7 rounded-r-[10px] rounded-l-[2px] border"
                  style={{ borderColor: cover.border }}
                />

                {/* Top Foil Masthead */}
                <div className="relative z-10 text-center pl-2 pt-3 space-y-1">
                  <div
                    className="text-[11px] font-mono tracking-[0.34em] font-semibold"
                    style={{ color: cover.foilMuted }}
                  >
                    HIYORI
                  </div>
                  <div className="passport-foil-text text-[15px] sm:text-base font-semibold tracking-[0.26em] drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]">
                    TRAVEL PASSPORT
                  </div>
                </div>

                {/* Center Gold-Foil Embossed Sunrise Emblem */}
                <div className="relative z-10 pl-2 flex flex-col items-center justify-center gap-4">
                  <div
                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border flex items-center justify-center transition-transform duration-300 group-hover:scale-[1.04]"
                    style={{
                      borderColor: cover.border,
                      boxShadow: 'inset 0 1px 4px rgba(0,0,0,0.35), 0 1px 0 rgba(255,255,255,0.06)',
                    }}
                  >
                    <svg
                      viewBox="0 0 64 64"
                      className="w-16 h-16 sm:w-18 sm:h-18 drop-shadow-[0_1px_1px_rgba(0,0,0,0.5)]"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      style={{ color: cover.foil }}
                    >
                      <circle cx="32" cy="32" r="27" stroke="currentColor" strokeWidth="1" strokeDasharray="2 3" opacity="0.72" />
                      <circle cx="32" cy="23" r="5.5" fill="currentColor" />
                      <path
                        d="M14 43C20.6 35.4 26.2 33 32 33C37.8 33 43.4 35.4 50 43"
                        stroke="currentColor"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                      />
                      <line x1="18" y1="48" x2="46" y2="48" stroke="currentColor" strokeWidth="1.1" opacity="0.6" />
                    </svg>
                  </div>

                  <div
                    className="text-xs tracking-[0.38em] font-medium drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]"
                    style={{ color: cover.foilMuted }}
                  >
                    旅行護照
                  </div>
                </div>

                {/* Bottom e-Passport Biometric Mark */}
                <div className="relative z-10 pl-2 pb-2 flex flex-col items-center gap-3">
                  <div
                    className="text-[10px] font-mono tabular-nums tracking-[0.22em]"
                    style={{ color: cover.foilMuted }}
                  >
                    {passportState.passportNo}
                  </div>
                  <svg
                    viewBox="0 0 36 22"
                    className="w-7 h-4 opacity-80 drop-shadow-[0_1px_1px_rgba(0,0,0,0.45)]"
                    fill="none"
                    style={{ color: cover.foil }}
                  >
                    <rect x="1.5" y="1.5" width="33" height="19" rx="2.5" stroke="currentColor" strokeWidth="1.5" />
                    <line x1="2" y1="11" x2="12" y2="11" stroke="currentColor" strokeWidth="1.4" />
                    <line x1="24" y1="11" x2="34" y2="11" stroke="currentColor" strokeWidth="1.4" />
                    <circle cx="18" cy="11" r="4.2" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </div>
              </div>
            </button>
          </div>
        ) : (
          /* ================= OPEN BOOKLET WITH TRUE 3D DOUBLE-SIDED PAGE FLIP ================= */
          <div
            className={`relative w-full ${
              isMobile ? 'max-w-[390px]' : 'max-w-[836px]'
            } ${bookTransition === 'open' ? 'passport-book-open' : ''}`}
          >
            {/* Outer Pebble-Leather Hardcover Binding Frame */}
            <div
              className="relative rounded-[18px] p-2 sm:p-2.5 transition-colors"
              style={{
                background: `linear-gradient(160deg, ${cover.bg} 0%, ${cover.bgDeep} 100%)`,
                boxShadow:
                  '0 28px 56px -18px rgba(0,0,0,0.5), 0 10px 20px -8px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.1)',
              }}
            >
              <div
                aria-hidden="true"
                className="passport-leather-grain pointer-events-none absolute inset-0 rounded-[18px] opacity-85 mix-blend-overlay"
              />

              {/* Subtle Silk Ribbon Bookmark Tail Peeking Below Center Spine (Desktop) */}
              {!isMobile && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 -bottom-3.5 w-3.5 h-5 z-0"
                >
                  <svg viewBox="0 0 14 20" className="w-full h-full drop-shadow-sm" fill="none">
                    <path
                      d="M1 0H13V19L7 14.5L1 19V0Z"
                      fill={passportState.coverTheme === 'burgundy' ? '#C9A86A' : '#7B2429'}
                    />
                  </svg>
                </div>
              )}

              {isMobile ? (
                /* Mobile Single-Page Hinged 3D Flip Stage */
                <div className="passport-mobile-scene relative flex items-stretch">
                  <div className="relative flex-1 min-w-0 rounded-[14px] shadow-[0_6px_18px_rgba(0,0,0,0.22)]">
                    {pageTurn ? (
                      pageTurn.direction === 'forward' ? (
                        <>
                          <div>{getMobilePageFace(pageTurn.to, false)}</div>
                          <div
                            key={`mob-out-${pageTurn.nonce}`}
                            className="passport-mobile-flip-out absolute inset-0 z-20 pointer-events-none shadow-2xl rounded-[14px]"
                          >
                            {getMobilePageFace(pageTurn.from, false)}
                          </div>
                        </>
                      ) : (
                        <>
                          <div>{getMobilePageFace(pageTurn.from, false)}</div>
                          <div
                            key={`mob-in-${pageTurn.nonce}`}
                            className="passport-mobile-flip-in absolute inset-0 z-20 pointer-events-none shadow-2xl rounded-[14px]"
                          >
                            {getMobilePageFace(pageTurn.to, false)}
                          </div>
                        </>
                      )
                    ) : (
                      <div>{getMobilePageFace(safePageIdx, true)}</div>
                    )}
                  </div>
                  {/* Right paper stack edge on mobile */}
                  <div
                    aria-hidden="true"
                    style={{ width: `${Math.max(4, rightStackPx)}px` }}
                    className="passport-page-stack-right my-1.5 rounded-r-[6px] border-y border-r border-stone-500/30 shrink-0"
                  />
                </div>
              ) : (
                /* Desktop Two-Page Open Spread + True Double-Sided 3D Flipping Leaf */
                <div className="relative flex items-stretch">
                  {/* Dynamic Left Stacked Paper Leaves */}
                  <div
                    aria-hidden="true"
                    style={{ width: `${leftStackPx}px` }}
                    className="passport-page-stack-left my-1.5 rounded-l-[5px] border-y border-l border-stone-500/30 shrink-0 transition-[width] duration-300"
                  />

                  <div className="passport-scene relative flex-1 min-w-0 rounded-[12px] shadow-[0_8px_22px_rgba(0,0,0,0.24)]">
                    {(() => {
                      const settled = getDesktopSpreadFaces(safePageIdx, !pageTurn);
                      const fromFaces = pageTurn ? getDesktopSpreadFaces(pageTurn.from, false) : null;
                      const toFaces = pageTurn ? getDesktopSpreadFaces(pageTurn.to, false) : null;

                      const baseLeft = pageTurn
                        ? pageTurn.direction === 'forward'
                          ? fromFaces!.left
                          : toFaces!.left
                        : settled.left;

                      const baseRight = pageTurn
                        ? pageTurn.direction === 'forward'
                          ? toFaces!.right
                          : fromFaces!.right
                        : settled.right;

                      return (
                        <div className="relative grid grid-cols-2 rounded-[12px]">
                          {/* Base Left & Right Pages */}
                          <div className="relative min-w-0">
                            {baseLeft}
                            {pageTurn && pageTurn.direction === 'backward' && (
                              <div
                                aria-hidden="true"
                                className="passport-turn-shadow pointer-events-none absolute inset-0 rounded-l-[12px] bg-gradient-to-l from-black/55 via-black/15 to-transparent z-10"
                              />
                            )}
                          </div>

                          <div className="relative min-w-0">
                            {baseRight}
                            {pageTurn && pageTurn.direction === 'forward' && (
                              <div
                                aria-hidden="true"
                                className="passport-turn-shadow pointer-events-none absolute inset-0 rounded-r-[12px] bg-gradient-to-r from-black/55 via-black/15 to-transparent z-10"
                              />
                            )}
                          </div>

                          {/* Center Stitched Binding Thread Marks */}
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-4 left-1/2 -translate-x-1/2 w-[3px] z-20 flex flex-col justify-between items-center py-6"
                          >
                            {[0, 1, 2, 3].map((s) => (
                              <span
                                key={s}
                                className="w-[1.5px] h-5 rounded-full bg-stone-500/40 shadow-[0_0_2px_rgba(0,0,0,0.25)]"
                              />
                            ))}
                          </div>

                          {/* Real Double-Sided 3D Turning Leaf (Forward: Right -> Left; Backward: Left -> Right) */}
                          {pageTurn && fromFaces && toFaces && (
                            <div
                              key={`leaf-${pageTurn.nonce}`}
                              className={`passport-leaf pointer-events-none absolute top-0 bottom-0 w-1/2 z-30 ${
                                pageTurn.direction === 'forward'
                                  ? 'left-1/2 passport-leaf-forward'
                                  : 'left-0 passport-leaf-backward'
                              }`}
                            >
                              {/* Front Face of Turning Leaf */}
                              <div className="passport-leaf-face absolute inset-0 shadow-2xl">
                                {pageTurn.direction === 'forward' ? fromFaces.right : fromFaces.left}
                                <div
                                  aria-hidden="true"
                                  className="passport-leaf-sheen pointer-events-none absolute inset-0 bg-gradient-to-r from-black/15 via-white/35 to-black/10"
                                />
                              </div>

                              {/* Back Face of Turning Leaf (visible past 90 deg!) */}
                              <div className="passport-leaf-face-back absolute inset-0 shadow-2xl">
                                {pageTurn.direction === 'forward' ? toFaces.left : toFaces.right}
                                <div
                                  aria-hidden="true"
                                  className="passport-leaf-sheen pointer-events-none absolute inset-0 bg-gradient-to-l from-black/15 via-white/30 to-black/10"
                                />
                              </div>
                            </div>
                          )}

                          {/* Tactile Direct-Click Bottom Page Corners (Flip like a real book!) */}
                          {!pageTurn && safePageIdx > 0 && (
                            <button
                              type="button"
                              onClick={() => navigateToPage(safePageIdx - 1)}
                              aria-label="翻回上一頁"
                              title="翻回上一頁"
                              className="group/corner-l absolute bottom-0 left-0 w-12 h-12 z-20 rounded-bl-[12px] cursor-pointer focus-visible:outline-2 focus-visible:outline-stone-500"
                            >
                              <span
                                aria-hidden="true"
                                className="block w-full h-full rounded-bl-[12px] bg-gradient-to-tr from-stone-900/0 group-hover/corner-l:from-stone-900/[0.12] via-transparent to-transparent transition"
                              />
                            </button>
                          )}

                          {!pageTurn && safePageIdx < maxPageIdx && (
                            <button
                              type="button"
                              onClick={() => navigateToPage(safePageIdx + 1)}
                              aria-label="翻到下一頁"
                              title="翻到下一頁"
                              className="group/corner-r absolute bottom-0 right-0 w-12 h-12 z-20 rounded-br-[12px] cursor-pointer focus-visible:outline-2 focus-visible:outline-stone-500"
                            >
                              <span
                                aria-hidden="true"
                                className="block w-full h-full rounded-br-[12px] bg-gradient-to-tl from-stone-900/0 group-hover/corner-r:from-stone-900/[0.14] via-transparent to-transparent transition"
                              />
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>

                  {/* Dynamic Right Stacked Paper Leaves */}
                  <div
                    aria-hidden="true"
                    style={{ width: `${rightStackPx}px` }}
                    className="passport-page-stack-right my-1.5 rounded-r-[5px] border-y border-r border-stone-500/30 shrink-0 transition-[width] duration-300"
                  />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Flip Controls & Page Index */}
      <div className="flex items-center justify-between gap-2 pt-1 max-w-[836px] mx-auto">
        <button
          type="button"
          onClick={() => navigateToPage(displayedPageIdx - 1)}
          disabled={displayedPageIdx === 0}
          aria-label="上一頁"
          className="min-w-[38px] min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-800 dark:text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          <span className="hidden sm:inline">上一頁</span>
        </button>

        <div className="flex-1 min-w-0 flex items-center justify-center gap-1.5 overflow-x-auto scrollbar-none py-1.5 px-1">
          {navItems.map((item) => {
            const active = displayedPageIdx === item.idx;
            return (
              <button
                key={item.idx}
                type="button"
                onClick={() => navigateToPage(item.idx)}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg text-[11px] font-mono tabular-nums whitespace-nowrap shrink-0 transition cursor-pointer ${
                  active
                    ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                    : 'text-zinc-500 dark:text-zinc-400 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 hover:text-zinc-900 dark:hover:text-zinc-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => navigateToPage(displayedPageIdx + 1)}
          disabled={displayedPageIdx >= maxPageIdx}
          aria-label="下一頁"
          className="min-w-[38px] min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-800 dark:text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer shrink-0"
        >
          <span className="hidden sm:inline">下一頁</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

      {/* ================= PHYSICAL COLLECTED STAMP INSPECTOR SHEET ================= */}
      {inspectPhysicalStamp && (
        <IosModalSheet
          onClose={() => setInspectPhysicalStamp(null)}
          variant="grouped"
          maxWidthClass="sm:max-w-md"
          zIndexClass="z-[94]"
          ariaLabel={isZh ? '實拍紀念章詳情' : 'Collected Stamp Details'}
        >
          <IosNavBar
            title={
              inspectPhysicalStamp.matchedCastle
                ? `#${inspectPhysicalStamp.matchedCastle.no} ${inspectPhysicalStamp.matchedCastle.nameZh}`
                : inspectPhysicalStamp.title
            }
            subtitle={inspectPhysicalStamp.date ? formatDateSlash(inspectPhysicalStamp.date) : undefined}
            leftLabel=""
            rightLabel={isZh ? '完成' : 'Done'}
            onRightClick={() => setInspectPhysicalStamp(null)}
          />
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
            <div className="passport-paper rounded-2xl border border-stone-300/80 p-5 flex items-center justify-center">
              <MediaImage
                tripId={inspectPhysicalStamp.tripId}
                ownerId={inspectPhysicalStamp.ownerId}
                collabId={inspectPhysicalStamp.collabId}
                src={getPhotoWallSrc(inspectPhysicalStamp.imageUrl)}
                alt={inspectPhysicalStamp.title}
                className={`max-h-[290px] max-w-full object-contain ${
                  inspectPhysicalStamp.stampBlend !== 'original'
                    ? 'mix-blend-multiply'
                    : 'rounded-lg shadow-xs'
                }`}
              />
            </div>

            <IosInsetGroup>
              <div className="px-4 py-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-white truncate">
                    {inspectPhysicalStamp.title}
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 text-[10px] font-mono shrink-0">
                    {isZh
                      ? STAMP_CATEGORY_META[inspectPhysicalStamp.stampCategory].labelZh
                      : STAMP_CATEGORY_META[inspectPhysicalStamp.stampCategory].labelEn}
                  </span>
                </div>
                {inspectPhysicalStamp.matchedCastle && (
                  <div className="text-xs font-medium text-[#1E3A5F] dark:text-sky-300">
                    {inspectPhysicalStamp.matchedCastle.series === 'zoku100'
                      ? isZh
                        ? `續日本 100 名城 · 第 ${inspectPhysicalStamp.matchedCastle.no} 號`
                        : `Continued Japan 100 Famous Castles #${inspectPhysicalStamp.matchedCastle.no}`
                      : isZh
                        ? `日本 100 名城 · 第 ${inspectPhysicalStamp.matchedCastle.no} 號`
                        : `Japan 100 Famous Castles #${inspectPhysicalStamp.matchedCastle.no}`}
                  </div>
                )}
                <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  {inspectPhysicalStamp.tripTitle}
                  {inspectPhysicalStamp.date ? ` · ${formatDateSlash(inspectPhysicalStamp.date)}` : ''}
                </div>
                {inspectPhysicalStamp.caption &&
                  inspectPhysicalStamp.caption !== inspectPhysicalStamp.title && (
                    <p className="text-xs text-zinc-600 dark:text-zinc-300 pt-1 leading-relaxed">
                      {inspectPhysicalStamp.caption}
                    </p>
                  )}
              </div>
            </IosInsetGroup>

            <button
              type="button"
              onClick={() => {
                const targetTripId = inspectPhysicalStamp.tripId;
                const targetSpotId = inspectPhysicalStamp.spotId;
                setInspectPhysicalStamp(null);
                onSelectTrip(targetTripId, targetSpotId);
                onCloseHub();
              }}
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <span>{isZh ? '前往該趟旅程回憶' : 'Open Trip Memories'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </IosModalSheet>
      )}

      {/* ================= STAMP INSPECTOR SHEET ================= */}
      {inspectedStamp && (
        <IosModalSheet
          onClose={() => setInspectStampId(null)}
          variant="grouped"
          maxWidthClass="sm:max-w-md"
          zIndexClass="z-[92]"
          ariaLabel="印章詳情"
        >
          <IosNavBar
            title={inspectedStamp.destination}
            subtitle={inspectedStamp.date ? formatDateSlash(inspectedStamp.date) : undefined}
            leftLabel=""
            rightLabel="完成"
            onRightClick={() => setInspectStampId(null)}
          />
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
            <div className="passport-paper rounded-2xl border border-stone-300/80 py-6 px-4 flex flex-col items-center justify-center">
              <div
                style={{ transform: `rotate(${inspectedStamp.rotationDeg * 0.6}deg)` }}
                className="w-48 mix-blend-multiply"
              >
                <PassportStampSvg
                  regionCode={inspectedStamp.regionCode}
                  countryLabel={inspectedStamp.countryLabel}
                  destination={inspectedStamp.destination}
                  date={inspectedStamp.date}
                  days={inspectedStamp.days}
                  shape={inspectedStamp.shape}
                  ink={inspectedStamp.ink}
                />
              </div>
            </div>

            <IosInsetGroup>
              <div className="px-4 py-3 space-y-1">
                <div className="text-sm font-semibold text-zinc-900 dark:text-white">
                  {inspectedStamp.title}
                </div>
                <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                  {inspectedStamp.date ? formatDateSlash(inspectedStamp.date) : '未定日期'}
                  {inspectedStamp.endDate && inspectedStamp.endDate !== inspectedStamp.date
                    ? ` – ${formatDateSlash(inspectedStamp.endDate)}`
                    : ''}
                  {` · ${inspectedStamp.days} 天`}
                </div>
                {inspectedStamp.source === 'trip' && (
                  <div className="text-xs text-zinc-500 dark:text-zinc-400 font-mono tabular-nums pt-0.5">
                    已造訪 {inspectedStamp.spotsVisited}/{inspectedStamp.spotsTotal} 處 · {inspectedStamp.photosCount} 張相片
                  </div>
                )}
                {inspectedStamp.note && (
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 pt-1 leading-relaxed">
                    {inspectedStamp.note}
                  </p>
                )}
              </div>
            </IosInsetGroup>

            <IosInsetGroup header="印章樣式">
              <div className="px-4 py-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">油墨</span>
                  <div className="flex items-center gap-2">
                    {(Object.keys(PASSPORT_INK_PALETTE) as PassportStampInk[]).map((inkKey) => {
                      const inkInfo = PASSPORT_INK_PALETTE[inkKey];
                      const active = inspectedStamp.ink === inkKey;
                      return (
                        <button
                          key={inkKey}
                          type="button"
                          onClick={() => handleCustomizeStamp(inspectedStamp, { ink: inkKey })}
                          title={inkInfo.label}
                          aria-label={`油墨：${inkInfo.label}`}
                          className={`w-6 h-6 rounded-full transition cursor-pointer ${
                            active
                              ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-zinc-100 dark:ring-offset-zinc-900 scale-105'
                              : 'opacity-70 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: inkInfo.hex }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 shrink-0">印章形狀</span>
                  <div className="flex items-center gap-1 flex-wrap justify-end">
                    {PASSPORT_STAMP_SHAPES.map((s) => {
                      const active = inspectedStamp.shape === s.key;
                      return (
                        <button
                          key={s.key}
                          type="button"
                          onClick={() => handleCustomizeStamp(inspectedStamp, { shape: s.key })}
                          className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                            active
                              ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                              : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </IosInsetGroup>

            <div className="flex items-center gap-2">
              {inspectedStamp.source === 'trip' && inspectedStamp.tripId && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = inspectedStamp.tripId!;
                      setInspectStampId(null);
                      onSelectTrip(targetId);
                      onCloseHub();
                    }}
                    className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                  >
                    <span>前往此旅程</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleUnstampTrip(inspectedStamp.tripId!)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-600 dark:text-zinc-300 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
                    title="恢復為待蓋章狀態"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>收起印章</span>
                  </button>
                </>
              )}

              {inspectedStamp.source === 'manual' && (
                <button
                  type="button"
                  onClick={() => handleDeleteManualStamp(inspectedStamp.id)}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-zinc-900 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>刪除此補蓋印章</span>
                </button>
              )}
            </div>
          </div>
        </IosModalSheet>
      )}

      {/* ================= MANUAL STAMP CREATOR SHEET ================= */}
      {showAddStamp && (
        <IosModalSheet
          onClose={() => setShowAddStamp(false)}
          variant="grouped"
          maxWidthClass="sm:max-w-md"
          zIndexClass="z-[92]"
          ariaLabel="手動補蓋印章"
        >
          <IosNavBar
            title="手動補蓋印章"
            leftLabel="取消"
            onLeftClick={() => setShowAddStamp(false)}
            rightLabel="蓋上護照"
            rightDisabled={!newDestination.trim()}
            onRightClick={handleCommitManualStamp}
          />
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
            <div className="passport-paper rounded-2xl border border-stone-300/80 py-5 px-4 flex flex-col items-center justify-center">
              <div className="w-44 -rotate-2 mix-blend-multiply">
                <PassportStampSvg
                  regionCode={newCode || inferStampGeo(newDestination || 'TYO').regionCode}
                  countryLabel={newCountry || inferStampGeo(newDestination || '東京').countryLabel}
                  destination={newDestination.trim() || '目的地'}
                  date={newDate}
                  days={Math.max(1, parseInt(newDays, 10) || 1)}
                  shape={newShape}
                  ink={newInk}
                />
              </div>
            </div>

            <IosInsetGroup>
              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  目的地
                </span>
                <input
                  type="text"
                  autoFocus
                  value={newDestination}
                  onChange={(e) => handleDestinationInputChange(e.target.value)}
                  placeholder="京都、北海道"
                  className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-sm font-medium text-zinc-900 dark:text-white placeholder:text-zinc-400 outline-none"
                />
              </div>

              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  機場／代碼
                </span>
                <input
                  type="text"
                  maxLength={4}
                  value={newCode}
                  onChange={(e) => {
                    setCodeEditedManually(true);
                    setNewCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                  }}
                  placeholder="如 KYO"
                  className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-sm font-mono uppercase text-zinc-900 dark:text-white placeholder:text-zinc-400 outline-none"
                />
              </div>

              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  國家／區域
                </span>
                <input
                  type="text"
                  maxLength={18}
                  value={newCountry}
                  onChange={(e) => {
                    setCountryEditedManually(true);
                    setNewCountry(e.target.value.toUpperCase());
                  }}
                  placeholder="JAPAN"
                  className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-xs font-mono uppercase text-zinc-900 dark:text-white placeholder:text-zinc-400 outline-none"
                />
              </div>

              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  出發日期
                </span>
                <input
                  type="date"
                  value={newDate}
                  onChange={(e) => setNewDate(e.target.value)}
                  className="bg-transparent text-right text-[16px] sm:text-xs font-mono tabular-nums text-zinc-900 dark:text-white outline-none"
                />
              </div>

              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  停留天數
                </span>
                <input
                  type="number"
                  min={1}
                  max={99}
                  inputMode="numeric"
                  value={newDays}
                  onChange={(e) => setNewDays(e.target.value)}
                  className="w-20 bg-transparent text-right text-[16px] sm:text-sm font-mono tabular-nums text-zinc-900 dark:text-white outline-none"
                />
              </div>

              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-16 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  短記
                </span>
                <input
                  type="text"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="選填"
                  className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 outline-none"
                />
              </div>
            </IosInsetGroup>

            <IosInsetGroup header="印章樣式">
              <div className="px-4 py-3 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">油墨</span>
                  <div className="flex items-center gap-2">
                    {(Object.keys(PASSPORT_INK_PALETTE) as PassportStampInk[]).map((inkKey) => {
                      const inkInfo = PASSPORT_INK_PALETTE[inkKey];
                      const active = newInk === inkKey;
                      return (
                        <button
                          key={inkKey}
                          type="button"
                          onClick={() => setNewInk(inkKey)}
                          title={inkInfo.label}
                          aria-label={`油墨：${inkInfo.label}`}
                          className={`w-6 h-6 rounded-full transition cursor-pointer ${
                            active
                              ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-zinc-100 dark:ring-offset-zinc-900 scale-105'
                              : 'opacity-70 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: inkInfo.hex }}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                  <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400 shrink-0">形狀</span>
                  <div className="flex items-center gap-1 flex-wrap justify-end">
                    {PASSPORT_STAMP_SHAPES.map((s) => (
                      <button
                        key={s.key}
                        type="button"
                        onClick={() => setNewShape(s.key)}
                        className={`min-h-[30px] px-2.5 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
                          newShape === s.key
                            ? 'bg-zinc-950 dark:bg-zinc-100 text-white dark:text-zinc-950 font-semibold'
                            : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </IosInsetGroup>
          </div>
        </IosModalSheet>
      )}

      {/* ================= PASSPORT HOLDER SETTINGS SHEET ================= */}
      {showSettings && (
        <IosModalSheet
          onClose={() => setShowSettings(false)}
          variant="grouped"
          maxWidthClass="sm:max-w-md"
          zIndexClass="z-[92]"
          ariaLabel="持照人與護照設定"
        >
          <IosNavBar
            title="持照資訊"
            leftLabel=""
            rightLabel="完成"
            onRightClick={() => setShowSettings(false)}
          />
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 space-y-4 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))]">
            <IosInsetGroup header="護照資訊">
              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-20 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  持照人姓名
                </span>
                <input
                  type="text"
                  value={passportState.holderName}
                  onChange={(e) =>
                    updateState((prev) => ({ ...prev, holderName: e.target.value }))
                  }
                  placeholder={currentUser?.displayName || '日和旅人'}
                  className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 outline-none"
                />
              </div>

              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-20 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  扉頁題字
                </span>
                <input
                  type="text"
                  maxLength={24}
                  value={passportState.holderMotto}
                  onChange={(e) =>
                    updateState((prev) => ({ ...prev, holderMotto: e.target.value }))
                  }
                  placeholder="日和旅途"
                  className="flex-1 min-w-0 bg-transparent text-right text-[16px] sm:text-sm text-zinc-900 dark:text-white placeholder:text-zinc-400 outline-none"
                />
              </div>

              <div className="px-4 py-2.5 min-h-[46px] flex items-center justify-between gap-3">
                <span className="w-20 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  國別代碼
                </span>
                <select
                  value={passportState.nationalityCode}
                  onChange={(e) =>
                    updateState((prev) => ({ ...prev, nationalityCode: e.target.value }))
                  }
                  className="bg-transparent text-right text-[16px] sm:text-xs font-mono font-semibold text-zinc-900 dark:text-white outline-none cursor-pointer"
                >
                  {NATIONALITY_CODES.map((c) => (
                    <option key={c.code} value={c.code} className="bg-white dark:bg-zinc-900">
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="px-4 py-2.5 min-h-[44px] flex items-center justify-between gap-3">
                <span className="w-20 shrink-0 text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  護照編號
                </span>
                <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                  {passportState.passportNo}
                </span>
              </div>
            </IosInsetGroup>

            <IosInsetGroup header="封面材質色系">
              <div className="p-3 grid grid-cols-4 gap-2">
                {(Object.keys(PASSPORT_COVER_THEMES) as PassportCoverTheme[]).map((key) => {
                  const t = PASSPORT_COVER_THEMES[key];
                  const active = passportState.coverTheme === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => updateState((prev) => ({ ...prev, coverTheme: key }))}
                      className={`py-2.5 px-2 rounded-xl border flex flex-col items-center gap-1.5 transition cursor-pointer ${
                        active
                          ? 'border-zinc-950 dark:border-zinc-100 bg-zinc-100 dark:bg-zinc-800'
                          : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-400'
                      }`}
                    >
                      <span
                        className="w-6 h-6 rounded-full border border-black/15"
                        style={{ backgroundColor: t.swatch }}
                      />
                      <span className="text-[11px] font-medium text-zinc-800 dark:text-zinc-200">
                        {t.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </IosInsetGroup>
          </div>
        </IosModalSheet>
      )}
    </div>
  );
};
