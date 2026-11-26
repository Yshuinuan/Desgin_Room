/**
 * 视口 store（R13）：缩放 10%–400%、平移、坐标互转。
 *
 * 约定：`screenToCanvas` / `canvasToScreen` 的屏幕坐标是 **client 坐标**（MouseEvent.clientX/Y）；
 * `localToCanvas` / `canvasToLocal` 使用画布视口左上角为原点的局部坐标。
 */

import { create } from 'zustand';

import { ZOOM_MAX, ZOOM_MIN } from '../../shared/constants';
import type { Bounds, Point } from '../../shared/types';

export interface HostRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ViewportState {
  scale: number;
  /** 世界层相对视口左上角的平移（px）。 */
  x: number;
  y: number;
  hostRect: HostRect;
}

const EMPTY_RECT: HostRect = { left: 0, top: 0, width: 0, height: 0 };

export const useViewportStore = create<ViewportState>(() => ({
  scale: 1,
  x: 0,
  y: 0,
  hostRect: { ...EMPTY_RECT },
}));

function clampScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, value));
}

function toLocal(state: ViewportState, client: Point): Point {
  return { x: client.x - state.hostRect.left, y: client.y - state.hostRect.top };
}

function localToCanvasPoint(state: ViewportState, local: Point): Point {
  return { x: (local.x - state.x) / state.scale, y: (local.y - state.y) / state.scale };
}

function canvasToLocalPoint(state: ViewportState, canvas: Point): Point {
  return { x: canvas.x * state.scale + state.x, y: canvas.y * state.scale + state.y };
}

export const viewportActions = {
  /** CanvasHost 挂载 / 尺寸变化时登记视口矩形。 */
  setHostRect(rect: HostRect): void {
    const state = useViewportStore.getState();
    if (
      state.hostRect.left === rect.left &&
      state.hostRect.top === rect.top &&
      state.hostRect.width === rect.width &&
      state.hostRect.height === rect.height
    ) {
      return;
    }
    useViewportStore.setState({ hostRect: { ...rect } });
  },

  /** 以 client 坐标为中心缩放。 */
  zoomAt(clientPoint: Point, factor: number): void {
    const state = useViewportStore.getState();
    if (!Number.isFinite(factor) || factor <= 0) return;
    const nextScale = clampScale(state.scale * factor);
    if (nextScale === state.scale) return;
    const local = toLocal(state, clientPoint);
    const canvasPoint = localToCanvasPoint(state, local);
    useViewportStore.setState({
      scale: nextScale,
      x: local.x - canvasPoint.x * nextScale,
      y: local.y - canvasPoint.y * nextScale,
    });
  },

  panBy(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    useViewportStore.setState((state) => ({ x: state.x + dx, y: state.y + dy }));
  },

  /** 缩放回 100%，保持视口中心对应的画布点不动。 */
  resetZoom(): void {
    const state = useViewportStore.getState();
    const { width, height } = state.hostRect;
    if (width === 0 || height === 0) {
      useViewportStore.setState({ scale: 1 });
      return;
    }
    const center = localToCanvasPoint(state, { x: width / 2, y: height / 2 });
    useViewportStore.setState({
      scale: 1,
      x: width / 2 - center.x,
      y: height / 2 - center.y,
    });
  },

  /** 缩放到能看见整个 bounds。 */
  fitTo(bounds: Bounds, padding = 64): void {
    const state = useViewportStore.getState();
    const { width, height } = state.hostRect;
    if (width <= 0 || height <= 0) return;
    const availableWidth = Math.max(width - padding * 2, 64);
    const availableHeight = Math.max(height - padding * 2, 64);
    const scaleX = bounds.width > 0 ? availableWidth / bounds.width : state.scale;
    const scaleY = bounds.height > 0 ? availableHeight / bounds.height : state.scale;
    const nextScale = clampScale(Math.min(scaleX, scaleY));
    useViewportStore.setState({
      scale: nextScale,
      x: width / 2 - (bounds.x + bounds.width / 2) * nextScale,
      y: height / 2 - (bounds.y + bounds.height / 2) * nextScale,
    });
  },

  /** 把某个画布点放到视口中心。 */
  centerOn(point: Point): void {
    const state = useViewportStore.getState();
    const { width, height } = state.hostRect;
    if (width <= 0 || height <= 0) return;
    useViewportStore.setState({
      x: width / 2 - point.x * state.scale,
      y: height / 2 - point.y * state.scale,
    });
  },

  /** 切换角色时复位。 */
  reset(): void {
    const state = useViewportStore.getState();
    useViewportStore.setState({ scale: 1, x: 0, y: 0, hostRect: state.hostRect });
  },
};

export function screenToCanvas(point: Point): Point {
  const state = useViewportStore.getState();
  return localToCanvasPoint(state, toLocal(state, point));
}

export function canvasToScreen(point: Point): Point {
  const state = useViewportStore.getState();
  const local = canvasToLocalPoint(state, point);
  return { x: local.x + state.hostRect.left, y: local.y + state.hostRect.top };
}

export function localToCanvas(point: Point): Point {
  return localToCanvasPoint(useViewportStore.getState(), point);
}

export function canvasToLocal(point: Point): Point {
  return canvasToLocalPoint(useViewportStore.getState(), point);
}

export interface ViewportApi extends ViewportState {
  offset: Point;
  screenToCanvas: typeof screenToCanvas;
  canvasToScreen: typeof canvasToScreen;
  localToCanvas: typeof localToCanvas;
  canvasToLocal: typeof canvasToLocal;
  zoomAt: typeof viewportActions.zoomAt;
  panBy: typeof viewportActions.panBy;
  resetZoom: typeof viewportActions.resetZoom;
  fitTo: typeof viewportActions.fitTo;
  centerOn: typeof viewportActions.centerOn;
}

/** P1/P2 统一从这里取视口能力。 */
export function useViewport(): ViewportApi {
  const state = useViewportStore();
  return {
    ...state,
    offset: { x: state.x, y: state.y },
    screenToCanvas,
    canvasToScreen,
    localToCanvas,
    canvasToLocal,
    zoomAt: viewportActions.zoomAt,
    panBy: viewportActions.panBy,
    resetZoom: viewportActions.resetZoom,
    fitTo: viewportActions.fitTo,
    centerOn: viewportActions.centerOn,
  };
}
