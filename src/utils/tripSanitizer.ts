import {
  BookingVoucher,
  CategoryType,
  DayPlan,
  ExpenseItem,
  ItineraryItem,
  Trip,
  TripMemoryItem,
} from '../types/itinerary';
import { addDaysLocal, getTodayLocal, normalizeDateKey } from './date';
import { isInlineDataImage, isMediaRef } from './image';
import { sanitizeExternalUrl } from './url';

export const MAX_TRIP_DAYS = 60;
export const MAX_JSON_IMPORT_BYTES = 20 * 1024 * 1024; // 20 MB
export const MAX_CSV_IMPORT_BYTES = 2 * 1024 * 1024; // 2 MB

const VALID_CATEGORIES = new Set<CategoryType>([
  'spot',
  'food',
  'transport',
  'hotel',
  'shopping',
  'activity',
  'other',
]);

export function clampDayNumber(raw: unknown, fallback = 1, max = MAX_TRIP_DAYS): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return Math.max(1, Math.min(max, Math.trunc(fallback)));
  return Math.max(1, Math.min(max, Math.trunc(num)));
}

export function sanitizeImportedImageSrc(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (isMediaRef(trimmed) || isInlineDataImage(trimmed)) return trimmed;
  return sanitizeExternalUrl(trimmed);
}

function sanitizeFiniteNumber(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : undefined;
  }
  if (typeof raw === 'string' && raw.trim() !== '') {
    const parsed = Number(raw.replace(/,/g, ''));
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function sanitizeCoordPair(latRaw: unknown, lngRaw: unknown): { lat?: number; lng?: number } {
  const lat = sanitizeFiniteNumber(latRaw);
  const lng = sanitizeFiniteNumber(lngRaw);
  if (
    lat !== undefined &&
    lng !== undefined &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  ) {
    return { lat, lng };
  }
  return {};
}

function sanitizeItineraryItem(raw: any, fallbackId: string): ItineraryItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title || '').trim().slice(0, 200);
  if (!title) return null;

  const rawCat = typeof raw.category === 'string' ? raw.category.trim().toLowerCase() : 'spot';
  const category: CategoryType = VALID_CATEGORIES.has(rawCat as CategoryType)
    ? (rawCat as CategoryType)
    : 'spot';
  const coords = sanitizeCoordPair(raw.lat, raw.lng);
  const cost = sanitizeFiniteNumber(raw.cost);
  const photos = Array.isArray(raw.memoryPhotos)
    ? raw.memoryPhotos
        .map((p: unknown) => sanitizeImportedImageSrc(p))
        .filter((p: string | undefined): p is string => Boolean(p))
        .slice(0, 12)
    : undefined;
  const closedDays = Array.isArray(raw.closedDays)
    ? Array.from(
        new Set(
          raw.closedDays
            .map((d: unknown) => Number(d))
            .filter((d: number) => Number.isInteger(d) && d >= 0 && d <= 6)
        )
      )
    : undefined;

  return {
    ...raw,
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 100) : fallbackId,
    title,
    category,
    startTime: typeof raw.startTime === 'string' ? raw.startTime.trim().slice(0, 16) : '',
    endTime: typeof raw.endTime === 'string' && raw.endTime.trim() ? raw.endTime.trim().slice(0, 16) : undefined,
    locationName:
      typeof raw.locationName === 'string' && raw.locationName.trim()
        ? raw.locationName.trim().slice(0, 200)
        : undefined,
    address:
      typeof raw.address === 'string' && raw.address.trim()
        ? raw.address.trim().slice(0, 300)
        : undefined,
    lat: coords.lat,
    lng: coords.lng,
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 4000) : undefined,
    transportNote:
      typeof raw.transportNote === 'string' && raw.transportNote.trim()
        ? raw.transportNote.trim().slice(0, 300)
        : undefined,
    bookingCode:
      typeof raw.bookingCode === 'string' && raw.bookingCode.trim()
        ? raw.bookingCode.trim().slice(0, 180)
        : undefined,
    cost: cost !== undefined && cost >= 0 ? cost : undefined,
    costPaid: Boolean(raw.costPaid),
    completed: Boolean(raw.completed),
    memoryPhotos: photos && photos.length > 0 ? photos : undefined,
    googlePhotosUrl: sanitizeExternalUrl(raw.googlePhotosUrl),
    closedDays: closedDays && closedDays.length > 0 ? closedDays : undefined,
    openTime: typeof raw.openTime === 'string' && raw.openTime.trim() ? raw.openTime.trim().slice(0, 16) : undefined,
    closeTime: typeof raw.closeTime === 'string' && raw.closeTime.trim() ? raw.closeTime.trim().slice(0, 16) : undefined,
  };
}

