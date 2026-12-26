import { Trip } from '../types/itinerary';
import { getTodayInTimezone, getTodayLocal, normalizeDateKey } from './date';
import { resolveDestinationTimezone } from './timezone';

export type PassportCoverTheme = 'obsidian' | 'forest' | 'burgundy' | 'navy';
export type PassportStampShape = 'rect' | 'oval' | 'circle' | 'octagon';
export type PassportStampInk = 'vermilion' | 'indigo' | 'pine' | 'umber' | 'plum';

export interface ManualPassportStamp {
  id: string;
  destination: string;
  countryLabel: string;
  regionCode: string;
  date: string; // YYYY-MM-DD
  endDate?: string;
  days: number;
  note?: string;
  shape: PassportStampShape;
  ink: PassportStampInk;
  stampedAt: number;
}

export interface TripStampOverride {
  shape?: PassportStampShape;
  ink?: PassportStampInk;
  regionCode?: string;
  countryLabel?: string;
  note?: string;
}

export interface PassportState {
  coverTheme: PassportCoverTheme;
  holderName: string;
  holderMotto: string;
  nationalityCode: string;
  passportNo: string;
  stampedTripIds: Record<string, number>;
  unstampedTripIds: Record<string, boolean>;
  tripStampOverrides: Record<string, TripStampOverride>;
  manualStamps: ManualPassportStamp[];
}

export interface ResolvedPassportStamp {
  id: string;
  source: 'trip' | 'manual';
  tripId?: string;
  title: string;
  destination: string;
  countryLabel: string;
  regionCode: string;
  date: string;
  endDate?: string;
  days: number;
  spotsVisited: number;
  spotsTotal: number;
  photosCount: number;
  note?: string;
  shape: PassportStampShape;
  ink: PassportStampInk;
  isStamped: boolean;
  isAutoStamped: boolean;
  stampedAt?: number;
  rotationDeg: number;
  offsetX: number;
  offsetY: number;
}

export const PASSPORT_STORAGE_KEY = 'hiyori_travel_passport_v1';

export const PASSPORT_COVER_THEMES: Record<
  PassportCoverTheme,
  {
    label: string;
    bg: string;
    bgDeep: string;
    foil: string;
    foilMuted: string;
    border: string;
    swatch: string;
  }
> = {
  obsidian: {
    label: '炭黑',
    bg: '#18181B',
    bgDeep: '#0E0E11',
    foil: '#DEC89F',
    foilMuted: 'rgba(222, 200, 159, 0.62)',
    border: 'rgba(222, 200, 159, 0.28)',
    swatch: '#18181B',
  },
  forest: {
    label: '墨綠',
    bg: '#152F26',
    bgDeep: '#0D1F19',
    foil: '#E0C790',
    foilMuted: 'rgba(224, 199, 144, 0.62)',
    border: 'rgba(224, 199, 144, 0.28)',
    swatch: '#152F26',
  },
  burgundy: {
    label: '酒紅',
    bg: '#4E1920',
    bgDeep: '#330F14',
    foil: '#E6CBA8',
    foilMuted: 'rgba(230, 203, 168, 0.64)',
    border: 'rgba(230, 203, 168, 0.3)',
    swatch: '#4E1920',
  },
  navy: {
    label: '紺青',
    bg: '#14213D',
    bgDeep: '#0C1528',
    foil: '#DDD5C4',
    foilMuted: 'rgba(221, 213, 196, 0.62)',
    border: 'rgba(221, 213, 196, 0.28)',
    swatch: '#14213D',
  },
};

export const PASSPORT_INK_PALETTE: Record<
  PassportStampInk,
  { label: string; hex: string; softBg: string }
> = {
  vermilion: { label: '朱紅', hex: '#9E2A2B', softBg: 'rgba(158, 42, 43, 0.08)' },
  indigo: { label: '群青', hex: '#1E3A5F', softBg: 'rgba(30, 58, 95, 0.08)' },
  pine: { label: '松綠', hex: '#1F4D3F', softBg: 'rgba(31, 77, 63, 0.08)' },
  umber: { label: '茶褐', hex: '#6B4423', softBg: 'rgba(107, 68, 35, 0.08)' },
  plum: { label: '紫蘇', hex: '#5A2A4A', softBg: 'rgba(90, 42, 74, 0.08)' },
};

