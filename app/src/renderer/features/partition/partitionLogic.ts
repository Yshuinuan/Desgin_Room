/**
 * 划分与清单的纯规则层（P2）。
 *
 * 这里只做「在 CanvasDoc 草稿上改数据 / 算派生值」的纯函数，不依赖 React、不碰 store：
 * - 所有写函数都返回被改的对象或数量，由 `partitionCommands` 包进一次 `characterActions.commit`；
 * - 校验失败抛 `Error`（命令层捕获后提示），不产生半截修改；
 * - 关联、顺序、清单重排的规则与 01 §6/§7 对齐，单测直接覆盖。
 */

import { CATEGORY_KIND_LABELS, CONTAINER_COLOR_COUNT } from '../../../shared/constants';
import {
  checklistProgress,
  elementCenter,
  elementsCenterInside,
  normalizeColorIndex,
  plainNamesEqual,
  pointInContainer,
  sortCategories,
  sortContainers,
} from '../../../shared/domain';
import { createId } from '../../../shared/ids';
import {
  categoryKindId,
  createBuiltinKinds,
  defaultKindName,
  legacyCategoryKind,
} from '../../../shared/kinds';
import type {
  Bounds,
  CanvasDoc,
  Category,
  CategoryPreset,
  ChecklistItem,
  ChecklistProgress,
  Container,
  ContainerShape,
  KindConfig,
  KindStructure,
  Point,
  RectShape,
} from '../../../shared/types';

/** 新建容器时允许的最小边长（画布单位，01 §6.3 / 任务书 R3）。 */
export const MIN_CONTAINER_SIZE = 16;
/** 多边形最少顶点数。 */
export const MIN_POLYGON_POINTS = 3;
/** 「未分类」在树 / 检查器里的本地哨兵值；永远不会写进 categoryId。 */
export const UNCATEGORIZED_KEY = '__uncategorized__';

/* ------------------------------------------------------------------ */
/* 类型                                                                */
/* ------------------------------------------------------------------ */

export interface CategoryTreeNode {
  category: Category;
  containers: Container[];
  progress: ChecklistProgress;
}

/** 树里的预设类别分组；character 两组，其他品类通常一组。 */
export interface CategoryPresetGroup {
  kindId: string;
  name: string;
  preset: CategoryPreset | null;
  categories: Category[];
}

export interface CategoryGroupNode extends CategoryPresetGroup {
  nodes: CategoryTreeNode[];
}

export interface PartitionTreeModel {
  kindId: string | null;
  kindName: string | null;
  structure: KindStructure | null;
  /** 按品类预设顺序分组；空预设组也保留，未知 kindId 追加在最后。 */
  groups: CategoryGroupNode[];
  categoryCount: number;
  /** 未绑类别（含孤儿 categoryId）的容器，按组内顺序。 */
  uncategorized: Container[];
  /** 只被「未归类容器」关联、没有被任何归类容器关联的元素数（A 口径下不算未归档）。 */
  uncategorizedOnlyElementCount: number;
}

export type NameValidation = { ok: true; name: string } | { ok: false; error: string };

export type TitleValidation = { ok: true; title: string } | { ok: false; error: string };

export type PresetValidation =
  | { ok: true; preset: CategoryPreset }
  | { ok: false; error: string };

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export type DropPosition = 'before' | 'after' | 'end';

export interface CategoryPatch {
  name?: string;
  typeLabel?: string | null;
  aliases?: string[];
  sourceNote?: string;
  note?: string;
  disabled?: boolean;
}

export interface ContainerPatch {
  title?: string;
  note?: string;
  colorIndex?: number;
}

export interface ShapeValidation {
  ok: boolean;
  error?: string;
}

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

export function roundPoint(point: Point): Point {
  return { x: Math.round(point.x), y: Math.round(point.y) };
}

export function roundRect(rect: RectShape): RectShape {
  return {
    kind: 'rect',
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
  };
}

