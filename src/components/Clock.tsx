import { useEffect, useState, useSyncExternalStore, type FC } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { emit, listen } from '@tauri-apps/api/event';
import { Window } from '@tauri-apps/api/window';
import { getCalendarInfoCached } from '@/lib/calendar';

export const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
export const pad = (n: number) => String(n).padStart(2, '0');

/** 每秒更新的目前時間 */
export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

// ─── localStorage 設定：同一視窗用 listener、其他視窗靠 storage 事件同步 ───

function createSetting<T>(key: string, parse: (raw: string | null) => T, format: (v: T) => string) {
  const listeners = new Set<() => void>();
  // useSyncExternalStore 需要穩定的快照：raw 字串沒變就回傳同一個值
  let lastRaw: string | null | undefined;
  let lastVal: T;
  const get = () => {
    const raw = localStorage.getItem(key);
    if (raw !== lastRaw) {
      lastRaw = raw;
      lastVal = parse(raw);
    }
    return lastVal;
  };
  const set = (v: T) => {
    localStorage.setItem(key, format(v));
    listeners.forEach((l) => l());
  };
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) listener();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      listeners.delete(listener);
      window.removeEventListener('storage', onStorage);
    };
  };
  const use = () => useSyncExternalStore(subscribe, get);
  return { get, set, use };
}

const percent = (fallback: number, min = 0) => (raw: string | null) => {
  const v = Number(raw);
  return raw !== null && Number.isFinite(v) ? Math.min(100, Math.max(min, v)) : fallback;
};
const clampPct = (min: number) => (v: number) => String(Math.round(Math.min(100, Math.max(min, v))));

export type ClockMode = 'digital' | 'analog';

/** 時鐘模式（數位 / 圓形），主視窗、浮動、全螢幕共用 */
const modeSetting = createSetting<ClockMode>(
  'hmi-clock-mode',
  (r) => (r === 'analog' ? 'analog' : 'digital'),
  (v) => v,
);
export const useClockMode = modeSetting.use;
export const setClockMode = modeSetting.set;

/** 浮動時鐘背景不透明度 0–100 */
const opacitySetting = createSetting('hmi-clock-float-opacity', percent(50), clampPct(0));
export const useFloatOpacity = opacitySetting.use;
export const setFloatOpacity = opacitySetting.set;

/** 全螢幕時鐘亮度 5–100 */
const brightnessSetting = createSetting('hmi-clock-brightness', percent(100, 5), clampPct(5));
export const useClockBrightness = brightnessSetting.use;
export const setClockBrightness = brightnessSetting.set;

/** 全螢幕時副螢幕是否全黑 */
const blackoutSetting = createSetting('hmi-clock-blackout', (r) => r !== '0', (v) => (v ? '1' : '0'));
export const useBlackout = blackoutSetting.use;

// ─── 後端狀態旗標：invoke 取初值、listen 事件更新 ───

function useBackendFlag(getCmd: string, event: string) {
  const [value, setValue] = useState(false);
  useEffect(() => {
    let alive = true;
    invoke<boolean>(getCmd)
      .then((v) => alive && setValue(v))
      .catch(console.error);
    const un = listen<boolean>(event, (e) => setValue(e.payload));
    return () => {
      alive = false;
      un.then((f) => f());
    };
  }, [getCmd, event]);
  return value;
}

// ─── 浮動時鐘：顯示開關、點擊穿透（鎖定） ───

const FLOAT_LABEL = 'clock-float';
const FLOAT_EVENT = 'clock-float-visible';
const FLOAT_KEY = 'hmi-clock-float';
const LOCK_KEY = 'hmi-clock-float-locked';

/** 顯示 / 隱藏浮動時鐘，並通知所有視窗 */
export async function setFloatClockVisible(visible: boolean) {
  localStorage.setItem(FLOAT_KEY, visible ? '1' : '0');
  const win = await Window.getByLabel(FLOAT_LABEL);
  if (!win) return;
  if (visible) {
    await win.show();
    await win.setAlwaysOnTop(true);
  } else {
    await win.hide();
  }
  await emit(FLOAT_EVENT, visible);
}

/** 鎖定 = 滑鼠點擊穿透浮動時鐘（鎖定時按住 Ctrl 移到時鐘上可暫時操作） */
export async function setFloatLocked(locked: boolean) {
  localStorage.setItem(LOCK_KEY, locked ? '1' : '0');
  await invoke('clock_float_set_locked', { locked });
}

export const useFloatLocked = () => useBackendFlag('clock_float_get_locked', 'clock-float-locked');

/** 主視窗啟動時呼叫：還原上次的浮動時鐘開關與鎖定 */
export function restoreFloatClock() {
  if (localStorage.getItem(LOCK_KEY) === '1') setFloatLocked(true).catch(console.error);
  if (localStorage.getItem(FLOAT_KEY) === '1') setFloatClockVisible(true).catch(console.error);
}

