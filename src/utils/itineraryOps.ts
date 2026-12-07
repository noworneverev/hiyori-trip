import { ItineraryItem, Trip } from '../types/itinerary';
import {
  formatMinutesToHHMM,
  getSuggestedNextStartTime,
  isOvernightTimeRange,
  parseTimeToMinutes,
  sortItineraryItemsByTime,
} from './date';
import { calculateDistanceKm, isValidCoordinate } from './geo';
import { checkSpotScheduleGuard, SpotScheduleGuard } from './scheduleGuard';

export type SpotMoveSource =
  | { kind: 'day'; dayNumber: number; itemId: string }
  | { kind: 'wishlist'; itemId: string };

export interface PullSpotCandidate {
  source: SpotMoveSource;
  sourceLabel: string;
  item: ItineraryItem;
  distanceKm: number | null;
  guards: SpotScheduleGuard[];
}

function getItemDurationMinutes(item: ItineraryItem): number | null {
  const s = parseTimeToMinutes(item.startTime);
  const e = parseTimeToMinutes(item.endTime);
  if (s === 99999 || e === 99999) return null;
  if (isOvernightTimeRange(s, e)) return 24 * 60 - s + e;
  return e > s ? e - s : null;
}

function hasTimeCollision(candidate: ItineraryItem, existingItems: ItineraryItem[]): boolean {
  const cStart = parseTimeToMinutes(candidate.startTime);
  if (cStart === 99999) return false;
  const cEndRaw = parseTimeToMinutes(candidate.endTime);
  const cEnd = cEndRaw !== 99999 && cEndRaw > cStart ? cEndRaw : cStart + 45;

  return existingItems.some((other) => {
    const oStart = parseTimeToMinutes(other.startTime);
    if (oStart === 99999) return false;
    const oEndRaw = parseTimeToMinutes(other.endTime);
    const oEnd = oEndRaw !== 99999 && oEndRaw > oStart ? oEndRaw : oStart + 45;
    return cStart < oEnd && oStart < cEnd;
  });
}

/**
 * Computes a conflict-free startTime/endTime when pulling or moving an item into a target day.
 * Preserves the spot's own stay duration whenever it had one.
 */
export function computeSmartTargetTimes(
  item: ItineraryItem,
  targetDayItems: ItineraryItem[],
  options?: { forceAppend?: boolean; nowHHMM?: string }
): { startTime: string; endTime?: string } {
  const origStart = parseTimeToMinutes(item.startTime);
  const origDuration = getItemDurationMinutes(item);

  // If not forcing append (e.g. planning-mode move to another day) and original time is valid & collision-free, keep it
  if (!options?.forceAppend && origStart !== 99999 && !hasTimeCollision(item, targetDayItems)) {
    return { startTime: item.startTime, endTime: item.endTime };
  }

  const MAX_MIN = 23 * 60 + 55;
  const suggestedStr = getSuggestedNextStartTime(targetDayItems);
  let nextStartMin = parseTimeToMinutes(suggestedStr);
  if (nextStartMin === 99999) nextStartMin = 9 * 60;

  if (options?.nowHHMM) {
    const nowMin = parseTimeToMinutes(options.nowHHMM);
    if (nowMin !== 99999) {
      const roundedNow = Math.min(MAX_MIN, Math.ceil(nowMin / 5) * 5);
      if (targetDayItems.length === 0 || roundedNow > nextStartMin) {
        nextStartMin = roundedNow;
      }
    }
  }

  nextStartMin = Math.min(MAX_MIN, nextStartMin);
  const nextStart = formatMinutesToHHMM(nextStartMin);
  const nextEnd =
    origDuration !== null
      ? formatMinutesToHHMM(Math.min(MAX_MIN, nextStartMin + origDuration))
      : undefined;

  return { startTime: nextStart, endTime: nextEnd };
}

/**
 * Moves a spot from another day or from `trip.wishlist` into `targetDayNumber`,
 * updating linked memories and avoiding morning time collisions.
 */
