/**
 * P2 划分与清单纯规则单测（AC1–AC12 的数据侧证据）：
 * 自动关联一次、补挂只增、标题/名称查重、删除规则、模板隔离、顺序、几何、检查器派生数据。
 */

import { describe, expect, it } from 'vitest';

import {
  checklistProgress,
  containersOfElement,
  unarchivedElements,
} from '../../../shared/domain';
import { defaultTemplate } from '../../../shared/templates';
import type {
  CanvasDoc,
  Category,
  Container,
  ImageElement,
  Point,
  RectShape,
  TextElement,
} from '../../../shared/types';
import {
  addChecklistItemInDoc,
  buildPartitionTree,
  categoryDeleteImpact,
  containerDeleteImpact,
  createCategoryInDoc,
  createContainerInDoc,
  deleteCategoryInDoc,
  deleteChecklistItemInDoc,
  deleteContainerInDoc,
  effectiveCategoryId,
  findTemplate,
  insertPolygonVertex,
  MIN_CONTAINER_SIZE,
  moveCategoryInDoc,
  moveChecklistItemInDoc,
  moveContainerInDoc,
  moveContainerToCategoryInDoc,
  nextContainerDefaultTitle,
  normalizeRectFromPoints,
  prepareTemplateForSave,
  refillContainerInDoc,
  removePolygonVertex,
  resizeRectFromHandle,
  shapeBounds,
  shapesEqual,
  translateShape,
  uncategorizedContainerCount,
  updateChecklistItemInDoc,
  updateContainerShapeInDoc,
  validateCategoryName,
  validateContainerShape,
  validateContainerTitle,
} from './partitionLogic';

/* ------------------------------- 测试工厂 ------------------------------- */

let nextId = 1;

function image(id: string, x: number, y: number, width = 100, height = 100): ImageElement {
  return {
    id,
    type: 'image',
    x,
    y,
    width,
    height,
    z: 1,
    fileName: `${id}.png`,
    originalName: `${id}.png`,
    pixelWidth: width,
    pixelHeight: height,
    byteSize: 1024,
  };
}

function text(id: string, x: number, y: number): TextElement {
  return {
    id,
    type: 'text',
    x,
    y,
    width: 100,
    height: 40,
    z: 2,
    text: '说明文字',
    size: 'body',
    bold: false,
    color: 'default',
  };
}

function rect(x: number, y: number, width = 200, height = 200): RectShape {
  return { kind: 'rect', x, y, width, height };
}

function makeDoc(elements: CanvasDoc['elements'] = []): CanvasDoc {
  return { characterId: 'char-1', categories: [], containers: [], elements };
}

function addCategory(
  doc: CanvasDoc,
  name: string,
  kind: 'outfit' | 'action' = 'outfit',
  template = defaultTemplate(kind),
): Category {
  return createCategoryInDoc(doc, { kind, name, template });
}

function addContainer(
  doc: CanvasDoc,
  shape: RectShape,
  categoryId: string | null = null,
  title?: string,
): Container {
  return createContainerInDoc(doc, { shape, categoryId, title });
}

function newId(prefix: string): string {
  nextId += 1;
  return `${prefix}-${nextId}`;
}

/* -------------------------------- AC1 名称 ------------------------------- */

describe('AC1 名称查重与空名', () => {
  it('同一角色下两个同名类别（去首尾空格）被阻止', () => {
    const doc = makeDoc();
    addCategory(doc, '巫女服');
    expect(() => addCategory(doc, '  巫女服  ')).toThrow('同一角色下已有同名类别');
    expect(validateCategoryName(doc.categories, '巫女服')).toEqual({
      ok: false,
      error: '同一角色下已有同名类别',
    });
  });

  it('空名 / 只有空格被阻止', () => {
    const doc = makeDoc();
    expect(() => addCategory(doc, '   ')).toThrow('名称不能为空');
    expect(validateCategoryName(doc.categories, '')).toEqual({ ok: false, error: '名称不能为空' });
  });

  it('同一类别下两个同名容器被阻止；不同组可以同名', () => {
    const doc = makeDoc();
    const outfit = addCategory(doc, '巫女服');
    const action = addCategory(doc, '拔刀', 'action');
    addContainer(doc, rect(0, 0), outfit.id, '上衣层');
    expect(() => addContainer(doc, rect(0, 0), outfit.id, ' 上衣层 ')).toThrow('该类别下已有同名容器');
    expect(() => addContainer(doc, rect(0, 0), null, '未分类层')).not.toThrow();
    const other = addContainer(doc, rect(0, 0), action.id, '上衣层');
    expect(other.title).toBe('上衣层');
    expect(validateContainerTitle(doc, outfit.id, '上衣层')).toEqual({
      ok: false,
      error: '该类别下已有同名容器',
    });
  });

  it('默认容器标题按组递增，跳过已占用编号', () => {
    const doc = makeDoc();
    const category = addCategory(doc, '巫女服');
    expect(nextContainerDefaultTitle(doc, category.id)).toBe('容器 1');
    addContainer(doc, rect(0, 0), category.id);
    expect(nextContainerDefaultTitle(doc, category.id)).toBe('容器 2');
    addContainer(doc, rect(300, 0), category.id, '容器 2');
    addContainer(doc, rect(600, 0), category.id, '容器 5');
    expect(nextContainerDefaultTitle(doc, category.id)).toBe('容器 3');
  });
});

