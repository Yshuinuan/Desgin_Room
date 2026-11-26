/** 词条库内部的小 hooks：防抖值、窗口聚焦触发。 */

import { useEffect, useRef, useState } from 'react';

export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), Math.max(0, delayMs));
    return () => clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

/** 窗口重新获得焦点时执行回调（R13：引用扫描只在进入 / 变更 / 聚焦时做）。 */
export function useWindowFocus(callback: () => void): void {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;

  useEffect(() => {
    const handleFocus = (): void => callbackRef.current();
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, []);
}
