import { describe, expect, it } from 'vitest';

import {
  activeCategoriesInOrder,
  boundsOfElements,
  categoryProgress,
  characterProgress,
  checklistProgress,
  containersOfCategory,
  containersOfElement,
  effectiveCoverElement,
  elementBounds,
  elementCenter,
  elementsCenterInside,
  normalizeColorIndex,
  normalizePlainName,
  normalizeTermName,
  plainNamesEqual,
  pointInContainer,
  scanTermReferences,
  sortElementsForReport,
  summarizeCharacter,
  termIsEmpty,
  termNamesEqual,
  unarchivedElements,
} from './domain';
import type {
  CanvasDoc,
  CanvasElement,
  Category,
  ChecklistItem,
  CharacterMeta,
  Container,
  ImageElement,
  Term,
} from './types';

function checklist(names: string[], checkedCount: number): ChecklistItem[] {
  return names.map((name, index) => ({
    id: `item-${index}`,
    name,
    checked: index < checkedCount,
    note: '',
    order: index + 1,
  }));
}

function makeCategory(
  id: string,
  kind: 'outfit' | 'action',
  checkedCount: number,
  total = 10,
  disabled = false,
): Category {
  return {
    id,
    kind,
    name: id,
    typeLabel: null,
    aliases: [],
    sourceNote: '',
    note: '',
    order: 1,
    disabled,
    checklist: checklist(
      Array.from({ length: total }, (_, index) => `条目 ${index + 1}`),
      checkedCount,
    ),
  };
}

function rectContainer(
  id: string,
  categoryId: string | null,
  elementIds: string[],
  rect = { x: 0, y: 0, width: 100, height: 100 },
): Container {
  return {
    id,
    title: id,
    categoryId,
    note: '',
    colorIndex: 0,
    order: 1,
    shape: { kind: 'rect', ...rect },
    elementIds,
  };
}

function imageElement(id: string, x: number, y: number): ImageElement {
  return {
    id,
    type: 'image',
    x,
    y,
    width: 100,
    height: 100,
    z: 1,
    fileName: `${id}.png`,
    originalName: `${id}.png`,
    pixelWidth: 100,
    pixelHeight: 100,
    byteSize: 100,
  };
}

function makeDoc(
  categories: Category[],
  containers: Container[],
  elements: CanvasElement[],
): CanvasDoc {
  return { characterId: 'char-1', categories, containers, elements };
}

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

describe('名称归一', () => {
  it('词条名称按 NFKC + trim + 忽略大小写归一', () => {
    expect(normalizeTermName(' 袴 ')).toBe('袴');
    expect(normalizeTermName('ＡＢＣ')).toBe('abc');
    expect(normalizeTermName('Hakama')).toBe('hakama');
    expect(termNamesEqual('袴', '袴 ')).toBe(true);
    expect(termNamesEqual('袴', '褂')).toBe(false);
  });

  it('类别 / 容器只 trim', () => {
    expect(normalizePlainName(' 巫女服 ')).toBe('巫女服');
    expect(plainNamesEqual('巫女服', ' 巫女服 ')).toBe(true);
  });
});

describe('进度', () => {
  it('清单进度向下取整，总数为 0 时为 0%', () => {
    expect(checklistProgress(checklist(['a', 'b', 'c'], 2))).toEqual({
      checked: 2,
      total: 3,
      percent: 66,
    });
    expect(checklistProgress([])).toEqual({ checked: 0, total: 0, percent: 0 });
  });

  it('角色总进度 = 启用类别百分比的算术平均，向下取整（A1）', () => {
    const categories = [
      makeCategory('outfit-1', 'outfit', 7, 10), // 70
      makeCategory('outfit-2', 'outfit', 2, 10), // 20
      makeCategory('action-1', 'action', 3, 8), // 37
      makeCategory('disabled', 'outfit', 10, 10, true), // 停用不计
      makeCategory('empty', 'outfit', 0, 0), // 0 项不计
    ];
    expect(characterProgress(categories)).toBe(42);
    expect(characterProgress([])).toBe(0);
    expect(characterProgress([makeCategory('d', 'outfit', 5, 10, true)])).toBe(0);
  });

  it('类别进度直接来自清单', () => {
    expect(categoryProgress(makeCategory('c', 'outfit', 1, 4)).percent).toBe(25);
  });
});

