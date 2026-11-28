import { describe, expect, it } from 'vitest';

import type {
  CanvasDoc,
  CanvasElement,
  CharacterMeta,
  CharacterSummary,
  KindConfig,
} from '../../../shared/types';
import {
  collectTags,
  countDeletionImpact,
  coverView,
  defaultCreateKindId,
  deletionMessage,
  duplicateNameHint,
  EMPTY_CHARACTER_FORM,
  filterAndSortCharacters,
  formatCategoryCount,
  formatCounts,
  formatDateTime,
  formatRelativeTime,
  formatTabCount,
  formFromMeta,
  formToCreateInput,
  formToMetaPatch,
  hasActiveFilter,
  homeTabLabel,
  nameInitial,
  parseHomeTab,
  readHomeTab,
  readLastOtherKindId,
  splitByHomeTab,
  splitList,
  summarizeWall,
  tabOfKindId,
  validateCharacterForm,
  writeHomeTab,
  writeLastOtherKindId,
  type StorageLike,
} from './homeModel';

/* ------------------------------- 构造数据 ------------------------------- */

function makeCharacter(
  patch: Partial<CharacterSummary> & { id: string; name: string },
): CharacterSummary {
  const base: CharacterSummary = {
    id: '',
    name: '',
    source: '',
    tags: [],
    summary: '',
    coverElementId: null,
    coverUrl: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    outfitCount: 0,
    actionCount: 0,
    categoryCount: 0,
    progress: 0,
    unarchivedCount: 0,
    elementCount: 0,
  };
  return { ...base, ...patch };
}

