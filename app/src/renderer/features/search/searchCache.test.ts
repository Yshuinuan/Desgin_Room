import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { summarizeCharacter } from '../../../shared/domain';
import type { CharacterSummary } from '../../../shared/types';
import {
  createMockQws,
  installMockQws,
  makeDoc,
  makeMeta,
  uninstallMockQws,
} from '../../../test-utils/mockQws';
import {
  invalidateSearchCache,
  loadSearchIndex,
  peekSearchIndex,
  SEARCH_CACHE_TTL_MS,
} from './searchCache';
import { searchIndex } from './searchModel';

function summaryOf(id: string, name: string, source = ''): CharacterSummary {
  return summarizeCharacter(makeMeta({ id, name, source }), makeDoc(id));
}

const NOW = new Date('2026-11-25T00:00:00.000Z');

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  invalidateSearchCache();
});

afterEach(() => {
  uninstallMockQws();
  invalidateSearchCache();
  vi.useRealTimers();
});

describe('搜索数据加载与 10 秒缓存（R5、R10）', () => {
  it('加载全部角色文档 + 全部词条，缓存内不重复读盘', async () => {
    const counters = { list: 0, load: 0, terms: 0 };
    const summaries = [summaryOf('c1', '角色一'), summaryOf('c2', '角色二')];
    const api = createMockQws();
    api.characters.list = async () => {
      counters.list += 1;
      return { ok: true, data: summaries };
    };
    api.characters.load = async (characterId) => {
      counters.load += 1;
      const name = characterId === 'c1' ? '角色一' : '角色二';
      return { ok: true, data: { meta: makeMeta({ id: characterId, name }), doc: makeDoc(characterId) } };
    };
    api.terms.list = async () => {
      counters.terms += 1;
      return { ok: true, data: [] };
    };
    installMockQws(api);

    const first = await loadSearchIndex();
    expect(first.fromCache).toBe(false);
    expect(counters).toEqual({ list: 1, load: 2, terms: 1 });
    expect(first.index.characters).toHaveLength(2);
    // 加载结果直接可用于检索（角色名命中）。
    expect(searchIndex(first.index, '角色一')).toHaveLength(1);

    const second = await loadSearchIndex();
    expect(second.fromCache).toBe(true);
    expect(counters.list).toBe(1);
    expect(counters.load).toBe(2);
    expect(peekSearchIndex()).not.toBeNull();
  });

  it('超过 10 秒后重新读盘', async () => {
    let listCalls = 0;
    const api = createMockQws();
    api.characters.list = async () => {
      listCalls += 1;
      return { ok: true, data: [summaryOf('c1', '角色一')] };
    };
    installMockQws(api);

    await loadSearchIndex();
    expect(listCalls).toBe(1);

    vi.setSystemTime(new Date(NOW.getTime() + SEARCH_CACHE_TTL_MS + 1));
    const reloaded = await loadSearchIndex();
    expect(reloaded.fromCache).toBe(false);
    expect(listCalls).toBe(2);
  });

  it('force / invalidate 立刻刷新；并发调用只读一次盘', async () => {
    const counters = { list: 0 };
    const api = createMockQws();
    api.characters.list = async () => {
      counters.list += 1;
      return { ok: true, data: [summaryOf('c1', '角色一')] };
    };
    installMockQws(api);

    const [a, b] = await Promise.all([loadSearchIndex(), loadSearchIndex()]);
    expect(a.fromCache).toBe(false);
    expect(b.fromCache).toBe(false);
    expect(counters.list).toBe(1);

    await loadSearchIndex({ force: true });
    expect(counters.list).toBe(2);

    invalidateSearchCache();
    expect(peekSearchIndex()).toBeNull();
    await loadSearchIndex();
    expect(counters.list).toBe(3);
  });
});

describe('坏数据降级（R9）', () => {
  it('单个角色读坏：跳过它并记入 failures，其余角色照常可搜', async () => {
    const api = createMockQws();
    api.characters.list = async () => ({
      ok: true,
      data: [summaryOf('good', '好角色'), summaryOf('bad', '坏角色')],
    });
    api.characters.load = async (characterId) => {
      if (characterId === 'bad') {
        return {
          ok: false,
          error: {
            code: 'PARSE_ERROR',
            message: 'JSON 损坏',
            detail: { path: 'D:/qws/角色/坏角色/角色.json' },
          },
        };
      }
      return {
        ok: true,
        data: {
          meta: makeMeta({ id: characterId, name: '好角色', aliases: ['good-alias'] }),
          doc: makeDoc(characterId),
        },
      };
    };
    api.terms.list = async () => ({
      ok: false,
      error: { code: 'PARSE_ERROR', message: '词条 JSON 损坏' },
    });
    installMockQws(api);

    const { index } = await loadSearchIndex({ force: true });
    expect(index.characters).toHaveLength(1);
    expect(index.failures).toEqual([
      { characterId: 'bad', name: '坏角色', message: 'JSON 损坏' },
    ]);
    expect(index.warnings[0]).toContain('1 个收藏品读取失败');
    expect(index.warnings[1]).toContain('词条读取失败');
    expect(index.terms).toHaveLength(0);
    // 好角色仍可搜；词条退化为空但角色检索可用。
    expect(searchIndex(index, 'good-alias').length).toBeGreaterThan(0);
  });

  it('角色列表都读不了时整体失败，且不缓存坏结果', async () => {
    const api = createMockQws();
    api.characters.list = async () => ({
      ok: false,
      error: { code: 'IO_ERROR', message: '读取角色目录失败' },
    });
    installMockQws(api);

    await expect(loadSearchIndex({ force: true })).rejects.toThrow('读取角色目录失败');
    expect(peekSearchIndex()).toBeNull();
  });
});