export function moveSpotToDay(
  trip: Trip,
  source: SpotMoveSource,
  targetDayNumber: number,
  options?: { forceAppend?: boolean; nowHHMM?: string }
): { updatedTrip: Trip; movedItem: ItineraryItem } | null {
  const targetDay = trip.days.find((d) => d.dayNumber === targetDayNumber);
  if (!targetDay) return null;

  let foundItem: ItineraryItem | undefined;
  if (source.kind === 'wishlist') {
    foundItem = (trip.wishlist || []).find((w) => w.id === source.itemId);
  } else {
    if (source.dayNumber === targetDayNumber) return null;
    const srcDay = trip.days.find((d) => d.dayNumber === source.dayNumber);
    foundItem = srcDay?.items.find((it) => it.id === source.itemId);
  }
  if (!foundItem) return null;

  const { startTime, endTime } = computeSmartTargetTimes(foundItem, targetDay.items, options);
  const movedItem: ItineraryItem = {
    ...foundItem,
    startTime,
    endTime,
    completed: false,
  };

  const updatedDays = trip.days.map((d) => {
    if (source.kind === 'day' && d.dayNumber === source.dayNumber) {
      return { ...d, items: d.items.filter((it) => it.id !== source.itemId) };
    }
    if (d.dayNumber === targetDayNumber) {
      const withoutDup = d.items.filter((it) => it.id !== movedItem.id);
      return { ...d, items: sortItineraryItemsByTime([...withoutDup, movedItem]) };
    }
    return d;
  });

  const updatedWishlist =
    source.kind === 'wishlist'
      ? (trip.wishlist || []).filter((w) => w.id !== source.itemId)
      : trip.wishlist;

  const updatedMemories = (trip.memories || []).map((m) =>
    m.spotId === movedItem.id
      ? { ...m, dayNumber: targetDayNumber, date: targetDay.date }
      : m
  );

  return {
    movedItem,
    updatedTrip: {
      ...trip,
      days: updatedDays,
      ...(updatedWishlist !== undefined ? { wishlist: updatedWishlist } : {}),
      memories: updatedMemories,
      updatedAt: Date.now(),
    },
  };
}

/**
 * Moves a scheduled spot from a day into the unscheduled Wishlist / backup pool.
 */
export function stashSpotToWishlist(
  trip: Trip,
  sourceDayNumber: number,
  itemId: string
): { updatedTrip: Trip; stashedItem: ItineraryItem } | null {
  const srcDay = trip.days.find((d) => d.dayNumber === sourceDayNumber);
  const foundItem = srcDay?.items.find((it) => it.id === itemId);
  if (!foundItem) return null;

  const stashedItem: ItineraryItem = {
    ...foundItem,
    startTime: '',
    endTime: undefined,
    completed: false,
  };

  const updatedDays = trip.days.map((d) =>
    d.dayNumber === sourceDayNumber
      ? { ...d, items: d.items.filter((it) => it.id !== itemId) }
      : d
  );

  const nextWishlist = [
    stashedItem,
    ...(trip.wishlist || []).filter((w) => w.id !== itemId),
  ];

  return {
    stashedItem,
    updatedTrip: {
      ...trip,
      days: updatedDays,
      wishlist: nextWishlist,
      updatedAt: Date.now(),
    },
  };
}

/**
 * Deterministically repairs any corrupted duplicate ItineraryItem IDs across days/wishlist
 * (e.g. from older swap/sync bugs) without dropping user spots.
 * Returns the original `trip` reference unchanged when all IDs are already unique.
 */
export function ensureUniqueDayItemIds(trip: Trip): Trip {
  if (!trip || !Array.isArray(trip.days)) return trip;

  const seenIds = new Set<string>();
  let hasDuplicate = false;

  for (const day of trip.days) {
    for (const item of day.items || []) {
      if (!item?.id) {
        hasDuplicate = true;
        continue;
      }
      if (seenIds.has(item.id)) {
        hasDuplicate = true;
      } else {
        seenIds.add(item.id);
      }
    }
  }
  for (const w of trip.wishlist || []) {
    if (!w?.id || seenIds.has(w.id)) {
      hasDuplicate = true;
    } else {
      seenIds.add(w.id);
    }
  }

  if (!hasDuplicate) return trip;

  const claimed = new Set<string>();
  const allocUniqueId = (baseId: string, scopeTag: string): string => {
    const cleanBase = baseId || `item-${scopeTag}`;
    if (!claimed.has(cleanBase)) {
      claimed.add(cleanBase);
      return cleanBase;
    }
    let candidate = `${cleanBase}__${scopeTag}`;
    let counter = 2;
    while (claimed.has(candidate)) {
      candidate = `${cleanBase}__${scopeTag}_${counter}`;
      counter++;
    }
    claimed.add(candidate);
    return candidate;
  };

  const nextDays = trip.days.map((day, dIdx) => ({
    ...day,
    items: (day.items || []).map((item, iIdx) => {
      const nextId = allocUniqueId(item.id, `d${day.dayNumber || dIdx + 1}_${iIdx}`);
      return nextId === item.id ? item : { ...item, id: nextId };
    }),
  }));

  const nextWishlist = Array.isArray(trip.wishlist)
    ? trip.wishlist.map((item, wIdx) => {
        const nextId = allocUniqueId(item.id, `w${wIdx}`);
        return nextId === item.id ? item : { ...item, id: nextId };
      })
    : trip.wishlist;

  return {
    ...trip,
    days: nextDays,
    ...(nextWishlist !== undefined ? { wishlist: nextWishlist } : {}),
  };
}

