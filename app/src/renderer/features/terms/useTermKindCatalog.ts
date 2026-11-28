/**
 * P3c 词条类型目录：从 P0c `window.qws.kinds` 读取品类配置，构造按品类分组的类型映射。
 *
 * - 多个 terms 组件（页面 / 编辑器 / 选择器 / 详情）共享同一份快照，避免重复 IPC；
 * - 组件挂载 / 窗口重新聚焦时刷新，P4c 改 label 后词条库与详情能跟随；
 * - preload 没有 kinds API 或读取失败时退回 P0c `createBuiltinKinds()`（不抄列表），
 *   并由 `status/error` 给页面一个可读的 v3 提示。
 */

import { useEffect, useSyncExternalStore } from 'react';

import { requireKindsApi } from '../../../shared/ipc';
import { createBuiltinKinds } from '../../../shared/kinds';
import type { KindConfig } from '../../../shared/types';
import { getQws } from '../../stores';
import { buildTermKindCatalog, type TermKindCatalog } from './termLogic';

export type TermKindCatalogStatus = 'loading' | 'ready' | 'error';

export interface TermKindCatalogState {
  kinds: KindConfig[];
  catalog: TermKindCatalog;
  status: TermKindCatalogStatus;
  error: string | null;
  /** true = 当前显示的是内置兜底，不是真实 `品类.json`。 */
  fallback: boolean;
}

const builtinKinds = createBuiltinKinds();
const builtinCatalog = buildTermKindCatalog(builtinKinds);

let snapshot: TermKindCatalogState = {
  kinds: builtinKinds,
  catalog: builtinCatalog,
  status: 'loading',
  error: null,
  fallback: true,
};

let loadedFromConfig = false;
let lastLoadedAt = 0;
let inflight: Promise<void> | null = null;
let focusRefreshInstalled = false;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  installFocusRefresh();
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): TermKindCatalogState {
  return snapshot;
}

function setSnapshot(next: TermKindCatalogState): void {
  snapshot = next;
  emit();
}

function installFocusRefresh(): void {
  if (focusRefreshInstalled || typeof window === 'undefined') return;
  focusRefreshInstalled = true;
  window.addEventListener('focus', () => {
    void refreshTermKindCatalog(true);
  });
}

/**
 * 读取品类配置（挂载 / 聚焦 / 设置页修改后用）。
 * 同一时刻只发一个请求；成功后共享给所有订阅组件。
 */
export function refreshTermKindCatalog(force = true): Promise<void> {
  const now = Date.now();
  if (!force && loadedFromConfig && now - lastLoadedAt < 1500) {
    return Promise.resolve();
  }
  if (inflight) return inflight;

  setSnapshot({ ...snapshot, status: 'loading', error: null });
  inflight = (async () => {
    try {
      const result = await requireKindsApi(getQws()).list();
      if (!result.ok) throw new Error(result.error.message);
      loadedFromConfig = true;
      lastLoadedAt = Date.now();
      setSnapshot({
        kinds: result.data,
        catalog: buildTermKindCatalog(result.data),
        status: 'ready',
        error: null,
        fallback: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setSnapshot({
        ...snapshot,
        status: 'error',
        error: message,
        fallback: !loadedFromConfig,
      });
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** 组件用的只读快照；挂载时主动刷新一次（P4c 改 label 后回页面即更新）。 */
export function useTermKindCatalog(): TermKindCatalogState & {
  refresh(): Promise<void>;
} {
  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    void refreshTermKindCatalog(true);
  }, []);

  return {
    ...state,
    refresh: () => refreshTermKindCatalog(true),
  };
}
