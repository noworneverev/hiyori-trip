import { describe, it, expect } from 'vitest';
import {
  computeJapanCollection,
  JAPAN_47_PREFECTURES,
  JAPAN_100_CASTLES,
} from '../japanCollector';
import { Trip } from '../../types/itinerary';

const mockTrip = (overrides: Partial<Trip> = {}): Trip => ({
  id: 't-jp',
  title: '山陽百名城之旅',
  destination: '日本 岡山・廣島・山口',
  startDate: '2026-12-01',
  endDate: '2026-12-05',
  currency: 'JPY',
  budgetTotal: 50000,
  days: [
    {
      id: 'd1',
      dayNumber: 1,
      date: '2026-12-01',
      theme: '岡山城與備中松山城',
      items: [
        { id: 's1', title: '備中松山城', category: 'spot', startTime: '09:00', completed: true },
        { id: 's2', title: '岡山城', category: 'spot', startTime: '14:00', completed: true },
      ],
    },
    {
      id: 'd2',
      dayNumber: 2,
      date: '2026-12-02',
      theme: '錦帶橋與岩國城',
      items: [
        { id: 's3', title: '岩國城', category: 'spot', startTime: '10:00', completed: true },
      ],
    },
  ],
  todos: [],
  packingList: [],
  expenses: [],
  emergencyContacts: [],
  createdAt: 1,
  updatedAt: 1,
  ...overrides,
});

describe('japanCollector (47 prefectures & 100 famous castles)', () => {
  it('contains all 47 Japanese prefectures and all 100 official Famous Castles', () => {
    expect(JAPAN_47_PREFECTURES).toHaveLength(47);
    expect(JAPAN_100_CASTLES).toHaveLength(100);
  });

  it('auto-lights visited prefectures and castles without confusing Bitchu Matsuyama with Ehime Matsuyama', () => {
    const res = computeJapanCollection([mockTrip()]);
    expect(res.visitedPrefCodes.has(33)).toBe(true); // Okayama
    expect(res.visitedPrefCodes.has(34)).toBe(true); // Hiroshima
    expect(res.visitedPrefCodes.has(35)).toBe(true); // Yamaguchi
    expect(res.visitedPrefCodes.has(38)).toBe(false); // Ehime must NOT be falsely lit by 備中松山城

    const castleNos = res.visitedCastles.map((c) => c.no);
    expect(castleNos).toEqual([68, 70, 74]); // 備中松山城, 岡山城, 岩國城
  });

  it('lights prefectures via GPS coordinates and manual passport stamps', () => {
    const res = computeJapanCollection(
      [
        mockTrip({
          title: '北陸自由行',
          destination: 'Japan',
          days: [
            {
              id: 'd1',
              dayNumber: 1,
              date: '2026-10-01',
              theme: 'Walk',
              items: [{ id: 's1', title: 'Station', category: 'spot', startTime: '09:00', lat: 36.578, lng: 136.648, completed: false }],
            },
          ],
        }),
      ],
      [
        {
          id: 'm1',
          destination: '京都・二條城',
          countryLabel: 'JAPAN',
          regionCode: 'KYO',
          date: '2025-04-01',
          days: 4,
          shape: 'circle',
          ink: 'vermilion',
          stampedAt: 1,
        },
      ]
    );

    expect(res.visitedPrefCodes.has(17)).toBe(true); // Ishikawa (Kanazawa GPS)
    expect(res.visitedPrefCodes.has(26)).toBe(true); // Kyoto (manual stamp)
    expect(res.visitedCastles.some((c) => c.no === 53)).toBe(true); // 二條城
  });
});
