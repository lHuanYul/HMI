import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

/** 從 localStorage 讀 JSON，沒有或格式錯誤時用預設值 */
export function loadPersistent<T>(key: string, fallback: T, validate?: (v: unknown) => v is T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const v: unknown = JSON.parse(raw);
    if (validate ? validate(v) : v !== null && v !== undefined) return v as T;
  } catch {
    // 格式錯誤就用預設值
  }
  return fallback;
}

/**
 * 跟 useState 一樣，但值會存到 localStorage（JSON）
 * - 切換頁面（元件卸載）再回來時保留
 * - 關閉程式後重開也保留
 */
export function usePersistentState<T>(
  key: string,
  initial: T | (() => T),
  validate?: (v: unknown) => v is T,
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    loadPersistent(key, typeof initial === 'function' ? (initial as () => T)() : initial, validate),
  );
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue];
}
