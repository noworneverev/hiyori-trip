import { Trip } from '../types/itinerary';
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
  { code: 33, region: 'chugoku', nameZh: '岡山', nameEn: 'Okayama', lat: 34.662, lng: 133.934, keywords: ['岡山', '仓敷', '倉敷', '備中松山', '後樂園', '吉備津', '津山', 'okayama', 'kurashiki'] },
  { code: 34, region: 'chugoku', nameZh: '廣島', nameEn: 'Hiroshima', lat: 34.397, lng: 132.46, keywords: ['廣島', '广岛', '宮島', '嚴島', '尾道', '吳市', '福山', 'hiroshima', 'miyajima', 'onomichi'] },
  { code: 35, region: 'chugoku', nameZh: '山口', nameEn: 'Yamaguchi', lat: 34.186, lng: 131.471, keywords: ['山口', '下關', '岩國', '錦帶橋', '萩市', '角島', '湯田溫泉', '秋芳洞', 'yamaguchi', 'shimonoseki', 'iwakuni', 'hagi'] },
  // Shikoku (4)
  { code: 36, region: 'shikoku', nameZh: '德島', nameEn: 'Tokushima', lat: 34.066, lng: 134.559, keywords: ['德島', '徳島', '鳴門', '祖谷', 'tokushima', 'naruto'] },
  { code: 37, region: 'shikoku', nameZh: '香川', nameEn: 'Kagawa', lat: 34.34, lng: 134.043, keywords: ['香川', '高松', '小豆島', '直島', '金刀比羅宮', '丸龜', 'kagawa', 'takamatsu', 'naoshima'] },
  { code: 38, region: 'shikoku', nameZh: '愛媛', nameEn: 'Ehime', lat: 33.842, lng: 132.766, keywords: ['愛媛', '松山', '道後溫泉', '今治', '宇和島', '大洲', 'ehime', 'matsuyama', 'dogo'] },
  { code: 39, region: 'shikoku', nameZh: '高知', nameEn: 'Kochi', lat: 33.56, lng: 133.531, keywords: ['高知', '四萬十川', '桂濱', 'kochi'] },
  // Kyushu & Okinawa (8)
  { code: 40, region: 'kyushu', nameZh: '福岡', nameEn: 'Fukuoka', lat: 33.606, lng: 130.418, keywords: ['福岡', '博多', '天神', '太宰府', '門司港', '小倉', '柳川', 'fukuoka', 'hakata'] },
  { code: 41, region: 'kyushu', nameZh: '佐賀', nameEn: 'Saga', lat: 33.249, lng: 130.299, keywords: ['佐賀', '嬉野', '武雄', '唐津', '有田', '吉野里', 'saga'] },
  { code: 42, region: 'kyushu', nameZh: '長崎', nameEn: 'Nagasaki', lat: 32.745, lng: 129.874, keywords: ['長崎', '豪斯登堡', '佐世保', '雲仙', '平戶', '島原', 'nagasaki'] },
  { code: 43, region: 'kyushu', nameZh: '熊本', nameEn: 'Kumamoto', lat: 32.79, lng: 130.742, keywords: ['熊本', '阿蘇', '黑川溫泉', '天草', '人吉', 'kumamoto', 'aso'] },
  { code: 44, region: 'kyushu', nameZh: '大分', nameEn: 'Oita', lat: 33.238, lng: 131.613, keywords: ['大分', '別府', '由布院', '湯布院', '日田', '杵築', 'oita', 'beppu', 'yufuin'] },
  { code: 45, region: 'kyushu', nameZh: '宮崎', nameEn: 'Miyazaki', lat: 31.911, lng: 131.424, keywords: ['宮崎', '高千穗', '青島', '鵜戶神宮', 'miyazaki', 'takachiho'] },
  { code: 46, region: 'kyushu', nameZh: '鹿兒島', nameEn: 'Kagoshima', lat: 31.56, lng: 130.558, keywords: ['鹿兒島', '鹿児島', '櫻島', '指宿', '屋久島', '霧島', 'kagoshima', 'yakushima'] },
  { code: 47, region: 'kyushu', nameZh: '沖繩', nameEn: 'Okinawa', lat: 26.212, lng: 127.681, keywords: ['沖繩', '冲绳', '那霸', '石垣島', '宮古島', '首里', '美ら海', 'okinawa', 'naha', 'ishigaki'] },
];

