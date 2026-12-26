import { describe, it, expect } from 'vitest';
import {
  ALL_JAPAN_200_CASTLES,
  collectPhysicalStamps,
  computeJapanCollection,
  inferStampCategoryFromText,
  JAPAN_47_PREFECTURES,
  JAPAN_100_CASTLES,
  JAPAN_ZOKU_100_CASTLES,
  matchCastleFromText,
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

describe('japanCollector (47 prefectures, 100 & Continued 100 famous castles, physical stamps)', () => {
  it('contains all 47 prefectures, 100 Famous Castles (#1-100), and 100 Continued Castles (#101-200)', () => {
    expect(JAPAN_47_PREFECTURES).toHaveLength(47);
    expect(JAPAN_100_CASTLES).toHaveLength(100);
    expect(JAPAN_ZOKU_100_CASTLES).toHaveLength(100);
    expect(ALL_JAPAN_200_CASTLES).toHaveLength(200);
    const allNos = ALL_JAPAN_200_CASTLES.map((c) => c.no);
    expect(new Set(allNos).size).toBe(200);
    expect(allNos[0]).toBe(1);
    expect(allNos[99]).toBe(100);
    expect(allNos[100]).toBe(101);
    expect(allNos[199]).toBe(200);
  });

  it('auto-lights visited prefectures and castles without substring false-positives', () => {
    const trip = mockTrip({
      days: [
        {
          id: 'd1',
          dayNumber: 1,
          date: '2026-12-01',
          theme: '岡山與北陸城郭',
          items: [
            { id: 's1', title: '備中松山城', category: 'spot', startTime: '09:00', completed: true },
            { id: 's2', title: '岡山城', category: 'spot', startTime: '11:00', completed: true },
            { id: 's3', title: '備中高松城', category: 'spot', startTime: '14:00', completed: true },
            { id: 's4', title: '高岡城', category: 'spot', startTime: '15:00', completed: true },
            { id: 's5', title: '彥根城', category: 'spot', startTime: '16:00', completed: true },
            { id: 's6', title: '唐津城', category: 'spot', startTime: '17:00', completed: true },
            { id: 's7', title: '島原城', category: 'spot', startTime: '18:00', completed: true },
            { id: 's8', title: '美濃金山城', category: 'spot', startTime: '19:00', completed: true },
            { id: 's9', title: '本佐倉城', category: 'spot', startTime: '20:00', completed: true },
          ],
        },
      ],
    });

    const res = computeJapanCollection([trip]);
    expect(res.visitedPrefCodes.has(33)).toBe(true); // Okayama
    expect(res.visitedPrefCodes.has(38)).toBe(false); // Ehime must NOT be lit by 備中松山城
    expect(res.visitedPrefCodes.has(37)).toBe(false); // Kagawa must NOT be lit by 備中高松城

    const top100Nos = res.visitedCastles.map((c) => c.no);
    const zokuNos = res.visitedZokuCastles.map((c) => c.no);

    expect(top100Nos).toEqual([33, 50, 68, 70, 91]); // 高岡城, 彥根城, 備中松山城, 岡山城, 島原城
    expect(top100Nos).not.toContain(5);  // 根城 must NOT match 彥根城
    expect(top100Nos).not.toContain(17); // 金山城 must NOT match 美濃金山城
    expect(top100Nos).not.toContain(20); // 佐倉城 must NOT match 本佐倉城
    expect(top100Nos).not.toContain(77); // 高松城 must NOT match 備中高松城
    expect(top100Nos).not.toContain(81); // 松山城 must NOT match 備中松山城
    expect(top100Nos).not.toContain(95); // 岡城 must NOT match 高岡城

    expect(zokuNos).toEqual([121, 143, 171, 185]); // 本佐倉城, 美濃金山城, 備中高松城, 唐津城
    expect(zokuNos).not.toContain(152); // 津城 must NOT match 唐津城
    expect(zokuNos).not.toContain(188); // 原城 must NOT match 島原城
  });

  it('collects physical commemorative stamps and links castle stamps to both 100 and Zoku 100 ledgers', () => {
    const trip = mockTrip({
      memories: [
        {
          id: 'm-photo',
          imageUrl: 'data:image/jpeg;base64,AAA',
          location: '倉敷美觀地區',
          createdAt: 100,
        },
        {
          id: 'm-station',
          imageUrl: 'data:image/jpeg;base64,BBB',
          kind: 'stamp',
          stampCategory: 'station',
          stampBlend: 'ink',
          location: 'JR 岡山駅 紀念章',
          date: '2026-12-01',
          createdAt: 200,
        },
        {
          id: 'm-castle-100',
          imageUrl: 'data:image/jpeg;base64,CCC',
          kind: 'stamp',
          stampCategory: 'castle',
          stampBlend: 'ink',
          location: '岡山城 天守閣',
          date: '2026-12-01',
          createdAt: 300,
        },
        {
          id: 'm-castle-zoku',
          imageUrl: 'data:image/jpeg;base64,DDD',
          kind: 'stamp',
          stampCategory: 'castle',
          stampBlend: 'ink',
          location: '備中高松城 水攻跡',
          date: '2026-12-02',
          createdAt: 400,
        },
      ],
    });

    const stamps = collectPhysicalStamps([trip]);
    expect(stamps).toHaveLength(3); // excludes regular photo
    expect(stamps[0].matchedCastle?.no).toBe(171); // newest date first (2026-12-02)

    const collection = computeJapanCollection([trip]);
    expect(collection.castleStampMap.get(70)?.memory.id).toBe('m-castle-100');
    expect(collection.castleStampMap.get(171)?.memory.id).toBe('m-castle-zoku');
    expect(collection.visitedZokuCastles.some((c) => c.no === 171)).toBe(true);

    expect(matchCastleFromText('備中高松城 續百名城')?.no).toBe(171);
    expect(inferStampCategoryFromText('吉備津神社 御朱印')).toBe('shrine');
    expect(inferStampCategoryFromText('JR 倉敷駅')).toBe('station');
    expect(inferStampCategoryFromText('三原城跡')).toBe('castle');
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
