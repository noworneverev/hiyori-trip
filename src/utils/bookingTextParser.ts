import { BookingCategory } from '../types/itinerary';

export interface ParsedBookingText {
  category?: BookingCategory;
  title?: string;
  bookingCode?: string;
  secondaryCode?: string;
  provider?: string;
  startDate?: string;
  endDate?: string;
  timeLabel?: string;
  location?: string;
  url?: string;
  matchedFields: number;
}

const KNOWN_PROVIDERS: Array<{ pattern: RegExp; label: string; category?: BookingCategory }> = [
  { pattern: /\bAgoda\b/i, label: 'Agoda', category: 'hotel' },
  { pattern: /\bBooking\.com\b/i, label: 'Booking.com', category: 'hotel' },
  { pattern: /\bRakuten\s*Travel|楽天トラベル/i, label: '樂天旅遊', category: 'hotel' },
  { pattern: /\bJalan|じゃらん/i, label: 'Jalan', category: 'hotel' },
  { pattern: /\bExpedia\b/i, label: 'Expedia', category: 'hotel' },
  { pattern: /\bTrip\.com\b/i, label: 'Trip.com' },
  { pattern: /\bAirbnb\b/i, label: 'Airbnb', category: 'hotel' },
  { pattern: /\bEVA\s*Air|長榮航空/i, label: '長榮航空', category: 'flight' },
  { pattern: /\bChina\s*Airlines|中華航空|華航/i, label: '中華航空', category: 'flight' },
  { pattern: /\bStarlux|星宇航空/i, label: '星宇航空', category: 'flight' },
  { pattern: /\bTigerair|台灣虎航|虎航/i, label: '台灣虎航', category: 'flight' },
  { pattern: /\bANA\b|全日空/i, label: 'ANA 全日空', category: 'flight' },
  { pattern: /\bJAL\b|日本航空/i, label: 'JAL 日本航空', category: 'flight' },
  { pattern: /\bPeach|樂桃/i, label: '樂桃航空', category: 'flight' },
  { pattern: /\bJR\s*West|JR西日本|e5489/i, label: 'JR 西日本', category: 'rail' },
  { pattern: /\bSmartEX|JR東海|新幹線/i, label: 'JR 新幹線', category: 'rail' },
  { pattern: /\bKlook\b/i, label: 'Klook', category: 'ticket' },
  { pattern: /\bKKday\b/i, label: 'KKday', category: 'ticket' },
  { pattern: /\basoview!?\b|アソビュー/i, label: 'asoview!', category: 'ticket' },
  { pattern: /\beSIM|Airalo|DJB|KKday\s*eSIM|Wi-?Fi/i, label: '網卡 / eSIM', category: 'connectivity' },
];

const MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function extractDates(text: string): string[] {
  const found: string[] = [];
  const pushUnique = (y: number, m: number, d: number) => {
    if (y < 2020 || y > 2035 || m < 1 || m > 12 || d < 1 || d > 31) return;
    const iso = `${y}-${pad2(m)}-${pad2(d)}`;
    if (!found.includes(iso)) found.push(iso);
  };

  // 1. ISO / slash / Japanese kanji: 2026-12-01, 2026/12/1, 2026年12月1日
  const numericRe = /(20\d{2})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})日?/g;
  let m: RegExpExecArray | null;
  while ((m = numericRe.exec(text)) !== null) {
    pushUnique(Number(m[1]), Number(m[2]), Number(m[3]));
  }

  // 2. English: Dec 1, 2026 or 01 Dec 2026
  const enRe1 = /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(20\d{2})\b/gi;
  while ((m = enRe1.exec(text)) !== null) {
    const mon = MONTH_MAP[m[1].toLowerCase()];
    if (mon) pushUnique(Number(m[3]), mon, Number(m[2]));
  }

  const enRe2 = /\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?),?\s+(20\d{2})\b/gi;
  while ((m = enRe2.exec(text)) !== null) {
    const mon = MONTH_MAP[m[2].toLowerCase()];
    if (mon) pushUnique(Number(m[3]), mon, Number(m[1]));
  }

  return found.sort();
}

/**
 * TripIt-style offline parser for pasted airline, hotel, rail, or ticket confirmation emails/SMS.
 */