export const PASSPORT_STAMP_SHAPES: Array<{ key: PassportStampShape; label: string }> = [
  { key: 'rect', label: '入境方章' },
  { key: 'oval', label: '海關橢圓' },
  { key: 'circle', label: '紀念圓章' },
  { key: 'octagon', label: '八角驛章' },
];

export const NATIONALITY_CODES = [
  { code: 'TWN', label: 'TWN · 台灣' },
  { code: 'JPN', label: 'JPN · 日本' },
  { code: 'HKG', label: 'HKG · 香港' },
  { code: 'SGP', label: 'SGP · 新加坡' },
  { code: 'USA', label: 'USA · 美國' },
  { code: 'HIY', label: 'HIY · 日和旅人' },
];

const STAMP_SHAPE_ORDER: PassportStampShape[] = ['rect', 'oval', 'circle', 'octagon'];
const STAMP_INK_ORDER: PassportStampInk[] = ['indigo', 'vermilion', 'pine', 'umber', 'plum'];

interface GeoRule {
  pattern: RegExp;
  code: string;
  country: string;
  shortCity: string;
}

const GEO_RULES: GeoRule[] = [
  // Japan regions & cities
  { pattern: /(岡山|倉敷|山陽|okayama)/i, code: 'OKJ', country: 'JAPAN', shortCity: '岡山・山陽' },
  { pattern: /(廣島|广岛|尾道|宮島|hiroshima)/i, code: 'HIJ', country: 'JAPAN', shortCity: '廣島' },
  { pattern: /(山口|下關|萩|yamaguchi)/i, code: 'UBJ', country: 'JAPAN', shortCity: '山口' },
  { pattern: /(北陸|金澤|金沢|富山|福井|高山|白川鄉|白川乡|kanazawa|takayama|fukui|hokuriku)/i, code: 'KMQ', country: 'JAPAN', shortCity: '中部・北陸' },
  { pattern: /(名古屋|愛知|犬山|nagoya|aichi)/i, code: 'NGO', country: 'JAPAN', shortCity: '名古屋' },
  { pattern: /(東京|东京|橫濱|横浜|鎌倉|箱根|日光|河口湖|富士山|關東|关东|tokyo|yokohama|kamakura)/i, code: 'TYO', country: 'JAPAN', shortCity: '東京' },
  { pattern: /(京都|宇治|嵐山|kyoto)/i, code: 'KYO', country: 'JAPAN', shortCity: '京都' },
  { pattern: /(大阪|神戶|神戸|奈良|關西|関西|osaka|kobe|nara|kansai)/i, code: 'KIX', country: 'JAPAN', shortCity: '大阪・關西' },
  { pattern: /(北海道|札幌|小樽|函館|富良野|旭川|hokkaido|sapporo|hakodate)/i, code: 'CTS', country: 'JAPAN', shortCity: '北海道' },
  { pattern: /(福岡|九州|長崎|熊本|由布院|別府|鹿兒島|fukuoka|kyushu|nagasaki|kumamoto)/i, code: 'FUK', country: 'JAPAN', shortCity: '九州・福岡' },
  { pattern: /(沖繩|冲绳|那霸|石垣|宮古|okinawa|naha)/i, code: 'OKA', country: 'JAPAN', shortCity: '沖繩' },
  { pattern: /(東北|东北|仙台|青森|秋田|盛岡|山形|sendai|aomori|tohoku)/i, code: 'SDJ', country: 'JAPAN', shortCity: '東北' },
  { pattern: /(四國|四国|高松|松山|德島|高知|shikoku|takamatsu|matsuyama)/i, code: 'TAK', country: 'JAPAN', shortCity: '四國' },
  { pattern: /(日本|japan)/i, code: 'JPN', country: 'JAPAN', shortCity: '日本' },
  // East & Southeast Asia
  { pattern: /(首爾|首尔|韓國|韩国|仁川|seoul|korea)/i, code: 'SEL', country: 'KOREA', shortCity: '首爾' },
  { pattern: /(釜山|濟州|济州|busan|jeju)/i, code: 'PUS', country: 'KOREA', shortCity: '釜山' },
  { pattern: /(台北|臺北|九份|淡水|taipei)/i, code: 'TPE', country: 'TAIWAN', shortCity: '台北' },
  { pattern: /(台南|臺南|高雄|墾丁|花蓮|台東|台中|台灣|臺灣|taiwan|tainan|kaohsiung|hualien)/i, code: 'TWN', country: 'TAIWAN', shortCity: '台灣' },
  { pattern: /(香港|hong\s*kong)/i, code: 'HKG', country: 'HONG KONG', shortCity: '香港' },
  { pattern: /(澳門|澳门|macau|macao)/i, code: 'MFM', country: 'MACAU', shortCity: '澳門' },
  { pattern: /(曼谷|清邁|清迈|普吉|泰國|泰国|bangkok|chiang\s*mai|thailand)/i, code: 'BKK', country: 'THAILAND', shortCity: '泰國' },
  { pattern: /(新加坡|singapore)/i, code: 'SIN', country: 'SINGAPORE', shortCity: '新加坡' },
  { pattern: /(越南|河內|胡志明|峴港|vietnam|hanoi|danang)/i, code: 'SGN', country: 'VIETNAM', shortCity: '越南' },
  { pattern: /(馬來西亞|吉隆坡|檳城|malaysia|kuala\s*lumpur|penang)/i, code: 'KUL', country: 'MALAYSIA', shortCity: '馬來西亞' },
  { pattern: /(峇里島|印尼|bali|indonesia)/i, code: 'DPS', country: 'INDONESIA', shortCity: '峇里島' },
  // Europe
  { pattern: /(巴黎|法國|法国|paris|france)/i, code: 'PAR', country: 'FRANCE', shortCity: '巴黎' },
  { pattern: /(倫敦|伦敦|英國|英国|愛丁堡|london|uk|edinburgh)/i, code: 'LON', country: 'UNITED KINGDOM', shortCity: '倫敦' },
  { pattern: /(羅馬|罗马|米蘭|威尼斯|佛羅倫斯|義大利|意大利|italy|rome|milan|venice)/i, code: 'ROM', country: 'ITALY', shortCity: '義大利' },
  { pattern: /(瑞士|蘇黎世|少女峰|策馬特|switzerland|zurich|zermatt)/i, code: 'ZRH', country: 'SWITZERLAND', shortCity: '瑞士' },
  { pattern: /(德國|德国|慕尼黑|柏林|法蘭克福|germany|munich|berlin)/i, code: 'MUC', country: 'GERMANY', shortCity: '德國' },
  { pattern: /(西班牙|巴塞隆納|馬德里|spain|barcelona|madrid)/i, code: 'BCN', country: 'SPAIN', shortCity: '西班牙' },
  { pattern: /(冰島|雷克雅維克|iceland|reykjavik)/i, code: 'KEF', country: 'ICELAND', shortCity: '冰島' },
  { pattern: /(奧地利|維也納|捷克|布拉格|austria|vienna|prague)/i, code: 'VIE', country: 'CENTRAL EU', shortCity: '中歐' },
  // Americas & Oceania
  { pattern: /(紐約|纽约|new\s*york|nyc)/i, code: 'NYC', country: 'UNITED STATES', shortCity: '紐約' },
  { pattern: /(洛杉磯|舊金山|西雅圖|美國|美国|usa|san\s*francisco|los\s*angeles|seattle)/i, code: 'SFO', country: 'UNITED STATES', shortCity: '美國' },
  { pattern: /(加拿大|溫哥華|多倫多|班夫|canada|vancouver|toronto|banff)/i, code: 'YVR', country: 'CANADA', shortCity: '加拿大' },
  { pattern: /(澳洲|雪梨|墨爾本|australia|sydney|melbourne)/i, code: 'SYD', country: 'AUSTRALIA', shortCity: '澳洲' },
  { pattern: /(紐西蘭|奧克蘭|皇后鎮|new\s*zealand|queenstown|auckland)/i, code: 'AKL', country: 'NEW ZEALAND', shortCity: '紐西蘭' },
];

