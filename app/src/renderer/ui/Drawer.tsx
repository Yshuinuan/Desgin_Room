import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

import { IconButton } from './IconButton';

export interface DrawerProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  title?: ReactNode;
  width?: number;
  children?: ReactNode;
}

/** 右侧抽屉：不推挤内容、无遮罩、Esc 关闭。 */
export function Drawer({ open, onOpenChange, title, width, children }: DrawerProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  useEffect(() => {
    if (!open) return;
    // 同 Modal：焦点初始化只在 open false→true 时发生，不跟随每次渲染的回调引用。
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
      previousFocusRef.current?.focus();
      previousFocusRef.current = null;
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div className="qws-drawer">
      <div
        ref={panelRef}
        className="qws-drawer__panel"
        style={width ? { width } : undefined}
        role="dialog"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
      >
        <div className="qws-drawer__header">
          <span className="qws-drawer__title">{title}</span>
          <IconButton label="关闭抽屉" onClick={() => onOpenChange(false)}>
            <X size={16} />
          </IconButton>
        </div>
        <div className="qws-drawer__body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
