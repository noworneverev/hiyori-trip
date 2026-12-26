import { StampBlendMode, StampCategory, Trip, TripMemoryItem } from '../types/itinerary';
import { calculateDistanceKm, isValidCoordinate } from './geo';
import { ManualPassportStamp } from './travelPassport';

export interface JapanPrefectureDef {
  code: number; // JIS X 0401 (1..47)
  region: 'hokkaido' | 'tohoku' | 'kanto' | 'chubu' | 'kansai' | 'chugoku' | 'shikoku' | 'kyushu';
  nameZh: string;
  nameEn: string;
  lat: number;
  lng: number;
  keywords: string[];
}

export const JAPAN_REGION_META: Array<{
  key: JapanPrefectureDef['region'];
  labelZh: string;
  labelEn: string;
}> = [
  { key: 'hokkaido', labelZh: '北海道', labelEn: 'Hokkaido' },
  { key: 'tohoku', labelZh: '東北', labelEn: 'Tohoku' },
  { key: 'kanto', labelZh: '關東', labelEn: 'Kanto' },
  { key: 'chubu', labelZh: '中部・北陸', labelEn: 'Chubu' },
  { key: 'kansai', labelZh: '關西', labelEn: 'Kansai' },
  { key: 'chugoku', labelZh: '中國・山陽山陰', labelEn: 'Chugoku' },
  { key: 'shikoku', labelZh: '四國', labelEn: 'Shikoku' },
  { key: 'kyushu', labelZh: '九州・沖繩', labelEn: 'Kyushu & Okinawa' },
];

export const STAMP_CATEGORY_META: Record<
  StampCategory,
  { labelZh: string; labelEn: string; shortZh: string; defaultBlend: StampBlendMode }
> = {
  station: { labelZh: '車站章', labelEn: 'Station', shortZh: '車站', defaultBlend: 'ink' },
  castle: { labelZh: '名城章', labelEn: 'Castle', shortZh: '名城', defaultBlend: 'ink' },
  shrine: { labelZh: '御朱印', labelEn: 'Goshuin', shortZh: '御朱印', defaultBlend: 'original' },
  spot: { labelZh: '景點章', labelEn: 'Spot', shortZh: '景點', defaultBlend: 'ink' },
};

