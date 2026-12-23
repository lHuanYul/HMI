import { useEffect, useState, type FC, type ReactNode } from 'react';
import {
  Flame,
  Heater,
  Lock,
  LockOpen,
  Minus,
  Plug,
  Plus,
  SlidersHorizontal,
  Power,
  RefreshCw,
  Thermometer,
  Unplug,
  Wind,
  Zap,
} from 'lucide-react';
import { ActionButton } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { IpInput } from '@/components/ui/ip-input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Input } from '@/components/ui/input';
import {
  connectMill,
  disconnectMill,
  loadMillIp,
  MILL_POLL_MS,
  refreshMill,
  refreshMillSettings,
  setMillChildLock,
  setMillOffset,
  setMillPower,
  setMillPowerLevel,
  setMillTemperature,
  useMillHeater,
} from '@/hooks/useMillHeater';

const HeaterRouteConfig = {
  key: 'heater',
  label: '暖氣',
  icon: Heater,
};

/** 葉片式電暖器功率檔位（heating_level_percentage） */
const POWER_LEVELS = [
  { value: 40, label: '低', watt: '600W' },
  { value: 60, label: '中', watt: '900W' },
  { value: 100, label: '高', watt: '1500W' },
] as const;

const TEMP_MIN = 5;
const TEMP_MAX = 35;
/** 溫度 offset 可調範圍（官方文件未規定，取保守值） */
const OFFSET_MIN = -10;
const OFFSET_MAX = 10;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const fmt = (v: number | undefined, digits = 1) => (v === undefined ? '--' : v.toFixed(digits));

/** 顯示用小格子 */
const Stat: FC<{ icon: ReactNode; label: string; value: ReactNode }> = ({ icon, label, value }) => (
  <div className='flex flex-col gap-1 rounded-lg border p-3'>
    <span className='flex items-center gap-1 text-sm own-text-gray-600'>
      {icon}
      {label}
    </span>
    <span className='text-2xl font-semibold tabular-nums'>{value}</span>
  </div>
);

