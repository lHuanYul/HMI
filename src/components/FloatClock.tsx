import { useEffect, useRef, useState, type FC, type MouseEvent, type WheelEvent } from 'react';
import { availableMonitors, getCurrentWindow, Window } from '@tauri-apps/api/window';
import { LogicalSize, PhysicalPosition } from '@tauri-apps/api/dpi';
import { Lock, LockOpen, X } from 'lucide-react';
import {
  AnalogClock, LunarInfo, pad, setClockMode, setFloatClockVisible, setFloatLocked, setFloatOpacity,
  useClockMode, useFloatLocked, useFloatOpacity, useNow, WEEKDAYS,
} from '@/components/Clock';

/** 縮放 1 倍時的內容大小（邏輯像素），視窗大小 = 基準 × 縮放 */
const BASE = {
  digital: { w: 320, h: 150 },
  analog: { w: 220, h: 250 },
};
const SCALE_KEY = 'hmi-clock-float-scale';
const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

const POS_KEY = 'hmi-clock-float-pos';

/** 還原上次的視窗位置（實體像素）；該位置已不在任何螢幕內（例如拔掉外接螢幕）就不動 */
async function restorePosition() {
  try {
    const saved = JSON.parse(localStorage.getItem(POS_KEY) ?? 'null');
    if (typeof saved?.x !== 'number' || typeof saved?.y !== 'number') return;
    const monitors = await availableMonitors();
    const onScreen = monitors.some(
      (m) =>
        saved.x >= m.position.x &&
        saved.y >= m.position.y &&
        saved.x < m.position.x + m.size.width - 20 &&
        saved.y < m.position.y + m.size.height - 20,
    );
    if (onScreen) await getCurrentWindow().setPosition(new PhysicalPosition(saved.x, saved.y));
  } catch (e) {
    console.error(e);
  }
}

function readScale() {
  const v = Number(localStorage.getItem(SCALE_KEY));
  return Number.isFinite(v) && v > 0 ? clampScale(v) : 1;
}

/**
 * 浮動時鐘（label = clock-float），由時鐘頁的按鈕或右上角 × 手動開關
 * - 左鍵拖曳移動
 * - 拖右下角調整大小（內容等比例縮放），Ctrl + 滾輪也可縮放
 * - 雙擊還原主視窗
 * - 右鍵切換數位 / 圓形
 * - 滾輪調整背景透明度
 * - 左上角鎖頭：鎖定後點擊穿透；鎖定中按住 Ctrl 移到時鐘上可暫時操作（點鎖頭解鎖）
 */
