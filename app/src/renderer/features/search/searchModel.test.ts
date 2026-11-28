import { describe, expect, it } from 'vitest';

import type {
  CanvasDoc,
  CanvasElement,
  Category,
  CharacterMeta,
  Container,
  KindConfig,
  Term,
} from '../../../shared/types';
import {
  SEARCH_GROUP_LABELS,
  buildSearchRoute,
  clipText,
  createSearchIndex,
  matchesSearchScope,
  normalizeQuery,
  recentCharacters,
  searchIndex,
  snippetOf,
  type SearchGroup,
  type SearchIndexInput,
  type SearchResult,
  type SearchScope,
} from './searchModel';

/* ------------------------------- 构造数据 ------------------------------- */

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

function makeCategory(
  patch: Partial<Category> & { id: string; name: string; kind: Category['kind'] },
): Category {
  const base: Category = {
    id: '',
    kind: patch.kind,
    name: '',
    typeLabel: null,
    aliases: [],
    sourceNote: '',
    note: '',
    order: 1,
    disabled: false,
    checklist: [],
  };
  return { ...base, ...patch };
}

function makeContainer(patch: Partial<Container> & { id: string; title: string }): Container {
  const base: Container = {
    id: '',
    title: '',
    categoryId: null,
    note: '',
    colorIndex: 0,
    order: 1,
    shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
    elementIds: [],
  };
  return { ...base, ...patch };
}

function imageElement(id: string, originalName: string): CanvasElement {
  return {
    id,
    type: 'image',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    z: 0,
    fileName: `${id}.png`,
    originalName,
    pixelWidth: 100,
    pixelHeight: 100,
    byteSize: 1024,
  };
}

function textElement(id: string, text: string): CanvasElement {
  return {
    id,
    type: 'text',
    x: 0,
    y: 0,
    width: 100,
    height: 40,
    z: 1,
    text,
    size: 'body',
    bold: false,
    color: 'default',
  };
}

function termCardElement(id: string, termId: string): CanvasElement {
  return {
    id,
    type: 'termCard',
    x: 0,
    y: 0,
    width: 120,
    height: 80,
    z: 2,
    termId,
  };
}

