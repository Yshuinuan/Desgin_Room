/**
 * 画布纯逻辑（P1）：坐标、包围盒、吸附、缩放、层级、复制、删除、箭头跟随。
 *
 * 这一层不依赖 React / DOM / store，事件处理器和命令层共用；单测直接覆盖。
 * 坐标一律是画布坐标（与视口无关，01 §5.4）。
 */

import { elementBounds, normalizeColorIndex } from '../../../shared/domain';
import { createId } from '../../../shared/ids';
import type {
  ArrowElement,
  Bounds,
  CanvasElement,
  Container,
  ElementBase,
  ImageElement,
  Point,
  TermCardElement,
  TextElement,
} from '../../../shared/types';

/** 元素最小尺寸（画布单位）。图片规则要求 ≥16×16。 */
export const MIN_ELEMENT_SIZE = 16;
/** 复制 / 粘贴的偏移（画布单位，R7）。 */
export const COPY_OFFSET = 16;
/** 文本块最大宽度（R2）。 */
export const TEXT_MAX_WIDTH = 520;
/** 文本块最小宽度。 */
export const TEXT_MIN_WIDTH = 48;
/** 图片初始尺寸上限：当前可见区域的 80%（R1）。 */
export const IMAGE_VIEWPORT_RATIO = 0.8;
/** 箭头端点吸附阈值：12 屏幕像素（R3），调用方按 12 / scale 换成画布单位。 */
export const SNAP_SCREEN_PX = 12;
/** 箭头命中区：不小于 12 屏幕像素（P1b R1）。 */
export const ARROW_HIT_SCREEN_PX = 14;
/** 箭头默认线宽 / 颜色（P1b R3、R4）。 */
export const DEFAULT_ARROW_STROKE_WIDTH = 2.5;
export const DEFAULT_ARROW_COLOR_INDEX = 4;
export const ARROW_STROKE_MIN = 1;
export const ARROW_STROKE_MAX = 6;
/** 检查器三档线宽。 */
export const ARROW_STROKE_PRESETS: readonly number[] = [1.5, 2.5, 4];
/** 「显示全部」等场景把零尺寸元素也纳入考虑。 */
const EPSILON = 1e-9;

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const ALL_RESIZE_HANDLES: readonly ResizeHandle[] = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
];

/** 文本只改宽度（高度按换行重算），所以不出现上下边中点把手。 */
export const TEXT_RESIZE_HANDLES: readonly ResizeHandle[] = ['nw', 'ne', 'e', 'se', 'sw', 'w'];

export type LayerOperation = 'front' | 'back' | 'up' | 'down';

/** 对元素的临时改写，用于拖动 / 缩放过程中的预览；值 undefined 表示不改。 */
export interface ElementPatch {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  start?: Point;
  end?: Point;
  startElementId?: string | null;
  endElementId?: string | null;
  label?: string;
  text?: string;
}

export type ElementPatchMap = Map<string, ElementPatch>;

/* ------------------------------------------------------------------ */
/* 基础几何                                                            */
/* ------------------------------------------------------------------ */

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function finite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function point(x: number, y: number): Point {
  return { x: finite(x), y: finite(y) };
}

export function pointsEqual(a: Point, b: Point): boolean {
  return a.x === b.x && a.y === b.y;
}

