import { useState, type FC } from 'react';
import {
  AlarmClock, Bell, BellOff, Clock, Hash, Lock, LockOpen, Maximize, PictureInPicture2, Plus, Trash2,
  Volume2,
} from 'lucide-react';
import { ActionButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  addAlarm, nextRingTime, removeAlarm, testRing, updateAlarm, useAlarms, type Alarm,
} from '@/hooks/useAlarms';
import {
  AnalogClock, LunarInfo, pad, setBlackout, setClockBrightness, setClockMode, setFloatClockVisible,
  setFloatLocked, setFloatOpacity, startFullscreenClock, stopFullscreenClock, useBlackout,
  useClockBrightness, useClockMode, useFloatClockVisible, useFloatLocked, useFloatOpacity,
  useFullscreenActive, useNow, WEEKDAYS,
} from '@/components/Clock';

const ClockRouteConfig = {
  key: 'clock',
  label: '時鐘',
  icon: AlarmClock,
};

/** 重複星期的文字說明 */
function describeDays(days: number[]) {
  if (days.length === 0) return '只響一次';
  if (days.length === 7) return '每天';
  const sorted = [...days].sort();
  if (sorted.join() === '1,2,3,4,5') return '平日';
  if (sorted.join() === '0,6') return '週末';
  return sorted.map((d) => `週${WEEKDAYS[d]}`).join('、');
}

/** 距離下次響鈴的文字 */
function describeCountdown(ms: number) {
  const totalMin = Math.ceil(ms / 60_000);
  const d = Math.floor(totalMin / 1440);
  const h = Math.floor((totalMin % 1440) / 60);
  const m = totalMin % 60;
  return [d && `${d} 天`, h && `${h} 小時`, `${m} 分`].filter(Boolean).join(' ') + '後響';
}

/** 新增鬧鐘表單 */
const AlarmForm: FC = () => {
  const [time, setTime] = useState(() => {
    const d = new Date(Date.now() + 60_000);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  });
  const [label, setLabel] = useState('');
  const [days, setDays] = useState<number[]>([]);

  const toggleDay = (d: number) =>
    setDays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]));

  return (
    <div className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-center gap-3'>
        <Label htmlFor='alarm-time' className='shrink-0'>時間</Label>
        <Input id='alarm-time' type='time' className='w-32' value={time} onChange={(e) => setTime(e.target.value)} />
        <Label htmlFor='alarm-label' className='shrink-0'>標籤</Label>
        <Input
          id='alarm-label' className='w-48' placeholder='例如：充電完成'
          value={label} onChange={(e) => setLabel(e.target.value)}
        />
      </div>
      <div className='flex flex-wrap items-center gap-2'>
        <Label className='shrink-0'>重複</Label>
        {WEEKDAYS.map((w, d) => (
          <button
            key={d} type='button' onClick={() => toggleDay(d)}
            className={`w-8 h-8 rounded-full border-2 text-sm transition-colors ${
              days.includes(d)
                ? 'bg-blue-500 border-blue-500 text-white'
                : 'border-gray-400 own-text-gray-600 hover:bg-gray-100'
            }`}
          >
            {w}
          </button>
        ))}
        <ActionButton color='gray' className='px-2 text-sm' onClick={() => setDays([1, 2, 3, 4, 5])}>平日</ActionButton>
        <ActionButton color='gray' className='px-2 text-sm' onClick={() => setDays([0, 1, 2, 3, 4, 5, 6])}>每天</ActionButton>
        <ActionButton color='gray' className='px-2 text-sm' onClick={() => setDays([])}>單次</ActionButton>
      </div>
      <div className='flex gap-2'>
        <ActionButton
          color='green' className='px-3 py-1' disabled={!/^\d{2}:\d{2}$/.test(time)}
          onClick={() => { addAlarm({ time, label: label.trim(), days: [...days].sort() }); setLabel(''); }}
        >
          <Plus size={16} /> 新增鬧鐘
        </ActionButton>
        <ActionButton color='blue' className='px-3 py-1' onClick={testRing}>
          <Volume2 size={16} /> 測試鈴聲
        </ActionButton>
      </div>
    </div>
  );
};

const AlarmRow: FC<{ alarm: Alarm; now: Date }> = ({ alarm, now }) => {
  const next = nextRingTime(alarm, now.getTime());
  const snoozing = !!alarm.snoozeUntil && alarm.snoozeUntil > now.getTime();
  return (
    <li className={`flex items-center gap-4 py-2 border-b last:border-b-0 ${alarm.enabled ? '' : 'opacity-50'}`}>
      <span className='text-3xl font-mono tabular-nums w-28'>{alarm.time}</span>
      <div className='flex-1 min-w-0'>
        <div className='truncate'>{alarm.label || '鬧鐘'}</div>
        <div className='text-sm own-text-gray-600'>
          {describeDays(alarm.days)}
          {next !== null && `・${describeCountdown(next - now.getTime())}`}
          {snoozing && <Badge className='ml-2 bg-blue-500 text-white'>貪睡中</Badge>}
        </div>
      </div>
      <ActionButton
        color={alarm.enabled ? 'green' : 'gray'} className='px-2 py-1'
        onClick={() => updateAlarm(alarm.id, { enabled: !alarm.enabled, snoozeUntil: undefined })}
      >
        {alarm.enabled ? <><Bell size={16} /> 開啟</> : <><BellOff size={16} /> 關閉</>}
      </ActionButton>
      <ActionButton color='red' className='px-2 py-1' onClick={() => removeAlarm(alarm.id)}>
        <Trash2 size={16} />
      </ActionButton>
    </li>
  );
};