export const JAPAN_47_PREFECTURES: JapanPrefectureDef[] = [
  // Hokkaido (1)
  { code: 1, region: 'hokkaido', nameZh: '北海道', nameEn: 'Hokkaido', lat: 43.064, lng: 141.347, keywords: ['北海道', '札幌', '小樽', '函館', '旭川', '富良野', '登別', 'hokkaido', 'sapporo', 'hakodate', 'otaru'] },
  // Tohoku (6)
  { code: 2, region: 'tohoku', nameZh: '青森', nameEn: 'Aomori', lat: 40.824, lng: 140.74, keywords: ['青森', '弘前', '八戶', 'aomori', 'hirosaki'] },
  { code: 3, region: 'tohoku', nameZh: '岩手', nameEn: 'Iwate', lat: 39.704, lng: 141.153, keywords: ['岩手', '盛岡', '平泉', 'iwate', 'morioka'] },
  { code: 4, region: 'tohoku', nameZh: '宮城', nameEn: 'Miyagi', lat: 38.269, lng: 140.872, keywords: ['宮城', '仙台', '松島', 'miyagi', 'sendai', 'matsushima'] },
  { code: 5, region: 'tohoku', nameZh: '秋田', nameEn: 'Akita', lat: 39.719, lng: 140.102, keywords: ['秋田', '角館', 'akita', 'kakunodate'] },
  { code: 6, region: 'tohoku', nameZh: '山形', nameEn: 'Yamagata', lat: 38.24, lng: 140.363, keywords: ['山形', '銀山溫泉', '藏王', 'yamagata'] },
  { code: 7, region: 'tohoku', nameZh: '福島', nameEn: 'Fukushima', lat: 37.75, lng: 140.468, keywords: ['福島', '會津若松', '大內宿', 'fukushima', 'aizu'] },
  // Kanto (7)
  { code: 8, region: 'kanto', nameZh: '茨城', nameEn: 'Ibaraki', lat: 36.342, lng: 140.447, keywords: ['茨城', '水戶', 'ibaraki', 'mito'] },
  { code: 9, region: 'kanto', nameZh: '栃木', nameEn: 'Tochigi', lat: 36.566, lng: 139.884, keywords: ['栃木', '日光', '宇都宮', '那須', 'tochigi', 'nikko'] },
  { code: 10, region: 'kanto', nameZh: '群馬', nameEn: 'Gunma', lat: 36.391, lng: 139.06, keywords: ['群馬', '草津溫泉', '伊香保', '高崎', 'gunma', 'kusatsu'] },
  { code: 11, region: 'kanto', nameZh: '埼玉', nameEn: 'Saitama', lat: 35.857, lng: 139.649, keywords: ['埼玉', '川越', '秩父', 'saitama', 'kawagoe'] },
  { code: 12, region: 'kanto', nameZh: '千葉', nameEn: 'Chiba', lat: 35.605, lng: 140.123, keywords: ['千葉', '成田', '舞濱', 'chiba', 'narita'] },
  { code: 13, region: 'kanto', nameZh: '東京', nameEn: 'Tokyo', lat: 35.689, lng: 139.692, keywords: ['東京', '东京', '新宿', '澀谷', '涉谷', '淺草', '上野', '銀座', '晴空塔', 'tokyo', 'shinjuku', 'shibuya', 'asakusa'] },
  { code: 14, region: 'kanto', nameZh: '神奈川', nameEn: 'Kanagawa', lat: 35.448, lng: 139.643, keywords: ['神奈川', '橫濱', '横浜', '鎌倉', '箱根', '江之島', '小田原', 'kanagawa', 'yokohama', 'kamakura', 'hakone'] },
  // Chubu (9)
  { code: 15, region: 'chubu', nameZh: '新潟', nameEn: 'Niigata', lat: 37.902, lng: 139.023, keywords: ['新潟', '越後湯澤', '佐渡', 'niigata'] },
  { code: 16, region: 'chubu', nameZh: '富山', nameEn: 'Toyama', lat: 36.695, lng: 137.211, keywords: ['富山', '立山黑部', '高岡', '雨晴', 'toyama', 'tateyama'] },
  { code: 17, region: 'chubu', nameZh: '石川', nameEn: 'Ishikawa', lat: 36.595, lng: 136.626, keywords: ['石川', '金澤', '金沢', '兼六園', '加賀', '能登', 'ishikawa', 'kanazawa'] },
  { code: 18, region: 'chubu', nameZh: '福井', nameEn: 'Fukui', lat: 36.065, lng: 136.222, keywords: ['福井', '東尋坊', '永平寺', '丸岡', 'fukui'] },
  { code: 19, region: 'chubu', nameZh: '山梨', nameEn: 'Yamanashi', lat: 35.664, lng: 138.568, keywords: ['山梨', '河口湖', '甲府', '富士五湖', 'yamanashi', 'kawaguchiko'] },
  { code: 20, region: 'chubu', nameZh: '長野', nameEn: 'Nagano', lat: 36.651, lng: 138.181, keywords: ['長野', '松本', '上高地', '輕井澤', '白馬', '諏訪', 'nagano', 'matsumoto', 'kamikochi', 'karuizawa'] },
  { code: 21, region: 'chubu', nameZh: '岐阜', nameEn: 'Gifu', lat: 35.391, lng: 136.722, keywords: ['岐阜', '高山', '白川鄉', '白川乡', '合掌村', '下呂', '飛驒', 'gifu', 'takayama', 'shirakawa'] },
  { code: 22, region: 'chubu', nameZh: '靜岡', nameEn: 'Shizuoka', lat: 34.977, lng: 138.383, keywords: ['靜岡', '静冈', '伊豆', '熱海', '濱松', '富士宮', 'shizuoka', 'izu', 'atami'] },
  { code: 23, region: 'chubu', nameZh: '愛知', nameEn: 'Aichi', lat: 35.18, lng: 136.907, keywords: ['愛知', '名古屋', '犬山', '岡崎', 'aichi', 'nagoya', 'inuyama'] },
  // Kansai (7)
  { code: 24, region: 'kansai', nameZh: '三重', nameEn: 'Mie', lat: 34.73, lng: 136.509, keywords: ['三重', '伊勢神宮', '鳥羽', '熊野', '伊賀', 'mie', 'ise'] },
  { code: 25, region: 'kansai', nameZh: '滋賀', nameEn: 'Shiga', lat: 35.004, lng: 135.869, keywords: ['滋賀', '琵琶湖', '彥根', '近江八幡', '大津', 'shiga', 'hikone', 'biwa'] },
  { code: 26, region: 'kansai', nameZh: '京都', nameEn: 'Kyoto', lat: 35.021, lng: 135.756, keywords: ['京都', '宇治', '嵐山', '天橋立', '伊根', '清水寺', '伏見', 'kyoto', 'uji', 'arashiyama'] },
  { code: 27, region: 'kansai', nameZh: '大阪', nameEn: 'Osaka', lat: 34.686, lng: 135.52, keywords: ['大阪', '難波', '道頓堀', '梅田', '環球影城', '心齋橋', 'osaka', 'namba', 'umeda'] },
  { code: 28, region: 'kansai', nameZh: '兵庫', nameEn: 'Hyogo', lat: 34.691, lng: 135.183, keywords: ['兵庫', '神戶', '神戸', '姬路', '姫路', '城崎溫泉', '有馬溫泉', '淡路島', 'hyogo', 'kobe', 'himeji'] },
  { code: 29, region: 'kansai', nameZh: '奈良', nameEn: 'Nara', lat: 34.685, lng: 135.833, keywords: ['奈良', '東大寺', '吉野山', '宇陀', 'nara'] },
  { code: 30, region: 'kansai', nameZh: '和歌山', nameEn: 'Wakayama', lat: 34.226, lng: 135.168, keywords: ['和歌山', '白濱', '高野山', '那智', '熊野古道', 'wakayama', 'koyasan'] },
  // Chugoku (5)
  { code: 31, region: 'chugoku', nameZh: '鳥取', nameEn: 'Tottori', lat: 35.504, lng: 134.238, keywords: ['鳥取', '鳥取砂丘', '倉吉', '米子', 'tottori'] },
  { code: 32, region: 'chugoku', nameZh: '島根', nameEn: 'Shimane', lat: 35.472, lng: 133.051, keywords: ['島根', '松江', '出雲大社', '足立美術館', '石見銀山', 'shimane', 'matsue', 'izumo'] },
  { code: 33, region: 'chugoku', nameZh: '岡山', nameEn: 'Okayama', lat: 34.662, lng: 133.934, keywords: ['岡山', '仓敷', '倉敷', '備中松山', '備中高松', '後樂園', '吉備津', '津山', 'okayama', 'kurashiki'] },
  { code: 34, region: 'chugoku', nameZh: '廣島', nameEn: 'Hiroshima', lat: 34.397, lng: 132.46, keywords: ['廣島', '广岛', '宮島', '嚴島', '尾道', '吳市', '福山', '三原', 'hiroshima', 'miyajima', 'onomichi'] },
  { code: 35, region: 'chugoku', nameZh: '山口', nameEn: 'Yamaguchi', lat: 34.186, lng: 131.471, keywords: ['山口', '下關', '岩國', '錦帶橋', '萩市', '角島', '湯田溫泉', '秋芳洞', 'yamaguchi', 'shimonoseki', 'iwakuni', 'hagi'] },
  // Shikoku (4)
  { code: 36, region: 'shikoku', nameZh: '德島', nameEn: 'Tokushima', lat: 34.066, lng: 134.559, keywords: ['德島', '徳島', '鳴門', '祖谷', 'tokushima', 'naruto'] },
  { code: 37, region: 'shikoku', nameZh: '香川', nameEn: 'Kagawa', lat: 34.34, lng: 134.043, keywords: ['香川', '高松', '小豆島', '直島', '金刀比羅宮', '丸龜', 'kagawa', 'takamatsu', 'naoshima'] },
  { code: 38, region: 'shikoku', nameZh: '愛媛', nameEn: 'Ehime', lat: 33.842, lng: 132.766, keywords: ['愛媛', '松山', '道後溫泉', '今治', '宇和島', '大洲', 'ehime', 'matsuyama', 'dogo'] },
  { code: 39, region: 'shikoku', nameZh: '高知', nameEn: 'Kochi', lat: 33.56, lng: 133.531, keywords: ['高知', '四萬十川', '桂濱', 'kochi'] },
  // Kyushu & Okinawa (8)
  { code: 40, region: 'kyushu', nameZh: '福岡', nameEn: 'Fukuoka', lat: 33.606, lng: 130.418, keywords: ['福岡', '博多', '天神', '太宰府', '門司港', '小倉', '柳川', '久留米', 'fukuoka', 'hakata'] },
  { code: 41, region: 'kyushu', nameZh: '佐賀', nameEn: 'Saga', lat: 33.249, lng: 130.299, keywords: ['佐賀', '嬉野', '武雄', '唐津', '有田', '吉野里', 'saga'] },
  { code: 42, region: 'kyushu', nameZh: '長崎', nameEn: 'Nagasaki', lat: 32.745, lng: 129.874, keywords: ['長崎', '豪斯登堡', '佐世保', '雲仙', '平戶', '島原', 'nagasaki'] },
  { code: 43, region: 'kyushu', nameZh: '熊本', nameEn: 'Kumamoto', lat: 32.79, lng: 130.742, keywords: ['熊本', '阿蘇', '黑川溫泉', '天草', '人吉', '八代', 'kumamoto', 'aso'] },
  { code: 44, region: 'kyushu', nameZh: '大分', nameEn: 'Oita', lat: 33.238, lng: 131.613, keywords: ['大分', '別府', '由布院', '湯布院', '日田', '杵築', '中津', '臼杵', 'oita', 'beppu', 'yufuin'] },
  { code: 45, region: 'kyushu', nameZh: '宮崎', nameEn: 'Miyazaki', lat: 31.911, lng: 131.424, keywords: ['宮崎', '高千穗', '青島', '鵜戶神宮', '延岡', 'miyazaki', 'takachiho'] },
  { code: 46, region: 'kyushu', nameZh: '鹿兒島', nameEn: 'Kagoshima', lat: 31.56, lng: 130.558, keywords: ['鹿兒島', '鹿児島', '櫻島', '指宿', '屋久島', '霧島', '知覽', 'kagoshima', 'yakushima'] },
  { code: 47, region: 'kyushu', nameZh: '沖繩', nameEn: 'Okinawa', lat: 26.212, lng: 127.681, keywords: ['沖繩', '冲绳', '那霸', '石垣島', '宮古島', '首里', '美ら海', 'okinawa', 'naha', 'ishigaki'] },
];

