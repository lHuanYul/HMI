import type { LucideIcon } from 'lucide-react';
import type { ConnectionName } from '@/hooks/useConnectionStatus';
import { ControlRouteConfig } from './ControlPage';
import { RoboticRouteConfig } from './RoboticPage';
import { DataRouteConfig } from './DataPage';
import { ConnectionRouteConfig } from './ConnectionPage';
import { CanRouteConfig } from './CanPage';
import { UiShowcaseRouteConfig } from './UiShowcase';

/** 導覽列分頁設定 */
interface NavRoute {
  key: string;
  label: string;
  icon: LucideIcon;
  /** 按鈕內依序顯示的「圖示 + 連線狀態圓點」；有設定時取代 icon */
  indicators?: { name: ConnectionName; icon: LucideIcon }[];
}

const navRoutes: NavRoute[] = [
  ConnectionRouteConfig,
  CanRouteConfig,
  ControlRouteConfig,
  DataRouteConfig,
  RoboticRouteConfig,
  UiShowcaseRouteConfig,
];

export * from './HomePage';
export * from './ControlPage';
export * from './DataPage';
export * from './RoboticPage';
export * from './ConnectionPage';
export * from './CanPage';
export * from './UiShowcase';
export { navRoutes, type NavRoute };
