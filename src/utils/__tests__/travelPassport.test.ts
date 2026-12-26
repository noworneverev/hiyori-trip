import { describe, it, expect } from 'vitest';
import {
  buildPassportMrz,
  createDefaultPassportState,
  formatStampDateEnglish,
  inferStampGeo,
  resolveAllPassportStamps,
} from '../travelPassport';
import { Trip } from '../../types/itinerary';

const baseTrip = (overrides: Partial<Trip> = {}): Trip => ({
  id: 't1',
  title: '岡山・廣島山陽之旅',
  destination: '日本 岡山',
  startDate: '2025-11-01',
  endDate: '2025-11-05',
  currency: 'JPY',
  budgetTotal: 50000,
  days: [{ id: 'd1', dayNumber: 1, date: '2025-11-01', theme: '岡山城', items: [] }],
  todos: [],
  packingList: [],
  expenses: [],
  emergencyContacts: [],
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

describe('travelPassport utilities', () => {
  it('infers region codes and country labels for known destinations', () => {
    expect(inferStampGeo('日本 岡山', '山陽旅行')).toMatchObject({
      regionCode: 'OKJ',
      countryLabel: 'JAPAN',
    });
    expect(inferStampGeo('東京・鎌倉', '')).toMatchObject({
      regionCode: 'TYO',
      countryLabel: 'JAPAN',
    });
    expect(inferStampGeo('首爾', '')).toMatchObject({
      regionCode: 'SEL',
      countryLabel: 'KOREA',
    });
  });

  it('formats stamp dates in passport English style', () => {
    expect(formatStampDateEnglish('2026-12-01')).toBe('01 DEC 2026');
    expect(formatStampDateEnglish('2026/4/5')).toBe('05 APR 2026');
    expect(formatStampDateEnglish('')).toBe('HIYORI');
  });

  it('generates exact 44-character two-line ICAO MRZ', () => {
    const [line1, line2] = buildPassportMrz({
      nationalityCode: 'TWN',
      holderName: 'Yan-Ying',
      passportNo: 'HY2612345',
      issueYear: '2026',
      stampedCount: 7,
    });
    expect(line1).toHaveLength(44);
    expect(line2).toHaveLength(44);
    expect(line1.startsWith('P<TWNYAN<YING')).toBe(true);
    expect(line2.startsWith('HY26123454TWN260101X361231HIYORI')).toBe(true);
    expect(line2.endsWith('07')).toBe(true);
  });

  it('resolves auto-stamped past trips, manual overrides, and explicit unstamps chronologically', () => {
    const state = createDefaultPassportState();
    state.unstampedTripIds['past-unstamped'] = true;
    state.manualStamps.push({
      id: 'manual-1',
      destination: '京都',
      countryLabel: 'JAPAN',
      regionCode: 'KYO',
      date: '2024-04-01',
      days: 4,
      shape: 'circle',
      ink: 'vermilion',
      stampedAt: 100,
    });

    const trips = [
      baseTrip({ id: 'past-1', startDate: '2025-01-10', endDate: '2025-01-15' }),
      baseTrip({ id: 'past-unstamped', startDate: '2025-02-01', endDate: '2025-02-03' }),
      baseTrip({ id: 'future-1', startDate: '2099-05-01', endDate: '2099-05-05' }),
    ];

    const resolved = resolveAllPassportStamps(trips, state);
    expect(resolved.map((s) => s.id)).toEqual([
      'manual-1',
      'trip-past-1',
      'trip-past-unstamped',
      'trip-future-1',
    ]);
    expect(resolved[0].isStamped).toBe(true);
    expect(resolved[1].isStamped).toBe(true);
    expect(resolved[2].isStamped).toBe(false);
    expect(resolved[3].isStamped).toBe(false);
  });
});