const HeaterPage: FC = () => {
  const { ip, device, status, powerLevel, offset, busy, error, lastUpdate } = useMillHeater();
  const [ipParts, setIpParts] = useState<string[]>(() => (ip ? ip.split('.') : loadMillIp()));
  /** 拖曳中的目標溫度；放開才送出 */
  const [draftTemp, setDraftTemp] = useState<number | null>(null);
  /** offset 輸入框內容；裝置值更新時同步 */
  const [offsetDraft, setOffsetDraft] = useState('');
  useEffect(() => {
    setOffsetDraft(offset === null ? '' : String(offset));
  }, [offset]);

  const ipValid = ipParts.every((p) => p !== '' && Number(p) <= 255);

  const setTarget = (value: number) => {
    setDraftTemp(null);
    setMillTemperature(clamp(Math.round(value * 2) / 2, TEMP_MIN, TEMP_MAX));
  };

  const applyOffset = (value: number) => {
    if (!Number.isFinite(value)) return;
    setMillOffset(clamp(Math.round(value * 10) / 10, OFFSET_MIN, OFFSET_MAX));
  };
  const offsetInput = Number(offsetDraft);
  const offsetChanged =
    offsetDraft.trim() !== '' && Number.isFinite(offsetInput) && offsetInput !== offset;

  const connected = ip !== null;
  // 電源看運作模式（switched_on 是「正在加熱」，達溫待機時也是 false）
  const isOn =
    status?.operation_mode === undefined
      ? undefined
      : status.operation_mode.toLowerCase() !== 'off';
  const heating = status?.switched_on === true || (status?.control_signal ?? 0) > 0;
  const childLock = status?.lock_active === undefined ? null : status.lock_active === 'Child lock';
  const setTemp = draftTemp ?? status?.set_temperature;
  const controlsDisabled = !connected || busy || !status;

  return (
    <div className='min-h-screen own-bg-white own-text-black'>
      <div className='container mx-auto flex flex-col gap-4 py-8'>
        {/* 連線 */}
        <Card>
          <CardHeader>
            <CardTitle className='flex items-center gap-2'>
              <Heater className='size-5' />
              Mill 米爾 WIFI 葉片式電暖器
              <span className='text-sm font-normal own-text-gray-600'>OIL1500WIFI3</span>
            </CardTitle>
            <CardDescription>
              透過區網本地 API 控制（需先在 Mill App 中開啟「本地 API / Local
              API」，並讓電腦與暖氣在同一網段）
            </CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-3'>
            <div className='flex flex-wrap items-center gap-3'>
              <Label className='shrink-0'>裝置 IP</Label>
              <IpInput value={ipParts} onChange={setIpParts} disabled={connected || busy} />
              {connected ? (
                <ActionButton color='red' className='h-9 px-3' onClick={disconnectMill}>
                  <Unplug className='size-4' />
                  中斷
                </ActionButton>
              ) : (
                <ActionButton
                  color='green'
                  className='h-9 px-3'
                  onClick={() => connectMill(ipParts.join('.'))}
                  disabled={!ipValid || busy}
                >
                  <Plug className='size-4' />
                  連線
                </ActionButton>
              )}
              {connected && (
                <ActionButton
                  color='gray'
                  className='h-9 px-3'
                  disabled={busy}
                  onClick={() => {
                    refreshMill();
                    refreshMillSettings();
                  }}
                >
                  <RefreshCw className='size-4' />
                  重新整理
                </ActionButton>
              )}
            </div>
            {device && (
              <div className='flex flex-wrap gap-2 text-sm'>
                {device.name && <Badge variant='secondary'>{device.name}</Badge>}
                {device.version && <Badge variant='outline'>韌體 {device.version}</Badge>}
                {device.mac_address && <Badge variant='outline'>MAC {device.mac_address}</Badge>}
                {status?.connected_to_cloud !== undefined && (
                  <Badge variant='outline'>
                    {status.connected_to_cloud ? '雲端已連線' : '雲端未連線'}
                  </Badge>
                )}
                {lastUpdate && (
                  <span className='own-text-gray-600'>
                    更新於 {lastUpdate.toLocaleTimeString()}（每 {MILL_POLL_MS / 60_000}{' '}
                    分鐘自動更新）
                  </span>
                )}
              </div>
            )}
            {error && <p className='text-sm text-red-500 break-all'>{error}</p>}
          </CardContent>
        </Card>

        {/* 狀態 */}
        <Card>
          <CardHeader>
            <CardTitle className='flex items-center gap-2'>
              狀態
              {status && (
                <Badge
                  className={
                    isOn ? (heating ? 'bg-orange-500 text-white' : 'bg-green-500 text-white') : ''
                  }
                  variant={isOn ? 'default' : 'secondary'}
                >
                  {isOn ? (heating ? '加熱中' : '待機（已達溫）') : '關機'}
                </Badge>
              )}
              {status?.open_window_active_now && (
                <Badge variant='destructive'>
                  <Wind />
                  開窗偵測中
                </Badge>
              )}
            </CardTitle>
          </CardHeader>
          <CardContent className='grid grid-cols-2 gap-3 md:grid-cols-5'>
            <Stat
              icon={<Thermometer className='size-4' />}
              label='室溫'
              value={
                <span>
                  {fmt(status?.ambient_temperature)} °C
                  {status?.raw_ambient_temperature !== undefined && (
                    <span className='ml-2 text-sm font-normal own-text-gray-600'>
                      原始 {fmt(status.raw_ambient_temperature)}
                    </span>
                  )}
                </span>
              }
            />
            <Stat
              icon={<Flame className='size-4' />}
              label='設定溫度'
              value={`${fmt(status?.set_temperature)} °C`}
            />
            <Stat
              icon={<Zap className='size-4' />}
              label='目前功率'
              value={`${fmt(status?.current_power, 0)} W`}
            />
            <Stat
              icon={<SlidersHorizontal className='size-4' />}
              label='溫度 offset'
              value={`${offset === null ? '--' : `${offset > 0 ? '+' : ''}${offset.toFixed(1)}`} °C`}
            />
            <Stat
              icon={<Power className='size-4' />}
              label='運作模式'
              value={<span className='text-base'>{status?.operation_mode ?? '--'}</span>}
            />
          </CardContent>
        </Card>

        {/* 控制 */}
        <Card>
          <CardHeader>
            <CardTitle>控制</CardTitle>
          </CardHeader>
          <CardContent className='flex flex-col gap-5'>
            <div className='flex flex-wrap items-center gap-3'>
              <Label className='w-20 shrink-0'>電源</Label>
              <ActionButton
                color='green'
                className='h-9 px-4'
                disabled={controlsDisabled || isOn === true}
                onClick={() => setMillPower(true)}
              >
                <Power className='size-4' />開
              </ActionButton>
              <ActionButton
                color='red'
                className='h-9 px-4'
                disabled={controlsDisabled || isOn === false}
                onClick={() => setMillPower(false)}
              >
                <Power className='size-4' />關
              </ActionButton>
            </div>

            <div className='flex flex-wrap items-center gap-3'>
              <Label className='w-20 shrink-0'>目標溫度</Label>
              <ActionButton
                color='blue'
                className='size-9'
                disabled={controlsDisabled || setTemp === undefined}
                onClick={() => setTemp !== undefined && setTarget(setTemp - 0.5)}
              >
                <Minus className='size-4' />
              </ActionButton>
              <Slider
                className='w-64'
                min={TEMP_MIN}
                max={TEMP_MAX}
                step={0.5}
                value={[setTemp ?? TEMP_MIN]}
                disabled={controlsDisabled}
                onValueChange={([v]) => setDraftTemp(v)}
                onValueCommit={([v]) => setTarget(v)}
              />
              <ActionButton
                color='orange'
                className='size-9'
                disabled={controlsDisabled || setTemp === undefined}
                onClick={() => setTemp !== undefined && setTarget(setTemp + 0.5)}
              >
                <Plus className='size-4' />
              </ActionButton>
              <span className='w-20 text-xl font-semibold tabular-nums'>{fmt(setTemp)} °C</span>
            </div>

            <div className='flex flex-wrap items-center gap-3'>
              <Label className='w-20 shrink-0'>溫度 offset</Label>
              <ActionButton
                color='blue'
                className='size-9'
                disabled={controlsDisabled || offset === null}
                onClick={() => offset !== null && applyOffset(offset - 0.5)}
              >
                <Minus className='size-4' />
              </ActionButton>
              <Input
                type='number'
                step={0.1}
                min={OFFSET_MIN}
                max={OFFSET_MAX}
                className='w-24 h-9'
                value={offsetDraft}
                disabled={controlsDisabled}
                onChange={(e) => setOffsetDraft(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && offsetChanged && applyOffset(offsetInput)}
              />
              <span>°C</span>
              <ActionButton
                color='orange'
                className='size-9'
                disabled={controlsDisabled || offset === null}
                onClick={() => offset !== null && applyOffset(offset + 0.5)}
              >
                <Plus className='size-4' />
              </ActionButton>
              <ActionButton
                color='green'
                className='h-9 px-4'
                disabled={controlsDisabled || !offsetChanged}
                onClick={() => applyOffset(offsetInput)}
              >
                套用
              </ActionButton>
              <span className='text-sm own-text-gray-600'>
                室溫顯示 = 感測值 + offset（{OFFSET_MIN}～+{OFFSET_MAX}°C）
              </span>
            </div>

            <div className='flex flex-wrap items-center gap-3'>
              <Label className='w-20 shrink-0'>功率檔位</Label>
              {POWER_LEVELS.map((lv) => (
                <ActionButton
                  key={lv.value}
                  color={powerLevel === lv.value ? 'orange' : 'gray'}
                  className={`h-9 px-4 ${powerLevel === lv.value ? 'bg-orange-50 dark:bg-orange-950' : ''}`}
                  disabled={controlsDisabled}
                  onClick={() => setMillPowerLevel(lv.value)}
                >
                  {lv.label}
                  <span className='text-xs opacity-70'>{lv.watt}</span>
                </ActionButton>
              ))}
              {powerLevel === null && connected && (
                <span className='text-sm own-text-gray-600'>（未讀到目前檔位）</span>
              )}
            </div>

            <div className='flex flex-wrap items-center gap-3'>
              <Label className='w-20 shrink-0'>童鎖</Label>
              <ActionButton
                color={childLock ? 'purple' : 'gray'}
                className='h-9 px-4'
                disabled={controlsDisabled}
                onClick={() => setMillChildLock(!childLock)}
              >
                {childLock ? <Lock className='size-4' /> : <LockOpen className='size-4' />}
                {childLock === null ? '未知' : childLock ? '已上鎖' : '未上鎖'}
              </ActionButton>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export { HeaterRouteConfig, HeaterPage };