export interface JapanCastleDef {
  no: number; // Official Japan 100 Famous Castles (1..100) or Continued 100 Famous Castles (101..200)
  series: '100' | 'zoku100';
  nameZh: string;
  prefCode: number;
  aliases?: string[];
  /** When true, CJK aliases/nameZh must NOT be immediately preceded by another CJK character (prevents 高岡城 -> 岡城, 彥根城 -> 根城, 島原城 -> 原城) */
  strictCjkPrefix?: boolean;
}

export const JAPAN_100_CASTLES: JapanCastleDef[] = [
  { no: 1, series: '100', nameZh: '根室半島チャシ跡群', prefCode: 1, aliases: ['根室半島'] },
  { no: 2, series: '100', nameZh: '五稜郭', prefCode: 1, aliases: ['Goryokaku'] },
  { no: 3, series: '100', nameZh: '松前城', prefCode: 1 },
  { no: 4, series: '100', nameZh: '弘前城', prefCode: 2, aliases: ['Hirosaki Castle'] },
  { no: 5, series: '100', nameZh: '根城', prefCode: 2, strictCjkPrefix: true },
  { no: 6, series: '100', nameZh: '盛岡城', prefCode: 3 },
  { no: 7, series: '100', nameZh: '多賀城', prefCode: 4 },
  { no: 8, series: '100', nameZh: '仙台城', prefCode: 4, aliases: ['青葉城'] },
  { no: 9, series: '100', nameZh: '久保田城', prefCode: 5 },
  { no: 10, series: '100', nameZh: '山形城', prefCode: 6 },
  { no: 11, series: '100', nameZh: '二本松城', prefCode: 7 },
  { no: 12, series: '100', nameZh: '會津若松城', prefCode: 7, aliases: ['鶴城', '鶴ヶ城', '若松城'] },
  { no: 13, series: '100', nameZh: '白河小峰城', prefCode: 7, aliases: ['小峰城'] },
  { no: 14, series: '100', nameZh: '水戶城', prefCode: 8, aliases: ['水戸城'] },
  { no: 15, series: '100', nameZh: '足利氏館', prefCode: 9, aliases: ['鑁阿寺'] },
  { no: 16, series: '100', nameZh: '箕輪城', prefCode: 10 },
  { no: 17, series: '100', nameZh: '金山城', prefCode: 10, strictCjkPrefix: true },
  { no: 18, series: '100', nameZh: '鉢形城', prefCode: 11 },
  { no: 19, series: '100', nameZh: '川越城', prefCode: 11 },
  { no: 20, series: '100', nameZh: '佐倉城', prefCode: 12, strictCjkPrefix: true },
  { no: 21, series: '100', nameZh: '江戶城', prefCode: 13, aliases: ['江戸城', '皇居東御苑'] },
  { no: 22, series: '100', nameZh: '八王子城', prefCode: 13 },
  { no: 23, series: '100', nameZh: '小田原城', prefCode: 14, aliases: ['Odawara Castle'] },
  { no: 24, series: '100', nameZh: '武田氏館', prefCode: 19, aliases: ['武田神社'] },
  { no: 25, series: '100', nameZh: '甲府城', prefCode: 19 },
  { no: 26, series: '100', nameZh: '松代城', prefCode: 20 },
  { no: 27, series: '100', nameZh: '上田城', prefCode: 20 },
  { no: 28, series: '100', nameZh: '小諸城', prefCode: 20 },
  { no: 29, series: '100', nameZh: '松本城', prefCode: 20, aliases: ['Matsumoto Castle'] },
  { no: 30, series: '100', nameZh: '高遠城', prefCode: 20 },
  { no: 31, series: '100', nameZh: '新發田城', prefCode: 15, aliases: ['新発田城'] },
  { no: 32, series: '100', nameZh: '春日山城', prefCode: 15 },
  { no: 33, series: '100', nameZh: '高岡城', prefCode: 16 },
  { no: 34, series: '100', nameZh: '七尾城', prefCode: 17 },
  { no: 35, series: '100', nameZh: '金澤城', prefCode: 17, aliases: ['金沢城', 'Kanazawa Castle'] },
  { no: 36, series: '100', nameZh: '丸岡城', prefCode: 18, aliases: ['Maruoka Castle'] },
  { no: 37, series: '100', nameZh: '一乘谷城', prefCode: 18, aliases: ['一乗谷'] },
  { no: 38, series: '100', nameZh: '岩村城', prefCode: 21 },
  { no: 39, series: '100', nameZh: '岐阜城', prefCode: 21, aliases: ['Gifu Castle'] },
  { no: 40, series: '100', nameZh: '山中城', prefCode: 22 },
  { no: 41, series: '100', nameZh: '駿府城', prefCode: 22 },
  { no: 42, series: '100', nameZh: '掛川城', prefCode: 22 },
  { no: 43, series: '100', nameZh: '犬山城', prefCode: 23, aliases: ['Inuyama Castle'] },
  { no: 44, series: '100', nameZh: '名古屋城', prefCode: 23, aliases: ['Nagoya Castle'] },
  { no: 45, series: '100', nameZh: '岡崎城', prefCode: 23 },
  { no: 46, series: '100', nameZh: '長篠城', prefCode: 23 },
  { no: 47, series: '100', nameZh: '伊賀上野城', prefCode: 24 },
  { no: 48, series: '100', nameZh: '松阪城', prefCode: 24 },
  { no: 49, series: '100', nameZh: '小谷城', prefCode: 25 },
  { no: 50, series: '100', nameZh: '彥根城', prefCode: 25, aliases: ['彦根城', 'Hikone Castle'] },
  { no: 51, series: '100', nameZh: '安土城', prefCode: 25 },
  { no: 52, series: '100', nameZh: '觀音寺城', prefCode: 25, aliases: ['観音寺城'] },
  { no: 53, series: '100', nameZh: '二條城', prefCode: 26, aliases: ['二条城', 'Nijo Castle'] },
  { no: 54, series: '100', nameZh: '大阪城', prefCode: 27, aliases: ['Osaka Castle'] },
  { no: 55, series: '100', nameZh: '千早城', prefCode: 27 },
  { no: 56, series: '100', nameZh: '竹田城', prefCode: 28 },
  { no: 57, series: '100', nameZh: '篠山城', prefCode: 28 },
  { no: 58, series: '100', nameZh: '明石城', prefCode: 28 },
  { no: 59, series: '100', nameZh: '姬路城', prefCode: 28, aliases: ['姫路城', 'Himeji Castle'] },
  { no: 60, series: '100', nameZh: '赤穗城', prefCode: 28, aliases: ['赤穂城'] },
  { no: 61, series: '100', nameZh: '高取城', prefCode: 29 },
  { no: 62, series: '100', nameZh: '和歌山城', prefCode: 30 },
  { no: 63, series: '100', nameZh: '鳥取城', prefCode: 31 },
  { no: 64, series: '100', nameZh: '松江城', prefCode: 32, aliases: ['Matsue Castle'] },
  { no: 65, series: '100', nameZh: '月山富田城', prefCode: 32 },
  { no: 66, series: '100', nameZh: '津和野城', prefCode: 32 },
  { no: 67, series: '100', nameZh: '津山城', prefCode: 33 },
  { no: 68, series: '100', nameZh: '備中松山城', prefCode: 33, aliases: ['Bitchu Matsuyama'] },
  { no: 69, series: '100', nameZh: '鬼之城', prefCode: 33, aliases: ['鬼ノ城', '鬼城'] },
  { no: 70, series: '100', nameZh: '岡山城', prefCode: 33, aliases: ['Okayama Castle'] },
  { no: 71, series: '100', nameZh: '福山城', prefCode: 34 },
  { no: 72, series: '100', nameZh: '吉田郡山城', prefCode: 34 },
  { no: 73, series: '100', nameZh: '廣島城', prefCode: 34, aliases: ['広島城', 'Hiroshima Castle'] },
  { no: 74, series: '100', nameZh: '岩國城', prefCode: 35, aliases: ['岩国城', 'Iwakuni Castle'] },
  { no: 75, series: '100', nameZh: '萩城', prefCode: 35, aliases: ['Hagi Castle'] },
  { no: 76, series: '100', nameZh: '德島城', prefCode: 36, aliases: ['徳島城'] },
  { no: 77, series: '100', nameZh: '高松城', prefCode: 37, strictCjkPrefix: true },
  { no: 78, series: '100', nameZh: '丸龜城', prefCode: 37, aliases: ['丸亀城'] },
  { no: 79, series: '100', nameZh: '今治城', prefCode: 38 },
  { no: 80, series: '100', nameZh: '湯築城', prefCode: 38 },
  { no: 81, series: '100', nameZh: '松山城', prefCode: 38, aliases: ['伊予松山城'], strictCjkPrefix: true },
  { no: 82, series: '100', nameZh: '大洲城', prefCode: 38 },
  { no: 83, series: '100', nameZh: '宇和島城', prefCode: 38 },
  { no: 84, series: '100', nameZh: '高知城', prefCode: 39, aliases: ['Kochi Castle'] },
  { no: 85, series: '100', nameZh: '福岡城', prefCode: 40 },
  { no: 86, series: '100', nameZh: '大野城', prefCode: 40, strictCjkPrefix: true },
  { no: 87, series: '100', nameZh: '名護屋城', prefCode: 41 },
  { no: 88, series: '100', nameZh: '吉野里', prefCode: 41, aliases: ['吉野ヶ里'] },
  { no: 89, series: '100', nameZh: '佐賀城', prefCode: 41 },
  { no: 90, series: '100', nameZh: '平戶城', prefCode: 42, aliases: ['平戸城'] },
  { no: 91, series: '100', nameZh: '島原城', prefCode: 42 },
  { no: 92, series: '100', nameZh: '熊本城', prefCode: 43, aliases: ['Kumamoto Castle'] },
  { no: 93, series: '100', nameZh: '人吉城', prefCode: 43 },
  { no: 94, series: '100', nameZh: '大分府內城', prefCode: 44, aliases: ['府內城', '府内城'] },
  { no: 95, series: '100', nameZh: '岡城', prefCode: 44, strictCjkPrefix: true },
  { no: 96, series: '100', nameZh: '飫肥城', prefCode: 45 },
  { no: 97, series: '100', nameZh: '鹿兒島城', prefCode: 46, aliases: ['鶴丸城', '鹿児島城'] },
  { no: 98, series: '100', nameZh: '今歸仁城', prefCode: 47, aliases: ['今帰仁城'] },
  { no: 99, series: '100', nameZh: '中城城', prefCode: 47 },
  { no: 100, series: '100', nameZh: '首里城', prefCode: 47, aliases: ['Shuri Castle'] },
];

