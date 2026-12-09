import { useEffect, type FC, type MouseEvent, type WheelEvent } from 'react';
import { getCurrentWindow, Window } from '@tauri-apps/api/window';
import { LogicalSize } from '@tauri-apps/api/dpi';
import { X } from 'lucide-react';
import {
  AnalogClock, LunarInfo, pad, setClockMode, setFloatClockVisible, setFloatOpacity, useClockMode,
  useFloatOpacity, useNow, WEEKDAYS,
} from '@/components/Clock';

/** 浮動時鐘視窗大小（邏輯像素） */
const SIZE = {
  digital: new LogicalSize(320, 150),
  analog: new LogicalSize(220, 250),
};

/**
 * 浮動時鐘（label = clock-float），由時鐘頁的按鈕或右上角 × 手動開關
 * - 左鍵拖曳移動
 * - 雙擊還原主視窗
 * - 右鍵切換數位 / 圓形
 * - 滾輪調整背景透明度
 */
const FloatClock: FC = () => {
  const now = useNow();
  const mode = useClockMode();
  const opacity = useFloatOpacity();

  // 透明視窗：拿掉 html / body 的底色
  useEffect(() => {
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
  }, []);

  useEffect(() => {
    getCurrentWindow().setSize(SIZE[mode]).catch(console.error);
  }, [mode]);

  const onMouseDown = (e: MouseEvent) => {
    if (e.button === 0 && e.detail === 1) getCurrentWindow().startDragging().catch(console.error);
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

  const onWheel = (e: WheelEvent) => setFloatOpacity(opacity + (e.deltaY < 0 ? 5 : -5));

  return (
    <div
      className='group relative flex h-screen w-screen cursor-move select-none flex-col items-center justify-center overflow-hidden rounded-2xl text-white [text-shadow:0_1px_3px_rgb(0_0_0/0.8)]'
      style={{ backgroundColor: `rgb(0 0 0 / ${opacity}%)` }}
      onMouseDown={onMouseDown}
      onDoubleClick={restoreMain}
      onContextMenu={toggleMode}
      onWheel={onWheel}
      title='拖曳移動・雙擊還原 HMI・右鍵切換樣式・滾輪調整透明度'
    >
      <button
        type='button'
        className='absolute right-2 top-2 hidden rounded-full p-0.5 text-white/80 hover:bg-white/20 group-hover:block'
        onMouseDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={() => setFloatClockVisible(false).catch(console.error)}
        title='關閉浮動時鐘'
      >
        <X size={16} />
      </button>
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
  );
};

export default FloatClock;