const FloatClock: FC = () => {
  const now = useNow();
  const mode = useClockMode();
  const opacity = useFloatOpacity();
  const locked = useFloatLocked();
  const [scale, setScale] = useState(readScale);
  const scaleRef = useRef(scale);
  const base = BASE[mode];

  // 透明視窗：拿掉 html / body 的底色
  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }, []);

  /** 依縮放倍率設定視窗大小 */
  const applySize = (s: number) => {
    const b = BASE[mode];
    getCurrentWindow()
      .setSize(new LogicalSize(Math.round(b.w * s), Math.round(b.h * s)))
      .catch(console.error);
  };

  // 切換樣式時，用目前的縮放倍率套新樣式的大小
  useEffect(() => {
    applySize(scaleRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  // 還原上次位置，之後每次移動都記住
  useEffect(() => {
    restorePosition();
    const unlisten = getCurrentWindow().onMoved(({ payload }) => {
      localStorage.setItem(POS_KEY, JSON.stringify({ x: payload.x, y: payload.y }));
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  // 使用者拖拉調整視窗大小 → 反推縮放倍率並記住
  useEffect(() => {
    const onResize = () => {
      const s = clampScale(Math.min(window.innerWidth / base.w, window.innerHeight / base.h));
      scaleRef.current = s;
      setScale(s);
      localStorage.setItem(SCALE_KEY, s.toFixed(3));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [base]);

  const onMouseDown = (e: MouseEvent) => {
    if (e.button === 0 && e.detail === 1) getCurrentWindow().startDragging().catch(console.error);
  };

  const onResizeHandle = (e: MouseEvent) => {
    e.stopPropagation();
    if (e.button === 0) getCurrentWindow().startResizeDragging('SouthEast').catch(console.error);
  };

  const restoreMain = async () => {
    const main = await Window.getByLabel('main');
    if (!main) return;
    await main.unminimize();
    await main.show();
    await main.setFocus();
  };

  const toggleMode = (e: MouseEvent) => {
    e.preventDefault();
    setClockMode(mode === 'analog' ? 'digital' : 'analog');
  };

  const onWheel = (e: WheelEvent) => {
    const up = e.deltaY < 0;
    if (e.ctrlKey) applySize(clampScale(scaleRef.current * (up ? 1.1 : 1 / 1.1)));
    else setFloatOpacity(opacity + (up ? 5 : -5));
  };

  const stop = (e: MouseEvent) => e.stopPropagation();

  return (
    <div
      className='group relative flex h-screen w-screen cursor-move select-none items-center justify-center overflow-hidden rounded-2xl text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.8)]'
      style={{ backgroundColor: `rgb(0 0 0 / ${opacity}%)` }}
      onMouseDown={onMouseDown}
      onDoubleClick={restoreMain}
      onContextMenu={toggleMode}
      onWheel={onWheel}
      title='拖曳移動・拖右下角調大小・雙擊還原 HMI・右鍵切換樣式・滾輪調透明度・Ctrl+滾輪縮放'
    >
      {/* 內容以基準大小排版，再整體等比例縮放 */}
      <div
        className='flex shrink-0 flex-col items-center justify-center'
        style={{ width: base.w, height: base.h, transform: `scale(${scale})` }}
      >
        {mode === 'analog' ? (
          <>
            <AnalogClock now={now} light className='h-[180px] w-[180px]' />
            <div className='mt-1'>
              <LunarInfo now={now} light compact />
            </div>
          </>
        ) : (
          <>
            <div className='font-mono text-6xl tabular-nums leading-none'>
              {pad(now.getHours())}:{pad(now.getMinutes())}
              <span className='text-3xl text-white/70'>:{pad(now.getSeconds())}</span>
            </div>
            <div className='mt-2 text-sm text-white/80'>
              {now.getMonth() + 1}/{now.getDate()} 星期{WEEKDAYS[now.getDay()]}
            </div>
            <div className='mt-1'>
              <LunarInfo now={now} light compact />
            </div>
          </>
        )}
      </div>

      {/* 鎖頭：鎖定時常駐顯示，未鎖定時滑鼠移上來才顯示 */}
      <button
        type='button'
        className={`absolute left-2 top-2 rounded-full p-0.5 text-white/80 hover:bg-white/20 ${
          locked ? 'block opacity-60' : 'hidden group-hover:block'
        }`}
        onMouseDown={stop}
        onDoubleClick={stop}
        onClick={() => setFloatLocked(!locked).catch(console.error)}
        title={locked ? '解除鎖定（恢復可點擊）' : '鎖定（滑鼠點擊穿透）'}
      >
        {locked ? <Lock size={16} /> : <LockOpen size={16} />}
      </button>
      <button
        type='button'
        className='absolute right-2 top-2 hidden rounded-full p-0.5 text-white/80 hover:bg-white/20 group-hover:block'
        onMouseDown={stop}
        onDoubleClick={stop}
        onClick={() => setFloatClockVisible(false).catch(console.error)}
        title='關閉浮動時鐘'
      >
        <X size={16} />
      </button>

      {/* 右下角縮放把手 */}
      <div
        className='absolute bottom-0 right-0 hidden h-4 w-4 cursor-se-resize group-hover:block'
        onMouseDown={onResizeHandle}
        onDoubleClick={stop}
        title='拖曳調整大小'
      >
        <svg viewBox='0 0 16 16' className='h-full w-full stroke-white/70' strokeWidth='1.5'>
          <line x1='15' y1='6' x2='6' y2='15' />
          <line x1='15' y1='11' x2='11' y2='15' />
        </svg>
      </div>
    </div>
  );
};

export default FloatClock;
