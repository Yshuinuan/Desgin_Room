/**
 * 画布四类元素的只读视图 + 选中框 / 把手（P1）。
 *
 * 视图只负责外观，不处理点击：所有指针事件由 ElementLayer 在根节点上统一委派，
 * 这样 React.memo 可以只按元素数据重渲染，缩放 / 平移时不重画 500 个节点。
 */

import { memo, useEffect, useState, type CSSProperties } from 'react';
import { ImageOff } from 'lucide-react';

import { CONTAINER_COLORS } from '../../../shared/constants';
import { elementBounds, termIsEmpty } from '../../../shared/domain';
import { termKindLabel as sharedTermKindLabel } from '../../../shared/kinds';
import type {
  CanvasElement,
  KindConfig,
  Point,
  TermWithStats,
} from '../../../shared/types';
import { characterImageUrl } from '../../../shared/urls';
import type { WorkspaceMode } from '../../stores/workspaceModeStore';
import {
  arrowHeadMetrics,
  arrowHeadPoints,
  boundsUnion,
  normalizeArrowColorIndex,
  normalizeArrowStrokeWidth,
  type ResizeHandle,
} from './geometry';

export interface ElementViewProps {
  element: CanvasElement;
  characterId: string | null;
  terms: readonly TermWithStats[];
  selected: boolean;
  /** P6c：画布词条卡类型从品类 catalog 取显示名；缺省回退旧六值。 */
  kinds?: readonly KindConfig[];
}

function boxStyle(element: CanvasElement): CSSProperties {
  return {
    left: element.x,
    top: element.y,
    width: element.width,
    height: element.height,
    zIndex: element.z,
  };
}

function arrowDirection(start: Point, end: Point, length: number, width: number): string {
  return arrowHeadPoints(start, end, length, width)
    .map((point) => `${point.x},${point.y}`)
    .join(' ');
}

/* ------------------------------------------------------------------ */
/* 图片                                                                */
/* ------------------------------------------------------------------ */

