import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AI_DEFAULTS } from '../../shared/ai';
import type { QwsApi } from '../../shared/ipc';
import type { CanvasDoc, CharacterMeta } from '../../shared/types';
import {
  characterActions,
  resetCharacterStoreForTests,
  useCharacterStore,
} from './characterStore';
import { registerDraftFlush, resetPendingDraftsForTests } from './pendingDrafts';

function makeMeta(overrides: Partial<CharacterMeta> = {}): CharacterMeta {
  return {
    id: 'char-1',
    name: '测试角色',
    aliases: [],
    source: '',
    tags: [],
    summary: '',
    coverElementId: null,
    note: '',
    createdAt: '2026-11-24T00:00:00.000Z',
    updatedAt: '2026-11-24T00:00:00.000Z',
    ...overrides,
  };
}

function makeDoc(characterId = 'char-1'): CanvasDoc {
  return {
    characterId,
    categories: [
      {
        id: 'cat-1',
        kind: 'outfit',
        name: '巫女服',
        typeLabel: null,
        aliases: [],
        sourceNote: '',
        note: '',
        order: 1,
        disabled: false,
        checklist: [
          { id: 'item-1', name: '分层', checked: false, note: '', order: 1 },
          { id: 'item-2', name: '配色', checked: false, note: '', order: 2 },
        ],
      },
    ],
    containers: [],
    elements: [],
  };
}

function textElement(id: string) {
  return {
    id,
    type: 'text' as const,
    x: 0,
    y: 0,
    width: 100,
    height: 40,
    z: 1,
    text: id,
    size: 'body' as const,
    bold: false,
    color: 'default' as const,
  };
}

const OK_SAVE = { ok: true as const, data: { savedAt: '2026-11-24T01:00:00.000Z' } };

function createApi(): QwsApi {
  return {
    app: {
      getInfo: async () => ({
        ok: true,
        data: {
          dataRoot: 'D:/qws',
          writable: true,
          dataVersion: 1,
          schemaVersion: 1,
          appVersion: '0.1.0',
          electronVersion: '45.0.0',
          platform: 'win32',
        },
      }),
      openDataRoot: async () => ({ ok: true, data: null }),
      onFlushRequest: () => () => undefined,
    },
    characters: {
      list: async () => ({ ok: true, data: [] }),
      listFailures: async () => ({ ok: true, data: [] }),
      revealFolder: async () => ({ ok: true, data: null }),
      create: async () => {
        throw new Error('未使用');
      },
      load: async () => ({ ok: true, data: { meta: makeMeta(), doc: makeDoc() } }),
      save: async () => OK_SAVE,
      remove: async () => ({ ok: true, data: null }),
    },
    images: {
      pick: async () => ({ ok: true, data: { canceled: true, files: [] } }),
      importImage: async () => {
        throw new Error('未使用');
      },
    },
    terms: {
      list: async () => ({ ok: true, data: [] }),
      save: async () => {
        throw new Error('未使用');
      },
      remove: async () => ({ ok: true, data: null }),
      references: async () => ({ ok: true, data: { count: 0, references: [] } }),
      importImage: async () => {
        throw new Error('未使用');
      },
    },
    templates: {
      getAll: async () => ({ ok: true, data: [] }),
      save: async () => {
        throw new Error('未使用');
      },
    },
    ai: { recognize: async () => {throw Error()}, cancel:async () => ({ok:true,data:null}) },
    settings: {
      save: async () => {throw Error()},
      get: async () => ({
        ok: true,
        data: { ai:{...AI_DEFAULTS,hasKey:false}, dataVersion: 1, schemaVersion: 1, createdAt: '2026-11-24T00:00:00.000Z' },
      }),
    },
    export: {
      chooseDirectory: async () => ({ ok: true, data: null }),
      writeReport: async () => {
        throw new Error('未使用');
      },
    },
  };
}

function installApi(api: QwsApi): void {
  (globalThis as unknown as { window: { qws: QwsApi } }).window = { qws: api };
}

beforeEach(() => {
  vi.useFakeTimers();
  installApi(createApi());
});

afterEach(() => {
  resetCharacterStoreForTests();
  resetPendingDraftsForTests();
  vi.useRealTimers();
  Reflect.deleteProperty(globalThis, 'window');
});

const state = () => useCharacterStore.getState();

