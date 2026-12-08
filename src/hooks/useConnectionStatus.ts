import { useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

/**
 * 連線狀態
 * - connected：已連線（綠）
 * - disconnected：未連線（黃）
 * - lost：連線意外中斷（紅）
 */
export type ConnectionStatus = 'connected' | 'disconnected' | 'lost';

/** 有連線狀態的導覽列分頁（對應 route key） */
export type ConnectionName = 'serial' | 'wifi' | 'matlab' | 'ui';

// 全域共用的連線狀態：導覽列與各頁面讀寫同一份，切換頁面也不會遺失
let statuses: Record<ConnectionName, ConnectionStatus> = {
  serial: 'disconnected',
  wifi: 'disconnected',
  matlab: 'disconnected',
  ui: 'disconnected',
};
const listeners = new Set<() => void>();

function setConnectionStatus(name: ConnectionName, status: ConnectionStatus) {
  if (statuses[name] === status) return;
  statuses = { ...statuses, [name]: status };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 讀取全部連線狀態 */
function useConnectionStatuses() {
  return useSyncExternalStore(subscribe, () => statuses);
}

// 監聽 Rust 後端發出的狀態事件（例如 Serial 接收執行緒發生錯誤時會送出 lost）
listen<{ name: ConnectionName; status: ConnectionStatus }>('connection-status', (event) => {
  setConnectionStatus(event.payload.name, event.payload.status);
}).catch(() => {
  // 非 Tauri 環境（例如只用瀏覽器開 pnpm dev）沒有後端，略過
});

// 啟動時向後端查詢目前狀態（例如重新整理頁面時裝置其實仍開著）
// （wifi 圓點由 App.tsx 依 WebSocket 狀態設定，不需查詢）
const initialChecks: [ConnectionName, string][] = [
  ['serial', 'wsfdcan_check_open'],
  ['matlab', 'matlab_check_open'],
];
for (const [name, command] of initialChecks) {
  invoke<boolean>(command)
    .then((isOpen) => { if (isOpen) setConnectionStatus(name, 'connected'); })
    .catch(() => {});
}

export { useConnectionStatuses, setConnectionStatus };
