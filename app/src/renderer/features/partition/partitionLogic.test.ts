/**
 * P2c 品类 / 类别 / 清单 + P2 划分规则单测：
 * - 类别 kindId、预设清单复制、旧 kind 兼容、strict/loose、分组；
 * - P2 的自动关联一次、补挂只增、标题/名称查重、删除规则、顺序、几何、检查器派生数据。
 */

import { describe, expect, it } from 'vitest';

import {
  checklistProgress,
  containersOfElement,
  unarchivedElements,
} from '../../../shared/domain';
import { createBuiltinKinds, createCustomKind } from '../../../shared/kinds';
import type {
  CanvasDoc,
  Category,
  Container,
  ImageElement,
  KindConfig,
  Point,
  RectShape,
  TextElement,
} from '../../../shared/types';
import {
  addChecklistItemInDoc,
  buildPartitionTree,
  categoryDeleteBlockReason,
  categoryDeleteImpact,
  categoryPresetName,
  containerDeleteImpact,
  createCategoryInDoc,
  createContainerInDoc,
  deleteCategoryInDoc,
  deleteChecklistItemInDoc,
  deleteContainerInDoc,
  effectiveCategoryId,
  ensureCategoryKindIds,
  groupCategoriesByPreset,
  insertPolygonVertex,
  kindDisplayName,
  MIN_CONTAINER_SIZE,
  moveCategoryInDoc,
  moveChecklistItemInDoc,
  moveContainerInDoc,
  moveContainerToCategoryInDoc,
  nextContainerDefaultTitle,
  normalizeRectFromPoints,
  refillContainerInDoc,
  removePolygonVertex,
  resizeRectFromHandle,
  resolveKindConfig,
  shapeBounds,
  shapesEqual,
  suggestCategoryName,
  translateShape,
  uncategorizedContainerCount,
  updateChecklistItemInDoc,
  updateContainerShapeInDoc,
  validateCategoryName,
  validateCategoryPreset,
  validateContainerShape,
  validateContainerTitle,
} from './partitionLogic';

/* ------------------------------- 测试工厂 ------------------------------- */

let nextId = 1;

function builtin(id: string): KindConfig {
  const found = createBuiltinKinds().find((kind) => kind.id === id);
  if (!found) throw new Error(`missing builtin ${id}`);
  return found;
}