/** 浮動時鐘目前是否顯示 */
export function useFloatClockVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let alive = true;
    Window.getByLabel(FLOAT_LABEL)
      .then((w) => w?.isVisible())
      .then((v) => alive && setVisible(!!v))
      .catch(console.error);
    const un = listen<boolean>(FLOAT_EVENT, (e) => {
      setVisible(e.payload);
      if (!e.payload) localStorage.setItem(FLOAT_KEY, '0'); // Alt+F4 關掉時
    });
    return () => {
      alive = false;
      un.then((f) => f());
    };
  }, []);
  return visible;
}

// ─── 全螢幕時鐘：主螢幕顯示時鐘，副螢幕可全黑 ───

export const startFullscreenClock = () =>
  invoke('clock_fullscreen_start', { blackout: blackoutSetting.get() });

export const stopFullscreenClock = () => invoke('clock_fullscreen_stop');

/** 切換副螢幕全黑；全螢幕中會立即開 / 關黑畫面 */
export async function setBlackout(on: boolean) {
  blackoutSetting.set(on);
  await invoke('clock_fullscreen_set_blackout', { on });
}

export const useFullscreenActive = () =>
  useBackendFlag('clock_fullscreen_active', 'clock-fullscreen');

// ─── 農曆 / 節氣 / 節日 ───

/** 農曆一行 + 節氣 / 節日標籤；light 用在深色背景 */
export const LunarInfo: FC<{ now: Date; light?: boolean; compact?: boolean }> = ({
  now,
  light = false,
  compact = false,
}) => {
  const info = getCalendarInfoCached(now);
  const sub = light ? 'text-white/80' : 'own-text-gray-600';
  const tag = (text: string, cls: string) => (
    <span key={text} className={`rounded px-1.5 py-0.5 text-xs ${cls}`}>{text}</span>
  );
  return (
    <div className={`flex flex-wrap items-center justify-center gap-x-2 gap-y-1 ${compact ? 'text-xs' : 'text-base'} ${sub}`}>
      <span>農曆 {info.lunar}</span>
      {info.jieqi
        ? tag(info.jieqi, 'bg-emerald-500/80 text-white')
        : !compact && <span>・距{info.nextJieqi.name} {info.nextJieqi.days} 天</span>}
      {info.holidays.map((h) =>
        tag(h.name, h.off ? 'bg-red-500/80 text-white' : 'bg-amber-500/80 text-white'),
      )}
    </div>
  );
};

// ─── 時鐘外觀 ───

/** 指針式時鐘（SVG）；light 用在深色半透明背景上 */
export const AnalogClock: FC<{ now: Date; className?: string; light?: boolean }> = ({
  now,
  className = 'w-56 h-56',
  light = false,
}) => {
  const s = now.getSeconds();
  const m = now.getMinutes() + s / 60;
  const h = (now.getHours() % 12) + m / 60;
  const hand = (deg: number, len: number, width: number, cls: string) => (
    <line
      x1='100' y1='100' x2='100' y2={100 - len}
      strokeWidth={width} strokeLinecap='round' className={cls}
      transform={`rotate(${deg} 100 100)`}
    />
  );
  const c = light
    ? { ring: 'stroke-white/70', tick: 'stroke-white/70', num: 'fill-white', hour: 'stroke-white', min: 'stroke-white/90' }
    : {
        ring: 'stroke-gray-400',
        tick: 'stroke-gray-500',
        num: 'fill-gray-600',
        hour: 'stroke-gray-800 dark:stroke-gray-200',
        min: 'stroke-gray-700 dark:stroke-gray-300',
      };
  return (
    <svg viewBox='0 0 200 200' className={className}>
      <circle cx='100' cy='100' r='95' className={`fill-transparent ${c.ring}`} strokeWidth='3' />
      {Array.from({ length: 60 }, (_, i) => (
        <line
          key={i} x1='100' y1={i % 5 === 0 ? 12 : 8} x2='100' y2='5'
          strokeWidth={i % 5 === 0 ? 3 : 1} className={c.tick}
          transform={`rotate(${i * 6} 100 100)`}
        />
      ))}
      {Array.from({ length: 12 }, (_, i) => {
        const n = i + 1;
        const a = (n * 30 * Math.PI) / 180;
        return (
          <text
            key={n} x={100 + 72 * Math.sin(a)} y={100 - 72 * Math.cos(a)}
            textAnchor='middle' dominantBaseline='central' fontSize='14'
            className={c.num}
          >
            {n}
          </text>
        );
      })}
      {hand(h * 30, 50, 6, c.hour)}
      {hand(m * 6, 72, 4, c.min)}
      {hand(s * 6, 80, 1.5, 'stroke-red-500')}
      <circle cx='100' cy='100' r='4' className='fill-red-500' />
    </svg>
  );
};
