/**
 * 划分覆盖层（P2，最上层）：
 * - 矩形 / 多边形绘制与预览（创建完成自动切回选择工具，Esc 取消）；
 * - 选中容器的矩形 8 向把手、多边形顶点把手；
 * - 多边形双击边插入顶点、选中顶点 Delete 删除（至少保留 3 点）。
 *
 * 只有绘制中的全屏绘制面与把手会接指针事件；其余时候本层不拦截元素点击（R7）。
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from 'react';

import type { Container, ContainerShape, Point, RectShape } from '../../../shared/types';
import { useCharacterDoc } from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { toast } from '../../stores/uiStore';
import { canvasToScreen, screenToCanvas, useViewportStore } from '../../stores/viewportStore';
import type { WorkspaceMode } from '../../stores/workspaceModeStore';
import { createContainer, updateContainerShape } from './partitionCommands';
import {
  closestPointOnSegment,
  distance,
  insertPolygonVertex,
  MIN_POLYGON_POINTS,
  movePolygonVertex,
  normalizeRectFromPoints,
  removePolygonVertex,
  resizeRectFromHandle,
  roundPoint,
  segmentMidpoint,
  shapesEqual,
  validateContainerShape,
  type ResizeHandle,
} from './partitionLogic';
import { partitionUiActions, usePartitionUiStore } from './partitionStore';
import './partition.css';

export interface PartitionOverlayProps {
  mode: WorkspaceMode;
}

type Draft =
  | { kind: 'rect'; start: Point; current: Point }
  | { kind: 'polygon'; points: Point[]; cursor: Point | null };

type HandleDrag =
  | {
      kind: 'resize';
      pointerId: number;
      containerId: string;
      handle: ResizeHandle;
      original: RectShape;
      start: Point;
      current: RectShape;
      moved: boolean;
    }
  | {
      kind: 'vertex';
      pointerId: number;
      containerId: string;
      index: number;
      originalPoints: Point[];
      points: Point[];
      moved: boolean;
    };

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return target.closest('[contenteditable="true"]') !== null;
}

export function PartitionOverlay({ mode }: PartitionOverlayProps) {
  const doc = useCharacterDoc();
  const scale = useViewportStore((state) => state.scale);
  const offsetX = useViewportStore((state) => state.x);
  const offsetY = useViewportStore((state) => state.y);
  const hostRect = useViewportStore((state) => state.hostRect);
  const tool = usePartitionUiStore((state) => state.tool);
  const containerIds = useSelectionStore((state) => state.containerIds);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [handlePreview, setHandlePreview] = useState<ContainerShape | null>(null);
  const [selectedVertex, setSelectedVertex] = useState<{ containerId: string; index: number } | null>(
    null,
  );
  const dragRef = useRef<HandleDrag | null>(null);
  const previewRef = useRef<{ containerId: string; shape: ContainerShape } | null>(null);
  const lastPolygonClickRef = useRef<{ x: number; y: number; at: number } | null>(null);

  const safeScale = Math.max(scale, 0.01);
  const selectedId = containerIds.length > 0 ? containerIds[containerIds.length - 1] : null;
  const selectedContainer = useMemo<Container | null>(
    () => (doc && selectedId ? doc.containers.find((container) => container.id === selectedId) ?? null : null),
    [doc, selectedId],
  );
  const selected =
    mode === 'partition' && tool === 'select' ? selectedContainer : null;

  const layerStyle = {
    '--qws-partition-handle-size': `${9 / safeScale}px`,
    '--qws-partition-vertex-size': `${11 / safeScale}px`,
    '--qws-partition-handle-offset': `${-4.5 / safeScale}px`,
    '--qws-partition-vertex-offset': `${-5.5 / safeScale}px`,
    '--qws-partition-edge-hit': `${12 / safeScale}px`,
    '--qws-partition-plus-size': `${13 / safeScale}px`,
    '--qws-partition-plus-font': `${11 / safeScale}px`,
    '--qws-partition-draft-stroke': `${1.5 / safeScale}px`,
    '--qws-partition-draft-font': `${11 / safeScale}px`,
    '--qws-partition-draft-pad': `${3 / safeScale}px`,
  } as CSSProperties;

  const canvasPoint = (event: { clientX: number; clientY: number }): Point =>
    screenToCanvas({ x: event.clientX, y: event.clientY });

  /* 工具 / 模式切换：清掉未完成草稿（R7）。 */
  useEffect(() => {
    setDraft(null);
    lastPolygonClickRef.current = null;
    setHandlePreview(null);
    previewRef.current = null;
    dragRef.current = null;
  }, [tool, mode]);

  /* 选中的容器变了：顶点选中若不属于它则清掉。 */
  useEffect(() => {
    if (!selectedVertex) return;
    if (selectedVertex.containerId !== selectedId) setSelectedVertex(null);
  }, [selectedId, selectedVertex]);

  const finishPolygon = (points: readonly Point[]): void => {
    if (points.length < MIN_POLYGON_POINTS) {
      toast(`多边形至少需要 ${MIN_POLYGON_POINTS} 个顶点`, 'warning');
      return;
    }
    const shape: ContainerShape = { kind: 'polygon', points: points.map(roundPoint) };
    const validation = validateContainerShape(shape);
    if (!validation.ok) {
      toast(validation.error ?? '容器形状无效', 'warning');
      setDraft(null);
      return;
    }
    setDraft(null);
    lastPolygonClickRef.current = null;
    createContainer(shape);
  };

  const handlePolygonClick = (event: ReactPointerEvent<HTMLDivElement>): void => {
    event.preventDefault();
    const client = { x: event.clientX, y: event.clientY };
    const now = performance.now();
    const points = draft?.kind === 'polygon' ? draft.points : [];
    const last = lastPolygonClickRef.current;

    if (points.length >= MIN_POLYGON_POINTS) {
      const first = points[0];
      const firstScreen = canvasToScreen(first);
      if (distance(client, firstScreen) <= 10) {
        finishPolygon(points);
        return;
      }
      if (last && now - last.at <= 420 && Math.hypot(client.x - last.x, client.y - last.y) <= 8) {
        finishPolygon(points);
        return;
      }
    }

    lastPolygonClickRef.current = { x: client.x, y: client.y, at: now };
    const point = roundPoint(canvasPoint(event));
    setDraft({
      kind: 'polygon',
      points: points.length > 0 ? [...points, point] : [point],
      cursor: point,
    });
  };

  /* 键盘：Esc 取消绘制 / 清容器选择，Enter 闭合多边形，Delete 删顶点。 */
  useEffect(() => {
    if (mode !== 'partition') return;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (isTypingTarget(event.target)) return;

      if (event.key === 'Escape') {
        if (usePartitionUiStore.getState().tool !== 'select') {
          event.preventDefault();
          setDraft(null);
          lastPolygonClickRef.current = null;
          partitionUiActions.setTool('select');
          return;
        }
        if (selectedVertex) {
          event.preventDefault();
          setSelectedVertex(null);
          return;
        }
        if (useSelectionStore.getState().containerIds.length > 0) {
          event.preventDefault();
          selectionActions.clearContainers();
          partitionUiActions.fallbackFocus();
        }
        return;
      }

      if (
        event.key === 'Enter' &&
        usePartitionUiStore.getState().tool === 'polygon' &&
        draft?.kind === 'polygon'
      ) {
        event.preventDefault();
        finishPolygon(draft.points);
        return;
      }

      if (
        (event.key === 'Delete' || event.key === 'Backspace') &&
        selectedVertex &&
        selectedContainer?.shape.kind === 'polygon'
      ) {
        const points = selectedContainer.shape.points;
        if (points.length <= MIN_POLYGON_POINTS) {
          event.preventDefault();
          toast(`多边形至少保留 ${MIN_POLYGON_POINTS} 个顶点`, 'warning');
          return;
        }
        event.preventDefault();
        updateContainerShape(selectedContainer.id, {
          kind: 'polygon',
          points: removePolygonVertex(points, selectedVertex.index),
        });
        setSelectedVertex(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, draft, selectedVertex, selectedContainer]);

  /* 把手拖动：移动中只预览，松手 commit 一次。 */
  const startResize = (event: ReactPointerEvent<HTMLDivElement>, container: Container, handle: ResizeHandle): void => {
    if (container.shape.kind !== 'rect') return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    dragRef.current = {
      kind: 'resize',
      pointerId: event.pointerId,
      containerId: container.id,
      handle,
      original: container.shape,
      start: canvasPoint(event),
      current: container.shape,
      moved: false,
    };
    setSelectedVertex(null);
    setHandlePreview(container.shape);
  };

  const startVertexDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    container: Container,
    index: number,
  ): void => {
    if (container.shape.kind !== 'polygon') return;
    event.preventDefault();
    event.stopPropagation();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* ignore */
    }
    setSelectedVertex({ containerId: container.id, index });
    dragRef.current = {
      kind: 'vertex',
      pointerId: event.pointerId,
      containerId: container.id,
      index,
      originalPoints: container.shape.points,
      points: container.shape.points,
      moved: false,
    };
    setHandlePreview(container.shape);
  };

  const handleDragMove = (event: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = canvasPoint(event);
    if (drag.kind === 'resize') {
      const current = resizeRectFromHandle(drag.original, drag.handle, {
        x: point.x - drag.start.x,
        y: point.y - drag.start.y,
      });
      const moved = drag.moved || !shapesEqual(current, drag.original);
      drag.current = current;
      drag.moved = moved;
      const preview = moved ? current : null;
      previewRef.current = preview ? { containerId: drag.containerId, shape: preview } : null;
      setHandlePreview(preview);
      return;
    }
    const points = movePolygonVertex(drag.originalPoints, drag.index, point);
    const moved = drag.moved || !shapesEqual({ kind: 'polygon', points }, { kind: 'polygon', points: drag.originalPoints });
    drag.points = points;
    drag.moved = moved;
    const preview: ContainerShape = { kind: 'polygon', points };
    previewRef.current = moved ? { containerId: drag.containerId, shape: preview } : null;
    setHandlePreview(moved ? preview : null);
  };

  const endDrag = (event: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const preview = previewRef.current;
    previewRef.current = null;
    setHandlePreview(null);
    if (!drag.moved || !preview || preview.containerId !== drag.containerId) return;
    updateContainerShape(drag.containerId, preview.shape);
  };

  const insertVertex = (container: Container, segmentIndex: number, point: Point): void => {
    if (container.shape.kind !== 'polygon') return;
    const next = insertPolygonVertex(container.shape.points, segmentIndex, point);
    updateContainerShape(container.id, { kind: 'polygon', points: next });
  };

  /* ------------------------------- 渲染 ---------------------------------- */

  const drawSurfaceStyle =
    mode === 'partition' && tool !== 'select' && hostRect.width > 0 && hostRect.height > 0
      ? {
          left: -offsetX / safeScale,
          top: -offsetY / safeScale,
          width: hostRect.width / safeScale,
          height: hostRect.height / safeScale,
        }
      : null;

  const draftRect =
    draft?.kind === 'rect' ? normalizeRectFromPoints(draft.start, draft.current) : null;

  const renderResizePreview = (): ReactElement | null => {
    if (!handlePreview || handlePreview.kind !== 'rect') return null;
    return (
      <div
        className="qws-partition-draft-rect"
        style={{
          left: handlePreview.x,
          top: handlePreview.y,
          width: Math.max(handlePreview.width, 1),
          height: Math.max(handlePreview.height, 1),
        }}
        aria-hidden="true"
      />
    );
  };

  const renderPolygonPreview = (): ReactElement | null => {
    if (!handlePreview || handlePreview.kind !== 'polygon' || handlePreview.points.length < 2) return null;
    const points = handlePreview.points.map((point) => `${point.x},${point.y}`).join(' ');
    return (
      <svg className="qws-partition-draft-svg" width={1} height={1} aria-hidden="true">
        <polyline className="qws-partition-draft-polygon" points={points} />
      </svg>
    );
  };

  const renderRectHandles = (container: Container & { shape: RectShape }): ReactElement => {
    const shape = container.shape;
    const midX = shape.x + shape.width / 2;
    const midY = shape.y + shape.height / 2;
    const positions: Array<[ResizeHandle, Point]> = [
      ['nw', { x: shape.x, y: shape.y }],
      ['n', { x: midX, y: shape.y }],
      ['ne', { x: shape.x + shape.width, y: shape.y }],
      ['e', { x: shape.x + shape.width, y: midY }],
      ['se', { x: shape.x + shape.width, y: shape.y + shape.height }],
      ['s', { x: midX, y: shape.y + shape.height }],
      ['sw', { x: shape.x, y: shape.y + shape.height }],
      ['w', { x: shape.x, y: midY }],
    ];
    return (
      <>
        {positions.map(([handle, point]) => (
          <div
            key={handle}
            data-partition-handle={handle}
            className={`qws-partition-handle qws-partition-handle--${handle}`}
            style={{ left: point.x, top: point.y }}
            onPointerDown={(event) => startResize(event, container, handle)}
            onPointerMove={handleDragMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          />
        ))}
      </>
    );
  };

  const renderPolygonHandles = (container: Container & { shape: { kind: 'polygon'; points: Point[] } }): ReactElement => {
    const points = container.shape.points;
    return (
      <>
        <svg className="qws-partition-segments" width={1} height={1} aria-hidden="true">
          {points.map((point, index) => {
            const next = points[(index + 1) % points.length];
            return (
              <line
                key={`edge-${index}`}
                className="qws-partition-segment-hit"
                x1={point.x}
                y1={point.y}
                x2={next.x}
                y2={next.y}
                onDoubleClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  const projected = closestPointOnSegment(
                    canvasPoint(event),
                    point,
                    next,
                  );
                  if (distance(projected, point) < 2 || distance(projected, next) < 2) return;
                  insertVertex(container, index, projected);
                }}
              />
            );
          })}
        </svg>
        {points.map((point, index) => {
          const next = points[(index + 1) % points.length];
          const middle = segmentMidpoint(point, next);
          return (
            <button
              key={`mid-${index}`}
              type="button"
              className="qws-partition-edge-plus"
              style={{ left: middle.x, top: middle.y }}
              title="插入顶点（也可以双击边）"
              aria-label={`在第 ${index + 1} 条边上插入顶点`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                insertVertex(container, index, middle);
              }}
            >
              +
            </button>
          );
        })}
        {points.map((point, index) => {
          const active = selectedVertex?.containerId === container.id && selectedVertex.index === index;
          return (
            <button
              key={`vertex-${index}`}
              type="button"
              data-partition-handle={`vertex-${index}`}
              className={`qws-partition-vertex${active ? ' is-active' : ''}`}
              style={{ left: point.x, top: point.y }}
              title="拖动调整顶点；选中后按 Delete 删除"
              aria-label={`顶点 ${index + 1}`}
              onPointerDown={(event) => startVertexDrag(event, container, index)}
              onPointerMove={handleDragMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            />
          );
        })}
      </>
    );
  };

  if (mode !== 'partition' || !doc) return null;

  return (
    <div className="qws-partition-overlay" style={layerStyle}>
      {drawSurfaceStyle && (
        <div
          className={`qws-partition-draw-surface${tool === 'polygon' ? ' is-polygon' : ''}`}
          style={drawSurfaceStyle}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            if (tool === 'rect') {
              event.preventDefault();
              try {
                event.currentTarget.setPointerCapture(event.pointerId);
              } catch {
                /* ignore */
              }
              const point = canvasPoint(event);
              setDraft({ kind: 'rect', start: point, current: point });
              return;
            }
            handlePolygonClick(event);
          }}
          onPointerMove={(event) => {
            if (draft?.kind === 'rect') {
              setDraft({ ...draft, current: canvasPoint(event) });
            } else if (draft?.kind === 'polygon') {
              setDraft({ ...draft, cursor: roundPoint(canvasPoint(event)) });
            }
          }}
          onPointerUp={(event) => {
            if (draft?.kind !== 'rect') return;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
            const shape = normalizeRectFromPoints(draft.start, draft.current);
            setDraft(null);
            const validation = validateContainerShape(shape);
            if (!validation.ok) {
              toast(validation.error ?? '容器形状无效', 'warning');
              return;
            }
            createContainer(shape);
          }}
          onPointerCancel={() => setDraft(null)}
          onDoubleClick={(event) => {
            if (tool === 'polygon' && draft?.kind === 'polygon' && draft.points.length >= MIN_POLYGON_POINTS) {
              event.preventDefault();
              finishPolygon(draft.points);
            }
          }}
        />
      )}

      {draftRect && (
        <div
          className="qws-partition-draft-rect"
          style={{
            left: draftRect.x,
            top: draftRect.y,
            width: Math.max(draftRect.width, 1),
            height: Math.max(draftRect.height, 1),
          }}
          aria-hidden="true"
        >
          <span className="qws-partition-draft-size">
            {draftRect.width} × {draftRect.height}
          </span>
        </div>
      )}

      {draft?.kind === 'polygon' && draft.points.length > 0 && (
        <svg className="qws-partition-draft-svg" width={1} height={1} aria-hidden="true">
          <polyline
            className="qws-partition-draft-polygon"
            points={draft.points.map((point) => `${point.x},${point.y}`).join(' ')}
          />
          {draft.cursor && draft.points.length > 0 && (
            <line
              className="qws-partition-draft-edge"
              x1={draft.points[draft.points.length - 1].x}
              y1={draft.points[draft.points.length - 1].y}
              x2={draft.cursor.x}
              y2={draft.cursor.y}
            />
          )}
          {draft.points.length >= MIN_POLYGON_POINTS && draft.cursor && (
            <line
              className="qws-partition-draft-edge is-closing"
              x1={draft.cursor.x}
              y1={draft.cursor.y}
              x2={draft.points[0].x}
              y2={draft.points[0].y}
            />
          )}
          {draft.points.map((point, index) => (
            <circle
              key={`${point.x}-${point.y}-${index}`}
              className={`qws-partition-draft-vertex${index === 0 ? ' is-first' : ''}`}
              cx={point.x}
              cy={point.y}
              r={4 / safeScale}
            />
          ))}
        </svg>
      )}

      {renderResizePreview()}
      {renderPolygonPreview()}

      {selected?.shape.kind === 'rect' && renderRectHandles(selected as Container & { shape: RectShape })}
      {selected?.shape.kind === 'polygon' &&
        renderPolygonHandles(
          selected as Container & { shape: { kind: 'polygon'; points: Point[] } },
        )}
    </div>
  );
}
