import { DayPlan, ExpenseItem } from '../types/itinerary';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeExpenseDateKey(raw?: string): string {
  if (!raw || typeof raw !== 'string') return '';
  const cleaned = raw.trim().slice(0, 10).replace(/\//g, '-');
  return ISO_DATE_RE.test(cleaned) ? cleaned : '';
}

/**
 * Normalizes, deduplicates, and sorts multi-day spread dates.
 * Returns an empty array if fewer than 2 valid distinct dates exist (single-day expense).
 */
export function normalizeSpreadDates(dates?: string[]): string[] {
  if (!Array.isArray(dates) || dates.length < 2) return [];
  const unique = Array.from(
    new Set(dates.map(normalizeExpenseDateKey).filter((d): d is string => Boolean(d)))
  ).sort((a, b) => a.localeCompare(b));
  return unique.length >= 2 ? unique : [];
}

export function isAmortizedExpense(item: Pick<ExpenseItem, 'spreadDates'>): boolean {
  return normalizeSpreadDates(item.spreadDates).length >= 2;
}

/**
 * Returns the effective calendar dates an expense applies to for daily totals, calendar, and charts.
 * Amortized expenses return their sorted `spreadDates`; single-day expenses return `[item.date || 'other']`.
 */
export function getExpenseEffectiveDates(item: Pick<ExpenseItem, 'date' | 'spreadDates'>): string[] {
  const spread = normalizeSpreadDates(item.spreadDates);
  if (spread.length >= 2) return spread;
  const primary = normalizeExpenseDateKey(item.date);
  return [primary || 'other'];
}

export function getExpenseDailyShare(
  totalAmount: number,
  item: Pick<ExpenseItem, 'date' | 'spreadDates'>
): number {
  const dates = getExpenseEffectiveDates(item);
  return dates.length > 0 ? totalAmount / dates.length : totalAmount;
}

export function doesExpenseCoverDate(
  item: Pick<ExpenseItem, 'date' | 'spreadDates'>,
  targetDate: string
): boolean {
  const norm = normalizeExpenseDateKey(targetDate);
  if (!norm) return false;
  return getExpenseEffectiveDates(item).includes(norm);
}

export function getExpenseAmountOnDate(
  item: Pick<ExpenseItem, 'date' | 'spreadDates'>,
  targetDate: string,
  totalAmount: number
): number {
  const norm = normalizeExpenseDateKey(targetDate);
  if (!norm) return 0;
  const dates = getExpenseEffectiveDates(item);
  return dates.includes(norm) ? totalAmount / dates.length : 0;
}

/**
 * Generates `daysCount` consecutive YYYY-MM-DD dates starting at `startDate` using UTC date math.
 */
export function generateConsecutiveDates(startDate: string, daysCount: number): string[] {
  const normStart = normalizeExpenseDateKey(startDate);
  const count = Math.min(60, Math.max(1, Math.floor(daysCount)));
  if (!normStart || count < 2) return [];

  const [y, m, d] = normStart.split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    const dt = new Date(Date.UTC(y, m - 1, d + i));
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    out.push(`${yy}-${mm}-${dd}`);
  }
  return out;
}

/**
 * Generates an inclusive sorted list of YYYY-MM-DD dates between `startDate` and `endDate` (capped at 60 days).
 */
export function generateDateRange(startDate: string, endDate: string, maxDays = 60): string[] {
  const s = normalizeExpenseDateKey(startDate);
  const e = normalizeExpenseDateKey(endDate);
  if (!s || !e || e < s) return [];

  const [sy, sm, sd] = s.split('-').map(Number);
  const [ey, em, ed] = e.split('-').map(Number);
  const startUtc = Date.UTC(sy, sm - 1, sd);
  const endUtc = Date.UTC(ey, em - 1, ed);
  const diffDays = Math.round((endUtc - startUtc) / (24 * 60 * 60 * 1000)) + 1;
  if (diffDays < 2) return [];
  return generateConsecutiveDates(s, Math.min(maxDays, diffDays));
}

export function formatSpreadSummary(
  spreadDates?: string[],
  tripDays?: Array<Pick<DayPlan, 'dayNumber' | 'date'>>
): string {
  const spread = normalizeSpreadDates(spreadDates);
  if (spread.length < 2) return '';

  const validTripDays = (tripDays || [])
    .map((d) => ({ dayNumber: d.dayNumber, date: normalizeExpenseDateKey(d.date) }))
    .filter((d) => Boolean(d.date));

  if (validTripDays.length >= 2) {
    const tripDateSet = new Set(validTripDays.map((d) => d.date));
    if (spread.length === tripDateSet.size && spread.every((d) => tripDateSet.has(d))) {
      return `全行程 ${spread.length} 天`;
    }

    const dayNumByDate = new Map(validTripDays.map((d) => [d.date, d.dayNumber]));
    if (spread.every((d) => dayNumByDate.has(d))) {
      const nums = spread
        .map((d) => dayNumByDate.get(d)!)
        .sort((a, b) => a - b);
      const isConsecutive = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
      if (isConsecutive) {
        return `D${nums[0]}–D${nums[nums.length - 1]} · ${spread.length} 天`;
      }
      if (nums.length <= 4) {
        return `${nums.map((n) => `D${n}`).join('、')} · ${spread.length} 天`;
      }
      return `自選 ${spread.length} 天`;
    }
  }

  const firstLabel = spread[0].slice(5).replace('-', '/');
  const lastLabel = spread[spread.length - 1].slice(5).replace('-', '/');
  return `${firstLabel}–${lastLabel} · ${spread.length} 天`;
}

export function getSpreadSliceMeta(
  item: Pick<ExpenseItem, 'date' | 'spreadDates'>,
  targetDate: string
): { index: number; total: number } | null {
  const spread = normalizeSpreadDates(item.spreadDates);
  if (spread.length < 2) return null;
  const norm = normalizeExpenseDateKey(targetDate);
  const idx = spread.indexOf(norm);
  if (idx < 0) return null;
  return { index: idx + 1, total: spread.length };
}