export function sanitizeTripDays(rawDays: unknown, fallbackStartDate: string): DayPlan[] {
  if (!Array.isArray(rawDays)) return [];
  const usedDayIds = new Set<string>();
  const usedItemIds = new Set<string>();
  const seed = Date.now().toString(36);

  return rawDays.slice(0, MAX_TRIP_DAYS).map((rawDay: any, idx: number) => {
    const dayObj = rawDay && typeof rawDay === 'object' ? rawDay : {};
    const dayNumber = clampDayNumber(dayObj.dayNumber, idx + 1);
    const normalizedDate = normalizeDateKey(dayObj.date) || addDaysLocal(fallbackStartDate, idx);

    let dayId =
      typeof dayObj.id === 'string' && dayObj.id.trim()
        ? dayObj.id.trim().slice(0, 100)
        : `day-${dayNumber}-${seed}-${idx}`;
    if (usedDayIds.has(dayId)) {
      dayId = `${dayId}-${idx}`;
    }
    usedDayIds.add(dayId);

    const rawItems = Array.isArray(dayObj.items) ? dayObj.items.slice(0, 120) : [];
    const items: ItineraryItem[] = [];
    for (let i = 0; i < rawItems.length; i++) {
      const sanitized = sanitizeItineraryItem(rawItems[i], `item-${dayNumber}-${i}-${seed}`);
      if (!sanitized) continue;
      if (usedItemIds.has(sanitized.id)) {
        sanitized.id = `${sanitized.id}-${dayNumber}-${i}`;
      }
      usedItemIds.add(sanitized.id);
      items.push(sanitized);
    }

    return {
      ...dayObj,
      id: dayId,
      dayNumber,
      date: normalizedDate,
      theme: typeof dayObj.theme === 'string' ? dayObj.theme.slice(0, 200) : '',
      notes: typeof dayObj.notes === 'string' ? dayObj.notes.slice(0, 4000) : undefined,
      items,
    };
  });
}

function sanitizeExpenses(rawExpenses: unknown, fallbackCurrency: string, fallbackDate: string): ExpenseItem[] {
  if (!Array.isArray(rawExpenses)) return [];
  const out: ExpenseItem[] = [];
  const seed = Date.now().toString(36);

  for (let i = 0; i < Math.min(rawExpenses.length, 1500); i++) {
    const raw = rawExpenses[i];
    if (!raw || typeof raw !== 'object') continue;
    const amount = sanitizeFiniteNumber(raw.amount);
    if (amount === undefined || amount < 0) continue;

    const receiptImage = sanitizeImportedImageSrc(raw.receiptImage);
    const receiptImages = Array.isArray(raw.receiptImages)
      ? raw.receiptImages
          .map((r: unknown) => sanitizeImportedImageSrc(r))
          .filter((r: string | undefined): r is string => Boolean(r))
          .slice(0, 5)
      : undefined;
    const spreadDates = Array.isArray(raw.spreadDates)
      ? raw.spreadDates
          .map((d: unknown) => (typeof d === 'string' ? normalizeDateKey(d) : ''))
          .filter(Boolean)
          .slice(0, MAX_TRIP_DAYS)
      : undefined;

    out.push({
      ...raw,
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 100) : `exp-${seed}-${i}`,
      title: String(raw.title || '支出').trim().slice(0, 160) || '支出',
      amount,
      currency:
        typeof raw.currency === 'string' && raw.currency.trim()
          ? raw.currency.trim().toUpperCase().slice(0, 8)
          : fallbackCurrency,
      category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim().slice(0, 40) : 'other',
      date: normalizeDateKey(raw.date) || fallbackDate,
      dayNumber: raw.dayNumber !== undefined ? clampDayNumber(raw.dayNumber, 1) : undefined,
      notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 2000) : undefined,
      receiptImage,
      receiptImages: receiptImages && receiptImages.length > 0 ? receiptImages : undefined,
      spreadDates: spreadDates && spreadDates.length >= 2 ? spreadDates : undefined,
    });
  }
  return out;
}

