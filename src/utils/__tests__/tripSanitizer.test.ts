import { describe, it, expect } from 'vitest';
import { clampDayNumber, normalizeImportedTrip } from '../tripSanitizer';

describe('tripSanitizer', () => {
  it('clamps day numbers safely against XSS payloads and extremes', () => {
    expect(clampDayNumber('1<img src=x onerror=alert(1)>', 2)).toBe(2);
    expect(clampDayNumber(0, 1)).toBe(1);
    expect(clampDayNumber(999, 1)).toBe(60);
    expect(clampDayNumber('3', 1)).toBe(3);
  });

  it('deep-sanitizes dirty imported trip payloads and strips unsafe URLs & collab fields', () => {
    const dirty = {
      title: '  測試旅程  ',
      destination: '東京',
      startDate: '2026/4/5',
      endDate: '2026/4/7',
      budgetTotal: 'not-a-number',
      googlePhotosAlbumUrl: 'javascript:alert(1)',
      ownerId: 'attacker-uid',
      collabId: 'leaked-collab',
      isCollaborative: true,
      editorEmails: ['evil@example.com'],
      days: [
        {
          id: 'dup-day',
          dayNumber: '1<script>alert(1)</script>',
          date: '2026/4/5',
          items: [
            {
              id: 'dup-item',
              title: '淺草寺',
              category: 'invalid-cat',
              startTime: '09:00',
              googlePhotosUrl: 'javascript:alert(1)',
              memoryPhotos: ['javascript:alert(2)', 'https://example.com/photo.jpg'],
            },
            {
              id: 'dup-item',
              title: '晴空塔',
              category: 'spot',
              startTime: '11:00',
            },
          ],
        },
        {
          id: 'dup-day',
          dayNumber: 999,
          items: null,
        },
      ],
      expenses: [
        { title: '拉麵', amount: '1200', currency: 'jpy', date: '2026/4/5' },
        { title: '壞資料', amount: 'NaN' },
      ],
      bookings: [
        {
          title: '飯店預約',
          bookingCode: 'ABC123',
          url: 'javascript:evil()',
          voucherImages: ['javascript:bad', 'data:image/jpeg;base64,AAAA'],
        },
      ],
      memories: [
        {
          imageUrl: 'javascript:alert(3)',
          googlePhotosUrl: 'javascript:alert(4)',
          caption: '',
        },
        {
          imageUrl: 'https://res.cloudinary.com/demo/image/upload/v1/ok.jpg',
          caption: '晴空塔夕陽',
        },
        {
          imageUrl: 'data:image/jpeg;base64,BBBB',
          caption: '岡山城百名城章',
          kind: 'stamp',
          stampCategory: 'castle',
          stampBlend: 'ink',
        },
        {
          imageUrl: 'data:image/jpeg;base64,CCCC',
          caption: '無效類型',
          kind: 'malicious',
          stampCategory: 'evil',
          stampBlend: 'hack',
        },
      ],
    };

    const clean = normalizeImportedTrip(dirty, 0);
    expect(clean.title).toBe('測試旅程');
    expect(clean.startDate).toBe('2026-04-05');
    expect(clean.endDate).toBe('2026-04-07');
    expect(clean.budgetTotal).toBe(50000);
    expect(clean.googlePhotosAlbumUrl).toBeUndefined();
    expect(clean.ownerId).toBeUndefined();
    expect(clean.collabId).toBeUndefined();
    expect(clean.isCollaborative).toBe(false);
    expect(clean.editorEmails).toBeUndefined();

    expect(clean.days).toHaveLength(2);
    expect(clean.days[0].dayNumber).toBe(1);
    expect(clean.days[1].dayNumber).toBe(60);
    expect(clean.days[0].id).not.toBe(clean.days[1].id);
    expect(clean.days[0].items[0].category).toBe('spot');
    expect(clean.days[0].items[0].googlePhotosUrl).toBeUndefined();
    expect(clean.days[0].items[0].memoryPhotos).toEqual(['https://example.com/photo.jpg']);
    expect(clean.days[0].items[0].id).not.toBe(clean.days[0].items[1].id);
    expect(clean.days[1].items).toEqual([]);

    expect(clean.expenses).toHaveLength(1);
    expect(clean.expenses[0].amount).toBe(1200);
    expect(clean.expenses[0].currency).toBe('JPY');

    expect(clean.bookings?.[0].url).toBeUndefined();
    expect(clean.bookings?.[0].voucherImages).toEqual(['data:image/jpeg;base64,AAAA']);

    expect(clean.memories).toHaveLength(3);
    expect(clean.memories?.[0].caption).toBe('晴空塔夕陽');
    expect(clean.memories?.[1].kind).toBe('stamp');
    expect(clean.memories?.[1].stampCategory).toBe('castle');
    expect(clean.memories?.[1].stampBlend).toBe('ink');
    expect(clean.memories?.[2].kind).toBeUndefined();
    expect(clean.memories?.[2].stampCategory).toBeUndefined();
    expect(clean.memories?.[2].stampBlend).toBeUndefined();
  });
});
