/**
 * 纯规则函数（R14）。不读文件、不依赖 Electron / React，主进程与渲染层共用，单测直接覆盖。
 */

import { CONTAINER_COLOR_COUNT, REPORT_ROW_THRESHOLD } from './constants';
import { categoryKindId, defaultKindName } from './kinds';
import type {
  ArrowElement,
  Bounds,
  CanvasDoc,
  CanvasElement,
  Category,
  CharacterMeta,
  CharacterSummary,
  ChecklistItem,
  ChecklistProgress,
  Container,
  ImageElement,
  Point,
  Term,
  TermCardElement,
  TermReferenceLocation,
  TermReferenceScan,
  TextElement,
} from './types';
import { characterImageUrl } from './urls';

/* ------------------------------------------------------------------ */
/* 1. 名称归一与唯一性                                                 */
/* ------------------------------------------------------------------ */

/** 词条名称归一：NFKC + 去首尾空格 + 忽略大小写（R10、01 §4.5）。 */
export function normalizeTermName(name: string): string {
  return name.normalize('NFKC').trim().toLowerCase();
}

/** 类别 / 容器名称归一：只去首尾空格（同一父级下唯一）。 */
export function normalizePlainName(name: string): string {
  return name.trim();
}

export function termNamesEqual(a: string, b: string): boolean {
  return normalizeTermName(a) === normalizeTermName(b);
}

export function plainNamesEqual(a: string, b: string): boolean {
  return normalizePlainName(a) === normalizePlainName(b);
}

/* ------------------------------------------------------------------ */
/* 2–3. 进度                                                           */
/* ------------------------------------------------------------------ */

/** 单份清单进度：已勾 ÷ 总数，向下取整（与 A1 总进度同口径）。 */
export function checklistProgress(items: readonly ChecklistItem[]): ChecklistProgress {
  const total = items.length;
  const checked = items.reduce((sum, item) => sum + (item.checked ? 1 : 0), 0);
  const percent = total === 0 ? 0 : Math.floor((checked / total) * 100);
  return { checked, total, percent };
}

export function categoryProgress(category: Category): ChecklistProgress {
  return checklistProgress(category.checklist);
}

/**
 * 角色总进度（A1）：只统计启用且有清单项的类别，取各类别进度百分比的算术平均并向下取整。
 * 停用类别与 0 项类别不计；无有效类别时为 0。
 */
export function characterProgress(categories: readonly Category[]): number {
  const percents = categories
    .filter((category) => !category.disabled)
    .map((category) => categoryProgress(category))
    .filter((progress) => progress.total > 0)
    .map((progress) => progress.percent);
  if (percents.length === 0) return 0;
  const average = percents.reduce((sum, value) => sum + value, 0) / percents.length;
  return Math.floor(average);
}

/* ------------------------------------------------------------------ */
/* 4–5. 未归档与反查                                                   */
/* ------------------------------------------------------------------ */

function associatedElementIds(doc: Pick<CanvasDoc, 'containers'>): Set<string> {
  const ids = new Set<string>();
  for (const container of doc.containers) {
    for (const elementId of container.elementIds) ids.add(elementId);
  }
  return ids;
}

/** 未归档元素：没有被任何容器关联（01 §6.5）。 */
export function unarchivedElements(
  doc: Pick<CanvasDoc, 'containers' | 'elements'>,
): CanvasElement[] {
  const associated = associatedElementIds(doc);
  return doc.elements.filter((element) => !associated.has(element.id));
}

/** 反查：某个元素被哪些容器关联（01 §6.4）。 */
export function containersOfElement(
  doc: Pick<CanvasDoc, 'containers'>,
  elementId: string,
): Container[] {
  return doc.containers.filter((container) => container.elementIds.includes(elementId));
}

/** 某个类别下的容器，按节序排列。 */
export function containersOfCategory(
  containers: readonly Container[],
  categoryId: string | null,
): Container[] {
  return containers
    .filter((container) => container.categoryId === categoryId)
    .slice()
    .sort(compareByOrderThenTitle);
}

