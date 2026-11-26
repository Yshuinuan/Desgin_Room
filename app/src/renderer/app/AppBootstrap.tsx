import { useEffect } from 'react';

import { characterActions } from '../stores/characterStore';
import { getQws } from '../stores/api';
import { toast } from '../stores/uiStore';

/**
 * 应用级副作用：
 * 1. 读取数据目录信息（不可写时明确提示，不静默丢数据）。
 * 2. 注册主进程关闭 / 退出前的落盘请求。
 */
export function AppBootstrap() {
  useEffect(() => {
    const api = getQws();
    let disposed = false;

    void api.app
      .getInfo()
      .then((result) => {
        if (disposed) return;
        if (!result.ok) {
          toast(`无法读取应用信息：${result.error.message}`, 'error', 6000);
          return;
        }
        if (!result.data.writable) {
          toast(`数据目录不可写，已停止保存：${result.data.dataRoot}`, 'error', 9000);
        }
      })
      .catch((error: unknown) => {
        if (!disposed) toast(`应用信息读取失败：${String(error)}`, 'error', 6000);
      });

    const unsubscribe = api.app.onFlushRequest(async () => {
      await characterActions.forceSave();
    });

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, []);

  return null;
}
