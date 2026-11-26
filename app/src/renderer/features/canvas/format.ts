/** 画布显示用的小格式化函数（不放业务规则）。 */

import {
  ELEMENT_TYPE_LABELS,
  TERM_KIND_LABELS,
  TEXT_COLOR_LABELS,
  TEXT_SIZE_LABELS,
} from '../../../shared/constants';
import type {
  CanvasElement,
  ElementType,
  TermKind,
  TermWithStats,
  TextColor,
  TextSize,
} from '../../../shared/types';

export function formatBytes(byteSize: number): string {
  if (!Number.isFinite(byteSize) || byteSize < 0) return '—';
  if (byteSize < 1024) return `${Math.round(byteSize)} B`;
  if (byteSize < 1024 * 1024) return `${(byteSize / 1024).toFixed(1)} KB`;
  return `${(byteSize / 1024 / 1024).toFixed(1)} MB`;
}

export function formatSize(width: number, height: number): string {
  const w = Math.round(width);
  const h = Math.round(height);
  return `${w} × ${h}`;
}

export function formatPoint(point: { x: number; y: number }): string {
  return `(${Math.round(point.x)}, ${Math.round(point.y)})`;
}

export function typeLabel(type: ElementType): string {
  return ELEMENT_TYPE_LABELS[type];
}

export function textSizeLabel(size: TextSize): string {
  return TEXT_SIZE_LABELS[size];
}

export function textColorLabel(color: TextColor): string {
  return TEXT_COLOR_LABELS[color];
}

export function termKindLabel(kind: TermKind): string {
  return TERM_KIND_LABELS[kind];
}

function shorten(value: string, max = 24): string {
  const compact = value.replace(/\s+/g, ' ').trim();
  if (compact.length <= max) return compact;
  return `${compact.slice(0, max)}…`;
}

/** 元素在检查器 / 箭头绑定里的显示名。 */
export function elementDisplayName(
  element: CanvasElement,
  terms: readonly TermWithStats[] = [],
): string {
  switch (element.type) {
    case 'image':
      return shorten(element.originalName || element.fileName || '未命名图片');
    case 'text':
      return element.text.trim() === '' ? '空文本' : shorten(element.text);
    case 'arrow':
      return element.label.trim() === '' ? '未命名箭头' : shorten(element.label);
    case 'termCard': {
      const term = terms.find((item) => item.id === element.termId);
      return term ? shorten(term.name) : '词条缺失';
    }
    default:
      return '元素';
  }
}

/** 带类型的显示名，如「图片 · 立绘.png」。 */
export function elementDisplayNameWithType(
  element: CanvasElement,
  terms: readonly TermWithStats[] = [],
): string {
  return `${typeLabel(element.type)} · ${elementDisplayName(element, terms)}`;
}

export function termDisplayName(
  termId: string,
  terms: readonly TermWithStats[] = [],
): string {
  const term = terms.find((item) => item.id === termId);
  return term ? term.name : '词条缺失';
}
