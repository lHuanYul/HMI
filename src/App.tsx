import { useEffect, useRef, useState } from "react";
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import _useWebSocket, { ReadyState } from 'react-use-websocket';
import './index.css';
import { Layout } from '@/components/Layout';
import {
  ControlRouteConfig, DataRouteConfig, RoboticRouteConfig, ConnectionRouteConfig, CanRouteConfig, UiShowcaseRouteConfig, MacroRouteConfig, ClockRouteConfig, HeaterRouteConfig,
  HomePage, ControlPage, DataPage, RoboticPage, ConnectionPage, CanPage, UiShowcasePage, MacroPage, ClockPage, HeaterPage
} from '@/pages';
import { WEBSOCKET_CONFIG } from '@/config/websocket';
import { useDataReceive, useDataStatistics } from "@/hooks";
import { type WebCANPortConfig } from "@/types";
import { setConnectionStatus } from "@/hooks/useConnectionStatus";

function App() {
  const useWebSocket = (typeof _useWebSocket === 'function') 
  ? _useWebSocket 
  : (_useWebSocket as any).default;

  // WebSocket 網址由使用者在「連接」頁輸入 IP 後按「連線」才設定；null 表示不連線
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const control_webSocketHook = useWebSocket(wsUrl, WEBSOCKET_CONFIG.options);
  const data_webSocketHook = useWebSocket(wsUrl, WEBSOCKET_CONFIG.options);
  const robot_webSocketHook = useWebSocket(wsUrl, WEBSOCKET_CONFIG.options);

  // 導覽列 WI-FI 圓點跟著車輛控制的 WebSocket：
  // 已連線為綠；未連線、連線中或從未連上為黃；連上後意外斷開為紅
  const wifiReadyState: ReadyState = control_webSocketHook.readyState;
  const wifiEverOpened = useRef(false);
  useEffect(() => {
    if (wsUrl === null) {
      // 使用者手動中斷（或尚未連線）
      wifiEverOpened.current = false;
      setConnectionStatus('wifi', 'disconnected');
    } else if (wifiReadyState === ReadyState.OPEN) {
      wifiEverOpened.current = true;
      setConnectionStatus('wifi', 'connected');
    } else if (wifiEverOpened.current) {
      setConnectionStatus('wifi', 'lost');
    } else {
      setConnectionStatus('wifi', 'disconnected');
    }
  }, [wsUrl, wifiReadyState]);
  const [CANPortConfig, setCANPortConfig] = useState<WebCANPortConfig>({
    readyState: ReadyState.CLOSED,
    port: null,
    baudRate: 2_000_000,
    log: "",
    readLoopOptions: null,
    reader: null,
  });
  const dataReceive = useDataReceive();
  const dataStatistics = useDataStatistics();

  return (
    <Router>
      <Routes>
        <Route
          path='/'
          element={<Layout />}
        >
          <Route index element={<HomePage />} />
          <Route
            path={ConnectionRouteConfig.key}
            element={
              <ConnectionPage
                readyState={control_webSocketHook.readyState}
                wsUrl={wsUrl}
                onWsConnect={setWsUrl}
                onWsDisconnect={() => setWsUrl(null)}
              />
            }
          />
          <Route
            path={CanRouteConfig.key}
            element={
              <CanPage
                CANPortConfig={CANPortConfig}
                setCANPortConfig={setCANPortConfig}
                dataReceive={dataReceive}
                dataStatistics={dataStatistics}
              />
            }
          />
          <Route
            path={ControlRouteConfig.key}
            element={
              <ControlPage
                {...control_webSocketHook}
                CANPortConfig={CANPortConfig}
                setCANPortConfig={setCANPortConfig}
              />
            }
          />
          <Route
            path={DataRouteConfig.key}
            element={
              <DataPage
                {...data_webSocketHook}
                dataReceive={dataReceive}
                dataStatistics={dataStatistics}
              />
          }
          />
          <Route
            path={RoboticRouteConfig.key}
            element={
              <RoboticPage
                {...robot_webSocketHook}
                CANPortConfig={CANPortConfig}
                setCANPortConfig={setCANPortConfig}
              />
            }
          />
          <Route path={MacroRouteConfig.key} element={<MacroPage />} />
          <Route path={ClockRouteConfig.key} element={<ClockPage />} />
          <Route path={HeaterRouteConfig.key} element={<HeaterPage />} />
          <Route path={UiShowcaseRouteConfig.key} element={<UiShowcasePage />} />
          <Route path='*' element={<Navigate to='/' replace />} />
        </Route>
      </Routes>
    </Router>
  );
}

export default App;
