import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { Trip } from '../../types/itinerary';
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
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Stamp,
  Trash2,
} from 'lucide-react';

interface TravelPassportViewProps {
  trips: Trip[];
  currentUser?: User | null;
  onSelectTrip: (tripId: string, targetSpotId?: string) => void;
  onCloseHub: () => void;
}

const STAMPS_PER_PAGE = 4;

export const TravelPassportView: React.FC<TravelPassportViewProps> = ({
  trips,
  currentUser = null,
  onSelectTrip,
  onCloseHub,
}) => {
  const isMobile = useIsMobileViewport();
  const [passportState, setPassportState] = useState<PassportState>(() => loadPassportState());
  const [pageIdx, setPageIdx] = useState<number>(0);
  const [justStampedId, setJustStampedId] = useState<string | null>(null);
  const [inspectStampId, setInspectStampId] = useState<string | null>(null);
  const [showAddStamp, setShowAddStamp] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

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

  // Touch swipe tracking for mobile booklet flipping
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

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

  // Aggregate passport summary stats (from stamped entries + trips)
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

  // Split stamps into physical 4-slot passport pages (minimum 2 pages so desktop spread 2 always has Left + Right pages)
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

  // Build navigable views: Desktop = Spreads (0: Cover, 1: Bio Spread, 2+: 2-page Stamp Spreads);
  // Mobile = Single Pages (0: Cover, 1: Bio Page, 2+: Individual Stamp Pages)
  const navItems = useMemo(() => {
    const items: Array<{ idx: number; label: string }> = [
      { idx: 0, label: '封面' },
      { idx: 1, label: '個資' },
    ];
    if (isMobile) {
      stampPages.forEach((_, i) => {
        items.push({ idx: i + 2, label: `P.${String(i + 2).padStart(2, '0')}` });
      });
    } else {
      for (let i = 0; i < stampPages.length; i += 2) {
        const leftNum = String(i + 3).padStart(2, '0');
        const rightNum = String(i + 4).padStart(2, '0');
        items.push({ idx: 2 + i / 2, label: `P.${leftNum}–${rightNum}` });
      }
    }
    return items;
  }, [stampPages, isMobile]);

  const maxPageIdx = navItems.length - 1;
  const safePageIdx = Math.min(pageIdx, maxPageIdx);

  useEffect(() => {
    if (pageIdx > maxPageIdx) {
      setPageIdx(maxPageIdx);
    }
  }, [pageIdx, maxPageIdx]);

  // Keyboard arrow flipping when no sub-modal is open
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showAddStamp || showSettings || inspectStampId) return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPageIdx((p) => Math.min(maxPageIdx, p + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPageIdx((p) => Math.max(0, p - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [maxPageIdx, showAddStamp, showSettings, inspectStampId]);

  // Clear stamp-press animation highlight after settling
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

  // Tactile stamping ritual for an unstamped trip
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
    updateState((prev) => ({
      ...prev,
      manualStamps: prev.manualStamps.filter((m) => m.id !== id),
    }));
    setInspectStampId(null);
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

    // Jump straight to the passport page where the newly stamped entry lands
    const nextResolved = resolveAllPassportStamps(trips, nextState);
    const newIndex = nextResolved.findIndex((s) => s.id === created.id);
    if (newIndex >= 0) {
      const stampPageZeroBased = Math.floor(newIndex / STAMPS_PER_PAGE);
      setPageIdx(isMobile ? 2 + stampPageZeroBased : 2 + Math.floor(stampPageZeroBased / 2));
    } else {
      setPageIdx(2);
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
      if (dx < 0 && safePageIdx < maxPageIdx) setPageIdx((p) => Math.min(maxPageIdx, p + 1));
      if (dx > 0 && safePageIdx > 0) setPageIdx((p) => Math.max(0, p - 1));
    }
  };

  // Render a single archival passport stamp page (4 slots in 2x2 grid)
  const renderStampPage = (
    stamps: ResolvedPassportStamp[],
    pageNumber: number,
    side: 'left' | 'right' | 'single',
    showAddSlot: boolean
  ) => {
    const slotsCount = STAMPS_PER_PAGE;
    return (
      <div
        className={`passport-paper relative flex flex-col justify-between p-4 sm:p-6 min-h-[370px] sm:min-h-[455px] text-stone-800 select-none overflow-hidden ${
          side === 'left'
            ? 'rounded-l-[14px] border-r border-stone-300/60'
            : side === 'right'
              ? 'rounded-r-[14px]'
              : 'rounded-[16px]'
        }`}
      >
        {/* Subtle book-spine shadow gradient */}
        {side === 'left' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-9 bg-gradient-to-l from-stone-900/[0.11] via-stone-900/[0.03] to-transparent"
          />
        )}
        {side === 'right' && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-9 bg-gradient-to-r from-stone-900/[0.11] via-stone-900/[0.03] to-transparent"
          />
        )}

        {/* Delicate archival security watermark */}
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

        {/* Top hairline header */}
        <div className="relative z-10 flex items-center justify-between text-[10px] font-mono tracking-[0.22em] text-stone-400 pb-2 border-b border-stone-300/55">
          <span>VISAS · 出入境紀錄</span>
          <span>HIYORI</span>
        </div>

        {/* 2x2 Stamp Grid */}
        <div className="relative z-10 flex-1 grid grid-cols-2 gap-3 sm:gap-4 py-4 place-items-center">
          {Array.from({ length: slotsCount }).map((_, idx) => {
            const stamp = stamps[idx];
            if (stamp) {
              const isJustStamped = justStampedId === stamp.id;
              return (
                <button
                  key={stamp.id}
                  type="button"
                  onClick={() => {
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
                  className="group relative w-full max-w-[168px] flex flex-col items-center justify-center p-1.5 rounded-xl focus-visible:outline-2 focus-visible:outline-stone-500 cursor-pointer transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97]"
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

            // Show ONE subtle manual stamp invitation in the very first empty slot of the final page
            const isFirstEmptySlot = showAddSlot && idx === stamps.length;
            if (isFirstEmptySlot) {
              return (
                <button
                  key={`add-slot-${pageNumber}-${idx}`}
                  type="button"
                  onClick={openAddManualStamp}
                  className="w-full max-w-[152px] aspect-[4/3] rounded-xl border border-stone-400/35 hover:border-stone-500/65 bg-stone-200/20 hover:bg-stone-200/45 flex flex-col items-center justify-center gap-1.5 text-stone-500 hover:text-stone-800 transition cursor-pointer"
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

        {/* Bottom page folio number */}
        <div
          className={`relative z-10 flex items-center text-[10px] font-mono tabular-nums tracking-[0.2em] text-stone-400 pt-2 border-t border-stone-300/50 ${
            side === 'right' ? 'justify-end' : side === 'left' ? 'justify-start' : 'justify-between'
          }`}
        >
          {side === 'single' && <span>{passportState.passportNo}</span>}
          <span>{String(pageNumber).padStart(2, '0')}</span>
        </div>
      </div>
    );
  };

  // Render the Biodata Page (used as Right page on Desktop Spread 1, or full Page 1 on Mobile)
  const renderBioDataPage = (isRightOfSpread: boolean) => (
    <div
      className={`passport-paper relative flex flex-col justify-between p-4 sm:p-6 min-h-[370px] sm:min-h-[455px] text-stone-800 overflow-hidden ${
        isRightOfSpread ? 'rounded-r-[14px]' : 'rounded-[16px]'
      }`}
    >
      {isRightOfSpread && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-9 bg-gradient-to-r from-stone-900/[0.11] via-stone-900/[0.03] to-transparent"
        />
      )}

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
        {/* Top Official Masthead */}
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

        {/* Portrait / Monogram + Holder Biodata */}
        <div className="flex items-start gap-4">
          {/* Portrait frame */}
          <div className="w-[84px] h-[106px] sm:w-[92px] sm:h-[116px] shrink-0 rounded-lg border border-stone-400/55 bg-stone-200/60 overflow-hidden flex flex-col items-center justify-center relative">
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

          {/* Fields */}
          <div className="flex-1 min-w-0 space-y-2.5 text-xs">
            <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
              <div>
                <div className="text-[8.5px] sm:text-[9px] font-mono tracking-[0.12em] text-stone-400 whitespace-nowrap">TYPE / 種類</div>
                <div className="font-mono font-bold text-stone-900">P</div>
              </div>
              <div>
                <div className="text-[8.5px] sm:text-[9px] font-mono tracking-[0.12em] text-stone-400 whitespace-nowrap">CODE / 代碼</div>
                <div className="font-mono font-bold text-stone-900">{passportState.nationalityCode}</div>
              </div>
            </div>

            <div>
              <div className="text-[8.5px] sm:text-[9px] font-mono tracking-[0.12em] text-stone-400 whitespace-nowrap">HOLDER / 持照人</div>
              <div className="font-semibold text-sm text-stone-950 truncate mt-0.5">
                {holderDisplayName}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
              <div>
                <div className="text-[8.5px] sm:text-[9px] font-mono tracking-[0.12em] text-stone-400 whitespace-nowrap">ISSUED / 發照年</div>
                <div className="font-mono tabular-nums font-semibold text-stone-800">
                  {summaryStats.issueYear}
                </div>
              </div>
              <div>
                <div className="text-[8.5px] sm:text-[9px] font-mono tracking-[0.12em] text-stone-400 whitespace-nowrap">STAMPS / 印章</div>
                <div className="font-mono tabular-nums font-semibold text-stone-800">
                  {summaryStats.stampedCount} 枚
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Compact Travel Record Strip */}
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-stone-300/60 font-mono tabular-nums">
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
      <div className="relative z-10 mt-4 pt-3 border-t border-stone-300/70">
        <div className="rounded-md bg-stone-900/[0.045] px-2 sm:px-2.5 py-2 font-mono text-[8.5px] sm:text-[10px] leading-[1.5] tracking-[0.015em] sm:tracking-[0.055em] text-stone-700 overflow-x-auto scrollbar-none select-all">
          <div className="whitespace-nowrap">{mrzLine1}</div>
          <div className="whitespace-nowrap">{mrzLine2}</div>
        </div>
      </div>
    </div>
  );

  // Desktop Left Page of Spread 1 (Inside Front Cover / Editorial Preface)
  const renderPrefaceLeftPage = () => (
    <div className="passport-paper relative flex flex-col justify-between p-6 min-h-[455px] rounded-l-[14px] border-r border-stone-300/60 text-stone-800 overflow-hidden select-none">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 right-0 w-9 bg-gradient-to-l from-stone-900/[0.11] via-stone-900/[0.03] to-transparent"
      />

      <div className="relative z-10 flex items-center justify-between text-[10px] font-mono tracking-[0.22em] text-stone-400 pb-2 border-b border-stone-300/55">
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
          onClick={() => setPageIdx(2)}
          className="mt-2 min-h-[34px] px-4 py-1.5 rounded-full border border-stone-400/70 hover:border-stone-900 hover:bg-stone-900 hover:text-stone-50 text-stone-800 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
        >
          <span>印章頁</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="relative z-10 flex items-center justify-between text-[10px] font-mono tracking-[0.16em] text-stone-400 pt-2 border-t border-stone-300/50">
        <span>{trips.length} TRIPS LINKED</span>
        {unstampedTripsCount > 0 ? (
          <span className="text-stone-600 font-semibold">{unstampedTripsCount} 待蓋章</span>
        ) : (
          <span>ALL STAMPED</span>
        )}
      </div>
    </div>
  );

  // Determine which stamp pages to show when safePageIdx >= 2
  const activeStampSpreadIndex = Math.max(0, safePageIdx - 2);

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
                    selected ? 'ring-2 ring-offset-2 ring-zinc-900 dark:ring-zinc-100 dark:ring-offset-zinc-900 scale-105' : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ backgroundColor: t.swatch }}
                />
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="min-h-[36px] px-3 py-1.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
            <span>持照資訊</span>
          </button>

          <button
            type="button"
            onClick={openAddManualStamp}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 dark:bg-zinc-100 dark:hover:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer"
          >
            <Stamp className="w-3.5 h-3.5" />
            <span>手動補蓋</span>
          </button>
        </div>
      </div>

      {/* Physical Booklet Center Stage */}
      <div
        className="flex flex-col items-center justify-center py-1 sm:py-2"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {safePageIdx === 0 ? (
          /* ================= COVER PAGE (CLOSED EMBOSSED PASSPORT) ================= */
          <div key="passport-cover" className="passport-page-reveal w-full max-w-[300px] sm:max-w-[328px]">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(10);
                setPageIdx(1);
              }}
              aria-label="翻開旅行護照"
              className="group relative w-full aspect-[3/4.2] text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-zinc-500 rounded-r-[22px] rounded-l-[8px] transition-transform duration-300 hover:-translate-y-1 active:scale-[0.99]"
            >
              {/* Subtle stacked archival page edges along right edge */}
              <div
                aria-hidden="true"
                className="absolute inset-y-[6px] -right-[7px] w-3 rounded-r-[16px] bg-gradient-to-r from-[#E6DFCE] via-[#F2ECE0] to-[#D9D0BC] border-y border-r border-stone-400/40 shadow-md"
              />
              <div
                aria-hidden="true"
                className="absolute inset-y-[3px] -right-[3px] w-2 rounded-r-[18px] bg-[#EFE9DB] border-y border-r border-stone-400/30"
              />

              {/* Leather-textured Embossed Cover */}
              <div
                className="relative w-full h-full rounded-r-[20px] rounded-l-[7px] p-6 sm:p-7 flex flex-col justify-between overflow-hidden shadow-2xl"
                style={{
                  background: `radial-gradient(circle at 24% 18%, rgba(255,255,255,0.08), transparent 55%), linear-gradient(155deg, ${cover.bg} 0%, ${cover.bgDeep} 100%)`,
                  boxShadow:
                    '0 22px 45px -16px rgba(0,0,0,0.45), inset 10px 0 18px -10px rgba(0,0,0,0.55), inset 0 1px 0 rgba(255,255,255,0.1)',
                }}
              >
                {/* Left Book Spine Crease */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-3.5 w-[1px] bg-black/35"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-4 w-[1px] bg-white/[0.06]"
                />

                {/* Embossed Inner Gold-Foil Frame */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-4 left-6 rounded-r-[12px] rounded-l-[3px] border"
                  style={{ borderColor: cover.border }}
                />

                {/* Top Foil Header */}
                <div className="relative z-10 text-center pl-2 pt-3 space-y-1">
                  <div
                    className="text-[11px] font-mono tracking-[0.34em] font-semibold"
                    style={{ color: cover.foilMuted }}
                  >
                    HIYORI
                  </div>
                  <div
                    className="text-[15px] sm:text-base font-semibold tracking-[0.26em]"
                    style={{ color: cover.foil }}
                  >
                    TRAVEL PASSPORT
                  </div>
                </div>

                {/* Center Minimalist Gold-Foil Sunrise Emblem */}
                <div className="relative z-10 pl-2 flex flex-col items-center justify-center gap-4">
                  <div
                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-full border flex items-center justify-center transition-transform duration-300 group-hover:scale-105"
                    style={{ borderColor: cover.border }}
                  >
                    <svg
                      viewBox="0 0 64 64"
                      className="w-16 h-16 sm:w-18 sm:h-18"
                      fill="none"
                      xmlns="http://www.w3.org/2000/svg"
                      style={{ color: cover.foil }}
                    >
                      <circle cx="32" cy="32" r="27" stroke="currentColor" strokeWidth="1" strokeDasharray="2 3" opacity="0.7" />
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
                    className="text-xs tracking-[0.35em] font-medium"
                    style={{ color: cover.foilMuted }}
                  >
                    旅行護照
                  </div>
                </div>

                {/* Bottom e-Passport Symbol */}
                <div className="relative z-10 pl-2 pb-2 flex flex-col items-center gap-3">
                  <div
                    className="text-[10px] font-mono tabular-nums tracking-[0.22em]"
                    style={{ color: cover.foilMuted }}
                  >
                    {passportState.passportNo}
                  </div>
                  {/* Standard biometric passport mark */}
                  <svg
                    viewBox="0 0 36 22"
                    className="w-7 h-4 opacity-80"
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
          /* ================= OPEN BOOKLET (2-PAGE SPREAD ON DESKTOP / 1-PAGE ON MOBILE) ================= */
          <div
            key={`passport-page-${safePageIdx}`}
            className={`passport-page-reveal w-full ${
              isMobile ? 'max-w-[390px]' : 'max-w-[820px]'
            }`}
          >
            {/* Outer Leather Binding Edge Rim */}
            <div
              className="rounded-[20px] p-2 sm:p-2.5 shadow-2xl transition-colors"
              style={{
                background: `linear-gradient(160deg, ${cover.bg} 0%, ${cover.bgDeep} 100%)`,
                boxShadow: '0 24px 50px -18px rgba(0,0,0,0.42)',
              }}
            >
              {isMobile ? (
                safePageIdx === 1 ? (
                  renderBioDataPage(false)
                ) : (
                  renderStampPage(
                    stampPages[activeStampSpreadIndex] || [],
                    activeStampSpreadIndex + 2,
                    'single',
                    activeStampSpreadIndex === stampPages.length - 1
                  )
                )
              ) : safePageIdx === 1 ? (
                <div className="grid grid-cols-2 rounded-[14px] overflow-hidden shadow-inner">
                  {renderPrefaceLeftPage()}
                  {renderBioDataPage(true)}
                </div>
              ) : (
                <div className="grid grid-cols-2 rounded-[14px] overflow-hidden shadow-inner">
                  {renderStampPage(
                    stampPages[activeStampSpreadIndex * 2] || [],
                    activeStampSpreadIndex * 2 + 3,
                    'left',
                    activeStampSpreadIndex * 2 === stampPages.length - 1
                  )}
                  {renderStampPage(
                    stampPages[activeStampSpreadIndex * 2 + 1] || [],
                    activeStampSpreadIndex * 2 + 4,
                    'right',
                    activeStampSpreadIndex * 2 + 1 === stampPages.length - 1
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Flip Controls & Page Index */}
      <div className="flex items-center justify-between gap-2 pt-0.5 max-w-[820px] mx-auto">
        <button
          type="button"
          onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
          disabled={safePageIdx === 0}
          aria-label="上一頁"
          className="min-w-[38px] min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-800 dark:text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer shrink-0"
        >
          <ChevronLeft className="w-4 h-4" />
          <span className="hidden sm:inline">上一頁</span>
        </button>

        <div className="flex-1 min-w-0 flex items-center justify-center gap-1 overflow-x-auto scrollbar-none py-0.5">
          {navItems.map((item) => {
            const active = safePageIdx === item.idx;
            return (
              <button
                key={item.idx}
                type="button"
                onClick={() => setPageIdx(item.idx)}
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
          onClick={() => setPageIdx((p) => Math.min(maxPageIdx, p + 1))}
          disabled={safePageIdx >= maxPageIdx}
          aria-label="下一頁"
          className="min-w-[38px] min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:cursor-not-allowed text-zinc-800 dark:text-zinc-200 text-xs font-medium inline-flex items-center justify-center gap-1 transition cursor-pointer shrink-0"
        >
          <span className="hidden sm:inline">下一頁</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>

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
            {/* Stamp Showcase on Archival Paper */}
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

            {/* Stamp Metadata */}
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

            {/* Ink & Shape Switcher */}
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

            {/* Jump / Remove Actions */}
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
            {/* Live Stamp Preview */}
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
