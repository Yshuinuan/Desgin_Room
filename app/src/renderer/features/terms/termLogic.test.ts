import { describe, expect, it } from 'vitest';

import { scanTermReferences } from '../../../shared/domain';
import type { CanvasDoc, Term, TermKind, TermWithStats } from '../../../shared/types';
import {
  buildReferencePath,
  buildTermLibraryPath,
  countEmptyTerms,
  countTermCards,
  createDraftHasContent,
  draftIsDirty,
  draftToInput,
  emptyDraft,
  filterAndSortTerms,
  isEmptyTerm,
  nextKeyboardIndex,
  parseAliases,
  parsePoints,
  referenceBreadcrumb,
  termKindLabel,
  termMatchesQuery,
  termToDraft,
  validateTermName,
  type TermFilterState,
} from './termLogic';

let seq = 0;
function makeTerm(partial: Partial<TermWithStats> & Pick<TermWithStats, 'name'>): TermWithStats {
  seq += 1;
  return {
    id: `term-${seq}`,
    aliases: [],
    kind: 'other' as TermKind,
    summary: '',
    points: [],
    images: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    referenceCount: 0,
    ...partial,
  };
}

function filters(partial: Partial<TermFilterState> = {}): TermFilterState {
  return { query: '', kind: 'all', emptyOnly: false, sort: 'recent', ...partial };
}

function termCard(id: string, termId: string) {
  return { id, type: 'termCard' as const, termId, x: 0, y: 0, width: 200, height: 76, z: 1 };
}

function doc(characterId: string, elements: CanvasDoc['elements']): CanvasDoc {
  return { characterId, categories: [], containers: [], elements };
}

describe('词条名称唯一性（AC1、01 §15-3）', () => {
  it('袴、袴（带空格）判为同一个；褂正常', () => {
    const hakama = makeTerm({ id: 'hakama', name: '袴' });
    const terms = [hakama];

    const withSpace = validateTermName('袴 ', terms);
    expect(withSpace).toMatchObject({ ok: false, reason: 'duplicate', existing: { id: 'hakama' } });
    expect(withSpace.ok === false && withSpace.message).toContain('已有词条「袴」');

    expect(validateTermName('褂', terms)).toEqual({ ok: true, name: '褂' });
  });

  it('全角 / 半角、大小写不敏感；改名时放过自己', () => {
    const abc = makeTerm({ id: 'abc', name: 'ABC' });
    expect(validateTermName('ＡＢＣ', [abc])).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(validateTermName('abc ', [abc])).toMatchObject({ ok: false, reason: 'duplicate' });
    expect(validateTermName('ABC', [abc], 'abc')).toMatchObject({ ok: true });
    expect(validateTermName('abc', [abc], 'abc')).toMatchObject({ ok: true });
  });

  it('空名 / 纯空格被阻止，名称去首尾空格后返回', () => {
    expect(validateTermName('   ', [])).toMatchObject({ ok: false, reason: 'empty' });
    expect(validateTermName('  袴  ', [])).toEqual({ ok: true, name: '袴' });
  });
});

describe('空词条定义（AC4、R7、01 §9.3）', () => {
  it('没有一句话也没有要点即为空；别名 / 类型 / 参考图不算内容', () => {
    expect(isEmptyTerm({ summary: '', points: [] })).toBe(true);
    expect(isEmptyTerm({ summary: '   ', points: ['  ', '\t'] })).toBe(true);
    expect(isEmptyTerm({ summary: '', points: ['注意腰部'] })).toBe(false);
    expect(isEmptyTerm({ summary: '和服下装', points: [] })).toBe(false);
  });

  it('空词条数量统计', () => {
    expect(
      countEmptyTerms([
        { summary: '', points: [] },
        { summary: '有内容', points: [] },
        { summary: '', points: ['要点'] },
      ]),
    ).toBe(1);
  });
});

