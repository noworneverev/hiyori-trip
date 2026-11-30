import { ItineraryItem } from '../types/itinerary';
import { calculateDistanceKm, estimateTravelTime, isValidCoordinate } from './geo';
import { formatMinutesToHHMM, isOvernightTimeRange, parseTimeToMinutes } from './date';

export const WEEKDAY_LABELS_ZH = ['日', '一', '二', '三', '四', '五', '六'] as const;
export const WEEKDAY_LABELS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

const ZH_DAY_MAP: Record<string, number> = {
  日: 0,
  天: 0,
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
};

const JA_DAY_MAP: Record<string, number> = {
  日: 0,
  月: 1,
  火: 2,
  水: 3,
  木: 4,
  金: 5,
  土: 6,
};

export interface ScheduleConstraints {
  closedDays: number[];
  openTime?: string;
  closeTime?: string;
  inferredFromNotes?: boolean;
}

/**
 * Extract structured opening hours & weekday closures from explicit item fields,
 * with conservative fallback detection from Japanese / Chinese notes (e.g. "週三公休", "月曜定休").
 */
export function resolveScheduleConstraints(item: ItineraryItem): ScheduleConstraints {
  const explicitClosed = Array.isArray(item.closedDays)
    ? Array.from(new Set(item.closedDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)))
    : [];

  let inferredFromNotes = false;
  let closedDays = explicitClosed;

  if (closedDays.length === 0 && item.notes) {
    const detected = new Set<number>();
    // Chinese patterns: 週三公休、星期一休館、每週二、三公休、周一定休
    const zhRegex = /(?:每)?(?:週|星期|周)([一二三四五六日天])(?:[、,・/與及]([一二三四五六日天]))?\s*(?:公休|休館|休業|定休|不開放|休息)/g;
    let m: RegExpExecArray | null;
    while ((m = zhRegex.exec(item.notes)) !== null) {
      if (m[1] && m[1] in ZH_DAY_MAP) detected.add(ZH_DAY_MAP[m[1]]);
      if (m[2] && m[2] in ZH_DAY_MAP) detected.add(ZH_DAY_MAP[m[2]]);
    }

    // Japanese patterns: 月曜定休、水曜日休館、火曜休み
    const jaRegex = /([月火水木金土日])曜(?:日)?(?:・([月火水木金土日])曜(?:日)?)?\s*(?:定休|休館|休業|休み)/g;
    while ((m = jaRegex.exec(item.notes)) !== null) {
      if (m[1] && m[1] in JA_DAY_MAP) detected.add(JA_DAY_MAP[m[1]]);
      if (m[2] && m[2] in JA_DAY_MAP) detected.add(JA_DAY_MAP[m[2]]);
    }

    if (detected.size > 0) {
      closedDays = Array.from(detected).sort((a, b) => a - b);
      inferredFromNotes = true;
    }
  }

  return {
    closedDays,
    openTime: item.openTime?.trim() || undefined,
    closeTime: item.closeTime?.trim() || undefined,
    inferredFromNotes,
  };
}

function getWeekdayFromDateStr(dateStr?: string): number | null {
  if (!dateStr) return null;
  const match = dateStr.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (Number.isNaN(d.getTime())) return null;
  return d.getDay();
}

export interface SpotScheduleGuard {
  kind: 'closed_day' | 'before_open' | 'after_close';
  message: string;
}

/**
 * Checks whether an itinerary item conflicts with its closed weekday or opening hours on the given date.
 */
