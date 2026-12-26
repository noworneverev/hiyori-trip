/**
 * Application Version and Release Metadata
 * Displayed across the App Menu, Settings, and Update Engine
 */
export const APP_VERSION = 'v2.3.2';
export const BUILD_DATE = '2026.12.26';
export const BUILD_ID = `build-${BUILD_DATE.replace(/\./g, '')}-v232`;

export const RELEASE_HIGHLIGHTS = [
  '離線啟動與 PWA 更新強化：移除啟動時多餘 PDF 套件預載、優化地圖圖磚快取空間並修正更新通知競態',
  '隱私與安全防護：訂位憑證與收據不再外傳公開圖床、過濾不安全下載網址與跨站 Referer 洩漏、修復地圖與匯入資料消毒',
  '隨行模式與跨時區穩定性：訂位 QR 憑證改用標準彈窗並保持螢幕常亮、修正跨夜時段判讀與 DST 日期計算',
  '建立 Vitest 核心單元測試與 CI 型別／測試閘門，涵蓋日期、連結安全、多日分攤、EXIF 比對、護照與行程匯入消毒',
];
