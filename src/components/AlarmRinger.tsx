import { useEffect, useRef, type FC } from 'react';
import { AlarmClock, BellOff, Clock } from 'lucide-react';
import { getCurrentWindow, UserAttentionType } from '@tauri-apps/api/window';
import { ActionButton } from '@/components/ui/button';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  SNOOZE_MINUTES, checkAlarms, dismissRinging, snoozeRinging, useRingingAlarms,
} from '@/hooks/useAlarms';
import { createLogger } from '@/utils/logger';

const logger = createLogger('AlarmRinger');

/** 響鈴多久後自動停止（仍保留對話框） */
const AUTO_SILENCE_MS = 5 * 60_000;

/** 用 Web Audio 產生「嗶嗶嗶」鈴聲，不需要音檔 */
class Beeper {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;

  /** WebView 的自動播放限制：先在使用者第一次點擊時建立 / 喚醒 AudioContext */
  unlock() {
    if (!this.ctx) this.ctx = new AudioContext();
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  private beepOnce() {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      const start = t0 + i * 0.18;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.25, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.12);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(start);
      osc.stop(start + 0.13);
    }
  }

  start() {
    this.unlock();
    if (this.timer !== null) return;
    this.beepOnce();
    this.timer = window.setInterval(() => this.beepOnce(), 1000);
  }

  stop() {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
  }
}

/** 把視窗叫到最前面並閃爍工作列；在瀏覽器（非 Tauri）中會失敗，忽略即可 */
async function attractAttention() {
  try {
    const win = getCurrentWindow();
    await win.unminimize();
    await win.show();
    await win.setFocus();
    await win.requestUserAttention(UserAttentionType.Critical);
  } catch (e) {
    logger.warn('無法喚起視窗:', e);
  }
}

/**
 * 全域鬧鐘響鈴：放在 Layout，不論目前在哪一頁都會檢查與響鈴。
 */
export const AlarmRinger: FC = () => {
  const ringing = useRingingAlarms();
  const beeper = useRef(new Beeper());

  // 每秒檢查一次鬧鐘
  useEffect(() => {
    const id = window.setInterval(() => {
      if (checkAlarms().length > 0) attractAttention();
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  // 第一次點擊時解鎖音效
  useEffect(() => {
    const unlock = () => beeper.current.unlock();
    window.addEventListener('pointerdown', unlock, { once: true });
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  // 有鬧鐘在響就播放鈴聲，一段時間後自動靜音
  useEffect(() => {
    if (ringing.length === 0) {
      beeper.current.stop();
      return;
    }
    beeper.current.start();
    const latest = Math.max(...ringing.map((r) => r.firedAt));
    const remain = latest + AUTO_SILENCE_MS - Date.now();
    const id = window.setTimeout(() => beeper.current.stop(), Math.max(remain, 0));
    return () => window.clearTimeout(id);
  }, [ringing]);

  useEffect(() => () => beeper.current.stop(), []);

  const current = ringing[0];
  const isTest = current?.alarmId.startsWith('test-');

  return (
    <Dialog open={!!current} onOpenChange={(open) => { if (!open && current) dismissRinging(current.alarmId); }}>
      <DialogContent showCloseButton={false} onPointerDownOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className='flex items-center gap-2 text-2xl'>
            <AlarmClock className='animate-bounce text-red-500' /> {current?.time}
          </DialogTitle>
          <DialogDescription className='text-lg'>
            {current?.label || '鬧鐘'}
            {ringing.length > 1 && `（另有 ${ringing.length - 1} 個鬧鐘）`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className='gap-2'>
          {!isTest && (
            <ActionButton color='blue' className='px-4 py-2' onClick={() => current && snoozeRinging(current.alarmId)}>
              <Clock size={18} /> 貪睡 {SNOOZE_MINUTES} 分鐘
            </ActionButton>
          )}
          <ActionButton color='red' className='px-4 py-2' onClick={() => current && dismissRinging(current.alarmId)}>
            <BellOff size={18} /> 關閉
          </ActionButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
