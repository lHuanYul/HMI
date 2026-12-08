import { useEffect, useState, type FC } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { Calculator, Link, Loader2, Unlink, Ban, type LucideIcon } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ActionButton } from '@/components/ui/button';
import { setConnectionStatus } from '@/hooks/useConnectionStatus';

type MatlabState = 'unavailable' | 'disconnected' | 'connecting' | 'connected';

// 狀態標籤：顏色與其他連線卡片一致
const STATUS_BADGE: Record<MatlabState, { text: string; color: string; icon: LucideIcon }> = {
  unavailable:  { text: '未安裝', color: 'bg-gray-500',   icon: Ban },
  disconnected: { text: '未連線', color: 'bg-yellow-500', icon: Unlink },
  connecting:   { text: '連線中', color: 'bg-blue-500',   icon: Loader2 },
  connected:    { text: '已連線', color: 'bg-green-500',  icon: Link },
};

/**
 * MATLAB 引擎的連接（Conn）/ 中斷（Disc）
 * - 本機沒安裝 MATLAB（找不到 libeng.dll）時無法連接
 * - 啟動引擎需要數秒，期間顯示連線中
 */
export const MatlabConnect: FC = () => {
  const [state, setState] = useState<MatlabState>('disconnected');
  const [message, setMessage] = useState('');

  // 導覽列「連接」按鈕的 MATLAB 圓點：只有已連線為綠，其他（含未安裝、連線中）為黃
  useEffect(() => {
    setConnectionStatus('matlab', state === 'connected' ? 'connected' : 'disconnected');
  }, [state]);

  useEffect(() => {
    Promise.all([invoke<boolean>('matlab_available'), invoke<boolean>('matlab_check_open')])
      .then(([available, connected]) => {
        setState(!available ? 'unavailable' : connected ? 'connected' : 'disconnected');
      })
      .catch(() => {
        // 非 Tauri 環境（瀏覽器 pnpm dev）沒有後端
        setState('unavailable');
      });
  }, []);

  const connect = async () => {
    setState('connecting');
    setMessage('正在啟動 MATLAB 引擎，請稍候…');
    try {
      setMessage(await invoke<string>('matlab_connect'));
      setState('connected');
    } catch (e) {
      setMessage(`連接失敗：${e}`);
      setState('disconnected');
    }
  };

  const disconnect = async () => {
    try {
      setMessage(await invoke<string>('matlab_disconnect'));
      setState('disconnected');
    } catch (e) {
      setMessage(`中斷失敗：${e}`);
    }
  };

  const badge = STATUS_BADGE[state];
  const BadgeIcon = badge.icon;
  const hint = state === 'unavailable' ? '本機未安裝 MATLAB，無法連接' : '尚無紀錄';

  return (
    <Card className='own-bg-white own-border-black mb-4 gap-3 py-4'>
      <CardHeader className='px-4'>
        <CardTitle className='flex items-center justify-between text-2xl font-bold user-text-theme-gray-800'>
          <span className='flex items-center gap-2'>
            <Calculator className='w-6 h-6' />
            MATLAB 引擎
          </span>
          <Badge className={`${badge.color} text-white px-3 py-1`}>
            <BadgeIcon className={`w-4 h-4 mr-1 ${state === 'connecting' ? 'animate-spin' : ''}`} />
            {badge.text}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className='flex flex-col gap-2 px-4'>
        <div className='flex items-center gap-2 text-lg'>
          {state === 'connected' ? (
            <ActionButton className='w-20 h-9' color='red' onClick={disconnect}>Disc</ActionButton>
          ) : (
            <ActionButton
              className='w-20 h-9'
              color='green'
              onClick={connect}
              disabled={state !== 'disconnected'}
            >
              Conn
            </ActionButton>
          )}
          <span className='text-sm own-text-gray-600'>啟動引擎需要數秒</span>
        </div>
        <span className='text-sm own-text-gray-600 truncate'>{message || hint}</span>
      </CardContent>
    </Card>
  );
};
