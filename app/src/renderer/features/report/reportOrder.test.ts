import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { sortCategories, sortContainers } from '../../../shared/domain';
import type { CharacterMeta, CanvasDoc } from '../../../shared/types';
import {
  createMockQws,
  installMockQws,
  uninstallMockQws,
} from '../../../test-utils/mockQws';
import {
  characterActions,
  resetCharacterStoreForTests,
  useCharacterStore,
} from '../../stores';
import { commitChapterReorder, commitSectionReorder } from './reportActions';
import { applyOrdersById, moveId, planCategoryOrder, planContainerOrder } from './reportOrder';
import { makeDoc, makeMeta, makeNestedDoc } from './reportTestFixtures';

function sortedCategoryIds(doc: CanvasDoc): string[] {
  return sortCategories(doc.categories).map((category) => category.id);
}

function sortedContainerIds(doc: CanvasDoc, categoryId: string): string[] {
  return sortContainers(
    doc.containers.filter((container) => container.categoryId === categoryId),
  ).map((container) => container.id);
}

function sortedTopLevelIds(doc: CanvasDoc, categoryId: string): string[] {
  return sortContainers(
    doc.containers.filter(
      (container) => container.categoryId === categoryId && (container.parentId ?? null) === null,
    ),
  ).map((container) => container.id);
}

function readyDoc(): CanvasDoc {
  return makeDoc();
}

function seedStore(doc: CanvasDoc = readyDoc(), meta: CharacterMeta = makeMeta()): void {
  useCharacterStore.setState({
    characterId: meta.id,
    meta,
    doc,
    status: 'ready',
    loadError: null,
    loadErrorPath: null,
    saveState: 'saved',
    saveError: null,
    past: [],
    future: [],
    revision: 0,
    lastSavedAt: null,
  });
}

beforeEach(() => {
  installMockQws(createMockQws());
  resetCharacterStoreForTests();
});

afterEach(() => {
  resetCharacterStoreForTests();
  uninstallMockQws();
});

describe('moveId', () => {
  it('拖到目标前 / 后；原地、目标不存在、顺序不变返回 null', () => {
    const ids = ['a', 'b', 'c', 'd'];
    expect(moveId(ids, 'd', 'a', 'before')).toEqual(['d', 'a', 'b', 'c']);
    expect(moveId(ids, 'a', 'c', 'after')).toEqual(['b', 'c', 'a', 'd']);
    expect(moveId(ids, 'b', 'c', 'before')).toBeNull();
    expect(moveId(ids, 'b', 'a', 'after')).toBeNull();
    expect(moveId(ids, 'b', 'b', 'before')).toBeNull();
    expect(moveId(ids, 'b', 'nope', 'before')).toBeNull();
  });
});

describe('planCategoryOrder', () => {
  it('只在启用类别之间排序，停用类别保持原槽位', () => {
    const doc = readyDoc();
    expect(sortedCategoryIds(doc)).toEqual(['cat-a', 'cat-disabled', 'cat-b', 'cat-empty']);

    const movedToFront = planCategoryOrder(doc.categories, 'cat-empty', 'cat-a', 'before');
    expect(movedToFront).toEqual(['cat-empty', 'cat-disabled', 'cat-a', 'cat-b']);

    const movedToEnd = planCategoryOrder(doc.categories, 'cat-b', 'cat-empty', 'after');
    expect(movedToEnd).toEqual(['cat-a', 'cat-disabled', 'cat-empty', 'cat-b']);
  });

  it('拖到停用类别 / 原地 / 不存在返回 null', () => {
    const doc = readyDoc();
    expect(planCategoryOrder(doc.categories, 'cat-b', 'cat-disabled', 'before')).toBeNull();
    expect(planCategoryOrder(doc.categories, 'cat-a', 'cat-a', 'after')).toBeNull();
    expect(planCategoryOrder(doc.categories, 'cat-b', 'cat-missing', 'before')).toBeNull();
  });

  it('报告页允许跨 kind 拖章：直接调整全局章序，不强制服装在前', () => {
    const doc = readyDoc();
    // fixture: cat-a(outfit) / cat-b(action) / cat-empty(action)
    const next = planCategoryOrder(doc.categories, 'cat-b', 'cat-a', 'before');
    expect(next).not.toBeNull();
    expect(next).toEqual(['cat-b', 'cat-disabled', 'cat-a', 'cat-empty']);
  });
});