describe('搜索：名称 / 别名 / 一句话 / 要点（AC5、R2）', () => {
  const hakama = makeTerm({
    name: '袴',
    aliases: ['hakama', 'はかま'],
    summary: '和服的下装',
    points: ['注意腰部褶皱'],
  });

  it('四类字段都能命中，大小写不敏感，空查询恒真', () => {
    expect(termMatchesQuery(hakama, '袴')).toBe(true);
    expect(termMatchesQuery(hakama, 'HAKAMA')).toBe(true);
    expect(termMatchesQuery(hakama, 'はかま')).toBe(true);
    expect(termMatchesQuery(hakama, '下装')).toBe(true);
    expect(termMatchesQuery(hakama, '褶皱')).toBe(true);
    expect(termMatchesQuery(hakama, '不存在的词')).toBe(false);
    expect(termMatchesQuery(hakama, '   ')).toBe(true);
  });

  it('搜索与类型、空词条筛选可叠加', () => {
    const garmentEmpty = makeTerm({
      id: 'g1',
      name: '袴',
      kind: 'garmentPart',
      aliases: ['hakama'],
    });
    const actionFull = makeTerm({
      id: 'a1',
      name: '持刀突刺',
      kind: 'action',
      summary: '向前刺出',
    });
    const patternEmpty = makeTerm({ id: 'p1', name: '云纹', kind: 'pattern' });
    const all = [garmentEmpty, actionFull, patternEmpty];

    expect(filterAndSortTerms(all, filters({ query: 'hakama' })).map((t) => t.id)).toEqual(['g1']);
    expect(filterAndSortTerms(all, filters({ kind: 'action' })).map((t) => t.id)).toEqual(['a1']);
    expect(filterAndSortTerms(all, filters({ emptyOnly: true })).map((t) => t.id)).toEqual([
      'g1',
      'p1',
    ]);
    expect(
      filterAndSortTerms(all, filters({ query: '袴', kind: 'action', emptyOnly: true })),
    ).toEqual([]);
  });
});

