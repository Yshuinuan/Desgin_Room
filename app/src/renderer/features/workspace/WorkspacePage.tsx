import { useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { Button } from '../../ui';
import {
  characterActions,
  useCharacterLoadError,
  useCharacterStatus,
} from '../../stores/characterStore';
import {
  useWorkspaceModeStore,
  workspaceModeActions,
  type WorkspaceMode,
} from '../../stores/workspaceModeStore';
import { CanvasInspector } from '../canvas/CanvasInspector';
import { CanvasToolbar } from '../canvas/CanvasToolbar';
import { CategoryTree } from '../partition/CategoryTree';
import { PartitionInspector } from '../partition/PartitionInspector';
import { PartitionToolbar } from '../partition/PartitionToolbar';
import { CanvasHost } from './CanvasHost';
import { StatusBar } from './StatusBar';
import { WorkspaceToolbar } from './WorkspaceToolbar';

/**
 * 工作台（R12）：顶部工具行 + 左工具条 + （划分态）左树 + CanvasHost + 右检查器 + 状态条。
 * `?focus` / `?mode` / `?category` / `?container` 原样保留。
 */
export function WorkspacePage() {
  const { characterId } = useParams<{ characterId: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const status = useCharacterStatus();
  const { message: loadError, path: loadErrorPath } = useCharacterLoadError();
  const mode = useWorkspaceModeStore((state) => state.mode);
  const urlMode: WorkspaceMode =
    searchParams.get('mode') === 'partition' ? 'partition' : 'canvas';

  useEffect(() => {
    if (!characterId) return;
    void characterActions.open(characterId);
  }, [characterId]);

  // URL 是模式的来源：`?mode=partition` 时进入划分态；工具行切换后自己会写回 URL。
  useEffect(() => {
    if (!characterId) return;
    if (useWorkspaceModeStore.getState().mode === urlMode) return;
    void workspaceModeActions.setMode(urlMode);
  }, [characterId, urlMode]);

  // 离开工作台路由时强制落盘（R6）
  useEffect(
    () => () => {
      void characterActions.forceSave();
    },
    [],
  );

  if (!characterId) return null;

  if (status === 'idle' || status === 'loading') {
    return <div className="qws-loading">正在加载角色…</div>;
  }

  if (status === 'error') {
    return (
      <div className="qws-error-panel" role="alert">
        <div className="qws-error-panel__title">角色读取失败</div>
        <div className="qws-error-panel__message">{loadError ?? '未知错误'}</div>
        {loadErrorPath && <div className="qws-error-panel__path">{loadErrorPath}</div>}
        <div className="qws-error-panel__actions">
          <Button variant="primary" onClick={() => navigate('/')}>
            返回首页
          </Button>
          <Button variant="ghost" onClick={() => void characterActions.open(characterId)}>
            重试
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="qws-workspace" data-mode={mode}>
      <WorkspaceToolbar />
      <div className="qws-workspace__body">
        <div className="qws-workspace__toolstrip">
          {mode === 'canvas' ? <CanvasToolbar /> : <PartitionToolbar />}
        </div>
        {mode === 'partition' && (
          <aside className="qws-workspace__tree" aria-label="类别与容器">
            <CategoryTree />
          </aside>
        )}
        <div className="qws-workspace__canvas">
          <CanvasHost />
        </div>
        <aside className="qws-workspace__inspector" aria-label="检查器">
          {mode === 'partition' ? <PartitionInspector /> : <CanvasInspector />}
        </aside>
      </div>
      <StatusBar />
    </div>
  );
}
