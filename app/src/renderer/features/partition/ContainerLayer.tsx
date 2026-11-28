/**
 * 容器层（P2）：画布态只显示淡虚线、不可交互；划分态显示实线 + 填充 + 标签牌，
 * 支持点选容器、按住拖动移动（松手时一次 commit）。
 *
 * 注意：本层在元素层**下方**，元素上的点击仍由 P1 的元素层优先接收；
 * 只有容器形状区域（以及划分态的空白层）会接事件，不覆盖整画布拦截元素。
 */

import {
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';

import { CONTAINER_COLORS } from '../../../shared/constants';
import type { Container, ContainerShape, Point } from '../../../shared/types';
import { useCharacterDoc } from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { screenToCanvas, useViewportStore } from '../../stores/viewportStore';
import type { WorkspaceMode } from '../../stores/workspaceModeStore';
import { updateContainerShape } from './partitionCommands';
import {
  containerDepthOf,
  containerNumber,
  containerParentOf,
  effectiveCategoryId,
  shapeBounds,
  shapesEqual,
  translateShape,
  UNCATEGORIZED_KEY,
} from './partitionLogic';
import { partitionUiActions, usePartitionUiStore } from './partitionStore';
import './partition.css';

export interface ContainerLayerProps {
  mode: WorkspaceMode;
}

interface MoveDrag {
  pointerId: number;
  containerId: string;
  start: Point;
  original: ContainerShape;
  moved: boolean;
}

function toRgba(hex: string, alpha: number): string {
  const value = hex.replace('#', '');
  const r = Number.parseInt(value.slice(0, 2), 16);
  const g = Number.parseInt(value.slice(2, 4), 16);
  const b = Number.parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function ContainerLayer({ mode }: ContainerLayerProps) {
  const doc = useCharacterDoc();
  const selectedIds = useSelectionStore((state) => state.containerIds);
  const scale = useViewportStore((state) => state.scale);
  const offsetX = useViewportStore((state) => state.x);
  const offsetY = useViewportStore((state) => state.y);
  const hostRect = useViewportStore((state) => state.hostRect);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const [preview, setPreview] = useState<{ containerId: string; shape: ContainerShape } | null>(null);
  const previewRef = useRef<{ containerId: string; shape: ContainerShape } | null>(null);
  const dragRef = useRef<MoveDrag | null>(null);

  const safeScale = Math.max(scale, 0.01);
  const layerStyle = {
    '--qws-partition-hairline': `${1 / safeScale}px`,
    '--qws-partition-stroke': `${1.5 / safeScale}px`,
    '--qws-partition-stroke-strong': `${2 / safeScale}px`,
    '--qws-partition-inv-scale': `${1 / safeScale}`,
  } as CSSProperties;

  if (!doc) return null;

  /* 父容器先画、子容器后画：子容器永远压在父容器之上，点击命中更直观。 */
  const orderedContainers = doc.containers
    .slice()
    .sort((a, b) => containerDepthOf(doc, a) - containerDepthOf(doc, b));

  const surfaceStyle =
    mode === 'partition' && hostRect.width > 0 && hostRect.height > 0
      ? {
          left: -offsetX / safeScale,
          top: -offsetY / safeScale,
          width: hostRect.width / safeScale,
          height: hostRect.height / safeScale,
        }
      : null;

  const clearSelection = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return;
    if (usePartitionUiStore.getState().tool !== 'select') return;
    if (useSelectionStore.getState().containerIds.length === 0) return;
    selectionActions.clearContainers();
    if (usePartitionUiStore.getState().focus === 'container') partitionUiActions.fallbackFocus();
  };

  const beginMove = (event: ReactPointerEvent<HTMLElement>, container: Container): void => {
    if (mode !== 'partition' || event.button !== 0) return;
    if (usePartitionUiStore.getState().tool !== 'select') return;
    const target = event.target as Element;
    if (target.closest('[data-partition-handle]')) return;

    event.preventDefault();
    event.stopPropagation();
    const point = screenToCanvas({ x: event.clientX, y: event.clientY });

    if (event.shiftKey) {
      selectionActions.toggleContainer(container.id);
    } else {
      selectionActions.setContainers([container.id]);
    }
    partitionUiActions.setFocus('container');
    partitionUiActions.setSelectedCategoryId(
      effectiveCategoryId(doc, container) ?? UNCATEGORIZED_KEY,
    );
    if (event.shiftKey) return;

    dragRef.current = {
      pointerId: event.pointerId,
      containerId: container.id,
      start: point,
      original: container.shape,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* 指针已经释放时忽略 */
    }
  };

  const handleMove = (event: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = screenToCanvas({ x: event.clientX, y: event.clientY });
    const dx = point.x - drag.start.x;
    const dy = point.y - drag.start.y;
    const moved = drag.moved || Math.hypot(dx * scale, dy * scale) > 3;
    const nextShape = translateShape(drag.original, Math.round(dx), Math.round(dy));
    drag.moved = moved;
    const next = moved ? { containerId: drag.containerId, shape: nextShape } : null;
    previewRef.current = next;
    setPreview(next);
  };

  const endMove = (event: ReactPointerEvent<HTMLElement>): void => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const next = previewRef.current;
    previewRef.current = null;
    setPreview(null);
    if (!drag.moved || !next || next.containerId !== drag.containerId) return;
    if (shapesEqual(drag.original, next.shape)) return;
    updateContainerShape(drag.containerId, next.shape);
  };

  const containerHandlers = (container: Container) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => beginMove(event, container),
    onPointerMove: handleMove,
    onPointerUp: endMove,
    onPointerCancel: endMove,
  });

  const renderLabel = (container: Container): ReactNode => (
    <div className="qws-partition-container__label" aria-hidden="true">
      <span className="qws-partition-container__order">{containerNumber(doc, container.id)}</span>
      <span className="qws-partition-container__title">{container.title || '（未命名容器）'}</span>
    </div>
  );

  const renderShape = (container: Container): ReactNode => {
    const shape = preview?.containerId === container.id ? preview.shape : container.shape;
    const color = CONTAINER_COLORS[container.colorIndex] ?? CONTAINER_COLORS[0];
    const selected = selectedSet.has(container.id);
    const interactive = mode === 'partition';
    const child = containerParentOf(doc, container) !== null;
    const commonStyle = {
      '--qws-container-color': color,
      '--qws-container-fill': toRgba(color, selected ? 0.14 : child ? 0.045 : 0.08),
      '--qws-container-stroke': toRgba(color, selected ? 1 : child ? 0.42 : 0.55),
      '--qws-container-label-border': toRgba(color, child ? 0.45 : 0.6),
    } as CSSProperties;

    if (shape.kind === 'rect') {
      return (
        <div
          key={container.id}
          data-partition-container={container.id}
          data-container-child={child ? 'true' : undefined}
          className={[
            'qws-partition-container',
            'qws-partition-container--rect',
            child ? 'is-child' : '',
            selected ? 'is-selected' : '',
            interactive ? '' : 'is-canvas-mode',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{
            left: shape.x,
            top: shape.y,
            width: Math.max(shape.width, 1),
            height: Math.max(shape.height, 1),
            ...commonStyle,
          }}
          {...containerHandlers(container)}
        >
          {interactive && renderLabel(container)}
        </div>
      );
    }

    const bounds = shapeBounds(shape);
    const width = Math.max(1, bounds.width);
    const height = Math.max(1, bounds.height);
    const points = shape.points
      .map((point) => `${point.x - bounds.x},${point.y - bounds.y}`)
      .join(' ');

    return (
      <div
        key={container.id}
        data-partition-container={container.id}
        data-container-child={child ? 'true' : undefined}
        className={[
          'qws-partition-container',
          'qws-partition-container--polygon',
          child ? 'is-child' : '',
          selected ? 'is-selected' : '',
          interactive ? '' : 'is-canvas-mode',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{
          left: bounds.x,
          top: bounds.y,
          width,
          height,
          ...commonStyle,
        }}
        {...containerHandlers(container)}
      >
        <svg
          className="qws-partition-container__svg"
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          aria-hidden="true"
        >
          <polygon className="qws-partition-container__polygon" points={points} />
        </svg>
        {interactive && renderLabel(container)}
      </div>
    );
  };

  return (
    <div className={`qws-partition-containers${mode === 'partition' ? ' is-partition' : ''}`} style={layerStyle}>
      {surfaceStyle && (
        <div
          className="qws-partition-containers__surface"
          style={surfaceStyle}
          onPointerDown={clearSelection}
          aria-hidden="true"
        />
      )}
      {doc.containers.length > 0
        ? orderedContainers.map(renderShape)
        : null}
    </div>
  );
}
