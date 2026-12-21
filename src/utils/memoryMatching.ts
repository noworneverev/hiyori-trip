import { ItineraryItem, Trip, TripMemoryItem } from '../types/itinerary';
import { calculateDistanceKm, isValidCoordinate } from './geo';

export interface PhotoMatchCandidate {
  takenDate?: string;
  hasExifDate?: boolean;
  lat?: number;
  lng?: number;
  hasGps?: boolean;
  originalBytes?: number;
  originalWidth?: number;
  originalHeight?: number;
}

export interface PhotoTripMatchResult {
  matchedDayNumber?: number;
  matchedDayDate?: string;
  matchedDayTheme?: string;
  matchedSpot?: ItineraryItem;
  matchedSpotDayNumber?: number;
  matchedSpotDistanceKm?: number;
  dateOutsideTrip: boolean;
}

export interface SuggestedTripMatch {
  trip: Trip;
  matchedCount: number;
  totalChecked: number;
  reason: 'date' | 'gps';
}

function normalizeDateKey(raw?: string): string {
  if (!raw) return '';
  const m = raw.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return '';
  return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

export function isDateInsideTrip(dateStr: string, trip: Trip): boolean {
  const norm = normalizeDateKey(dateStr);
  if (!norm) return false;
  if ((trip.days || []).some((d) => normalizeDateKey(d.date) === norm)) {
    return true;
  }
  const start = normalizeDateKey(trip.startDate);
  const end = normalizeDateKey(trip.endDate);
  if (start && end) {
    return norm >= start && norm <= end;
  }
  if (start) {
    return norm === start;
  }
  return false;
}

/**
 * Matches a photo's EXIF date & GPS coordinates to the closest Day and Itinerary Spot inside a Trip.
 * - Priority 1: Exact date match against trip.days
 * - Priority 2: Closest GPS spot on the matched day (<= 1.2 km), or any day in the trip (<= 0.6 km)
 */
export function matchPhotoToTrip(
  photo: PhotoMatchCandidate,
  trip: Trip
): PhotoTripMatchResult {
  const normDate = photo.hasExifDate ? normalizeDateKey(photo.takenDate) : '';
  const days = trip.days || [];

  const matchedDay = normDate
    ? days.find((d) => normalizeDateKey(d.date) === normDate)
    : undefined;

  const dateOutsideTrip = Boolean(normDate) && !isDateInsideTrip(normDate, trip);

  let matchedSpot: ItineraryItem | undefined;
  let matchedSpotDayNumber: number | undefined;
  let matchedSpotDistanceKm: number | undefined;

  if (photo.hasGps && isValidCoordinate(photo.lat, photo.lng)) {
    const photoCoord = { lat: photo.lat!, lng: photo.lng! };

    // 1) Prefer spots on the exact matched day (generous 1.2 km radius for large parks/castles)
    if (matchedDay) {
      let bestDist = 1.2;
      for (const item of matchedDay.items || []) {
        if (!isValidCoordinate(item.lat, item.lng)) continue;
        const dist = calculateDistanceKm(photoCoord, { lat: item.lat!, lng: item.lng! });
        if (dist <= bestDist) {
          bestDist = dist;
          matchedSpot = item;
          matchedSpotDayNumber = matchedDay.dayNumber;
          matchedSpotDistanceKm = dist;
        }
      }
    }

    // 2) Fallback: search across all days of this trip within a tight 0.6 km radius
    if (!matchedSpot) {
      let bestDist = 0.6;
      for (const day of days) {
        for (const item of day.items || []) {
          if (!isValidCoordinate(item.lat, item.lng)) continue;
          const dist = calculateDistanceKm(photoCoord, { lat: item.lat!, lng: item.lng! });
          if (dist <= bestDist) {
            bestDist = dist;
            matchedSpot = item;
            matchedSpotDayNumber = day.dayNumber;
            matchedSpotDistanceKm = dist;
          }
        }
      }
    }
  }

  const effectiveDay =
    matchedDay ||
    (matchedSpotDayNumber
      ? days.find((d) => d.dayNumber === matchedSpotDayNumber)
      : undefined);

  return {
    matchedDayNumber: effectiveDay?.dayNumber,
    matchedDayDate: effectiveDay?.date,
    matchedDayTheme: effectiveDay?.theme?.trim() || undefined,
    matchedSpot,
    matchedSpotDayNumber,
    matchedSpotDistanceKm,
    dateOutsideTrip: matchedSpot ? false : dateOutsideTrip,
  };
}

function getTripRepresentativeCoord(trip: Trip): { lat: number; lng: number } | null {
  if (isValidCoordinate(trip.destinationLat, trip.destinationLng)) {
    return { lat: trip.destinationLat!, lng: trip.destinationLng! };
  }
  const coords: Array<{ lat: number; lng: number }> = [];
  for (const d of trip.days || []) {
    for (const item of d.items || []) {
      if (isValidCoordinate(item.lat, item.lng)) {
        coords.push({ lat: item.lat!, lng: item.lng! });
      }
    }
  }
  if (coords.length === 0) return null;
  return {
    lat: coords.reduce((sum, c) => sum + c.lat, 0) / coords.length,
    lng: coords.reduce((sum, c) => sum + c.lng, 0) / coords.length,
  };
}

/**
 * When a user with multiple trips drops photos whose EXIF date or GPS belongs to a DIFFERENT trip,
 * suggests switching target trip with one click before saving.
 */
export function suggestBestTripForBatch(
  photos: PhotoMatchCandidate[],
  currentTrip: Trip,
  candidateTrips: Trip[]
): SuggestedTripMatch | null {
  if (photos.length === 0 || candidateTrips.length <= 1) return null;
  const others = candidateTrips.filter((t) => t.id !== currentTrip.id);
  if (others.length === 0) return null;

  // 1) Check EXIF date fit first (strongest signal for multi-trip travelers)
  const datedPhotos = photos.filter((p) => p.hasExifDate && Boolean(normalizeDateKey(p.takenDate)));
  if (datedPhotos.length > 0) {
    const currentDateHits = datedPhotos.filter((p) =>
      isDateInsideTrip(p.takenDate!, currentTrip)
    ).length;

    // Only suggest switching if current trip matches fewer than half the dated photos
    if (currentDateHits < datedPhotos.length / 2) {
      let bestTrip: Trip | null = null;
      let bestHits = currentDateHits;
      for (const other of others) {
        const hits = datedPhotos.filter((p) => isDateInsideTrip(p.takenDate!, other)).length;
        if (hits > bestHits) {
          bestHits = hits;
          bestTrip = other;
        }
      }
      if (bestTrip && bestHits >= Math.ceil(datedPhotos.length / 2)) {
        return {
          trip: bestTrip,
          matchedCount: bestHits,
          totalChecked: datedPhotos.length,
          reason: 'date',
        };
      }
    }
  }

  // 2) Fallback: check GPS proximity when dates aren't present or don't distinguish trips
  const gpsPhotos = photos.filter((p) => p.hasGps && isValidCoordinate(p.lat, p.lng));
  if (gpsPhotos.length > 0) {
    const currentCenter = getTripRepresentativeCoord(currentTrip);
    const currentNear = currentCenter
      ? gpsPhotos.filter((p) => calculateDistanceKm({ lat: p.lat!, lng: p.lng! }, currentCenter) <= 80).length
      : 0;
    if (currentNear === 0) {
      let bestTrip: Trip | null = null;
      let bestHits = 0;
      for (const other of others) {
        const center = getTripRepresentativeCoord(other);
        if (!center) continue;
        const hits = gpsPhotos.filter(
          (p) => calculateDistanceKm({ lat: p.lat!, lng: p.lng! }, center) <= 80
        ).length;
        if (hits > bestHits) {
          bestHits = hits;
          bestTrip = other;
        }
      }
      if (bestTrip && bestHits >= Math.ceil(gpsPhotos.length / 2)) {
        return {
          trip: bestTrip,
          matchedCount: bestHits,
          totalChecked: gpsPhotos.length,
          reason: 'gps',
        };
      }
    }
  }

  return null;
}

/**
 * Checks whether a candidate photo already exists in a trip's saved memories
 * using original file byte size + dimensions + capture date (safe against accidental re-selection).
 */
export function isDuplicateMemoryPhoto(
  candidate: PhotoMatchCandidate,
  existingMemories: TripMemoryItem[]
): boolean {
  if (!candidate.originalBytes || candidate.originalBytes <= 0) return false;
  if (!candidate.originalWidth || !candidate.originalHeight) return false;
  const candDate = normalizeDateKey(candidate.takenDate);

  return existingMemories.some((mem) => {
    if (mem.originalBytes !== candidate.originalBytes) return false;
    if (mem.originalWidth !== candidate.originalWidth) return false;
    if (mem.originalHeight !== candidate.originalHeight) return false;
    const memDate = normalizeDateKey(mem.date);
    if (candDate && memDate && candDate !== memDate) return false;
    return true;
  });
}

/**
 * Resolves clean title & location labels for a newly uploaded memory without ugly fallback copy.
 */
export function resolveSmartMemoryLabels(params: {
  isCustom: boolean;
  customLocationName: string;
  explicitSpot?: ItineraryItem;
  autoMatchedSpot?: ItineraryItem;
  matchedDayTheme?: string;
  tripDestination: string;
  tripTitle: string;
}): { spotTitle: string; location: string; spotId?: string } {
  const trimmedCustom = params.customLocationName.trim();
  const destFallback = (params.tripDestination || params.tripTitle || '').trim() || '旅途記錄';

  if (!params.isCustom && params.explicitSpot) {
    return {
      spotId: params.explicitSpot.id,
      spotTitle: params.explicitSpot.title,
      location: params.explicitSpot.locationName || params.explicitSpot.title || destFallback,
    };
  }

  if (trimmedCustom) {
    return {
      spotTitle: trimmedCustom,
      location: trimmedCustom,
    };
  }

  if (params.autoMatchedSpot) {
    return {
      spotId: params.autoMatchedSpot.id,
      spotTitle: params.autoMatchedSpot.title,
      location: params.autoMatchedSpot.locationName || params.autoMatchedSpot.title || destFallback,
    };
  }

  if (params.matchedDayTheme) {
    return {
      spotTitle: params.matchedDayTheme,
      location: destFallback,
    };
  }

  return {
    spotTitle: destFallback,
    location: destFallback,
  };
}
