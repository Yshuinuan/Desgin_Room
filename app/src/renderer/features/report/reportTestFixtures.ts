/** P5 单测共用数据（只在 `*.test.ts` 里引用，不进应用包）。 */

import type {
  ArrowElement,
  CanvasDoc,
  Category,
  CharacterMeta,
  Container,
  ImageElement,
  TermCardElement,
  TermWithStats,
  TextElement,
} from '../../../shared/types';

export function makeMeta(overrides: Partial<CharacterMeta> = {}): CharacterMeta {
  return {
    id: 'char-p5',
    name: '巫女',
    aliases: [],
    source: '雾岛物语',
    tags: ['神社', '战斗'],
    summary: '测试用角色',
    coverElementId: null,
    note: '',
    createdAt: '2026-11-24T00:00:00.000Z',
    updatedAt: '2026-11-24T00:00:00.000Z',
    ...overrides,
  };
}

function makeCategory(
  id: string,
  order: number,
  overrides: Partial<Category> = {},
): Category {
  return {
    id,
    kind: 'outfit',
    name: id,
    typeLabel: null,
    aliases: [],
    sourceNote: '',
    note: '',
    order,
    disabled: false,
    checklist: [
      { id: `${id}-item-1`, name: '整体剪影', checked: true, note: '', order: 1 },
      { id: `${id}-item-2`, name: '结构线与接缝', checked: false, note: '', order: 2 },
    ],
    ...overrides,
  };
}

function makeContainer(
  id: string,
  categoryId: string | null,
  order: number,
  title: string,
  elementIds: string[],
  note = '',
): Container {
  return {
    id,
    title,
    categoryId,
    note,
    colorIndex: 0,
    order,
    shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
    elementIds,
  };
}

function makeImage(
  id: string,
  x: number,
  y: number,
  fileName: string,
  originalName: string,
): ImageElement {
  return {
    id,
    type: 'image',
    x,
    y,
    width: 200,
    height: 150,
    z: 1,
    fileName,
    originalName,
    pixelWidth: 800,
    pixelHeight: 600,
    byteSize: 1024,
  };
}

function makeText(id: string, x: number, y: number, text: string): TextElement {
  return {
    id,
    type: 'text',
    x,
    y,
    width: 260,
    height: 70,
    z: 2,
    text,
    size: 'body',
    bold: false,
    color: 'default',
  };
}

function makeArrow(
  id: string,
  startX: number,
  startY: number,
  label: string,
  startElementId: string | null = null,
  endElementId: string | null = null,
): ArrowElement {
  return {
    id,
    type: 'arrow',
    x: startX,
    y: startY,
    width: 10,
    height: 10,
    z: 3,
    start: { x: startX, y: startY },
    end: { x: startX + 40, y: startY + 10 },
    label,
    startElementId,
    endElementId,
  };
}

function makeTermCard(id: string, x: number, y: number, termId: string): TermCardElement {
  return {
    id,
    type: 'termCard',
    x,
    y,
    width: 200,
    height: 72,
    z: 4,
    termId,
  };
}

function makeTerm(id: string, name: string, aliases: string[]): TermWithStats {
  return {
    id,
    name,
    aliases,
    kind: 'garmentPart',
    summary: '',
    points: [],
    images: [],
    createdAt: '2026-11-24T00:00:00.000Z',
    updatedAt: '2026-11-24T00:00:00.000Z',
    referenceCount: 0,
  };
}

export function makeTerms(): TermWithStats[] {
  return [
    makeTerm('term-ku', '袴', ['hakama', '日本袴']),
    makeTerm('term-tasuki', '襷', ['襷たすき', 'tasuki']),
    makeTerm('term-unused', '立领', ['collar']),
  ];
}

/**
 * 覆盖：停用类别、未归类容器、未归档元素、重复图、箭头四态、词条去重、空文本、已删除元素。
 */
