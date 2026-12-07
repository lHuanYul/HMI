import { useSyncExternalStore } from 'react';

export type ThemeMode = 'system' | 'light' | 'dark';

// 全域共用的主題狀態：所有 ThemeButton 讀寫同一份，任何一顆切換都會同步到其他顆
// 每次開啟頁面一律從「隨系統」開始，不保留上次的選擇
let mode: ThemeMode = 'system';
localStorage.removeItem('theme'); // 清除舊版本存下的設定
const listeners = new Set<() => void>();
const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');

// 依目前模式更新 <html> 的 dark class
function applyTheme() {
  const isDark = mode === 'dark' || (mode === 'system' && mediaQuery.matches);
  document.documentElement.classList.toggle('dark', isDark);
}

// 系統模式下，作業系統切換深淺色時即時跟著變
mediaQuery.addEventListener('change', () => {
  if (mode === 'system') applyTheme();
});

// 載入時立即套用一次
applyTheme();

function setThemeMode(next: ThemeMode) {
  mode = next;
  applyTheme();
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function useTheme() {
  const current = useSyncExternalStore(subscribe, () => mode);
  return [current, setThemeMode] as const;
}

export { useTheme, setThemeMode };
