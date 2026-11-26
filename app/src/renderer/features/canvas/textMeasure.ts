/**
 * 文本块测量（R2）：宽度随内容、上限 520，高度按换行自适应。
 *
 * 用一个离屏 DOM 节点按与画布文本完全相同的字体参数测量，保证「测量结果 = 渲染尺寸」。
 * 纯逻辑单测覆盖不到像素结果，这里只做兜底估算；真实尺寸由 Electron 渲染进程量。
 */

import type { TextSize } from '../../../shared/types';
import { TEXT_MAX_WIDTH, TEXT_MIN_WIDTH } from './geometry';

export interface TextStyleMetrics {
  fontSize: number;
  lineHeight: number;
  fontWeight: number;
  paddingX: number;
  paddingY: number;
}

export const TEXT_STYLE_METRICS: Record<TextSize, TextStyleMetrics> = {
  body: { fontSize: 14, lineHeight: 1.8, fontWeight: 400, paddingX: 8, paddingY: 4 },
  emphasis: { fontSize: 18, lineHeight: 1.5, fontWeight: 500, paddingX: 8, paddingY: 4 },
  annotation: { fontSize: 12, lineHeight: 1.6, fontWeight: 400, paddingX: 8, paddingY: 4 },
};

export const TEXT_FONT_FAMILY =
  'system-ui, -apple-system, "Segoe UI", "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';

export function textFontWeight(size: TextSize, bold: boolean): number {
  return bold ? 600 : TEXT_STYLE_METRICS[size].fontWeight;
}

export interface MeasuredText {
  width: number;
  height: number;
}

let measurer: HTMLDivElement | null = null;

function ensureMeasurer(): HTMLDivElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  if (measurer) return measurer;
  const element = document.createElement('div');
  element.setAttribute('aria-hidden', 'true');
  element.style.position = 'absolute';
  element.style.left = '-10000px';
  element.style.top = '0';
  element.style.visibility = 'hidden';
  element.style.pointerEvents = 'none';
  element.style.boxSizing = 'border-box';
  element.style.whiteSpace = 'pre-wrap';
  element.style.overflowWrap = 'anywhere';
  element.style.wordBreak = 'break-word';
  element.style.margin = '0';
  element.style.border = '0';
  element.style.fontFamily = TEXT_FONT_FAMILY;
  element.style.fontStyle = 'normal';
  element.style.letterSpacing = 'normal';
  document.body.appendChild(element);
  measurer = element;
  return element;
}

/** 无 DOM 环境（单测 / 非渲染进程）的兜底估算，只保证不返回 0。 */
function approximateMeasure(text: string, size: TextSize, forcedWidth?: number): MeasuredText {
  const metrics = TEXT_STYLE_METRICS[size];
  const lines = text.split('\n');
  const widest = lines.reduce((max, line) => {
    let width = 0;
    for (const char of Array.from(line)) {
      width += /[\u2e80-\u9fff\uff00-\uffef]/.test(char) ? metrics.fontSize : metrics.fontSize * 0.56;
    }
    return Math.max(max, width);
  }, 0);
  const width = Math.max(
    TEXT_MIN_WIDTH,
    Math.min(TEXT_MAX_WIDTH, Math.ceil(forcedWidth ?? widest) + metrics.paddingX * 2),
  );
  const contentWidth = Math.max(1, width - metrics.paddingX * 2);
  const totalLines = lines.reduce(
    (sum, line) => sum + Math.max(1, Math.ceil((line.length * metrics.fontSize) / contentWidth)),
    0,
  );
  return {
    width,
    height: Math.max(
      24,
      Math.ceil(totalLines * metrics.fontSize * metrics.lineHeight + metrics.paddingY * 2),
    ),
  };
}

/**
 * 量文本块尺寸。
 * - 不传 `forcedWidth`：宽度随内容（上限 520），返回自然宽 + 对应高。
 * - 传 `forcedWidth`：按该宽度重排，返回夹在 [48, 520] 的宽度与自适应高（用于拖把手改宽）。
 */
export function measureTextBlock(
  text: string,
  size: TextSize,
  bold: boolean,
  forcedWidth?: number,
): MeasuredText {
  const element = ensureMeasurer();
  if (!element) return approximateMeasure(text, size, forcedWidth);

  const metrics = TEXT_STYLE_METRICS[size];
  element.style.fontSize = `${metrics.fontSize}px`;
  element.style.lineHeight = String(metrics.lineHeight);
  element.style.fontWeight = String(textFontWeight(size, bold));
  element.style.padding = `${metrics.paddingY}px ${metrics.paddingX}px`;

  if (forcedWidth !== undefined) {
    const width = Math.round(
      Math.min(TEXT_MAX_WIDTH, Math.max(TEXT_MIN_WIDTH, Number.isFinite(forcedWidth) ? forcedWidth : TEXT_MIN_WIDTH)),
    );
    element.style.width = `${width}px`;
    element.style.maxWidth = `${TEXT_MAX_WIDTH}px`;
    element.textContent = text.length > 0 ? text : ' ';
    const height = Math.max(24, Math.ceil(element.offsetHeight));
    return { width, height };
  }

  element.style.width = 'max-content';
  element.style.maxWidth = `${TEXT_MAX_WIDTH}px`;
  element.textContent = text.length > 0 ? text : ' ';
  const width = Math.round(
    Math.min(TEXT_MAX_WIDTH, Math.max(TEXT_MIN_WIDTH, element.offsetWidth)),
  );
  // 宽度被夹到 520 时 offsetHeight 已经是换行后的高度；夹宽不改变布局宽度的情况也成立。
  const height = Math.max(24, Math.ceil(element.offsetHeight));
  return { width, height };
}