export function makeDoc(): CanvasDoc {
  return {
    characterId: 'char-p5',
    categories: [
      makeCategory('cat-a', 1, {
        name: '巫女服',
        typeLabel: '古装',
        checklist: [
          { id: 'cat-a-1', name: '整体剪影', checked: true, note: '', order: 1 },
          { id: 'cat-a-2', name: '结构线与接缝', checked: false, note: '', order: 2 },
          { id: 'cat-a-3', name: '出处与考据', checked: false, note: '', order: 3 },
        ],
      }),
      makeCategory('cat-disabled', 2, {
        name: '战斗服',
        disabled: true,
        checklist: [{ id: 'cat-d-1', name: '分层', checked: false, note: '', order: 1 }],
      }),
      makeCategory('cat-b', 3, {
        kind: 'action',
        name: '拔刀',
        checklist: [],
      }),
      makeCategory('cat-empty', 4, {
        name: '空章节',
        checklist: [{ id: 'cat-e-1', name: '分层', checked: true, note: '', order: 1 }],
      }),
    ],
    containers: [
      makeContainer(
        'con-a1',
        'cat-a',
        1,
        '上衣层',
        [
          'img-a',
          'img-b',
          'img-c',
          'text-1',
          'text-blank',
          'arrow-both',
          'arrow-start',
          'arrow-end',
          'arrow-none',
          'arrow-nolabel',
          'arrow-outside',
          'arrow-nonimage',
          'arrow-ghost',
          'card-ku-1',
          'card-ku-2',
          'card-tasuki',
          'card-unknown',
          'deleted-element',
        ],
        '  从正面上半身截取。\n第二行  ',
      ),
      makeContainer('con-a2', 'cat-a', 2, '腰部', [
        'img-a',
        'img-d',
        'text-2',
      ]),
      makeContainer('con-b1', 'cat-b', 1, '起手', []),
      makeContainer('con-b2', 'cat-b', 2, '复用图', ['img-a']),
      makeContainer('con-disabled', 'cat-disabled', 1, '停用节', ['img-disabled']),
      makeContainer('con-none', null, 1, '未归类容器', ['text-none']),
      makeContainer('con-ghost-cat', 'cat-missing', 1, '指向不存在的类别', []),
    ],
    elements: [
      makeImage('img-a', 100, 100, 'front-aaa.png', '正面.png'),
      makeImage('img-b', 320, 100, 'detail-bbb.png', '领口 局部.png'),
      makeImage('img-c', 0, 200, 'back-ccc.png', '背面.png'),
      makeImage('img-d', 0, 125, 'detail-ddd.png', '局部图.png'),
      makeImage('img-disabled', 0, 0, 'disabled-eee.png', '停用图.png'),
      makeText('text-1', 400, 100, '第一行\n# 不是标题'),
      makeText('text-2', 0, 300, '腰带比设定图高一点'),
      makeText('text-blank', 500, 100, '   \n  '),
      makeText('text-none', 600, 600, '未归类容器里的文字'),
      makeArrow('arrow-end', 200, 140, '只绑终点', null, 'img-b'),
      makeArrow('arrow-nonimage', 500, 155, '非图起点', 'text-1', 'img-b'),
      makeArrow('arrow-both', 400, 160, '收窄两指', 'img-a', 'img-b'),
      makeArrow('arrow-none', 600, 160, '自由标注'),
      makeArrow('arrow-outside', 300, 170, '外部图片', 'img-a', 'img-d'),
      makeArrow('arrow-start', 100, 180, '只绑起点', 'img-a', null),
      makeArrow('arrow-ghost', 100, 190, '已删除', 'ghost-element', null),
      makeArrow('arrow-nolabel', 0, 0, '   ', 'img-a', 'img-b'),
      makeTermCard('card-ku-1', 0, 400, 'term-ku'),
      makeTermCard('card-ku-2', 220, 400, 'term-ku'),
      makeTermCard('card-tasuki', 440, 400, 'term-tasuki'),
      makeTermCard('card-unknown', 660, 400, 'term-ghost'),
      makeImage('u-img', 800, 800, 'orphan-fff.png', '游离.png'),
      makeText('u-text', 800, 900, '游离文字'),
      makeArrow('u-arrow', 800, 1000, '游离箭头'),
      makeTermCard('u-card', 800, 1100, 'term-ku'),
    ],
  };
}

export function makeEmptyDoc(): CanvasDoc {
  return { characterId: 'char-p5', categories: [], containers: [], elements: [] };
}

/** 500 元素 / 100 容器性能用例。 */
export function makeLargeDoc(): CanvasDoc {
  const categories: Category[] = [];
  const containers: Container[] = [];
  const elements: CanvasDoc['elements'] = [];
  const perCategory = 10;
  const perContainer = 5;

  for (let categoryIndex = 0; categoryIndex < 10; categoryIndex += 1) {
    const categoryId = `perf-cat-${categoryIndex}`;
    categories.push(
      makeCategory(categoryId, categoryIndex + 1, {
        name: `类别 ${categoryIndex + 1}`,
        checklist: [
          { id: `${categoryId}-1`, name: '整体剪影', checked: true, note: '', order: 1 },
          { id: `${categoryId}-2`, name: '分层', checked: false, note: '', order: 2 },
        ],
      }),
    );
    for (let containerIndex = 0; containerIndex < perCategory; containerIndex += 1) {
      const containerId = `perf-con-${categoryIndex}-${containerIndex}`;
      const elementIds: string[] = [];
      for (let index = 0; index < perContainer; index += 1) {
        const elementIndex = (categoryIndex * perCategory + containerIndex) * perContainer + index;
        const elementId = `perf-el-${elementIndex}`;
        elementIds.push(elementId);
        const x = (elementIndex % 25) * 40;
        const y = Math.floor(elementIndex / 25) * 50;
        elements.push(
          elementIndex % 2 === 0
            ? makeImage(elementId, x, y, `perf-${elementIndex}.png`, `性能图 ${elementIndex}.png`)
            : makeText(elementId, x, y, `性能文字 ${elementIndex}`),
        );
      }
      containers.push(
        makeContainer(containerId, categoryId, containerIndex + 1, `容器 ${containerIndex + 1}`, elementIds),
      );
    }
  }

  return { characterId: 'char-p5', categories, containers, elements };
}
