/**
 * Application Version and Release Metadata
 * Displayed across the App Menu, Settings, and Update Engine
 */
export const APP_VERSION = 'v2.3.4';
export const BUILD_DATE = '2026.12.26';
export const BUILD_ID = `build-${BUILD_DATE.replace(/\./g, '')}-v234`;

export const RELEASE_HIGHLIGHTS = [
  '全站 6 秒復原（Undo）與延後媒體回收：刪除行程、天數、景點、支出、待辦、預約憑證、相片與護照印章皆可即時復原',
  '大幅瘦身與啟動加速：移除 Recharts（改用原生高畫質 SVG 圖表）、拆離示範行程範本與移除閒置 server／元件，減少逾 370 KB 預快取',
  'iOS / PWA 手感與微互動升級：補齊彈窗焦點鎖定、擴大標題列下滑關閉熱區、24px 邊緣防誤觸與確定性返回堆疊',
  '首屏 CLS、目的地時區一致性與繁體中文／English 雙語介面統一，並加入離線模組載入降級保護',
];
