/** 关闭 / 退出前的落盘握手（R6）：主进程请求渲染层强制落盘，最多等 2 秒。 */

import type { BrowserWindow } from 'electron';

import { FLUSH_TIMEOUT_MS, IPC_CHANNELS } from '../shared/constants';
import type { FlushDonePayload } from '../shared/ipc';

export interface FlushResult {
  ok: boolean;
  error?: string;
}

export class FlushCoordinator {
  private readonly pending = new Map<
    string,
    { resolve: (result: FlushResult) => void; timer: NodeJS.Timeout }
  >();
  private counter = 0;

  request(window: BrowserWindow | null, timeoutMs = FLUSH_TIMEOUT_MS): Promise<FlushResult> {
    if (!window || window.isDestroyed() || window.webContents.isDestroyed()) {
      return Promise.resolve({ ok: true });
    }
    this.counter += 1;
    const requestId = `flush-${Date.now()}-${this.counter}`;

    return new Promise<FlushResult>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        resolve({ ok: false, error: `等待渲染进程保存超时（${timeoutMs}ms）` });
      }, timeoutMs);
      this.pending.set(requestId, { resolve, timer });
      try {
        window.webContents.send(IPC_CHANNELS.appFlushRequest, requestId);
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve({ ok: false, error: `无法请求渲染进程保存：${String(error)}` });
      }
    });
  }

  handleDone(payload: FlushDonePayload): void {
    if (!payload || typeof payload.requestId !== 'string') return;
    const entry = this.pending.get(payload.requestId);
    if (!entry) return;
    this.pending.delete(payload.requestId);
    clearTimeout(entry.timer);
    if (payload.error) entry.resolve({ ok: false, error: payload.error });
    else entry.resolve({ ok: true });
  }

  dispose(): void {
    for (const entry of this.pending.values()) clearTimeout(entry.timer);
    this.pending.clear();
  }
}