export function stableHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function inferStampGeo(
  destination: string,
  title = ''
): { regionCode: string; countryLabel: string; shortLabel: string } {
  const combined = `${destination || ''} ${title || ''}`.trim();
  for (const rule of GEO_RULES) {
    if (rule.pattern.test(combined)) {
      return {
        regionCode: rule.code,
        countryLabel: rule.country,
        shortLabel: cleanShortDestination(destination) || rule.shortCity,
      };
    }
  }

  const cleaned = cleanShortDestination(destination || title);
  const asciiLetters = (destination || title)
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  const code =
    asciiLetters.length >= 3
      ? asciiLetters.slice(0, 3)
      : asciiLetters.length > 0
        ? asciiLetters.padEnd(3, 'X')
        : 'HIY';

  return {
    regionCode: code,
    countryLabel: 'HIYORI JOURNAL',
    shortLabel: cleaned || '旅途印記',
  };
}

export function cleanShortDestination(raw: string): string {
  const s = (raw || '')
    .replace(/\([^)]*\)/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/^\s*日本\s+/, '')
    .trim();
  if (!s) return (raw || '').trim().slice(0, 14);
  return s.length > 14 ? `${s.slice(0, 13)}…` : s;
}

function generateDefaultPassportNo(): string {
  const year = String(new Date().getFullYear()).slice(-2);
  const rand = String(Math.floor(10000 + Math.random() * 89999));
  return `HY${year}${rand}`;
}

