// 統一的前端 log：每個模組用 createLogger('名稱') 取得一組 debug/info/warn/error
// 開發模式 (pnpm tauri dev) 全部輸出；正式版只輸出 warn 以上
type Level = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_ORDER: Record<Level, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const MIN_LEVEL: Level = import.meta.env.DEV ? 'debug' : 'warn';

const isEnabled = (level: Level) => LEVEL_ORDER[level] >= LEVEL_ORDER[MIN_LEVEL];

export function createLogger(tag: string) {
  const prefix = `[${tag}]`;
  const emit = (level: Level) => (...args: unknown[]) => {
    if (isEnabled(level)) console[level](prefix, ...args);
  };
  return {
    debug: emit('debug'),
    info: emit('info'),
    warn: emit('warn'),
    error: emit('error'),
    isEnabled,
  };
}
