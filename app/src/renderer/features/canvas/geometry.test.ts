import { describe, expect, it } from 'vitest';

import type {
  ArrowElement,
  CanvasElement,
  Container,
  ImageElement,
  Point,
  TermCardElement,
  TextElement,
} from '../../../shared/types';
import {
  applyPatches,
  arrowHeadMetrics,
  arrowHeadPoints,
  boundsIntersect,
  boundsUnion,
  buildArrowLabelResult,
  buildArrowStyleResult,
  buildDeleteResult,
  buildDuplicateResult,
  buildEndpointResult,
  buildLayerResult,
  buildMoveResult,
  buildResizeResult,
  buildTextResult,
  bottomZ,
  DEFAULT_ARROW_COLOR_INDEX,
  DEFAULT_ARROW_STROKE_WIDTH,
  duplicateElements,
  expandMoveIdsForTermCards,
  findMarqueeSelection,
  findSnapTarget,
  fitImageSize,
  movePatches,
  nextZ,
  normalizeArrowColorIndex,
  normalizeArrowStrokeWidth,
  placeImage,
  rectFromPoints,
  resizeBounds,
  settleArrowBindingsAfterMove,
  withArrowGeometry,
} from './geometry';

function image(
  id: string,
  x: number,
  y: number,
  width: number,
  height: number,
  z = 1,
): ImageElement {
  return {
    id,
    type: 'image',
    x,
    y,
    width,
    height,
    z,
    fileName: `${id}.png`,
    originalName: `${id}.png`,
    pixelWidth: width,
    pixelHeight: height,
    byteSize: 1024,
  };
}

function text(id: string, x: number, y: number, width: number, height: number, z = 2): TextElement {
  return {
    id,
    type: 'text',
    x,
    y,
    width,
    height,
    z,
    text: '测试文本',
    size: 'body',
    bold: false,
    color: 'default',
  };
}

function arrow(
  id: string,
  start: Point,
  end: Point,
  z = 3,
  startElementId: string | null = null,
  endElementId: string | null = null,
  label = '',
): ArrowElement {
  return withArrowGeometry({
    id,
    type: 'arrow',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    z,
    start,
    end,
    label,
    startElementId,
    endElementId,
  });
}

function card(id: string, x: number, y: number, z = 4, termId = 'term1'): TermCardElement {
  return { id, type: 'termCard', x, y, width: 200, height: 76, z, termId };
}

function container(id: string, elementIds: string[]): Container {
  return {
    id,
    title: `容器-${id}`,
    categoryId: null,
    note: '',
    colorIndex: 0,
    order: 1,
    shape: { kind: 'rect', x: 0, y: 0, width: 100, height: 100 },
    elementIds,
  };
}

function byId(elements: CanvasElement[], id: string): CanvasElement {
  const found = elements.find((element) => element.id === id);
  if (!found) throw new Error(`元素不存在：${id}`);
  return found;
}

describe('基础几何', () => {
  it('rectFromPoints 处理反向拖动', () => {
    expect(rectFromPoints({ x: 20, y: 40 }, { x: 10, y: 5 })).toEqual({
      x: 10,
      y: 5,
      width: 10,
      height: 35,
    });
  });

  it('boundsIntersect 零宽箭头与选框也能相交', () => {
    const line = { x: 50, y: 10, width: 0, height: 100 };
    expect(boundsIntersect(line, { x: 40, y: 40, width: 20, height: 20 })).toBe(true);
    expect(boundsIntersect(line, { x: 60, y: 40, width: 20, height: 20 })).toBe(false);
  });

  it('boundsUnion 合并多个包围盒', () => {
    expect(
      boundsUnion([
        { x: 10, y: 20, width: 30, height: 40 },
        { x: -5, y: 60, width: 10, height: 10 },
      ]),
    ).toEqual({ x: -5, y: 20, width: 45, height: 50 });
    expect(boundsUnion([])).toBeNull();
  });

  it('箭头三角顶点朝向终点', () => {
    const points = arrowHeadPoints({ x: 0, y: 0 }, { x: 20, y: 0 }, 10, 8);
    expect(points[0]).toEqual({ x: 20, y: 0 });
    expect(points[1].x).toBe(10);
    expect(points[2].x).toBe(10);
  });
});