export const ImageElementView = memo(function ImageElementView({
  element,
  characterId,
  selected,
}: ElementViewProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [element.id, element.type === 'image' ? element.fileName : '']);

  if (element.type !== 'image') return null;
  const url =
    characterId && element.fileName
      ? characterImageUrl(characterId, element.fileName)
      : null;

  return (
    <div
      className={`qws-canvas-el qws-canvas-el--image${selected ? ' is-selected' : ''}${
        failed || !url ? ' is-missing' : ''
      }`}
      style={boxStyle(element)}
      data-element-id={element.id}
      data-element-type="image"
      title={element.originalName || element.fileName}
    >
      {failed || !url ? (
        <div className="qws-canvas-image__missing">
          <ImageOff size={22} aria-hidden="true" />
          <span className="qws-canvas-image__missing-name">
            {element.originalName || element.fileName || '图片文件缺失'}
          </span>
          <span className="qws-canvas-image__missing-tag">文件缺失</span>
        </div>
      ) : (
        <img
          className="qws-canvas-image__img"
          src={url}
          alt={element.originalName || element.fileName}
          draggable={false}
          onError={() => setFailed(true)}
        />
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* 文本                                                                */
/* ------------------------------------------------------------------ */

export const TextElementView = memo(function TextElementView({
  element,
  selected,
}: ElementViewProps) {
  if (element.type !== 'text') return null;
  return (
    <div
      className={`qws-canvas-el qws-canvas-el--text qws-canvas-text qws-canvas-text--${element.size}${
        element.bold ? ' is-bold' : ''
      } qws-canvas-text--color-${element.color}${selected ? ' is-selected' : ''}`}
      style={boxStyle(element)}
      data-element-id={element.id}
      data-element-type="text"
    >
      <div className="qws-canvas-text__body">{element.text}</div>
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* 箭头                                                                */
/* ------------------------------------------------------------------ */

export const ArrowElementView = memo(function ArrowElementView({
  element,
  selected,
}: ElementViewProps) {
  if (element.type !== 'arrow') return null;
  const bounds = elementBounds(element);
  const padding = 24;
  const left = bounds.x - padding;
  const top = bounds.y - padding;
  const width = Math.max(bounds.width + padding * 2, 1);
  const height = Math.max(bounds.height + padding * 2, 1);
  const start = { x: element.start.x - left, y: element.start.y - top };
  const end = { x: element.end.x - left, y: element.end.y - top };
  const mid = {
    x: (element.start.x + element.end.x) / 2,
    y: (element.start.y + element.end.y) / 2,
  };
  const head = (() => {
    const metrics = arrowHeadMetrics(element.strokeWidth);
    return arrowDirection(start, end, metrics.length, metrics.width);
  })();
  const strokeWidth = normalizeArrowStrokeWidth(element.strokeWidth);
  const color = CONTAINER_COLORS[normalizeArrowColorIndex(element.colorIndex)];
  const bindStart = element.startElementId !== null;
  const bindEnd = element.endElementId !== null;

  return (
    <div
      className={`qws-canvas-el qws-canvas-el--arrow${selected ? ' is-selected' : ''}`}
      style={{ left: 0, top: 0, width: 0, height: 0, zIndex: element.z }}
      data-element-id={element.id}
      data-element-type="arrow"
    >
      <svg
        className="qws-canvas-arrow__svg"
        style={{ left, top, width, height }}
        viewBox={`0 0 ${width} ${height}`}
        aria-hidden="true"
      >
        <line
          className="qws-canvas-arrow__line"
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
          stroke={color}
          strokeWidth={strokeWidth}
        />
        <line
          className="qws-canvas-arrow__hit"
          x1={start.x}
          y1={start.y}
          x2={end.x}
          y2={end.y}
        />
        {head && <polygon className="qws-canvas-arrow__head" points={head} fill={color} />}
      </svg>

      <span
        className={`qws-canvas-arrow__endpoint${bindStart ? ' is-bound' : ''}`}
        style={{ left: element.start.x, top: element.start.y, backgroundColor: color }}
      />
      <span
        className={`qws-canvas-arrow__endpoint${bindEnd ? ' is-bound' : ''}`}
        style={{ left: element.end.x, top: element.end.y, backgroundColor: color }}
      />

      {element.aiOrigin ? null : element.label.trim() !== '' ? (
        <span
          className="qws-canvas-arrow__label"
          style={{ left: mid.x, top: mid.y - 8 }}
          title={element.label}
        >
          {element.label}
        </span>
      ) : (
        selected && (
          <span className="qws-canvas-arrow__label-hint" style={{ left: mid.x, top: mid.y - 8 }}>
            ＋ 添加说明
          </span>
        )
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* 词条卡                                                              */
/* ------------------------------------------------------------------ */

export const TermCardElementView = memo(function TermCardElementView({
  element,
  terms,
  selected,
  kinds = [],
}: ElementViewProps) {
  if (element.type !== 'termCard') return null;
  const term = terms.find((item) => item.id === element.termId);
  const empty = term ? termIsEmpty(term) : false;
  const kindLabel = term ? sharedTermKindLabel(term.kind, kinds) : '无法读取';

  return (
    <div
      className={`qws-canvas-el qws-canvas-el--termcard qws-canvas-termcard${
        selected ? ' is-selected' : ''
      }${empty ? ' is-empty' : ''}${term ? '' : ' is-missing'}`}
      style={boxStyle(element)}
      data-element-id={element.id}
      data-element-type="termCard"
      title={term ? `${term.name} · ${kindLabel}` : '词条缺失'}
    >
      <span className="qws-canvas-termcard__beam" aria-hidden="true" />
      <div className="qws-canvas-termcard__head">
        <span className="qws-canvas-termcard__diamond" aria-hidden="true" />
        <span className="qws-canvas-termcard__name">{term ? term.name : '词条缺失'}</span>
      </div>
      <div className="qws-canvas-termcard__meta">
        <span className="qws-canvas-termcard__kind">{kindLabel}</span>
      </div>
    </div>
  );
});

/* ------------------------------------------------------------------ */
/* 选中框与把手                                                        */
/* ------------------------------------------------------------------ */

function handleCoordinates(bounds: {
  x: number;
  y: number;
  width: number;
  height: number;
}, handle: ResizeHandle): Point {
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const left = bounds.x;
  const right = bounds.x + bounds.width;
  const top = bounds.y;
  const bottom = bounds.y + bounds.height;
  switch (handle) {
    case 'nw':
      return { x: left, y: top };
    case 'n':
      return { x: centerX, y: top };
    case 'ne':
      return { x: right, y: top };
    case 'e':
      return { x: right, y: centerY };
    case 'se':
      return { x: right, y: bottom };
    case 's':
      return { x: centerX, y: bottom };
    case 'sw':
      return { x: left, y: bottom };
    default:
      return { x: left, y: centerY };
  }
}

const CURSOR_BY_HANDLE: Record<ResizeHandle, string> = {
  nw: 'nwse-resize',
  n: 'ns-resize',
  ne: 'nesw-resize',
  e: 'ew-resize',
  se: 'nwse-resize',
  s: 'ns-resize',
  sw: 'nesw-resize',
  w: 'ew-resize',
};

export interface SelectionOverlayProps {
  elements: readonly CanvasElement[];
  mode: WorkspaceMode;
  handles: readonly ResizeHandle[];
}

/**
 * 选中态：单选显示包围框 + 把手；多选显示整体虚线框（个人元素仍由视图 outline 标记）。
 * 划分态不显示任何把手（R5 / AC8），所以这里直接不渲染。
 */
export function SelectionOverlay({ elements, mode, handles }: SelectionOverlayProps) {
  if (mode === 'partition' || elements.length === 0) return null;

  if (elements.length > 1) {
    const bounds = boundsUnion(elements.map((element) => elementBounds(element)));
    if (!bounds) return null;
    return (
      <div
        className="qws-canvas-selection-box is-multi"
        style={{
          left: bounds.x,
          top: bounds.y,
          width: bounds.width,
          height: bounds.height,
        }}
        aria-hidden="true"
      />
    );
  }

  const element = elements[0];
  const bounds = elementBounds(element);

  if (element.type === 'arrow') {
    const arrowColor = CONTAINER_COLORS[normalizeArrowColorIndex(element.colorIndex)];
    return (
      <div className="qws-canvas-selection" aria-hidden="true">
        <div
          className="qws-canvas-selection-box is-arrow"
          style={{
            left: bounds.x,
            top: bounds.y,
            width: bounds.width,
            height: bounds.height,
          }}
        />
        {(['start', 'end'] as const).map((side) => {
          const end = side === 'start' ? element.start : element.end;
          const bound =
            side === 'start' ? element.startElementId !== null : element.endElementId !== null;
          return (
            <span
              key={side}
              className={`qws-canvas-handle qws-canvas-handle--arrow${bound ? ' is-bound' : ''}`}
              style={{
                left: end.x,
                top: end.y,
                cursor: 'crosshair',
                backgroundColor: arrowColor,
              }}
              data-canvas-handle={side}
              data-element-id={element.id}
              data-handle-side={side}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div className="qws-canvas-selection" aria-hidden="true">
      <div
        className="qws-canvas-selection-box"
        style={{ left: bounds.x, top: bounds.y, width: bounds.width, height: bounds.height }}
      />
      {handles.map((handle) => {
        const position = handleCoordinates(bounds, handle);
        return (
          <span
            key={handle}
            className={`qws-canvas-handle qws-canvas-handle--${handle}`}
            style={{
              left: position.x,
              top: position.y,
              cursor: CURSOR_BY_HANDLE[handle],
            }}
            data-canvas-handle={handle}
            data-element-id={element.id}
          />
        );
      })}
    </div>
  );
}