export const JAPAN_ZOKU_100_CASTLES: JapanCastleDef[] = [
  { no: 101, series: 'zoku100', nameZh: '志苔館', prefCode: 1 },
  { no: 102, series: 'zoku100', nameZh: '上之國勝山館', prefCode: 1, aliases: ['上ノ国勝山館', '勝山館'] },
  { no: 103, series: 'zoku100', nameZh: '浪岡城', prefCode: 2 },
  { no: 104, series: 'zoku100', nameZh: '九戶城', prefCode: 3, aliases: ['九戸城'] },
  { no: 105, series: 'zoku100', nameZh: '白石城', prefCode: 4 },
  { no: 106, series: 'zoku100', nameZh: '脇本城', prefCode: 5 },
  { no: 107, series: 'zoku100', nameZh: '秋田城', prefCode: 5 },
  { no: 108, series: 'zoku100', nameZh: '鶴岡城', prefCode: 6, aliases: ['鶴ヶ岡城'] },
  { no: 109, series: 'zoku100', nameZh: '米澤城', prefCode: 6, aliases: ['米沢城'] },
  { no: 110, series: 'zoku100', nameZh: '三春城', prefCode: 7 },
  { no: 111, series: 'zoku100', nameZh: '向羽黑山城', prefCode: 7, aliases: ['向羽黒山城'] },
  { no: 112, series: 'zoku100', nameZh: '笠間城', prefCode: 8 },
  { no: 113, series: 'zoku100', nameZh: '土浦城', prefCode: 8 },
  { no: 114, series: 'zoku100', nameZh: '唐澤山城', prefCode: 9, aliases: ['唐沢山城'] },
  { no: 115, series: 'zoku100', nameZh: '名胡桃城', prefCode: 10 },
  { no: 116, series: 'zoku100', nameZh: '沼田城', prefCode: 10 },
  { no: 117, series: 'zoku100', nameZh: '岩櫃城', prefCode: 10 },
  { no: 118, series: 'zoku100', nameZh: '忍城', prefCode: 11, strictCjkPrefix: true },
  { no: 119, series: 'zoku100', nameZh: '杉山城', prefCode: 11 },
  { no: 120, series: 'zoku100', nameZh: '菅谷館', prefCode: 11 },
  { no: 121, series: 'zoku100', nameZh: '本佐倉城', prefCode: 12 },
  { no: 122, series: 'zoku100', nameZh: '大多喜城', prefCode: 12 },
  { no: 123, series: 'zoku100', nameZh: '瀧山城', prefCode: 13, aliases: ['滝山城'] },
  { no: 124, series: 'zoku100', nameZh: '品川台場', prefCode: 13, aliases: ['品川臺場'] },
  { no: 125, series: 'zoku100', nameZh: '小机城', prefCode: 14 },
  { no: 126, series: 'zoku100', nameZh: '石垣山城', prefCode: 14, aliases: ['石垣山一夜城'] },
  { no: 127, series: 'zoku100', nameZh: '新府城', prefCode: 19 },
  { no: 128, series: 'zoku100', nameZh: '要害山城', prefCode: 19 },
  { no: 129, series: 'zoku100', nameZh: '龍岡城', prefCode: 20 },
  { no: 130, series: 'zoku100', nameZh: '高島城', prefCode: 20 },
  { no: 131, series: 'zoku100', nameZh: '村上城', prefCode: 15 },
  { no: 132, series: 'zoku100', nameZh: '高田城', prefCode: 15 },
  { no: 133, series: 'zoku100', nameZh: '鮫尾城', prefCode: 15, aliases: ['鮫ヶ尾城'] },
  { no: 134, series: 'zoku100', nameZh: '富山城', prefCode: 16 },
  { no: 135, series: 'zoku100', nameZh: '增山城', prefCode: 16, aliases: ['増山城'] },
  { no: 136, series: 'zoku100', nameZh: '鳥越城', prefCode: 17 },
  { no: 137, series: 'zoku100', nameZh: '福井城', prefCode: 18 },
  { no: 138, series: 'zoku100', nameZh: '越前大野城', prefCode: 18 },
  { no: 139, series: 'zoku100', nameZh: '佐柿國吉城', prefCode: 18, aliases: ['佐柿国吉城', '國吉城', '国吉城'] },
  { no: 140, series: 'zoku100', nameZh: '玄蕃尾城', prefCode: 18 },
  { no: 141, series: 'zoku100', nameZh: '郡上八幡城', prefCode: 21 },
  { no: 142, series: 'zoku100', nameZh: '苗木城', prefCode: 21 },
  { no: 143, series: 'zoku100', nameZh: '美濃金山城', prefCode: 21 },
  { no: 144, series: 'zoku100', nameZh: '大垣城', prefCode: 21 },
  { no: 145, series: 'zoku100', nameZh: '興國寺城', prefCode: 22, aliases: ['興国寺城'] },
  { no: 146, series: 'zoku100', nameZh: '諏訪原城', prefCode: 22 },
  { no: 147, series: 'zoku100', nameZh: '高天神城', prefCode: 22 },
  { no: 148, series: 'zoku100', nameZh: '濱松城', prefCode: 22, aliases: ['浜松城', 'Hamamatsu Castle'] },
  { no: 149, series: 'zoku100', nameZh: '小牧山城', prefCode: 23 },
  { no: 150, series: 'zoku100', nameZh: '古宮城', prefCode: 23 },
  { no: 151, series: 'zoku100', nameZh: '吉田城', prefCode: 23, strictCjkPrefix: true },
  { no: 152, series: 'zoku100', nameZh: '津城', prefCode: 24, strictCjkPrefix: true },
  { no: 153, series: 'zoku100', nameZh: '北畠氏館', prefCode: 24, aliases: ['北畠神社'] },
  { no: 154, series: 'zoku100', nameZh: '田丸城', prefCode: 24 },
  { no: 155, series: 'zoku100', nameZh: '赤木城', prefCode: 24 },
  { no: 156, series: 'zoku100', nameZh: '鎌刃城', prefCode: 25 },
  { no: 157, series: 'zoku100', nameZh: '八幡山城', prefCode: 25 },
  { no: 158, series: 'zoku100', nameZh: '福知山城', prefCode: 26 },
  { no: 159, series: 'zoku100', nameZh: '芥川山城', prefCode: 27 },
  { no: 160, series: 'zoku100', nameZh: '飯盛城', prefCode: 27, aliases: ['飯盛山城'] },
  { no: 161, series: 'zoku100', nameZh: '岸和田城', prefCode: 27 },
  { no: 162, series: 'zoku100', nameZh: '出石城・有子山城', prefCode: 28, aliases: ['出石城', '有子山城'] },
  { no: 163, series: 'zoku100', nameZh: '黑井城', prefCode: 28, aliases: ['黒井城'] },
  { no: 164, series: 'zoku100', nameZh: '洲本城', prefCode: 28 },
  { no: 165, series: 'zoku100', nameZh: '大和郡山城', prefCode: 29 },
  { no: 166, series: 'zoku100', nameZh: '宇陀松山城', prefCode: 29 },
  { no: 167, series: 'zoku100', nameZh: '新宮城', prefCode: 30 },
  { no: 168, series: 'zoku100', nameZh: '若櫻鬼城', prefCode: 31, aliases: ['若桜鬼ヶ城', '若櫻鬼ヶ城'] },
  { no: 169, series: 'zoku100', nameZh: '米子城', prefCode: 31 },
  { no: 170, series: 'zoku100', nameZh: '濱田城', prefCode: 32, aliases: ['浜田城'] },
  { no: 171, series: 'zoku100', nameZh: '備中高松城', prefCode: 33, aliases: ['Bitchu Takamatsu'] },
  { no: 172, series: 'zoku100', nameZh: '三原城', prefCode: 34 },
  { no: 173, series: 'zoku100', nameZh: '新高山城', prefCode: 34 },
  { no: 174, series: 'zoku100', nameZh: '大內氏館・高嶺城', prefCode: 35, aliases: ['大内氏館', '大內氏館', '高嶺城'] },
  { no: 175, series: 'zoku100', nameZh: '勝瑞城', prefCode: 36 },
  { no: 176, series: 'zoku100', nameZh: '一宮城', prefCode: 36, strictCjkPrefix: true },
  { no: 177, series: 'zoku100', nameZh: '引田城', prefCode: 37 },
  { no: 178, series: 'zoku100', nameZh: '能島城', prefCode: 38 },
  { no: 179, series: 'zoku100', nameZh: '河後森城', prefCode: 38 },
  { no: 180, series: 'zoku100', nameZh: '岡豐城', prefCode: 39, aliases: ['岡豊城'] },
  { no: 181, series: 'zoku100', nameZh: '小倉城', prefCode: 40, aliases: ['Kokura Castle'] },
  { no: 182, series: 'zoku100', nameZh: '水城', prefCode: 40, aliases: ['水城跡', '水城址', '水城館'], strictCjkPrefix: true },
  { no: 183, series: 'zoku100', nameZh: '久留米城', prefCode: 40 },
  { no: 184, series: 'zoku100', nameZh: '基肄城', prefCode: 41 },
  { no: 185, series: 'zoku100', nameZh: '唐津城', prefCode: 41, aliases: ['Karatsu Castle'] },
  { no: 186, series: 'zoku100', nameZh: '金田城', prefCode: 42 },
  { no: 187, series: 'zoku100', nameZh: '福江城', prefCode: 42 },
  { no: 188, series: 'zoku100', nameZh: '原城', prefCode: 42, strictCjkPrefix: true },
  { no: 189, series: 'zoku100', nameZh: '鞠智城', prefCode: 43 },
  { no: 190, series: 'zoku100', nameZh: '八代城', prefCode: 43 },
  { no: 191, series: 'zoku100', nameZh: '中津城', prefCode: 44 },
  { no: 192, series: 'zoku100', nameZh: '角牟禮城', prefCode: 44, aliases: ['角牟礼城'] },
  { no: 193, series: 'zoku100', nameZh: '臼杵城', prefCode: 44 },
  { no: 194, series: 'zoku100', nameZh: '佐伯城', prefCode: 44 },
  { no: 195, series: 'zoku100', nameZh: '延岡城', prefCode: 45 },
  { no: 196, series: 'zoku100', nameZh: '佐土原城', prefCode: 45 },
  { no: 197, series: 'zoku100', nameZh: '志布志城', prefCode: 46 },
  { no: 198, series: 'zoku100', nameZh: '知覽城', prefCode: 46, aliases: ['知覧城'] },
  { no: 199, series: 'zoku100', nameZh: '座喜味城', prefCode: 47 },
  { no: 200, series: 'zoku100', nameZh: '勝連城', prefCode: 47, aliases: ['Katsuren Castle'] },
];

