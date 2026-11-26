/** 词条 store（R10、§7.2）：加载全部词条、按 id/名称查、增删改、引用明细。 */

import { create } from 'zustand';

import { normalizeTermName } from '../../shared/domain';
import type { TermWithStats } from '../../shared/types';
import type {
  ApiResult,
  TermInput,
  TermReferencesResult,
  TermSaveResult,
} from '../../shared/ipc';
import { getQws } from './api';

export type TermStoreStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface TermStoreState {
  terms: TermWithStats[];
  status: TermStoreStatus;
  error: string | null;
}

export const useTermStore = create<TermStoreState>(() => ({
  terms: [],
  status: 'idle',
  error: null,
}));

export const termActions = {
  /** 加载全部词条（含引用数）。 */
  async load(): Promise<ApiResult<TermWithStats[]>> {
    useTermStore.setState({ status: 'loading', error: null });
    try {
      const result = await getQws().terms.list();
      if (result.ok) {
        useTermStore.setState({ terms: result.data, status: 'ready', error: null });
      } else {
        useTermStore.setState({ status: 'error', error: result.error.message });
      }
      return result;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      useTermStore.setState({ status: 'error', error: message });
      return { ok: false, error: { code: 'UNKNOWN', message } };
    }
  },

  async refresh(): Promise<ApiResult<TermWithStats[]>> {
    return termActions.load();
  },

  /** 新建或更新；成功后刷新列表与引用数。 */
  async save(input: TermInput): Promise<ApiResult<TermSaveResult>> {
    const result = await getQws().terms.save(input);
    if (result.ok) await termActions.load();
    return result;
  },

  async create(input: Omit<TermInput, 'id'>): Promise<ApiResult<TermSaveResult>> {
    return termActions.save(input);
  },

  async update(id: string, input: Omit<TermInput, 'id'>): Promise<ApiResult<TermSaveResult>> {
    return termActions.save({ ...input, id });
  },

  async remove(termId: string): Promise<ApiResult<null>> {
    const result = await getQws().terms.remove(termId);
    if (result.ok) await termActions.load();
    return result;
  },

  async references(termId: string): Promise<ApiResult<TermReferencesResult>> {
    return getQws().terms.references(termId);
  },

  getById(termId: string): TermWithStats | undefined {
    return useTermStore.getState().terms.find((term) => term.id === termId);
  },

  getByNormalizedName(name: string): TermWithStats | undefined {
    const normalized = normalizeTermName(name);
    return useTermStore.getState().terms.find(
      (term) => normalizeTermName(term.name) === normalized,
    );
  },

  /** 前端预检（最终以主进程复核为准）。 */
  isNameAvailable(name: string, excludeId?: string): boolean {
    const normalized = normalizeTermName(name);
    return !useTermStore
      .getState()
      .terms.some(
        (term) => term.id !== excludeId && normalizeTermName(term.name) === normalized,
      );
  },
};

export function useTerms(): TermWithStats[] {
  return useTermStore((state) => state.terms);
}

export function useTermStatus(): TermStoreStatus {
  return useTermStore((state) => state.status);
}