const CHARACTER = builtin('character');
const SCENE = builtin('scene');
const CUSTOM = createCustomKind('生物');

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
  presetId = 'outfit',
  kind: KindConfig = builtin('character'),
): Category {
  return createCategoryInDoc(doc, { kind, presetId, name });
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

/* ================================================================== */
/* P2c：品类、kindId、预设清单、strict/loose                          */
/* ================================================================== */

describe('P2c 品类配置与 kindId', () => {
  it('内置五类可解析；未知自定义在配置缺失时返回 null，不猜配置', () => {
    expect(resolveKindConfig(null, 'character')?.name).toBe('角色');
    expect(resolveKindConfig(null, 'scene')?.structure).toBe('loose');
    expect(resolveKindConfig(null, 'missing-kind')).toBeNull();
    expect(resolveKindConfig([CUSTOM], CUSTOM.id)?.name).toBe('生物');
    expect(kindDisplayName(null, 'scene')).toBe('场景');
  });

  it('新建类别落在预设 id 上，清单复制预设当时内容；空清单允许', () => {
    const scene = structuredClone(SCENE);
    const doc = makeDoc();
    const category = addCategory(doc, '正门·白天', 'sceneMain', scene);
    expect(category.kindId).toBe('sceneMain');
    expect(category.kind).toBe('outfit'); // 非角色品类的旧字段只是占位
    expect(category.checklist.map((item) => item.name)).toEqual(
      scene.categoryPresets[0].checklist,
    );
    expect(category.checklist.every((item) => !item.checked && item.note === '')).toBe(true);

    const custom = createCustomKind('生物');
    const customDoc = makeDoc();
    const empty = addCategory(customDoc, '生物拆解', 'main', custom);
    expect(empty.kindId).toBe('main');
    expect(empty.checklist).toEqual([]);
    expect(checklistProgress(empty.checklist)).toEqual({ checked: 0, total: 0, percent: 0 });
  });

  it('kindId 必须属于当前品类；跨品类/空预设被阻止', () => {
    const doc = makeDoc();
    expect(() => addCategory(doc, '动作', 'action', SCENE)).toThrow('不属于当前品类');
    expect(validateCategoryPreset(SCENE, 'main')).toMatchObject({ ok: false });
    expect(validateCategoryPreset(null, 'outfit')).toMatchObject({ ok: false });
  });

  it('预设清单快照：改预设不影响已建类别；后建类别复制新值', () => {
    const scene = structuredClone(SCENE);
    const doc = makeDoc();
    const first = addCategory(doc, '第一张', 'sceneMain', scene);
    scene.categoryPresets[0].checklist = ['只剩一项'];
    expect(first.checklist).toHaveLength(8);
    expect(first.checklist[0].name).toBe('构图与镜头');

    const second = addCategory(doc, '第二张', 'sceneMain', scene);
    expect(second.checklist.map((item) => item.name)).toEqual(['只剩一项']);
  });

  it('旧类别缺 kindId：按旧 kind 推断；scene 兜底第一个预设；只补字段不动清单', () => {
    const doc = makeDoc();
    addCategory(doc, '服装套', 'outfit', CHARACTER);
    addCategory(doc, '动作条目', 'action', CHARACTER);
    const sceneCategory = addCategory(doc, '场景拆解', 'sceneMain', SCENE);
    sceneCategory.kind = 'outfit';
    delete sceneCategory.kindId;

    for (const category of doc.categories) delete category.kindId;
    const beforeNames = doc.categories.map((category) => category.name);
    const beforeChecklists = doc.categories.map((category) =>
      category.checklist.map((item) => item.name),
    );

    expect(ensureCategoryKindIds(doc, CHARACTER)).toBe(true);
    expect(doc.categories[0].kindId).toBe('outfit');
    expect(doc.categories[1].kindId).toBe('action');
    expect(doc.categories[0].kind).toBe('outfit');
    expect(doc.categories[1].kind).toBe('action');
    expect(doc.categories.map((category) => category.name)).toEqual(beforeNames);
    expect(
      doc.categories.map((category) => category.checklist.map((item) => item.name)),
    ).toEqual(beforeChecklists);

    // scene 的旧 kind 占位 outfit 不在 scene 预设里 → 用第一个预设兜底。
    const sceneDoc = makeDoc([image('one', 0, 0)]);
    const legacyScene = addCategory(sceneDoc, '场景', 'sceneMain', SCENE);
    legacyScene.kind = 'outfit';
    delete legacyScene.kindId;
    ensureCategoryKindIds(sceneDoc, SCENE);
    expect(legacyScene.kindId).toBe('sceneMain');
    expect(legacyScene.kind).toBe('outfit');
  });

  it('类别类型显示名读预设名；配置缺失时回退旧 outfit/action 文案', () => {
    const doc = makeDoc();
    const category = addCategory(doc, '巫女服', 'outfit', CHARACTER);
    expect(categoryPresetName(CHARACTER, category)).toBe('服装套');
    category.kindId = 'action';
    category.kind = 'action';
    expect(categoryPresetName(CHARACTER, category)).toBe('动作条目');
    delete category.kindId;
    expect(categoryPresetName(null, category)).toBe('动作条目');
  });

  it('默认名避开同收藏品重名；名称查重兼容全半角/大小写', () => {
    const doc = makeDoc();
    addCategory(doc, '服装套', 'outfit', CHARACTER);
    expect(suggestCategoryName('服装套', doc.categories)).toBe('服装套 2');
    addCategory(doc, 'ABC', 'outfit', CHARACTER);
    expect(validateCategoryName(doc.categories, 'ａｂｃ')).toMatchObject({ ok: false });
    expect(validateCategoryName(doc.categories, '  ')).toMatchObject({ ok: false });
  });
});

describe('P2c strict / loose 删除规则', () => {
  it('strict 至少保留 1 个类别：删到最后一个时阻止并提示', () => {
    const doc = makeDoc();
    const first = addCategory(doc, '服装套', 'outfit', CHARACTER);
    const second = addCategory(doc, '动作条目', 'action', CHARACTER);
    expect(categoryDeleteBlockReason(doc, CHARACTER, first.id)).toBeNull();

    deleteCategoryInDoc(doc, first.id, 'keep-containers');
    expect(doc.categories).toHaveLength(1);
    const reason = categoryDeleteBlockReason(doc, CHARACTER, second.id);
    expect(reason).toContain('至少保留 1 个类别');

    // 纯函数本身不做拦截（命令层负责），但 UI 依据 reason 阻止。
    deleteCategoryInDoc(doc, second.id, 'keep-containers');
    expect(doc.categories).toHaveLength(0);
  });

  it('loose 可删到 0；structure 从配置读', () => {
    const doc = makeDoc();
    const category = addCategory(doc, '场景拆解', 'sceneMain', SCENE);
    expect(categoryDeleteBlockReason(doc, SCENE, category.id)).toBeNull();
    deleteCategoryInDoc(doc, category.id, 'keep-containers');
    expect(doc.categories).toHaveLength(0);
    expect(buildPartitionTree(doc, SCENE).categoryCount).toBe(0);
  });

  it('未知品类配置时不拦（交给主进程），不误伤自定义品类', () => {
    const doc = makeDoc();
    const category = addCategory(doc, '生物拆解', 'main', CUSTOM);
    expect(categoryDeleteBlockReason(doc, null, category.id)).toBeNull();
  });
});

describe('P2c 预设分组', () => {
  it('character 按预设顺序分组（空组保留）；container/无类别也稳定', () => {
    const doc = makeDoc();
    addCategory(doc, '服装乙', 'outfit', CHARACTER);
    addCategory(doc, '动作甲', 'action', CHARACTER);
    addCategory(doc, '服装甲', 'outfit', CHARACTER);

    const groups = groupCategoriesByPreset(doc, CHARACTER);
    expect(groups.map((group) => group.name)).toEqual(['服装套', '动作条目']);
    expect(groups[0].categories.map((category) => category.name)).toEqual(['服装乙', '服装甲']);
    expect(groups[1].categories.map((category) => category.name)).toEqual(['动作甲']);

    const tree = buildPartitionTree(makeDoc(), CHARACTER);
    expect(tree.groups.map((group) => group.name)).toEqual(['服装套', '动作条目']);
    expect(tree.groups.every((group) => group.nodes.length === 0)).toBe(true);
  });

  it('scene 单预设一组；自定义空配置按现有 kindId 兜底成组，不崩', () => {
    const sceneDoc = makeDoc();
    addCategory(sceneDoc, '场景拆解', 'sceneMain', SCENE);
    expect(groupCategoriesByPreset(sceneDoc, SCENE).map((group) => group.name)).toEqual([
      '场景拆解',
    ]);

    const legacyDoc = makeDoc();
    const old = addCategory(legacyDoc, '旧类别', 'outfit', CHARACTER);
    delete old.kindId;
    const groups = groupCategoriesByPreset(legacyDoc, null);
    expect(groups).toHaveLength(1);
    expect(groups[0].name).toBe('服装套');
    expect(groups[0].categories[0].name).toBe('旧类别');
  });

  it('类别分组内拖拽只重排同预设槽位；跨预设被阻止', () => {
    const doc = makeDoc();
    const outfitA = addCategory(doc, '服装甲', 'outfit', CHARACTER);
    const outfitB = addCategory(doc, '服装乙', 'outfit', CHARACTER);
    const action = addCategory(doc, '动作丙', 'action', CHARACTER);

    moveCategoryInDoc(doc, outfitB.id, outfitA.id, 'before');
    expect([outfitB.order, outfitA.order, action.order]).toEqual([1, 2, 3]);
    expect(() => moveCategoryInDoc(doc, outfitA.id, action.id, 'after')).toThrow(
      '类别不能跨预设拖动',
    );
  });
});

/* ------------------------------ P2 名称/容器 ----------------------------- */

describe('P2 名称查重、自动关联、补挂与删除容器', () => {
  it('同一收藏品下同名类别被阻止；同名容器按类别分组阻止', () => {
    const doc = makeDoc();
    addCategory(doc, '巫女服');
    expect(() => addCategory(doc, '  巫女服  ')).toThrow('同一收藏品下已有同名类别');
    expect(validateCategoryName(doc.categories, '巫女服')).toEqual({
      ok: false,
      error: '同一收藏品下已有同名类别',
    });

    const outfit = doc.categories[0];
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

  it('创建容器时中心点在内的元素自动关联（含边界），改形状不重算', () => {
    const doc = makeDoc([
      image('inside', 0, 0, 100, 100),
      image('outside', 500, 500, 100, 100),
      image('on-edge', 150, 0, 100, 100),
    ]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    expect(container.elementIds).toEqual(['inside', 'on-edge']);

    updateContainerShapeInDoc(doc, container.id, rect(600, 600, 100, 100));
    expect(container.elementIds).toEqual(['inside', 'on-edge']);

    doc.elements.push(image('new-inside', 620, 620, 40, 40));
    expect(refillContainerInDoc(doc, container.id)).toBe(1);
    expect(container.elementIds).toEqual(['inside', 'on-edge', 'new-inside']);

    container.elementIds = container.elementIds.filter((id) => id !== 'inside');
    updateContainerShapeInDoc(doc, container.id, rect(600, 600, 100, 100));
    expect(refillContainerInDoc(doc, container.id)).toBe(0);
    expect(container.elementIds).not.toContain('inside');
  });

  it('一个元素关联两个容器；删一个容器不增加未归档', () => {
    const doc = makeDoc([image('shared', 100, 0, 100, 100)]);
    const first = addContainer(doc, rect(0, 0, 200, 200));
    const second = addContainer(doc, rect(100, 0, 200, 200));
    expect(first.elementIds).toEqual(['shared']);
    expect(second.elementIds).toEqual(['shared']);
    expect(containersOfElement(doc, 'shared').map((container) => container.id)).toEqual([
      first.id,
      second.id,
    ]);
    expect(containerDeleteImpact(doc, first.id)).toEqual({ links: 1, newlyUnarchived: 0 });
    deleteContainerInDoc(doc, first.id);
    expect(unarchivedElements(doc)).toHaveLength(0);
  });

  it('删唯一容器：元素保留、未归档 +1', () => {
    const doc = makeDoc([image('one', 0, 0, 100, 100)]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    expect(unarchivedElements(doc)).toHaveLength(0);
    expect(containerDeleteImpact(doc, container.id)).toEqual({ links: 1, newlyUnarchived: 1 });
    deleteContainerInDoc(doc, container.id);
    expect(doc.containers).toHaveLength(0);
    expect(doc.elements.map((element) => element.id)).toEqual(['one']);
    expect(unarchivedElements(doc)).toHaveLength(1);
  });
});

/* ------------------------------ 清单进度 -------------------------------- */

describe('P2 清单勾选、增删改排序', () => {
  it('勾 7 项显示 7/10；加一项未勾变 7/11', () => {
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

  it('清单增删改名排序只动该类别；空名被阻止', () => {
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

  it('场景清单 8 项删到 2 项，进度按 x/2', () => {
    const doc = makeDoc();
    const category = addCategory(doc, '场景拆解', 'sceneMain', SCENE);
    expect(category.checklist).toHaveLength(8);
    while (category.checklist.length > 2) {
      deleteChecklistItemInDoc(doc, category.id, category.checklist[category.checklist.length - 1].id);
    }
    updateChecklistItemInDoc(doc, category.id, category.checklist[0].id, { checked: true });
    expect(checklistProgress(category.checklist)).toEqual({ checked: 1, total: 2, percent: 50 });
  });

  it('自定义空清单可手动添加第一项', () => {
    const doc = makeDoc();
    const category = addCategory(doc, '生物拆解', 'main', CUSTOM);
    expect(category.checklist).toHaveLength(0);
    addChecklistItemInDoc(doc, category.id, '自定义项');
    expect(checklistProgress(category.checklist)).toEqual({ checked: 0, total: 1, percent: 0 });
  });
});

/* ------------------------------ 顺序与容器组 ---------------------------- */

describe('P2 顺序与容器跨组移动', () => {
  it('类别全局章序按槽位重排；容器跨类别后两组重排', () => {
    const doc = makeDoc();
    const outfit = addCategory(doc, '巫女服');
    const action = addCategory(doc, '拔刀', 'action');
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

  it('容器拖到新组标题冲突时拒绝，文档不变；检查器改类别成功后重排', () => {
    const doc = makeDoc();
    const first = addCategory(doc, '巫女服');
    const second = addCategory(doc, '战斗服');
    const moving = addContainer(doc, rect(0, 0), first.id, '外层');
    const staying = addContainer(doc, rect(300, 0), first.id, '腰部');
    addContainer(doc, rect(600, 0), second.id, '上衣层');
    const before = structuredClone(doc);
    expect(() => moveContainerInDoc(doc, moving.id, second.id, null, 'end')).not.toThrow();
    expect(doc).not.toEqual(before);
    expect(moving.categoryId).toBe(second.id);
    expect(staying.order).toBe(1);

    const another = addContainer(doc, rect(900, 0), first.id, '配饰');
    addContainer(doc, rect(1200, 0), second.id, '配饰');
    const snapshot = structuredClone(doc);
    expect(() => moveContainerToCategoryInDoc(doc, another.id, second.id)).toThrow(
      '该类别下已有同名容器',
    );
    expect(doc).toEqual(snapshot);
  });
});

/* ------------------------------ 删除类别 -------------------------------- */

describe('P2 删类别二选一；元素不丢；快照可撤销', () => {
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
    const tree = buildPartitionTree(doc, CHARACTER);
    expect(tree.uncategorized.map((container) => container.title)).toEqual(['孤儿容器']);
    expect(effectiveCategoryId(doc, doc.containers[0])).toBeNull();
    expect(uncategorizedContainerCount(doc)).toBe(1);
  });
});

/* ------------------------------ 反查 / 未归档 ---------------------------- */

describe('反查与未归档口径', () => {
  it('一面图 / 一段文字同时挂两个容器，反查列出两个', () => {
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
    const tree = buildPartitionTree(doc, CHARACTER);
    expect(unarchivedElements(doc)).toHaveLength(0);
    expect(tree.uncategorized).toHaveLength(1);
    expect(tree.uncategorizedOnlyElementCount).toBe(1);
  });
});

/* ------------------------------ 形状编辑 -------------------------------- */

describe('容器形状与几何规则', () => {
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
    expect(insertPolygonVertex(points, 0, { x: 50, y: -10 })).toHaveLength(5);
    expect(insertPolygonVertex(points, 0, { x: 50, y: -10 })[1]).toEqual({ x: 50, y: -10 });
    expect(removePolygonVertex(points, 2)).toHaveLength(3);
    expect(removePolygonVertex(points.slice(0, 3), 0)).toHaveLength(3);
  });

  it('平移容器 / 改形状不触发关联重算；创建下限与编辑放宽', () => {
    const doc = makeDoc([image('one', 0, 0, 100, 100)]);
    const container = addContainer(doc, rect(0, 0, 200, 200));
    updateContainerShapeInDoc(doc, container.id, translateShape(container.shape, 50, 60));
    expect(container.elementIds).toEqual(['one']);
    expect(shapeBounds(container.shape)).toEqual({ x: 50, y: 60, width: 200, height: 200 });

    expect(validateContainerShape(rect(0, 0, 10, 10))).toMatchObject({ ok: false });
    expect(() => addContainer(doc, rect(0, 0, 5, 5))).toThrow('容器太小');
    expect(() => updateContainerShapeInDoc(doc, container.id, rect(0, 0, 8, 8))).not.toThrow();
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

/* --------------------- 100 容器 / 500 元素派生 -------------------------- */

describe('100 容器 + 500 元素的结构树与关联仍可用', () => {
  it('结构树构建与补挂在大数据下不崩、计数正确', () => {
    const elements = Array.from({ length: 500 }, (_, index) =>
      image(`e-${index}`, (index % 25) * 40, Math.floor(index / 25) * 40, 20, 20),
    );
    const doc = makeDoc(elements);
    const category = addCategory(doc, '压力测试');
    for (let index = 0; index < 100; index += 1) {
      addContainer(doc, rect((index % 10) * 200, Math.floor(index / 10) * 200, 180, 180), category.id);
    }
    const tree = buildPartitionTree(doc, CHARACTER);
    expect(tree.groups[0].nodes[0].containers).toHaveLength(100);
    expect(doc.containers).toHaveLength(100);
    expect(doc.containers[0].elementIds.length).toBeGreaterThan(0);

    doc.elements.push(image('late', 10, 10, 10, 10));
    expect(refillContainerInDoc(doc, doc.containers[0].id)).toBe(1);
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
