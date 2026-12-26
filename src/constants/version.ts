/**
 * Application Version and Release Metadata
 * Displayed across the App Menu, Settings, and Update Engine
 */
export const APP_VERSION = 'v2.3.3';
export const BUILD_DATE = '2026.12.26';
export const BUILD_ID = `build-${BUILD_DATE.replace(/\./g, '')}-v233`;

export const RELEASE_HIGHLIGHTS = [
  '本機 IndexedDB 耐用度與多分頁同步：改採差量寫入避免覆蓋、讀取失敗絕不清空資料、偵測儲存空間上限提示，並支援 BroadcastChannel 跨分頁即時更新',
  '多人共編與同步衝突強化：共編改採 Firestore 交易寫入與項目級 updatedAt 合併、手動同步不再盲覆雲端、修正已刪設定復活與訪客 ownerId 殘留',
  'Firestore Spark 零成本護城河：移除登入重複拉取與切視窗風暴、調整防抖至 1.2 秒、加密強度共編連結並加固 firestore.rules 權限邊界',
];