export function isElementAssociated(container: Container, elementId: string): boolean {
  return container.elementIds.includes(elementId);
}

/* ------------------------------------------------------------------ */
/* 容器层级（07 §3 的纯读取助手；交互/报告由 P2d/P5c 做）               */
/* ------------------------------------------------------------------ */

export function parentIdOf(container: Container): string | null {
  return container.parentId ?? null;
}

export function topLevelContainers(
  containers: readonly Container[],
  categoryId?: string | null,
): Container[] {
  return containers.filter(
    (container) =>
      parentIdOf(container) === null &&
      (categoryId === undefined || container.categoryId === categoryId),
  );
}

export function childContainersOf(
  containers: readonly Container[],
  parentId: string,
): Container[] {
  return containers.filter((container) => parentIdOf(container) === parentId);
}

/* ------------------------------------------------------------------ */
/* 6. 词条引用扫描                                                     */
/* ------------------------------------------------------------------ */

export interface CharacterDocRef {
  characterId: string;
  characterName: string;
  doc: CanvasDoc;
}

/**
 * 扫描某词条在全部角色里的引用（R14-6、01 §9.4）：
 * - `count` 按画布上的词条卡数量算，一张卡算一次（不按角色去重、不按容器去重）。
 * - `references` 按容器位置展开，一张卡关联两个容器时给两行。
 */
export function scanTermReferences(
  docs: readonly CharacterDocRef[],
  termId: string,
): TermReferenceScan {
  const references: TermReferenceLocation[] = [];
  let count = 0;

  for (const { characterId, characterName, doc } of docs) {
    const categoryById = new Map(doc.categories.map((category) => [category.id, category]));
    for (const element of doc.elements) {
      if (element.type !== 'termCard' || element.termId !== termId) continue;
      count += 1;
      const containers = containersOfElement(doc, element.id);
      if (containers.length === 0) {
        references.push({
          characterId,
          characterName,
          categoryId: null,
          categoryName: null,
          containerId: null,
          containerTitle: null,
          elementId: element.id,
        });
        continue;
      }
      for (const container of containers) {
        const category = container.categoryId ? categoryById.get(container.categoryId) : undefined;
        references.push({
          characterId,
          characterName,
          categoryId: category?.id ?? null,
          categoryName: category?.name ?? null,
          containerId: container.id,
          containerTitle: container.title,
          elementId: element.id,
        });
      }
    }
  }

  const collator = new Intl.Collator('zh-Hans-CN');
  references.sort(
    (a, b) =>
      collator.compare(a.characterName, b.characterName) ||
      collator.compare(a.categoryName ?? '', b.categoryName ?? '') ||
      collator.compare(a.containerTitle ?? '', b.containerTitle ?? '') ||
      collator.compare(a.elementId, b.elementId),
  );

  return { count, references };
}

/** 空词条：没有一句话、也没有要点（01 §9.3）。 */
export function termIsEmpty(term: Pick<Term, 'summary' | 'points'>): boolean {
  return term.summary.trim() === '' && term.points.every((point) => point.trim() === '');
}

/* ------------------------------------------------------------------ */
/* 7. 报告排序                                                         */
/* ------------------------------------------------------------------ */