function roundShape(shape: ContainerShape): ContainerShape {
  if (shape.kind === 'rect') return roundRect(shape);
  return { kind: 'polygon', points: shape.points.map(roundPoint) };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function existingCategoryIds(doc: Pick<CanvasDoc, 'categories'>): Set<string> {
  return new Set(doc.categories.map((category) => category.id));
}

function categoryExists(doc: Pick<CanvasDoc, 'categories'>, categoryId: string | null): boolean {
  return categoryId !== null && doc.categories.some((category) => category.id === categoryId);
}

/** 容器实际归属的类别：categoryId 指向不存在的类别时按未分类（R15 孤儿引用）。 */
export function effectiveCategoryId(
  doc: Pick<CanvasDoc, 'categories'>,
  container: Pick<Container, 'categoryId'>,
): string | null {
  return categoryExists(doc, container.categoryId) ? container.categoryId : null;
}

function containerGroupKey(
  doc: Pick<CanvasDoc, 'categories'>,
  container: Pick<Container, 'categoryId'>,
): string | null {
  return effectiveCategoryId(doc, container);
}

function findCategoryById(doc: CanvasDoc, categoryId: string): Category | undefined {
  return doc.categories.find((category) => category.id === categoryId);
}

function requireCategory(doc: CanvasDoc, categoryId: string): Category {
  const category = findCategoryById(doc, categoryId);
  if (!category) throw new Error('类别不存在（可能已被删除）');
  return category;
}

function requireContainer(doc: CanvasDoc, containerId: string): Container {
  const container = doc.containers.find((item) => item.id === containerId);
  if (!container) throw new Error('容器不存在（可能已被删除）');
  return container;
}

/* ------------------------------------------------------------------ */
/* 品类与预设（06 §3–§5、P0c）                                         */
/* ------------------------------------------------------------------ */

/**
 * 当前收藏品的品类配置：优先用已加载的品类列表，缺失时退回内置五类。
 * 自定义品类在列表缺失时返回 null，避免用错误的预设去改写数据。
 */
export function resolveKindConfig(
  kinds: readonly KindConfig[] | null | undefined,
  kindId: string | null | undefined,
): KindConfig | null {
  const target = (kindId ?? 'character').trim() || 'character';
  const loaded = kinds?.find((kind) => kind.id === target);
  if (loaded) return loaded;
  return createBuiltinKinds().find((kind) => kind.id === target) ?? null;
}

export function kindDisplayName(
  kind: KindConfig | null,
  kindId?: string | null,
): string {
  return kind?.name ?? defaultKindName(kindId ?? null);
}

export function kindStructure(kind: KindConfig | null): KindStructure {
  return kind?.structure ?? 'loose';
}

export function categoryPresetOf(
  kind: KindConfig | null,
  category: Pick<Category, 'kind' | 'kindId'>,
): CategoryPreset | undefined {
  if (!kind) return undefined;
  const presetId = categoryKindId(category);
  return kind.categoryPresets.find((preset) => preset.id === presetId);
}

/** 类别类型显示名：读当前品类的预设名；配置缺失时退回旧 outfit/action 文案。 */
export function categoryPresetName(
  kind: KindConfig | null,
  category: Pick<Category, 'kind' | 'kindId'>,
): string {
  const preset = categoryPresetOf(kind, category);
  if (preset) return preset.name;
  const presetId = categoryKindId(category);
  if (presetId === 'outfit' || presetId === 'action') return CATEGORY_KIND_LABELS[presetId];
  return presetId || '类别';
}

export function validateCategoryPreset(
  kind: KindConfig | null,
  presetId: string,
): PresetValidation {
  if (!kind) return { ok: false, error: '品类配置尚未加载，请稍后再试' };
  const preset = kind.categoryPresets.find((item) => item.id === presetId);
  if (!preset) {
    return {
      ok: false,
      error: `类别预设不属于当前品类（可用：${kind.categoryPresets
        .map((item) => item.id)
        .join(' / ')}）`,
    };
  }
  return { ok: true, preset };
}

/** 按预设分组（保持预设顺序）；未知 kindId 兜底追加，不崩（任务书 R5）。 */
export function groupCategoriesByPreset(
  doc: Pick<CanvasDoc, 'categories'>,
  kind: KindConfig | null,
): CategoryPresetGroup[] {
  const groups: CategoryPresetGroup[] = [];
  const groupById = new Map<string, CategoryPresetGroup>();
  if (kind) {
    for (const preset of kind.categoryPresets) {
      const group: CategoryPresetGroup = {
        kindId: preset.id,
        name: preset.name,
        preset,
        categories: [],
      };
      groups.push(group);
      groupById.set(preset.id, group);
    }
  }
  for (const category of sortCategories(doc.categories)) {
    const presetId = categoryKindId(category);
    let group = groupById.get(presetId);
    if (!group) {
      group = {
        kindId: presetId,
        name: categoryPresetName(kind, category),
        preset: categoryPresetOf(kind, category) ?? null,
        categories: [],
      };
      groupById.set(presetId, group);
      groups.push(group);
    }
    group.categories.push(category);
  }
  return groups;
}

/** 新建类别默认名：预设名，已被占用则追加 2、3…（同收藏品下查重）。 */
export function suggestCategoryName(
  presetName: string,
  categories: readonly Category[],
): string {
  const base = presetName.trim() || '新类别';
  const taken = new Set(categories.map((category) => categoryNameKey(category.name)));
  if (!taken.has(categoryNameKey(base))) return base;
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base} ${index}`;
    if (!taken.has(categoryNameKey(candidate))) return candidate;
  }
  return `${base} ${Date.now()}`;
}

/** 把预设的字符串清单复制成独立清单项（之后互不影响）。 */
export function checklistFromPreset(preset: CategoryPreset): ChecklistItem[] {
  return preset.checklist.map((name, index) => ({
    id: createId(),
    name: name.trim(),
    checked: false,
    note: '',
    order: index + 1,
  }));
}

/**
 * 旧数据兼容（R5）：缺 kindId 时按旧 kind 推断，推断值不在当前品类预设里则用第一个预设；
 * 同时把旧 kind 占位写成合法值。只补字段，不改名称 / 清单 / 顺序 / 停用。
 */
export function ensureCategoryKindIds(doc: CanvasDoc, kind: KindConfig | null): boolean {
  if (!kind || kind.categoryPresets.length === 0) return false;
  const validIds = new Set(kind.categoryPresets.map((preset) => preset.id));
  const fallback = kind.categoryPresets[0].id;
  let changed = false;
  for (const category of doc.categories) {
    const inferred = category.kindId ?? category.kind;
    const next = validIds.has(inferred) ? inferred : fallback;
    if (category.kindId !== next) {
      category.kindId = next;
      changed = true;
    }
    const legacy = legacyCategoryKind(kind.id, next);
    if (category.kind !== legacy) {
      category.kind = legacy;
      changed = true;
    }
  }
  return changed;
}

/** strict 至少保留 1 个类别；loose 可删到 0（R3，structure 从配置读）。 */
export function categoryDeleteBlockReason(
  doc: Pick<CanvasDoc, 'categories'>,
  kind: KindConfig | null,
  categoryId: string,
): string | null {
  if (!doc.categories.some((category) => category.id === categoryId)) {
    return '类别不存在（可能已被删除）';
  }
  if (!kind) return null;
  if (kind.structure === 'strict' && doc.categories.length <= 1) {
    return `「${kind.name}」至少保留 1 个类别，最后一个类别不能删除`;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 名称校验                                                            */
/* ------------------------------------------------------------------ */

/** 与主进程（P0c validate）对齐的类别名归一：NFKC + trim + 小写。 */
function categoryNameKey(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase();
}

export function validateCategoryName(
  categories: readonly Category[],
  raw: string,
  excludeId?: string,
): NameValidation {
  const name = raw.trim();
  if (!name) return { ok: false, error: '名称不能为空' };
  const key = categoryNameKey(name);
  const duplicate = categories.some(
    (category) => category.id !== excludeId && categoryNameKey(category.name) === key,
  );
  if (duplicate) return { ok: false, error: '同一收藏品下已有同名类别' };
  return { ok: true, name };
}

export function validateContainerTitle(
  doc: Pick<CanvasDoc, 'categories' | 'containers'>,
  categoryId: string | null,
  raw: string,
  excludeId?: string,
): TitleValidation {
  const target = categoryExists(doc, categoryId) ? categoryId : null;
  const title = raw.trim();
  if (!title) return { ok: false, error: '容器标题不能为空' };
  const duplicate = doc.containers.some(
    (container) =>
      container.id !== excludeId &&
      containerGroupKey(doc, container) === target &&
      plainNamesEqual(container.title, title),
  );
  if (duplicate) {
    return {
      ok: false,
      error: target === null ? '未分类组内已有同名容器' : '该类别下已有同名容器',
    };
  }
  return { ok: true, title };
}

/** 组内最小未占用的「容器 N」。 */
export function nextContainerDefaultTitle(
  doc: Pick<CanvasDoc, 'categories' | 'containers'>,
  categoryId: string | null,
): string {
  const target = categoryExists(doc, categoryId) ? categoryId : null;
  const used = new Set(
    doc.containers
      .filter((container) => containerGroupKey(doc, container) === target)
      .map((container) => container.title.trim()),
  );
  for (let index = 1; index <= used.size + 1; index += 1) {
    const candidate = `容器 ${index}`;
    if (!used.has(candidate)) return candidate;
  }
  return `容器 ${used.size + 1}`;
}

/* ------------------------------------------------------------------ */
/* 顺序                                                                */
/* ------------------------------------------------------------------ */

function maxOrder(items: readonly { order: number }[]): number {
  return items.reduce((max, item) => (Number.isFinite(item.order) ? Math.max(max, item.order) : max), 0);
}

export function nextCategoryOrder(categories: readonly Category[]): number {
  return maxOrder(categories) + 1;
}

function containersInGroup(
  doc: Pick<CanvasDoc, 'categories' | 'containers'>,
  categoryId: string | null,
): Container[] {
  return sortContainers(
    doc.containers.filter((container) => containerGroupKey(doc, container) === categoryId),
  );
}

export function nextContainerOrder(
  doc: Pick<CanvasDoc, 'categories' | 'containers'>,
  categoryId: string | null,
): number {
  return maxOrder(containersInGroup(doc, categoryId)) + 1;
}

/** 组内重新编号 1..n；组内顺序按当前 order + 标题稳定排序。 */
export function renumberContainerGroupOverwrite(
  doc: Pick<CanvasDoc, 'categories' | 'containers'>,
  categoryId: string | null,
): void {
  const target = categoryExists(doc, categoryId) ? categoryId : null;
  containersInGroup(doc, target).forEach((container, index) => {
    container.order = index + 1;
  });
}

export function renumberCategories(doc: Pick<CanvasDoc, 'categories'>): void {
  sortCategories(doc.categories).forEach((category, index) => {
    category.order = index + 1;
  });
}

/* ------------------------------------------------------------------ */
/* 形状与几何                                                          */
/* ------------------------------------------------------------------ */

export function shapeBounds(shape: ContainerShape): Bounds {
  if (shape.kind === 'rect') {
    return { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
  }
  if (shape.points.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  const xs = shape.points.map((point) => point.x);
  const ys = shape.points.map((point) => point.y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY };
}

export function isPointInShape(shape: ContainerShape, point: Point): boolean {
  // domain 的点在容器内只读 shape，用一个最小探针对象复用同一套判定（含边界）。
  const probe = {
    id: '',
    title: '',
    categoryId: null,
    note: '',
    colorIndex: 0,
    order: 1,
    shape,
    elementIds: [],
  } satisfies Container;
  return pointInContainer(point, probe);
}

export function validateContainerShape(shape: ContainerShape, enforceMinSize = true): ShapeValidation {
  if (shape.kind === 'rect') {
    if (!Number.isFinite(shape.x) || !Number.isFinite(shape.y)) {
      return { ok: false, error: '矩形坐标无效' };
    }
    if (!Number.isFinite(shape.width) || !Number.isFinite(shape.height)) {
      return { ok: false, error: '矩形尺寸无效' };
    }
    if (shape.width <= 0 || shape.height <= 0) {
      return { ok: false, error: '矩形宽高必须大于 0' };
    }
    if (enforceMinSize && (shape.width < MIN_CONTAINER_SIZE || shape.height < MIN_CONTAINER_SIZE)) {
      return { ok: false, error: `容器太小：宽高至少 ${MIN_CONTAINER_SIZE}×${MIN_CONTAINER_SIZE}` };
    }
    return { ok: true };
  }
  if (shape.points.length < MIN_POLYGON_POINTS) {
    return { ok: false, error: `多边形至少需要 ${MIN_POLYGON_POINTS} 个顶点` };
  }
  if (shape.points.some((point) => !Number.isFinite(point.x) || !Number.isFinite(point.y))) {
    return { ok: false, error: '多边形顶点坐标无效' };
  }
  const bounds = shapeBounds(shape);
  if (enforceMinSize && (bounds.width < MIN_CONTAINER_SIZE || bounds.height < MIN_CONTAINER_SIZE)) {
    return { ok: false, error: `容器太小：范围至少 ${MIN_CONTAINER_SIZE}×${MIN_CONTAINER_SIZE}` };
  }
  return { ok: true };
}

export function normalizeRectFromPoints(start: Point, end: Point): RectShape {
  return roundRect({
    kind: 'rect',
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  });
}

export function translateShape(shape: ContainerShape, dx: number, dy: number): ContainerShape {
  if (shape.kind === 'rect') {
    return {
      kind: 'rect',
      x: shape.x + dx,
      y: shape.y + dy,
      width: shape.width,
      height: shape.height,
    };
  }
  return { kind: 'polygon', points: shape.points.map((point) => ({ x: point.x + dx, y: point.y + dy })) };
}

/** 矩形把手缩放：对角固定，最小边长 MIN_CONTAINER_SIZE。 */
export function resizeRectFromHandle(
  original: RectShape,
  handle: ResizeHandle,
  delta: Point,
): RectShape {
  let left = original.x;
  let top = original.y;
  let right = original.x + original.width;
  let bottom = original.y + original.height;

  if (handle.includes('w')) left = Math.min(original.x + delta.x, right - MIN_CONTAINER_SIZE);
  if (handle.includes('e')) right = Math.max(original.x + original.width + delta.x, left + MIN_CONTAINER_SIZE);
  if (handle.includes('n')) top = Math.min(original.y + delta.y, bottom - MIN_CONTAINER_SIZE);
  if (handle.includes('s')) {
    bottom = Math.max(original.y + original.height + delta.y, top + MIN_CONTAINER_SIZE);
  }

  return roundRect({ kind: 'rect', x: left, y: top, width: right - left, height: bottom - top });
}

export function movePolygonVertex(points: readonly Point[], index: number, next: Point): Point[] {
  return points.map((point, current) => (current === index ? roundPoint(next) : point));
}

export function insertPolygonVertex(points: readonly Point[], afterIndex: number, point: Point): Point[] {
  const next = points.slice();
  const index = clamp(afterIndex + 1, 0, points.length);
  next.splice(index, 0, roundPoint(point));
  return next;
}

export function removePolygonVertex(points: readonly Point[], index: number): Point[] {
  if (points.length <= MIN_POLYGON_POINTS) return points.slice();
  return points.filter((_, current) => current !== index);
}

export function closestPointOnSegment(point: Point, start: Point, end: Point): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return { x: start.x, y: start.y };
  const t = clamp(((point.x - start.x) * dx + (point.y - start.y) * dy) / lengthSquared, 0, 1);
  return { x: start.x + t * dx, y: start.y + t * dy };
}

export function segmentMidpoint(start: Point, end: Point): Point {
  return { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function shapesEqual(a: ContainerShape, b: ContainerShape): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'rect' && b.kind === 'rect') {
    return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
  }
  if (a.kind === 'polygon' && b.kind === 'polygon') {
    return (
      a.points.length === b.points.length &&
      a.points.every((point, index) => point.x === b.points[index].x && point.y === b.points[index].y)
    );
  }
  return false;
}

/** 点落在哪个容器里（后画的优先，用于点击穿透兜底）。 */
export function containerAtPoint(
  doc: Pick<CanvasDoc, 'categories' | 'containers'>,
  point: Point,
): Container | null {
  for (let index = doc.containers.length - 1; index >= 0; index -= 1) {
    const container = doc.containers[index];
    if (isPointInShape(container.shape, point)) return container;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 派生数据                                                            */
/* ------------------------------------------------------------------ */

export function buildPartitionTree(doc: CanvasDoc, kind: KindConfig | null = null): PartitionTreeModel {
  const ordered = sortCategories(doc.categories);
  const toNode = (category: Category): CategoryTreeNode => ({
    category,
    containers: containersInGroup(doc, category.id),
    progress: checklistProgress(category.checklist),
  });
  const uncategorized = containersInGroup(doc, null).filter(
    (container) => containerGroupKey(doc, container) === null,
  );

  const categorizedElementIds = new Set<string>();
  const uncategorizedElementIds = new Set<string>();
  for (const container of doc.containers) {
    const target = containerGroupKey(doc, container);
    const sink = target === null ? uncategorizedElementIds : categorizedElementIds;
    for (const elementId of container.elementIds) sink.add(elementId);
  }
  const uncategorizedOnlyElementCount = [...uncategorizedElementIds].filter(
    (elementId) => !categorizedElementIds.has(elementId),
  ).length;

  const groups = groupCategoriesByPreset(doc, kind).map((group) => ({
    ...group,
    nodes: group.categories.map(toNode),
  }));

  return {
    kindId: kind?.id ?? null,
    kindName: kind?.name ?? null,
    structure: kind?.structure ?? null,
    groups,
    categoryCount: ordered.length,
    uncategorized,
    uncategorizedOnlyElementCount,
  };
}

export function categoryContainerCount(doc: CanvasDoc, categoryId: string): number {
  return doc.containers.filter((container) => effectiveCategoryId(doc, container) === categoryId).length;
}

/** 删除类别前的提示数据：容器数与关联条数（元素永远不删）。 */
export function categoryDeleteImpact(
  doc: CanvasDoc,
  categoryId: string,
): { containers: number; links: number; elements: number } {
  const containers = doc.containers.filter(
    (container) => container.categoryId === categoryId,
  );
  const elementIds = new Set<string>();
  let links = 0;
  for (const container of containers) {
    links += container.elementIds.length;
    for (const elementId of container.elementIds) elementIds.add(elementId);
  }
  return { containers: containers.length, links, elements: elementIds.size };
}

/** 删除容器前的提示数据：关联数与会因此变成未归档的元素数。 */
export function containerDeleteImpact(
  doc: CanvasDoc,
  containerId: string,
): { links: number; newlyUnarchived: number } {
  const container = doc.containers.find((item) => item.id === containerId);
  if (!container) return { links: 0, newlyUnarchived: 0 };
  const newlyUnarchived = container.elementIds.filter((elementId) =>
    doc.containers.every(
      (other) => other.id === containerId || !other.elementIds.includes(elementId),
    ),
  ).length;
  return { links: container.elementIds.length, newlyUnarchived };
}

export function uncategorizedContainerCount(doc: CanvasDoc): number {
  return doc.containers.filter((container) => effectiveCategoryId(doc, container) === null).length;
}

/* ------------------------------------------------------------------ */
/* 类别写操作                                                          */
/* ------------------------------------------------------------------ */

export interface CreateCategoryInput {
  /** 当前收藏品的品类配置；预设 id 必须属于它（R1、P0c）。 */
  kind: KindConfig;
  presetId: string;
  name: string;
  typeLabel?: string | null;
  aliases?: string[];
  sourceNote?: string;
  note?: string;
}

/** 新建类别：kindId 取预设 id；清单复制预设「当时」的内容（可为空）。 */
export function createCategoryInDoc(doc: CanvasDoc, input: CreateCategoryInput): Category {
  const validation = validateCategoryName(doc.categories, input.name);
  if (!validation.ok) throw new Error(validation.error);
  const presetValidation = validateCategoryPreset(input.kind, input.presetId);
  if (!presetValidation.ok) throw new Error(presetValidation.error);
  const preset = presetValidation.preset;
  const category: Category = {
    id: createId(),
    kind: legacyCategoryKind(input.kind.id, preset.id),
    kindId: preset.id,
    name: validation.name,
    typeLabel: input.typeLabel?.trim() ? input.typeLabel.trim() : null,
    aliases: (input.aliases ?? []).map((alias) => alias.trim()).filter(Boolean),
    sourceNote: input.sourceNote?.trim() ?? '',
    note: input.note ?? '',
    order: nextCategoryOrder(doc.categories),
    disabled: false,
    checklist: checklistFromPreset(preset),
  };
  doc.categories.push(category);
  return category;
}

export function updateCategoryInDoc(doc: CanvasDoc, categoryId: string, patch: CategoryPatch): Category {
  const category = requireCategory(doc, categoryId);
  if (patch.name !== undefined) {
    const validation = validateCategoryName(doc.categories, patch.name, categoryId);
    if (!validation.ok) throw new Error(validation.error);
    category.name = validation.name;
  }
  if (patch.typeLabel !== undefined) {
    const label = patch.typeLabel?.trim() ?? '';
    category.typeLabel = label ? label : null;
  }
  if (patch.aliases !== undefined) {
    category.aliases = patch.aliases.map((alias) => alias.trim()).filter(Boolean);
  }
  if (patch.sourceNote !== undefined) category.sourceNote = patch.sourceNote;
  if (patch.note !== undefined) category.note = patch.note;
  if (patch.disabled !== undefined) category.disabled = patch.disabled;
  return category;
}

export function deleteCategoryInDoc(
  doc: CanvasDoc,
  categoryId: string,
  mode: 'keep-containers' | 'delete-containers',
): void {
  const category = requireCategory(doc, categoryId);
  if (mode === 'delete-containers') {
    doc.containers = doc.containers.filter((container) => container.categoryId !== categoryId);
  } else {
    for (const container of doc.containers) {
      if (container.categoryId === categoryId) container.categoryId = null;
    }
    renumberContainerGroupOverwrite(doc, null);
  }
  doc.categories = doc.categories.filter((item) => item.id !== category.id);
  renumberCategories(doc);
}

/**
 * 类别在预设组内拖拽排序（R16：不允许跨预设）。
 * 实现：把全局章序归一后，同预设的类别重排，重新填回它们原本占用的全局槽位；
 * 其他预设的章序不受影响（A 口径）。
 */
export function moveCategoryInDoc(
  doc: CanvasDoc,
  categoryId: string,
  targetCategoryId: string | null,
  position: DropPosition,
): void {
  const dragged = requireCategory(doc, categoryId);
  const draggedPreset = categoryKindId(dragged);
  if (targetCategoryId !== null) {
    const target = requireCategory(doc, targetCategoryId);
    if (categoryKindId(target) !== draggedPreset) {
      throw new Error('类别不能跨预设拖动');
    }
  }
  renumberCategories(doc);
  const samePreset = sortCategories(
    doc.categories.filter((category) => categoryKindId(category) === draggedPreset),
  );
  const slots = samePreset.map((category) => category.order);
  const without = samePreset.filter((category) => category.id !== categoryId);
  let index = targetCategoryId
    ? without.findIndex((category) => category.id === targetCategoryId)
    : without.length;
  if (index < 0) return;
  if (targetCategoryId !== null && position === 'after') index += 1;
  without.splice(clamp(index, 0, without.length), 0, dragged);
  without.forEach((category, slotIndex) => {
    category.order = slots[slotIndex];
  });
}

/* ------------------------------------------------------------------ */
/* 容器写操作                                                          */
/* ------------------------------------------------------------------ */

export interface CreateContainerInput {
  shape: ContainerShape;
  categoryId: string | null;
  title?: string;
  note?: string;
  colorIndex?: number;
}

/**
 * 新建容器：追加到组末；**只在此时**按中心点做一次自动关联（01 §6.4）。
 * 关联进来的元素顺序跟画布元素数组一致，便于对账。
 */
export function createContainerInDoc(doc: CanvasDoc, input: CreateContainerInput): Container {
  const shape = roundShape(input.shape);
  const validation = validateContainerShape(shape);
  if (!validation.ok) throw new Error(validation.error ?? '容器形状无效');
  const categoryId = categoryExists(doc, input.categoryId) ? input.categoryId : null;
  const title = input.title?.trim()
    ? input.title.trim()
    : nextContainerDefaultTitle(doc, categoryId);
  const titleValidation = validateContainerTitle(doc, categoryId, title);
  if (!titleValidation.ok) throw new Error(titleValidation.error);

  const container: Container = {
    id: createId(),
    title: titleValidation.title,
    categoryId,
    note: input.note ?? '',
    colorIndex: normalizeColorIndex(input.colorIndex ?? doc.containers.length % CONTAINER_COLOR_COUNT),
    order: nextContainerOrder(doc, categoryId),
    shape,
    elementIds: [],
  };
  container.elementIds = elementsCenterInside(container, doc.elements).map((element) => element.id);
  doc.containers.push(container);
  return container;
}

export function updateContainerShapeInDoc(
  doc: CanvasDoc,
  containerId: string,
  shape: ContainerShape,
): Container {
  const container = requireContainer(doc, containerId);
  const rounded = roundShape(shape);
  // 编辑时允许比新建下限更小的形状，但多边形仍须 ≥3 点、宽高 >0。
  const validation = validateContainerShape(rounded, false);
  if (!validation.ok) throw new Error(validation.error ?? '容器形状无效');
  container.shape = rounded;
  // 改形状不重算关联（01 §6.4）。
  return container;
}

export function updateContainerInDoc(
  doc: CanvasDoc,
  containerId: string,
  patch: ContainerPatch,
): Container {
  const container = requireContainer(doc, containerId);
  if (patch.title !== undefined) {
    const validation = validateContainerTitle(
      doc,
      containerGroupKey(doc, container),
      patch.title,
      containerId,
    );
    if (!validation.ok) throw new Error(validation.error);
    container.title = validation.title;
  }
  if (patch.note !== undefined) container.note = patch.note;
  if (patch.colorIndex !== undefined) container.colorIndex = normalizeColorIndex(patch.colorIndex);
  return container;
}

/** 容器改所属类别（检查器下拉）：标题要在新组内查重，两组顺序重排。 */
export function moveContainerToCategoryInDoc(
  doc: CanvasDoc,
  containerId: string,
  categoryId: string | null,
): Container {
  const container = requireContainer(doc, containerId);
  const target = categoryExists(doc, categoryId) ? categoryId : null;
  const source = containerGroupKey(doc, container);
  if (target === source) return container;
  const validation = validateContainerTitle(doc, target, container.title, containerId);
  if (!validation.ok) throw new Error(validation.error);
  container.categoryId = target;
  container.order = nextContainerOrder(doc, target);
  renumberContainerGroupOverwrite(doc, source);
  renumberContainerGroupOverwrite(doc, target);
  return container;
}

/** 结构树里的容器拖拽：同组排序 / 跨组改类别（R16、R10）。 */
export function moveContainerInDoc(
  doc: CanvasDoc,
  containerId: string,
  targetCategoryId: string | null,
  targetContainerId: string | null,
  position: DropPosition,
): void {
  const container = requireContainer(doc, containerId);
  const source = containerGroupKey(doc, container);
  const target = categoryExists(doc, targetCategoryId) ? targetCategoryId : null;

  if (target !== source) {
    const validation = validateContainerTitle(doc, target, container.title, containerId);
    if (!validation.ok) throw new Error(validation.error);
  }

  const sourceGroup = containersInGroup(doc, source).filter((item) => item.id !== containerId);
  const targetGroup =
    target === source ? sourceGroup : containersInGroup(doc, target).filter((item) => item.id !== containerId);
  let index = targetContainerId
    ? targetGroup.findIndex((item) => item.id === targetContainerId)
    : targetGroup.length;
  if (index < 0) index = targetGroup.length;
  if (targetContainerId !== null && position === 'after') index += 1;
  container.categoryId = target;
  targetGroup.splice(clamp(index, 0, targetGroup.length), 0, container);
  targetGroup.forEach((item, groupIndex) => {
    item.order = groupIndex + 1;
  });
  if (target !== source) {
    sourceGroup.forEach((item, groupIndex) => {
      item.order = groupIndex + 1;
    });
  }
}

export function deleteContainerInDoc(doc: CanvasDoc, containerId: string): void {
  const container = requireContainer(doc, containerId);
  const group = containerGroupKey(doc, container);
  doc.containers = doc.containers.filter((item) => item.id !== containerId);
  renumberContainerGroupOverwrite(doc, group);
}

/* ------------------------------------------------------------------ */
/* 关联                                                                */
/* ------------------------------------------------------------------ */

/** 手动挂入：只加存在的元素，同一对只算一次。返回新增数量。 */
export function associateElementsInDoc(
  doc: CanvasDoc,
  containerId: string,
  elementIds: readonly string[],
): number {
  const container = requireContainer(doc, containerId);
  const existingElementIds = new Set(doc.elements.map((element) => element.id));
  let added = 0;
  for (const elementId of elementIds) {
    if (!existingElementIds.has(elementId)) continue;
    if (container.elementIds.includes(elementId)) continue;
    container.elementIds.push(elementId);
    added += 1;
  }
  return added;
}

export function removeAssociationInDoc(
  doc: CanvasDoc,
  containerId: string,
  elementId: string,
): boolean {
  const container = requireContainer(doc, containerId);
  const before = container.elementIds.length;
  container.elementIds = container.elementIds.filter((id) => id !== elementId);
  return container.elementIds.length !== before;
}

/** 补挂：只增加不删除，把当前落在容器里、还没挂的元素补上（01 §6.4）。返回新增数量。 */
export function refillContainerInDoc(doc: CanvasDoc, containerId: string): number {
  const container = requireContainer(doc, containerId);
  const inside = elementsCenterInside(container, doc.elements);
  let added = 0;
  for (const element of inside) {
    if (container.elementIds.includes(element.id)) continue;
    container.elementIds.push(element.id);
    added += 1;
  }
  return added;
}

/** 元素检查器勾选/取消关联（限当前角色的容器）。 */
export function setElementAssociationInDoc(
  doc: CanvasDoc,
  elementId: string,
  containerId: string,
  associated: boolean,
): boolean {
  if (associated) return associateElementsInDoc(doc, containerId, [elementId]) > 0;
  return removeAssociationInDoc(doc, containerId, elementId);
}

/* ------------------------------------------------------------------ */
/* 清单                                                                */
/* ------------------------------------------------------------------ */

function renumberChecklist(category: Category): void {
  category.checklist.forEach((item, index) => {
    item.order = index + 1;
  });
}

function sortedChecklist(category: Category): ChecklistItem[] {
  return category.checklist.slice().sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

export function addChecklistItemInDoc(
  doc: CanvasDoc,
  categoryId: string,
  rawName: string,
): ChecklistItem {
  const category = requireCategory(doc, categoryId);
  const name = rawName.trim();
  if (!name) throw new Error('清单项名称不能为空');
  const item: ChecklistItem = {
    id: createId(),
    name,
    checked: false,
    note: '',
    order: maxOrder(category.checklist) + 1,
  };
  category.checklist.push(item);
  return item;
}

export function updateChecklistItemInDoc(
  doc: CanvasDoc,
  categoryId: string,
  itemId: string,
  patch: Partial<Pick<ChecklistItem, 'name' | 'checked' | 'note'>>,
): ChecklistItem {
  const category = requireCategory(doc, categoryId);
  const item = category.checklist.find((entry) => entry.id === itemId);
  if (!item) throw new Error('清单项不存在（可能已被删除）');
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) throw new Error('清单项名称不能为空');
    item.name = name;
  }
  if (patch.checked !== undefined) item.checked = patch.checked;
  if (patch.note !== undefined) item.note = patch.note;
  return item;
}

export function deleteChecklistItemInDoc(doc: CanvasDoc, categoryId: string, itemId: string): void {
  const category = requireCategory(doc, categoryId);
  category.checklist = category.checklist.filter((item) => item.id !== itemId);
  renumberChecklist(category);
}

export function moveChecklistItemInDoc(
  doc: CanvasDoc,
  categoryId: string,
  itemId: string,
  targetItemId: string | null,
  position: DropPosition,
): void {
  const category = requireCategory(doc, categoryId);
  const ordered = sortedChecklist(category);
  const dragged = ordered.find((item) => item.id === itemId);
  if (!dragged) return;
  const without = ordered.filter((item) => item.id !== itemId);
  let index = targetItemId ? without.findIndex((item) => item.id === targetItemId) : without.length;
  if (index < 0) index = without.length;
  if (targetItemId !== null && position === 'after') index += 1;
  without.splice(clamp(index, 0, without.length), 0, dragged);
  without.forEach((item, itemIndex) => {
    item.order = itemIndex + 1;
  });
}

/* ------------------------------------------------------------------ */
/* 元素辅助                                                            */
/* ------------------------------------------------------------------ */

/** 元素在划分检查器里的简短名字。 */
export function elementLabel(element: CanvasDoc['elements'][number]): string {
  switch (element.type) {
    case 'image':
      return element.originalName || element.fileName || '图片';
    case 'text':
      return element.text.trim().split('\n')[0]?.slice(0, 40) || '（空文本）';
    case 'arrow':
      return element.label.trim() || '箭头';
    case 'termCard':
      return '词条卡';
    default:
      return '元素';
  }
}

/** 容器内元素的中心点是否都在容器内（仅用于提示，不用于自动同步）。 */
export function containerCenteredElementCount(doc: CanvasDoc, container: Container): number {
  const probe: Container = { ...container, elementIds: [] };
  return doc.elements.filter((element) => pointInContainer(elementCenter(element), probe)).length;
}