describe('移动与箭头跟随', () => {
  const imageA = image('a', 100, 100, 200, 100, 1);
  const boundArrow = arrow('arr', { x: 100, y: 150 }, { x: 400, y: 150 }, 2, 'a', null);

  it('移动图片时，绑定端点保持相对位置跟随', () => {
    const next = buildMoveResult([imageA, boundArrow], ['a'], 50, 20);
    const moved = byId(next, 'a');
    expect({ x: moved.x, y: moved.y }).toEqual({ x: 150, y: 120 });
    const movedArrow = byId(next, 'arr');
    if (movedArrow.type !== 'arrow') throw new Error('类型错误');
    expect(movedArrow.start).toEqual({ x: 150, y: 170 });
    expect(movedArrow.end).toEqual({ x: 400, y: 150 });
    expect(movedArrow.startElementId).toBe('a');
  });

  it('箭头和图片一起选中移动时不重复回弹', () => {
    const next = buildMoveResult([imageA, boundArrow], ['a', 'arr'], 10, 0);
    const movedArrow = byId(next, 'arr');
    if (movedArrow.type !== 'arrow') throw new Error('类型错误');
    expect(movedArrow.start).toEqual({ x: 110, y: 150 });
    expect(movedArrow.end).toEqual({ x: 410, y: 150 });
    expect(movedArrow.x).toBe(110);
    expect(movedArrow.width).toBe(300);
  });

  it('移动未选中元素时保持原引用（预览可 memo）', () => {
    const other = text('t', 0, 0, 100, 30, 9);
    const next = buildMoveResult([imageA, other], ['a'], 10, 10);
    expect(next.find((element) => element.id === 't')).toBe(other);
  });

  it('预览补丁只克隆被改元素并让绑定箭头跟随', () => {
    const patches = movePatches([imageA, boundArrow], ['a'], 30, 0);
    const preview = applyPatches([imageA, boundArrow], patches);
    const previewArrow = byId(preview, 'arr');
    if (previewArrow.type !== 'arrow') throw new Error('类型错误');
    expect(previewArrow.start).toEqual({ x: 130, y: 150 });
  });
});

describe('缩放与箭头跟随', () => {
  const imageA = image('a', 100, 100, 200, 100, 1);
  const edgeArrow = arrow('arr', { x: 300, y: 150 }, { x: 500, y: 150 }, 2, 'a', null);

  it('被绑图片缩放后，端点按归一化位置落在新边缘', () => {
    const next = buildResizeResult([imageA, edgeArrow], 'a', {
      x: 100,
      y: 100,
      width: 100,
      height: 100,
    });
    const movedArrow = byId(next, 'arr');
    if (movedArrow.type !== 'arrow') throw new Error('类型错误');
    expect(movedArrow.start).toEqual({ x: 200, y: 150 });
  });

  it('角点等比缩放', () => {
    const next = resizeBounds({ x: 10, y: 20, width: 200, height: 100 }, 'se', {
      x: 100,
      y: 0,
    });
    expect(next).toEqual({ x: 10, y: 20, width: 300, height: 150 });
  });

  it('角点缩到最小尺寸时仍保持比例并 >= 16', () => {
    const next = resizeBounds({ x: 0, y: 0, width: 200, height: 100 }, 'nw', {
      x: 10000,
      y: 10000,
    });
    expect(next.width).toBeGreaterThanOrEqual(16);
    expect(next.height).toBeGreaterThanOrEqual(16);
    expect(next.width / next.height).toBeCloseTo(2, 5);
  });

  it('边中点单向缩放', () => {
    const east = resizeBounds({ x: 0, y: 0, width: 200, height: 100 }, 'e', {
      x: 50,
      y: 999,
    });
    expect(east).toEqual({ x: 0, y: 0, width: 250, height: 100 });
    const north = resizeBounds({ x: 0, y: 0, width: 200, height: 100 }, 'n', {
      x: 0,
      y: 20,
    });
    expect(north).toEqual({ x: 0, y: 20, width: 200, height: 80 });
  });

  it('文本宽度模式只改宽，西侧把手保持右边缘', () => {
    const next = resizeBounds(
      { x: 100, y: 50, width: 200, height: 40 },
      'w',
      { x: 50, y: 300 },
      { widthOnly: true },
    );
    expect(next).toEqual({ x: 150, y: 50, width: 150, height: 40 });
  });

  it('缩放结果不小于 16×16', () => {
    const next = buildResizeResult([imageA], 'a', { x: 0, y: 0, width: 1, height: 1 });
    const resized = byId(next, 'a');
    expect(resized.width).toBe(16);
    expect(resized.height).toBe(16);
  });
});

