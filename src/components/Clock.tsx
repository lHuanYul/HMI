import { useEffect, useState, useSyncExternalStore, type FC } from 'react';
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

// ─── 時鐘模式（數位 / 圓形），存在 localStorage，主視窗與浮動時鐘共用 ───

export type ClockMode = 'digital' | 'analog';
const MODE_KEY = 'hmi-clock-mode';
const modeListeners = new Set<() => void>();

function readMode(): ClockMode {
  return localStorage.getItem(MODE_KEY) === 'analog' ? 'analog' : 'digital';
}

export function setClockMode(mode: ClockMode) {
  localStorage.setItem(MODE_KEY, mode);
  modeListeners.forEach((l) => l());
}

function subscribeMode(listener: () => void) {
  modeListeners.add(listener);
  // 其他視窗（浮動時鐘 / 主視窗）改了模式時，storage 事件會通知這邊
  const onStorage = (e: StorageEvent) => {
    if (e.key === MODE_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    modeListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useClockMode() {
  return useSyncExternalStore(subscribeMode, readMode);
}

// ─── 浮動時鐘背景不透明度（0–100），存在 localStorage，跨視窗同步 ───

const OPACITY_KEY = 'hmi-clock-float-opacity';
const opacityListeners = new Set<() => void>();

function readOpacity(): number {
  const v = Number(localStorage.getItem(OPACITY_KEY));
  return localStorage.getItem(OPACITY_KEY) !== null && Number.isFinite(v) ? v : 50;
}

export function setFloatOpacity(v: number) {
  localStorage.setItem(OPACITY_KEY, String(Math.round(Math.min(100, Math.max(0, v)))));
  opacityListeners.forEach((l) => l());
}

function subscribeOpacity(listener: () => void) {
  opacityListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === OPACITY_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    opacityListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useFloatOpacity() {
  return useSyncExternalStore(subscribeOpacity, readOpacity);
}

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

// ─── 浮動時鐘開關（手動），狀態記在 localStorage，下次啟動 HMI 會還原 ───

const FLOAT_LABEL = 'clock-float';
const FLOAT_EVENT = 'clock-float-visible';
const FLOAT_KEY = 'hmi-clock-float';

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

/** 主視窗啟動時呼叫：上次開著就重新顯示 */
export function restoreFloatClock() {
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
