import { useSyncExternalStore } from 'react';
import { listen } from '@tauri-apps/api/event';

/** 歷史保留時間（毫秒） */
export const MOTOR_HISTORY_MS = 60_000;
/** 0x100 回傳頻率 20Hz，每幀間隔 50ms（同一批收到多幀時用來回推時間） */
const FRAME_INTERVAL_MS = 50;

/** 0x100 馬達資料（左馬達），格式見 src-tauri/src/connection/wsfdcan/格式.md */
export interface MotorSample {
  t: number; // 接收時間（ms，Date.now()）
  tick: number;
  rpmRef: number;
  rpmFbk: number;
  idRef: number;
  idFbk: number;
  iqRef: number;
  iqFbk: number;
}

// 模組層級 store：不在數據頁時也會持續記錄，切換頁面不會遺失
let samples: MotorSample[] = [];
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function clearMotorHistory() {
  samples = [];
  notify();
}

/** 解析 0x100 資料（big-endian），長度不足 28 bytes 回傳 null */
function parseMotorFrame(hex: string, t: number): MotorSample | null {
  const bytes = hex.split(' ').filter(Boolean).map((b) => parseInt(b, 16));
  if (bytes.length < 28) return null;
  const view = new DataView(Uint8Array.from(bytes).buffer);
  return {
    t,
    tick: view.getUint32(0, false),
    rpmRef: view.getFloat32(4, false),
    rpmFbk: view.getFloat32(8, false),
    idRef: view.getFloat32(12, false),
    idFbk: view.getFloat32(16, false),
    iqRef: view.getFloat32(20, false),
    iqFbk: view.getFloat32(24, false),
  };
}

// 對應 Rust 端 wsfdcan::CanFdMessage
interface CanFdMessage {
  can_id: string; // 十六進位字串，例如 "100"
  data: string; // 以空白分隔的十六進位字串
  length: number;
}

listen<CanFdMessage[]>('wsfdcan-response', (event) => {
  const frames = event.payload.filter((f) => parseInt(f.can_id, 16) === 0x100);
  if (frames.length === 0) return;

  const now = Date.now();
  const added: MotorSample[] = [];
  frames.forEach((f, i) => {
    // 最後一幀時間為 now，前面的依 20Hz 往回推
    const sample = parseMotorFrame(f.data, now - (frames.length - 1 - i) * FRAME_INTERVAL_MS);
    if (sample) added.push(sample);
  });
  if (added.length === 0) return;

  const cutoff = now - MOTOR_HISTORY_MS;
  const start = samples.findIndex((s) => s.t >= cutoff);
  samples = [...(start < 0 ? [] : samples.slice(start)), ...added];
  notify();
}).catch(() => {
  // 非 Tauri 環境（瀏覽器 pnpm dev）沒有後端，略過
});

/** 讀取最近 60 秒的 0x100 馬達資料 */
function useMotorHistory() {
  return useSyncExternalStore(subscribe, () => samples);
}

export { useMotorHistory, clearMotorHistory };