export function createDefaultPassportState(): PassportState {
  return {
    coverTheme: 'obsidian',
    holderName: '',
    holderMotto: '日和旅途',
    nationalityCode: 'TWN',
    passportNo: generateDefaultPassportNo(),
    stampedTripIds: {},
    unstampedTripIds: {},
    tripStampOverrides: {},
    manualStamps: [],
  };
}

export function loadPassportState(): PassportState {
  const fallback = createDefaultPassportState();
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(PASSPORT_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(fallback));
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<PassportState>;
    const coverTheme: PassportCoverTheme =
      parsed.coverTheme && parsed.coverTheme in PASSPORT_COVER_THEMES
        ? parsed.coverTheme
        : 'obsidian';
    return {
      coverTheme,
      holderName: typeof parsed.holderName === 'string' ? parsed.holderName : '',
      holderMotto:
        typeof parsed.holderMotto === 'string' ? parsed.holderMotto : fallback.holderMotto,
      nationalityCode:
        typeof parsed.nationalityCode === 'string' && parsed.nationalityCode.length === 3
          ? parsed.nationalityCode.toUpperCase()
          : 'TWN',
      passportNo:
        typeof parsed.passportNo === 'string' && parsed.passportNo.trim()
          ? parsed.passportNo.trim().toUpperCase()
          : fallback.passportNo,
      stampedTripIds:
        parsed.stampedTripIds && typeof parsed.stampedTripIds === 'object'
          ? parsed.stampedTripIds
          : {},
      unstampedTripIds:
        parsed.unstampedTripIds && typeof parsed.unstampedTripIds === 'object'
          ? parsed.unstampedTripIds
          : {},
      tripStampOverrides:
        parsed.tripStampOverrides && typeof parsed.tripStampOverrides === 'object'
          ? parsed.tripStampOverrides
          : {},
      manualStamps: Array.isArray(parsed.manualStamps) ? parsed.manualStamps : [],
    };
  } catch {
    return fallback;
  }
}

export function savePassportState(
  state: PassportState,
  options?: { silent?: boolean }
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(state));
    if (!options?.silent) {
      window.dispatchEvent(new CustomEvent('hiyori_passport_changed', { detail: state }));
    }
  } catch {
    // Ignore storage quota errors silently
  }
}

/**
 * Merges local and cloud/imported PassportState safely without losing manual stamps or overrides.
 */