function makeMeta(patch: Partial<CharacterMeta> & { id: string; name: string }): CharacterMeta {
  const base: CharacterMeta = {
    id: '',
    name: '',
    aliases: [],
    source: '',
    tags: [],
    summary: '',
    coverElementId: null,
    note: '',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  return { ...base, ...patch };
}

function imageElement(id: string): CanvasElement {
  return {
    id,
    type: 'image',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    z: 0,
    fileName: `${id}.png`,
    originalName: `${id}.png`,
    pixelWidth: 100,
    pixelHeight: 100,
    byteSize: 1024,
  };
}

function textElement(id: string): CanvasElement {
  return {
    id,
    type: 'text',
    x: 0,
    y: 0,
    width: 100,
    height: 40,
    z: 1,
    text: id,
    size: 'body',
    bold: false,
    color: 'default',
  };
}

function termCardElement(id: string): CanvasElement {
  return {
    id,
    type: 'termCard',
    x: 0,
    y: 0,
    width: 120,
    height: 80,
    z: 2,
    termId: 'sterm001',
  };
}

/* --------------------------------- 封面 --------------------------------- */

describe('封面回退（AC2）', () => {
  it('有 coverUrl 时用图片', () => {
    expect(
      coverView({ name: '巫女', coverUrl: 'qws://character/a/b.png' }),
    ).toEqual({ kind: 'image', url: 'qws://character/a/b.png' });
  });

  it('没有封面图时回退到名字首字', () => {
    expect(coverView({ name: '巫女', coverUrl: null })).toEqual({ kind: 'letter', letter: '巫' });
  });

  it('coverUrl 只有空白也回退首字（不产生空 img）', () => {
    expect(coverView({ name: '雾岛', coverUrl: '   ' })).toEqual({ kind: 'letter', letter: '雾' });
  });

  it('首字按字素取，emoji 不拆成半个代理对；空名回退问号', () => {
    expect(nameInitial('🎭巫女')).toBe('🎭');
    expect(nameInitial('  巫女  ')).toBe('巫');
    expect(nameInitial('')).toBe('?');
    expect(nameInitial('   ')).toBe('?');
  });
});

/* -------------------------------- 卡片文案 ------------------------------- */

describe('卡片文案', () => {
  it('服装 / 动作计数使用 01 原文', () => {
    expect(formatCounts({ outfitCount: 2, actionCount: 1 })).toBe('服装 2 套 · 动作 1 个');
  });
});

/* ------------------------------ 排序与筛选 ------------------------------ */

describe('排序与筛选（R4、AC3）', () => {
  const a = makeCharacter({
    id: 'a',
    name: '阿离',
    updatedAt: '2026-11-03T10:00:00.000Z',
    progress: 80,
    unarchivedCount: 0,
    tags: ['和风', '巫女'],
  });
  const b = makeCharacter({
    id: 'b',
    name: '白露',
    updatedAt: '2026-11-01T10:00:00.000Z',
    progress: 20,
    unarchivedCount: 3,
    tags: ['和风'],
  });
  const c = makeCharacter({
    id: 'c',
    name: '长歌',
    updatedAt: '2026-11-02T10:00:00.000Z',
    progress: 100,
    unarchivedCount: 1,
    tags: ['现代'],
  });
  const characters = [a, b, c];

  it('最近编辑：updatedAt 倒序', () => {
    expect(
      filterAndSortCharacters(characters, { sort: 'recent', filter: 'all', tag: null }).map(
        (item) => item.name,
      ),
    ).toEqual(['阿离', '长歌', '白露']);
  });

  it('名字：按中文排序', () => {
    expect(
      filterAndSortCharacters(characters, { sort: 'name', filter: 'all', tag: null }).map(
        (item) => item.name,
      ),
    ).toEqual(['阿离', '白露', '长歌']);
  });

  it('进度从低到高', () => {
    expect(
      filterAndSortCharacters(characters, { sort: 'progress', filter: 'all', tag: null }).map(
        (item) => item.progress,
      ),
    ).toEqual([20, 80, 100]);
  });

  it('没拆完 = 进度 < 100', () => {
    expect(
      filterAndSortCharacters(characters, { sort: 'recent', filter: 'unfinished', tag: null }).map(
        (item) => item.name,
      ),
    ).toEqual(['阿离', '白露']);
  });

  it('有未归档 = unarchivedCount > 0', () => {
    expect(
      filterAndSortCharacters(characters, { sort: 'recent', filter: 'unarchived', tag: null }).map(
        (item) => item.name,
      ),
    ).toEqual(['长歌', '白露']);
  });

  it('按标签 + 排序叠加', () => {
    expect(
      filterAndSortCharacters(characters, { sort: 'progress', filter: 'tag', tag: '和风' }).map(
        (item) => item.name,
      ),
    ).toEqual(['白露', '阿离']);
  });

  it('按标签筛选但没选标签时结果为空', () => {
    expect(filterAndSortCharacters(characters, { sort: 'recent', filter: 'tag', tag: null })).toEqual(
      [],
    );
  });

  it('不修改入参数组', () => {
    const input = [c, b, a];
    filterAndSortCharacters(input, { sort: 'name', filter: 'all', tag: null });
    expect(input.map((item) => item.id)).toEqual(['c', 'b', 'a']);
  });

  it('hasActiveFilter 区分默认态', () => {
    expect(hasActiveFilter({ filter: 'all', tag: null })).toBe(false);
    expect(hasActiveFilter({ filter: 'unarchived', tag: null })).toBe(true);
    expect(hasActiveFilter({ filter: 'all', tag: '和风' })).toBe(true);
  });

  it('collectTags 去重、去空、排序', () => {
    const withDup = [
      makeCharacter({ id: 'x', name: 'X', tags: ['和风', '巫女', ' '] }),
      makeCharacter({ id: 'y', name: 'Y', tags: ['和风', '现代'] }),
    ];
    expect(collectTags(withDup)).toEqual(['和风', '巫女', '现代']);
  });

  it('summarizeWall 统计总数 / 没拆完 / 有未归档', () => {
    expect(summarizeWall(characters)).toEqual({ total: 3, unfinished: 2, unarchived: 2 });
  });
});

/* --------------------------------- 表单 --------------------------------- */

describe('新建 / 编辑表单（R2、R3）', () => {
  it('splitList 支持中英文逗号、顿号、分号并去重', () => {
    expect(splitList('和风、巫女, miko；和风;  ')).toEqual(['和风', '巫女', 'miko']);
  });

  it('名字必填，去首尾空格后为空则报错', () => {
    expect(validateCharacterForm({ ...EMPTY_CHARACTER_FORM, name: '   ' })).toEqual({
      name: '名字不能为空',
    });
    expect(validateCharacterForm({ ...EMPTY_CHARACTER_FORM, name: ' 巫女 ' })).toEqual({});
  });

  it('formFromMeta 把别名 / 标签转成可编辑文本', () => {
    const meta = makeMeta({
      id: 'a',
      name: '巫女',
      aliases: ['miko', '巫女小姐'],
      source: '雾岛物语',
      tags: ['和风'],
      summary: '一句话',
      note: '备注',
    });
    expect(formFromMeta(meta)).toEqual({
      name: '巫女',
      aliases: 'miko、巫女小姐',
      source: '雾岛物语',
      tags: '和风',
      summary: '一句话',
      note: '备注',
    });
  });

  it('formToCreateInput 去掉名字首尾空格并拆分列表', () => {
    expect(
      formToCreateInput({
        name: '  巫女  ',
        aliases: 'miko、巫女小姐',
        source: ' 雾岛物语 ',
        tags: '和风, 巫女',
        summary: ' 一句话 ',
        note: ' 备注 ',
      }),
    ).toEqual({
      name: '巫女',
      aliases: ['miko', '巫女小姐'],
      source: '雾岛物语',
      tags: ['和风', '巫女'],
      summary: '一句话',
      note: '备注',
    });
  });

  it('formToMetaPatch 只产出可编辑的元信息字段', () => {
    const patch = formToMetaPatch({ ...EMPTY_CHARACTER_FORM, name: ' 巫女 ' });
    expect(patch.name).toBe('巫女');
    expect(Object.keys(patch).sort()).toEqual(['aliases', 'name', 'note', 'source', 'summary', 'tags']);
  });

  it('重名只提示不阻止；编辑时排除自己；空名不提示', () => {
    const existing = [
      { id: 'a', name: '巫女' },
      { id: 'b', name: '阿离' },
    ];
    expect(duplicateNameHint(existing, ' 巫女 ')).toBe('已有同名收藏品，仍可创建');
    expect(duplicateNameHint(existing, '巫女', 'a')).toBeNull();
    expect(duplicateNameHint(existing, '   ')).toBeNull();
    expect(duplicateNameHint(existing, '新角色')).toBeNull();
  });
});

/* ------------------------------ 删除影响 -------------------------------- */

describe('删除角色数量（R3、AC4）', () => {
  const doc: CanvasDoc = {
    characterId: 'a',
    categories: [
      {
        id: 'c1',
        kind: 'outfit',
        name: '巫女服',
        typeLabel: null,
        aliases: [],
        sourceNote: '',
        note: '',
        order: 1,
        disabled: false,
        checklist: [],
      },
      {
        id: 'c2',
        kind: 'action',
        name: '拔刀',
        typeLabel: null,
        aliases: [],
        sourceNote: '',
        note: '',
        order: 2,
        disabled: true,
        checklist: [],
      },
    ],
    containers: [
      {
        id: 'k1',
        title: '上衣层',
        categoryId: 'c1',
        note: '',
        colorIndex: 0,
        order: 1,
        shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
        elementIds: [],
      },
      {
        id: 'k2',
        title: '腰部',
        categoryId: 'c1',
        note: '',
        colorIndex: 1,
        order: 2,
        shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
        elementIds: [],
      },
      {
        id: 'k3',
        title: '未分类',
        categoryId: null,
        note: '',
        colorIndex: 2,
        order: 3,
        shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
        elementIds: [],
      },
    ],
    elements: [
      imageElement('img1'),
      imageElement('img2'),
      textElement('txt1'),
      termCardElement('card1'),
      termCardElement('card2'),
    ],
  };

  it('统计图片 / 类别 / 容器 / 词条卡 / 元素', () => {
    expect(countDeletionImpact(doc)).toEqual({
      imageCount: 2,
      categoryCount: 2,
      containerCount: 3,
      termCardCount: 2,
      elementCount: 5,
    });
  });

  it('确认文案列出数量并说明词条保留、图片随收藏品删除', () => {
    const message = deletionMessage('巫女', countDeletionImpact(doc));
    expect(message).toContain('将删除收藏品「巫女」');
    expect(message).toContain('图片 2 张');
    expect(message).toContain('类别 2 个');
    expect(message).toContain('容器 3 个');
    expect(message).toContain('词条卡 2 张');
    expect(message).toContain('图片文件会一起删除');
    expect(message).toContain('词条本身保留');
  });
});

/* -------------------------------- 时间文案 ------------------------------- */

describe('时间文案', () => {
  const now = new Date(2026, 10, 25, 12, 0, 0);

  it('相对时间分级', () => {
    expect(formatRelativeTime(new Date(2026, 10, 25, 11, 59, 30).toISOString(), now)).toBe('刚刚');
    expect(formatRelativeTime(new Date(2026, 10, 25, 11, 30).toISOString(), now)).toBe('30 分钟前');
    expect(formatRelativeTime(new Date(2026, 10, 25, 9, 5).toISOString(), now)).toBe('今天 09:05');
    expect(formatRelativeTime(new Date(2026, 10, 24, 22, 0).toISOString(), now)).toBe('昨天 22:00');
    expect(formatRelativeTime(new Date(2026, 2, 8, 10, 0).toISOString(), now)).toBe('3 月 8 日');
    expect(formatRelativeTime(new Date(2024, 11, 1, 10, 0).toISOString(), now)).toBe(
      '2024 年 12 月 1 日',
    );
  });

  it('非法 / 空时间不抛错', () => {
    expect(formatRelativeTime('', now)).toBe('');
    expect(formatRelativeTime('不是时间', now)).toBe('');
    expect(formatDateTime('')).toBe('');
  });

  it('绝对时间用于悬浮提示', () => {
    expect(formatDateTime(new Date(2026, 10, 25, 9, 5).toISOString())).toBe('2026-11-25 09:05');
  });
});

/* ------------------------- 页签 / 默认品类 / 卡片口径 ------------------------- */

function makeKind(
  id: string,
  name: string,
  structure: KindConfig['structure'] = 'loose',
): KindConfig {
  return {
    id,
    name,
    structure,
    builtIn: id === 'character' || id === 'scene' || id === 'object',
    categoryPresets: [{ id: `${id}Main`, name: `${name}拆解`, checklist: [] }],
    termKinds: [{ id: `${id}.part`, label: '部件' }],
    aiPrompt: '',
    promptVersion: 1,
  };
}

const builtinKinds: KindConfig[] = [
  makeKind('character', '角色', 'strict'),
  makeKind('scene', '场景'),
  makeKind('object', '物品'),
  makeKind('vehicle', '载具'),
];

function makeStorage(): { storage: StorageLike; data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    storage: {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        data.set(key, value);
      },
    },
  };
}

