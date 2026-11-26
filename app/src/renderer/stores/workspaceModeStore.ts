/**
 * 工作台模式 store（R13、§7.2）：画布 / 划分。
 * 切换时强制落盘、清空容器选择、保留元素选择。
 */

import { create } from 'zustand';

import { characterActions } from './characterStore';
import { selectionActions } from './selectionStore';

export type WorkspaceMode = 'canvas' | 'partition';

export interface WorkspaceModeState {
  mode: WorkspaceMode;
}

export const useWorkspaceModeStore = create<WorkspaceModeState>(() => ({ mode: 'canvas' }));

export const workspaceModeActions = {
  /** 切换模式；落盘失败返回 false 且不切换，避免丢掉未保存修改。 */
  async setMode(mode: WorkspaceMode, options: { flush?: boolean } = {}): Promise<boolean> {
    if (useWorkspaceModeStore.getState().mode === mode) return true;
    if (options.flush !== false) {
      const saved = await characterActions.forceSave();
      if (!saved) return false;
    }
    selectionActions.clearContainers();
    useWorkspaceModeStore.setState({ mode });
    return true;
  },

  /** 打开角色 / 从 URL 进入时直接设定，不触发落盘。 */
  reset(mode: WorkspaceMode = 'canvas'): void {
    useWorkspaceModeStore.setState({ mode });
  },
};

export interface WorkspaceModeApi extends WorkspaceModeState {
  isCanvas: boolean;
  isPartition: boolean;
  setMode: typeof workspaceModeActions.setMode;
}

export function useWorkspaceMode(): WorkspaceModeApi {
  const mode = useWorkspaceModeStore((state) => state.mode);
  return {
    mode,
    isCanvas: mode === 'canvas',
    isPartition: mode === 'partition',
    setMode: workspaceModeActions.setMode,
  };
}
