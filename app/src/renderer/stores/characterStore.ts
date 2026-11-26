/**
 * 角色文档 store（R6、R7、§7.2）：
 * - 打开 / 关闭角色；一次可撤销修改 = 一次快照（容量 UNDO_LIMIT）。
 * - 任何可撤销修改后 1 秒防抖落盘；切换模式 / 角色 / 路由 / 关闭窗口时强制落盘。
 * - 词条库与首页操作不进这个栈。
 */

import { create } from 'zustand';

import { AUTOSAVE_DEBOUNCE_MS, UNDO_LIMIT } from '../../shared/constants';
import type { CanvasDoc, CharacterMeta } from '../../shared/types';
import { errorDetailPath, getQws, unwrap } from './api';
import { pushSnapshot } from './history';
import { flushPendingDrafts } from './pendingDrafts';
import { selectionActions } from './selectionStore';
import { viewportActions } from './viewportStore';

export type CharacterStatus = 'idle' | 'loading' | 'ready' | 'error';
export type CharacterSaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export interface CharacterStoreState {
  characterId: string | null;
  meta: CharacterMeta | null;
  doc: CanvasDoc | null;
  status: CharacterStatus;
  loadError: string | null;
  loadErrorPath: string | null;
  saveState: CharacterSaveState;
  saveError: string | null;
  /** 撤销栈：存的是修改前的整份快照（打开角色时为空）。 */
  past: CanvasDoc[];
  future: CanvasDoc[];
  /** 每次可撤销修改 +1；保存完成时比较，防止旧保存把新修改标成已保存。 */
  revision: number;
  lastSavedAt: string | null;
}

const initialState: CharacterStoreState = {
  characterId: null,
  meta: null,
  doc: null,
  status: 'idle',
  loadError: null,
  loadErrorPath: null,
  saveState: 'idle',
  saveError: null,
  past: [],
  future: [],
  revision: 0,
  lastSavedAt: null,
};

export const useCharacterStore = create<CharacterStoreState>(() => ({ ...initialState }));

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let saveChain: Promise<boolean> = Promise.resolve(true);
let openToken = 0;

function clearSaveTimer(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
}

function scheduleSave(): void {
  clearSaveTimer();
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void enqueueSave();
  }, AUTOSAVE_DEBOUNCE_MS);
}

function enqueueSave(): Promise<boolean> {
  saveChain = saveChain.then(
    () => doSave(),
    () => doSave(),
  );
  return saveChain;
}

async function doSave(): Promise<boolean> {
  const state = useCharacterStore.getState();
  if (!state.characterId || !state.meta || !state.doc) return true;
  const characterId = state.characterId;
  const revision = state.revision;

  useCharacterStore.setState({ saveState: 'saving', saveError: null });
  try {
    const result = await getQws().characters.save(characterId, {
      meta: state.meta,
      doc: state.doc,
    });
    const data = unwrap(result);
    const current = useCharacterStore.getState();
    if (current.characterId !== characterId) return true;
    if (current.revision === revision) {
      useCharacterStore.setState({
        saveState: 'saved',
        saveError: null,
        lastSavedAt: data.savedAt,
      });
    } else {
      useCharacterStore.setState({ saveState: 'dirty' });
      scheduleSave();
    }
    return true;
  } catch (error) {
    const current = useCharacterStore.getState();
    if (current.characterId === characterId) {
      useCharacterStore.setState({
        saveState: 'error',
        saveError: error instanceof Error ? error.message : String(error),
      });
    }
    return false;
  }
}

function applyUpdatedAt(meta: CharacterMeta): CharacterMeta {
  return { ...meta, updatedAt: new Date().toISOString() };
}

