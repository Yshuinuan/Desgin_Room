import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

import { IconButton } from './IconButton';

export interface ModalProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  width?: number;
  ariaLabel?: string;
}

/** 通用弹层：Esc 关闭、点遮罩关闭、打开时聚焦面板并在关闭后还原焦点。 */
export function Modal({
  open,
  onOpenChange,
  title,
  children,
  footer,
  width,
  ariaLabel,
}: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    if (!open) return;
    // 只在打开时记录一次焦点并聚焦面板；依赖不能包含每次渲染都会变的 onOpenChange，
    // 否则输入框里的每次 state 更新都会让 cleanup 把焦点抢回面板，IME 组合被打断。
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onOpenChangeRef.current(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      // 只在关闭 / 卸载时还原焦点。
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="qws-modal"
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel ?? (typeof title === 'string' ? title : undefined)}
    >
      <div className="qws-modal__backdrop" onClick={() => onOpenChange(false)} />
      <div
        ref={panelRef}
        className="qws-modal__panel"
        style={width ? { width } : undefined}
        tabIndex={-1}
      >
        <div className="qws-modal__header">
          <span className="qws-modal__title">{title}</span>
          <IconButton label="关闭" onClick={() => onOpenChange(false)}>
            <X size={16} />
          </IconButton>
        </div>
        <div className="qws-modal__body">{children}</div>
        {footer !== undefined && <div className="qws-modal__footer">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