describe('未归档与反查', () => {
  const elements = [
    imageElement('e1', 0, 0),
    imageElement('e2', 200, 0),
    imageElement('e3', 400, 0),
  ];
  const doc = makeDoc([], [rectContainer('c1', null, ['e1'])], elements);

  it('未被任何容器关联的元素就是未归档', () => {
    expect(unarchivedElements(doc).map((element) => element.id)).toEqual(['e2', 'e3']);
  });

  it('反查元素被哪些容器关联，支持多对多', () => {
    const multi = makeDoc(
      [],
      [rectContainer('c1', null, ['e1']), rectContainer('c2', null, ['e1'])],
      elements,
    );
    expect(containersOfElement(multi, 'e1').map((container) => container.id)).toEqual(['c1', 'c2']);
    expect(containersOfElement(multi, 'e2')).toHaveLength(0);
  });

  it('按类别取容器并按节序排序', () => {
    const containers = [
      { ...rectContainer('c2', 'cat', []), order: 2 },
      { ...rectContainer('c1', 'cat', []), order: 1 },
      rectContainer('c3', 'other', []),
    ];
    expect(containersOfCategory(containers, 'cat').map((container) => container.id)).toEqual([
      'c1',
      'c2',
    ]);
  });
});

describe('词条引用扫描', () => {
  it('按词条卡计数、按容器位置展开', () => {
    const card1: CanvasElement = {
      id: 'card1',
      type: 'termCard',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
      z: 1,
      termId: 'term-1',
    };
    const card2: CanvasElement = { ...card1, id: 'card2' };
    const card3: CanvasElement = { ...card1, id: 'card3' };
    const otherCard: CanvasElement = { ...card1, id: 'card4', termId: 'term-2' };

    const category: Category = makeCategory('cat', 'outfit', 0);
    const docA = makeDoc(
      [category],
      [
        rectContainer('ca1', 'cat', ['card1']),
        rectContainer('ca2', 'cat', ['card1']),
        rectContainer('ca3', 'cat', ['card3']),
      ],
      [card1, card2, card3, otherCard],
    );
    const docB = makeDoc([], [rectContainer('cb1', null, ['card3'])], [card3]);

    const scan = scanTermReferences(
      [
        { characterId: 'char-a', characterName: '角色甲', doc: docA },
        { characterId: 'char-b', characterName: '角色乙', doc: docB },
      ],
      'term-1',
    );

    // card1 在 ca1/ca2 各一行、card2 未归档一行、card3 在 ca3 一行、docB 的 card3 一行
    expect(scan.count).toBe(4);
    expect(scan.references).toHaveLength(5);
    expect(scan.references.filter((reference) => reference.containerId === null)).toHaveLength(1);
    expect(scan.references[0].characterName).toBe('角色甲');
  });
});

describe('报告排序（A8）', () => {
  it('先按 y，纵向差 ≤ 32 视为同一行，再按 x', () => {
    const elements = [
      imageElement('e-far', 50, 100),
      imageElement('e-right', 100, 10),
      imageElement('e-left', 0, 20),
      imageElement('e-top', 300, 0),
    ];
    expect(sortElementsForReport(elements).map((element) => element.id)).toEqual([
      'e-left',
      'e-right',
      'e-top',
      'e-far',
    ]);
  });

  it('阈值可调', () => {
    const elements = [imageElement('a', 0, 0), imageElement('b', 0, 40)];
    expect(sortElementsForReport(elements, 10).map((element) => element.id)).toEqual(['a', 'b']);
  });
});

