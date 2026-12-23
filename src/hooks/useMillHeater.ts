import { useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';

// ─── Mill 米爾 WIFI 暖氣（Gen 3 本地 API）連線狀態 ───
// 放在模組層級：切換頁面不會斷線，輪詢在背景持續進行

/** `/control-status` 回傳（欄位依韌體可能缺漏，全部當選用） */
export interface MillControlStatus {
  /** 室溫（已套用 offset） */
  ambient_temperature?: number;
  /** 感測器原始室溫（未套用 offset） */
  raw_ambient_temperature?: number;
  set_temperature?: number;
  current_power?: number;
  /** PID 控制量 0–100% */
  control_signal?: number;
  /** 目前是否正在加熱（不是電源開關） */
  switched_on?: boolean;
  /** "No lock" | "Child lock" | "Commercial lock" */
  lock_active?: string;
  open_window_active_now?: boolean;
  connected_to_cloud?: boolean;
  /** "Off" | "Weekly program" | "Independent device" | "Control individually" */
  operation_mode?: string;
}

/** `/status` 回傳 */
export interface MillDeviceStatus {
  name?: string;
  version?: string;
  mac_address?: string;
}

export interface MillHeaterState {
  /** 目前連線中的 IP；null 表示未連線 */
  ip: string | null;
  device: MillDeviceStatus | null;
  status: MillControlStatus | null;
  powerLevel: number | null;
  /** 溫度校正 offset（°C） */
  offset: number | null;
  busy: boolean;
  error: string | null;
  lastUpdate: Date | null;
}

/** 固定每 1 分鐘抓一次狀態 */
export const MILL_POLL_MS = 60_000;
const IP_KEY = 'mill.ip';

const millRequest = <T>(ip: string, method: 'GET' | 'POST', path: string, payload?: unknown) =>
  invoke<T>('mill_request', { ip, method, path, payload: payload ?? null });

const initial: MillHeaterState = {
  ip: null,
  device: null,
  status: null,
  powerLevel: null,
  offset: null,
  busy: false,
  error: null,
  lastUpdate: null,
};

let state = initial;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

const update = (patch: Partial<MillHeaterState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export const useMillHeater = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );

/** 上次連線成功的 IP（四段字串） */
export const loadMillIp = () => {
  const parts = localStorage.getItem(IP_KEY)?.split('.') ?? [];
  return parts.length === 4 ? parts : ['192', '168', '0', ''];
};

/** 讀 `/control-status` */
export async function refreshMill() {
  const target = state.ip;
  if (!target) return;
  try {
    const s = await millRequest<MillControlStatus>(target, 'GET', 'control-status');
    if (state.ip !== target) return;
    update({ status: s, lastUpdate: new Date(), error: null });
  } catch (e) {
    if (state.ip === target) update({ error: String(e) });
  }
}

/** 讀取功率檔位與溫度 offset（不一定支援，失敗就維持未知） */
export async function refreshMillSettings() {
  const target = state.ip;
  if (!target) return;
  const [power, offset] = await Promise.allSettled([
    millRequest<{ heating_level_percentage?: number; value?: number }>(
      target,
      'GET',
      'oil-heater-power',
    ),
    millRequest<{ value?: number }>(target, 'GET', 'temperature-calibration-offset'),
  ]);
  if (state.ip !== target) return;
  const patch: Partial<MillHeaterState> = {};
  if (power.status === 'fulfilled') {
    // 文件表格寫 heating_level_percentage，範例卻是 value，兩個都接受
    const v = power.value?.heating_level_percentage ?? power.value?.value;
    if (typeof v === 'number') patch.powerLevel = v;
  }
  if (offset.status === 'fulfilled' && typeof offset.value?.value === 'number') {
    patch.offset = offset.value.value;
  }
  update(patch);
}

export async function connectMill(ip: string) {
  update({ busy: true, error: null });
  try {
    const device = await millRequest<MillDeviceStatus>(ip, 'GET', 'status');
    localStorage.setItem(IP_KEY, ip);
    update({ ...initial, ip, device });
    await Promise.all([refreshMill(), refreshMillSettings()]);
    if (timer) clearInterval(timer);
    timer = setInterval(refreshMill, MILL_POLL_MS);
  } catch (e) {
    update({ busy: false, error: String(e) });
  }
}

export function disconnectMill() {
  if (timer) clearInterval(timer);
  timer = null;
  update(initial);
}

/** 送出 POST 指令，成功後立即刷新狀態 */
async function send(path: string, payload: unknown, patch?: Partial<MillHeaterState>) {
  const target = state.ip;
  if (!target) return;
  update({ busy: true });
  try {
    await millRequest(target, 'POST', path, payload);
    if (patch) update(patch);
    await refreshMill();
  } catch (e) {
    update({ error: String(e) });
  } finally {
    update({ busy: false });
  }
}

/** 開機 = 個別控制模式；關機 = "Off"（官方文件的大小寫，不是 "OFF"） */
export const setMillPower = (on: boolean) =>
  send('operation-mode', { mode: on ? 'Control individually' : 'Off' });

export const setMillTemperature = (value: number) =>
  send('set-temperature', { type: 'Normal', value });

export const setMillPowerLevel = (value: number) =>
  send('oil-heater-power', { heating_level_percentage: value }, { powerLevel: value });

export const setMillOffset = (value: number) =>
  send('temperature-calibration-offset', { value }, { offset: value });

export const setMillChildLock = (value: boolean) => send('child-lock', { value });
