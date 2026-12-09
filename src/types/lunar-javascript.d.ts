// lunar-javascript 沒附型別，只宣告用到的部分
declare module 'lunar-javascript' {
  export class Solar {
    static fromDate(date: Date): Solar;
    getLunar(): Lunar;
    toYmd(): string;
    getYear(): number;
    getMonth(): number;
    getDay(): number;
  }
  export class JieQi {
    getName(): string;
    getSolar(): Solar;
  }
  export class Lunar {
    getYearInGanZhi(): string;
    getYearShengXiao(): string;
    /** 閏月為負數 */
    getMonth(): number;
    getDay(): number;
    getMonthInChinese(): string;
    getDayInChinese(): string;
    /** 當天是節氣時回傳名稱，否則為空字串 */
    getJieQi(): string;
    getNextJieQi(wholeDay?: boolean): JieQi;
  }
}