describe('planContainerOrder', () => {
  it('同一类别内按 order 排序后移动，不跨类别', () => {
    const doc = readyDoc();
    expect(sortedContainerIds(doc, 'cat-a')).toEqual(['con-a1', 'con-a2']);
    expect(planContainerOrder(doc.containers, 'cat-a', 'con-a2', 'con-a1', 'before')).toEqual([
      'con-a2',
      'con-a1',
    ]);
    expect(planContainerOrder(doc.containers, 'cat-a', 'con-b1', 'con-a1', 'before')).toBeNull();
    expect(planContainerOrder(doc.containers, 'cat-a', 'con-a2', 'con-a1', 'after')).toBeNull();
  });

  it('applyOrdersById 按新顺序写回 1..N', () => {
    const items = [
      { id: 'a', order: 2 },
      { id: 'b', order: 1 },
    ];
    applyOrdersById(items, ['b', 'a']);
    expect(items).toEqual([
      { id: 'a', order: 2 },
      { id: 'b', order: 1 },
    ]);
    applyOrdersById(items, ['a', 'b']);
    expect(items[0].order).toBe(1);
    expect(items[1].order).toBe(2);
  });

  it('只重排顶层容器：子容器不参与，也不修改子容器 order', () => {
    const doc = makeNestedDoc();
    expect(
      planContainerOrder(doc.containers, 'cat-top', 'sibling-top', 'parent-top', 'before'),
    ).toEqual(['sibling-top', 'parent-top', 'group-top']);
    expect(
      planContainerOrder(doc.containers, 'cat-top', 'child-1', 'parent-top', 'before'),
    ).toBeNull();
    expect(
      planContainerOrder(doc.containers, 'cat-top', 'sibling-top', 'child-1', 'before'),
    ).toBeNull();
  });
});

describe('报告页排序写回 store（AC1 / AC9）', () => {
  it('拖章：写回 category.order，进撤销栈，撤销可还原', () => {
    seedStore();
    const changed = commitChapterReorder('cat-empty', 'cat-a', 'before');
    expect(changed).toBe(true);

    const after = useCharacterStore.getState().doc;
    expect(after).not.toBeNull();
    expect(sortedCategoryIds(after!)).toEqual([
      'cat-empty',
      'cat-disabled',
      'cat-a',
      'cat-b',
    ]);
    expect(useCharacterStore.getState().past).toHaveLength(1);

    characterActions.undo();
    expect(sortedCategoryIds(useCharacterStore.getState().doc!)).toEqual([
      'cat-a',
      'cat-disabled',
      'cat-b',
      'cat-empty',
    ]);
  });

  it('拖节：写回 container.order，进撤销栈，撤销可还原', () => {
    seedStore();
    const changed = commitSectionReorder('cat-a', 'con-a2', 'con-a1', 'before');
    expect(changed).toBe(true);

    const after = useCharacterStore.getState().doc;
    expect(after).not.toBeNull();
    expect(sortedContainerIds(after!, 'cat-a')).toEqual(['con-a2', 'con-a1']);
    expect(useCharacterStore.getState().past).toHaveLength(1);

    characterActions.undo();
    expect(sortedContainerIds(useCharacterStore.getState().doc!, 'cat-a')).toEqual([
      'con-a1',
      'con-a2',
    ]);
  });

  it('嵌套场景拖顶层节：只改顶层 order，子容器 order 原样、撤销可还原', () => {
    seedStore(makeNestedDoc());
    const childOrderBefore = useCharacterStore
      .getState()
      .doc!.containers.filter((container) => container.parentId === 'parent-top')
      .map((container) => [container.id, container.order]);

    expect(commitSectionReorder('cat-top', 'sibling-top', 'parent-top', 'before')).toBe(true);
    const after = useCharacterStore.getState().doc!;
    expect(sortedTopLevelIds(after, 'cat-top')).toEqual([
      'sibling-top',
      'parent-top',
      'group-top',
    ]);
    expect(
      after.containers
        .filter((container) => container.parentId === 'parent-top')
        .map((container) => [container.id, container.order]),
    ).toEqual(childOrderBefore);

    characterActions.undo();
    expect(sortedTopLevelIds(useCharacterStore.getState().doc!, 'cat-top')).toEqual([
      'parent-top',
      'group-top',
      'sibling-top',
    ]);
  });

  it('原地 / 跨类别的拖拽不产生修改，也不进撤销栈', () => {
    seedStore();
    expect(commitChapterReorder('cat-a', 'cat-a', 'after')).toBe(false);
    expect(commitSectionReorder('cat-a', 'con-b1', 'con-a1', 'before')).toBe(false);
    expect(useCharacterStore.getState().past).toHaveLength(0);
    expect(sortedCategoryIds(useCharacterStore.getState().doc!)).toEqual([
      'cat-a',
      'cat-disabled',
      'cat-b',
      'cat-empty',
    ]);
  });
});