export interface JapanCastleDef {
  no: number; // Official Japan 100 Famous Castles number (1..100)
  nameZh: string;
  prefCode: number;
  aliases?: string[];
}

export const JAPAN_100_CASTLES: JapanCastleDef[] = [
  { no: 1, nameZh: '根室半島チャシ跡群', prefCode: 1, aliases: ['根室半島'] },
  { no: 2, nameZh: '五稜郭', prefCode: 1, aliases: ['Goryokaku'] },
  { no: 3, nameZh: '松前城', prefCode: 1 },
  { no: 4, nameZh: '弘前城', prefCode: 2, aliases: ['Hirosaki Castle'] },
  { no: 5, nameZh: '根城', prefCode: 2 },
  { no: 6, nameZh: '盛岡城', prefCode: 3 },
  { no: 7, nameZh: '多賀城', prefCode: 4 },
  { no: 8, nameZh: '仙台城', prefCode: 4, aliases: ['青葉城'] },
  { no: 9, nameZh: '久保田城', prefCode: 5 },
  { no: 10, nameZh: '山形城', prefCode: 6 },
  { no: 11, nameZh: '二本松城', prefCode: 7 },
  { no: 12, nameZh: '會津若松城', prefCode: 7, aliases: ['鶴城', '鶴ヶ城', '若松城'] },
  { no: 13, nameZh: '白河小峰城', prefCode: 7, aliases: ['小峰城'] },
  { no: 14, nameZh: '水戶城', prefCode: 8 },
  { no: 15, nameZh: '足利氏館', prefCode: 9, aliases: ['鑁阿寺'] },
  { no: 16, nameZh: '箕輪城', prefCode: 10 },
  { no: 17, nameZh: '金山城', prefCode: 10 },
  { no: 18, nameZh: '鉢形城', prefCode: 11 },
  { no: 19, nameZh: '川越城', prefCode: 11 },
  { no: 20, nameZh: '佐倉城', prefCode: 12 },
  { no: 21, nameZh: '江戶城', prefCode: 13, aliases: ['江戸城', '皇居東御苑'] },
  { no: 22, nameZh: '八王子城', prefCode: 13 },
  { no: 23, nameZh: '小田原城', prefCode: 14, aliases: ['Odawara Castle'] },
  { no: 24, nameZh: '武田氏館', prefCode: 19, aliases: ['武田神社'] },
  { no: 25, nameZh: '甲府城', prefCode: 19 },
  { no: 26, nameZh: '松代城', prefCode: 20 },
  { no: 27, nameZh: '上田城', prefCode: 20 },
  { no: 28, nameZh: '小諸城', prefCode: 20 },
  { no: 29, nameZh: '松本城', prefCode: 20, aliases: ['Matsumoto Castle'] },
  { no: 30, nameZh: '高遠城', prefCode: 20 },
  { no: 31, nameZh: '新發田城', prefCode: 15, aliases: ['新発田城'] },
  { no: 32, nameZh: '春日山城', prefCode: 15 },
  { no: 33, nameZh: '高岡城', prefCode: 16 },
  { no: 34, nameZh: '七尾城', prefCode: 17 },
  { no: 35, nameZh: '金澤城', prefCode: 17, aliases: ['金沢城', 'Kanazawa Castle'] },
  { no: 36, nameZh: '丸岡城', prefCode: 18, aliases: ['Maruoka Castle'] },
  { no: 37, nameZh: '一乘谷城', prefCode: 18, aliases: ['一乗谷'] },
  { no: 38, nameZh: '岩村城', prefCode: 21 },
  { no: 39, nameZh: '岐阜城', prefCode: 21, aliases: ['Gifu Castle'] },
  { no: 40, nameZh: '山中城', prefCode: 22 },
  { no: 41, nameZh: '駿府城', prefCode: 22 },
  { no: 42, nameZh: '掛川城', prefCode: 22 },
  { no: 43, nameZh: '犬山城', prefCode: 23, aliases: ['Inuyama Castle'] },
  { no: 44, nameZh: '名古屋城', prefCode: 23, aliases: ['Nagoya Castle'] },
  { no: 45, nameZh: '岡崎城', prefCode: 23 },
  { no: 46, nameZh: '長篠城', prefCode: 23 },
  { no: 47, nameZh: '伊賀上野城', prefCode: 24 },
  { no: 48, nameZh: '松阪城', prefCode: 24 },
  { no: 49, nameZh: '小谷城', prefCode: 25 },
  { no: 50, nameZh: '彥根城', prefCode: 25, aliases: ['彦根城', 'Hikone Castle'] },
  { no: 51, nameZh: '安土城', prefCode: 25 },
  { no: 52, nameZh: '觀音寺城', prefCode: 25, aliases: ['観音寺城'] },
  { no: 53, nameZh: '二條城', prefCode: 26, aliases: ['二条城', 'Nijo Castle'] },
  { no: 54, nameZh: '大阪城', prefCode: 27, aliases: ['Osaka Castle'] },
  { no: 55, nameZh: '千早城', prefCode: 27 },
  { no: 56, nameZh: '竹田城', prefCode: 28 },
  { no: 57, nameZh: '篠山城', prefCode: 28 },
  { no: 58, nameZh: '明石城', prefCode: 28 },
  { no: 59, nameZh: '姬路城', prefCode: 28, aliases: ['姫路城', 'Himeji Castle'] },
  { no: 60, nameZh: '赤穗城', prefCode: 28, aliases: ['赤穂城'] },
  { no: 61, nameZh: '高取城', prefCode: 29 },
  { no: 62, nameZh: '和歌山城', prefCode: 30 },
  { no: 63, nameZh: '鳥取城', prefCode: 31 },
  { no: 64, nameZh: '松江城', prefCode: 32, aliases: ['Matsue Castle'] },
  { no: 65, nameZh: '月山富田城', prefCode: 32 },
  { no: 66, nameZh: '津和野城', prefCode: 32 },
  { no: 67, nameZh: '津山城', prefCode: 33 },
  { no: 68, nameZh: '備中松山城', prefCode: 33, aliases: ['Bitchu Matsuyama'] },
  { no: 69, nameZh: '鬼之城', prefCode: 33, aliases: ['鬼ノ城', '鬼城'] },
  { no: 70, nameZh: '岡山城', prefCode: 33, aliases: ['Okayama Castle'] },
  { no: 71, nameZh: '福山城', prefCode: 34 },
  { no: 72, nameZh: '吉田郡山城', prefCode: 34 },
  { no: 73, nameZh: '廣島城', prefCode: 34, aliases: ['広島城', 'Hiroshima Castle'] },
  { no: 74, nameZh: '岩國城', prefCode: 35, aliases: ['岩国城', 'Iwakuni Castle'] },
  { no: 75, nameZh: '萩城', prefCode: 35, aliases: ['Hagi Castle'] },
  { no: 76, nameZh: '德島城', prefCode: 36, aliases: ['徳島城'] },
  { no: 77, nameZh: '高松城', prefCode: 37 },
  { no: 78, nameZh: '丸龜城', prefCode: 37, aliases: ['丸亀城'] },
  { no: 79, nameZh: '今治城', prefCode: 38 },
  { no: 80, nameZh: '湯築城', prefCode: 38 },
  { no: 81, nameZh: '松山城', prefCode: 38, aliases: ['伊予松山城'] },
  { no: 82, nameZh: '大洲城', prefCode: 38 },
  { no: 83, nameZh: '宇和島城', prefCode: 38 },
  { no: 84, nameZh: '高知城', prefCode: 39, aliases: ['Kochi Castle'] },
  { no: 85, nameZh: '福岡城', prefCode: 40 },
  { no: 86, nameZh: '大野城', prefCode: 40 },
  { no: 87, nameZh: '名護屋城', prefCode: 41 },
  { no: 88, nameZh: '吉野里', prefCode: 41, aliases: ['吉野ヶ里'] },
  { no: 89, nameZh: '佐賀城', prefCode: 41 },
  { no: 90, nameZh: '平戶城', prefCode: 42, aliases: ['平戸城'] },
  { no: 91, nameZh: '島原城', prefCode: 42 },
  { no: 92, nameZh: '熊本城', prefCode: 43, aliases: ['Kumamoto Castle'] },
  { no: 93, nameZh: '人吉城', prefCode: 43 },
  { no: 94, nameZh: '大分府內城', prefCode: 44, aliases: ['府內城', '府内城'] },
  { no: 95, nameZh: '岡城', prefCode: 44 },
  { no: 96, nameZh: '飫肥城', prefCode: 45 },
  { no: 97, nameZh: '鹿兒島城', prefCode: 46, aliases: ['鶴丸城', '鹿児島城'] },
  { no: 98, nameZh: '今歸仁城', prefCode: 47, aliases: ['今帰仁城'] },
  { no: 99, nameZh: '中城城', prefCode: 47 },
  { no: 100, nameZh: '首里城', prefCode: 47, aliases: ['Shuri Castle'] },
];