describe('箭头端点吸附与绑定', () => {
  const imageA = image('a', 100, 100, 200, 100, 1);
  const cardB = card('b', 400, 100, 2);
  const line = arrow('arr', { x: 300, y: 150 }, { x: 380, y: 150 }, 3);

  it('在阈值内吸附到最近元素的边缘', () => {
    const snap = findSnapTarget({ x: 306, y: 148 }, [imageA, cardB], 12);
    expect(snap?.elementId).toBe('a');
    expect(snap?.point).toEqual({ x: 300, y: 148 });
  });

  it('点在元素内部时直接绑定并返回指针位置（不是最近边）', () => {
    const snap = findSnapTarget({ x: 150, y: 150 }, [imageA], 12);
    expect(snap?.elementId).toBe('a');
    expect(snap?.point).toEqual({ x: 150, y: 150 });
    expect(snap?.distance).toBe(0);
    // 边界也算内部
    expect(findSnapTarget({ x: 100, y: 200 }, [imageA], 12)?.point).toEqual({ x: 100, y: 200 });
  });

  it('内部点优先于外部边缘吸附；重叠元素取 z 更高者', () => {
    const behind = image('behind', 100, 100, 200, 100, 1);
    const front = image('front', 120, 110, 100, 60, 9);
    const snap = findSnapTarget({ x: 150, y: 140 }, [behind, front], 12);
    expect(snap?.elementId).toBe('front');
    expect(snap?.point).toEqual({ x: 150, y: 140 });
    // 外部 12px 内仍是边缘吸附
    const edge = findSnapTarget({ x: 306, y: 150 }, [imageA], 12);
    expect(edge?.point).toEqual({ x: 300, y: 150 });
  });

  it('绑定内部点后移动 / 缩放被绑元素，端点按相对位置跟随', () => {
    const insideArrow = arrow('inside', { x: 150, y: 150 }, { x: 350, y: 200 }, 2, 'a', null);
    const moved = buildMoveResult([imageA, insideArrow], ['a'], 50, 20);
    const movedArrow = byId(moved, 'inside');
    if (movedArrow.type !== 'arrow') throw new Error('类型错误');
    expect(movedArrow.start).toEqual({ x: 200, y: 170 });
    expect(movedArrow.startElementId).toBe('a');

    const resized = buildResizeResult([imageA, insideArrow], 'a', {
      x: 100,
      y: 100,
      width: 400,
      height: 200,
    });
    const resizedArrow = byId(resized, 'inside');
    if (resizedArrow.type !== 'arrow') throw new Error('类型错误');
    expect(resizedArrow.start).toEqual({ x: 200, y: 200 });
  });

  it('内部点也可以作为箭头两端绑定同一元素', () => {
    const bothInside = arrow('both', { x: 120, y: 120 }, { x: 280, y: 180 }, 2, 'a', 'a');
    const moved = buildMoveResult([imageA, bothInside], ['a'], 10, 10);
    const movedArrow = byId(moved, 'both');
    if (movedArrow.type !== 'arrow') throw new Error('类型错误');
    expect(movedArrow.startElementId).toBe('a');
    expect(movedArrow.endElementId).toBe('a');
    expect(movedArrow.start).toEqual({ x: 130, y: 130 });
  });

  it('超出阈值不吸附；箭头不作为吸附目标', () => {
    expect(findSnapTarget({ x: 320, y: 148 }, [imageA], 12)).toBeNull();
    expect(findSnapTarget({ x: 300, y: 150 }, [line], 12)).toBeNull();
  });

  it('拖端点写入新点与绑定 id；传 null 解除绑定', () => {
    const bound = buildEndpointResult([imageA, line], 'arr', 'end', { x: 300, y: 150 }, 'a');
    const endArrow = byId(bound, 'arr');
    if (endArrow.type !== 'arrow') throw new Error('类型错误');
    expect(endArrow.endElementId).toBe('a');
    expect(endArrow.end).toEqual({ x: 300, y: 150 });

    const unbound = buildEndpointResult(bound, 'arr', 'end', { x: 360, y: 140 }, null);
    const nextArrow = byId(unbound, 'arr');
    if (nextArrow.type !== 'arrow') throw new Error('类型错误');
    expect(nextArrow.endElementId).toBeNull();
    expect(nextArrow.end).toEqual({ x: 360, y: 140 });
    expect(nextArrow.x).toBe(300);
    expect(nextArrow.width).toBe(60);
  });

  it('箭头不能绑定自身', () => {
    const result = buildEndpointResult([line], 'arr', 'end', { x: 300, y: 150 }, 'arr');
    const arrowElement = byId(result, 'arr');
    if (arrowElement.type !== 'arrow') throw new Error('类型错误');
    expect(arrowElement.endElementId).toBeNull();
  });
});

