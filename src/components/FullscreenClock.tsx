import { useEffect, useRef, useState, type FC } from 'react';
import {
  AnalogClock, LunarInfo, pad, setBlackout, setClockBrightness, setClockMode, stopFullscreenClock,
  useBlackout, useClockBrightness, useClockMode, useNow, WEEKDAYS,
} from '@/components/Clock';

/** 全螢幕視窗共用的鍵盤操作 */
function useFullscreenKeys() {
  const mode = useClockMode();
  const brightness = useClockBrightness();
  const blackout = useBlackout();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      switch (e.key) {
        case 'Escape':
          stopFullscreenClock().catch(console.error);
          break;
        case 'b':
        case 'B':
          setBlackout(!blackout).catch(console.error);
          break;
        case 'm':
        case 'M':
          setClockMode(mode === 'analog' ? 'digital' : 'analog');
          break;
        case 'ArrowUp':
          setClockBrightness(brightness + 5);
          break;
        case 'ArrowDown':
          setClockBrightness(brightness - 5);
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, brightness, blackout]);
}

/** 滑鼠 / 鍵盤閒置一段時間後回傳 true（用來隱藏游標與提示） */
function useIdle(ms: number) {
  const [idle, setIdle] = useState(false);
  const timer = useRef<number>(undefined);
  useEffect(() => {
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setIdle(true), ms);
    };
    wake();
    window.addEventListener('mousemove', wake);
    window.addEventListener('keydown', wake);
    return () => {
      window.clearTimeout(timer.current);
      window.removeEventListener('mousemove', wake);
      window.removeEventListener('keydown', wake);
    };
  }, [ms]);
  return idle;
}

/** 副螢幕黑畫面（?float=black） */
export const BlackScreen: FC = () => {
  useFullscreenKeys();
  const idle = useIdle(3000);
  return <div className={`h-screen w-screen bg-black ${idle ? 'cursor-none' : ''}`} />;
};

/** 主螢幕全螢幕時鐘（?float=full） */
const FullscreenClock: FC = () => {
  useFullscreenKeys();
  const now = useNow();
  const mode = useClockMode();
  const brightness = useClockBrightness();
  const blackout = useBlackout();
  const idle = useIdle(3000);

  useEffect(() => {
    document.documentElement.style.background = 'black';
    document.body.style.background = 'black';
  }, []);

  return (
    <div
      className={`relative flex h-screen w-screen select-none flex-col items-center justify-center bg-black text-white ${idle ? 'cursor-none' : ''}`}
      onContextMenu={(e) => {
        e.preventDefault();
        setClockMode(mode === 'analog' ? 'digital' : 'analog');
      }}
    >
      <div className='flex flex-col items-center' style={{ opacity: brightness / 100 }}>
        {mode === 'analog' ? (
          <AnalogClock now={now} light className='h-[70vh] w-[70vh]' />
        ) : (
          <div className='font-mono text-[18vw] tabular-nums leading-none'>
            {pad(now.getHours())}:{pad(now.getMinutes())}
            <span className='text-[8vw] text-white/70'>:{pad(now.getSeconds())}</span>
          </div>
        )}
        <div className='mt-[3vh] text-[2.5vw] text-white/80'>
          {now.getFullYear()} 年 {now.getMonth() + 1} 月 {now.getDate()} 日 星期{WEEKDAYS[now.getDay()]}
        </div>
        <div className='mt-[1vh]' style={{ zoom: 2 }}>
          <LunarInfo now={now} light />
        </div>
      </div>

      {/* 操作提示：閒置 3 秒後淡出 */}
      <div
        className={`absolute bottom-6 left-1/2 -translate-x-1/2 rounded-lg bg-white/10 px-4 py-2 text-sm text-white/70 transition-opacity duration-700 ${idle ? 'opacity-0' : 'opacity-100'}`}
      >
        Esc 退出・↑↓ 亮度 {brightness}%・B 副螢幕全黑：{blackout ? '開' : '關'}・M / 右鍵 切換樣式
      </div>
    </div>
  );
};

export default FullscreenClock;