export interface JapanCollectionResult {
  visitedPrefCodes: Set<number>;
  visitedCastles: JapanCastleDef[];
  prefTripMap: Map<number, string[]>;
}

/**
 * Automatically lights up visited Japanese 47 Prefectures & 100 Famous Castles
 * from the user's trips (destinations, day themes, itinerary spots, coordinates, memories)
 * and manual passport stamps — requiring zero duplicate data entry.
 */
export function computeJapanCollection(
  trips: Trip[],
  manualStamps: ManualPassportStamp[] = []
): JapanCollectionResult {
  const visitedPrefCodes = new Set<number>();
  const prefTripMap = new Map<number, string[]>();
  const visitedCastleNos = new Set<number>();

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
    // Disambiguate Bitchu Matsuyama (Okayama) from Ehime's Matsuyama before checking Ehime prefecture keywords
    const lowerWithoutBitchu = lower.replace(/備中松山/g, '').replace(/bitchu\s*matsuyama/g, '');

    for (const pref of JAPAN_47_PREFECTURES) {
      const targetText = pref.code === 38 ? lowerWithoutBitchu : lower;
      if (pref.keywords.some((kw) => targetText.includes(kw.toLowerCase()))) {
        recordPref(pref.code, tripTitle);
      }
    }

    for (const castle of JAPAN_100_CASTLES) {
      if (visitedCastleNos.has(castle.no)) continue;
      // Avoid matching "備中松山城" as Ehime's #81 "松山城"
      if (castle.no === 81) {
        const cleaned = rawText.replace(/備中松山城/g, '');
        if (cleaned.includes('松山城') || cleaned.includes('伊予松山城')) {
          visitedCastleNos.add(81);
          recordPref(castle.prefCode, tripTitle);
        }
        continue;
      }
      const names = [castle.nameZh, ...(castle.aliases || [])];
      if (names.some((n) => lower.includes(n.toLowerCase()))) {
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

  const visitedCastles = JAPAN_100_CASTLES.filter((c) => visitedCastleNos.has(c.no));
  return { visitedPrefCodes, visitedCastles, prefTripMap };
}
