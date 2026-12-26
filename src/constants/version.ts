/**
 * Application Version and Release Metadata
 * Displayed across the App Menu, Settings, and Update Engine
 */
export const APP_VERSION = 'v2.5.0';
export const BUILD_DATE = '2026.12.26';
export const BUILD_ID = `build-${BUILD_DATE.replace(/\./g, '')}-v250`;

export const RELEASE_HIGHLIGHTS = [
  '實體紀念章完整整合：回憶新增獨立「紀念章」頁籤（車站章／名城章／御朱印／景點章），內建純前端離線裁切、角度擺正、去紙底與正片疊底（multiply）壓印效果',
  '旅行護照新增「實拍章」翻頁集章頁，自動壓印各趟旅程收集的實體紀念章，支援點擊詳情與高解析 PNG 匯出',
  '日本名城圖鑑升級為 200 座（日本百名城 #01–100 ＋ 續日本百名城 #101–200），修復短名城誤判，並支援點擊已蓋章名城直接檢視實拍名城章',
  '修正 OpenStreetMap 地圖圖磚 Referrer-Policy 與舊快取清除',
];