/**
 * Swaps the entire schedule (`theme`, `notes`, `items`) between two days while keeping
 * each day's own calendar `date`, `dayNumber`, and `id` intact, and keeping linked memories aligned.
 */
export function swapTripDays(trip: Trip, dayNumA: number, dayNumB: number): Trip | null {
  if (dayNumA === dayNumB) return null;
  const sanitized = ensureUniqueDayItemIds(trip);
  const dayA = sanitized.days.find((d) => d.dayNumber === dayNumA);
  const dayB = sanitized.days.find((d) => d.dayNumber === dayNumB);
  if (!dayA || !dayB) return null;

  const spotIdsA = new Set(dayA.items.map((it) => it.id));
  const spotIdsB = new Set(dayB.items.map((it) => it.id));

  const clonedItemsA = dayA.items.map((it) => ({ ...it }));
  const clonedItemsB = dayB.items.map((it) => ({ ...it }));

  const updatedDays = sanitized.days.map((d) => {
    if (d.dayNumber === dayNumA) {
      return {
        ...d,
        theme: dayB.theme,
        notes: dayB.notes,
        items: clonedItemsB,
      };
    }
    if (d.dayNumber === dayNumB) {
      return {
        ...d,
        theme: dayA.theme,
        notes: dayA.notes,
        items: clonedItemsA,
      };
    }
    return d;
  });

  const updatedMemories = (sanitized.memories || []).map((m) => {
    if (m.spotId && spotIdsA.has(m.spotId)) {
      return { ...m, dayNumber: dayNumB, date: dayB.date };
    }
    if (m.spotId && spotIdsB.has(m.spotId)) {
      return { ...m, dayNumber: dayNumA, date: dayA.date };
    }
    return m;
  });

  return {
    ...sanitized,
    days: updatedDays,
    memories: updatedMemories,
    updatedAt: Date.now(),
  };
}

/**
 * Finds the best coordinate anchor for a day (prefers active/latest geocoded spot).
 */
export function getDayAnchorCoord(
  items: ItineraryItem[]
): { lat: number; lng: number; label: string } | null {
  // Prefer the last completed spot, or the first uncompleted spot, or the last geocoded spot
  const geocoded = items.filter((it) => isValidCoordinate(it.lat, it.lng));
  if (geocoded.length === 0) return null;
  const lastCompleted = [...geocoded].reverse().find((it) => it.completed);
  const chosen = lastCompleted || geocoded[geocoded.length - 1];
  return { lat: chosen.lat!, lng: chosen.lng!, label: chosen.title };
}

/**
 * Collects uncompleted spots from all other days + wishlist, sorted nearest-first to anchorCoord,
 * and annotates each with closed-day / opening-hour warnings for targetDayDate.
 */
export function buildPullSpotCandidates(
  trip: Trip,
  targetDayNumber: number,
  targetDayDate: string,
  anchorCoord?: { lat: number; lng: number } | null,
  lang: string = 'zh'
): PullSpotCandidate[] {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const candidates: PullSpotCandidate[] = [];

  const calcDist = (it: ItineraryItem): number | null => {
    if (!anchorCoord || !isValidCoordinate(it.lat, it.lng)) return null;
    return calculateDistanceKm(anchorCoord, { lat: it.lat!, lng: it.lng! });
  };

  // 1. Wishlist items
  (trip.wishlist || []).forEach((item) => {
    candidates.push({
      source: { kind: 'wishlist', itemId: item.id },
      sourceLabel: isZh ? '口袋名單' : 'Saved',
      item,
      distanceKm: calcDist(item),
      guards: checkSpotScheduleGuard({ ...item, startTime: '' }, targetDayDate, lang),
    });
  });

  // 2. Uncompleted spots from other days
  (trip.days || []).forEach((day) => {
    if (day.dayNumber === targetDayNumber) return;
    day.items.forEach((item) => {
      if (item.completed) return;
      candidates.push({
        source: { kind: 'day', dayNumber: day.dayNumber, itemId: item.id },
        sourceLabel: `D${day.dayNumber}`,
        item,
        distanceKm: calcDist(item),
        guards: checkSpotScheduleGuard({ ...item, startTime: '' }, targetDayDate, lang),
      });
    });
  });

  // Sort nearest first when coordinates are available; fallback to wishlist -> chronological day
  candidates.sort((a, b) => {
    const aHas = a.distanceKm !== null;
    const bHas = b.distanceKm !== null;
    if (aHas && bHas) return a.distanceKm! - b.distanceKm!;
    if (aHas && !bHas) return -1;
    if (!aHas && bHas) return 1;
    const aDay = a.source.kind === 'wishlist' ? 0 : a.source.dayNumber;
    const bDay = b.source.kind === 'wishlist' ? 0 : b.source.dayNumber;
    return aDay - bDay;
  });

  return candidates;
}
