export type WsProtocol = 'ws' | 'wss';

export const WEBSOCKET_CONFIG = {
  /** 「連接」頁的預設值 */
  defaultProtocol: 'wss' as WsProtocol,
  defaultIp: ['10', '27', '246', '20'],
  defaultPort: '',
  /** 組出 WebSocket 網址；port 留空時使用協定預設 port（ws 80 / wss 443） */
  buildUrl: (protocol: WsProtocol, ip: string[], port: string) =>
    `${protocol}://${ip.join('.')}${port ? `:${port}` : ''}/ws`,
  options: {
    shouldReconnect: () => true,
    reconnectInterval: 3000,
    reconnectAttempts: 10,
  },
};