function sanitizeMemories(rawMemories: unknown): TripMemoryItem[] {
  if (!Array.isArray(rawMemories)) return [];
  const out: TripMemoryItem[] = [];
  const seed = Date.now().toString(36);

  for (let i = 0; i < Math.min(rawMemories.length, 800); i++) {
    const raw = rawMemories[i];
    if (!raw || typeof raw !== 'object') continue;
    const safeImg = sanitizeImportedImageSrc(raw.imageUrl) || '';
    const safeGPhoto = sanitizeExternalUrl(raw.googlePhotosUrl);
    if (!safeImg && !safeGPhoto && !String(raw.caption || '').trim()) continue;
    const coords = sanitizeCoordPair(raw.lat, raw.lng);

    const rawKind = raw.kind === 'stamp' ? 'stamp' : raw.kind === 'photo' ? 'photo' : undefined;
    const rawStampCategory =
      raw.stampCategory === 'station' ||
      raw.stampCategory === 'castle' ||
      raw.stampCategory === 'shrine' ||
      raw.stampCategory === 'spot'
        ? raw.stampCategory
        : undefined;
    const rawStampBlend =
      raw.stampBlend === 'ink' || raw.stampBlend === 'original' ? raw.stampBlend : undefined;

    out.push({
      ...raw,
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 100) : `mem-${seed}-${i}`,
      imageUrl: safeImg,
      caption: typeof raw.caption === 'string' ? raw.caption.slice(0, 2000) : '',
      spotTitle: typeof raw.spotTitle === 'string' ? raw.spotTitle.slice(0, 200) : undefined,
      dayNumber: raw.dayNumber !== undefined ? clampDayNumber(raw.dayNumber, 1) : undefined,
      date: typeof raw.date === 'string' ? normalizeDateKey(raw.date) || undefined : undefined,
      lat: coords.lat,
      lng: coords.lng,
      googlePhotosUrl: safeGPhoto,
      kind: rawKind,
      stampCategory: rawKind === 'stamp' ? rawStampCategory : undefined,
      stampBlend: rawKind === 'stamp' ? rawStampBlend : undefined,
      createdAt: sanitizeFiniteNumber(raw.createdAt) ?? Date.now(),
    });
  }
  return out;
}

function sanitizeBookings(rawBookings: unknown): BookingVoucher[] {
  if (!Array.isArray(rawBookings)) return [];
  const out: BookingVoucher[] = [];
  const seed = Date.now().toString(36);

  for (let i = 0; i < Math.min(rawBookings.length, 300); i++) {
    const raw = rawBookings[i];
    if (!raw || typeof raw !== 'object') continue;
    const voucherImages = Array.isArray(raw.voucherImages)
      ? raw.voucherImages
          .map((img: unknown) => sanitizeImportedImageSrc(img))
          .filter((img: string | undefined): img is string => Boolean(img))
          .slice(0, 6)
      : undefined;

    out.push({
      ...raw,
      id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 100) : `bk-${seed}-${i}`,
      title: String(raw.title || '預約憑證').trim().slice(0, 180) || '預約憑證',
      bookingCode: typeof raw.bookingCode === 'string' ? raw.bookingCode.trim().slice(0, 180) : '',
      url: sanitizeExternalUrl(raw.url),
      dayNumber: raw.dayNumber !== undefined ? clampDayNumber(raw.dayNumber, 1) : undefined,
      startDate: typeof raw.startDate === 'string' ? normalizeDateKey(raw.startDate) || undefined : undefined,
      endDate: typeof raw.endDate === 'string' ? normalizeDateKey(raw.endDate) || undefined : undefined,
      voucherImages: voucherImages && voucherImages.length > 0 ? voucherImages : undefined,
    });
  }
  return out;
}