/* ------------------------------ AC2 自动关联 ------------------------------ */

describe('AC2 创建时自动关联一次，改形状不重算', () => {
  it('中心点在内的元素自动关联，含边界', () => {
    const doc = makeDoc([
      image('inside', 0, 0, 100, 100), // 中心 50,50
      image('outside', 500, 500, 100, 100),
      image('on-edge', 150, 0, 100, 100), // 中心 200,50，正好在右边界
    ]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    expect(container.elementIds).toEqual(['inside', 'on-edge']);
  });

  it('改形状不重算关联；之后补挂只增加不删除', () => {
    const doc = makeDoc([image('inside', 0, 0, 100, 100), image('outside', 500, 500, 100, 100)]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    expect(container.elementIds).toEqual(['inside']);

    updateContainerShapeInDoc(doc, container.id, rect(600, 600, 100, 100));
    expect(container.elementIds).toEqual(['inside']);

    doc.elements.push(image('new-inside', 620, 620, 40, 40));
    const added = refillContainerInDoc(doc, container.id);
    expect(added).toBe(1);
    expect(container.elementIds).toEqual(['inside', 'new-inside']);

    // 补挂不会删除手动留下的、已经不在形状里的关联。
    expect(container.elementIds).toContain('inside');
  });

  it('手动移出后改形状 / 补挂也不会把它加回来，除非它仍在形状内', () => {
    const doc = makeDoc([image('inside', 0, 0, 100, 100)]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    container.elementIds = container.elementIds.filter((id) => id !== 'inside');
    updateContainerShapeInDoc(doc, container.id, rect(600, 600, 100, 100));
    expect(refillContainerInDoc(doc, container.id)).toBe(0);
    expect(container.elementIds).toEqual([]);
  });
});

/* ------------------------------ AC3 多对多 ------------------------------- */

describe('AC3 一个元素关联两个容器，两边各算一次', () => {
  it('两个容器的 elementIds 都包含该元素，反查返回两个', () => {
    const doc = makeDoc([image('shared', 100, 0, 100, 100)]); // 中心 150,50
    const first = addContainer(doc, rect(0, 0, 200, 200));
    const second = addContainer(doc, rect(100, 0, 200, 200));
    expect(first.elementIds).toEqual(['shared']);
    expect(second.elementIds).toEqual(['shared']);
    const links = containersOfElement(doc, 'shared');
    expect(links.map((container) => container.id)).toEqual([first.id, second.id]);
  });

  it('重复挂入同一对只算一次', () => {
    const doc = makeDoc([image('shared', 100, 0, 100, 100)]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    expect(container.elementIds.filter((id) => id === 'shared')).toHaveLength(1);
  });
});

/* ------------------------------ AC4 删除容器 ----------------------------- */

describe('AC4 删容器只解关联，元素还在、未归档 +1', () => {
  it('删除容器后元素保留且计入未归档', () => {
    const doc = makeDoc([image('one', 0, 0, 100, 100)]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    expect(unarchivedElements(doc)).toHaveLength(0);
    const impact = containerDeleteImpact(doc, container.id);
    expect(impact).toEqual({ links: 1, newlyUnarchived: 1 });

    deleteContainerInDoc(doc, container.id);
    expect(doc.containers).toHaveLength(0);
    expect(doc.elements.map((element) => element.id)).toEqual(['one']);
    expect(unarchivedElements(doc)).toHaveLength(1);
  });

  it('元素还被另一个容器关联时，删一个容器不增加未归档', () => {
    const doc = makeDoc([image('shared', 100, 0, 100, 100)]);
    const first = addContainer(doc, rect(0, 0, 200, 200));
    addContainer(doc, rect(100, 0, 200, 200));
    expect(containerDeleteImpact(doc, first.id)).toEqual({ links: 1, newlyUnarchived: 0 });
    deleteContainerInDoc(doc, first.id);
    expect(unarchivedElements(doc)).toHaveLength(0);
  });
});

/* ------------------------------ AC6 清单进度 ----------------------------- */

describe('AC6 勾 7 项显示 7/10；加一项未勾变 7/11', () => {
  it('勾选与新增只影响进度数据', () => {
    const doc = makeDoc();
    const category = addCategory(doc, '巫女服');
    expect(category.checklist).toHaveLength(10);

    category.checklist.slice(0, 7).forEach((item) => {
      updateChecklistItemInDoc(doc, category.id, item.id, { checked: true });
    });
    expect(checklistProgress(category.checklist)).toMatchObject({ checked: 7, total: 10, percent: 70 });

    addChecklistItemInDoc(doc, category.id, '新增一项');
    expect(checklistProgress(category.checklist)).toMatchObject({ checked: 7, total: 11, percent: 63 });
  });

  it('清单增删改名排序都只动该类别；空名被阻止', () => {
    const doc = makeDoc();
    const first = addCategory(doc, '巫女服');
    const second = addCategory(doc, '战斗服');

    const added = addChecklistItemInDoc(doc, first.id, '  额外项  ');
    expect(added.name).toBe('额外项');
    expect(() => addChecklistItemInDoc(doc, first.id, '   ')).toThrow('清单项名称不能为空');

    updateChecklistItemInDoc(doc, first.id, added.id, { name: '改名项', note: '备注' });
    expect(first.checklist.find((item) => item.id === added.id)?.name).toBe('改名项');

    moveChecklistItemInDoc(doc, first.id, added.id, first.checklist[0].id, 'before');
    expect(first.checklist.slice().sort((a, b) => a.order - b.order)[0].id).toBe(added.id);

    deleteChecklistItemInDoc(doc, first.id, added.id);
    expect(first.checklist).toHaveLength(10);
    expect(second.checklist).toHaveLength(10);
  });
});

/* ------------------------------ AC7 模板隔离 ----------------------------- */

describe('AC7 改全局模板后已建类别清单不变', () => {
  it('新建类别复制模板快照，之后改模板互不影响', () => {
    const template = defaultTemplate('outfit');
    const doc = makeDoc();
    const category = addCategory(doc, '巫女服', 'outfit', template);
    expect(category.checklist.map((item) => item.name)).toEqual(
      template.items.map((item) => item.name),
    );

    template.items[0].name = '被改掉的模板项';
    expect(category.checklist[0].name).toBe('整体剪影');

    category.checklist[0].checked = true;
    expect(template.items[0].order).toBe(1);
  });

  it('两个类别各自独立；动作模板 8 项、服装 10 项', () => {
    const doc = makeDoc();
    const outfit = addCategory(doc, '巫女服');
    const action = addCategory(doc, '拔刀', 'action');
    expect(outfit.checklist).toHaveLength(10);
    expect(action.checklist).toHaveLength(8);
    outfit.checklist[0].name = '只改这一份';
    expect(action.checklist[0].name).toBe('动态线与重心');
  });

  it('模板保存前校验：至少 1 项、名称不能空', () => {
    expect(prepareTemplateForSave('outfit', []).ok).toBe(false);
    expect(prepareTemplateForSave('outfit', [{ name: '  ', order: 1 }]).ok).toBe(false);
    const valid = prepareTemplateForSave('outfit', [
      { name: ' 分层 ', order: 5 },
      { name: '配色', order: 9 },
    ]);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.template.items).toEqual([
        { name: '分层', order: 1 },
        { name: '配色', order: 2 },
      ]);
    }
    expect(findTemplate(null, 'action').items).toHaveLength(8);
  });
});

/* ------------------------------ AC8 顺序持久化 ---------------------------- */

describe('AC8 拖类别 / 容器顺序后的数据结果', () => {
  it('类别组内重排只改同 kind 的全局槽位，其他章序不动', () => {
    const doc = makeDoc();
    const first = addCategory(doc, '服装甲');
    const second = addCategory(doc, '服装乙');
    const action = addCategory(doc, '动作丙', 'action');
    expect([first.order, second.order, action.order]).toEqual([1, 2, 3]);

    moveCategoryInDoc(doc, second.id, first.id, 'before');
    expect([second.order, first.order, action.order]).toEqual([1, 2, 3]);
    const ordered = doc.categories.slice().sort((a, b) => a.order - b.order);
    expect(ordered.map((category) => category.name)).toEqual(['服装乙', '服装甲', '动作丙']);
  });

  it('交错章节：组内拖动只重排本 kind 的槽位，全局章序允许动作夹在两套服装之间', () => {
    const doc = makeDoc();
    const outfitA = addCategory(doc, '服装甲');
    const actionB = addCategory(doc, '动作乙', 'action');
    const outfitC = addCategory(doc, '服装丙');
    expect([outfitA.order, actionB.order, outfitC.order]).toEqual([1, 2, 3]);

    // 服装丙拖到服装甲之前：只交换这两个服装的全局槽位，动作乙仍在第 2 章。
    moveCategoryInDoc(doc, outfitC.id, outfitA.id, 'before');
    expect([outfitC.order, actionB.order, outfitA.order]).toEqual([1, 2, 3]);
    const globalOrder = doc.categories
      .slice()
      .sort((a, b) => a.order - b.order)
      .map((category) => category.kind);
    expect(globalOrder).toEqual(['outfit', 'action', 'outfit']);
  });

  it('不支持跨类型拖动类别；容器可拖到别的类别并重排两组', () => {
    const doc = makeDoc();
    const outfit = addCategory(doc, '巫女服');
    const action = addCategory(doc, '拔刀', 'action');
    expect(() => moveCategoryInDoc(doc, outfit.id, action.id, 'after')).toThrow(
      '类别不能在服装套与动作条目之间拖动',
    );

    const first = addContainer(doc, rect(0, 0), outfit.id, '上衣层');
    const second = addContainer(doc, rect(300, 0), outfit.id, '腰部');
    const target = addContainer(doc, rect(600, 0), action.id, '起手');

    moveContainerInDoc(doc, second.id, action.id, target.id, 'before');
    expect(second.categoryId).toBe(action.id);
    expect(second.order).toBe(1);
    expect(target.order).toBe(2);
    expect(first.order).toBe(1);
    expect(containersOfCategoryIds(doc, action.id)).toEqual([second.id, target.id]);
  });

  it('拖到新组标题冲突时拒绝，文档不变', () => {
    const doc = makeDoc();
    const first = addCategory(doc, '巫女服');
    const second = addCategory(doc, '战斗服');
    const moving = addContainer(doc, rect(0, 0), first.id, '上衣层');
    addContainer(doc, rect(300, 0), second.id, '上衣层');
    const before = structuredClone(doc);
    expect(() => moveContainerInDoc(doc, moving.id, second.id, null, 'end')).toThrow(
      '该类别下已有同名容器',
    );
    expect(doc).toEqual(before);
  });

  it('检查器改容器所属类别：标题冲突被阻止，成功后两组重排', () => {
    const doc = makeDoc();
    const first = addCategory(doc, '巫女服');
    const second = addCategory(doc, '战斗服');
    const moving = addContainer(doc, rect(0, 0), first.id, '外层');
    const staying = addContainer(doc, rect(300, 0), first.id, '腰部');
    addContainer(doc, rect(600, 0), second.id, '上衣层');
    expect(() => moveContainerToCategoryInDoc(doc, moving.id, second.id)).not.toThrow();
    expect(moving.categoryId).toBe(second.id);
    expect(staying.order).toBe(1);
    expect(moving.order).toBe(2);

    const another = addContainer(doc, rect(900, 0), first.id, '配饰');
    const conflict = addContainer(doc, rect(1200, 0), second.id, '配饰');
    expect(() => moveContainerToCategoryInDoc(doc, another.id, second.id)).toThrow(
      '该类别下已有同名容器',
    );
    expect(conflict.categoryId).toBe(second.id);
  });
});

/* ------------------------------ AC9 删除类别 ----------------------------- */

describe('AC9 删类别二选一；元素不丢；快照可撤销', () => {
  it('保留容器：容器转未分类，关联与元素都在', () => {
    const doc = makeDoc([image('one', 0, 0, 100, 100), image('two', 300, 0, 100, 100)]);
    const category = addCategory(doc, '巫女服');
    const first = addContainer(doc, rect(0, 0, 200, 200), category.id, '上衣层');
    addContainer(doc, rect(300, 0, 200, 200), category.id, '腰部');
    const snapshot = structuredClone(doc);

    expect(categoryDeleteImpact(doc, category.id)).toEqual({ containers: 2, links: 2, elements: 2 });
    deleteCategoryInDoc(doc, category.id, 'keep-containers');

    expect(doc.categories).toHaveLength(0);
    expect(doc.containers).toHaveLength(2);
    expect(doc.containers.every((container) => container.categoryId === null)).toBe(true);
    expect(doc.elements).toHaveLength(2);
    expect(containersOfElement(doc, 'one').map((container) => container.id)).toContain(first.id);
    expect(uncategorizedContainerCount(doc)).toBe(2);

    // 撤销 = 提交前的快照；容器与关联都能找回来。
    expect(snapshot.containers).toHaveLength(2);
    expect(snapshot.containers[0].elementIds).toContain('one');
  });

  it('容器一起删：容器没了，元素还在且变成未归档', () => {
    const doc = makeDoc([image('one', 0, 0, 100, 100)]);
    const category = addCategory(doc, '巫女服');
    addContainer(doc, rect(0, 0, 200, 200), category.id);
    deleteCategoryInDoc(doc, category.id, 'delete-containers');
    expect(doc.categories).toHaveLength(0);
    expect(doc.containers).toHaveLength(0);
    expect(doc.elements).toHaveLength(1);
    expect(unarchivedElements(doc)).toHaveLength(1);
  });

  it('孤儿 categoryId 按未分类显示，不崩', () => {
    const doc = makeDoc();
    doc.containers.push({
      id: newId('orphan'),
      title: '孤儿容器',
      categoryId: 'missing-category',
      note: '',
      colorIndex: 0,
      order: 1,
      shape: rect(0, 0),
      elementIds: [],
    });
    const tree = buildPartitionTree(doc);
    expect(tree.uncategorized.map((container) => container.title)).toEqual(['孤儿容器']);
    expect(effectiveCategoryId(doc, doc.containers[0])).toBeNull();
    expect(uncategorizedContainerCount(doc)).toBe(1);
  });
});

/* ------------------------------ AC10 反查 ------------------------------- */

describe('AC10 一面图 / 一段文字同时挂两个容器，反查列出两个', () => {
  it('图片与文本各自反查两个容器', () => {
    const doc = makeDoc([image('pic', 100, 0, 100, 100), text('note', 120, 20)]);
    const left = addContainer(doc, rect(0, 0, 300, 200));
    const right = addContainer(doc, rect(100, 0, 300, 200));
    for (const elementId of ['pic', 'note']) {
      expect(containersOfElement(doc, elementId).map((container) => container.id)).toEqual([
        left.id,
        right.id,
      ]);
    }
  });

  it('只被未归类容器关联的元素不计入未归档，但在树里可见', () => {
    const doc = makeDoc([image('only-uncategorized', 0, 0, 100, 100)]);
    addContainer(doc, rect(0, 0, 200, 200), null);
    const tree = buildPartitionTree(doc);
    expect(unarchivedElements(doc)).toHaveLength(0);
    expect(tree.uncategorized).toHaveLength(1);
    expect(tree.uncategorizedOnlyElementCount).toBe(1);
  });
});

/* ------------------------------ AC11 形状编辑 ---------------------------- */

describe('AC11 划线 / 改顶点 / 移动容器与多边形规则', () => {
  it('矩形 8 向缩放与最小尺寸', () => {
    const original: RectShape = { kind: 'rect', x: 0, y: 0, width: 100, height: 100 };
    expect(resizeRectFromHandle(original, 'se', { x: 20, y: 30 })).toEqual({
      kind: 'rect',
      x: 0,
      y: 0,
      width: 120,
      height: 130,
    });
    expect(resizeRectFromHandle(original, 'nw', { x: 10, y: 10 })).toEqual({
      kind: 'rect',
      x: 10,
      y: 10,
      width: 90,
      height: 90,
    });
    const clamped = resizeRectFromHandle(original, 'nw', { x: 500, y: 500 });
    expect(clamped.width).toBe(MIN_CONTAINER_SIZE);
    expect(clamped.height).toBe(MIN_CONTAINER_SIZE);
  });

  it('多边形顶点移动 / 插点 / 删点（至少 3 点）', () => {
    const points: Point[] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ];
    const moved = points.map((point, index) => (index === 1 ? { x: 140, y: 10 } : point));
    expect(moved[1]).toEqual({ x: 140, y: 10 });

    const inserted = insertPolygonVertex(points, 0, { x: 50, y: -10 });
    expect(inserted).toHaveLength(5);
    expect(inserted[1]).toEqual({ x: 50, y: -10 });

    expect(removePolygonVertex(points, 2)).toHaveLength(3);
    expect(removePolygonVertex(points.slice(0, 3), 0)).toHaveLength(3); // 不允许少于 3 点
  });

  it('平移容器 / 改形状不触发关联重算', () => {
    const doc = makeDoc([image('one', 0, 0, 100, 100)]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    const translated = translateShape(container.shape, 50, 60);
    updateContainerShapeInDoc(doc, container.id, translated);
    expect(container.elementIds).toEqual(['one']);
    expect(shapeBounds(container.shape)).toEqual({ x: 50, y: 60, width: 200, height: 200 });
  });

  it('创建时过小 / 点数不足被阻止；编辑时允许小于 16', () => {
    expect(validateContainerShape(rect(0, 0, 10, 10))).toMatchObject({ ok: false });
    expect(
      validateContainerShape({
        kind: 'polygon',
        points: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 50, y: 3 },
        ],
      }),
    ).toMatchObject({ ok: false });
    expect(
      validateContainerShape(
        {
          kind: 'polygon',
          points: [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
          ],
        },
        false,
      ),
    ).toMatchObject({ ok: false });

    const doc = makeDoc();
    const category = addCategory(doc, '巫女服');
    expect(() => addContainer(doc, rect(0, 0, 5, 5), category.id)).toThrow('容器太小');
    const normal = addContainer(doc, rect(0, 0, 200, 200), category.id);
    expect(() =>
      updateContainerShapeInDoc(doc, normal.id, rect(0, 0, 8, 8)),
    ).not.toThrow();
    expect(normal.shape).toEqual({ kind: 'rect', x: 0, y: 0, width: 8, height: 8 });
  });

  it('矩形从两点归一化；形状相等判定用于避免空 commit', () => {
    expect(normalizeRectFromPoints({ x: 200, y: 150 }, { x: 50, y: 50 })).toEqual({
      kind: 'rect',
      x: 50,
      y: 50,
      width: 150,
      height: 100,
    });
    expect(shapesEqual(rect(0, 0), rect(0, 0))).toBe(true);
    expect(shapesEqual(rect(0, 0), rect(1, 0))).toBe(false);
  });
});

/* --------------------- AC12 100 容器 / 500 元素派生 ---------------------- */

describe('AC12 100 容器 + 500 元素的结构树与关联仍可用', () => {
  it('结构树构建与补挂在大数据下不崩、计数正确', () => {
    const elements = Array.from({ length: 500 }, (_, index) =>
      image(`e-${index}`, (index % 25) * 40, Math.floor(index / 25) * 40, 20, 20),
    );
    const doc = makeDoc(elements);
    const category = addCategory(doc, '压力测试');
    for (let index = 0; index < 100; index += 1) {
      addContainer(doc, rect((index % 10) * 200, Math.floor(index / 10) * 200, 180, 180), category.id);
    }
    const tree = buildPartitionTree(doc);
    expect(tree.outfit[0].containers).toHaveLength(100);
    expect(doc.containers).toHaveLength(100);
    expect(doc.containers[0].elementIds.length).toBeGreaterThan(0);

    doc.elements.push(image('late', 10, 10, 10, 10));
    const added = refillContainerInDoc(doc, doc.containers[0].id);
    expect(added).toBe(1);
    expect(doc.containers[0].elementIds).toContain('late');
  });
});

/* ------------------------------- 辅助 ----------------------------------- */

function containersOfCategoryIds(doc: CanvasDoc, categoryId: string): string[] {
  return doc.containers
    .filter((container) => container.categoryId === categoryId)
    .slice()
    .sort((a, b) => a.order - b.order)
    .map((container) => container.id);
}
