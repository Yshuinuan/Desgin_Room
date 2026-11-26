/**
 * 画布内联编辑器：文本块编辑 / 箭头标签编辑。
 *
 * 都渲染在世界层里，随画布缩放；箭头标签用反向缩放保持可读的屏幕尺寸。
 * 回车 / 失焦提交，Esc 的语义按任务书：
 * - 文本 Esc 退出并保留内容（空内容提交后删除元素）；
 * - 箭头标签 Esc 取消本次修改。
 */

import { useEffect, useRef, useState, type CSSProperties } from 'react';

import type { TextColor, TextSize } from '../../../shared/types';
import { isImeEnter } from '../../ui';
import { TEXT_STYLE_METRICS, textFontWeight } from './textMeasure';

export interface TextEditorProps {
  x: number;
  y: number;
  width: number;
  height: number;
  initialText: string;
  size: TextSize;
  bold: boolean;
  color: TextColor;
  onCommit(text: string): void;
}

export function TextEditor({
  x,
  y,
  width,
  height,
  initialText,
  size,
  bold,
  color,
  onCommit,
}: TextEditorProps) {
  const [value, setValue] = useState(initialText);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const doneRef = useRef(false);
  const valueRef = useRef(initialText);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const frame = window.requestAnimationFrame(() => {
      textarea.focus();
      const end = textarea.value.length;
      textarea.setSelectionRange(end, end);
      textarea.style.height = 'auto';
      textarea.style.height = `${textarea.scrollHeight}px`;
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    textarea.style.height = `${textarea.scrollHeight}px`;
  }, [value]);

  const commit = (): void => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommit(valueRef.current);
  };

  const metrics = TEXT_STYLE_METRICS[size];
  const style: CSSProperties = {
    left: x,
    top: y,
    width,
    minHeight: Math.max(24, height),
    fontSize: metrics.fontSize,
    lineHeight: metrics.lineHeight,
    fontWeight: textFontWeight(size, bold),
  };

  return (
    <textarea
      ref={textareaRef}
      className={`qws-canvas-text-editor qws-canvas-text--color-${color}`}
      style={style}
      value={value}
      spellCheck={false}
      aria-label="编辑文本"
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        // 组合期 Enter 是输入法选词，不换行、不提交。
        if (isImeEnter(event)) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          commit();
        }
      }}
    />
  );
}

export interface ArrowLabelEditorProps {
  x: number;
  y: number;
  initialLabel: string;
  onCommit(label: string): void;
  onCancel(): void;
}

export function ArrowLabelEditor({
  x,
  y,
  initialLabel,
  onCommit,
  onCancel,
}: ArrowLabelEditorProps) {
  const [value, setValue] = useState(initialLabel);
  const inputRef = useRef<HTMLInputElement>(null);
  const doneRef = useRef(false);
  const valueRef = useRef(initialLabel);

  useEffect(() => {
    valueRef.current = value;
  }, [value]);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const frame = window.requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const commit = (): void => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCommit(valueRef.current.trim());
  };

  const cancel = (): void => {
    if (doneRef.current) return;
    doneRef.current = true;
    onCancel();
  };

  const style: CSSProperties = { left: x, top: y - 8 };

  return (
    <input
      ref={inputRef}
      className="qws-canvas-arrow-label-editor"
      style={style}
      value={value}
      spellCheck={false}
      maxLength={200}
      placeholder="箭头说明（可空）"
      aria-label="编辑箭头说明"
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (isImeEnter(event)) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
        }
      }}
    />
  );
}