export function parseBookingConfirmationText(rawText: string): ParsedBookingText {
  const text = (rawText || '').trim();
  if (!text) return { matchedFields: 0 };

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let category: BookingCategory | undefined;
  let provider: string | undefined;

  for (const p of KNOWN_PROVIDERS) {
    if (p.pattern.test(text)) {
      provider = p.label;
      if (p.category) category = p.category;
      break;
    }
  }

  // Infer category from keywords if provider didn't lock one
  if (!category) {
    if (/航班|登機|起飛|降落|航廈|機票|PNR|\b(?:BR|CI|JX|IT|NH|JL|MM|GK)\s?\d{2,4}\b/i.test(text)) {
      category = 'flight';
    } else if (/飯店|酒店|旅館|住宿|入住|退房|Check-?in|Check-?out|Hotel|Ryokan|ホテル/i.test(text)) {
      category = 'hotel';
    } else if (/新幹線|JR|特急|車票|乘車券|指定席|發車|Shinkansen|Pass/i.test(text)) {
      category = 'rail';
    } else if (/eSIM|SIM\s*卡|漫遊|行動網卡|Wi-?Fi|ICCID|SM-DP/i.test(text)) {
      category = 'connectivity';
    } else if (/門票|入場券|票券|預約確認|預約體驗|Voucher|Ticket|QR/i.test(text)) {
      category = 'ticket';
    }
  }

  // Extract confirmation / booking code
  let bookingCode: string | undefined;
  const codePatterns = [
    /(?:預訂編號|訂位代號|確認碼|預約編號|訂單編號|予約番号|確認番号|Booking\s*(?:ID|No\.?|Number|Ref(?:erence)?)|Confirmation\s*(?:Code|Number|No\.?|#)|PNR|Reservation\s*(?:ID|Code|Number)|Order\s*(?:ID|No\.?|#))\s*[:：#]?\s*([A-Z0-9][A-Z0-9-]{3,24})/i,
    /\b(?:PNR|REF|CONF)\s*[:：#]?\s*([A-Z0-9]{5,12})\b/i,
  ];
  for (const re of codePatterns) {
    const m = text.match(re);
    if (m && m[1]) {
      bookingCode = m[1].trim().toUpperCase();
      break;
    }
  }

  // Extract secondary code (PIN / password / seat / gate / ticket no)
  let secondaryCode: string | undefined;
  const secPatterns = [
    /(?:PIN(?:\s*碼)?|密碼|驗證碼|取票碼|座位|Seat|Terminal|航廈)\s*[:：#]?\s*([A-Z0-9-]{2,18})/i,
  ];
  for (const re of secPatterns) {
    const m = text.match(re);
    if (m && m[1] && m[1].toUpperCase() !== bookingCode) {
      secondaryCode = m[1].trim();
      break;
    }
  }

  // Extract URL
  const urlMatch = text.match(/https?:\/\/[^\s<>()]+/i);
  const url = urlMatch ? urlMatch[0].replace(/[),.;]+$/, '') : undefined;

  // Extract dates
  const dates = extractDates(text);
  const startDate = dates[0];
  const endDate = dates.length >= 2 ? dates[dates.length - 1] : undefined;

  // Extract time label (e.g. "14:35" or "15:00 – 10:00")
  const timeMatches = Array.from(text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)).map(
    (m) => `${pad2(Number(m[1]))}:${m[2]}`
  );
  const uniqueTimes = Array.from(new Set(timeMatches));
  const timeLabel =
    uniqueTimes.length >= 2
      ? `${uniqueTimes[0]}–${uniqueTimes[1]}`
      : uniqueTimes[0];

  // Extract location / address
  let location: string | undefined;
  const locMatch = text.match(/(?:地址|地點|飯店地址|住宿地址|集合地點|Address|Location|住所)\s*[:：]\s*([^\n]{3,100})/i);
  if (locMatch && locMatch[1]) {
    location = locMatch[1].trim();
  }

  // Extract title (flight number + route, hotel/property name, or cleanest headline line)
  let title: string | undefined;
  const labeledTitleMatch = text.match(
    /(?:飯店名稱|住宿名稱|酒店名稱|飯店|旅館|活動名稱|商品名稱|行程名稱|Hotel|Property|Flight|航班)\s*[:：]\s*([^\n]{2,80})/i
  );
  if (labeledTitleMatch && labeledTitleMatch[1]) {
    title = labeledTitleMatch[1].trim();
  }

  if (!title && category === 'flight') {
    const flightMatch = text.match(/\b((?:BR|CI|JX|IT|NH|JL|MM|GK|CX|TR|SQ|JL)\s?\d{2,4})\b/i);
    const routeMatch = text.match(/\b([A-Z]{3})\s*(?:→|->|to|-|–)\s*([A-Z]{3})\b/);
    if (flightMatch && routeMatch) {
      title = `${provider ? `${provider} ` : ''}${flightMatch[1].replace(/\s+/, '')} ${routeMatch[1]}→${routeMatch[2]}`;
    } else if (flightMatch) {
      title = `${provider ? `${provider} ` : ''}${flightMatch[1].replace(/\s+/, '')}`;
    }
  }

  if (!title) {
    const candidate = lines.find(
      (l) =>
        l.length >= 3 &&
        l.length <= 72 &&
        !/^https?:\/\//i.test(l) &&
        !/^(您好|親愛的|Dear|Hi|Hello|感謝|謝謝|Thank|以下為|此信為系統)/i.test(l) &&
        !/(?:預訂編號|確認碼|予約番号|PIN|Booking ID|Confirmation)/i.test(l)
    );
    if (candidate) {
      title = candidate.replace(/^【[^】]+】\s*/, '').trim();
    }
  }

  const matchedFields = [
    category,
    title,
    bookingCode,
    secondaryCode,
    provider,
    startDate,
    endDate,
    timeLabel,
    location,
    url,
  ].filter(Boolean).length;

  return {
    category,
    title,
    bookingCode,
    secondaryCode,
    provider,
    startDate,
    endDate,
    timeLabel,
    location,
    url,
    matchedFields,
  };
}
