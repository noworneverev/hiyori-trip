export interface GeoPoint {
  lat: number;
  lng: number;
}

/**
 * Validate that latitude & longitude are finite, within geographic bounds, and not Null Island (0, 0).
 */
export function isValidCoordinate(lat?: number | null, lng?: number | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/**
 * Calculate distance between two coordinates in kilometers using Haversine formula
 */
export function calculateDistanceKm(point1: GeoPoint, point2: GeoPoint): number {
  const R = 6371; // Earth radius in km
  const dLat = ((point2.lat - point1.lat) * Math.PI) / 180;
  const dLng = ((point2.lng - point1.lng) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((point1.lat * Math.PI) / 180) *
      Math.cos((point2.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistance(km: number, lang: string = 'zh'): string {
  if (!Number.isFinite(km) || km < 0) return '';
  if (km < 1) {
    const meters = Math.round(km * 1000);
    if (lang === 'en') return `${meters} m`;
    if (lang === 'ja') return `${meters} m`;
    if (lang === 'ko') return `${meters} m`;
    if (lang === 'zh-CN') return `${meters} 米`;
    return `${meters} 公尺`;
  }
  const formatted = km.toFixed(1);
  if (lang === 'en' || lang === 'ja' || lang === 'ko') return `${formatted} km`;
  return `${formatted} 公里`;
}

/**
 * Estimate travel time based on distance
 */
export function estimateTravelTime(km: number): { walkingMin: number; transitMin: number } {
  // Walking avg 4.5 km/h
  const walkingMin = Math.max(1, Math.round((km / 4.5) * 60));
  // Transit avg 25 km/h + 4 min wait/transfer
  const transitMin = Math.max(5, Math.round((km / 25) * 60 + 4));
  return { walkingMin, transitMin };
}

/**
 * Generate Google Maps navigation URL.
 * Uses exact pin coordinates via Directions API when valid coordinates exist (so custom pins
 * and localized titles always route to the exact point), falling back to place search otherwise.
 */
export function getGoogleMapsNavigationUrl(item: {
  title: string;
  lat?: number;
  lng?: number;
  address?: string;
  locationName?: string;
}): string {
  if (isValidCoordinate(item.lat, item.lng)) {
    return `https://www.google.com/maps/dir/?api=1&destination=${item.lat},${item.lng}`;
  }

  const cleanTitle = (item.title || '').trim();
  const cleanAddress = (item.address || item.locationName || '').trim();

  let query = cleanTitle;
  if (cleanAddress) {
    if (!cleanTitle) {
      query = cleanAddress;
    } else if (!cleanAddress.toLowerCase().includes(cleanTitle.toLowerCase())) {
      query = `${cleanTitle} ${cleanAddress}`;
    }
  }

  if (query) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  return 'https://www.google.com/maps';
}

/**
 * Generate Google Maps two-point Directions URL (origin -> destination).
 * Automatically prefers walking for short hops (< 1.2 km) and transit otherwise.
 */
export function getGoogleMapsRouteUrl(
  origin: { title: string; lat?: number; lng?: number; address?: string; locationName?: string },
  destination: { title: string; lat?: number; lng?: number; address?: string; locationName?: string },
  travelMode?: 'transit' | 'walking' | 'driving'
): string {
  const formatPoint = (pt: {
    title: string;
    lat?: number;
    lng?: number;
    address?: string;
    locationName?: string;
  }) => {
    if (isValidCoordinate(pt.lat, pt.lng)) {
      return `${pt.lat},${pt.lng}`;
    }
    const label = [pt.title, pt.locationName || pt.address]
      .filter((s) => typeof s === 'string' && s.trim().length > 0)
      .join(' ')
      .trim();
    return label || '';
  };

  const originStr = formatPoint(origin);
  const destStr = formatPoint(destination);
  if (!originStr || !destStr) {
    return getGoogleMapsNavigationUrl(destination);
  }

  let mode = travelMode;
  if (!mode && isValidCoordinate(origin.lat, origin.lng) && isValidCoordinate(destination.lat, destination.lng)) {
    const km = calculateDistanceKm(
      { lat: origin.lat!, lng: origin.lng! },
      { lat: destination.lat!, lng: destination.lng! }
    );
    mode = km <= 1.1 ? 'walking' : 'transit';
  }
  const finalMode = mode || 'transit';
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originStr)}&destination=${encodeURIComponent(destStr)}&travelmode=${finalMode}`;
}

export interface ParsedGoogleMapsPlace {
  name?: string;
  address?: string;
  lat?: number;
  lng?: number;
  isShortLink?: boolean;
}

const GOOGLE_MAPS_URL_RE = /https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/maps[^\s]*|maps\.google\.[^\s]*|maps\.app\.goo\.gl\/[^\s]*|goo\.gl\/maps\/[^\s]*|g\.co\/kgs\/[^\s]*)/i;

/**
 * Detects either a direct Google Maps URL or multi-line Google Maps share text
 * (e.g. "倉敷美觀地區\n〒710-0046 岡山縣倉敷市中央\nhttps://maps.app.goo.gl/xxx").
 */
export function looksLikeGoogleMapsUrl(input: string): boolean {
  const trimmed = (input || '').trim();
  if (!trimmed) return false;
  return GOOGLE_MAPS_URL_RE.test(trimmed);
}

/**
 * Extracts embedded Google Maps URL plus optional place name & address from mobile share text.
 */
export function extractGoogleMapsShareParts(rawInput: string): {
  url?: string;
  shareName?: string;
  shareAddress?: string;
} {
  const text = (rawInput || '').trim();
  if (!text) return {};
  const urlMatch = text.match(GOOGLE_MAPS_URL_RE);
  const url = urlMatch ? urlMatch[0].replace(/[),.;]+$/, '') : undefined;

  const remaining = (url ? text.replace(urlMatch![0], '') : text)
    .split(/\r?\n/)
    .map((line) => line.replace(/^[-•·]\s*/, '').trim())
    .filter((line) => line.length > 0 && !/^(google\s*maps|shared via|查看地圖)/i.test(line));

  let shareName: string | undefined;
  let shareAddress: string | undefined;

  if (remaining.length >= 1) {
    shareName = remaining[0];
  }
  if (remaining.length >= 2) {
    // Prefer postal-code / prefecture-like lines for address
    const addrCandidate = remaining.slice(1).find((l) => /〒|\d{3}-?\d{4}|市|區|縣|府|都|道|Street|Ave|Road|Japan|Taiwan/i.test(l)) || remaining[1];
    shareAddress = addrCandidate;
  }

  return { url, shareName, shareAddress };
}

/**
 * Parse place name and exact coordinates from a Google Maps URL or share text.
 * Prioritizes exact pin coordinates (!3dLAT!4dLNG) over map viewport (@LAT,LNG).
 */
export function parseGoogleMapsUrl(rawInput: string): ParsedGoogleMapsPlace | null {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return null;

  // Support pasting raw "lat, lng" directly as a convenience (accepts 2+ decimal digits)
  const rawCoordMatch = trimmed.match(/^(-?\d{1,2}\.\d{2,})\s*[,，\s]\s*(-?\d{1,3}\.\d{2,})$/);
  if (rawCoordMatch) {
    const lat = Number(rawCoordMatch[1]);
    const lng = Number(rawCoordMatch[2]);
    if (isValidCoordinate(lat, lng)) {
      return { lat, lng };
    }
  }

  const { url, shareName, shareAddress } = extractGoogleMapsShareParts(trimmed);
  if (!url) return null;

  if (/(maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)/i.test(url)) {
    return {
      name: shareName,
      address: shareAddress,
      isShortLink: true,
    };
  }

  let name: string | undefined = shareName;
  let lat: number | undefined;
  let lng: number | undefined;

  // 1. Extract place name from /maps/place/<Name>/...
  const placeMatch = url.match(/\/maps\/place\/([^/@?]+)/i);
  if (placeMatch && placeMatch[1]) {
    try {
      const decoded = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
      if (decoded && !/^-?\d+\.\d+,\s*-?\d+\.\d+$/.test(decoded)) {
        name = name || decoded;
      }
    } catch {
      name = name || placeMatch[1].replace(/\+/g, ' ').trim();
    }
  }

  // 2. Exact pin coordinates (!3dLAT!4dLNG)
  const pinMatch = url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (pinMatch) {
    const pLat = Number(pinMatch[1]);
    const pLng = Number(pinMatch[2]);
    if (isValidCoordinate(pLat, pLng)) {
      lat = pLat;
      lng = pLng;
    }
  }

  // 3. Fallback: @lat,lng
  if (!isValidCoordinate(lat, lng)) {
    const atMatch = url.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
    if (atMatch) {
      const aLat = Number(atMatch[1]);
      const aLng = Number(atMatch[2]);
      if (isValidCoordinate(aLat, aLng)) {
        lat = aLat;
        lng = aLng;
      }
    }
  }

  // 4. Fallback: query params (?q=lat,lng / ?query= / &ll= / &destination=)
  if (!isValidCoordinate(lat, lng) || !name) {
    try {
      const u = new URL(url);
      const qParam = u.searchParams.get('q') || u.searchParams.get('query') || u.searchParams.get('destination') || u.searchParams.get('ll');
      if (qParam) {
        const coordInQ = qParam.match(/(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/);
        if (coordInQ && !isValidCoordinate(lat, lng)) {
          const qLat = Number(coordInQ[1]);
          const qLng = Number(coordInQ[2]);
          if (isValidCoordinate(qLat, qLng)) {
            lat = qLat;
            lng = qLng;
          }
        } else if (!name && !/^-?\d+\.\d+/.test(qParam.trim())) {
          name = qParam.trim();
        }
      }
    } catch {
      // Ignore malformed URL
    }
  }

  if (!name && !shareAddress && !isValidCoordinate(lat, lng)) return null;
  return { name, address: shareAddress, lat, lng };
}

/**
 * Resolves a full Google Maps URL, mobile share text, or short link (maps.app.goo.gl / goo.gl/maps).
 * Falls back cleanly to OSM geocoding when share text includes a place name or address.
 */
export async function resolveGoogleMapsLink(
  rawInput: string
): Promise<{ place?: ParsedGoogleMapsPlace; error?: string }> {
  const localParsed = parseGoogleMapsUrl(rawInput);
  if (!localParsed) {
    return { error: '無法辨識此 Google Maps 連結，請貼上分享文字、完整網址或「緯度, 經度」。' };
  }

  if (!localParsed.isShortLink) {
    if (!isValidCoordinate(localParsed.lat, localParsed.lng) && (localParsed.address || localParsed.name)) {
      const osmHits = await searchLocationOSM(localParsed.address || localParsed.name!);
      if (osmHits[0]) {
        return {
          place: {
            ...localParsed,
            lat: osmHits[0].lat,
            lng: osmHits[0].lng,
            address: localParsed.address || osmHits[0].address,
          },
        };
      }
    }
    return { place: localParsed };
  }

  const { url } = extractGoogleMapsShareParts(rawInput);

  // 1. Attempt to expand short link via local/backend resolver endpoint when available
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 5000);
  try {
    if (url) {
      const res = await fetch('/api/resolve-maps-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
        signal: controller.signal,
      });
      if (res.ok) {
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const data = await res.json();
          if (typeof data?.resolvedUrl === 'string') {
            const expanded = parseGoogleMapsUrl(data.resolvedUrl);
            if (expanded && !expanded.isShortLink) {
              return {
                place: {
                  ...expanded,
                  name: localParsed.name || expanded.name,
                  address: localParsed.address || expanded.address,
                },
              };
            }
          }
        }
      }
    }
  } catch {
    // Fall through to share-text geocoding fallback
  } finally {
    window.clearTimeout(timer);
  }

  // 2. Graceful offline/static fallback: geocode the share text's place name / address via OSM
  if (localParsed.address || localParsed.name) {
    const query = localParsed.address || localParsed.name!;
    const osmHits = await searchLocationOSM(query);
    if (osmHits[0]) {
      return {
        place: {
          name: localParsed.name || osmHits[0].name,
          address: localParsed.address || osmHits[0].address,
          lat: osmHits[0].lat,
          lng: osmHits[0].lng,
        },
      };
    }
    if (localParsed.name && localParsed.address && query !== localParsed.name) {
      const nameHits = await searchLocationOSM(localParsed.name);
      if (nameHits[0]) {
        return {
          place: {
            name: localParsed.name,
            address: localParsed.address || nameHits[0].address,
            lat: nameHits[0].lat,
            lng: nameHits[0].lng,
          },
        };
      }
    }
    return {
      place: {
        name: localParsed.name,
        address: localParsed.address,
      },
    };
  }

  return {
    error: '純短網址無法於靜態網頁自動展開，請連同 Google Maps 的地名分享文字一起貼上，或開啟後複製完整網址。',
  };
}

/**
 * Generate Apple Maps navigation URL prioritizing exact pin coordinates with readable place label.
 */
export function getAppleMapsUrl(item: {
  title: string;
  lat?: number;
  lng?: number;
  address?: string;
  locationName?: string;
}): string {
  const cleanTitle = (item.title || '').trim();
  const cleanAddress = (item.address || item.locationName || '').trim();
  const label = encodeURIComponent(cleanTitle || cleanAddress || 'Destination');

  if (isValidCoordinate(item.lat, item.lng)) {
    return `https://maps.apple.com/?daddr=${item.lat},${item.lng}&q=${label}`;
  }

  const query = encodeURIComponent(`${cleanTitle} ${cleanAddress}`.trim() || 'Destination');
  return `https://maps.apple.com/?q=${query}`;
}

/**
 * Free OpenStreetMap Geocoding Search (Nominatim) with 8s timeout & coordinate validation
 */
export async function searchLocationOSM(
  query: string,
  externalSignal?: AbortSignal
): Promise<Array<{ name: string; lat: number; lng: number; address: string }>> {
  if ((typeof navigator !== 'undefined' && !navigator.onLine) || !query.trim()) {
    return [];
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 8000);
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      return [];
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query.trim())}&limit=5&addressdetails=1`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'Accept-Language': 'zh-TW,zh,en',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data
      .map((item: any) => ({
        name: String(item.display_name || '').split(',')[0].trim() || query.trim(),
        address: String(item.display_name || ''),
        lat: parseFloat(item.lat),
        lng: parseFloat(item.lon),
      }))
      .filter((entry) => isValidCoordinate(entry.lat, entry.lng));
  } catch (err: any) {
    if (err?.name !== 'AbortError') {
      console.warn('OSM search offline or rate limited:', err);
    }
    return [];
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
