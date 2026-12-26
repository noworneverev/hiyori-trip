import { describe, it, expect } from 'vitest';
import { buildTripIcs, buildTripGpx } from '../tripExporters';
import { Trip } from '../../types/itinerary';

const sampleTrip: Trip = {
  id: 'trip-okayama-1',
  title: '岡山, 廣島之旅',
  destination: '日本 岡山',
  startDate: '2026-12-01',
  endDate: '2026-12-02',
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
          id: 'i1',
          title: '岡山城 & 後樂園',
          category: 'spot',
          startTime: '09:30',
          endTime: '12:00',
          locationName: 'Okayama Castle',
          address: 'Marunouchi, Kita Ward',
          lat: 34.6653,
          lng: 133.936,
          bookingCode: 'OKJ-777',
          notes: '記得領百名城章\n買共通券',
          completed: false,
        },
        {
          id: 'i2',
          title: '深夜拉麵',
          category: 'food',
          startTime: '23:00',
          endTime: '01:00',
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
};

describe('tripExporters (.ics & .gpx)', () => {
  it('builds RFC 5545 compliant ICS with TZID, overnight end date, escaped text, and GEO', () => {
    const ics = buildTripIcs(sampleTrip, Date.UTC(2026, 11, 1, 0, 0, 0));
    expect(ics).toContain('BEGIN:VCALENDAR\r\n');
    expect(ics).toContain('X-WR-TIMEZONE:Asia/Tokyo\r\n');
    expect(ics).toContain('DTSTART;TZID=Asia/Tokyo:20261201T093000\r\n');
    expect(ics).toContain('DTEND;TZID=Asia/Tokyo:20261201T120000\r\n');
    expect(ics).toContain('GEO:34.6653;133.936\r\n');
    expect(ics).toContain('Booking Code: OKJ-777\\n記得領百名城章\\n買共通券');
    // Overnight event spans to 2026-12-02 01:00
    expect(ics).toContain('DTSTART;TZID=Asia/Tokyo:20261201T230000\r\n');
    expect(ics).toContain('DTEND;TZID=Asia/Tokyo:20261202T010000\r\n');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('builds valid GPX 1.1 XML with escaped waypoints and daily track segments', () => {
    const gpx = buildTripGpx(sampleTrip);
    expect(gpx).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(gpx).toContain('<wpt lat="34.6653" lon="133.936">');
    expect(gpx).toContain('<name>D1 岡山城 &amp; 後樂園</name>');
    expect(gpx).toContain('<trk>');
    expect(gpx).toContain('<trkpt lat="34.6653" lon="133.936">');
    expect(gpx).toContain('</gpx>');
  });
});
