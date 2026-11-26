/**
 * 画布态左侧工具栏（R9）：选择 / 选图 / 加文本 / 画箭头 / 插入词条 / 撤销重做 / 缩放。
 * 顶部模式与报告入口由 P0 的 WorkspaceToolbar 负责，这里不重复。
 */

import type { MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  ImagePlus,
  Maximize,
  MousePointer2,
  Percent,
  Redo2,
  Type,
  Undo2,
} from 'lucide-react';

import { boundsOfElements } from '../../../shared/domain';
import { characterActions, useCanRedo, useCanUndo, useCharacterDoc } from '../../stores/characterStore';
import { openContextMenu, type ContextMenuEntry } from '../../stores/uiStore';
import { useViewportStore, viewportActions } from '../../stores/viewportStore';
import { CanvasErrorBoundary } from './CanvasErrorBoundary';
import { canvasUiActions, useCanvasUiStore } from './canvasUi';
import { beginNewTextAtViewportCenter, ensureTermsLoaded, pickCanvasImages } from './commands';
import './canvas.css';

const ZOOM_PRESETS = [50, 100, 200, 400];

export function CanvasToolbar() {
  return (
    <CanvasErrorBoundary label="画布工具栏">
      <CanvasToolbarInner />
    </CanvasErrorBoundary>
  );
}

interface ToolButtonProps {
  label: string;
  title?: string;
  active?: boolean;
  disabled?: boolean;
  onClick?: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  children: ReactNode;
}

function ToolButton({ label, title, active = false, disabled = false, onClick, children }: ToolButtonProps) {
  return (
    <button
      type="button"
      className={`qws-canvas-tool${active ? ' is-active' : ''}`}
      aria-pressed={active || undefined}
      disabled={disabled}
      title={title ?? label}
      onClick={onClick}
    >
      <span className="qws-canvas-tool__icon" aria-hidden="true">
        {children}
      </span>
      <span className="qws-canvas-tool__label">{label}</span>
    </button>
  );
}

function CanvasToolbarInner() {
  const doc = useCharacterDoc();
  const scale = useViewportStore((state) => state.scale);
  const tool = useCanvasUiStore((state) => state.tool);
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();

  const fitAll = (): void => {
    const bounds = boundsOfElements(doc?.elements ?? []);
    if (bounds) viewportActions.fitTo(bounds);
    else viewportActions.resetZoom();
  };

  const showZoomMenu = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const hostRect = useViewportStore.getState().hostRect;
    const anchor = {
      x: hostRect.left + hostRect.width / 2,
      y: hostRect.top + hostRect.height / 2,
    };
    const items: ContextMenuEntry[] = ZOOM_PRESETS.map((preset) => ({
      id: `zoom-${preset}`,
      label: `${preset}%`,
      shortcut: Math.round(scale * 100) === preset ? '当前' : undefined,
      onSelect: () => viewportActions.zoomAt(anchor, preset / 100 / scale),
    }));
    items.push(
      { id: 'zoom-fit', label: '显示全部', onSelect: fitAll },
      { id: 'zoom-100', label: '100%', onSelect: () => viewportActions.resetZoom() },
    );
    openContextMenu(rect.right + 4, rect.top, items);
  };

  return (
    <div className="qws-canvas-tools" role="toolbar" aria-label="画布工具">
      <ToolButton
        label="选择"
        title="选择与移动（Esc 取消当前工具）"
        active={tool === 'select'}
        onClick={() => canvasUiActions.setTool('select')}
      >
        <MousePointer2 size={16} />
      </ToolButton>
      <ToolButton label="选图" title="从本地选择图片" onClick={() => void pickCanvasImages()}>
        <ImagePlus size={16} />
      </ToolButton>
      <ToolButton label="加文本" title="在视口中心新建文本" onClick={beginNewTextAtViewportCenter}>
        <Type size={16} />
      </ToolButton>
      <ToolButton
        label="箭头"
        title="从一点拖到另一点画箭头（Esc 取消）"
        active={tool === 'arrow'}
        onClick={() => canvasUiActions.toggleTool('arrow')}
      >
        <ArrowUpRight size={16} />
      </ToolButton>
      <ToolButton
        label="词条"
        title="插入词条卡"
        onClick={() => {
          ensureTermsLoaded();
          canvasUiActions.openTermPicker();
        }}
      >
        <BookOpen size={16} />
      </ToolButton>

      <div className="qws-canvas-tools__divider" />

      <ToolButton label="撤销" title="撤销（Ctrl+Z）" disabled={!canUndo} onClick={() => characterActions.undo()}>
        <Undo2 size={16} />
      </ToolButton>
      <ToolButton
        label="重做"
        title="重做（Ctrl+Shift+Z）"
        disabled={!canRedo}
        onClick={() => characterActions.redo()}
      >
        <Redo2 size={16} />
      </ToolButton>

      <div className="qws-canvas-tools__divider" />

      <ToolButton label={`${Math.round(scale * 100)}%`} title="缩放（选择百分比）" onClick={showZoomMenu}>
        <Percent size={16} />
      </ToolButton>
      <ToolButton label="显示全部" title="缩放到能看见全部元素" onClick={fitAll}>
        <Maximize size={16} />
      </ToolButton>
      <ToolButton label="100%" title="缩放回 100%" onClick={() => viewportActions.resetZoom()}>
        <span className="qws-canvas-tool__zoom">1:1</span>
      </ToolButton>
    </div>
  );
}