export function mergePassportStates(
  local: PassportState,
  incoming: Partial<PassportState> | null | undefined
): PassportState {
  if (!incoming || typeof incoming !== 'object') return local;
  const coverTheme: PassportCoverTheme =
    incoming.coverTheme && incoming.coverTheme in PASSPORT_COVER_THEMES
      ? incoming.coverTheme
      : local.coverTheme;

  const manualById = new Map<string, ManualPassportStamp>();
  (local.manualStamps || []).forEach((m) => {
    if (m?.id) manualById.set(m.id, m);
  });
  (Array.isArray(incoming.manualStamps) ? incoming.manualStamps : []).forEach((m) => {
    if (m?.id) {
      const prev = manualById.get(m.id);
      if (!prev || (m.stampedAt || 0) >= (prev.stampedAt || 0)) {
        manualById.set(m.id, m);
      }
    }
  });

  const mergedStamped: Record<string, number> = {
    ...(local.stampedTripIds || {}),
    ...(incoming.stampedTripIds || {}),
  };
  const mergedUnstamped: Record<string, boolean> = {
    ...(local.unstampedTripIds || {}),
    ...(incoming.unstampedTripIds || {}),
  };
  // Explicit stamp timestamp wins if present on either side while respecting newer override
  Object.keys(mergedStamped).forEach((id) => {
    if (incoming.unstampedTripIds?.[id] && !local.stampedTripIds?.[id]) {
      delete mergedStamped[id];
    }
  });

  return {
    coverTheme,
    holderName: (incoming.holderName || '').trim() || local.holderName,
    holderMotto: (incoming.holderMotto || '').trim() || local.holderMotto,
    nationalityCode:
      typeof incoming.nationalityCode === 'string' && incoming.nationalityCode.length === 3
        ? incoming.nationalityCode.toUpperCase()
        : local.nationalityCode,
    passportNo: (incoming.passportNo || '').trim().toUpperCase() || local.passportNo,
    stampedTripIds: mergedStamped,
    unstampedTripIds: mergedUnstamped,
    tripStampOverrides: {
      ...(local.tripStampOverrides || {}),
      ...(incoming.tripStampOverrides || {}),
    },
    manualStamps: Array.from(manualById.values()),
  };
}

export function formatStampDateEnglish(dateStr: string): string {
  const key = normalizeDateKey(dateStr);
  if (!key) return 'HIYORI';
  const [y, mStr, dStr] = key.split('-');
  const months = [
    'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
    'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
  ];
  const mIdx = Math.max(0, Math.min(11, parseInt(mStr, 10) - 1));
  return `${dStr} ${months[mIdx]} ${y}`;
}

