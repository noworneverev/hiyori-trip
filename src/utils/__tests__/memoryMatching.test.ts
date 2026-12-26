import { describe, it, expect } from 'vitest';
import { isDateInsideTrip, matchPhotoToTrip, suggestBestTripForBatch } from '../memoryMatching';
import { Trip } from '../../types/itinerary';

const createMockTrip = (overrides: Partial<Trip> = {}): Trip => ({
  id: 'trip-okayama',
  title: '岡山廣島之旅',
  destination: '岡山',
  destinationLat: 34.6618,
  destinationLng: 133.9344,
  startDate: '2026-12-01',
  endDate: '2026-12-03',
  currency: 'JPY',
  budgetTotal: 50000,
  days: [
    {
      id: 'd1',
      dayNumber: 1,
      date: '2026-12-01',
      theme: '岡山城與後樂園',
      items: [
        {
          id: 'spot-okayama-castle',
          title: '岡山城',
          category: 'spot',
          startTime: '10:00',
          lat: 34.6653,
          lng: 133.936,
          completed: false,
        },
      ],
    },
    {
      id: 'd2',
      dayNumber: 2,
      date: '2026-12-02',
      theme: '倉敷美觀地區',
      items: [
        {
          id: 'spot-kurashiki',
          title: '倉敷美觀地區',
          category: 'spot',
          startTime: '10:00',
          lat: 34.5956,
          lng: 133.7714,
          completed: false,
        },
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

describe('memoryMatching utilities', () => {
  it('matches EXIF date and nearby GPS to the exact itinerary day and spot', () => {
    const trip = createMockTrip();
    expect(isDateInsideTrip('2026/12/1', trip)).toBe(true);
    expect(isDateInsideTrip('2026-12-10', trip)).toBe(false);

    const matched = matchPhotoToTrip(
      {
        takenDate: '2026-12-01',
        hasExifDate: true,
        lat: 34.6655,
        lng: 133.9361,
        hasGps: true,
      },
      trip
    );

    expect(matched.matchedDayNumber).toBe(1);
    expect(matched.matchedSpot?.id).toBe('spot-okayama-castle');
    expect(matched.dateOutsideTrip).toBe(false);
  });

  it('flags dateOutsideTrip when photo EXIF date does not belong to the active trip', () => {
    const trip = createMockTrip();
    const res = matchPhotoToTrip({ takenDate: '2025-05-01', hasExifDate: true }, trip);
    expect(res.dateOutsideTrip).toBe(true);
    expect(res.matchedDayNumber).toBeUndefined();
  });

  it('suggests switching trips when a batch matches another trip by date', () => {
    const okayama = createMockTrip();
    const kyoto = createMockTrip({
      id: 'trip-kyoto',
      title: '京都賞櫻',
      destination: '京都',
      startDate: '2026-04-01',
      endDate: '2026-04-05',
      days: [{ id: 'kd1', dayNumber: 1, date: '2026-04-02', theme: '清水寺', items: [] }],
    });

    const suggestion = suggestBestTripForBatch(
      [
        { takenDate: '2026-04-02', hasExifDate: true },
        { takenDate: '2026-04-03', hasExifDate: true },
      ],
      okayama,
      [okayama, kyoto]
    );

    expect(suggestion?.trip.id).toBe('trip-kyoto');
    expect(suggestion?.reason).toBe('date');
  });
});
