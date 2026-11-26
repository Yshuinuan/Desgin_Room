import type { QwsApi } from '../shared/ipc';

declare global {
  interface Window {
    /** preload 注入的存储 API（D6：渲染进程不直接碰 fs）。 */
    qws: QwsApi;
    /** 仅开发模式：收集未捕获错误，供开发自检读取。 */
    __qwsDevErrors?: string[];
  }
}

export {};