/**
 * Deeply validates and normalizes an untrusted imported Trip JSON object.
 * Protects against XSS payloads (javascript: links, non-integer dayNumber),
 * malformed/NaN numeric fields, missing arrays, and strips source collaboration ownership.
 */
export function normalizeImportedTrip(candidate: any, idx = 0): Trip {
  const safeObj = candidate && typeof candidate === 'object' ? candidate : {};
  const today = getTodayLocal();
  const rawStartDate =
    typeof safeObj.startDate === 'string' ? normalizeDateKey(safeObj.startDate) : '';
  const firstDayDate =
    Array.isArray(safeObj.days) && typeof safeObj.days[0]?.date === 'string'
      ? normalizeDateKey(safeObj.days[0].date)
      : '';
  const startDate = rawStartDate || firstDayDate || today;

  const days = sanitizeTripDays(safeObj.days, startDate);
  const rawEndDate =
    typeof safeObj.endDate === 'string' ? normalizeDateKey(safeObj.endDate) : '';
  const lastDayDate = days.length > 0 ? days[days.length - 1].date : startDate;
  const endDate = rawEndDate && rawEndDate >= startDate ? rawEndDate : lastDayDate || startDate;

  const safeTitle = String(safeObj.title || '匯入旅程').trim().slice(0, 180) || '匯入旅程';
  const safeDestination =
    String(safeObj.destination || '自訂目的地').trim().slice(0, 120) || '自訂目的地';
  const currency =
    typeof safeObj.currency === 'string' && safeObj.currency.trim()
      ? safeObj.currency.trim().toUpperCase().slice(0, 8)
      : 'JPY';
  const parsedBudget = sanitizeFiniteNumber(safeObj.budgetTotal);
  const budgetTotal = parsedBudget !== undefined && parsedBudget >= 0 ? parsedBudget : 50000;
  const destCoords = sanitizeCoordPair(safeObj.destinationLat, safeObj.destinationLng);
  const now = Date.now();

  return {
    ...safeObj,
    id: `imported-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    title: safeTitle,
    destination: safeDestination,
    destinationLat: destCoords.lat,
    destinationLng: destCoords.lng,
    startDate,
    endDate,
    currency,
    budgetTotal,
    googlePhotosAlbumUrl: sanitizeExternalUrl(safeObj.googlePhotosAlbumUrl),
    notes: typeof safeObj.notes === 'string' ? safeObj.notes.slice(0, 19000) : '',
    days:
      days.length > 0
        ? days
        : [
            {
              id: `day-1-${now.toString(36)}`,
              dayNumber: 1,
              date: startDate,
              theme: '第 1 天行程',
              items: [],
            },
          ],
    wishlist: Array.isArray(safeObj.wishlist)
      ? safeObj.wishlist
          .map((w: any, wIdx: number) => sanitizeItineraryItem(w, `wish-${now.toString(36)}-${wIdx}`))
          .filter((w: ItineraryItem | null): w is ItineraryItem => Boolean(w))
      : [],
    todos: Array.isArray(safeObj.todos) ? safeObj.todos.slice(0, 400) : [],
    packingList: Array.isArray(safeObj.packingList) ? safeObj.packingList.slice(0, 400) : [],
    expenses: sanitizeExpenses(safeObj.expenses, currency, startDate),
    bookings: sanitizeBookings(safeObj.bookings),
    memories: sanitizeMemories(safeObj.memories),
    emergencyContacts: Array.isArray(safeObj.emergencyContacts)
      ? safeObj.emergencyContacts.slice(0, 100)
      : [],
    tripMode: safeObj.tripMode === 'memory' ? 'memory' : 'planner',
    shareId: undefined,
    collabId: undefined,
    isCollaborative: false,
    collaborators: undefined,
    editorEmails: undefined,
    viewerEmails: undefined,
    generalAccess: undefined,
    ownerId: undefined,
    ownerEmail: undefined,
    lastSyncedAt: undefined,
    createdAt: now,
    updatedAt: now,
  };
}
