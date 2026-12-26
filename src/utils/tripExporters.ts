import { Trip } from '../types/itinerary';
import { addDaysLocal, isOvernightTimeRange, normalizeDateKey, parseTimeToMinutes } from './date';
import { isValidCoordinate } from './geo';
import { resolveDestinationTimezone } from './timezone';

function triggerDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
}

function escapeIcsText(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r\n/g, '\\n')
    .replace(/\r/g, '\\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function formatIcsLocalDateTime(dateKey: string, minutesFromMidnight: number): string {
  const cleanDate = dateKey.replace(/-/g, '');
  const clamped = ((minutesFromMidnight % 1440) + 1440) % 1440;
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${cleanDate}T${hh}${mm}00`;
}

function formatIcsUtcStamp(ts = Date.now()): string {
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/**
 * Pure RFC 5545 `.ics` Calendar Builder (zero external dependencies).
 * Emits timed VEVENTs with destination TZID (handling overnight events cleanly) and
 * all-day VEVENTs for unscheduled items.
 */
export function buildTripIcs(trip: Trip, nowTs = Date.now()): string {
  const tzInfo = resolveDestinationTimezone(trip.destination);
  const tzid = tzInfo.tz || 'UTC';
  const dtStamp = formatIcsUtcStamp(nowTs);
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Hiyori Trip//Itinerary Calendar//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(trip.title || 'Hiyori Trip')}`,
    `X-WR-TIMEZONE:${tzid}`,
  ];

  (trip.days || []).forEach((day) => {
    const dayDate = normalizeDateKey(day.date);
    if (!dayDate) return;

    (day.items || []).forEach((item, idx) => {
      const startMin = parseTimeToMinutes(item.startTime);
      const rawEndMin = parseTimeToMinutes(item.endTime);
      const uid = `${(trip.id || 'trip').replace(/[^a-zA-Z0-9_-]/g, '')}-d${day.dayNumber}-${(item.id || String(idx)).replace(/[^a-zA-Z0-9_-]/g, '')}@hiyori.app`;

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${uid}`);
      lines.push(`DTSTAMP:${dtStamp}`);

      if (startMin !== 99999) {
        const startDt = formatIcsLocalDateTime(dayDate, startMin);
        let endDate = dayDate;
        let endMin = startMin + 60;
        if (rawEndMin !== 99999) {
          if (isOvernightTimeRange(startMin, rawEndMin)) {
            endDate = addDaysLocal(dayDate, 1);
            endMin = rawEndMin;
          } else if (rawEndMin > startMin) {
            endMin = rawEndMin;
          }
        } else if (endMin >= 1440) {
          endDate = addDaysLocal(dayDate, 1);
          endMin = endMin % 1440;
        }
        const endDt = formatIcsLocalDateTime(endDate, endMin);
        lines.push(`DTSTART;TZID=${tzid}:${startDt}`);
        lines.push(`DTEND;TZID=${tzid}:${endDt}`);
      } else {
        const nextDay = addDaysLocal(dayDate, 1);
        lines.push(`DTSTART;VALUE=DATE:${dayDate.replace(/-/g, '')}`);
        lines.push(`DTEND;VALUE=DATE:${nextDay.replace(/-/g, '')}`);
      }

      lines.push(`SUMMARY:${escapeIcsText(`[D${day.dayNumber}] ${item.title}`)}`);

      const locParts = [item.locationName, item.address].filter(Boolean);
      if (locParts.length > 0) {
        lines.push(`LOCATION:${escapeIcsText(locParts.join(', '))}`);
      }

      const descParts: string[] = [];
      if (item.bookingCode) descParts.push(`Booking Code: ${item.bookingCode}`);
      if (item.transportNote) descParts.push(`Transit: ${item.transportNote}`);
      if (item.notes) descParts.push(item.notes);
      if (isValidCoordinate(item.lat, item.lng)) {
        descParts.push(`Maps: https://www.google.com/maps/search/?api=1&query=${item.lat},${item.lng}`);
        lines.push(`GEO:${item.lat};${item.lng}`);
      }
      if (descParts.length > 0) {
        lines.push(`DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`);
      }

      lines.push('END:VEVENT');
    });
  });

  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

