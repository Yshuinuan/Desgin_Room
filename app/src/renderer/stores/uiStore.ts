/** UI store（§7.2）：Toast、确认弹窗、右键菜单、抽屉。UIHost 负责渲染。 */

import type { ReactNode } from 'react';
import { create } from 'zustand';

import { createId } from '../../shared/ids';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  message: string;
  tone: ToastTone;
  durationMs: number;
}

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

export interface ConfirmState extends ConfirmOptions {
  id: string;
}

export interface ContextMenuEntry {
  id: string;
  label?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
  onSelect?: () => void;
}

export interface ContextMenuState {
  id: string;
  x: number;
  y: number;
  items: ContextMenuEntry[];
}

export interface DrawerState {
  id: string;
  title?: string;
  content: ReactNode;
  width?: number;
}

export interface UIState {
  toasts: ToastItem[];
  confirm: ConfirmState | null;
  contextMenu: ContextMenuState | null;
  drawer: DrawerState | null;
}

export const useUIStore = create<UIState>(() => ({
  toasts: [],
  confirm: null,
  contextMenu: null,
  drawer: null,
}));

let confirmResolver: ((value: boolean) => void) | null = null;

export const uiActions = {
  toast(message: string, tone: ToastTone = 'info', durationMs = 2800): string {
    const id = createId(8);
    useUIStore.setState((state) => ({
      toasts: [...state.toasts, { id, message, tone, durationMs }],
    }));
    return id;
  },

  dismissToast(id: string): void {
    useUIStore.setState((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },

  /** 打开确认弹窗，resolve 用户选择；已有弹窗时先把上一个按取消处理。 */
  confirm(options: ConfirmOptions): Promise<boolean> {
    if (confirmResolver) uiActions.resolveConfirm(false);
    return new Promise<boolean>((resolve) => {
      confirmResolver = resolve;
      useUIStore.setState({ confirm: { id: createId(8), ...options } });
    });
  },

  resolveConfirm(value: boolean): void {
    const resolver = confirmResolver;
    confirmResolver = null;
    useUIStore.setState({ confirm: null });
    resolver?.(value);
  },

  openContextMenu(x: number, y: number, items: ContextMenuEntry[]): void {
    useUIStore.setState({ contextMenu: { id: createId(8), x, y, items } });
  },

  closeContextMenu(): void {
    useUIStore.setState({ contextMenu: null });
  },

  openDrawer(drawer: Omit<DrawerState, 'id'>): void {
    useUIStore.setState({ drawer: { id: createId(8), ...drawer } });
  },

  closeDrawer(): void {
    useUIStore.setState({ drawer: null });
  },
};

export const toast = uiActions.toast;
export const confirm = uiActions.confirm;
export const openContextMenu = uiActions.openContextMenu;
export const closeContextMenu = uiActions.closeContextMenu;
export const openDrawer = uiActions.openDrawer;
export const closeDrawer = uiActions.closeDrawer;