describe('删除', () => {
  const imageA = image('a', 0, 0, 100, 100, 1);
  const boundArrow = arrow('arr', { x: 100, y: 50 }, { x: 300, y: 50 }, 2, 'a', 'b');
  const textB = text('b', 200, 0, 100, 40, 3);

  it('删元素只解关联：箭头保留并解除绑定，容器保留并清空关联', () => {
    const result = buildDeleteResult([imageA, boundArrow, textB], [container('c', ['a', 'b'])], [
      'a',
    ]);
    expect(result.elements.map((element) => element.id)).toEqual(['arr', 'b']);
    const keptArrow = byId(result.elements, 'arr');
    if (keptArrow.type !== 'arrow') throw new Error('类型错误');
    expect(keptArrow.startElementId).toBeNull();
    expect(keptArrow.endElementId).toBe('b');
    expect(result.containers[0].elementIds).toEqual(['b']);
  });

  it('删除 id 为空时返回原数组引用', () => {
    const elements = [imageA, boundArrow];
    const containers = [container('c', ['a'])];
    const result = buildDeleteResult(elements, containers, []);
    expect(result.elements).toBe(elements);
    expect(result.containers).toBe(containers);
  });
});

describe('复制粘贴', () => {
  const imageA = image('a', 100, 100, 200, 100, 1);
  const boundArrow = arrow('arr', { x: 300, y: 150 }, { x: 500, y: 150 }, 2, 'a', null);
  const textB = text('b', 0, 0, 100, 30, 3);

  it('复制偏移 16、生成新 id、z 放到最上层', () => {
    let counter = 0;
    const { elements, copies } = buildDuplicateResult(
      [imageA, boundArrow, textB],
      ['a'],
      16,
      () => `copy${(counter += 1)}`,
    );
    expect(copies).toHaveLength(1);
    const copy = copies[0];
    expect(copy.id).not.toBe('a');
    expect(copy.x).toBe(116);
    expect(copy.y).toBe(116);
    expect(copy.z).toBeGreaterThan(textB.z);
    expect(elements).toHaveLength(4);
  });

  it('同时复制被绑元素与箭头时，绑定重映射到副本', () => {
    let counter = 0;
    const { copies } = buildDuplicateResult(
      [imageA, boundArrow],
      ['a', 'arr'],
      16,
      () => `copy${(counter += 1)}`,
    );
    const arrowCopy = copies.find((element) => element.type === 'arrow');
    const imageCopy = copies.find((element) => element.type === 'image');
    if (!arrowCopy || arrowCopy.type !== 'arrow' || !imageCopy) throw new Error('副本缺失');
    expect(arrowCopy.startElementId).toBe(imageCopy.id);
    expect(arrowCopy.start).toEqual({ x: imageA.x + 16 + imageA.width, y: 166 });
  });

  it('只复制箭头时解除原有绑定', () => {
    const { copies } = buildDuplicateResult([imageA, boundArrow], ['arr']);
    const arrowCopy = copies[0];
    if (arrowCopy.type !== 'arrow') throw new Error('类型错误');
    expect(arrowCopy.startElementId).toBeNull();
    expect(arrowCopy.endElementId).toBeNull();
  });

  it('没有选区时不复制', () => {
    const { elements, copies } = buildDuplicateResult([imageA], []);
    expect(copies).toEqual([]);
    expect(elements).toHaveLength(1);
  });
});

