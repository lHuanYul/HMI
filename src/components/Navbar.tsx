import { type FC } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Wifi } from 'lucide-react';
import { Button, ThemeButton } from '@/components/ui/button';
import { navRoutes, type NavRoute } from '@/pages';
import {
  useConnectionStatuses, type ConnectionName, type ConnectionStatus,
} from '@/hooks/useConnectionStatus';

// 連線狀態對應的圓點顏色
const STATUS_DOT_STYLE: Record<ConnectionStatus, string> = {
  connected: 'bg-green-500 animate-pulse',  // 已連線
  disconnected: 'bg-yellow-400',            // 未連線
  lost: 'bg-red-500',                       // 連線意外中斷
};
const STATUS_TEXT: Record<ConnectionStatus, string> = {
  connected: '已連線',
  disconnected: '未連線',
  lost: '連線中斷',
};

// 只有這些分頁顯示連線圓點
const isConnectionName = (key: string): key is ConnectionName =>
  key === 'serial' || key === 'wifi' || key === 'matlab' || key === 'ui';

export const Navbar: FC = () => {
  const location = useLocation();
  const statuses = useConnectionStatuses();

  const getConnectionBadge = (name: ConnectionName) => {
    const status = statuses[name];
    return (
      <div
        className={`w-2 h-2 rounded-full ${STATUS_DOT_STYLE[status]}`}
        title={STATUS_TEXT[status]}
      ></div>
    );
  };

  // 按鈕內容：有 indicators 的分頁（連接）依序顯示「圖示 + 圓點」；
  // 其他分頁顯示圖示，若本身有連線狀態（元件）再加圓點
  const renderIcons = (item: NavRoute) => {
    if (item.indicators) {
      return item.indicators.map(({ name, icon: Icon }) => (
        <span key={name} className='flex items-center gap-1'>
          <Icon className='w-4 h-4' />
          {getConnectionBadge(name)}
        </span>
      ));
    }
    return (
      <>
        <item.icon className='w-4 h-4' />
        {isConnectionName(item.key) && getConnectionBadge(item.key)}
      </>
    );
  };

  return (
    <nav className='own-bg-white shadow-lg border-b'>
      <div className='max-w-7xl mx-auto px-4'>
        <div className='flex justify-between items-center h-16'>
          {/* Logo/Title */}
          <Link to='/' className='flex items-center min-w-0 mr-4 hover:opacity-80 transition-opacity'>
            <Wifi className='w-8 h-8 shrink-0 text-blue-500 mr-3' />
            {/* 視窗變窄時只在「車輛 / 系統」之間換行，最多兩行
                （用 flex-wrap：JSX 換行不會產生空白，inline-block 之間沒有斷行點） */}
            <h1 className='flex flex-wrap text-2xl leading-tight font-bold own-text-gray-900'>
              <span className='whitespace-nowrap'>車輛</span>
              <span className='whitespace-nowrap'>系統</span>
            </h1>
          </Link>

          {/* Navigation Links */}
          <div className='flex shrink-0 space-x-4'>
            {navRoutes.map((item) => (
              <Link key={item.key} to={`/${item.key}`}>
                <Button
                  variant={location.pathname === `/${item.key}` ? 'default' : 'outline'}
                  className='flex items-center gap-2'
                >
                  {renderIcons(item)}
                  {item.label}
                </Button>
              </Link>
            ))}
          </div>
          <div className='shrink-0 ml-4'><ThemeButton /></div>
        </div>
      </div>
    </nav>
  );
};
