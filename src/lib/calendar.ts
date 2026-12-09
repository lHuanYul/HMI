import { Solar } from 'lunar-javascript';

/** lunar-javascript 輸出簡體，轉成繁體（只涵蓋會出現的字） */
const TRAD: Record<string, string> = {
  腊: '臘', 闰: '閏', 马: '馬', 鸡: '雞', 龙: '龍', 猪: '豬',
  惊: '驚', 蛰: '蟄', 谷: '穀', 满: '滿', 种: '種', 处: '處',
};
const trad = (s: string) => s.replace(/./g, (c) => TRAD[c] ?? c);

export interface Holiday {
  name: string;
  /** 國定放假日 */
  off: boolean;
}

export interface CalendarInfo {
  /** 例：丙午馬年 冬月初一 */
  lunar: string;
  /** 當天的節氣，沒有則為 null */
  jieqi: string | null;
  /** 下一個節氣與剩餘天數 */
  nextJieqi: { name: string; days: number };
  /** 當天的節日 / 國定假日（台灣） */
  holidays: Holiday[];
}

// 國曆節日（台灣），key = 'M-D'
const SOLAR_HOLIDAYS: Record<string, Holiday> = {
  '1-1': { name: '元旦', off: true },
  '2-14': { name: '情人節', off: false },
  '2-28': { name: '和平紀念日', off: true },
  '3-8': { name: '婦女節', off: false },
  '3-12': { name: '植樹節', off: false },
  '4-4': { name: '兒童節', off: true },
  '5-1': { name: '勞動節', off: true },
  '8-8': { name: '父親節', off: false },
  '9-3': { name: '軍人節', off: false },
  '9-28': { name: '教師節', off: true },
  '10-10': { name: '國慶日', off: true },
  '10-25': { name: '光復節', off: true },
  '11-12': { name: '國父誕辰紀念日', off: false },
  '12-25': { name: '行憲紀念日', off: true },
};

// 農曆節日，key = '月-日'（不含閏月）
const LUNAR_HOLIDAYS: Record<string, Holiday> = {
  '1-1': { name: '春節', off: true },
  '1-2': { name: '春節', off: true },
  '1-3': { name: '春節', off: true },
  '1-15': { name: '元宵節', off: false },
  '5-5': { name: '端午節', off: true },
  '7-7': { name: '七夕', off: false },
  '7-15': { name: '中元節', off: false },
  '8-15': { name: '中秋節', off: true },
  '9-9': { name: '重陽節', off: false },
  '12-8': { name: '臘八節', off: false },
  '12-16': { name: '尾牙', off: false },
};

const DAY_MS = 86_400_000;
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** 計算某天的農曆、節氣與節日 */
export function getCalendarInfo(date: Date): CalendarInfo {
  const day = midnight(date);
  const lunar = Solar.fromDate(day).getLunar();
  const lm = lunar.getMonth();
  const ld = lunar.getDay();

  const jieqiRaw = lunar.getJieQi();
  const jieqi = jieqiRaw ? trad(jieqiRaw) : null;

  const next = lunar.getNextJieQi();
  const ns = next.getSolar();
  const nextDate = new Date(ns.getYear(), ns.getMonth() - 1, ns.getDay());
  const nextJieqi = {
    name: trad(next.getName()),
    days: Math.round((nextDate.getTime() - day.getTime()) / DAY_MS),
  };

  const holidays: Holiday[] = [];
  const push = (h?: Holiday) => h && !holidays.some((x) => x.name === h.name) && holidays.push(h);

  push(SOLAR_HOLIDAYS[`${day.getMonth() + 1}-${day.getDate()}`]);
  // 母親節：五月第二個星期日
  if (day.getMonth() === 4 && day.getDay() === 0 && day.getDate() > 7 && day.getDate() <= 14) {
    push({ name: '母親節', off: false });
  }
  if (lm > 0) push(LUNAR_HOLIDAYS[`${lm}-${ld}`]);
  // 除夕：明天是正月初一
  const tomorrow = Solar.fromDate(new Date(day.getTime() + DAY_MS + 3_600_000)).getLunar();
  if (tomorrow.getMonth() === 1 && tomorrow.getDay() === 1) push({ name: '除夕', off: true });
  if (jieqi === '清明') push({ name: '清明節', off: true });
  if (jieqi === '冬至') push({ name: '冬至', off: false });

  return {
    lunar: `${lunar.getYearInGanZhi()}${trad(lunar.getYearShengXiao())}年 ${trad(lunar.getMonthInChinese())}月${lunar.getDayInChinese()}`,
    jieqi,
    nextJieqi,
    holidays,
  };
}

/** 依日期快取，時鐘每秒重繪時不必重算 */
let cache: { key: string; info: CalendarInfo } | null = null;
export function getCalendarInfoCached(date: Date): CalendarInfo {
  const key = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
  if (cache?.key !== key) cache = { key, info: getCalendarInfo(date) };
  return cache.info;
}