describe('层级', () => {
  const base = [
    image('a', 0, 0, 10, 10, 1),
    image('b', 0, 0, 10, 10, 2),
    image('c', 0, 0, 10, 10, 3),
    image('d', 0, 0, 10, 10, 4),
  ];

  function zOrder(elements: CanvasElement[]): string[] {
    return elements
      .slice()
      .sort((x, y) => x.z - y.z)
      .map((element) => element.id);
  }

  it('上移一层按块移动', () => {
    const next = buildLayerResult(base, ['b', 'c'], 'up');
    expect(zOrder(next)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('下移一层按块移动', () => {
    const next = buildLayerResult(base, ['c', 'd'], 'down');
    expect(zOrder(next)).toEqual(['a', 'c', 'd', 'b']);
  });

  it('置顶 / 置底并重排为连续 z', () => {
    const front = buildLayerResult(base, ['a'], 'front');
    expect(zOrder(front)).toEqual(['b', 'c', 'd', 'a']);
    expect(front.map((element) => element.z).sort((x, y) => x - y)).toEqual([1, 2, 3, 4]);

    const back = buildLayerResult(base, ['d'], 'back');
    expect(zOrder(back)).toEqual(['d', 'a', 'b', 'c']);
  });

  it('层序没有变化时返回原数组引用（不产生撤销步）', () => {
    const next = buildLayerResult(base, ['d'], 'up');
    expect(next).toBe(base);
  });

  it('nextZ 取最大值 +1', () => {
    expect(nextZ(base)).toBe(5);
    expect(nextZ([])).toBe(1);
  });

  it('bottomZ 取最小值 -1；空画布为 0', () => {
    expect(bottomZ(base)).toBe(0);
    expect(bottomZ([image('x', 0, 0, 10, 10, -3), image('y', 0, 0, 10, 10, 8)])).toBe(-4);
    expect(bottomZ([])).toBe(0);
  });
});

describe('拖词条卡带动卡内文字（P1c R3）', () => {
  const cardA = card('card-a', 100, 100, 5); // 100..300 × 100..200
  const cardB = card('card-b', 250, 150, 6); // 250..450 × 150..250
  const inside = text('inside', 150, 120, 100, 40, 1); // 中心 (200,140) 在 A 内
  const boundary = text('boundary', 40, 140, 120, 20, 2); // 中心 (100,150) 在 A 左边界
  const outside = text('outside', 0, 0, 100, 20, 3); // 中心 (50,10) 卡外
  const inBOnly = text('in-b', 330, 180, 40, 40, 4); // 中心 (350,200) 只在 B 内
  const imageA = image('img', 120, 110, 20, 20, 7); // 中心在 A 内，但图片不扩
  const line = arrow('arrow', { x: 150, y: 130 }, { x: 250, y: 180 }, 8);
  const elements: CanvasElement[] = [
    cardA,
    cardB,
    inside,
    boundary,
    outside,
    inBOnly,
    imageA,
    line,
  ];

  it('中心在卡内 / 边界上的文字被带上，卡外不带', () => {
    const ids = expandMoveIdsForTermCards(elements, ['card-a']);
    expect(ids).toEqual(['card-a', 'inside', 'boundary']);
  });

  it('多卡取并集并去重', () => {
    const ids = expandMoveIdsForTermCards(elements, ['card-a', 'card-b']);
    expect(ids).toEqual(['card-a', 'card-b', 'inside', 'boundary', 'in-b']);
  });

  it('只扩文字，不扩图片 / 箭头 / 其它词条卡', () => {
    const ids = expandMoveIdsForTermCards(elements, ['card-a']);
    expect(ids.includes('img')).toBe(false);
    expect(ids.includes('arrow')).toBe(false);
  });

  it('文字已在选择集时不重复；无词条卡时原样返回', () => {
    expect(expandMoveIdsForTermCards(elements, ['card-a', 'inside'])).toEqual([
      'card-a',
      'inside',
      'boundary',
    ]);
    const selected = ['inside', 'img'];
    expect(expandMoveIdsForTermCards(elements, selected)).toBe(selected);
  });
});

describe('框选与放置', () => {
  const elements = [
    image('a', 0, 0, 100, 100, 1),
    card('b', 200, 200, 2),
    arrow('c', { x: 50, y: 0 }, { x: 50, y: 300 }, 3),
  ];

  it('框选返回相交元素（含穿过的箭头）', () => {
    const ids = findMarqueeSelection(elements, { x: 40, y: 40, width: 30, height: 30 });
    expect(ids).toEqual(['a', 'c']);
  });

  it('图片初始尺寸不超过可见区域 80%', () => {
    const size = fitImageSize(4000, 3000, 1200, 800);
    expect(size.width).toBeLessThanOrEqual(960);
    expect(size.height).toBeLessThanOrEqual(640);
    expect(size.width / size.height).toBeCloseTo(4 / 3, 2);
  });

  it('小图不放大', () => {
    expect(fitImageSize(320, 200, 1200, 800)).toEqual({ width: 320, height: 200 });
  });

  it('测量失败时给占位尺寸', () => {
    expect(fitImageSize(0, 0, 1200, 800)).toEqual({ width: 320, height: 240 });
  });

  it('中心已有元素时放置位置会错开且不重叠', () => {
    const center = { x: 500, y: 400 };
    const existing = [image('blocker', 400, 300, 300, 200, 1)];
    const position = placeImage(existing, center, { width: 200, height: 100 });
    const candidate = { x: position.x, y: position.y, width: 200, height: 100 };
    expect(boundsIntersect(candidate, { x: 400, y: 300, width: 300, height: 200 }, 8)).toBe(false);
  });

  it('中心为空时图片居中', () => {
    expect(placeImage([], { x: 500, y: 400 }, { width: 200, height: 100 })).toEqual({
      x: 400,
      y: 350,
    });
  });
});

describe('文本 / 标签更新', () => {
  const textA = text('t', 10, 20, 200, 40, 1);
  const line = arrow('arr', { x: 0, y: 0 }, { x: 100, y: 0 }, 2);

  it('文本样式与尺寸更新，未变化时保持引用', () => {
    const next = buildTextResult([textA], 't', {
      size: 'emphasis',
      bold: true,
      color: 'accent',
      width: 320,
      height: 60,
    });
    const nextText = byId(next, 't');
    if (nextText.type !== 'text') throw new Error('类型错误');
    expect(nextText).toMatchObject({
      size: 'emphasis',
      bold: true,
      color: 'accent',
      width: 320,
      height: 60,
    });
    expect(buildTextResult(next, 't', { size: 'emphasis' })).toBe(next);
  });

  it('箭头标签更新', () => {
    const next = buildArrowLabelResult([line], 'arr', '指向领口');
    const nextArrow = byId(next, 'arr');
    if (nextArrow.type !== 'arrow') throw new Error('类型错误');
    expect(nextArrow.label).toBe('指向领口');
  });
});

describe('箭头整体移动与绑定收敛（P1b）', () => {
  it('整体移动同时改两端，x/y/width/height 派生正确', () => {
    const line = arrow('arr', { x: 0, y: 0 }, { x: 100, y: 50 }, 1);
    const next = buildMoveResult([line], ['arr'], 20, 10);
    const moved = byId(next, 'arr');
    if (moved.type !== 'arrow') throw new Error('类型错误');
    expect(moved.start).toEqual({ x: 20, y: 10 });
    expect(moved.end).toEqual({ x: 120, y: 60 });
    expect({ x: moved.x, y: moved.y, width: moved.width, height: moved.height }).toEqual({
      x: 20,
      y: 10,
      width: 100,
      height: 50,
    });
  });

  it('移动后在绑定元素内部的一端保留绑定，离开的一端解除绑定', () => {
    const imageA = image('a', 100, 100, 100, 100, 1);
    const line = arrow('arr', { x: 110, y: 110 }, { x: 190, y: 190 }, 2, 'a', 'a');
    const next = buildMoveResult([imageA, line], ['arr'], 80, 0);
    const moved = byId(next, 'arr');
    if (moved.type !== 'arrow') throw new Error('类型错误');
    // 起点 190 仍在 [100,200]，终点 270 已离开
    expect(moved.startElementId).toBe('a');
    expect(moved.endElementId).toBeNull();
    expect(moved.start).toEqual({ x: 190, y: 110 });
    expect(moved.end).toEqual({ x: 270, y: 190 });
  });

  it('两端都仍在内部 / 都在边界上时保留绑定', () => {
    const imageA = image('a', 100, 100, 100, 100, 1);
    const line = arrow('arr', { x: 120, y: 120 }, { x: 180, y: 180 }, 2, 'a', 'a');
    const next = buildMoveResult([imageA, line], ['arr'], 10, 10);
    const moved = byId(next, 'arr');
    if (moved.type !== 'arrow') throw new Error('类型错误');
    expect(moved.startElementId).toBe('a');
    expect(moved.endElementId).toBe('a');
  });

  it('箭头与被绑元素一起移动时绑定保留', () => {
    const imageA = image('a', 100, 100, 100, 100, 1);
    const line = arrow('arr', { x: 120, y: 120 }, { x: 180, y: 180 }, 2, 'a', null);
    const next = buildMoveResult([imageA, line], ['a', 'arr'], 30, 20);
    const moved = byId(next, 'arr');
    if (moved.type !== 'arrow') throw new Error('类型错误');
    expect(moved.startElementId).toBe('a');
    expect(moved.start).toEqual({ x: 150, y: 140 });
  });

  it('settleArrowBindingsAfterMove 对未移动的箭头不生效', () => {
    const imageA = image('a', 100, 100, 100, 100, 1);
    const line = arrow('arr', { x: 500, y: 500 }, { x: 600, y: 600 }, 2, 'a', null);
    const elements = [imageA, line];
    const next = settleArrowBindingsAfterMove(elements, ['a']);
    expect(next).toBe(elements);
  });
});

describe('箭头样式与旧数据兼容（P1b）', () => {
  it('粗细默认 2.5、越界 clamp、非法回退', () => {
    expect(normalizeArrowStrokeWidth(undefined)).toBe(DEFAULT_ARROW_STROKE_WIDTH);
    expect(normalizeArrowStrokeWidth('3')).toBe(2.5);
    expect(normalizeArrowStrokeWidth(Number.NaN)).toBe(2.5);
    expect(normalizeArrowStrokeWidth(0)).toBe(1);
    expect(normalizeArrowStrokeWidth(99)).toBe(6);
    expect(normalizeArrowStrokeWidth(4)).toBe(4);
  });

  it('颜色默认 4、越界 clamp、四舍五入', () => {
    expect(normalizeArrowColorIndex(undefined)).toBe(DEFAULT_ARROW_COLOR_INDEX);
    expect(normalizeArrowColorIndex('2')).toBe(4);
    expect(normalizeArrowColorIndex(-1)).toBe(0);
    expect(normalizeArrowColorIndex(9)).toBe(7);
    expect(normalizeArrowColorIndex(3.6)).toBe(4);
  });

  it('箭头头部随线宽适度放大', () => {
    expect(arrowHeadMetrics(2.5)).toEqual({ length: 13, width: 10 });
    expect(arrowHeadMetrics(1.5)).toEqual({ length: 11, width: 8 });
    expect(arrowHeadMetrics(4)).toEqual({ length: 16, width: 13 });
  });

  it('改粗细 / 颜色写入箭头；未变化时保持原引用', () => {
    const line = arrow('arr', { x: 0, y: 0 }, { x: 10, y: 0 }, 1);
    const styled = buildArrowStyleResult([line], 'arr', { strokeWidth: 4, colorIndex: 1 });
    const styledArrow = byId(styled, 'arr');
    if (styledArrow.type !== 'arrow') throw new Error('类型错误');
    expect(styledArrow.strokeWidth).toBe(4);
    expect(styledArrow.colorIndex).toBe(1);
    expect(buildArrowStyleResult(styled, 'arr', { strokeWidth: 4, colorIndex: 1 })).toBe(styled);
    expect(
      buildArrowStyleResult([line], 'arr', { strokeWidth: 99, colorIndex: 9 }),
    ).toMatchObject([{ strokeWidth: 6, colorIndex: 7 }]);
  });

  it('复制旧箭头时补齐默认样式；已有样式原样复制', () => {
    const legacy = arrow('legacy', { x: 0, y: 0 }, { x: 10, y: 0 }, 1);
    const legacyCopy = duplicateElements([], [legacy]).copies[0];
    if (legacyCopy.type !== 'arrow') throw new Error('类型错误');
    expect(legacyCopy.strokeWidth).toBe(DEFAULT_ARROW_STROKE_WIDTH);
    expect(legacyCopy.colorIndex).toBe(DEFAULT_ARROW_COLOR_INDEX);

    const styled = { ...legacy, strokeWidth: 3, colorIndex: 2 };
    const styledCopy = duplicateElements([], [styled]).copies[0];
    if (styledCopy.type !== 'arrow') throw new Error('类型错误');
    expect(styledCopy.strokeWidth).toBe(3);
    expect(styledCopy.colorIndex).toBe(2);
  });
});