export function rectFromPoints(a: Point, b: Point): Bounds {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** 两个包围盒是否相交（含边界；零宽/零高的箭头包围盒也适用）。 */
export function boundsIntersect(a: Bounds, b: Bounds, margin = 0): boolean {
  return (
    a.x - margin <= b.x + b.width + EPSILON &&
    a.x + a.width + margin >= b.x - EPSILON &&
    a.y - margin <= b.y + b.height + EPSILON &&
    a.y + a.height + margin >= b.y - EPSILON
  );
}

export function boundsUnion(bounds: readonly Bounds[]): Bounds | null {
  if (bounds.length === 0) return null;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const boundsItem of bounds) {
    minX = Math.min(minX, boundsItem.x);
    minY = Math.min(minY, boundsItem.y);
    maxX = Math.max(maxX, boundsItem.x + boundsItem.width);
    maxY = Math.max(maxY, boundsItem.y + boundsItem.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function elementById(
  elements: readonly CanvasElement[],
  elementId: string,
): CanvasElement | undefined {
  return elements.find((element) => element.id === elementId);
}

/** 箭头包围盒由两个端点决定；其余元素直接用 x/y/width/height。 */
export function boundsOf(element: CanvasElement): Bounds {
  return elementBounds(element);
}

/** 由 start/end 反推箭头的 x/y/width/height，保持与 domain 的包围盒口径一致。 */
export function withArrowGeometry(arrow: ArrowElement): ArrowElement {
  const bounds = elementBounds(arrow);
  return { ...arrow, x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
}

/** 端点相对元素包围盒的归一化位置（用于被绑元素移动 / 缩放后跟随）。 */
export function endpointFactors(bounds: Bounds, end: Point): { u: number; v: number } {
  const u = bounds.width > 0 ? clamp((end.x - bounds.x) / bounds.width, 0, 1) : 0.5;
  const v = bounds.height > 0 ? clamp((end.y - bounds.y) / bounds.height, 0, 1) : 0.5;
  return { u, v };
}

export function applyFactors(bounds: Bounds, factors: { u: number; v: number }): Point {
  return { x: bounds.x + factors.u * bounds.width, y: bounds.y + factors.v * bounds.height };
}

/** 箭头三角箭头的三个顶点（画布坐标）。 */
export function arrowHeadPoints(start: Point, end: Point, length = 10, width = 8): Point[] {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const magnitude = Math.hypot(dx, dy);
  if (magnitude <= EPSILON) return [];
  const ux = dx / magnitude;
  const uy = dy / magnitude;
  const baseX = end.x - ux * length;
  const baseY = end.y - uy * length;
  const half = width / 2;
  return [
    { x: end.x, y: end.y },
    { x: baseX - uy * half, y: baseY + ux * half },
    { x: baseX + uy * half, y: baseY - ux * half },
  ];
}

/* ------------------------------------------------------------------ */
/* 箭头样式与兼容                                                      */
/* ------------------------------------------------------------------ */

/** 旧数据可能没有 strokeWidth；缺省 / 非法按 2.5，范围内保留，越界 clamp。 */
export function normalizeArrowStrokeWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_ARROW_STROKE_WIDTH;
  }
  return Math.min(ARROW_STROKE_MAX, Math.max(ARROW_STROKE_MIN, value));
}

/** 旧数据可能没有 colorIndex；缺省 / 非法按 4，越界 clamp 到 0–7。 */
export function normalizeArrowColorIndex(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_ARROW_COLOR_INDEX;
  }
  return normalizeColorIndex(value);
}

/** 箭头头部随线宽适度放大：2.5 时约 13 × 10 画布单位。 */
export function arrowHeadMetrics(strokeWidth: unknown): { length: number; width: number } {
  const width = normalizeArrowStrokeWidth(strokeWidth);
  return { length: 8 + width * 2, width: 5 + width * 2 };
}

export interface ArrowStyleUpdate {
  strokeWidth?: number;
  colorIndex?: number;
}

/** 改箭头粗细 / 颜色；值先 normalize，未变化时保持原数组引用（不产生多余撤销步）。 */
export function buildArrowStyleResult(
  elements: readonly CanvasElement[],
  arrowId: string,
  update: ArrowStyleUpdate,
): CanvasElement[] {
  let changed = false;
  const next = elements.map((element) => {
    if (element.id !== arrowId || element.type !== 'arrow') return element;
    const currentStroke = normalizeArrowStrokeWidth(element.strokeWidth);
    const currentColor = normalizeArrowColorIndex(element.colorIndex);
    const strokeWidth =
      update.strokeWidth === undefined
        ? currentStroke
        : normalizeArrowStrokeWidth(update.strokeWidth);
    const colorIndex =
      update.colorIndex === undefined
        ? currentColor
        : normalizeArrowColorIndex(update.colorIndex);
    if (strokeWidth === currentStroke && colorIndex === currentColor) return element;
    changed = true;
    return { ...element, strokeWidth, colorIndex };
  });
  return changed ? next : (elements as CanvasElement[]);
}

/* ------------------------------------------------------------------ */
/* 箭头跟随                                                            */
/* ------------------------------------------------------------------ */

/**
 * 被绑元素移动 / 缩放后，让绑定它的箭头端点跟着走。
 *
 * `changedIds` 是几何发生变化、且没有自身端点的元素；`beforeById` 是变化前的元素快照。
 * 归一化端点位置保证「左边缘上的点仍在左边缘」，不要求箭头端点精确落在旧边缘。
 */
export function rebindBoundArrows(
  elements: readonly CanvasElement[],
  changedIds: ReadonlySet<string>,
  beforeById: ReadonlyMap<string, CanvasElement>,
): CanvasElement[] {
  if (changedIds.size === 0) return elements as CanvasElement[];
  const nextById = new Map(elements.map((element) => [element.id, element]));
  let changed = false;
  const result = elements.map((element) => {
    if (element.type !== 'arrow' || changedIds.has(element.id)) return element;
    let arrow = element;
    let dirty = false;
    const bindings: Array<['start' | 'end', string | null]> = [
      ['start', element.startElementId],
      ['end', element.endElementId],
    ];
    for (const [side, boundId] of bindings) {
      if (!boundId || !changedIds.has(boundId)) continue;
      const before = beforeById.get(boundId);
      const next = nextById.get(boundId);
      if (!before || !next) continue;
      const factors = endpointFactors(elementBounds(before), side === 'start' ? arrow.start : arrow.end);
      const nextPoint = applyFactors(elementBounds(next), factors);
      arrow = {
        ...arrow,
        [side]: nextPoint,
      };
      dirty = true;
    }
    if (!dirty) return element;
    changed = true;
    return withArrowGeometry(arrow);
  });
  return changed ? result : (elements as CanvasElement[]);
}

function isGeometryPatch(patch: ElementPatch): boolean {
  return (
    patch.x !== undefined ||
    patch.y !== undefined ||
    patch.width !== undefined ||
    patch.height !== undefined ||
    patch.start !== undefined ||
    patch.end !== undefined
  );
}

function applyPatch(element: CanvasElement, patch: ElementPatch): CanvasElement {
  if (element.type === 'arrow') {
    let arrow: ArrowElement = element;
    if (patch.start || patch.end || patch.x !== undefined || patch.y !== undefined) {
      // 箭头的位置由端点决定；x/y/width/height 只是派生字段。
      const dx = patch.x !== undefined ? patch.x - element.x : 0;
      const dy = patch.y !== undefined ? patch.y - element.y : 0;
      arrow = {
        ...arrow,
        start: patch.start ?? point(arrow.start.x + dx, arrow.start.y + dy),
        end: patch.end ?? point(arrow.end.x + dx, arrow.end.y + dy),
      };
    }
    if (patch.startElementId !== undefined) arrow.startElementId = patch.startElementId;
    if (patch.endElementId !== undefined) arrow.endElementId = patch.endElementId;
    if (patch.label !== undefined) arrow.label = patch.label;
    return withArrowGeometry(arrow);
  }
  let next = element;
  if (
    patch.x !== undefined ||
    patch.y !== undefined ||
    patch.width !== undefined ||
    patch.height !== undefined
  ) {
    next = {
      ...next,
      x: patch.x ?? next.x,
      y: patch.y ?? next.y,
      width: patch.width ?? next.width,
      height: patch.height ?? next.height,
    };
  }
  if (next.type === 'text' && patch.text !== undefined) {
    next = { ...next, text: patch.text };
  }
  return next;
}

/**
 * 生成一帧预览（拖动 / 缩放 / 拖端点时用）：只克隆真正被改到的元素，
 * 未变化的元素保持原引用，便于 React.memo 跳过重渲染。
 */
export function applyPatches(
  elements: readonly CanvasElement[],
  patches: ElementPatchMap,
): CanvasElement[] {
  if (patches.size === 0) return elements as CanvasElement[];
  const beforeById = new Map(elements.map((element) => [element.id, element]));
  const changedGeometry = new Set<string>();
  let any = false;
  const patched = elements.map((element) => {
    const patch = patches.get(element.id);
    if (!patch) return element;
    any = true;
    if (isGeometryPatch(patch)) changedGeometry.add(element.id);
    return applyPatch(element, patch);
  });
  if (!any) return elements as CanvasElement[];
  return rebindBoundArrows(patched, changedGeometry, beforeById);
}

/* ------------------------------------------------------------------ */
/* 移动 / 缩放                                                         */
/* ------------------------------------------------------------------ */

export function movePatches(
  elements: readonly CanvasElement[],
  elementIds: readonly string[],
  dx: number,
  dy: number,
): ElementPatchMap {
  const patches: ElementPatchMap = new Map();
  const ids = new Set(elementIds);
  for (const element of elements) {
    if (!ids.has(element.id)) continue;
    if (element.type === 'arrow') {
      patches.set(element.id, {
        start: point(element.start.x + dx, element.start.y + dy),
        end: point(element.end.x + dx, element.end.y + dy),
      });
    } else {
      patches.set(element.id, { x: element.x + dx, y: element.y + dy });
    }
  }
  return patches;
}

function pointInsideBounds(target: Point, bounds: Bounds): boolean {
  return (
    target.x >= bounds.x - EPSILON &&
    target.x <= bounds.x + bounds.width + EPSILON &&
    target.y >= bounds.y - EPSILON &&
    target.y <= bounds.y + bounds.height + EPSILON
  );
}

/**
 * 整体移动箭头后的绑定收敛（P1b R1）：
 * 端点仍在被绑元素包围盒内（含边界）就保留绑定，离开则解除该端绑定。
 * 只处理本次被移动的箭头；被移动元素的箭头端点由 rebindBoundArrows 跟随，不受影响。
 */
export function settleArrowBindingsAfterMove(
  elements: readonly CanvasElement[],
  movedIds: readonly string[],
): CanvasElement[] {
  const moved = new Set(movedIds);
  if (moved.size === 0) return elements as CanvasElement[];
  const byId = new Map(elements.map((element) => [element.id, element]));
  let changed = false;
  const result = elements.map((element) => {
    if (element.type !== 'arrow' || !moved.has(element.id)) return element;
    let arrow = element;
    let dirty = false;
    const sides: Array<['start' | 'end', string | null]> = [
      ['start', element.startElementId],
      ['end', element.endElementId],
    ];
    for (const [side, boundId] of sides) {
      if (!boundId) continue;
      const bound = byId.get(boundId);
      const inside = bound
        ? pointInsideBounds(side === 'start' ? arrow.start : arrow.end, elementBounds(bound))
        : false;
      if (inside) continue;
      arrow =
        side === 'start'
          ? { ...arrow, startElementId: null }
          : { ...arrow, endElementId: null };
      dirty = true;
    }
    if (!dirty) return element;
    changed = true;
    return arrow;
  });
  return changed ? result : (elements as CanvasElement[]);
}

export function buildMoveResult(
  elements: readonly CanvasElement[],
  elementIds: readonly string[],
  dx: number,
  dy: number,
): CanvasElement[] {
  if (elementIds.length === 0 || (!dx && !dy)) return elements as CanvasElement[];
  const patched = applyPatches(elements, movePatches(elements, elementIds, dx, dy));
  return settleArrowBindingsAfterMove(patched, elementIds);
}

export interface ResizeBoundsOptions {
  minSize?: number;
  /** 文本只能改宽度（高度按换行重算），此时忽略纵向拖动。 */
  widthOnly?: boolean;
}

/**
 * 按把手方向计算新包围盒。角点等比缩放（图片 / 词条卡），边中点单向；
 * 文本使用 widthOnly 只改宽度；所有方向都夹到最小尺寸，不翻转。
 */
export function resizeBounds(
  original: Bounds,
  handle: ResizeHandle,
  delta: Point,
  options: ResizeBoundsOptions = {},
): Bounds {
  const minSize = Math.max(1, options.minSize ?? MIN_ELEMENT_SIZE);
  const dx = finite(delta.x);
  const dy = finite(delta.y);
  const east = handle.includes('e');
  const west = handle.includes('w');
  const south = handle.includes('s');
  const north = handle.includes('n');

  if (options.widthOnly) {
    if (east) {
      const width = Math.max(minSize, original.width + dx);
      return { x: original.x, y: original.y, width, height: original.height };
    }
    if (west) {
      const width = Math.max(minSize, original.width - dx);
      return {
        x: original.x + original.width - width,
        y: original.y,
        width,
        height: original.height,
      };
    }
    return { ...original };
  }

  const isCorner = (east || west) && (south || north);
  if (isCorner && original.width > 0 && original.height > 0) {
    const rawWidth = original.width + (east ? dx : -dx);
    const rawHeight = original.height + (south ? dy : -dy);
    const scaleByWidth = rawWidth / original.width;
    const scaleByHeight = rawHeight / original.height;
    // 用位移较大的方向决定比例，避免鼠标斜拖时比例抖动。
    let scale =
      Math.abs(dx) >= Math.abs(dy) && Number.isFinite(scaleByWidth)
        ? scaleByWidth
        : scaleByHeight;
    if (!Number.isFinite(scale) || scale <= 0) scale = 1;
    const minScale = Math.max(minSize / original.width, minSize / original.height);
    scale = Math.max(scale, minScale);
    const width = original.width * scale;
    const height = original.height * scale;
    return {
      x: east ? original.x : original.x + original.width - width,
      y: south ? original.y : original.y + original.height - height,
      width,
      height,
    };
  }

  let x = original.x;
  let y = original.y;
  let width = original.width;
  let height = original.height;
  if (east) width = Math.max(minSize, width + dx);
  if (west) {
    width = Math.max(minSize, width - dx);
    x = original.x + original.width - width;
  }
  if (south) height = Math.max(minSize, height + dy);
  if (north) {
    height = Math.max(minSize, height - dy);
    y = original.y + original.height - height;
  }
  return { x, y, width, height };
}

/** 把 `bounds` 写到某个元素上，同时让绑定它的箭头跟随。 */
export function buildResizeResult(
  elements: readonly CanvasElement[],
  elementId: string,
  next: Bounds,
): CanvasElement[] {
  const width = Math.max(MIN_ELEMENT_SIZE, finite(next.width, MIN_ELEMENT_SIZE));
  const height = Math.max(MIN_ELEMENT_SIZE, finite(next.height, MIN_ELEMENT_SIZE));
  const patch: ElementPatch = {
    x: finite(next.x),
    y: finite(next.y),
    width,
    height,
  };
  const patches: ElementPatchMap = new Map([[elementId, patch]]);
  return applyPatches(elements, patches);
}

/* ------------------------------------------------------------------ */
/* 箭头端点                                                            */
/* ------------------------------------------------------------------ */

export interface SnapResult {
  point: Point;
  elementId: string;
  bounds: Bounds;
  distance: number;
}

function closestPointOnRect(target: Point, bounds: Bounds): { point: Point; distance: number } {
  const left = bounds.x;
  const right = bounds.x + bounds.width;
  const top = bounds.y;
  const bottom = bounds.y + bounds.height;
  const inside =
    target.x >= left - EPSILON &&
    target.x <= right + EPSILON &&
    target.y >= top - EPSILON &&
    target.y <= bottom + EPSILON;

  if (!inside) {
    const x = clamp(target.x, left, right);
    const y = clamp(target.y, top, bottom);
    return { point: { x, y }, distance: Math.hypot(target.x - x, target.y - y) };
  }

  const candidates: Array<{ point: Point; distance: number }> = [
    { point: { x: left, y: target.y }, distance: target.x - left },
    { point: { x: right, y: target.y }, distance: right - target.x },
    { point: { x: target.x, y: top }, distance: target.y - top },
    { point: { x: target.x, y: bottom }, distance: bottom - target.y },
  ];
  let best = candidates[0];
  for (const candidate of candidates) {
    if (candidate.distance < best.distance) best = candidate;
  }
  return best;
}

/**
 * 找吸附目标：只吸附图片 / 文本 / 词条卡（箭头不作为目标，避免级联绑定）。
 *
 * P1b R2：
 * - 指针落在元素包围盒内部（含边界）时直接绑定，端点取指针位置，distance 记为 0；
 * - 外部 12 屏幕像素内仍吸附到最近边缘；
 * - 内部候选优先于外部候选；同类候选按距离近、z 高选择（重叠元素取顶层）。
 * `threshold` 是画布单位（调用方用 12 / scale 换算）。
 */
export function findSnapTarget(
  target: Point,
  elements: readonly CanvasElement[],
  threshold: number,
  excludeIds: ReadonlySet<string> = new Set(),
): SnapResult | null {
  if (!(threshold > 0)) return null;
  let best: SnapResult | null = null;
  let bestInside = false;
  let bestZ = Number.NEGATIVE_INFINITY;
  for (const element of elements) {
    if (element.type === 'arrow' || excludeIds.has(element.id)) continue;
    const bounds = elementBounds(element);
    if (bounds.width <= 0 && bounds.height <= 0) continue;

    const inside = pointInsideBounds(target, bounds);
    const closest = inside
      ? { point: { x: target.x, y: target.y }, distance: 0 }
      : closestPointOnRect(target, bounds);
    if (!inside && closest.distance > threshold) continue;

    let better = false;
    if (!best) {
      better = true;
    } else if (inside !== bestInside) {
      better = inside;
    } else if (inside) {
      better = element.z >= bestZ;
    } else {
      better =
        closest.distance < best.distance - EPSILON ||
        (Math.abs(closest.distance - best.distance) <= EPSILON && element.z >= bestZ);
    }
    if (!better) continue;
    best = {
      point: closest.point,
      elementId: element.id,
      bounds,
      distance: closest.distance,
    };
    bestInside = inside;
    bestZ = element.z;
  }
  return best;
}

/** 拖端点：point 为吸附后的点，snapElementId 为 null 表示解除绑定。 */
export function buildEndpointResult(
  elements: readonly CanvasElement[],
  arrowId: string,
  side: 'start' | 'end',
  nextPoint: Point,
  snapElementId: string | null,
): CanvasElement[] {
  const arrow = elements.find((element) => element.id === arrowId);
  if (!arrow || arrow.type !== 'arrow') return elements as CanvasElement[];
  const bindingId = snapElementId === arrowId ? null : snapElementId;
  const patch: ElementPatch = {
    [side]: point(nextPoint.x, nextPoint.y),
    [side === 'start' ? 'startElementId' : 'endElementId']: bindingId,
  };
  return applyPatches(elements, new Map([[arrowId, patch]]));
}

export function buildArrowLabelResult(
  elements: readonly CanvasElement[],
  arrowId: string,
  label: string,
): CanvasElement[] {
  return elements.map((element) =>
    element.id === arrowId && element.type === 'arrow' ? { ...element, label } : element,
  );
}

/* ------------------------------------------------------------------ */
/* 删除 / 复制 / 层级                                                  */
/* ------------------------------------------------------------------ */

export interface DeleteResult {
  elements: CanvasElement[];
  containers: Container[];
}

/**
 * 删除元素（R7、00-总览 A9）：
 * - 箭头保留，解除指向被删元素的绑定；
 * - 容器只解关联，不删除容器；
 * - 元素本身移除。
 */
export function buildDeleteResult(
  elements: readonly CanvasElement[],
  containers: readonly Container[],
  elementIds: readonly string[],
): DeleteResult {
  const removing = new Set(elementIds);
  if (removing.size === 0) {
    return { elements: elements as CanvasElement[], containers: containers as Container[] };
  }
  const nextElements: CanvasElement[] = [];
  for (const element of elements) {
    if (removing.has(element.id)) continue;
    if (element.type === 'arrow') {
      const startRemoved = element.startElementId !== null && removing.has(element.startElementId);
      const endRemoved = element.endElementId !== null && removing.has(element.endElementId);
      if (startRemoved || endRemoved) {
        nextElements.push({
          ...element,
          startElementId: startRemoved ? null : element.startElementId,
          endElementId: endRemoved ? null : element.endElementId,
        });
        continue;
      }
    }
    nextElements.push(element);
  }
  const nextContainers = containers.map((container) => {
    if (!container.elementIds.some((elementId) => removing.has(elementId))) return container;
    return {
      ...container,
      elementIds: container.elementIds.filter((elementId) => !removing.has(elementId)),
    };
  });
  return { elements: nextElements, containers: nextContainers };
}

/**
 * 复制 / 粘贴：新 id、偏移 16、z 放到最上层；两端都在复制源里时绑定重映射到副本。
 * `sources` 直接给元素快照（剪贴板场景：原件可能已被删除）。
 */
export function duplicateElements(
  elements: readonly CanvasElement[],
  sources: readonly CanvasElement[],
  offset = COPY_OFFSET,
  idFactory: () => string = () => createId(12),
): { elements: CanvasElement[]; copies: CanvasElement[] } {
  const selected = sources.slice().sort((a, b) => a.z - b.z);
  if (selected.length === 0) return { elements: elements as CanvasElement[], copies: [] };

  const maxZ = elements.reduce((max, element) => Math.max(max, element.z), 0);
  const idMap = new Map<string, string>();
  for (const element of selected) idMap.set(element.id, idFactory());

  const copies: CanvasElement[] = selected.map((element, index) => {
    const nextBase: ElementBase = {
      id: idMap.get(element.id) as string,
      type: element.type,
      x: element.x + offset,
      y: element.y + offset,
      width: element.width,
      height: element.height,
      z: maxZ + index + 1,
    };
    if (element.type === 'arrow') {
      const startElementId =
        element.startElementId && idMap.has(element.startElementId)
          ? (idMap.get(element.startElementId) as string)
          : null;
      const endElementId =
        element.endElementId && idMap.has(element.endElementId)
          ? (idMap.get(element.endElementId) as string)
          : null;
      return withArrowGeometry({
        ...nextBase,
        type: 'arrow',
        start: { x: element.start.x + offset, y: element.start.y + offset },
        end: { x: element.end.x + offset, y: element.end.y + offset },
        label: element.label,
        startElementId,
        endElementId,
        strokeWidth: normalizeArrowStrokeWidth(element.strokeWidth),
        colorIndex: normalizeArrowColorIndex(element.colorIndex),
      });
    }
    if (element.type === 'image') {
      return {
        ...nextBase,
        type: 'image',
        fileName: element.fileName,
        originalName: element.originalName,
        pixelWidth: element.pixelWidth,
        pixelHeight: element.pixelHeight,
        byteSize: element.byteSize,
      } satisfies ImageElement;
    }
    if (element.type === 'text') {
      return {
        ...nextBase,
        type: 'text',
        text: element.text,
        size: element.size,
        bold: element.bold,
        color: element.color,
      } satisfies TextElement;
    }
    return {
      ...nextBase,
      type: 'termCard',
      termId: element.termId,
    } satisfies TermCardElement;
  });

  return { elements: [...elements, ...copies], copies };
}

/** 按 id 从当前画布取复制源（复制后原件被删时请用 `duplicateElements` 直接传快照）。 */
export function buildDuplicateResult(
  elements: readonly CanvasElement[],
  elementIds: readonly string[],
  offset = COPY_OFFSET,
  idFactory: () => string = () => createId(12),
): { elements: CanvasElement[]; copies: CanvasElement[] } {
  const selected = elements.filter((element) => elementIds.includes(element.id));
  return duplicateElements(elements, selected, offset, idFactory);
}

function reorderForLayer(
  order: readonly string[],
  selected: ReadonlySet<string>,
  operation: LayerOperation,
): string[] {
  if (operation === 'front') {
    return [...order.filter((id) => !selected.has(id)), ...order.filter((id) => selected.has(id))];
  }
  if (operation === 'back') {
    return [...order.filter((id) => selected.has(id)), ...order.filter((id) => !selected.has(id))];
  }
  const next = order.slice();
  if (operation === 'up') {
    for (let index = next.length - 2; index >= 0; index -= 1) {
      if (selected.has(next[index]) && !selected.has(next[index + 1])) {
        [next[index], next[index + 1]] = [next[index + 1], next[index]];
      }
    }
    return next;
  }
  for (let index = 1; index < next.length; index += 1) {
    if (selected.has(next[index]) && !selected.has(next[index - 1])) {
      [next[index], next[index - 1]] = [next[index - 1], next[index]];
    }
  }
  return next;
}

/**
 * 层级操作：按当前 z 升序排出层序，再把选中元素整体上移 / 下移 / 置顶 / 置底；
 * 若层序发生变化，把 z 重新写成连续的 1..N，保证持久化后顺序稳定。
 */
export function buildLayerResult(
  elements: readonly CanvasElement[],
  elementIds: readonly string[],
  operation: LayerOperation,
): CanvasElement[] {
  const selected = new Set(elementIds);
  if (selected.size === 0) return elements as CanvasElement[];
  const stableOrder = elements
    .map((element, index) => ({ element, index }))
    .sort((a, b) => a.element.z - b.element.z || a.index - b.index)
    .map((entry) => entry.element.id);
  const nextOrder = reorderForLayer(stableOrder, selected, operation);
  if (nextOrder.every((id, index) => id === stableOrder[index])) {
    return elements as CanvasElement[];
  }
  const zById = new Map(nextOrder.map((id, index) => [id, index + 1]));
  return elements.map((element) =>
    zById.get(element.id) === element.z ? element : { ...element, z: zById.get(element.id) as number },
  );
}

export function nextZ(elements: readonly CanvasElement[]): number {
  return elements.reduce((max, element) => Math.max(max, element.z), 0) + 1;
}

/** 词条卡默认放底层：低于画布上所有现有元素；空画布为 0。 */
export function bottomZ(elements: readonly CanvasElement[]): number {
  if (elements.length === 0) return 0;
  return elements.reduce((min, element) => Math.min(min, element.z), Number.POSITIVE_INFINITY) - 1;
}

/**
 * 拖动词条卡时，把中心点落在任一张被选词条卡包围盒内（含边界）的文本一起移动。
 * 只扩 text，不扩图片 / 箭头 / 其它词条卡；结果去重并保持原顺序。
 */
export function expandMoveIdsForTermCards(
  elements: readonly CanvasElement[],
  elementIds: readonly string[],
): string[] {
  const selected = new Set(elementIds);
  const cardBounds = elements
    .filter((element) => selected.has(element.id) && element.type === 'termCard')
    .map((element) => elementBounds(element));
  if (cardBounds.length === 0) return elementIds as string[];

  const result = [...elementIds];
  const seen = new Set(elementIds);
  for (const element of elements) {
    if (element.type !== 'text' || seen.has(element.id)) continue;
    const bounds = elementBounds(element);
    const center = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    if (!cardBounds.some((card) => pointInsideBounds(center, card))) continue;
    result.push(element.id);
    seen.add(element.id);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* 框选 / 放置 / 初始尺寸                                              */
/* ------------------------------------------------------------------ */

/** 框选：与选框相交（含边界）的元素都算，零宽箭头也适用。 */
export function findMarqueeSelection(
  elements: readonly CanvasElement[],
  bounds: Bounds,
): string[] {
  return elements
    .filter((element) => boundsIntersect(elementBounds(element), bounds))
    .map((element) => element.id);
}

/** 图片初始尺寸（R1）：原尺寸；超过当前可见区域 80% 时等比缩到 80%。 */
export function fitImageSize(
  pixelWidth: number,
  pixelHeight: number,
  visibleWidth: number,
  visibleHeight: number,
): { width: number; height: number } {
  const width = pixelWidth > 0 ? pixelWidth : 320;
  const height = pixelHeight > 0 ? pixelHeight : 240;
  let scale = 1;
  if (visibleWidth > 0 && visibleHeight > 0) {
    scale = Math.min(
      1,
      (visibleWidth * IMAGE_VIEWPORT_RATIO) / width,
      (visibleHeight * IMAGE_VIEWPORT_RATIO) / height,
    );
  }
  return {
    width: Math.max(MIN_ELEMENT_SIZE, Math.round(width * scale)),
    height: Math.max(MIN_ELEMENT_SIZE, Math.round(height * scale)),
  };
}

/**
 * 在视口中心附近找一块不重叠的位置（R1）：
 * - 先试正中心；被占则按 24 画布单位一圈圈向外找（右 / 左 / 下 / 上 / 四个斜角）；
 * - 大图在当前内容很密时可能找不到完全不重叠的位置，此时宁可允许重叠也回到中心，
 *   不能把新图放到视口外（用户会以为导入失败）。
 * 箭头很薄，不参与冲突判断。
 */
export function placeImage(
  elements: readonly CanvasElement[],
  center: Point,
  size: { width: number; height: number },
): Point {
  const step = 24;
  const gaps = elements.filter((element) => element.type !== 'arrow');
  const baseX = center.x - size.width / 2;
  const baseY = center.y - size.height / 2;
  const clashes = (x: number, y: number): boolean =>
    gaps.some((element) =>
      boundsIntersect(elementBounds(element), { x, y, width: size.width, height: size.height }, 8),
    );

  if (!clashes(baseX, baseY)) return { x: baseX, y: baseY };

  for (let ring = 1; ring <= 10; ring += 1) {
    const offsets: Array<[number, number]> = [
      [ring, 0],
      [-ring, 0],
      [0, ring],
      [0, -ring],
      [ring, ring],
      [-ring, ring],
      [ring, -ring],
      [-ring, -ring],
    ];
    for (const [dx, dy] of offsets) {
      const x = baseX + dx * step;
      const y = baseY + dy * step;
      if (!clashes(x, y)) return { x, y };
    }
  }
  return { x: baseX, y: baseY };
}

/* ------------------------------------------------------------------ */
/* 元素内容更新（文本样式 / 箭头标签）                                 */
/* ------------------------------------------------------------------ */

export interface TextUpdate {
  text?: string;
  size?: TextElement['size'];
  bold?: boolean;
  color?: TextElement['color'];
  width?: number;
  height?: number;
}

export function buildTextResult(
  elements: readonly CanvasElement[],
  elementId: string,
  update: TextUpdate,
): CanvasElement[] {
  let changed = false;
  const next = elements.map((element) => {
    if (element.id !== elementId || element.type !== 'text') return element;
    const candidate: TextElement = {
      ...element,
      ...(update.text !== undefined ? { text: update.text } : {}),
      ...(update.size !== undefined ? { size: update.size } : {}),
      ...(update.bold !== undefined ? { bold: update.bold } : {}),
      ...(update.color !== undefined ? { color: update.color } : {}),
      ...(update.width !== undefined
        ? { width: Math.max(MIN_ELEMENT_SIZE, update.width) }
        : {}),
      ...(update.height !== undefined
        ? { height: Math.max(MIN_ELEMENT_SIZE, update.height) }
        : {}),
    };
    if (
      candidate.text === element.text &&
      candidate.size === element.size &&
      candidate.bold === element.bold &&
      candidate.color === element.color &&
      candidate.width === element.width &&
      candidate.height === element.height
    ) {
      return element;
    }
    changed = true;
    return candidate;
  });
  return changed ? next : (elements as CanvasElement[]);
}

/** 测试与命令层共用的 id 生成器出口，便于单测替换。 */
export { createId };
