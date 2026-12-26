import { describe, it, expect } from 'vitest';
import { mergeTrips as mergeSingleTrip } from '../firebase';
import { mergeTrips as reconcileTripLists } from '../syncManager';
import { Trip } from '../../types/itinerary';

const makeTrip = (overrides: Partial<Trip> = {}): Trip => ({
  id: 'trip-1',
  ownerId: 'user-a',
  title: '岡山之旅',
  destination: '岡山',
  startDate: '2026-12-01',
  endDate: '2026-12-02',
  currency: 'JPY',
  budgetTotal: 50000,
  days: [
    {
      id: 'd1',
      dayNumber: 1,
      date: '2026-12-01',
      theme: 'Day 1',
      items: [
        { id: 'spot-1', title: '岡山城', category: 'spot', startTime: '09:00', completed: false },
        { id: 'spot-2', title: '後樂園', category: 'spot', startTime: '11:00', completed: false },
      ],
    },
    {
      id: 'd2',
      dayNumber: 2,
      date: '2026-12-02',
      theme: 'Day 2',
      items: [
        { id: 'spot-3', title: '倉敷美觀', category: 'spot', startTime: '10:00', completed: false },
      ],
    },
  ],
  todos: [],
  packingList: [],
  expenses: [],
  bookings: [],
  emergencyContacts: [],
  createdAt: 1000,
  updatedAt: 2000,
  ...overrides,
});

describe('mergeSingleTrip (sub-item CRDT & tombstones)', () => {
  it('honors sub-item deletion tombstones and never resurrects deleted spots or expenses', () => {
    const local = makeTrip({
      updatedAt: 5000,
      days: [
        {
          id: 'd1',
          dayNumber: 1,
          date: '2026-12-01',
          theme: 'Day 1',
          items: [{ id: 'spot-1', title: '岡山城', category: 'spot', startTime: '09:00', completed: false }],
        },
        {
          id: 'd2',
          dayNumber: 2,
          date: '2026-12-02',
          theme: 'Day 2',
          items: [{ id: 'spot-3', title: '倉敷美觀', category: 'spot', startTime: '10:00', completed: false }],
        },
      ],
      deletedItemIds: { 'spot-2': 4900 },
    });
    const remote = makeTrip({ updatedAt: 4000 });

    const merged = mergeSingleTrip(local, remote);
    const allIds = merged.days.flatMap((d) => d.items.map((i) => i.id));
    expect(allIds).toEqual(['spot-1', 'spot-3']);
    expect(merged.deletedItemIds?.['spot-2']).toBe(4900);
  });

  it('prevents cross-day moves / day swaps from duplicating items on their old day', () => {
    // Local moved spot-2 from Day 1 to Day 2
    const local = makeTrip({
      updatedAt: 6000,
      days: [
        {
          id: 'd1',
          dayNumber: 1,
          date: '2026-12-01',
          theme: 'Day 1',
          items: [{ id: 'spot-1', title: '岡山城', category: 'spot', startTime: '09:00', completed: false }],
        },
        {
          id: 'd2',
          dayNumber: 2,
          date: '2026-12-02',
          theme: 'Day 2',
          items: [
            { id: 'spot-3', title: '倉敷美觀', category: 'spot', startTime: '10:00', completed: false },
            { id: 'spot-2', title: '後樂園', category: 'spot', startTime: '14:00', completed: false },
          ],
        },
      ],
    });
    const remote = makeTrip({ updatedAt: 3000 });

    const merged = mergeSingleTrip(local, remote);
    const day1Ids = merged.days[0].items.map((i) => i.id);
    const day2Ids = merged.days[1].items.map((i) => i.id);
    expect(day1Ids).toEqual(['spot-1']);
    expect(day2Ids).toEqual(['spot-3', 'spot-2']);
  });

  it('preserves per-item newer updatedAt edits across concurrent collaborators', () => {
    const local = makeTrip({
      updatedAt: 5000,
      bookings: [
        { id: 'bk-1', category: 'hotel', title: '飯店（最新修改）', bookingCode: 'NEW123', createdAt: 1000, updatedAt: 9000 },
      ],
    });
    const remote = makeTrip({
      updatedAt: 6000, // remote trip doc timestamp is newer, but bk-1 itself is older
      bookings: [
        { id: 'bk-1', category: 'hotel', title: '飯店（舊資料）', bookingCode: 'OLD123', createdAt: 1000, updatedAt: 4000 },
        { id: 'bk-2', category: 'rail', title: '新幹線', bookingCode: 'JR999', createdAt: 1500, updatedAt: 6000 },
      ],
    });

    const merged = mergeSingleTrip(local, remote);
    const bk1 = merged.bookings?.find((b) => b.id === 'bk-1');
    const bk2 = merged.bookings?.find((b) => b.id === 'bk-2');
    expect(bk1?.bookingCode).toBe('NEW123');
    expect(bk2?.bookingCode).toBe('JR999');
  });
});

describe('reconcileTripLists (conflict & tombstone detection)', () => {
  it('flags a conflict instead of silently overwriting when both local and cloud diverged after lastSyncedAt', () => {
    const local = makeTrip({
      title: '本地修改標題',
      lastSyncedAt: 10000,
      updatedAt: 15000,
    });
    const cloud = makeTrip({
      title: '雲端修改標題',
      lastSyncedAt: 10000,
      updatedAt: 20000,
    });

    const res = reconcileTripLists([local], [cloud], {}, true, 'user-a');
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0].tripId).toBe('trip-1');
    expect(res.tripsToUpload).toHaveLength(0);
  });

  it('fast-forwards local edits cleanly when cloud has not changed since lastSyncedAt', () => {
    const local = makeTrip({
      title: '本地最新標題',
      lastSyncedAt: 10000,
      updatedAt: 15000,
    });
    const cloud = makeTrip({
      title: '舊標題',
      lastSyncedAt: 10000,
      updatedAt: 9500,
    });

    const res = reconcileTripLists([local], [cloud], {}, true, 'user-a');
    expect(res.conflicts).toHaveLength(0);
    expect(res.tripsToUpload).toHaveLength(1);
    expect(res.tripsToUpload[0].title).toBe('本地最新標題');
  });

  it('respects cloud tombstones and marks locally stale deleted trips for removal', () => {
    const local = makeTrip({ id: 'deleted-trip', updatedAt: 5000 });
    const res = reconcileTripLists([local], [], { 'deleted-trip': 6000 }, true, 'user-a');
    expect(res.merged).toHaveLength(0);
    expect(res.deletedLocalTripIds).toContain('deleted-trip');
  });
});