describe('首页页签（R1、AC1）', () => {
  it('默认页签 = 记住上次，第一次装落角色', () => {
    expect(parseHomeTab(null)).toBe('character');
    expect(parseHomeTab('character')).toBe('character');
    expect(parseHomeTab('other')).toBe('other');
    expect(parseHomeTab('乱七八糟')).toBe('character');
    expect(homeTabLabel('character')).toBe('角色');
    expect(homeTabLabel('other')).toBe('奇物');
  });

  it('读写 localStorage；存储不可用时不抛错', () => {
    const { storage } = makeStorage();
    expect(readHomeTab(storage)).toBe('character');
    writeHomeTab('other', storage);
    expect(readHomeTab(storage)).toBe('other');
    expect(readLastOtherKindId(storage)).toBeNull();
    writeLastOtherKindId('scene', storage);
    expect(readLastOtherKindId(storage)).toBe('scene');
    expect(readHomeTab(null)).toBe('character');
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readHomeTab(broken)).toBe('character');
    expect(() => writeHomeTab('other', broken)).not.toThrow();
    expect(readLastOtherKindId(broken)).toBeNull();
    expect(() => writeLastOtherKindId('scene', broken)).not.toThrow();
  });

  it('收藏品按 kindId 进页签：角色 / 其余奇物', () => {
    expect(tabOfKindId(undefined)).toBe('character');
    expect(tabOfKindId('character')).toBe('character');
    expect(tabOfKindId('scene')).toBe('other');
    expect(tabOfKindId('kind-mnsv8x9l')).toBe('other');

    const summaries = [
      makeCharacter({ id: 'a', name: '角色A', kindId: 'character' }),
      makeCharacter({ id: 'b', name: '场景B', kindId: 'scene' }),
      makeCharacter({ id: 'c', name: '自定义C', kindId: 'kind-custom' }),
    ];
    const split = splitByHomeTab(summaries);
    expect(split.character.map((item) => item.id)).toEqual(['a']);
    expect(split.other.map((item) => item.id)).toEqual(['b', 'c']);
    expect(summaries.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('页签统计文字：角色「个」/ 奇物「件」', () => {
    expect(formatTabCount('character', 3)).toBe('共 3 个角色');
    expect(formatTabCount('other', 2)).toBe('共 2 件奇物');
  });
});

describe('建立收藏品默认品类（R2、AC2）', () => {
  it('角色页签默认角色品类', () => {
    expect(defaultCreateKindId('character', builtinKinds, 'vehicle')).toBe('character');
  });

  it('奇物页签默认上次用过的奇物品类', () => {
    expect(defaultCreateKindId('other', builtinKinds, 'vehicle')).toBe('vehicle');
  });

  it('上次品类不存在 / 未用过 → 场景', () => {
    expect(defaultCreateKindId('other', builtinKinds, 'deleted-kind')).toBe('scene');
    expect(defaultCreateKindId('other', builtinKinds, null)).toBe('scene');
  });

  it('没有场景时用第一个非角色品类；再没有就回退角色品类', () => {
    const customOnly = [makeKind('character', '角色', 'strict'), makeKind('kind-x', '生物')];
    expect(defaultCreateKindId('other', customOnly, null)).toBe('kind-x');
    expect(defaultCreateKindId('other', [makeKind('character', '角色', 'strict')], null)).toBe(
      'character',
    );
    expect(defaultCreateKindId('other', [], null)).toBe('scene');
  });
});

describe('卡片口径（06 §6.1）', () => {
  it('角色卡保持「服装 N 套 · 动作 M 个」', () => {
    expect(formatCounts({ outfitCount: 2, actionCount: 1 })).toBe('服装 2 套 · 动作 1 个');
  });

  it('奇物卡使用「类别 N 个」，不出现服装/动作', () => {
    expect(formatCategoryCount(1)).toBe('类别 1 个');
    expect(formatCategoryCount(0)).toBe('类别 0 个');
  });
});