const ClockPage: FC = () => {
  const now = useNow();
  const alarms = useAlarms();
  const analog = useClockMode() === 'analog';
  const floating = useFloatClockVisible();
  const opacity = useFloatOpacity();
  const locked = useFloatLocked();
  const fullscreen = useFullscreenActive();
  const blackout = useBlackout();
  const brightness = useClockBrightness();
  const sorted = [...alarms].sort((a, b) => a.time.localeCompare(b.time));

  return (
    <div className='min-h-screen own-bg-white own-text-black'>
      <div className='container mx-auto py-8'>
        <div className='mb-6'>
          <h2 className='text-2xl font-bold own-text-gray-900 mb-2'>時鐘 & 鬧鐘</h2>
          <p className='own-text-gray-600'>鬧鐘在任何分頁都會響；響鈴時會把 HMI 視窗叫到最前面。</p>
        </div>

        <div className='grid gap-6 lg:grid-cols-2'>
          {/* 時鐘 */}
          <Card>
            <CardHeader>
              <CardTitle className='flex flex-wrap items-center justify-between gap-2'>
                目前時間
                <div className='flex flex-wrap gap-2'>
                  <ActionButton
                    color={floating ? 'green' : 'gray'} className='px-2 py-1 text-sm'
                    onClick={() => setFloatClockVisible(!floating).catch(console.error)}
                  >
                    <PictureInPicture2 size={16} /> 浮動時鐘：{floating ? '開' : '關'}
                  </ActionButton>
                  <ActionButton
                    color={locked ? 'orange' : 'gray'} className='px-2 py-1 text-sm'
                    onClick={() => setFloatLocked(!locked).catch(console.error)}
                    title='鎖定後浮動時鐘點擊穿透；鎖定中按住 Ctrl 移到時鐘上可暫時操作'
                  >
                    {locked ? <><Lock size={16} /> 已鎖定</> : <><LockOpen size={16} /> 未鎖定</>}
                  </ActionButton>
                  <ActionButton
                    color={fullscreen ? 'green' : 'gray'} className='px-2 py-1 text-sm'
                    onClick={() => (fullscreen ? stopFullscreenClock() : startFullscreenClock()).catch(console.error)}
                    title='全螢幕時鐘，Esc 退出'
                  >
                    <Maximize size={16} /> 全螢幕
                  </ActionButton>
                  <ActionButton color='blue' className='px-2 py-1 text-sm' onClick={() => setClockMode(analog ? 'digital' : 'analog')}>
                    {analog ? <><Hash size={16} /> 數位時鐘</> : <><Clock size={16} /> 圓形時鐘</>}
                  </ActionButton>
                </div>
              </CardTitle>
              <CardDescription>{Intl.DateTimeFormat().resolvedOptions().timeZone}</CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col items-center gap-4'>
              {analog ? (
                <AnalogClock now={now} />
              ) : (
                <div className='flex h-56 items-center text-8xl font-mono tabular-nums own-text-gray-900'>
                  {pad(now.getHours())}:{pad(now.getMinutes())}
                  <span className='text-5xl own-text-gray-600'>:{pad(now.getSeconds())}</span>
                </div>
              )}
              <div className='text-lg own-text-gray-600'>
                {now.getFullYear()} 年 {now.getMonth() + 1} 月 {now.getDate()} 日 星期{WEEKDAYS[now.getDay()]}
              </div>
              <LunarInfo now={now} />
              <div className='flex w-full max-w-sm items-center gap-3 text-sm own-text-gray-600'>
                <span className='shrink-0'>浮動時鐘背景不透明度</span>
                <input
                  type='range' min={0} max={100} step={5} value={opacity}
                  onChange={(e) => setFloatOpacity(Number(e.target.value))}
                  className='flex-1 accent-blue-500'
                />
                <span className='w-10 text-right tabular-nums'>{opacity}%</span>
              </div>
              <div className='flex w-full max-w-sm items-center gap-3 text-sm own-text-gray-600'>
                <span className='shrink-0'>全螢幕時鐘亮度</span>
                <input
                  type='range' min={5} max={100} step={5} value={brightness}
                  onChange={(e) => setClockBrightness(Number(e.target.value))}
                  className='flex-1 accent-blue-500'
                />
                <span className='w-10 text-right tabular-nums'>{brightness}%</span>
              </div>
              <label className='flex w-full max-w-sm items-center gap-2 text-sm own-text-gray-600'>
                <input
                  type='checkbox' checked={blackout} className='accent-blue-500'
                  onChange={(e) => setBlackout(e.target.checked).catch(console.error)}
                />
                全螢幕時副螢幕全黑
              </label>
            </CardContent>
          </Card>

          {/* 新增鬧鐘 */}
          <Card>
            <CardHeader>
              <CardTitle>新增鬧鐘</CardTitle>
              <CardDescription>不選星期為單次鬧鐘，響完自動關閉</CardDescription>
            </CardHeader>
            <CardContent>
              <AlarmForm />
            </CardContent>
          </Card>

          {/* 鬧鐘清單 */}
          <Card className='lg:col-span-2'>
            <CardHeader>
              <CardTitle>鬧鐘清單</CardTitle>
              <CardDescription>共 {alarms.length} 個，開啟 {alarms.filter((a) => a.enabled).length} 個</CardDescription>
            </CardHeader>
            <CardContent>
              {sorted.length === 0
                ? <div className='own-text-gray-600'>尚無鬧鐘</div>
                : <ul>{sorted.map((a) => <AlarmRow key={a.id} alarm={a} now={now} />)}</ul>}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export { ClockRouteConfig, ClockPage };