describe('打开与关闭', () => {
  it('打开角色后历史为空、状态 ready', async () => {
    await expect(characterActions.open('char-1')).resolves.toBe(true);
    expect(state().status).toBe('ready');
    expect(state().doc?.characterId).toBe('char-1');
    expect(state().past).toHaveLength(0);
    expect(state().future).toHaveLength(0);
    expect(state().saveState).toBe('saved');
  });

  it('读取失败进入 error 并带文件路径', async () => {
    const api = createApi();
    api.characters.load = async () => ({
      ok: false,
      error: {
        code: 'PARSE_ERROR',
        message: 'JSON 解析失败：画布.json',
        detail: { path: 'E:/数据/角色/x/画布.json' },
      },
    });
    installApi(api);

    await expect(characterActions.open('bad')).resolves.toBe(false);
    expect(state().status).toBe('error');
    expect(state().loadError).toContain('JSON 解析失败');
    expect(state().loadErrorPath).toBe('E:/数据/角色/x/画布.json');
  });

  it('切换角色前先落盘上一个角色', async () => {
    const order: string[] = [];
    const api = createApi();
    api.characters.load = async (characterId: string) => {
      order.push(`load:${characterId}`);
      return { ok: true, data: { meta: makeMeta({ id: characterId }), doc: makeDoc(characterId) } };
    };
    api.characters.save = async (characterId: string) => {
      order.push(`save:${characterId}`);
      return OK_SAVE;
    };
    installApi(api);

    await characterActions.open('char-a');
    characterActions.commit((draft) => {
      draft.elements.push(textElement('el-1'));
    });
    await characterActions.open('char-b');

    expect(order.indexOf('save:char-a')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('save:char-a')).toBeLessThan(order.indexOf('load:char-b'));
    expect(state().characterId).toBe('char-b');
  });
});

describe('撤销 / 重做（R7）', () => {
  it('连续 30 步修改可逐步撤销与重做', async () => {
    await characterActions.open('char-1');
    for (let index = 0; index < 30; index += 1) {
      characterActions.commit((draft) => {
        draft.elements.push(textElement(`el-${index}`));
      });
    }
    expect(state().doc?.elements).toHaveLength(30);
    expect(state().past).toHaveLength(30);

    for (let index = 0; index < 30; index += 1) characterActions.undo();
    expect(state().doc?.elements).toHaveLength(0);
    expect(state().past).toHaveLength(0);
    expect(state().future).toHaveLength(30);

    for (let index = 0; index < 30; index += 1) characterActions.redo();
    expect(state().doc?.elements).toHaveLength(30);
    expect(state().future).toHaveLength(0);
  });

  it('删容器 → 撤销能找回来，元素原地不动', async () => {
    const api = createApi();
    const doc = makeDoc();
    doc.elements = [textElement('el-1')];
    doc.containers = [
      {
        id: 'c1',
        title: '上衣层',
        categoryId: 'cat-1',
        note: '',
        colorIndex: 0,
        order: 1,
        shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
        elementIds: ['el-1'],
      },
    ];
    api.characters.load = async () => ({ ok: true, data: { meta: makeMeta(), doc } });
    installApi(api);
    await characterActions.open('char-1');

    characterActions.commit((draft) => {
      draft.containers = draft.containers.filter((container) => container.id !== 'c1');
    });
    expect(state().doc?.containers).toHaveLength(0);
    expect(state().doc?.elements).toHaveLength(1);

    characterActions.undo();
    expect(state().doc?.containers).toHaveLength(1);
    expect(state().doc?.containers[0].elementIds).toEqual(['el-1']);
    expect(state().doc?.elements).toHaveLength(1);
  });

  it('删元素 → 撤销能找回来', async () => {
    const api = createApi();
    const doc = makeDoc();
    doc.elements = [textElement('el-1'), textElement('el-2')];
    api.characters.load = async () => ({ ok: true, data: { meta: makeMeta(), doc } });
    installApi(api);
    await characterActions.open('char-1');

    characterActions.commit((draft) => {
      draft.elements = draft.elements.filter((element) => element.id !== 'el-2');
    });
    expect(state().doc?.elements.map((element) => element.id)).toEqual(['el-1']);

    characterActions.undo();
    expect(state().doc?.elements.map((element) => element.id)).toEqual(['el-1', 'el-2']);
  });

  it('跨画布 / 划分 / 清单连续修改可逐步回退', async () => {
    await characterActions.open('char-1');
    characterActions.commit((draft) => {
      draft.elements.push(textElement('el-1'));
    });
    characterActions.commit((draft) => {
      draft.containers.push({
        id: 'c1',
        title: '容器',
        categoryId: 'cat-1',
        note: '',
        colorIndex: 0,
        order: 1,
        shape: { kind: 'rect', x: 0, y: 0, width: 10, height: 10 },
        elementIds: ['el-1'],
      });
    });
    characterActions.commit((draft) => {
      draft.categories[0].checklist[0].checked = true;
    });

    expect(state().doc?.categories[0].checklist[0].checked).toBe(true);
    characterActions.undo();
    expect(state().doc?.categories[0].checklist[0].checked).toBe(false);
    characterActions.undo();
    expect(state().doc?.containers).toHaveLength(0);
    characterActions.undo();
    expect(state().doc?.elements).toHaveLength(0);

    characterActions.redo();
    characterActions.redo();
    characterActions.redo();
    expect(state().doc?.elements).toHaveLength(1);
    expect(state().doc?.containers).toHaveLength(1);
    expect(state().doc?.categories[0].checklist[0].checked).toBe(true);
  });

  it('容量 50 步，超出丢弃最旧快照', async () => {
    await characterActions.open('char-1');
    for (let index = 0; index < 60; index += 1) {
      characterActions.commit((draft) => {
        draft.elements.push(textElement(`el-${index}`));
      });
    }
    expect(state().past).toHaveLength(50);
    for (let index = 0; index < 60; index += 1) characterActions.undo();
    expect(state().past).toHaveLength(0);
    expect(state().doc?.elements).toHaveLength(10);
  });

  it('打开角色时历史为空', async () => {
    await characterActions.open('char-1');
    characterActions.commit((draft) => {
      draft.elements.push(textElement('el-1'));
    });
    expect(state().past).toHaveLength(1);
    await characterActions.open('char-2');
    expect(state().past).toHaveLength(0);
    expect(state().future).toHaveLength(0);
  });
});

