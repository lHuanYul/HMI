import { type FC } from 'react';
import { CircuitBoard } from 'lucide-react';
import CANConsole from '@/components/SerialPort';
import { type WebCANConsoleProps } from '@/types';

const CanRouteConfig = {
  key: 'can',
  label: 'CAN',
  icon: CircuitBoard,
};

const CanPage: FC<WebCANConsoleProps> = (props) => {
  return (
    <div className='min-h-screen own-bg-white own-text-black'>
      <div className='container mx-auto py-8'>
        <div className='mb-6'>
          <h2 className='text-2xl font-bold own-text-gray-900 mb-2'>CAN</h2>
          <p className='own-text-gray-600'>送出 CAN-FD 指令與查看收發紀錄（裝置的 Conn / Disc 在「連接」頁）</p>
        </div>

        <CANConsole {...props} />
      </div>
    </div>
  );
};

export { CanPage, CanRouteConfig };
