import { useSyncExternalStore } from 'react';

/** 通道工作模式：normal 正常收發、listenOnly 只聽（只收不發、不回 ACK） */
export type CanChannelMode = 'normal' | 'listenOnly';

/** USB-CAN-FD 裝置設定，對應後端 FdCanDeviceConfig */
export interface CanDeviceConfig {
  /** 裝置型號代碼，USBCANFD-200U = 41 */
  deviceType: number;
  /** 同型號多台時的編號，從 0 開始 */
  deviceIndex: number;
  /** 通道 0 = CAN0、1 = CAN1 */
  channel: number;
  /** 仲裁段波特率 (bps) */
  abitBaud: number;
  /** 資料段波特率 (bps) */
  dbitBaud: number;
  /** 工作模式 */
  mode: CanChannelMode;
}

export const DEVICE_TYPE_OPTIONS = [{ value: 41, label: 'USBCANFD-200U' }];
export const DEVICE_INDEX_OPTIONS = [0, 1, 2, 3];
export const CHANNEL_OPTIONS = [0, 1];
export const ABIT_BAUD_OPTIONS = [125_000, 250_000, 500_000, 800_000, 1_000_000];
export const MODE_OPTIONS: { value: CanChannelMode; label: string }[] = [
  { value: 'normal', label: '正常' },
  { value: 'listenOnly', label: '只聽' },
];
export const DBIT_BAUD_OPTIONS = [1_000_000, 2_000_000, 4_000_000, 5_000_000];

export const DEFAULT_CAN_DEVICE_CONFIG: CanDeviceConfig = {
  deviceType: 41,
  deviceIndex: 0,
  channel: 0,
  abitBaud: 1_000_000,
  dbitBaud: 5_000_000,
  mode: 'normal',
};

/** 1000000 → "1M"、500000 → "500k" */
export const formatBaud = (bps: number) =>
  bps >= 1_000_000 ? `${bps / 1_000_000}M` : `${bps / 1000}k`;

const STORAGE_KEY = 'canDeviceConfig';

// 全域共用：「裝置設定」卡片修改，按 Conn 時讀取；存在 localStorage，重開程式保留
function load(): CanDeviceConfig {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
    return { ...DEFAULT_CAN_DEVICE_CONFIG, ...saved };
  } catch {
    return DEFAULT_CAN_DEVICE_CONFIG;
  }
}

let config = load();
const listeners = new Set<() => void>();

export function setCanDeviceConfig(patch: Partial<CanDeviceConfig>) {
  config = { ...config, ...patch };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  listeners.forEach((listener) => listener());
}

export function resetCanDeviceConfig() {
  setCanDeviceConfig(DEFAULT_CAN_DEVICE_CONFIG);
}

/** 非 React 環境讀取目前設定 */
export function getCanDeviceConfig() {
  return config;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCanDeviceConfig() {
  return useSyncExternalStore(subscribe, () => config);
}