export function checkSpotScheduleGuard(
  item: ItineraryItem,
  dayDateStr?: string,
  lang: string = 'zh'
): SpotScheduleGuard[] {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const warnings: SpotScheduleGuard[] = [];
  const constraints = resolveScheduleConstraints(item);

  // 1. Closed weekday guard
  const weekday = getWeekdayFromDateStr(dayDateStr);
  if (weekday !== null && constraints.closedDays.includes(weekday)) {
    warnings.push({
      kind: 'closed_day',
      message: isZh
        ? `公休提醒：週${WEEKDAY_LABELS_ZH[weekday]}休館／公休`
        : `Closed on ${WEEKDAY_LABELS_EN[weekday]}`,
    });
  }

  // 2. Opening / closing time guard
  const startMin = parseTimeToMinutes(item.startTime);
  const endMin = parseTimeToMinutes(item.endTime);
  const openMin = parseTimeToMinutes(constraints.openTime);
  const closeMin = parseTimeToMinutes(constraints.closeTime);

  if (startMin !== 99999) {
    // Handle standard daytime business hours (open < close) cleanly
    const isOvernightBusiness = openMin !== 99999 && closeMin !== 99999 && closeMin < openMin;

    if (!isOvernightBusiness) {
      if (openMin !== 99999 && startMin < openMin) {
        warnings.push({
          kind: 'before_open',
          message: isZh
            ? `尚未營業（${constraints.openTime} 開放）`
            : `Opens at ${constraints.openTime}`,
        });
      }

      if (closeMin !== 99999) {
        if (startMin >= closeMin) {
          warnings.push({
            kind: 'after_close',
            message: isZh
              ? `已超過打烊時間（${constraints.closeTime} 結束）`
              : `Closes at ${constraints.closeTime}`,
          });
        } else if (endMin !== 99999 && !isOvernightTimeRange(startMin, endMin) && endMin > closeMin) {
          warnings.push({
            kind: 'after_close',
            message: isZh
              ? `結束時間超過打烊（${constraints.closeTime}）`
              : `Ends past closing (${constraints.closeTime})`,
          });
        }
      }
    }
  }

  return warnings;
}

/**
 * Format compact summary of opening hours / closed days for display on spot rows or modals.
 */
export function formatHoursSummary(item: ItineraryItem, lang: string = 'zh'): string {
  const isZh = lang === 'zh' || lang === 'zh-CN';
  const parts: string[] = [];
  if (item.openTime || item.closeTime) {
    parts.push(`${item.openTime || '--:--'}–${item.closeTime || '--:--'}`);
  }
  if (item.closedDays && item.closedDays.length > 0) {
    const labels = item.closedDays
      .slice()
      .sort((a, b) => a - b)
      .map((d) => (isZh ? WEEKDAY_LABELS_ZH[d] : WEEKDAY_LABELS_EN[d]));
    parts.push(isZh ? `週${labels.join('、')}休` : `Closed ${labels.join(', ')}`);
  }
  return parts.join(' · ');
}

/**
 * Funliday-style Auto-Ripple schedule recalculation:
 * Starting from the earliest valid startTime in the day (or 09:00), recalculates each stop's
 * startTime/endTime in order, preserving every item's original stay duration (default 60m)
 * and adding realistic transit/walking buffer between consecutive stops.
 */
export function rippleDaySchedule(items: ItineraryItem[], fallbackBufferMin = 15): ItineraryItem[] {
  if (items.length <= 1) return items;

  const firstValidMin = items.reduce<number | null>((acc, it) => {
    if (acc !== null) return acc;
    const m = parseTimeToMinutes(it.startTime);
    return m !== 99999 ? m : null;
  }, null);

  let cursor = firstValidMin ?? 9 * 60; // Default 09:00 if no times exist
  const MAX_MIN = 23 * 60 + 55;

  return items.map((item, idx) => {
    const prev = idx > 0 ? items[idx - 1] : null;
    if (prev) {
      let gap = fallbackBufferMin;
      if (isValidCoordinate(prev.lat, prev.lng) && isValidCoordinate(item.lat, item.lng)) {
        const km = calculateDistanceKm({ lat: prev.lat!, lng: prev.lng! }, { lat: item.lat!, lng: item.lng! });
        const { walkingMin, transitMin } = estimateTravelTime(km);
        const rawTravel = km <= 1.2 ? walkingMin : transitMin;
        gap = Math.min(90, Math.max(10, Math.ceil(rawTravel / 5) * 5));
      }
      cursor = Math.min(MAX_MIN, cursor + gap);
    }

    const origStart = parseTimeToMinutes(item.startTime);
    const origEnd = parseTimeToMinutes(item.endTime);
    let duration: number | null = null;
    if (origStart !== 99999 && origEnd !== 99999) {
      duration = isOvernightTimeRange(origStart, origEnd)
        ? 24 * 60 - origStart + origEnd
        : Math.max(15, origEnd - origStart);
    }

    const nextStart = Math.min(MAX_MIN, cursor);
    const stayMin = duration ?? 60;
    const nextEnd = duration !== null ? Math.min(MAX_MIN, nextStart + duration) : undefined;
    cursor = Math.min(MAX_MIN, nextStart + stayMin);

    return {
      ...item,
      startTime: formatMinutesToHHMM(nextStart),
      ...(nextEnd !== undefined ? { endTime: formatMinutesToHHMM(nextEnd) } : {}),
    };
  });
}
