/**
 * Application Version and Release Metadata
 * Displayed across the App Menu, Settings, and Update Engine
 */
export const APP_VERSION = 'v2.6.0';
export const BUILD_DATE = '2026.12.26';
export const BUILD_ID = `build-${BUILD_DATE.replace(/\./g, '')}-v260`;

export const RELEASE_HIGHLIGHTS = [
  '新增 4 組完整介面風格一鍵切換（極簡日和／奶油手帳／棉花糖粉彩／方格筆記），從品牌徽章插畫、紙紋背景、圓體／明體字型、按鈕立體按壓手感、相片調色到地圖色盤同步切換，並完整對應淺色與深色模式',
  '實體紀念章完整整合：回憶新增獨立「紀念章」頁籤（車站章／名城章／御朱印／景點章），內建純前端離線裁切、角度擺正與真透明去紙底壓印',
  '旅行護照新增「實拍章」翻頁集章頁與日本 200 名城圖鑑（日本百名城 #01–100 ＋ 續日本百名城 #101–200），支援點擊名城直接檢視實拍名城章',
  '修正 OpenStreetMap 地圖圖磚 Referrer-Policy 與舊快取清除',
];
