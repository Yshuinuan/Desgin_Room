/**
 * 章 / 节排序的纯函数（任务书 R10、AC1、AC9）：只算「新顺序」，不碰 store。
 *
 * 与 P2 结构树写同一批字段：类别写 `category.order`，容器写 `container.order`。
 * - 章序只在启用类别之间移动；停用类别保持原来的相对位置，不参与拖拽。
 * - 节序只在同一类别内移动，不修改 `container.categoryId`（跨类别移动只走 P2 结构树）。
 */

import { containersOfCategory, parentIdOf, sortCategories } from '../../../shared/domain';
import type { Category, Container } from '../../../shared/types';

export type DropPosition = 'before' | 'after';

/** 把 movingId 插到 targetId 前 / 后；目标不存在、原地不动或顺序不变返回 null。 */
export function moveId(
  ids: readonly string[],
  movingId: string,
  targetId: string,
  position: DropPosition,
): string[] | null {
  if (movingId === targetId) return null;
  const fromIndex = ids.indexOf(movingId);
  const toIndex = ids.indexOf(targetId);
  if (fromIndex < 0 || toIndex < 0) return null;

  const next = ids.slice();
  next.splice(fromIndex, 1);
  const targetIndex = next.indexOf(targetId);
  next.splice(position === 'after' ? targetIndex + 1 : targetIndex, 0, movingId);
  return areIdsEqual(next, ids) ? null : next;
}

/** 全量类别顺序（含停用）：启用类别重排后填回原来的启用槽位，停用类别位置不动。 */
export function planCategoryOrder(
  categories: readonly Category[],
  movingId: string,
  targetId: string,
  position: DropPosition,
): string[] | null {
  const ordered = sortCategories(categories);
  const activeSlots: number[] = [];
  const activeIds: string[] = [];
  ordered.forEach((category, index) => {
    if (category.disabled) return;
    activeSlots.push(index);
    activeIds.push(category.id);
  });

  const nextActiveIds = moveId(activeIds, movingId, targetId, position);
  if (!nextActiveIds) return null;

  const nextIds = ordered.map((category) => category.id);
  activeSlots.forEach((slot, index) => {
    nextIds[slot] = nextActiveIds[index];
  });
  return areIdsEqual(nextIds, ordered.map((category) => category.id)) ? null : nextIds;
}

/**
 * 同一类别内顶层容器的顺序（按当前 order / 标题排序后重排）。
 * 子容器排序只在 P2d 结构树里做，报告页不拖拽、也不改子容器 order（P5c R6、07 §5.2）。
 */
export function planContainerOrder(
  containers: readonly Container[],
  categoryId: string,
  movingId: string,
  targetId: string,
  position: DropPosition,
): string[] | null {
  const visible = containersOfCategory(containers, categoryId).filter(
    (container) => parentIdOf(container) === null,
  );
  const moved = moveId(
    visible.map((container) => container.id),
    movingId,
    targetId,
    position,
  );
  if (!moved) return null;
  return moved;
}

/** 按新顺序写回 1..N 的 order；不在 orderedIds 里的对象不动（调用方保证全量）。 */
export function applyOrdersById<T extends { id: string; order: number }>(
  items: readonly T[],
  orderedIds: readonly string[],
): void {
  const orderById = new Map<string, number>();
  orderedIds.forEach((id, index) => orderById.set(id, index + 1));
  for (const item of items) {
    const order = orderById.get(item.id);
    if (order !== undefined) item.order = order;
  }
}

function areIdsEqual(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