describe('保存状态', () => {
  it('forceSave 写入当前文档并标记已保存', async () => {
    const save = vi.fn(async () => OK_SAVE);
    const api = createApi();
    api.characters.save = save;
    installApi(api);
    await characterActions.open('char-1');

    characterActions.commit((draft) => {
      draft.elements.push(textElement('el-1'));
    });
    expect(state().saveState).toBe('dirty');
    await expect(characterActions.forceSave()).resolves.toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    expect(state().saveState).toBe('saved');
  });

  it('forceSave 先同步 flush 局部草稿，再落盘（R5 关窗不丢最后一段文字）', async () => {
    let savedElements = 0;
    const api = createApi();
    api.characters.save = vi.fn(async (_id, payload) => {
      savedElements = payload.doc.elements.length;
      return OK_SAVE;
    });
    installApi(api);
    await characterActions.open('char-1');

    // 模拟 P2 文本输入：草稿还在组件本地，尚未进 store。
    registerDraftFlush(() => {
      characterActions.commit((draft) => {
        draft.elements.push(textElement('draft-1'));
      });
    });
    expect(state().doc?.elements).toHaveLength(0);

    await expect(characterActions.forceSave()).resolves.toBe(true);
    expect(state().doc?.elements).toHaveLength(1);
    expect(savedElements).toBe(1);
  });

  it('修改后 1 秒防抖自动落盘；撤销后同样落盘', async () => {
    const save = vi.fn(async () => OK_SAVE);
    const api = createApi();
    api.characters.save = save;
    installApi(api);
    await characterActions.open('char-1');

    characterActions.commit((draft) => {
      draft.elements.push(textElement('el-1'));
    });
    expect(save).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(state().saveState).toBe('saved');

    characterActions.undo();
    expect(state().doc?.elements).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).toHaveBeenCalledTimes(2);
    expect(state().saveState).toBe('saved');
  });

  it('保存失败进入 error，可重试', async () => {
    const save = vi.fn<QwsApi['characters']['save']>(async () => ({
      ok: false as const,
      error: { code: 'IO_ERROR' as const, message: '磁盘满了' },
    }));
    const api = createApi();
    api.characters.save = save;
    installApi(api);
    await characterActions.open('char-1');

    characterActions.commit((draft) => {
      draft.elements.push(textElement('el-1'));
    });
    await expect(characterActions.forceSave()).resolves.toBe(false);
    expect(state().saveState).toBe('error');
    expect(state().saveError).toBe('磁盘满了');

    save.mockImplementation(async () => OK_SAVE);
    await expect(characterActions.retrySave()).resolves.toBe(true);
    expect(state().saveState).toBe('saved');
  });
});

describe('元信息与删除', () => {
  it('setMeta 去空格、不进撤销栈；空名被拒绝', async () => {
    await characterActions.open('char-1');
    expect(characterActions.setMeta({ name: '  新名字  ' })).toBe(true);
    expect(state().meta?.name).toBe('新名字');
    expect(state().past).toHaveLength(0);
    expect(state().saveState).toBe('dirty');
    expect(characterActions.setMeta({ name: '   ' })).toBe(false);
  });

  it('removeCurrent 删除后回到 idle', async () => {
    const remove = vi.fn(async () => ({ ok: true as const, data: null }));
    const api = createApi();
    api.characters.remove = remove;
    installApi(api);
    await characterActions.open('char-1');

    await expect(characterActions.removeCurrent()).resolves.toBe(true);
    expect(remove).toHaveBeenCalledWith('char-1');
    expect(state().status).toBe('idle');
    expect(state().characterId).toBeNull();
  });
});
