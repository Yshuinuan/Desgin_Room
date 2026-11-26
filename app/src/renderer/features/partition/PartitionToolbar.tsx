/**
 * 划分态左侧工具条（P2）：选择 / 矩形 / 多边形 / 关联到当前容器 / 补挂。
 * 不重复提供撤销、重做（P0 顶栏已有）；工具激活态与禁用态必须清晰（R13）。
 */

import type { ReactNode } from 'react';
import { Link2, MousePointer2, PenTool, RefreshCw, Square } from 'lucide-react';

import { useCharacterDoc } from '../../stores/characterStore';
import { useSelectionStore } from '../../stores/selectionStore';
import {
  associateSelectionToCurrentContainer,
  refillCurrentContainer,
} from './partitionCommands';
import { partitionUiActions, usePartitionUiStore } from './partitionStore';
import './partition.css';

interface ToolButtonProps {
  label: string;
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick(): void;
  children: ReactNode;
}

function ToolButton({ label, title, active = false, disabled = false, onClick, children }: ToolButtonProps) {
  return (
    <button
      type="button"
      className={`qws-partition-tool${active ? ' is-active' : ''}`}
      aria-pressed={active || undefined}
      disabled={disabled}
      title={title}
      onClick={onClick}
    >
      <span className="qws-partition-tool__icon" aria-hidden="true">
        {children}
      </span>
      <span className="qws-partition-tool__label">{label}</span>
    </button>
  );
}

export function PartitionToolbar() {
  const doc = useCharacterDoc();
  const tool = usePartitionUiStore((state) => state.tool);
  const containerIds = useSelectionStore((state) => state.containerIds);
  const elementIds = useSelectionStore((state) => state.elementIds);
  const primaryId = containerIds.length > 0 ? containerIds[containerIds.length - 1] : null;
  const currentContainer = primaryId
    ? doc?.containers.find((container) => container.id === primaryId) ?? null
    : null;

  const hint = currentContainer
    ? `当前容器：${currentContainer.title}`
    : '先从结构树选中容器，才能关联 / 补挂';
  const elementHint = elementIds.length > 0 ? `已选 ${elementIds.length} 个元素` : '未选元素';

  return (
    <div className="qws-partition-tools" role="toolbar" aria-label="划分工具">
      <ToolButton
        label="选择"
        title="选择与调整容器（Esc 取消当前工具）"
        active={tool === 'select'}
        onClick={() => partitionUiActions.setTool('select')}
      >
        <MousePointer2 size={18} />
      </ToolButton>

      <div className="qws-partition-tools__divider" />

      <ToolButton
        label="矩形"
        title="拖框创建矩形容器（Esc 取消）"
        active={tool === 'rect'}
        onClick={() => partitionUiActions.toggleTool('rect')}
      >
        <Square size={18} />
      </ToolButton>
      <ToolButton
        label="多边形"
        title="逐点点击创建多边形；双击或 Enter 闭合，Esc 取消"
        active={tool === 'polygon'}
        onClick={() => partitionUiActions.toggleTool('polygon')}
      >
        <PenTool size={18} />
      </ToolButton>

      <div className="qws-partition-tools__divider" />

      <ToolButton
        label="关联"
        title={
          !currentContainer
            ? '先选中一个容器'
            : elementIds.length === 0
              ? '先在画布上选中元素'
              : `把已选 ${elementIds.length} 个元素关联到当前容器`
        }
        disabled={!currentContainer || elementIds.length === 0}
        onClick={associateSelectionToCurrentContainer}
      >
        <Link2 size={18} />
      </ToolButton>
      <ToolButton
        label="补挂"
        title={currentContainer ? '把落在容器内、还没关联的元素补进来（只增加）' : '先选中一个容器'}
        disabled={!currentContainer}
        onClick={refillCurrentContainer}
      >
        <RefreshCw size={18} />
      </ToolButton>

      <div className="qws-partition-tools__spacer" />

      <div className="qws-partition-tools__status">
        <span className="qws-partition-tools__status-line">{hint}</span>
        <span className="qws-partition-tools__status-line">{elementHint}</span>
        {(tool === 'rect' || tool === 'polygon') && (
          <span className="qws-partition-tools__status-line is-accent">
            {tool === 'rect' ? '拖框创建中' : '逐点绘制中'}
          </span>
        )}
      </div>
    </div>
  );
}
