import { describe, it, expect } from 'vitest';
import {
  normalizeSpreadDates,
  isAmortizedExpense,
  getExpenseEffectiveDates,
  getExpenseDailyShare,
  getExpenseAmountOnDate,
  generateConsecutiveDates,
  generateDateRange,
  formatSpreadSummary,
} from '../expenseAmortization';

describe('expense amortization utilities', () => {
  it('normalizes, deduplicates, and sorts multi-day spread dates', () => {
    expect(normalizeSpreadDates(['2026-12-03', '2026-12-01', '2026/12/02', '2026-12-01'])).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    expect(normalizeSpreadDates(['2026-12-01'])).toEqual([]);
    expect(normalizeSpreadDates(['2026-12-01', '2026-12-01'])).toEqual([]);
    expect(isAmortizedExpense({ spreadDates: ['2026-12-01', '2026-12-02'] })).toBe(true);
    expect(isAmortizedExpense({ spreadDates: ['2026-12-01'] })).toBe(false);
  });

  it('splits multi-day pass/hotel amounts evenly across covered dates', () => {
    const jrPass = {
      date: '2026-12-01',
      spreadDates: ['2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07'],
    };
    expect(getExpenseEffectiveDates(jrPass)).toHaveLength(5);
    expect(getExpenseDailyShare(23000, jrPass)).toBe(4600);
    expect(getExpenseAmountOnDate(jrPass, '2026-12-05', 23000)).toBe(4600);
    expect(getExpenseAmountOnDate(jrPass, '2026-12-01', 23000)).toBe(0);
  });

  it('generates consecutive dates and date ranges safely with leap-year & cap handling', () => {
    expect(generateConsecutiveDates('2024-02-28', 3)).toEqual([
      '2024-02-28',
      '2024-02-29',
      '2024-03-01',
    ]);
    expect(generateDateRange('2026-12-01', '2026-12-03')).toEqual([
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
    ]);
    expect(generateDateRange('2026-01-01', '2026-12-31')).toHaveLength(60);
    expect(generateDateRange('2026-12-05', '2026-12-01')).toEqual([]);
  });

  it('formats full-trip spread summary accurately', () => {
    const tripDays = [
      { dayNumber: 1, date: '2026-12-01' },
      { dayNumber: 2, date: '2026-12-02' },
      { dayNumber: 3, date: '2026-12-03' },
    ];
    expect(formatSpreadSummary(['2026-12-01', '2026-12-02', '2026-12-03'], tripDays)).toBe(
      '全行程 3 天'
    );
  });
});
