import { useState, type FC } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { ActionButton } from '../ui/button';
import { InputN } from '../ui/input';
import { IpInput } from '../ui/ip-input';
import { Radio, WifiOff } from 'lucide-react';
import type { ConnectionStatus } from '@/types';
import { WEBSOCKET_CONFIG, type WsProtocol } from '@/config/websocket';

const STORAGE_KEY = 'wifiTarget';

interface WifiTarget {
  protocol: WsProtocol;
  ip: string[];
  port: string;
}

// 讀取上次的連線設定
function loadTarget(): WifiTarget {
  const fallback: WifiTarget = {
    protocol: WEBSOCKET_CONFIG.defaultProtocol,
    ip: WEBSOCKET_CONFIG.defaultIp,
    port: WEBSOCKET_CONFIG.defaultPort,
  };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (saved && Array.isArray(saved.ip) && saved.ip.length === 4) return { ...fallback, ...saved };
  } catch {
    // 格式錯誤就用預設值
  }
  return fallback;
}

interface WifiStatusProps {
  connectionStatus: ConnectionStatus;
  /** 目前連線的網址；null 表示未連線 */
  url: string | null;
  onConnect: (url: string) => void;
  onDisconnect: () => void;
}

export const WifiStatus: FC<WifiStatusProps> = ({ connectionStatus, url, onConnect, onDisconnect }) => {
  const ConnectionIcon = connectionStatus.icon;
  const [target, setTarget] = useState<WifiTarget>(loadTarget);
  const active = url !== null;
  const ipComplete = target.ip.every((p) => p !== '');
  const previewUrl = WEBSOCKET_CONFIG.buildUrl(
    target.protocol, target.ip.map((p) => p || '_'), target.port,
  );

  const connect = () => {
    if (!ipComplete) return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(target));
    onConnect(WEBSOCKET_CONFIG.buildUrl(target.protocol, target.ip, target.port));
  };

  return (
    <Card className='own-bg-white own-border-black mb-4 gap-3 py-4'>
      <CardHeader className='px-4'>
        <CardTitle className='flex items-center justify-between text-2xl font-bold user-text-theme-gray-800'>
          <span className='flex items-center gap-2'>
            <Radio className='w-6 h-6' />
            WebSocket 連線
          </span>
          {active ? (
            <Badge className={`${connectionStatus.color} text-white px-3 py-1`}>
              <ConnectionIcon className='w-4 h-4 mr-1' />
              {connectionStatus.text}
            </Badge>
          ) : (
            <Badge className='bg-yellow-500 text-white px-3 py-1'>
              <WifiOff className='w-4 h-4 mr-1' />
              未連線
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className='flex flex-col gap-2 px-4'>
        <div className='flex flex-wrap items-center gap-2 text-lg'>
          {/* ws / wss 切換 */}
          <div className='inline-flex' role='group' aria-label='協定'>
            {(['ws', 'wss'] as const).map((protocol, i) => (
              <ActionButton
                key={protocol}
                color={target.protocol === protocol ? 'blue' : 'gray'}
                className={`h-9 w-14 ${i === 0 ? 'rounded-r-none' : 'rounded-l-none -ml-0.5'} ${
                  target.protocol === protocol ? 'font-bold' : ''
                }`}
                onClick={() => setTarget((t) => ({ ...t, protocol }))}
                disabled={active}
                aria-pressed={target.protocol === protocol}
              >
                {protocol}
              </ActionButton>
            ))}
          </div>
          <IpInput
            value={target.ip}
            onChange={(ip) => setTarget((t) => ({ ...t, ip }))}
            disabled={active}
          />
          <label className='flex items-center gap-1'>
            :
            <InputN
              className='w-20 h-9'
              value={target.port}
              onChange={(e) => {
                const port = e.target.value.replace(/\D/g, '').slice(0, 5);
                if (port === '' || Number(port) <= 65535) setTarget((t) => ({ ...t, port }));
              }}
              disabled={active}
            />
          </label>
          {active ? (
            <ActionButton className='w-20 h-9' color='red' onClick={onDisconnect}>Disc</ActionButton>
          ) : (
            <ActionButton className='w-20 h-9' color='green' onClick={connect} disabled={!ipComplete}>Conn</ActionButton>
          )}
        </div>
        <span className='text-sm own-text-gray-600'>
          {url ?? `連線網址：${previewUrl}（port 留空使用預設）`}
        </span>
      </CardContent>
    </Card>
  );
};
