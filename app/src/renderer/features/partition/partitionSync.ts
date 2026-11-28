/**
 * 划分态的选择收敛（R14 / R15）：
 * - 撤销、删除或 URL 切换后，容器 / 类别选中若已不存在就清空并提示一次；
 * - 元素选中变化时切换检查器焦点（元素 > 容器 > 类别）；
 * - 容器被拖动改类别后，同步结构树高亮所在组。
 *
 * 只在划分态挂载的组件里调用；不改 P1 的元素选择逻辑。
 */

import { useEffect, useRef } from 'react';

import { useCharacterDoc } from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { toast } from '../../stores/uiStore';
import { containerParentOf, effectiveCategoryId, UNCATEGORIZED_KEY } from './partitionLogic';
import { partitionUiActions, usePartitionUiStore } from './partitionStore';

export function usePartitionSelectionSync(): void {
  const doc = useCharacterDoc();
  const containerIds = useSelectionStore((state) => state.containerIds);
  const elementIds = useSelectionStore((state) => state.elementIds);
  const selectedCategoryId = usePartitionUiStore((state) => state.selectedCategoryId);
  const childParentId = usePartitionUiStore((state) => state.childParentId);
  const previousElementIdsRef = useRef(elementIds);

  /* 容器被撤销 / 删除：清掉失效的容器选中。 */
  useEffect(() => {
    if (!doc) return;
    const existing = new Set(doc.containers.map((container) => container.id));
    const filtered = containerIds.filter((id) => existing.has(id));
    if (filtered.length === containerIds.length) return;
    selectionActions.setContainers(filtered);
    toast('选中的容器已不存在，选择已清空', 'warning');
    if (usePartitionUiStore.getState().focus === 'container') partitionUiActions.fallbackFocus();
  }, [doc, containerIds]);

  /* 类别被删除 / 撤销掉：清空类别选中。 */
  useEffect(() => {
    if (!doc || !selectedCategoryId) return;
    if (selectedCategoryId === UNCATEGORIZED_KEY) return;
    if (doc.categories.some((category) => category.id === selectedCategoryId)) return;
    partitionUiActions.clearTreeSelection();
    toast('选中的类别已不存在，选择已清空', 'warning');
    if (usePartitionUiStore.getState().focus === 'category') partitionUiActions.fallbackFocus();
  }, [doc, selectedCategoryId]);

  /* 元素选中（P1 在划分态只更新选择）：检查器切到元素；清空后回退。 */
  useEffect(() => {
    if (previousElementIdsRef.current === elementIds) return;
    previousElementIdsRef.current = elementIds;
    if (elementIds.length > 0) {
      partitionUiActions.setFocus('element');
    } else if (usePartitionUiStore.getState().focus === 'element') {
      partitionUiActions.fallbackFocus();
    }
  }, [elementIds]);

  /* 选中的容器被拖到别的类别后，树里的高亮组跟着变。 */
  useEffect(() => {
    if (!doc || usePartitionUiStore.getState().focus !== 'container') return;
    const primaryId = containerIds[containerIds.length - 1];
    if (!primaryId) return;
    const container = doc.containers.find((item) => item.id === primaryId);
    if (!container) return;
    const context = effectiveCategoryId(doc, container) ?? UNCATEGORIZED_KEY;
    if (selectedCategoryId !== context) partitionUiActions.setSelectedCategoryId(context);
  }, [doc, containerIds, selectedCategoryId]);

  /* 选中的是子容器：展开父容器，方便在树里看到。 */
  useEffect(() => {
    if (!doc) return;
    for (const id of containerIds) {
      const container = doc.containers.find((item) => item.id === id);
      if (!container) continue;
      const parent = containerParentOf(doc, container);
      if (parent) partitionUiActions.expandContainer(parent.id);
    }
  }, [containerIds, doc]);

  /* 父容器选择失效（被删 / 变成子容器）：取消子容器模式。 */
  useEffect(() => {
    if (!doc || !childParentId) return;
    const parent = doc.containers.find((container) => container.id === childParentId);
    if (!parent || (parent.parentId ?? null) !== null) {
      partitionUiActions.clearChildParent();
    }
  }, [childParentId, doc]);
}
