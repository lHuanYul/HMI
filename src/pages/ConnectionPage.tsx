import { type FC } from 'react';
import { Cable, Calculator, Wifi } from 'lucide-react';
import type { ReadyState } from 'react-use-websocket';
import { WifiStatus } from '@/components/Wifi/WifiStatus';
import { MatlabConnect } from '@/components/Matlab/MatlabConnect';
import { useVehicleStatus } from '@/hooks';
import type { ConnectionName } from '@/hooks/useConnectionStatus';

const ConnectionRouteConfig = {
  key: 'connection',
  label: '連接',
  icon: Cable,
  // 導覽列按鈕依序顯示：圖示 + 對應的連線狀態圓點
  indicators: [
    { name: 'wifi' as ConnectionName, icon: Wifi },
    { name: 'matlab' as ConnectionName, icon: Calculator },
  ],
};

interface ConnectionPageProps {
  /** WebSocket 連線狀態 */
  readyState: ReadyState;
  /** 目前 WebSocket 網址；null 表示未連線 */
  wsUrl: string | null;
  onWsConnect: (url: string) => void;
  onWsDisconnect: () => void;
}

const ConnectionPage: FC<ConnectionPageProps> = ({ readyState, wsUrl, onWsConnect, onWsDisconnect }) => {
  const { getConnectionStatus } = useVehicleStatus();

  return (
    <div className='min-h-screen own-bg-white own-text-black'>
      <div className='container mx-auto py-8 space-y-8'>
        <div>
          <h2 className='text-2xl font-bold own-text-gray-900 mb-2'>連接</h2>
          <p className='own-text-gray-600'>管理 Wi-Fi（WebSocket）與 MATLAB 連線；USB-CAN-FD 的連線在「CAN」頁</p>
        </div>

        <section>
          <h3 className='flex items-center gap-2 text-xl font-semibold own-text-gray-900 mb-2'>
            <Wifi className='w-5 h-5' />
            Wi-Fi
          </h3>
          <div className='max-w-2xl'>
            <WifiStatus
              connectionStatus={getConnectionStatus(readyState)}
              url={wsUrl}
              onConnect={onWsConnect}
              onDisconnect={onWsDisconnect}
            />
          </div>
        </section>

        <section>
          <h3 className='flex items-center gap-2 text-xl font-semibold own-text-gray-900 mb-2'>
            <Calculator className='w-5 h-5' />
            MATLAB
          </h3>
          <div className='max-w-2xl'>
            <MatlabConnect />
          </div>
        </section>
      </div>
    </div>
  );
};

export { ConnectionPage, ConnectionRouteConfig };
