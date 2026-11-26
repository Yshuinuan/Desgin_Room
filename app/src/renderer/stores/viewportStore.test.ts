import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  canvasToLocal,
  canvasToScreen,
  localToCanvas,
  screenToCanvas,
  useViewportStore,
  viewportActions,
} from './viewportStore';

const HOST = { left: 100, top: 50, width: 800, height: 600 };

beforeEach(() => {
  viewportActions.setHostRect(HOST);
  viewportActions.reset();
});

afterEach(() => {
  viewportActions.reset();
  viewportActions.setHostRect({ left: 0, top: 0, width: 0, height: 0 });
});

describe('视口坐标换算（R13）', () => {
  it('100% 时 client ↔ 画布坐标', () => {
    expect(screenToCanvas({ x: 100, y: 50 })).toEqual({ x: 0, y: 0 });
    expect(screenToCanvas({ x: 900, y: 650 })).toEqual({ x: 800, y: 600 });
    expect(canvasToScreen({ x: 0, y: 0 })).toEqual({ x: 100, y: 50 });
    expect(canvasToScreen({ x: 800, y: 600 })).toEqual({ x: 900, y: 650 });
    expect(localToCanvas({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
    expect(canvasToLocal({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('以指针为中心缩放时，指针下的画布点不动', () => {
    const pointer = { x: 500, y: 350 }; // 视口中心
    const before = screenToCanvas(pointer);
    viewportActions.zoomAt(pointer, 2);

    const state = useViewportStore.getState();
    expect(state.scale).toBe(2);
    const after = screenToCanvas(pointer);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    expect(canvasToScreen(before).x).toBeCloseTo(pointer.x, 6);
    expect(canvasToScreen(before).y).toBeCloseTo(pointer.y, 6);
  });

  it('缩放限制在 10%–400%', () => {
    viewportActions.zoomAt({ x: 500, y: 350 }, 1000);
    expect(useViewportStore.getState().scale).toBe(4);
    viewportActions.reset();
    viewportActions.zoomAt({ x: 500, y: 350 }, 0.000001);
    expect(useViewportStore.getState().scale).toBe(0.1);
  });

  it('平移只改变偏移', () => {
    viewportActions.panBy(25, -10);
    expect(canvasToScreen({ x: 0, y: 0 })).toEqual({ x: 125, y: 40 });
    expect(screenToCanvas({ x: 125, y: 40 })).toEqual({ x: 0, y: 0 });
  });

  it('fitTo 把 bounds 放进视口并留 padding', () => {
    viewportActions.fitTo({ x: 0, y: 0, width: 800, height: 600 }, 64);
    const state = useViewportStore.getState();
    // 可用区域 672×472，取较小的缩放比 472/600
    expect(state.scale).toBeCloseTo(472 / 600, 6);
    const left = canvasToScreen({ x: 0, y: 0 });
    const right = canvasToScreen({ x: 800, y: 600 });
    expect(left.x).toBeGreaterThanOrEqual(HOST.left + 64 - 0.001);
    expect(left.y).toBeGreaterThanOrEqual(HOST.top + 64 - 0.001);
    expect(right.x).toBeLessThanOrEqual(HOST.left + HOST.width - 64 + 0.001);
    expect(right.y).toBeLessThanOrEqual(HOST.top + HOST.height - 64 + 0.001);
  });

  it('centerOn 把画布点放到视口中心', () => {
    viewportActions.centerOn({ x: 1000, y: 500 });
    const screen = canvasToScreen({ x: 1000, y: 500 });
    expect(screen.x).toBeCloseTo(HOST.left + HOST.width / 2, 6);
    expect(screen.y).toBeCloseTo(HOST.top + HOST.height / 2, 6);
  });

  it('resetZoom 回到 100% 且保持视口中心画布点', () => {
    viewportActions.zoomAt({ x: 500, y: 350 }, 2);
    viewportActions.panBy(30, 20);
    const center = { x: HOST.left + HOST.width / 2, y: HOST.top + HOST.height / 2 };
    const canvasCenter = screenToCanvas(center);
    viewportActions.resetZoom();

    expect(useViewportStore.getState().scale).toBe(1);
    const after = screenToCanvas(center);
    expect(after.x).toBeCloseTo(canvasCenter.x, 6);
    expect(after.y).toBeCloseTo(canvasCenter.y, 6);
  });

  it('reset 清空缩放与平移', () => {
    viewportActions.zoomAt({ x: 500, y: 350 }, 2);
    viewportActions.panBy(10, 20);
    viewportActions.reset();
    const state = useViewportStore.getState();
    expect(state.scale).toBe(1);
    expect(state.x).toBe(0);
    expect(state.y).toBe(0);
    expect(state.hostRect).toEqual(HOST);
  });
});