export const ALL_JAPAN_200_CASTLES: JapanCastleDef[] = [
  ...JAPAN_100_CASTLES,
  ...JAPAN_ZOKU_100_CASTLES,
];

export interface CollectedPhysicalStamp {
  id: string;
  tripId: string;
  ownerId?: string;
  collabId?: string;
  tripTitle: string;
  tripDestination: string;
  imageUrl: string;
  title: string;
  caption: string;
  date?: string;
  dayNumber?: number;
  spotId?: string;
  stampCategory: StampCategory;
  stampBlend: StampBlendMode;
  matchedCastle?: JapanCastleDef;
  createdAt: number;
  memory: TripMemoryItem;
}

export interface JapanCollectionResult {
  visitedPrefCodes: Set<number>;
  visitedCastles: JapanCastleDef[];
  visitedZokuCastles: JapanCastleDef[];
  prefTripMap: Map<number, string[]>;
  /** Maps official castle # (1..200) to the user's actual photographed physical stamp memory */
  castleStampMap: Map<number, CollectedPhysicalStamp>;
}

const CJK_CHAR_RE = /[\u3400-\u9fff]/;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesCastleDef(rawText: string, castle: JapanCastleDef): boolean {
  if (!rawText) return false;

  // Special disambiguations where one official castle name is a substring of another
  let cleaned = rawText;
  if (castle.no === 81) {
    cleaned = cleaned.replace(/備中松山城|宇陀松山城/g, '');
  } else if (castle.no === 77) {
    cleaned = cleaned.replace(/備中高松城/g, '');
  } else if (castle.no === 17) {
    cleaned = cleaned.replace(/美濃金山城/g, '');
  } else if (castle.no === 20) {
    cleaned = cleaned.replace(/本佐倉城/g, '');
  } else if (castle.no === 86) {
    cleaned = cleaned.replace(/越前大野城/g, '');
  } else if (castle.no === 151) {
    cleaned = cleaned.replace(/吉田郡山城/g, '');
  } else if (castle.no === 182) {
    // Avoid matching generic "水城" unless standalone (e.g. not 清水城)
    cleaned = cleaned.replace(/[\u3400-\u9fff]水城/g, '');
  }

  const lower = cleaned.toLowerCase();
  const names = [castle.nameZh, ...(castle.aliases || [])];
  for (const name of names) {
    if (!name) continue;
    const isCjk = CJK_CHAR_RE.test(name);
    if (castle.strictCjkPrefix && isCjk) {
      const re = new RegExp(`(?<![\\u3400-\\u9fff])${escapeRegExp(name)}`, 'i');
      if (re.test(cleaned)) return true;
    } else if (lower.includes(name.toLowerCase())) {
      return true;
    }
  }
  return false;
}

