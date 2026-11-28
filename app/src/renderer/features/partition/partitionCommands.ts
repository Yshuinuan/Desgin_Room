/**
 * 划分与清单命令层（P2）：所有数据修改只从这里走 `characterActions.commit`。
 *
 * - 一次拖动 / 一次绘制 / 一次勾选 = 一次 commit（撤销粒度与保存节流交给 P0）；
 * - 参数 / 名称校验失败不写数据，只给可读提示（R15）；
 * - 删除容器 / 类别先确认并显示影响数量（R11）。
 */

import type { CanvasDoc, Container, ContainerShape, KindConfig, Point } from '../../../shared/types';
import { characterActions, useCharacterStore } from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { confirm, toast } from '../../stores/uiStore';
import {
  addChecklistItemInDoc,
  associateElementsInDoc,
  categoryDeleteBlockReason,
  categoryDeleteImpact,
  containerDeleteImpact,
  containerSubtreeIds,
  createCategoryInDoc,
  createContainerInDoc,
  deleteCategoryInDoc,
  deleteChecklistItemInDoc,
  deleteContainerInDoc,
  effectiveCategoryId,
  ensureCategoryKindIds,
  moveCategoryInDoc,
  moveChecklistItemInDoc,
  moveContainerInDoc,
  moveContainerToCategoryInDoc,
  refillContainerInDoc,
  removeAssociationInDoc,
  resolveKindConfig,
  setContainerParentInDoc,
  setElementAssociationInDoc,
  updateCategoryInDoc,
  updateChecklistItemInDoc,
  updateContainerInDoc,
  updateContainerShapeInDoc,
  validateCategoryName,
  validateCategoryPreset,
  validateContainerTitle,
  UNCATEGORIZED_KEY,
  type CategoryPatch,
  type ContainerPatch,
  type DropPosition,
} from './partitionLogic';
import { partitionUiActions, usePartitionUiStore } from './partitionStore';

function currentDoc(): CanvasDoc | null {
  const state = useCharacterStore.getState();
  if (state.status !== 'ready' || !state.doc) return null;
  return state.doc;
}

