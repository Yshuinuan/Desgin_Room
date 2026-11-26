/** 渲染层访问 preload 暴露的 `window.qws`；Node 单测里通过挂载 globalThis.window 模拟。 */

import type { ApiError, ApiErrorCode, ApiResult, QwsApi } from '../../shared/ipc';

export class RendererApiError extends Error {
  readonly code: ApiErrorCode;
  readonly detail: unknown;

  constructor(error: ApiError) {
    super(error.message);
    this.name = 'RendererApiError';
    this.code = error.code;
    this.detail = error.detail;
  }
}

export function getQws(): QwsApi {
  const api = (globalThis as { window?: { qws?: QwsApi } }).window?.qws;
  if (!api) {
    throw new Error('window.qws 未注入：请通过 Electron 启动应用（npm run dev）');
  }
  return api;
}

export function hasQws(): boolean {
  return Boolean((globalThis as { window?: { qws?: QwsApi } }).window?.qws);
}

/** 解包 ApiResult：失败时抛出 RendererApiError（带 code 与 detail）。 */
export function unwrap<T>(result: ApiResult<T>): T {
  if (result.ok) return result.data;
  throw new RendererApiError(result.error);
}

export function errorDetailPath(error: unknown): string | null {
  if (!(error instanceof RendererApiError)) return null;
  const detail = error.detail;
  if (detail && typeof detail === 'object' && typeof (detail as { path?: unknown }).path === 'string') {
    return (detail as { path: string }).path;
  }
  return null;
}
