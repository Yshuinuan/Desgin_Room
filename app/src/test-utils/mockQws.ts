/** 渲染层 store 单测用的 window.qws 桩。 */

import { AI_DEFAULTS } from '../shared/ai';
import type { QwsApi } from '../shared/ipc';
import type { CanvasDoc, CharacterMeta } from '../shared/types';

export function makeMeta(overrides: Partial<CharacterMeta> = {}): CharacterMeta {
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

export function makeDoc(characterId = 'char-1'): CanvasDoc {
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

export const OK_SAVE = {
  ok: true as const,
  data: { savedAt: '2026-11-24T01:00:00.000Z' },
};

export function createMockQws(configure?: (api: QwsApi) => void): QwsApi {
  const api: QwsApi = {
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
        throw new Error('mock: create 未实现');
      },
      load: async (characterId: string) => ({
        ok: true,
        data: { meta: makeMeta({ id: characterId }), doc: makeDoc(characterId) },
      }),
      save: async () => OK_SAVE,
      remove: async () => ({ ok: true, data: null }),
    },
    images: {
      pick: async () => ({ ok: true, data: { canceled: true, files: [] } }),
      importImage: async () => {
        throw new Error('mock: importImage 未实现');
      },
    },
    terms: {
      list: async () => ({ ok: true, data: [] }),
      save: async () => {
        throw new Error('mock: terms.save 未实现');
      },
      remove: async () => ({ ok: true, data: null }),
      references: async () => ({ ok: true, data: { count: 0, references: [] } }),
      importImage: async () => {
        throw new Error('mock: terms.importImage 未实现');
      },
    },
    templates: {
      getAll: async () => ({ ok: true, data: [] }),
      save: async () => {
        throw new Error('mock: templates.save 未实现');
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
        throw new Error('mock: writeReport 未实现');
      },
    },
  };
  configure?.(api);
  return api;
}

export function installMockQws(api: QwsApi): void {
  (globalThis as unknown as { window: { qws: QwsApi } }).window = { qws: api };
}

export function uninstallMockQws(): void {
  Reflect.deleteProperty(globalThis, 'window');
}