describe('三种排序（AC5、R3）', () => {
  it('最近编辑按 updatedAt 倒序', () => {
    const older = makeTerm({ name: '旧', updatedAt: '2026-01-01T00:00:00.000Z' });
    const newer = makeTerm({ name: '新', updatedAt: '2026-02-01T00:00:00.000Z' });
    const middle = makeTerm({ name: '中', updatedAt: '2026-01-15T00:00:00.000Z' });
    expect(filterAndSortTerms([older, newer, middle], filters()).map((t) => t.name)).toEqual([
      '新',
      '中',
      '旧',
    ]);
  });

  it('引用次数从高到低；同数按最近编辑', () => {
    const low = makeTerm({ name: '低', referenceCount: 1 });
    const highOld = makeTerm({
      name: '高旧',
      referenceCount: 5,
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const highNew = makeTerm({
      name: '高新',
      referenceCount: 5,
      updatedAt: '2026-02-01T00:00:00.000Z',
    });
    expect(
      filterAndSortTerms([low, highOld, highNew], filters({ sort: 'references' })).map(
        (t) => t.name,
      ),
    ).toEqual(['高新', '高旧', '低']);
  });

  it('名称排序：英文大小写不敏感', () => {
    const beta = makeTerm({ name: 'beta' });
    const alpha = makeTerm({ name: 'Alpha' });
    const gamma = makeTerm({ name: 'GAMMA' });
    expect(filterAndSortTerms([beta, alpha, gamma], filters({ sort: 'name' })).map((t) => t.name)).toEqual(
      ['Alpha', 'beta', 'GAMMA'],
    );
  });

  it('类型文案来自 P0 常量', () => {
    expect(termKindLabel('garmentPart')).toBe('服装部件');
    expect(termKindLabel('outfitSet')).toBe('成套穿搭');
    expect(termKindLabel('action')).toBe('动作');
    expect(termKindLabel('material')).toBe('材质与质感');
    expect(termKindLabel('pattern')).toBe('纹样与图案');
    expect(termKindLabel('other')).toBe('其他');
  });
});

describe('别名 / 要点 / 草稿保存规则（R4）', () => {
  it('别名按半角 / 全角逗号拆分，去空白与空项', () => {
    expect(parseAliases(' 袴,  hakama ，, はかま , ')).toEqual(['袴', 'hakama', 'はかま']);
    expect(parseAliases(' , ， ')).toEqual([]);
  });

  it('要点一行一条，保存时只去掉完全空行', () => {
    expect(parsePoints('第一行\n\n   \n第二行  ')).toEqual(['第一行', '第二行  ']);
    expect(parsePoints('\n\n')).toEqual([]);
  });

  it('草稿 → payload：名称 trim、别名去空、要点去空行、图片保留', () => {
    const draft = {
      ...emptyDraft(),
      name: '  袴  ',
      aliasesText: 'hakama, はかま，',
      kind: 'garmentPart' as const,
      summary: '和服的下装',
      pointsText: '注意腰部\n\n',
      images: [{ fileName: 'a.png', originalName: 'a.png' }],
    };
    expect(draftToInput(draft)).toEqual({
      name: '袴',
      aliases: ['hakama', 'はかま'],
      kind: 'garmentPart',
      summary: '和服的下装',
      points: ['注意腰部'],
      images: [{ fileName: 'a.png', originalName: 'a.png' }],
    });
  });

  it('用最终保存结果比较是否脏：只加空格 / 空行不算修改', () => {
    const term: Term = {
      id: 't1',
      name: '袴',
      aliases: ['hakama'],
      kind: 'garmentPart',
      summary: '',
      points: ['注意腰部'],
      images: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const same = termToDraft(term);
    same.name = ' 袴 ';
    same.aliasesText = ' hakama ， ';
    same.pointsText = '注意腰部\n\n';
    expect(draftIsDirty(same, term)).toBe(false);
    same.summary = '补一句';
    expect(draftIsDirty(same, term)).toBe(true);
  });

  it('新建草稿：空白草稿可静默丢弃，有任何内容都不静默丢', () => {
    expect(createDraftHasContent(emptyDraft())).toBe(false);
    expect(createDraftHasContent({ ...emptyDraft(), name: '  ' })).toBe(false);
    expect(createDraftHasContent({ ...emptyDraft(), name: '袴' })).toBe(true);
    expect(createDraftHasContent({ ...emptyDraft(), aliasesText: 'hakama' })).toBe(true);
    expect(createDraftHasContent({ ...emptyDraft(), summary: '一句话' })).toBe(true);
    expect(createDraftHasContent({ ...emptyDraft(), pointsText: '要点' })).toBe(true);
    expect(createDraftHasContent({ ...emptyDraft(), kind: 'garmentPart' })).toBe(true);
    expect(
      createDraftHasContent({
        ...emptyDraft(),
        images: [{ fileName: 'a.png', originalName: 'a.png' }],
      }),
    ).toBe(true);
  });
});

describe('引用位置与跳转（AC6、R6、R10）', () => {
  it('有容器 → 工作台 focus + 划分态；无容器 → 仅 focus', () => {
    expect(
      buildReferencePath({
        characterId: 'char1',
        containerId: 'box1',
        elementId: 'el1',
      }),
    ).toBe('/character/char1/workspace?focus=el1&mode=partition');
    expect(
      buildReferencePath({ characterId: 'char1', containerId: null, elementId: 'el2' }),
    ).toBe('/character/char1/workspace?focus=el2');
  });

  it('词条库深链接', () => {
    expect(buildTermLibraryPath('abc123')).toBe('/terms?term=abc123');
    expect(buildTermLibraryPath('a b')).toBe('/terms?term=a%20b');
  });

  it('面包屑：类别空显示未分类，容器空显示未归档', () => {
    expect(referenceBreadcrumb({ categoryName: '巫女服', containerTitle: '上衣层' })).toEqual({
      category: '巫女服',
      container: '上衣层',
    });
    expect(referenceBreadcrumb({ categoryName: null, containerTitle: null })).toEqual({
      category: '未分类',
      container: '未归档',
    });
  });

  it('本地引用计数按卡片算，不按角色 / 容器去重', () => {
    const counts = countTermCards([
      { characterId: 'c1', characterName: '角色一', doc: doc('c1', [termCard('e1', 't1'), termCard('e2', 't1'), termCard('e3', 't2')]) },
      { characterId: 'c2', characterName: '角色二', doc: doc('c2', [termCard('e4', 't1')]) },
    ]);
    expect(counts.get('t1')).toBe(3);
    expect(counts.get('t2')).toBe(1);
    expect(counts.get('t3')).toBeUndefined();
  });

  it('本地计数与 P0 scanTermReferences 的 count 同口径（一张卡两容器也只算一次）', () => {
    const docs = [
      {
        characterId: 'c1',
        characterName: '角色一',
        doc: {
          characterId: 'c1',
          categories: [],
          containers: [
            { id: 'box1', title: '上衣层', categoryId: null, note: '', colorIndex: 0, order: 1, shape: { kind: 'rect' as const, x: 0, y: 0, width: 10, height: 10 }, elementIds: ['e1'] },
            { id: 'box2', title: '腰部', categoryId: null, note: '', colorIndex: 1, order: 2, shape: { kind: 'rect' as const, x: 0, y: 0, width: 10, height: 10 }, elementIds: ['e1'] },
          ],
          elements: [termCard('e1', 't1')],
        },
      },
    ];
    expect(countTermCards(docs).get('t1')).toBe(1);
    expect(scanTermReferences(docs, 't1').count).toBe(1);
    expect(scanTermReferences(docs, 't1').references).toHaveLength(2);
  });
});

describe('picker 键盘选择', () => {
  it('上下移动越界时环绕', () => {
    expect(nextKeyboardIndex(-1, 1, 3)).toBe(0);
    expect(nextKeyboardIndex(-1, -1, 3)).toBe(2);
    expect(nextKeyboardIndex(2, 1, 3)).toBe(0);
    expect(nextKeyboardIndex(0, -1, 3)).toBe(2);
    expect(nextKeyboardIndex(0, 1, 0)).toBe(-1);
  });
});