/** 当前收藏品的品类配置；未加载完时内置品类可同步兜底，自定义品类返回 null。 */
function currentKindConfig(): KindConfig | null {
  const meta = useCharacterStore.getState().meta;
  return resolveKindConfig(usePartitionUiStore.getState().kinds, meta?.kindId);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 执行一次可撤销修改；mutator 抛错时 store 不会被改，提示后返回错误。 */
function commitDoc(mutator: (draft: CanvasDoc) => void, fallbackMessage = '操作失败'): string | null {
  if (!currentDoc()) return '角色尚未加载完成';
  const kind = currentKindConfig();
  try {
    characterActions.commit((draft) => {
      // R5：任何保存前都把旧类别的 kindId 补齐（只补字段，不动名称/清单/顺序）。
      ensureCategoryKindIds(draft, kind);
      mutator(draft);
    });
    return null;
  } catch (error) {
    const message = messageOf(error) || fallbackMessage;
    toast(message, 'error');
    return message;
  }
}

function primaryContainerId(): string | null {
  const ids = useSelectionStore.getState().containerIds;
  return ids.length > 0 ? ids[ids.length - 1] : null;
}

function groupContext(categoryId: string | null): string {
  return categoryId ?? UNCATEGORIZED_KEY;
}

/* ------------------------------------------------------------------ */
/* 类别                                                                */
/* ------------------------------------------------------------------ */

export interface CreateCategoryResult {
  ok: boolean;
  error?: string;
  id?: string;
}

/** 重命名结果只暴露成功/错误，具体名称类型由逻辑层保证。 */
export type RenameResult = { ok: true } | { ok: false; error: string };

/** 新建类别：刷新品类预设 → 校验 kindId/名称 → 复制预设清单 → 追加章序 → 选中。 */
export async function createCategory(input: {
  presetId: string;
  name: string;
  typeLabel?: string | null;
}): Promise<CreateCategoryResult> {
  const doc = currentDoc();
  if (!doc) return { ok: false, error: '角色尚未加载完成' };
  const validation = validateCategoryName(doc.categories, input.name);
  if (!validation.ok) return { ok: false, error: validation.error };

  // 「复制当时预设」：设置页可能刚改过清单，创建前强制读一次最新品类配置。
  await partitionUiActions.loadKinds(true);
  const kind = currentKindConfig();
  if (!kind) return { ok: false, error: '品类配置尚未加载，请稍后再试' };
  const presetValidation = validateCategoryPreset(kind, input.presetId);
  if (!presetValidation.ok) return { ok: false, error: presetValidation.error };

  let createdId: string | null = null;
  const error = commitDoc((draft) => {
    const category = createCategoryInDoc(draft, {
      kind,
      presetId: input.presetId,
      name: validation.name,
      typeLabel: input.typeLabel ?? null,
    });
    createdId = category.id;
  });
  if (error) return { ok: false, error };
  if (!createdId) return { ok: false, error: '创建类别失败' };

  partitionUiActions.selectCategory(createdId);
  partitionUiActions.expandCategory(createdId);
  toast(
    `已创建「${presetValidation.preset.name}」类别「${validation.name}」（清单 ${presetValidation.preset.checklist.length} 项）`,
    'success',
  );
  return { ok: true, id: createdId };
}

export function renameCategory(categoryId: string, rawName: string): RenameResult {
  const doc = currentDoc();
  if (!doc) return { ok: false, error: '角色尚未加载完成' };
  const validation = validateCategoryName(doc.categories, rawName, categoryId);
  if (!validation.ok) return validation;
  const error = commitDoc((draft) => {
    updateCategoryInDoc(draft, categoryId, { name: validation.name });
  });
  if (error) return { ok: false, error };
  return validation;
}

export function updateCategory(categoryId: string, patch: CategoryPatch): boolean {
  return commitDoc((draft) => updateCategoryInDoc(draft, categoryId, patch)) === null;
}

export function toggleCategoryDisabled(categoryId: string): void {
  const doc = currentDoc();
  const category = doc?.categories.find((item) => item.id === categoryId);
  if (!category) return;
  const next = !category.disabled;
  const error = commitDoc((draft) => {
    updateCategoryInDoc(draft, categoryId, { disabled: next });
  });
  if (error === null) {
    toast(next ? `已停用「${category.name}」` : `已启用「${category.name}」`, 'info');
  }
}

export function deleteCategory(categoryId: string, mode: 'keep-containers' | 'delete-containers'): boolean {
  const doc = currentDoc();
  const category = doc?.categories.find((item) => item.id === categoryId);
  if (!doc || !category) return false;
  // R3：strict 至少保留 1 个类别；loose 可删到 0。读取品类配置，不写死 kindId。
  // 内置品类在配置未加载时可同步兜底；未知自定义品类拿不到 structure 时先不删，避免误删 strict 的最后一个。
  const kind = currentKindConfig();
  if (!kind) {
    toast('品类配置尚未加载，暂时不能删除类别，请稍后再试', 'warning');
    return false;
  }
  const blockReason = categoryDeleteBlockReason(doc, kind, categoryId);
  if (blockReason) {
    toast(blockReason, 'warning');
    return false;
  }
  const error = commitDoc((draft) => deleteCategoryInDoc(draft, categoryId, mode));
  if (error) return false;
  if (usePartitionUiStore.getState().selectedCategoryId === categoryId) {
    partitionUiActions.clearTreeSelection();
  }
  if (usePartitionUiStore.getState().focus === 'category') partitionUiActions.fallbackFocus();
  toast(
    mode === 'delete-containers'
      ? `已删除类别「${category.name}」及其容器（元素未删除）`
      : `已删除类别「${category.name}」，容器已转入未分类`,
    'success',
  );
  return true;
}

export async function moveCategory(
  categoryId: string,
  targetCategoryId: string | null,
  position: DropPosition,
): Promise<boolean> {
  const error = commitDoc((draft) => moveCategoryInDoc(draft, categoryId, targetCategoryId, position));
  if (error) return false;
  const saved = await characterActions.forceSave();
  if (!saved) {
    characterActions.undo();
    toast('排序保存失败，已回滚；请在状态条重试保存', 'error');
    return false;
  }
  return true;
}

/* ------------------------------------------------------------------ */
/* 容器                                                                */
/* ------------------------------------------------------------------ */

export interface CreateContainerResult {
  ok: boolean;
  error?: string;
  id?: string;
}

/** 按当前选中类别创建容器（未选类别则归未分类）；可选「父容器」建子，创建时自动关联一次。 */
export function createContainer(shape: ContainerShape): CreateContainerResult {
  const doc = currentDoc();
  if (!doc) return { ok: false, error: '角色尚未加载完成' };
  const state = usePartitionUiStore.getState();
  const selected = state.selectedCategoryId;
  const categoryId =
    selected && selected !== UNCATEGORIZED_KEY && doc.categories.some((item) => item.id === selected)
      ? selected
      : null;
  const parentId = state.childParentId;
  let parent: Container | null = null;
  if (parentId) {
    const candidate = doc.containers.find((container) => container.id === parentId);
    if (!candidate) {
      partitionUiActions.clearChildParent();
      return { ok: false, error: '父容器已不存在，已取消子容器模式' };
    }
    if (candidate.parentId !== undefined && candidate.parentId !== null) {
      return { ok: false, error: '最多两层：父容器本身不能再有父容器' };
    }
    if ((candidate.categoryId ?? null) !== categoryId) {
      partitionUiActions.clearChildParent();
      return { ok: false, error: '父容器不在当前类别，已取消子容器模式，请重新选择父容器' };
    }
    parent = candidate;
  }

  let createdId: string | null = null;
  const error = commitDoc((draft) => {
    const container = createContainerInDoc(draft, {
      shape,
      categoryId,
      parentId: parent?.id ?? null,
    });
    createdId = container.id;
  });
  if (error) return { ok: false, error };
  if (!createdId) return { ok: false, error: '创建容器失败' };

  partitionUiActions.selectContainer(createdId, groupContext(categoryId));
  partitionUiActions.setTool('select');
  if (parent) partitionUiActions.expandContainer(parent.id);
  toast(
    parent
      ? `已在「${parent.title}」下创建子容器，落在子容器内的元素已自动关联`
      : '已创建容器，落在容器内的元素已自动关联',
    'success',
  );
  return { ok: true, id: createdId };
}

export function updateContainerShape(containerId: string, shape: ContainerShape): boolean {
  return commitDoc((draft) => updateContainerShapeInDoc(draft, containerId, shape)) === null;
}

export function updateContainer(containerId: string, patch: ContainerPatch): boolean {
  return commitDoc((draft) => updateContainerInDoc(draft, containerId, patch)) === null;
}

export function deleteContainer(containerId: string): Promise<boolean> {
  return (async () => {
    const doc = currentDoc();
    const container = doc?.containers.find((item) => item.id === containerId);
    if (!doc || !container) return false;
    const impact = containerDeleteImpact(doc, containerId);
    const subtree = new Set(containerSubtreeIds(doc, containerId));
    const childText = impact.children > 0 ? `及其 ${impact.children} 个子容器` : '';
    const unarchivedText =
      impact.newlyUnarchived > 0
        ? `；其中 ${impact.newlyUnarchived} 个元素会变成未归档`
        : '';
    const accepted = await confirm({
      title: impact.children > 0 ? '删除父容器及其子容器？' : '删除容器？',
      message: `「${container.title}」${childText}将从报告与画布移除，${impact.links} 条关联会解除，${impact.elements} 个元素保留${unarchivedText}。`,
      confirmLabel: '删除容器',
      danger: true,
    });
    if (!accepted) return false;
    const error = commitDoc((draft) => deleteContainerInDoc(draft, containerId));
    if (error) return false;
    const selected = useSelectionStore.getState().containerIds;
    const remaining = selected.filter((id) => !subtree.has(id));
    if (remaining.length !== selected.length) selectionActions.setContainers(remaining);
    if (usePartitionUiStore.getState().childParentId === containerId) {
      partitionUiActions.clearChildParent();
    }
    if (usePartitionUiStore.getState().focus === 'container') partitionUiActions.fallbackFocus();
    toast(
      impact.children > 0
        ? `已删除「${container.title}」及其 ${impact.children} 个子容器，元素未删除`
        : `已删除容器「${container.title}」，元素未删除`,
      'success',
    );
    return true;
  })();
}

/** 检查器改父：null = 提为顶层；树拖拽之外的另一种入口。 */
export function setContainerParent(containerId: string, parentId: string | null): boolean {
  return commitDoc((draft) => setContainerParentInDoc(draft, containerId, parentId)) === null;
}

export function moveContainerToCategory(containerId: string, categoryId: string | null): boolean {
  const doc = currentDoc();
  const container = doc?.containers.find((item) => item.id === containerId);
  if (!doc || !container) return false;
  const target = categoryId && doc.categories.some((item) => item.id === categoryId) ? categoryId : null;
  if ((effectiveCategoryId(doc, container) ?? null) === target) return true;
  const error = commitDoc((draft) => {
    moveContainerToCategoryInDoc(draft, containerId, target);
  });
  if (error) return false;
  if (useSelectionStore.getState().containerIds.includes(containerId)) {
    partitionUiActions.setSelectedCategoryId(groupContext(target));
  }
  return true;
}

export async function moveContainer(
  containerId: string,
  targetCategoryId: string | null,
  targetContainerId: string | null,
  position: DropPosition,
): Promise<boolean> {
  const error = commitDoc((draft) =>
    moveContainerInDoc(draft, containerId, targetCategoryId, targetContainerId, position),
  );
  if (error) return false;
  if (position === 'inside' && targetContainerId) {
    partitionUiActions.expandContainer(targetContainerId);
  }
  if (position === 'inside' && usePartitionUiStore.getState().childParentId === containerId) {
    partitionUiActions.clearChildParent();
  }
  const saved = await characterActions.forceSave();
  if (!saved) {
    characterActions.undo();
    toast('排序保存失败，已回滚；请在状态条重试保存', 'error');
    return false;
  }
  return true;
}

export function renameContainer(containerId: string, rawTitle: string): RenameResult {
  const doc = currentDoc();
  if (!doc) return { ok: false, error: '角色尚未加载完成' };
  const container = doc.containers.find((item) => item.id === containerId);
  if (!container) return { ok: false, error: '容器不存在' };
  const categoryId = effectiveCategoryId(doc, container);
  const validation = validateContainerTitle(doc, categoryId, rawTitle, containerId);
  if (!validation.ok) return validation;
  const error = commitDoc((draft) => {
    updateContainerInDoc(draft, containerId, { title: validation.title });
  });
  if (error) return { ok: false, error };
  return validation;
}

/* ------------------------------------------------------------------ */
/* 关联                                                                */
/* ------------------------------------------------------------------ */

export function associateSelectionToCurrentContainer(): void {
  const containerId = primaryContainerId();
  if (!containerId) {
    toast('先选中一个容器，再关联元素', 'info');
    return;
  }
  const elementIds = useSelectionStore.getState().elementIds;
  if (elementIds.length === 0) {
    toast('先在画布上选中要关联的元素', 'info');
    return;
  }
  let added = 0;
  const error = commitDoc((draft) => {
    added = associateElementsInDoc(draft, containerId, elementIds);
  });
  if (error) return;
  toast(added > 0 ? `已关联 ${added} 个元素` : '选中的元素都已在当前容器里', added > 0 ? 'success' : 'info');
}

export function refillCurrentContainer(): void {
  const containerId = primaryContainerId();
  if (!containerId) {
    toast('先选中一个容器，再补挂元素', 'info');
    return;
  }
  let added = 0;
  const error = commitDoc((draft) => {
    added = refillContainerInDoc(draft, containerId);
  });
  if (error) return;
  toast(
    added > 0 ? `补挂 ${added} 个元素（只增加，不删除已有）` : '容器内没有可补挂的新元素',
    added > 0 ? 'success' : 'info',
  );
}

export function toggleElementAssociation(
  elementId: string,
  containerId: string,
  associated: boolean,
): boolean {
  return (
    commitDoc((draft) => setElementAssociationInDoc(draft, elementId, containerId, associated)) ===
    null
  );
}

export function removeElementFromContainer(containerId: string, elementId: string): void {
  const error = commitDoc((draft) => removeAssociationInDoc(draft, containerId, elementId));
  if (error === null) toast('已移出该元素（元素仍在画布上）', 'info');
}

export function associateElementsToCurrentContainer(elementIds: readonly string[]): boolean {
  const containerId = primaryContainerId();
  if (!containerId || elementIds.length === 0) return false;
  let added = 0;
  const error = commitDoc((draft) => {
    added = associateElementsInDoc(draft, containerId, elementIds);
  });
  if (error === null && added > 0) toast(`已关联 ${added} 个元素`, 'success');
  return error === null;
}

/* ------------------------------------------------------------------ */
/* 清单                                                                */
/* ------------------------------------------------------------------ */

export function addChecklistItem(categoryId: string, name: string): boolean {
  return commitDoc((draft) => addChecklistItemInDoc(draft, categoryId, name)) === null;
}

export function updateChecklistItem(
  categoryId: string,
  itemId: string,
  patch: { name?: string; checked?: boolean; note?: string },
): boolean {
  return commitDoc((draft) => updateChecklistItemInDoc(draft, categoryId, itemId, patch)) === null;
}

export function toggleChecklistItem(categoryId: string, itemId: string, checked: boolean): void {
  updateChecklistItem(categoryId, itemId, { checked });
}

export function deleteChecklistItem(categoryId: string, itemId: string): void {
  commitDoc((draft) => deleteChecklistItemInDoc(draft, categoryId, itemId));
}

export function moveChecklistItem(
  categoryId: string,
  itemId: string,
  targetItemId: string | null,
  position: DropPosition,
): boolean {
  return (
    commitDoc((draft) => moveChecklistItemInDoc(draft, categoryId, itemId, targetItemId, position)) ===
    null
  );
}

/* ------------------------------------------------------------------ */
/* 删除类别的提示数据                                                  */
/* ------------------------------------------------------------------ */

export function categoryImpact(categoryId: string): ReturnType<typeof categoryDeleteImpact> | null {
  const doc = currentDoc();
  if (!doc) return null;
  if (!doc.categories.some((category) => category.id === categoryId)) return null;
  return categoryDeleteImpact(doc, categoryId);
}

/** 删除类别弹层的确认入口（弹层选好模式后调用）。 */
export function confirmDeleteCategory(categoryId: string, mode: 'keep-containers' | 'delete-containers'): boolean {
  const deleted = deleteCategory(categoryId, mode);
  if (deleted) partitionUiActions.closeDeleteCategory();
  return deleted;
}

/** 供覆盖层把画布点转成整数坐标。 */
export function pointToShapePoint(point: Point): Point {
  return { x: Math.round(point.x), y: Math.round(point.y) };
}
