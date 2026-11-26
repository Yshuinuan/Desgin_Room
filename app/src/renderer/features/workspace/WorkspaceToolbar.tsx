import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { FileText, Maximize, Redo2, Undo2 } from 'lucide-react';

import { boundsOfElements } from '../../../shared/domain';
import { Button, IconButton } from '../../ui';
import { characterActions, useCanRedo, useCanUndo, useCharacterDoc } from '../../stores/characterStore';
import { openContextMenu, toast, type ContextMenuEntry } from '../../stores/uiStore';
import { useViewport, useViewportStore, viewportActions } from '../../stores/viewportStore';
import {
  useWorkspaceModeStore,
  workspaceModeActions,
  type WorkspaceMode,
} from '../../stores/workspaceModeStore';

const ZOOM_PRESETS = [50, 100, 200, 400];

/** 工作台顶部工具行（R12）：模式切换、撤销重做、缩放百分比、显示全部。 */
export function WorkspaceToolbar() {
  const { characterId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const mode = useWorkspaceModeStore((state) => state.mode);
  const canUndo = useCanUndo();
  const canRedo = useCanRedo();
  const doc = useCharacterDoc();
  const { scale, fitTo } = useViewport();

  const switchMode = async (next: WorkspaceMode): Promise<void> => {
    const ok = await workspaceModeActions.setMode(next);
    if (!ok) {
      toast('保存失败，已取消切换模式；请先在状态条重试保存', 'error');
      return;
    }
    // 只改 mode，?focus / ?category / ?container 原样保留（R12）
    const params = new URLSearchParams(searchParams);
    if (next === 'partition') params.set('mode', 'partition');
    else params.delete('mode');
    setSearchParams(params, { replace: true });
  };

  const handleFit = (): void => {
    const bounds = boundsOfElements(doc?.elements ?? []);
    if (bounds) fitTo(bounds);
    else viewportActions.resetZoom();
  };

  const showZoomMenu = (event: React.MouseEvent<HTMLElement>): void => {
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
    items.push({ id: 'zoom-fit', label: '适应窗口', onSelect: handleFit });
    openContextMenu(rect.left, rect.bottom + 4, items);
  };

  return (
    <div className="qws-workspace__toolbar">
      <div className="qws-mode-switch" role="tablist" aria-label="工作台模式">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'canvas'}
          className={`qws-mode-switch__option${mode === 'canvas' ? ' is-active' : ''}`}
          onClick={() => void switchMode('canvas')}
        >
          画布
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'partition'}
          className={`qws-mode-switch__option${mode === 'partition' ? ' is-active' : ''}`}
          onClick={() => void switchMode('partition')}
        >
          划分
        </button>
      </div>

      <div className="qws-toolbar-divider" />

      <IconButton
        label="撤销（Ctrl+Z）"
        disabled={!canUndo}
        onClick={() => characterActions.undo()}
      >
        <Undo2 size={16} />
      </IconButton>
      <IconButton
        label="重做（Ctrl+Shift+Z）"
        disabled={!canRedo}
        onClick={() => characterActions.redo()}
      >
        <Redo2 size={16} />
      </IconButton>

      <div className="qws-toolbar-divider" />

      <Button variant="ghost" size="sm" onClick={showZoomMenu} title="缩放">
        {Math.round(scale * 100)}%
      </Button>
      <IconButton label="显示全部" onClick={handleFit}>
        <Maximize size={16} />
      </IconButton>

      <div className="qws-toolbar-spacer" />

      {characterId && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => navigate(`/character/${characterId}/report`)}
        >
          <FileText size={14} aria-hidden="true" />
          报告
        </Button>
      )}
    </div>
  );
}
