import { useEffect, useRef } from 'react';

import { X } from 'lucide-react';

import type { ToastTone } from '../stores/uiStore';
import { IconButton } from './IconButton';
import { cx } from './utils';

export interface ToastProps {
  message: string;
  tone: ToastTone;
  durationMs: number;
  onClose(): void;
}

export function Toast({ message, tone, durationMs, onClose }: ToastProps) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const timer = setTimeout(() => closeRef.current(), Math.max(800, durationMs));
    return () => clearTimeout(timer);
  }, [durationMs]);

  return (
    <div className={cx('qws-toast', `qws-toast--${tone}`)} role="status">
      <span className="qws-toast__message">{message}</span>
      <IconButton label="关闭提示" size="sm" onClick={onClose}>
        <X size={12} />
      </IconButton>
    </div>
  );
}
