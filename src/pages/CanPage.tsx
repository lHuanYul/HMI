import { type FC } from 'react';
import { CircuitBoard } from 'lucide-react';
import CANConsole from '@/components/SerialPort';
import FdCANConnect from '@/components/SerialPort/fdcanConnect';
import FdCANDeviceConfig from '@/components/SerialPort/fdcanDeviceConfig';
import FdCANLog from '@/components/SerialPort/fdcanLog';
import F32Converter from '@/components/SerialPort/f32Converter';
import type { ConnectionName } from '@/hooks/useConnectionStatus';
import { type WebCANConsoleProps } from '@/types';

const CanRouteConfig = {
  key: 'can',
  label: 'CAN',
  icon: CircuitBoard,
  // 導覽列按鈕顯示：圖示 + USB-CAN-FD 連線狀態圓點
  indicators: [
    { name: 'serial' as ConnectionName, icon: CircuitBoard },
  ],
};

const CanPage: FC<WebCANConsoleProps> = (props) => {
  return (
    <div className='min-h-screen own-bg-white own-text-black'>
      <div className='container mx-auto py-8'>
        <div className='mb-6'>
          <h2 className='text-2xl font-bold own-text-gray-900 mb-2'>USB-CAN-FD</h2>
          <p className='own-text-gray-600'>USB-CAN-FD 連線、裝置設定、送出 CAN-FD 指令與查看收發紀錄</p>
        </div>

        {/* 左：連線、裝置設定、指令表格；右：收發紀錄（高度與左側對齊） */}
        <div className='flex items-stretch gap-6'>
          <div className='flex flex-col shrink-0'>
            <div className='max-w-2xl'>
              <FdCANConnect />
            </div>
            <FdCANDeviceConfig />
            <CANConsole {...props} />
          </div>
          <FdCANLog />
        </div>

        <F32Converter />
      </div>
    </div>
  );
};

export { CanPage, CanRouteConfig };