export function resolveAllPassportStamps(
  trips: Trip[],
  state: PassportState
): ResolvedPassportStamp[] {
  const localTodayStr = getTodayLocal();
  const list: ResolvedPassportStamp[] = [];

  trips.forEach((trip) => {
    const tzInfo = resolveDestinationTimezone(trip.destination);
    const todayStr = tzInfo.tz ? getTodayInTimezone(tzInfo.tz) : localTodayStr;
    const startKey = normalizeDateKey(trip.startDate) || normalizeDateKey(trip.days?.[0]?.date) || '';
    const endKey =
      normalizeDateKey(trip.endDate) ||
      normalizeDateKey(trip.days?.[trip.days.length - 1]?.date) ||
      startKey;

    const allItems = (trip.days || []).flatMap((d) => d.items || []);
    const spotsTotal = allItems.length;
    const spotsVisited = allItems.filter((it) => it.completed).length;
    const photosCount =
      (trip.memories || []).length +
      allItems.reduce((sum, it) => sum + (it.memoryPhotos?.length || 0), 0);

    const isAutoStamped = Boolean(
      (endKey && endKey <= todayStr) || spotsVisited > 0 || photosCount > 0
    );
    const manuallyStampedAt = state.stampedTripIds[trip.id];
    const explicitlyUnstamped = Boolean(state.unstampedTripIds[trip.id]);
    const isStamped = Boolean(manuallyStampedAt) || (isAutoStamped && !explicitlyUnstamped);

    const inferred = inferStampGeo(trip.destination, trip.title);
    const override = state.tripStampOverrides[trip.id];
    const hash = stableHash(trip.id || trip.title || 'trip');

    const shape: PassportStampShape =
      override?.shape || STAMP_SHAPE_ORDER[hash % STAMP_SHAPE_ORDER.length];
    const ink: PassportStampInk =
      override?.ink || STAMP_INK_ORDER[(hash >>> 3) % STAMP_INK_ORDER.length];

    // Subtle deterministic organic stamp placement (-6°..+6°, ±4px)
    const rotationDeg = ((hash % 13) - 6) * 0.95;
    const offsetX = ((hash >>> 5) % 9) - 4;
    const offsetY = ((hash >>> 9) % 7) - 3;

    list.push({
      id: `trip-${trip.id}`,
      source: 'trip',
      tripId: trip.id,
      title: trip.title,
      destination: inferred.shortLabel,
      countryLabel: override?.countryLabel || inferred.countryLabel,
      regionCode: (override?.regionCode || inferred.regionCode).toUpperCase().slice(0, 4),
      date: startKey,
      endDate: endKey,
      days: Math.max(1, trip.days?.length || 1),
      spotsVisited,
      spotsTotal,
      photosCount,
      note: override?.note,
      shape,
      ink,
      isStamped,
      isAutoStamped,
      stampedAt: manuallyStampedAt,
      rotationDeg,
      offsetX,
      offsetY,
    });
  });

  state.manualStamps.forEach((m) => {
    const hash = stableHash(m.id);
    const rotationDeg = ((hash % 13) - 6) * 0.95;
    const offsetX = ((hash >>> 5) % 9) - 4;
    const offsetY = ((hash >>> 9) % 7) - 3;

    list.push({
      id: m.id,
      source: 'manual',
      title: m.destination,
      destination: cleanShortDestination(m.destination) || m.destination,
      countryLabel: m.countryLabel || 'HIYORI JOURNAL',
      regionCode: (m.regionCode || 'HIY').toUpperCase().slice(0, 4),
      date: normalizeDateKey(m.date) || m.date,
      endDate: m.endDate ? normalizeDateKey(m.endDate) : undefined,
      days: Math.max(1, Number(m.days) || 1),
      spotsVisited: 0,
      spotsTotal: 0,
      photosCount: 0,
      note: m.note,
      shape: m.shape,
      ink: m.ink,
      isStamped: true,
      isAutoStamped: false,
      stampedAt: m.stampedAt,
      rotationDeg,
      offsetX,
      offsetY,
    });
  });

  // Chronological order (oldest first like filling a real passport from front to back!)
  list.sort((a, b) => {
    if (a.date && b.date && a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.date && !b.date) return -1;
    if (!a.date && b.date) return 1;
    return (a.stampedAt || 0) - (b.stampedAt || 0);
  });

  return list;
}

export function buildPassportMrz(params: {
  nationalityCode: string;
  holderName: string;
  passportNo: string;
  issueYear: string;
  stampedCount: number;
}): [string, string] {
  const nat = (params.nationalityCode || 'TWN').toUpperCase().replace(/[^A-Z]/g, '').padEnd(3, 'X').slice(0, 3);
  const rawName = (params.holderName || 'HIYORI TRAVELER')
    .toUpperCase()
    .replace(/[^A-Z0-9\s-]/g, ' ')
    .trim()
    .replace(/[\s-]+/g, '<');
  const mrzName = rawName || 'HIYORI<<TRAVELER';
  const line1 = `P<${nat}${mrzName}`.slice(0, 44).padEnd(44, '<');

  const docNo = (params.passportNo || 'HY2600001')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .padEnd(9, '<')
    .slice(0, 9);
  const yr2 = (params.issueYear || String(new Date().getFullYear())).slice(-2);
  const expYr2 = String((parseInt(yr2, 10) + 10) % 100).padStart(2, '0');
  const countTag = String(Math.min(99, Math.max(0, params.stampedCount))).padStart(2, '0');
  const line2Prefix = `${docNo}4${nat}${yr2}0101X${expYr2}1231HIYORI`.padEnd(42, '<').slice(0, 42);
  const line2 = `${line2Prefix}${countTag}`;

  return [line1, line2];
}
