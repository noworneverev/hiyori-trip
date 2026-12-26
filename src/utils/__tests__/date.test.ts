import { describe, it, expect } from 'vitest';
import {
  normalizeDateKey,
  addDaysLocal,
  getDayOfWeek,
  calculateCalendarDays,
  parseTimeToMinutes,
  isOvernightTimeRange,
} from '../date';

describe('date utilities', () => {
  it('normalizes single-digit months/days and slash separators to YYYY-MM-DD', () => {
    expect(normalizeDateKey('2026/4/5')).toBe('2026-04-05');
    expect(normalizeDateKey('2026-4-9T12:30:00Z')).toBe('2026-04-09');
    expect(normalizeDateKey('  2026/12/01  ')).toBe('2026-12-01');
    expect(normalizeDateKey('')).toBe('');
    expect(normalizeDateKey(undefined)).toBe('');
  });

  it('adds/subtracts calendar days safely across leap years and DST dates', () => {
    expect(addDaysLocal('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDaysLocal('2024-02-28', 2)).toBe('2024-03-01');
    expect(addDaysLocal('2026-03-07', 2)).toBe('2026-03-09'); // US spring-forward DST weekend
    expect(addDaysLocal('2026-11-01', 1)).toBe('2026-11-02'); // US fall-back DST day
    expect(addDaysLocal('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDaysLocal('2026/4/5', 10)).toBe('2026-04-15');
  });

  it('computes weekdays deterministically via UTC', () => {
    expect(getDayOfWeek('2026-12-01', 'zh')).toBe('週二');
    expect(getDayOfWeek('2026-12-01', 'en')).toBe('Tue');
    expect(getDayOfWeek('2026/12/6', 'en')).toBe('Sun');
    expect(getDayOfWeek('invalid-date', 'en')).toBe('');
  });

  it('calculates inclusive calendar day counts cleanly', () => {
    expect(calculateCalendarDays('2026-12-01', '2026-12-07')).toBe(7);
    expect(calculateCalendarDays('2026-12-01', '2026-12-01')).toBe(1);
    expect(calculateCalendarDays('2026-12-07', '2026-12-01')).toBe(1);
    expect(calculateCalendarDays('2026-03-07', '2026-03-10')).toBe(4);
  });

  it('parses times and detects overnight windows properly', () => {
    expect(parseTimeToMinutes('09:30')).toBe(570);
    expect(parseTimeToMinutes('23:45')).toBe(1425);
    expect(parseTimeToMinutes('')).toBe(99999);
    expect(parseTimeToMinutes('25:00')).toBe(99999);

    expect(isOvernightTimeRange(22 * 60, 1 * 60 + 30)).toBe(true);
    expect(isOvernightTimeRange(9 * 60, 11 * 60)).toBe(false);
  });
});
