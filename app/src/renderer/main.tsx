import { createRoot } from 'react-dom/client';

import App from './App';
import { characterActions, useCharacterStore } from './stores/characterStore';
import { toast } from './stores/uiStore';
import { installImeCompositionTracking } from './ui';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

installImeCompositionTracking();

if (import.meta.env.DEV) {
  const errors: string[] = [];
  window.__qwsDevErrors = errors;
  window.addEventListener('error', (event) => {
    errors.push(`${event.message} @ ${event.filename}:${event.lineno}:${event.colno}`);
  });
  window.addEventListener('unhandledrejection', (event) => {
    errors.push(`unhandledrejection: ${String(event.reason)}`);
  });

  // 开发自检用句柄（仅 DEV 构建存在）：供 `QWS_SMOKE_*` 自检脚本驱动 store。
  (window as unknown as { __qwsDev: unknown }).__qwsDev = { characterActions, useCharacterStore };
} else {
  // R7：生产环境未捕获的 Promise 拒绝必须可见（控制台 + 提示），不能静默吞掉。
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const message = reason instanceof Error ? reason.message : String(reason);
    console.error('[qws] 未处理的 Promise 拒绝：', reason);
    toast(`后台任务出错：${message}`, 'error', 6000);
  });
  window.addEventListener('error', (event) => {
    console.error('[qws] 未捕获错误：', event.error ?? event.message);
  });
}

const container = document.getElementById('root');
if (!container) throw new Error('index.html 缺少 #root');

createRoot(container).render(<App />);