export const characterActions = {
  /** 打开角色；若上一个角色还有未落盘修改，先强制保存，失败则取消切换。 */
  async open(characterId: string): Promise<boolean> {
    const state = useCharacterStore.getState();
    if (state.characterId === characterId && state.status === 'ready') return true;

    if (state.doc) {
      const saved = await characterActions.forceSave();
      if (!saved) {
        useCharacterStore.setState({
          status: 'error',
          loadError: '上一个角色保存失败，已取消切换；请先在状态条重试保存。',
          loadErrorPath: null,
        });
        return false;
      }
    }

    const token = (openToken += 1);
    clearSaveTimer();
    selectionActions.clearAll();
    viewportActions.reset();
    useCharacterStore.setState({
      characterId,
      meta: null,
      doc: null,
      status: 'loading',
      loadError: null,
      loadErrorPath: null,
      saveState: 'idle',
      saveError: null,
      past: [],
      future: [],
      revision: 0,
      lastSavedAt: null,
    });

    try {
      const bundle = unwrap(await getQws().characters.load(characterId));
      if (token !== openToken) return false;
      useCharacterStore.setState({
        meta: bundle.meta,
        doc: bundle.doc,
        status: 'ready',
        saveState: 'saved',
        lastSavedAt: bundle.meta.updatedAt,
        past: [],
        future: [],
        revision: 0,
      });
      return true;
    } catch (error) {
      if (token !== openToken) return false;
      useCharacterStore.setState({
        status: 'error',
        loadError: error instanceof Error ? error.message : String(error),
        loadErrorPath: errorDetailPath(error),
      });
      return false;
    }
  },

  /** 关闭当前角色（切角色 / 离开工作台前调用）。 */
  async close(): Promise<void> {
    await characterActions.forceSave();
    openToken += 1;
    clearSaveTimer();
    useCharacterStore.setState({ ...initialState });
    selectionActions.clearAll();
    viewportActions.reset();
  },

  /** 提交一次可撤销修改。mutator 在深拷贝上执行，抛错则不产生任何修改。 */
  commit(mutator: (draft: CanvasDoc) => void): void {
    const state = useCharacterStore.getState();
    if (!state.doc || !state.meta || !state.characterId) return;
    const draft = structuredClone(state.doc);
    mutator(draft);
    if (draft.characterId !== state.characterId) {
      throw new Error('commit 不能修改 characterId');
    }
    const past = pushSnapshot(state.past, state.doc, UNDO_LIMIT);
    useCharacterStore.setState({
      doc: draft,
      meta: applyUpdatedAt(state.meta),
      past,
      future: [],
      saveState: 'dirty',
      revision: state.revision + 1,
    });
    scheduleSave();
  },

  undo(): void {
    const state = useCharacterStore.getState();
    if (!state.doc || !state.meta || state.past.length === 0) return;
    const previous = state.past[state.past.length - 1];
    const past = state.past.slice(0, -1);
    const future = [state.doc, ...state.future].slice(0, UNDO_LIMIT);
    useCharacterStore.setState({
      doc: previous,
      meta: applyUpdatedAt(state.meta),
      past,
      future,
      saveState: 'dirty',
      revision: state.revision + 1,
    });
    scheduleSave();
  },

  redo(): void {
    const state = useCharacterStore.getState();
    if (!state.doc || !state.meta || state.future.length === 0) return;
    const next = state.future[0];
    const future = state.future.slice(1);
    const past = pushSnapshot(state.past, state.doc, UNDO_LIMIT);
    useCharacterStore.setState({
      doc: next,
      meta: applyUpdatedAt(state.meta),
      past,
      future,
      saveState: 'dirty',
      revision: state.revision + 1,
    });
    scheduleSave();
  },

  /** 立即落盘（不等防抖）；关闭窗口时也会被主进程通过 flush 请求触发。 */
  async forceSave(): Promise<boolean> {
    // R5：P2 文本输入可能还有最多 800ms 的本地草稿；所有强制落盘路径先同步提交。
    flushPendingDrafts();
    clearSaveTimer();
    const state = useCharacterStore.getState();
    if (!state.characterId || !state.doc || !state.meta) return true;
    return enqueueSave();
  },

  async retrySave(): Promise<boolean> {
    return characterActions.forceSave();
  },

  /** 元信息修改（不进撤销栈；改名等走这里）。 */
  setMeta(
    patch: Partial<
      Pick<
        CharacterMeta,
        'name' | 'aliases' | 'source' | 'tags' | 'summary' | 'coverElementId' | 'note'
      >
    >,
  ): boolean {
    const state = useCharacterStore.getState();
    if (!state.meta || !state.doc) return false;
    const next: CharacterMeta = applyUpdatedAt({ ...state.meta, ...patch });
    if (!next.name.trim()) return false;
    next.name = next.name.trim();
    useCharacterStore.setState({
      meta: next,
      saveState: 'dirty',
      revision: state.revision + 1,
    });
    scheduleSave();
    return true;
  },

  async rename(name: string): Promise<boolean> {
    if (!characterActions.setMeta({ name })) return false;
    return characterActions.forceSave();
  },

  /** 删除当前角色（二次确认由 P4 负责）。 */
  async removeCurrent(): Promise<boolean> {
    const state = useCharacterStore.getState();
    if (!state.characterId) return false;
    try {
      unwrap(await getQws().characters.remove(state.characterId));
    } catch {
      return false;
    }
    clearSaveTimer();
    openToken += 1;
    useCharacterStore.setState({ ...initialState });
    selectionActions.clearAll();
    viewportActions.reset();
    return true;
  },

  clearLoadError(): void {
    useCharacterStore.setState({ loadError: null, loadErrorPath: null });
  },

  hasUnsavedChanges(): boolean {
    const { saveState } = useCharacterStore.getState();
    return saveState === 'dirty' || saveState === 'saving' || saveState === 'error';
  },
};

/* --------------------------------- 选择器 -------------------------------- */

export function useCharacterDoc(): CanvasDoc | null {
  return useCharacterStore((state) => state.doc);
}

export function useCharacterMeta(): CharacterMeta | null {
  return useCharacterStore((state) => state.meta);
}

export function useCharacterStatus(): CharacterStatus {
  return useCharacterStore((state) => state.status);
}

export function useCharacterLoadError(): { message: string | null; path: string | null } {
  const message = useCharacterStore((state) => state.loadError);
  const path = useCharacterStore((state) => state.loadErrorPath);
  return { message, path };
}

export function useCanUndo(): boolean {
  return useCharacterStore((state) => state.past.length > 0);
}

export function useCanRedo(): boolean {
  return useCharacterStore((state) => state.future.length > 0);
}

export function useSaveStatus(): { saveState: CharacterSaveState; saveError: string | null } {
  const saveState = useCharacterStore((state) => state.saveState);
  const saveError = useCharacterStore((state) => state.saveError);
  return { saveState, saveError };
}

/* ----------------------------- 测试辅助（内部） ---------------------------- */

/** 仅供单测：清空防抖计时器与 store 状态。 */
export function resetCharacterStoreForTests(): void {
  clearSaveTimer();
  saveChain = Promise.resolve(true);
  openToken += 1;
  useCharacterStore.setState({ ...initialState });
}