/**
 * Matches a single piece of text (e.g. stamp title / spot title / caption) against all 200 official Japanese castles.
 * Prefers longer / more specific names first (e.g. 備中松山城 before 松山城, 備中高松城 before 高松城).
 */
const CASTLES_BY_SPECIFICITY = [...ALL_JAPAN_200_CASTLES].sort(
  (a, b) => b.nameZh.length - a.nameZh.length
);

export function matchCastleFromText(rawText: string): JapanCastleDef | undefined {
  if (!rawText || !rawText.trim()) return undefined;
  for (const castle of CASTLES_BY_SPECIFICITY) {
    if (matchesCastleDef(rawText, castle)) {
      return castle;
    }
  }
  return undefined;
}

/**
 * Infers a sensible default stamp category from spot/location text when uploading a commemorative stamp.
 */
export function inferStampCategoryFromText(text: string): StampCategory {
  if (!text) return 'spot';
  if (matchCastleFromText(text) || /(城跡|天守|百名城|續百名城|続百名城|城址)/.test(text)) {
    return 'castle';
  }
  if (/(神宮|神社|大社|寺|院|御朱印|八幡宮|天滿宮|天満宮|稻荷|稲荷|shrine|temple)/i.test(text)) {
    return 'shrine';
  }
  if (/(駅|車站|JR|新幹線|新幹線|空港|機場|港|道之驛|道の駅|station|airport)/i.test(text)) {
    return 'station';
  }
  return 'spot';
}

