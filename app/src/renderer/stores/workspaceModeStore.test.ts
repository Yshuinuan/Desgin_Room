import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createMockQws,
  installMockQws,
  OK_SAVE,
  uninstallMockQws,
} from '../../test-utils/mockQws';
import { characterActions, resetCharacterStoreForTests } from './characterStore';
import { selectionActions, useSelectionStore } from './selectionStore';
import { useWorkspaceModeStore, workspaceModeActions } from './workspaceModeStore';

afterEach(() => {
  resetCharacterStoreForTests();
  selectionActions.clearAll();
  workspaceModeActions.reset('canvas');
  uninstallMockQws();
});

describe('工作台模式（R13）', () => {
  it('切换模式前强制落盘、清空容器选择、保留元素选择', async () => {
    const save = vi.fn(async () => OK_SAVE);
    const api = createMockQws();
    api.characters.save = save;
    installMockQws(api);

    await characterActions.open('char-1');
    selectionActions.setElements(['el-1', 'el-2']);
    selectionActions.setContainers(['c-1']);

    await expect(workspaceModeActions.setMode('partition')).resolves.toBe(true);
    expect(useWorkspaceModeStore.getState().mode).toBe('partition');
    expect(save).toHaveBeenCalledTimes(1);
    expect(useSelectionStore.getState().elementIds).toEqual(['el-1', 'el-2']);
    expect(useSelectionStore.getState().containerIds).toEqual([]);
  });

  it('落盘失败时不切换模式', async () => {
    const api = createMockQws();
    api.characters.save = vi.fn(async () => ({
      ok: false as const,
      error: { code: 'IO_ERROR' as const, message: '磁盘满了' },
    }));
    installMockQws(api);

    await characterActions.open('char-1');
    characterActions.commit((draft) => {
      draft.elements.push({
        id: 'el-1',
        type: 'text',
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        z: 1,
        text: 'x',
        size: 'body',
        bold: false,
        color: 'default',
      });
    });

    await expect(workspaceModeActions.setMode('partition')).resolves.toBe(false);
    expect(useWorkspaceModeStore.getState().mode).toBe('canvas');
  });

  it('同一模式重复设置不落盘', async () => {
    const save = vi.fn(async () => OK_SAVE);
    const api = createMockQws();
    api.characters.save = save;
    installMockQws(api);

    await characterActions.open('char-1');
    await expect(workspaceModeActions.setMode('canvas')).resolves.toBe(true);
    expect(save).not.toHaveBeenCalled();
  });
});
