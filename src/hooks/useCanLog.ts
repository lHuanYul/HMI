import { useSyncExternalStore } from 'react';
import { listen } from '@tauri-apps/api/event';

/** 收發紀錄最多保留的行數 */
const MAX_LINES = 100;

// 全域共用的 CAN 收發紀錄：「連接」頁（Open/Close）與「CAN」頁共用，
// 切換頁面不會遺失，且不在 CAN 頁時也會持續記錄收到的訊框
let lines: string[] = [];
let snapshot = '';
const listeners = new Set<() => void>();

/** 新增一或多行紀錄（字串中的換行會拆成多行） */
function appendCanLog(message: string) {
  lines = [...lines, ...message.split('\n')].slice(-MAX_LINES);
  snapshot = lines.join('\n');
  listeners.forEach((listener) => listener());
}

function clearCanLog() {
  lines = [];
  snapshot = '';
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 讀取完整紀錄（以換行分隔） */
function useCanLog() {
  return useSyncExternalStore(subscribe, () => snapshot);
}

/** 讀取最後一行紀錄 */
function useLastCanLog() {
  return useSyncExternalStore(subscribe, () => lines[lines.length - 1] ?? '');
}

// 對應 Rust 端 wsfdcan::CanFdMessage
interface CanFdMessage {
  can_id: string;  // 十六進位字串，例如 "140"
  data: string;    // 以空白分隔的十六進位字串，例如 "FF 00"
  length: number;
}

// Rust 每次送出一批訊框
listen<CanFdMessage[]>('wsfdcan-response', (event) => {
  if (event.payload.length === 0) return;
  appendCanLog(
    event.payload
      .map(({ can_id, data }) => `[RX] ID: ${can_id.padStart(4, '0')} | Data: ${data}`)
      .join('\n'),
  );
}).catch(() => {
  // 非 Tauri 環境（瀏覽器 pnpm dev）沒有後端，略過
});

export { useCanLog, useLastCanLog, appendCanLog, clearCanLog };