/**
 * Collects all physical commemorative stamps (`kind === 'stamp'`) across trips,
 * sorted chronologically (newest first), enriched with matched official castle metadata.
 */
export function collectPhysicalStamps(trips: Trip[]): CollectedPhysicalStamp[] {
  const out: CollectedPhysicalStamp[] = [];
  for (const trip of trips || []) {
    for (const mem of trip.memories || []) {
      if (mem.kind !== 'stamp' || !mem.imageUrl) continue;
      const title = (mem.location || mem.spotTitle || mem.caption || trip.destination || '').trim() || trip.title;
      const searchText = `${mem.spotTitle || ''} ${mem.location || ''} ${mem.caption || ''}`;
      const matchedCastle = matchCastleFromText(searchText);
      const stampCategory: StampCategory =
        mem.stampCategory || (matchedCastle ? 'castle' : inferStampCategoryFromText(searchText));
      const stampBlend: StampBlendMode =
        mem.stampBlend || STAMP_CATEGORY_META[stampCategory].defaultBlend;

      out.push({
        id: `${trip.id}:${mem.id}`,
        tripId: trip.id,
        ownerId: trip.ownerId,
        collabId: trip.collabId,
        tripTitle: trip.title,
        tripDestination: trip.destination,
        imageUrl: mem.imageUrl,
        title,
        caption: (mem.caption || '').trim(),
        date: mem.date || trip.startDate,
        dayNumber: mem.dayNumber,
        spotId: mem.spotId,
        stampCategory,
        stampBlend,
        matchedCastle,
        createdAt: mem.createdAt || 0,
        memory: mem,
      });
    }
  }
  return out.sort((a, b) => {
    const dateCmp = (b.date || '').localeCompare(a.date || '');
    if (dateCmp !== 0) return dateCmp;
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
}

/**
 * Automatically lights up visited Japanese 47 Prefectures, 100 Famous Castles (#1-100),
 * and Continued 100 Famous Castles (#101-200) from trips and manual passport stamps,
 * and maps collected physical stamp photos directly to their castle entries.
 */
export function computeJapanCollection(
  trips: Trip[],
  manualStamps: ManualPassportStamp[] = []
): JapanCollectionResult {
  const visitedPrefCodes = new Set<number>();
  const prefTripMap = new Map<number, string[]>();
  const visitedCastleNos = new Set<number>();
  const castleStampMap = new Map<number, CollectedPhysicalStamp>();

  const recordPref = (code: number, tripTitle: string) => {
    visitedPrefCodes.add(code);
    const list = prefTripMap.get(code) || [];
    if (tripTitle && !list.includes(tripTitle)) {
      list.push(tripTitle);
      prefTripMap.set(code, list);
    }
  };

  const matchTextForPrefAndCastles = (rawText: string, tripTitle: string) => {
    if (!rawText) return;
    const lower = rawText.toLowerCase();
    // Disambiguate Bitchu Matsuyama (Okayama) & Uda Matsuyama (Nara) from Ehime's Matsuyama
    const lowerWithoutOtherMatsuyama = lower
      .replace(/備中松山|宇陀松山/g, '')
      .replace(/bitchu\s*matsuyama|uda\s*matsuyama/g, '');
    // Disambiguate Bitchu Takamatsu (Okayama) from Kagawa's Takamatsu
    const lowerWithoutBitchuTakamatsu = lower
      .replace(/備中高松/g, '')
      .replace(/bitchu\s*takamatsu/g, '');

    for (const pref of JAPAN_47_PREFECTURES) {
      const targetText =
        pref.code === 38
          ? lowerWithoutOtherMatsuyama
          : pref.code === 37
            ? lowerWithoutBitchuTakamatsu
            : lower;
      if (pref.keywords.some((kw) => targetText.includes(kw.toLowerCase()))) {
        recordPref(pref.code, tripTitle);
      }
    }

    for (const castle of ALL_JAPAN_200_CASTLES) {
      if (visitedCastleNos.has(castle.no)) continue;
      if (matchesCastleDef(rawText, castle)) {
        visitedCastleNos.add(castle.no);
        recordPref(castle.prefCode, tripTitle);
      }
    }
  };

  const matchCoordToNearestJapanPref = (lat?: number, lng?: number, tripTitle = '') => {
    if (!isValidCoordinate(lat, lng)) return;
    // Quick bounding box for Japan archipelago (24..46N, 122..146E)
    if (lat! < 24 || lat! > 46 || lng! < 122 || lng! > 146) return;
    let bestCode = -1;
    let bestDist = 55; // 55 km radius around prefectural capital
    for (const pref of JAPAN_47_PREFECTURES) {
      const dist = calculateDistanceKm({ lat: lat!, lng: lng! }, { lat: pref.lat, lng: pref.lng });
      if (dist <= bestDist) {
        bestDist = dist;
        bestCode = pref.code;
      }
    }
    if (bestCode !== -1) {
      recordPref(bestCode, tripTitle);
    }
  };

  for (const trip of trips || []) {
    const label = trip.title || trip.destination || '';
    const chunks: string[] = [trip.title || '', trip.destination || ''];
    for (const day of trip.days || []) {
      if (day.theme) chunks.push(day.theme);
      for (const item of day.items || []) {
        chunks.push(item.title || '', item.locationName || '', item.address || '');
        if (isValidCoordinate(item.lat, item.lng)) {
          matchCoordToNearestJapanPref(item.lat, item.lng, label);
        }
      }
    }
    for (const mem of trip.memories || []) {
      chunks.push(mem.spotTitle || '', mem.location || '', mem.caption || '');
      if (isValidCoordinate(mem.lat, mem.lng)) {
        matchCoordToNearestJapanPref(mem.lat, mem.lng, label);
      }
    }
    matchTextForPrefAndCastles(chunks.join(' '), label);
    matchCoordToNearestJapanPref(trip.destinationLat, trip.destinationLng, label);
  }

  for (const stamp of manualStamps || []) {
    matchTextForPrefAndCastles(
      `${stamp.destination} ${stamp.countryLabel} ${stamp.note || ''}`,
      stamp.destination
    );
  }

  // Map collected physical stamps to official castle numbers (1..200)
  const physicalStamps = collectPhysicalStamps(trips);
  for (const ps of physicalStamps) {
    if (ps.matchedCastle) {
      visitedCastleNos.add(ps.matchedCastle.no);
      recordPref(ps.matchedCastle.prefCode, ps.tripTitle);
      if (!castleStampMap.has(ps.matchedCastle.no)) {
        castleStampMap.set(ps.matchedCastle.no, ps);
      }
    }
  }

  const visitedCastles = JAPAN_100_CASTLES.filter((c) => visitedCastleNos.has(c.no));
  const visitedZokuCastles = JAPAN_ZOKU_100_CASTLES.filter((c) => visitedCastleNos.has(c.no));
  return { visitedPrefCodes, visitedCastles, visitedZokuCastles, prefTripMap, castleStampMap };
}
