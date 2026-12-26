/**
 * Application Version and Release Metadata
 * Displayed across the App Menu, Settings, and Update Engine
 */
export const APP_VERSION = 'v2.4.1';
export const BUILD_DATE = '2026.12.26';
export const BUILD_ID = `build-${BUILD_DATE.replace(/\./g, '')}-v241`;

export const RELEASE_HIGHLIGHTS = [
  '修正 OpenStreetMap 地圖圖磚因 Referrer-Policy 被擋顯示 Access blocked 的問題，改為僅送網域來源並自動清除舊快取圖磚',
  '旅行護照全面進化：支援 Google 帳號跨裝置同步、整庫 JSON 備份還原、一鍵匯出高解析 PNG 跨頁圖檔，並新增「日本 47 都道府縣與百名城」自動點亮附錄頁',
  '跨工具零依賴匯出：新增標準 .ICS 行事曆（含當地時區與訂位代號）與 .GPX 路線軌跡匯出，無縫銜接 Apple/Google 行事曆與離線地圖',
  '登機前離線打包：隨行模式與設定頁一鍵更新匯率、目的地氣象與預抓未快取憑證圖片，同步檢查待補代號與必備待辦',
];