/** 报告内元素排序（A8）：y 升序；纵向差 ≤ 32 视为同一行，行内按 x 升序。 */
export function sortElementsForReport(
  elements: readonly CanvasElement[],
  rowThreshold: number = REPORT_ROW_THRESHOLD,
): CanvasElement[] {
  const sorted = elements.slice().sort((a, b) => a.y - b.y || a.x - b.x);
  const rows: CanvasElement[][] = [];
  for (const element of sorted) {
    const currentRow = rows[rows.length - 1];
    if (currentRow && Math.abs(element.y - currentRow[0].y) <= rowThreshold) {
      currentRow.push(element);
    } else {
      rows.push([element]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

/* ------------------------------------------------------------------ */
/* 8. 点在容器内                                                       */
/* ------------------------------------------------------------------ */

const EPSILON = 1e-9;

function pointOnSegment(point: Point, start: Point, end: Point): boolean {
  const cross = (point.y - start.y) * (end.x - start.x) - (point.x - start.x) * (end.y - start.y);
  if (Math.abs(cross) > EPSILON) return false;
  const dot = (point.x - start.x) * (end.x - start.x) + (point.y - start.y) * (end.y - start.y);
  if (dot < -EPSILON) return false;
  const squaredLength = (end.x - start.x) ** 2 + (end.y - start.y) ** 2;
  return dot <= squaredLength + EPSILON;
}

function pointInPolygon(point: Point, points: readonly Point[]): boolean {
  if (points.length < 3) return false;
  for (let index = 0; index < points.length; index += 1) {
    const next = (index + 1) % points.length;
    if (pointOnSegment(point, points[index], points[next])) return true;
  }
  let inside = false;
  for (let index = 0, previous = points.length - 1; index < points.length; previous = index, index += 1) {
    const a = points[index];
    const b = points[previous];
    const straddles = a.y > point.y !== b.y > point.y;
    if (!straddles) continue;
    const crossX = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
    if (point.x < crossX) inside = !inside;
  }
  return inside;
}

/** 点是否在容器内，含边界；矩形与自由多边形都支持（R14-8，供 P2 自动关联）。 */
export function pointInContainer(point: Point, container: Container): boolean {
  const shape = container.shape;
  if (shape.kind === 'rect') {
    return (
      point.x >= shape.x &&
      point.x <= shape.x + shape.width &&
      point.y >= shape.y &&
      point.y <= shape.y + shape.height
    );
  }
  return pointInPolygon(point, shape.points);
}

/** 新建容器时自动关联的判定：元素中心点在容器内（01 §6.4，只在建容器那一刻调用）。 */
export function elementsCenterInside(
  container: Container,
  elements: readonly CanvasElement[],
): CanvasElement[] {
  return elements.filter((element) => {
    const center = elementCenter(element);
    if (!pointInContainer(center, container)) return false;
    return !container.elementIds.includes(element.id);
  });
}

/* ------------------------------------------------------------------ */
/* 9. 包围盒                                                           */
/* ------------------------------------------------------------------ */

export function isImageElement(element: CanvasElement): element is ImageElement {
  return element.type === 'image';
}

export function isTextElement(element: CanvasElement): element is TextElement {
  return element.type === 'text';
}

export function isArrowElement(element: CanvasElement): element is ArrowElement {
  return element.type === 'arrow';
}

export function isTermCardElement(element: CanvasElement): element is TermCardElement {
  return element.type === 'termCard';
}

/** 元素包围盒；箭头按两个端点计算，其余按 x/y/宽高。 */
export function elementBounds(element: CanvasElement): Bounds {
  if (isArrowElement(element)) {
    const x = Math.min(element.start.x, element.end.x);
    const y = Math.min(element.start.y, element.end.y);
    return {
      x,
      y,
      width: Math.abs(element.end.x - element.start.x),
      height: Math.abs(element.end.y - element.start.y),
    };
  }
  return {
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
  };
}

export function elementCenter(element: CanvasElement): Point {
  const bounds = elementBounds(element);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

/** 全部元素的包围盒；没有元素返回 null（供「显示全部」与报告使用）。 */
export function boundsOfElements(elements: readonly CanvasElement[]): Bounds | null {
  if (elements.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const element of elements) {
    const bounds = elementBounds(element);
    minX = Math.min(minX, bounds.x);
    minY = Math.min(minY, bounds.y);
    maxX = Math.max(maxX, bounds.x + bounds.width);
    maxY = Math.max(maxY, bounds.y + bounds.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

/** 容器的包围盒。 */
export function containerBounds(container: Container): Bounds {
  const shape = container.shape;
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

/* ------------------------------------------------------------------ */
/* 10. 角色摘要                                                        */
/* ------------------------------------------------------------------ */

/** 实际生效的封面：显式封面是存在的图片则用它，否则取最靠左上角的图片（01 §8.1）。 */
export function effectiveCoverElement(
  meta: Pick<CharacterMeta, 'coverElementId'>,
  doc: Pick<CanvasDoc, 'elements'>,
): ImageElement | null {
  if (meta.coverElementId) {
    const explicit = doc.elements.find(
      (element) => element.id === meta.coverElementId && element.type === 'image',
    );
    if (explicit && explicit.type === 'image') return explicit;
  }
  const images = doc.elements
    .filter(isImageElement)
    .slice()
    .sort((a, b) => a.y - b.y || a.x - b.x);
  return images[0] ?? null;
}

/** 收藏品摘要统计（R14-10、R3、06 §6.1）：服装/动作数、类别数、总进度、未归档数、品类、封面。 */
export function summarizeCharacter(
  meta: CharacterMeta,
  doc: CanvasDoc,
  kindName?: string,
): CharacterSummary {
  const kindId = meta.kindId ?? 'character';
  // v3：以 kindId 判定类别归属；旧数据没有 kindId 时回退旧 kind，保证升级前后数字一致。
  const outfitCount = doc.categories.filter(
    (category) => categoryKindId(category) === 'outfit',
  ).length;
  const actionCount = doc.categories.filter(
    (category) => categoryKindId(category) === 'action',
  ).length;
  const cover = effectiveCoverElement(meta, doc);
  return {
    id: meta.id,
    kindId,
    kindName: kindName ?? defaultKindName(kindId),
    name: meta.name,
    source: meta.source,
    tags: meta.tags,
    summary: meta.summary,
    coverElementId: cover?.id ?? null,
    coverUrl: cover ? characterImageUrl(meta.id, cover.fileName) : null,
    createdAt: meta.createdAt,
    updatedAt: meta.updatedAt,
    outfitCount,
    actionCount,
    categoryCount: doc.categories.length,
    progress: characterProgress(doc.categories),
    unarchivedCount: unarchivedElements(doc).length,
    elementCount: doc.elements.length,
  };
}

/* ------------------------------------------------------------------ */
/* 排序与查找的常用助手                                                */
/* ------------------------------------------------------------------ */

function compareByOrderThenTitle(a: Container, b: Container): number {
  return a.order - b.order || a.title.localeCompare(b.title, 'zh-Hans-CN');
}

/** 类别按章序排列（报告章序）。 */
export function sortCategories(categories: readonly Category[]): Category[] {
  return categories.slice().sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

/** 启用类别按章序排列（停用不进报告，01 §6.2）。 */
export function activeCategoriesInOrder(categories: readonly Category[]): Category[] {
  return sortCategories(categories.filter((category) => !category.disabled));
}

/** 容器按节序排列。 */
export function sortContainers(containers: readonly Container[]): Container[] {
  return containers.slice().sort(compareByOrderThenTitle);
}

export function findCategory(doc: Pick<CanvasDoc, 'categories'>, categoryId: string): Category | undefined {
  return doc.categories.find((category) => category.id === categoryId);
}

export function findContainer(doc: Pick<CanvasDoc, 'containers'>, containerId: string): Container | undefined {
  return doc.containers.find((container) => container.id === containerId);
}

export function findElement(doc: Pick<CanvasDoc, 'elements'>, elementId: string): CanvasElement | undefined {
  return doc.elements.find((element) => element.id === elementId);
}

/** 颜色编号收敛到 0–7，避免数据被写坏后越界。 */
export function normalizeColorIndex(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value);
  if (rounded < 0) return 0;
  if (rounded >= CONTAINER_COLOR_COUNT) return CONTAINER_COLOR_COUNT - 1;
  return rounded;
}
