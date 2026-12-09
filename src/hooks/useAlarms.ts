import { useSyncExternalStore } from 'react';

/**
 * 鬧鐘
 * - `time`：'HH:MM'（24 小時制，本地時間）
 * - `days`：重複的星期（0 = 日 … 6 = 六）；空陣列表示只響一次，響完自動關閉
 * - `snoozeUntil`：貪睡到的時間（epoch ms），到時再響一次
 */
export interface Alarm {
  id: string;
  time: string;
  label: string;
  days: number[];
  enabled: boolean;
  snoozeUntil?: number;
}

/** 正在響的鬧鐘 */
export interface RingingAlarm {
  alarmId: string;
  label: string;
  time: string;
  firedAt: number;
}

export const SNOOZE_MINUTES = 5;
const STORAGE_KEY = 'hmi-alarms';
/** 追趕上限：視窗被節流或電腦睡眠很久後，最多回頭檢查 24 小時 */
const MAX_CATCH_UP_MINUTES = 24 * 60;

function load(): Alarm[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

// 全域共用：鬧鐘頁與響鈴元件讀寫同一份，切換頁面也不會遺失
let alarms: Alarm[] = load();
let ringing: RingingAlarm[] = [];
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((l) => l());
}

function setAlarms(next: Alarm[]) {
  alarms = next;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(alarms));
  notify();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function addAlarm(alarm: Omit<Alarm, 'id' | 'enabled'>) {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  setAlarms([...alarms, { ...alarm, id, enabled: true }]);
}

export function updateAlarm(id: string, patch: Partial<Alarm>) {
  setAlarms(alarms.map((a) => (a.id === id ? { ...a, ...patch } : a)));
}

export function removeAlarm(id: string) {
  setAlarms(alarms.filter((a) => a.id !== id));
  ringing = ringing.filter((r) => r.alarmId !== id);
  notify();
}

/** 關閉正在響的鬧鐘 */
export function dismissRinging(alarmId: string) {
  ringing = ringing.filter((r) => r.alarmId !== alarmId);
  notify();
}

/** 貪睡：SNOOZE_MINUTES 分鐘後再響 */
export function snoozeRinging(alarmId: string) {
  updateAlarm(alarmId, { snoozeUntil: Date.now() + SNOOZE_MINUTES * 60_000 });
  dismissRinging(alarmId);
}

/** 測試鈴聲用：不存檔，直接加入響鈴清單 */
export function testRing() {
  ringing = [...ringing, { alarmId: `test-${Date.now()}`, label: '測試鈴聲', time: '--:--', firedAt: Date.now() }];
  notify();
}

export function useAlarms() {
  return useSyncExternalStore(subscribe, () => alarms);
}

export function useRingingAlarms() {
  return useSyncExternalStore(subscribe, () => ringing);
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** 這個鬧鐘下一次響的時間（epoch ms），停用時回傳 null */
export function nextRingTime(alarm: Alarm, now = Date.now()): number | null {
  if (!alarm.enabled) return null;
  const [h, m] = alarm.time.split(':').map(Number);
  let best: number | null = alarm.snoozeUntil && alarm.snoozeUntil > now ? alarm.snoozeUntil : null;
  for (let offset = 0; offset <= 7; offset++) {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    d.setHours(h, m, 0, 0);
    if (d.getTime() <= now) continue;
    if (alarm.days.length > 0 && !alarm.days.includes(d.getDay())) continue;
    if (best === null || d.getTime() < best) best = d.getTime();
    break;
  }
  return best;
}

let lastCheck = Date.now();

/**
 * 檢查 (lastCheck, now] 之間是否有鬧鐘該響。
 * 不是只看「現在幾點幾分」，而是逐分鐘補檢查：視窗在背景時 WebView 會把計時器節流到
 * 最慢每分鐘一次，這樣才不會漏響（最多晚響，不會不響）。
 */
export function checkAlarms(now = Date.now()): RingingAlarm[] {
  const fired: RingingAlarm[] = [];
  const from = Math.max(Math.floor(lastCheck / 60_000) + 1, Math.floor(now / 60_000) - MAX_CATCH_UP_MINUTES);
  const to = Math.floor(now / 60_000);
  const disableOnce: string[] = [];
  const clearSnooze: string[] = [];

  for (const alarm of alarms) {
    if (!alarm.enabled) continue;
    // 貪睡到期
    if (alarm.snoozeUntil && alarm.snoozeUntil > lastCheck && alarm.snoozeUntil <= now) {
      fired.push({ alarmId: alarm.id, label: alarm.label, time: alarm.time, firedAt: now });
      clearSnooze.push(alarm.id);
      continue;
    }
    for (let minute = from; minute <= to; minute++) {
      const d = new Date(minute * 60_000);
      if (hhmm(d) !== alarm.time) continue;
      if (alarm.days.length > 0 && !alarm.days.includes(d.getDay())) continue;
      fired.push({ alarmId: alarm.id, label: alarm.label, time: alarm.time, firedAt: now });
      if (alarm.days.length === 0) disableOnce.push(alarm.id);
      break;
    }
  }
  lastCheck = now;

  if (disableOnce.length > 0 || clearSnooze.length > 0) {
    setAlarms(alarms.map((a) => ({
      ...a,
      enabled: disableOnce.includes(a.id) ? false : a.enabled,
      snoozeUntil: clearSnooze.includes(a.id) ? undefined : a.snoozeUntil,
    })));
  }
  if (fired.length > 0) {
    const already = new Set(ringing.map((r) => r.alarmId));
    ringing = [...ringing, ...fired.filter((f) => !already.has(f.alarmId))];
    notify();
  }
  return fired;
}
