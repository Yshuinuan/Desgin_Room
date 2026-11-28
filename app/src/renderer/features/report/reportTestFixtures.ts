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
  parentId?: string | null,
): Container {
  const container: Container = {
    id,
    title,
    categoryId,
    note,
    colorIndex: 0,
    order,
    shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
    elementIds,
  };
  // 旧 fixture 不写 parentId，验证「缺省 = 顶层」不改变旧输出。
  if (parentId !== undefined) container.parentId = parentId;
  return container;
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

/** 500 元素 / 100 容器性能用例（全部旧式顶层容器，验证旧性能不退化）。 */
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

/**
 * 两级容器 fixture（07 §5、P5c R2/R3）：
 * - 1.1 上衣：父备注 + 2 张直属图（其中 shared 与子双挂）+ 文字/箭头/词条；子 1.1.1 领口、1.1.2 袖口（空）。
 * - 1.2 分组：父无直属内容，只有子 1.2.1。
 * - 1.3 腰部：无子，保持旧节输出。
 * - 停用类别里也有父子；未归类/孤儿父各带一个子（都计入未归类提示，不进报告）。
 */
export function makeNestedDoc(): CanvasDoc {
  return {
    characterId: 'char-p5',
    categories: [
      makeCategory('cat-top', 1, {
        name: '上衣',
        checklist: [
          { id: 'cat-top-1', name: '分层', checked: true, note: '', order: 1 },
          { id: 'cat-top-2', name: '接缝', checked: false, note: '', order: 2 },
        ],
      }),
      makeCategory('cat-disabled-nested', 2, {
        name: '停用类别',
        disabled: true,
        checklist: [{ id: 'cat-dn-1', name: '分层', checked: false, note: '', order: 1 }],
      }),
    ],
    containers: [
      makeContainer(
        'parent-top',
        'cat-top',
        1,
        '上衣',
        ['p-img', 'p-text', 'shared-img', 'p-arrow', 'p-card'],
        '父备注第一行\n第二行',
        null,
      ),
      makeContainer(
        'child-1',
        'cat-top',
        1,
        '领口',
        ['c1-img', 'c1-text', 'shared-img', 'c1-arrow', 'c1-card'],
        '领口备注',
        'parent-top',
      ),
      makeContainer('child-2', 'cat-top', 2, '袖口', [], '', 'parent-top'),
      makeContainer('group-top', 'cat-top', 2, '分组', [], '只有子小节', null),
      makeContainer('group-child', 'cat-top', 1, '分组子项', ['g-img'], '', 'group-top'),
      makeContainer('sibling-top', 'cat-top', 3, '腰部', ['s-img'], '', null),
      makeContainer('disabled-parent', 'cat-disabled-nested', 1, '停用父', ['d-img'], '', null),
      makeContainer('disabled-child', 'cat-disabled-nested', 1, '停用子', [], '', 'disabled-parent'),
      makeContainer('uncat-parent', null, 1, '未归类父', [], '', null),
      makeContainer('uncat-child', null, 1, '未归类子', ['u-nested-img'], '', 'uncat-parent'),
      makeContainer('orphan-parent', 'cat-ghost', 1, '孤儿父', [], '', null),
      makeContainer('orphan-child', 'cat-ghost', 1, '孤儿子', ['o-nested-img'], '', 'orphan-parent'),
    ],
    elements: [
      makeImage('p-img', 0, 100, 'parent-aaa.png', '父图.png'),
      makeText('p-text', 0, 200, '父文字'),
      makeImage('shared-img', 0, 300, 'shared-bbb.png', '共享图.png'),
      makeArrow('p-arrow', 10, 110, '父箭头', 'p-img', 'p-text'),
      makeTermCard('p-card', 0, 400, 'term-ku'),
      makeImage('c1-img', 0, 100, 'child-ccc.png', '领口图.png'),
      makeText('c1-text', 0, 200, '子文字'),
      makeArrow('c1-arrow', 10, 110, '子箭头', 'c1-img', 'c1-text'),
      makeTermCard('c1-card', 0, 300, 'term-tasuki'),
      makeImage('g-img', 0, 100, 'group-ddd.png', '分组图.png'),
      makeImage('s-img', 0, 100, 'sibling-eee.png', '腰部图.png'),
      makeImage('d-img', 0, 0, 'disabled-fff.png', '停用图.png'),
      makeImage('u-nested-img', 0, 0, 'uncat-ggg.png', '未归类图.png'),
      makeImage('o-nested-img', 0, 0, 'orphan-hhh.png', '孤儿图.png'),
    ],
  };
}

/** 场景收藏品（06 §6.6 品类抬头；预设类别 `sceneMain` → 「场景拆解」）。 */
export function makeSceneMeta(overrides: Partial<CharacterMeta> = {}): CharacterMeta {
  return makeMeta({
    id: 'scene-p5',
    kindId: 'scene',
    name: '古社',
    source: '雾岛物语',
    tags: ['神社'],
    summary: '林间的古社',
    ...overrides,
  });
}

export function makeSceneDoc(): CanvasDoc {
  return {
    characterId: 'scene-p5',
    categories: [
      makeCategory('scene-cat', 1, {
        kind: 'outfit',
        kindId: 'sceneMain',
        name: '正殿',
        checklist: [
          { id: 'scene-cat-1', name: '构图与镜头', checked: true, note: '', order: 1 },
          { id: 'scene-cat-2', name: '前中后景层次', checked: false, note: '', order: 2 },
        ],
      }),
    ],
    containers: [
      makeContainer('scene-parent', 'scene-cat', 1, '建筑', ['scene-img', 'scene-text'], '父建筑备注', null),
      makeContainer('scene-child', 'scene-cat', 1, '正门', ['scene-child-img'], '门备注', 'scene-parent'),
    ],
    elements: [
      makeImage('scene-img', 0, 100, 'scene-aaa.png', '全景.png'),
      makeText('scene-text', 0, 200, '前中后景：前庭 / 正殿 / 山'),
      makeImage('scene-child-img', 0, 100, 'door-bbb.png', '正门.png'),
    ],
  };
}