function escapeXml(raw?: string): string {
  if (!raw) return '';
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Pure GPX 1.1 XML Builder (zero external dependencies).
 * Exports all geocoded spots as <wpt> waypoints and per-day ordered <trk> route tracks.
 */
export function buildTripGpx(trip: Trip): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Hiyori Trip" xmlns="http://www.topografix.com/GPX/1/1">',
    '  <metadata>',
    `    <name>${escapeXml(trip.title || 'Hiyori Trip')}</name>`,
    `    <desc>${escapeXml(`${trip.destination || ''} (${trip.startDate || ''} ~ ${trip.endDate || ''})`.trim())}</desc>`,
    '  </metadata>',
  ];

  // 1) Waypoints across scheduled days & wishlist
  (trip.days || []).forEach((day) => {
    (day.items || []).forEach((item) => {
      if (!isValidCoordinate(item.lat, item.lng)) return;
      const descParts = [
        day.date ? `Day ${day.dayNumber} (${day.date})` : `Day ${day.dayNumber}`,
        item.startTime ? `${item.startTime}${item.endTime ? `-${item.endTime}` : ''}` : '',
        item.address || item.locationName || '',
        item.notes || '',
      ].filter(Boolean);
      lines.push(`  <wpt lat="${item.lat}" lon="${item.lng}">`);
      lines.push(`    <name>${escapeXml(`D${day.dayNumber} ${item.title}`)}</name>`);
      if (descParts.length > 0) {
        lines.push(`    <desc>${escapeXml(descParts.join(' · '))}</desc>`);
      }
      if (item.category) {
        lines.push(`    <type>${escapeXml(item.category)}</type>`);
      }
      lines.push('  </wpt>');
    });
  });

  (trip.wishlist || []).forEach((item) => {
    if (!isValidCoordinate(item.lat, item.lng)) return;
    lines.push(`  <wpt lat="${item.lat}" lon="${item.lng}">`);
    lines.push(`    <name>${escapeXml(`[Wishlist] ${item.title}`)}</name>`);
    if (item.notes) {
      lines.push(`    <desc>${escapeXml(item.notes)}</desc>`);
    }
    lines.push('    <type>wishlist</type>');
    lines.push('  </wpt>');
  });

  // 2) Daily tracks
  (trip.days || []).forEach((day) => {
    const geoItems = (day.items || []).filter((it) => isValidCoordinate(it.lat, it.lng));
    if (geoItems.length === 0) return;
    const trackName = day.theme
      ? `Day ${day.dayNumber} - ${day.theme}`
      : `Day ${day.dayNumber}${day.date ? ` (${day.date})` : ''}`;
    lines.push('  <trk>');
    lines.push(`    <name>${escapeXml(trackName)}</name>`);
    lines.push('    <trkseg>');
    geoItems.forEach((it) => {
      lines.push(`      <trkpt lat="${it.lat}" lon="${it.lng}">`);
      lines.push(`        <name>${escapeXml(it.title)}</name>`);
      lines.push('      </trkpt>');
    });
    lines.push('    </trkseg>');
    lines.push('  </trk>');
  });

  lines.push('</gpx>');
  return `${lines.join('\n')}\n`;
}

export function exportTripToICS(trip: Trip): void {
  const ics = buildTripIcs(trip);
  const safeTitle = (trip.title || 'trip').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
  triggerDownload(ics, `${safeTitle}_行事曆.ics`, 'text/calendar;charset=utf-8');
}

export function exportTripToGPX(trip: Trip): void {
  const gpx = buildTripGpx(trip);
  const safeTitle = (trip.title || 'trip').replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
  triggerDownload(gpx, `${safeTitle}_路線軌跡.gpx`, 'application/gpx+xml;charset=utf-8');
}