function makeTerm(patch: Partial<Term> & { id: string; name: string }): Term {
  const base: Term = {
    id: '',
    name: '',
    aliases: [],
    kind: 'other',
    summary: '',
    points: [],
    images: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
  return { ...base, ...patch };
}

const mikoDoc: CanvasDoc = {
  characterId: 'miko',
  categories: [
    makeCategory({ id: 'c1', name: '巫女服', kind: 'outfit', aliases: ['miko outfit'], order: 1 }),
    makeCategory({ id: 'c2', name: '拔刀', kind: 'action', order: 2 }),
    makeCategory({ id: 'c3', name: '旧服装', kind: 'outfit', order: 3, disabled: true }),
  ],
  containers: [
    makeContainer({
      id: 'k1',
      title: '上衣层',
      categoryId: 'c1',
      note: '袖口与领口的交界说明',
      order: 1,
      elementIds: ['img1', 'txt1'],
    }),
    makeContainer({ id: 'k2', title: '腰部', categoryId: null, order: 2, elementIds: ['card1'] }),
    makeContainer({ id: 'k3', title: '下摆', categoryId: 'c3', order: 3, elementIds: [] }),
  ],
  elements: [
    imageElement('img1', '设定图.png'),
    textElement('txt1', '袖口收窄，便于行动'),
    textElement('txt2', '参考第二张：未归档的说明'),
    textElement('txt3', '参考：另一处细节说明'),
    imageElement('img2', '参考截图.png'),
    termCardElement('card1', 'sterm001'),
  ],
};

const aliDoc: CanvasDoc = {
  characterId: 'ali',
  categories: [makeCategory({ id: 'a-c1', name: '现代私服', kind: 'outfit' })],
  containers: [
    makeContainer({
      id: 'a-k1',
      title: '正门',
      categoryId: 'a-c1',
      note: '石阶与门楣',
      elementIds: ['a-t1'],
    }),
  ],
  elements: [textElement('a-t1', '正门前的石阶')],
};

const terms: Term[] = [
  makeTerm({
    id: 'sterm001',
    name: '袴',
    aliases: ['hakama'],
    kind: 'garmentPart',
    summary: '和服下身的褶裙',
    points: ['裤脚通常到脚踝', '褶量决定走路的摆幅'],
  }),
  makeTerm({ id: 'sterm002', name: '襷', aliases: ['tasuki'], kind: 'garmentPart' }),
  makeTerm({
    id: 'sterm003',
    name: '光斑',
    kind: 'scene.lighting',
    summary: '窗格投在地面的光',
  }),
];

function makeKind(patch: Partial<KindConfig> & { id: string; name: string }): KindConfig {
  const base: KindConfig = {
    id: '',
    name: '',
    structure: 'loose',
    builtIn: false,
    categoryPresets: [{ id: 'main', name: '拆解', checklist: [] }],
    termKinds: [{ id: 'scene.lighting', label: '光效' }],
    aiPrompt: '',
    promptVersion: 1,
  };
  return { ...base, ...patch };
}

const kinds: KindConfig[] = [
  makeKind({ id: 'character', name: '角色', structure: 'strict', builtIn: true }),
  makeKind({ id: 'scene', name: '场景', builtIn: true }),
];

const input: SearchIndexInput = {
  characters: [
    {
      meta: makeMeta({
        id: 'miko',
        kindId: 'character',
        name: '巫女',
        aliases: ['miko', '巫女小姐'],
        source: '雾岛物语',
        tags: ['和风', '巫女'],
        updatedAt: '2026-11-10T10:00:00.000Z',
      }),
      doc: mikoDoc,
    },
    {
      meta: makeMeta({
        id: 'ali',
        kindId: 'scene',
        name: '阿离',
        source: '原创角色',
        tags: ['现代'],
        updatedAt: '2026-11-01T10:00:00.000Z',
      }),
      doc: aliDoc,
    },
  ],
  terms,
  kinds,
};

const index = createSearchIndex(input);

function groupsOf(
  query: string,
  limitPerGroup?: number,
  scope?: SearchScope,
): SearchGroup[] {
  return searchIndex(index, query, {
    ...(limitPerGroup === undefined ? {} : { limitPerGroup }),
    ...(scope === undefined ? {} : { scope }),
  });
}

function group(groups: SearchGroup[], kind: SearchGroup['kind']): SearchGroup | undefined {
  return groups.find((item) => item.kind === kind);
}

function resultOf(groups: SearchGroup[], kind: SearchGroup['kind']): SearchResult {
  const found = group(groups, kind);
  expect(found, `分组 ${kind} 应存在`).toBeDefined();
  return (found as SearchGroup).results[0];
}

/* --------------------------------- 分组 --------------------------------- */

describe('搜索分组与命中（R5、AC5）', () => {
  it('分组顺序固定：角色 / 类别 / 容器 / 画布文字 / 图片 / 词条', () => {
    // 「参考」命中画布文字与图片两组。
    expect(groupsOf('参考').map((item) => item.kind)).toEqual(['text', 'image']);
    expect(groupsOf('巫女').map((item) => item.kind)).toEqual(['character', 'category']);
  });

  it('角色：名字命中，且同一角色只出现一次（名字 + 标签都命中）', () => {
    const groups = groupsOf('巫女');
    const characters = group(groups, 'character');
    expect(characters?.total).toBe(1);
    expect(characters?.results[0].title).toBe('巫女');
    expect(characters?.results[0].matchedField).toBe('名字');
    expect(SEARCH_GROUP_LABELS.character).toBe('收藏品');
    expect(characters?.results[0].pathText).toBe('收藏品 · 角色');
    expect(characters?.results[0].kindName).toBe('角色');
    expect(characters?.results[0].route).toBe('/character/miko/workspace');
  });

  it('角色：别名、出处、标签都能命中', () => {
    expect(resultOf(groupsOf('miko'), 'character').matchedField).toBe('别名');
    expect(resultOf(groupsOf('雾岛'), 'character').matchedField).toBe('出处');
    expect(resultOf(groupsOf('和风'), 'character').matchedField).toBe('标签');
  });

  it('类别：名称、别名命中，显示类型与划分态路由', () => {
    const groups = groupsOf('拔刀');
    const result = resultOf(groups, 'category');
    expect(result.title).toBe('拔刀');
    expect(result.pathText).toBe('巫女（角色） > 类别');
    expect(result.matchedField).toBe('名称');
    expect(result.badge).toBe('动作条目');
    expect(result.route).toBe('/character/miko/workspace?mode=partition&category=c2');

    const aliasResult = resultOf(groupsOf('miko outfit'), 'category');
    expect(aliasResult.title).toBe('巫女服');
    expect(aliasResult.badge).toBe('服装套');
    expect(aliasResult.matchedField).toBe('别名');
  });

  it('停用类别也参与搜索，并标「已停用」', () => {
    const result = resultOf(groupsOf('旧服装'), 'category');
    expect(result.badge).toBe('服装套 · 已停用');
  });

  it('容器：标题、备注命中，路径为 角色 > 类别 > 容器', () => {
    const byNote = resultOf(groupsOf('交界'), 'container');
    expect(byNote.title).toBe('上衣层');
    expect(byNote.pathText).toBe('巫女（角色） > 巫女服 > 上衣层');
    expect(byNote.matchedField).toBe('备注');
    expect(byNote.detail?.match).toBe('交界');
    expect(byNote.route).toBe('/character/miko/workspace?mode=partition&container=k1');

    const byTitle = resultOf(groupsOf('腰部'), 'container');
    expect(byTitle.pathText).toBe('巫女（角色） > 未分类 > 腰部');
    expect(byTitle.route).toBe('/character/miko/workspace?mode=partition&container=k2');
  });

  it('画布文字：正文命中，路径取所属容器，跳转用 ?focus=', () => {
    const result = resultOf(groupsOf('收窄'), 'text');
    expect(result.title).toBe('袖口收窄，便于行动');
    expect(result.pathText).toBe('巫女（角色） > 巫女服 > 上衣层');
    expect(result.matchedField).toBe('正文');
    expect(result.badge).toBeNull();
    expect(result.route).toBe('/character/miko/workspace?focus=txt1');
  });

  it('图片：原文件名命中，未归档时标「未归档」并回退路径', () => {
    const archived = resultOf(groupsOf('设定图'), 'image');
    expect(archived.title).toBe('设定图.png');
    expect(archived.pathText).toBe('巫女（角色） > 巫女服 > 上衣层');
    expect(archived.matchedField).toBe('原文件名');
    expect(archived.route).toBe('/character/miko/workspace?focus=img1');

    const unarchived = resultOf(groupsOf('参考截图'), 'image');
    expect(unarchived.badge).toBe('未归档');
    expect(unarchived.pathText).toBe('巫女（角色） > 未归档');
    expect(unarchived.route).toBe('/character/miko/workspace?focus=img2');
  });

  it('未归档的画布文字同样标出来', () => {
    const result = resultOf(groupsOf('未归档'), 'text');
    expect(result.title).toBe('参考第二张：未归档的说明');
    expect(result.badge).toBe('未归档');
    expect(result.pathText).toBe('巫女（角色） > 未归档');
  });

  it('词条：名称 / 别名 / 一句话 / 要点都能命中，显示类型与 /terms 路由', () => {
    const byName = resultOf(groupsOf('袴'), 'term');
    expect(byName.title).toBe('袴');
    expect(byName.pathText).toBe('词条 · 服装部件');
    expect(byName.matchedField).toBe('名称');
    expect(byName.route).toBe('/terms?term=sterm001');

    expect(resultOf(groupsOf('hakama'), 'term').matchedField).toBe('别名');
    expect(resultOf(groupsOf('下身'), 'term').matchedField).toBe('一句话');

    const byPoint = resultOf(groupsOf('褶量'), 'term');
    expect(byPoint.matchedField).toBe('要点');
    expect(byPoint.detail?.match).toBe('褶量');
  });

  it('大小写不敏感、首尾空格忽略', () => {
    expect(normalizeQuery('  HAKAMA  ')).toBe('hakama');
    expect(resultOf(groupsOf('  HAKAMA  '), 'term').title).toBe('袴');
  });

  it('空查询与无结果返回空数组', () => {
    expect(groupsOf('')).toEqual([]);
    expect(groupsOf('   ')).toEqual([]);
    expect(groupsOf('完全不存在的关键词')).toEqual([]);
  });
});

/* ------------------------------- 截断与数量 ------------------------------ */

describe('每组截断', () => {
  it('total 是真实命中数，results 受 limitPerGroup 限制', () => {
    const groups = groupsOf('参考', 1);
    const text = group(groups, 'text');
    expect(text?.total).toBe(2);
    expect(text?.results.length).toBe(1);
    const image = group(groups, 'image');
    expect(image?.total).toBe(1);
  });
});

/* --------------------------------- 路由 --------------------------------- */

describe('跳转路由（R6）', () => {
  it('五类目标按契约生成', () => {
    expect(buildSearchRoute('abc', { kind: 'character' })).toBe('/character/abc/workspace');
    expect(
      buildSearchRoute('abc', { kind: 'category', categoryId: 'cat1' }),
    ).toBe('/character/abc/workspace?mode=partition&category=cat1');
    expect(
      buildSearchRoute('abc', { kind: 'container', containerId: 'con1' }),
    ).toBe('/character/abc/workspace?mode=partition&container=con1');
    expect(buildSearchRoute('abc', { kind: 'element', elementId: 'el1' })).toBe(
      '/character/abc/workspace?focus=el1',
    );
    expect(buildSearchRoute(null, { kind: 'term', termId: 't1' })).toBe('/terms?term=t1');
  });

  it('id 做 URL 编码，避免空格 / 斜杠破坏路由', () => {
    expect(buildSearchRoute('角色 1', { kind: 'element', elementId: 'e/1' })).toBe(
      '/character/%E8%A7%92%E8%89%B2%201/workspace?focus=e%2F1',
    );
    expect(buildSearchRoute(null, { kind: 'term', termId: 't/1' })).toBe('/terms?term=t%2F1');
    expect(buildSearchRoute(null, { kind: 'character' })).toBe('/');
  });
});

/* ------------------------------ 文本工具函数 ----------------------------- */

describe('摘要工具', () => {
  it('snippetOf 返回命中前后文并标出命中片段', () => {
    const snippet = snippetOf('前文关键词后文', '关键词');
    expect(snippet?.match).toBe('关键词');
    expect(snippet?.before).toBe('前文');
    expect(snippet?.after).toBe('后文');
  });

  it('snippetOf 压平换行、超长加省略号；空查询 / 未命中返回 null', () => {
    const long = `${'a'.repeat(60)}命中${'b'.repeat(60)}`;
    const snippet = snippetOf(long, '命中');
    expect(snippet?.before.startsWith('…')).toBe(true);
    expect(snippet?.after.endsWith('…')).toBe(true);
    expect(snippetOf('第一行\n第二行命中', '命中')?.before).toBe('第一行 第二行');
    expect(snippetOf('文本', '')).toBeNull();
    expect(snippetOf('文本', '不存在')).toBeNull();
  });

  it('clipText 单行截断', () => {
    expect(clipText('  第一行\n第二行  ')).toBe('第一行 第二行');
    const long = '字'.repeat(60);
    expect(clipText(long, 10)).toBe(`${'字'.repeat(10)}…`);
  });
});

/* -------------------------------- 索引其它 ------------------------------- */

describe('索引与最近编辑', () => {
  it('保留 failures / warnings（损坏角色与词条降级提示）', () => {
    const withFailures = createSearchIndex({
      ...input,
      failures: [{ characterId: 'bad', name: '坏角色', message: 'JSON 损坏' }],
      warnings: ['有 1 个角色读取失败'],
    });
    expect(withFailures.failures).toHaveLength(1);
    expect(withFailures.warnings).toEqual(['有 1 个角色读取失败']);
    expect(searchIndex(withFailures, '巫女').length).toBeGreaterThan(0);
  });

  it('最近编辑按 updatedAt 倒序并限制数量', () => {
    const recent = recentCharacters(index, 1);
    expect(recent).toHaveLength(1);
    expect(recent[0].meta.id).toBe('miko');
  });

  it('100 个角色 / 50 个词条下索引与检索可用（AC9）', () => {
    const characters = Array.from({ length: 100 }, (_, i) => ({
      meta: makeMeta({
        id: `ch${i}`,
        name: `角色${i}`,
        aliases: [`alias${i}`],
        source: i % 2 === 0 ? '作品甲' : '',
        tags: [i % 5 === 0 ? '标签A' : '标签B'],
        updatedAt: new Date(2026, 0, 1, 0, 0, i).toISOString(),
      }),
      doc: {
        characterId: `ch${i}`,
        categories: [makeCategory({ id: `c${i}`, name: `类别${i}`, kind: 'outfit' })],
        containers: [
          makeContainer({
            id: `k${i}`,
            title: `容器${i}`,
            categoryId: `c${i}`,
            elementIds: [`t${i}`],
          }),
        ],
        elements: [textElement(`t${i}`, `第 ${i} 个角色的说明`)],
      } as CanvasDoc,
    }));
    const manyTerms = Array.from({ length: 50 }, (_, i) =>
      makeTerm({
        id: `term${i}`,
        name: `词条${i}`,
        aliases: [`alias-term-${i}`],
        kind: 'garmentPart',
        summary: `摘要${i}`,
        points: [`要点${i}`],
      }),
    );
    const bigIndex = createSearchIndex({ characters, terms: manyTerms });

    expect(group(searchIndex(bigIndex, '容器42'), 'container')?.total).toBe(1);
    expect(searchIndex(bigIndex, '要点7').length).toBeGreaterThan(0);
    expect(searchIndex(bigIndex, '角色99').length).toBeGreaterThan(0);
    expect(searchIndex(bigIndex, '标签A').length).toBeGreaterThan(0);
    expect(recentCharacters(bigIndex, 3)).toHaveLength(3);
  });
});

/* --------------------------- 页签范围与品类标注 --------------------------- */

describe('搜索范围（06 §6.4、AC6）', () => {
  it('收藏品结果都带品类：角色 / 场景', () => {
    const miko = resultOf(groupsOf('巫女'), 'character');
    expect(miko.kindId).toBe('character');
    expect(miko.kindName).toBe('角色');

    const scene = resultOf(groupsOf('正门'), 'container');
    expect(scene.kindId).toBe('scene');
    expect(scene.kindName).toBe('场景');
    expect(scene.pathText).toBe('阿离（场景） > 现代私服 > 正门');
  });

  it('限定当前页签：角色范围不混入奇物，奇物范围不混入角色', () => {
    expect(groupsOf('正门', undefined, 'character')).toEqual([]);
    expect(groupsOf('正门', undefined, 'other').map((item) => item.kind)).toEqual([
      'container',
      'text',
    ]);
    expect(groupsOf('巫女', undefined, 'other')).toEqual([]);
    expect(groupsOf('巫女', undefined, 'character').map((item) => item.kind)).toEqual([
      'character',
      'category',
    ]);
  });

  it('「全部搜」混排两类收藏品；词条始终不受范围影响', () => {
    expect(groupsOf('正门', undefined, 'all').length).toBeGreaterThan(0);
    expect(resultOf(groupsOf('光斑', undefined, 'character'), 'term').title).toBe('光斑');
    expect(resultOf(groupsOf('光斑', undefined, 'other'), 'term').pathText).toBe('词条 · 光效');
  });

  it('matchesSearchScope 缺省 kindId 按角色处理', () => {
    expect(matchesSearchScope('all', undefined)).toBe(true);
    expect(matchesSearchScope('character', undefined)).toBe(true);
    expect(matchesSearchScope('other', undefined)).toBe(false);
    expect(matchesSearchScope('other', 'scene')).toBe(true);
    expect(matchesSearchScope('character', 'kind-custom')).toBe(false);
  });

  it('空查询的最近编辑也按范围过滤', () => {
    expect(recentCharacters(index, 8, 'character').map((entry) => entry.meta.id)).toEqual(['miko']);
    expect(recentCharacters(index, 8, 'other').map((entry) => entry.meta.id)).toEqual(['ali']);
    expect(recentCharacters(index, 8, 'all').map((entry) => entry.meta.id)).toEqual([
      'miko',
      'ali',
    ]);
  });
});