describe('点是否在容器内（含边界）', () => {
  it('矩形边界算在内', () => {
    const container = rectContainer('c', null, [], { x: 10, y: 10, width: 100, height: 50 });
    expect(pointInContainer({ x: 10, y: 10 }, container)).toBe(true);
    expect(pointInContainer({ x: 110, y: 60 }, container)).toBe(true);
    expect(pointInContainer({ x: 9.9, y: 10 }, container)).toBe(false);
    expect(pointInContainer({ x: 60, y: 60.1 }, container)).toBe(false);
  });

  it('多边形边界与内部', () => {
    const container: Container = {
      ...rectContainer('p', null, []),
      shape: {
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 100 },
          { x: 0, y: 100 },
        ],
      },
    };
    expect(pointInContainer({ x: 0, y: 0 }, container)).toBe(true);
    expect(pointInContainer({ x: 100, y: 50 }, container)).toBe(true);
    expect(pointInContainer({ x: 50, y: 50 }, container)).toBe(true);
    expect(pointInContainer({ x: 101, y: 50 }, container)).toBe(false);
    expect(pointInContainer({ x: -1, y: 50 }, container)).toBe(false);
  });

  it('自动关联只返回中心点落在容器内且尚未关联的元素', () => {
    const container = rectContainer('c', null, ['inside-old'], {
      x: 0,
      y: 0,
      width: 200,
      height: 200,
    });
    const inside = imageElement('inside', 20, 20);
    const outside = imageElement('outside', 500, 500);
    const already = imageElement('inside-old', 30, 30);
    expect(elementsCenterInside(container, [inside, outside, already]).map((element) => element.id)).toEqual([
      'inside',
    ]);
  });
});

describe('包围盒', () => {
  it('箭头按端点计算，其余按 x/y/宽高', () => {
    const arrow: CanvasElement = {
      id: 'arrow',
      type: 'arrow',
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      z: 1,
      start: { x: 100, y: 20 },
      end: { x: 40, y: 80 },
      label: '',
      startElementId: null,
      endElementId: null,
    };
    expect(elementBounds(arrow)).toEqual({ x: 40, y: 20, width: 60, height: 60 });
    expect(elementCenter(arrow)).toEqual({ x: 70, y: 50 });
  });

  it('全部元素包围盒与空集合', () => {
    const union = boundsOfElements([imageElement('a', 10, 20), imageElement('b', 200, 300)]);
    expect(union).toEqual({ x: 10, y: 20, width: 290, height: 380 });
    expect(boundsOfElements([])).toBeNull();
  });
});

describe('角色摘要', () => {
  const categories = [
    makeCategory('outfit-1', 'outfit', 7, 10),
    makeCategory('outfit-2', 'outfit', 2, 10),
    makeCategory('action-1', 'action', 3, 8),
  ];
  const elements = [
    imageElement('img-1', 500, 500),
    imageElement('img-2', 100, 100),
    { ...imageElement('img-3', 300, 50) },
  ];
  const containers = [rectContainer('c1', 'outfit-1', ['img-1', 'img-2'])];
  const doc = makeDoc(categories, containers, elements);

  it('统计服装 / 动作 / 类别 / 进度 / 未归档 / 封面', () => {
    const summary = summarizeCharacter(makeMeta(), doc);
    expect(summary.outfitCount).toBe(2);
    expect(summary.actionCount).toBe(1);
    expect(summary.categoryCount).toBe(3);
    expect(summary.progress).toBe(42);
    expect(summary.unarchivedCount).toBe(1);
    expect(summary.elementCount).toBe(3);
    // 封面为空时取最靠左上角的图片（y 优先，再 x）
    expect(summary.coverElementId).toBe('img-3');
    expect(summary.coverUrl).toBe('qws://character/char-1/img-3.png');
  });

  it('显式封面优先，封面不是图片时回退', () => {
    expect(effectiveCoverElement(makeMeta({ coverElementId: 'img-1' }), doc)?.id).toBe('img-1');
    expect(effectiveCoverElement(makeMeta({ coverElementId: 'not-exist' }), doc)?.id).toBe('img-3');
  });
});

describe('其它规则', () => {
  it('空词条判定', () => {
    const base: Pick<Term, 'summary' | 'points'> = { summary: '', points: [] };
    expect(termIsEmpty(base)).toBe(true);
    expect(termIsEmpty({ summary: '  ', points: [''] })).toBe(true);
    expect(termIsEmpty({ summary: '', points: ['有内容'] })).toBe(false);
    expect(termIsEmpty({ summary: '一句话', points: [] })).toBe(false);
  });

  it('停用类别不进报告、容器按节序、颜色编号收敛', () => {
    const categories = [
      { ...makeCategory('a', 'outfit', 0), order: 2 },
      { ...makeCategory('b', 'action', 0, 8, true), order: 1 },
    ];
    expect(activeCategoriesInOrder(categories).map((category) => category.id)).toEqual(['a']);
    expect(normalizeColorIndex(-3)).toBe(0);
    expect(normalizeColorIndex(99)).toBe(7);
  });
});
