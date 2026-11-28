/**
 * 划分态左侧工具条（P2d）：选择 / 矩形 / 多边形 / 父容器 / 关联 / 补挂。
 * 不重复提供撤销、重做（P0 顶栏已有）；工具激活态与禁用态必须清晰（R13）。
 */

import type { ReactNode, MouseEvent as ReactMouseEvent } from 'react';
import { CornerDownRight, Link2, MousePointer2, PenTool, RefreshCw, Square } from 'lucide-react';

import { useCharacterDoc } from '../../stores/characterStore';
import { useSelectionStore } from '../../stores/selectionStore';
import { openContextMenu, type ContextMenuEntry } from '../../stores/uiStore';
import {
  associateSelectionToCurrentContainer,
  refillCurrentContainer,
} from './partitionCommands';
import {
  containerNumber,
  topLevelContainersOfGroup,
  UNCATEGORIZED_KEY,
} from './partitionLogic';
import { partitionUiActions, usePartitionUiStore } from './partitionStore';
import './partition.css';

interface ToolButtonProps {
  label: string;
  title: string;
  active?: boolean;
  disabled?: boolean;
  onClick(event: ReactMouseEvent<HTMLButtonElement>): void;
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
  const childParentId = usePartitionUiStore((state) => state.childParentId);
  const selectedCategoryId = usePartitionUiStore((state) => state.selectedCategoryId);
  const containerIds = useSelectionStore((state) => state.containerIds);
  const elementIds = useSelectionStore((state) => state.elementIds);
  const primaryId = containerIds.length > 0 ? containerIds[containerIds.length - 1] : null;
  const currentContainer = primaryId
    ? doc?.containers.find((container) => container.id === primaryId) ?? null
    : null;
  const categoryContext =
    selectedCategoryId && selectedCategoryId !== UNCATEGORIZED_KEY &&
    doc?.categories.some((category) => category.id === selectedCategoryId)
      ? selectedCategoryId
      : null;
  const parentChoices = doc ? topLevelContainersOfGroup(doc, categoryContext) : [];
  const childParent = childParentId
    ? doc?.containers.find((container) => container.id === childParentId) ?? null
    : null;

  const hint = currentContainer
    ? `当前容器：${currentContainer.title}`
    : '先从结构树选中容器，才能关联 / 补挂';
  const elementHint = elementIds.length > 0 ? `已选 ${elementIds.length} 个元素` : '未选元素';
  const createHint = childParent
    ? `新建子容器 → 「${childParent.title}」`
    : '新建顶层容器';

  const showParentMenu = (event: ReactMouseEvent<HTMLButtonElement>): void => {
    const rect = event.currentTarget.getBoundingClientRect();
    const items: ContextMenuEntry[] = [
      {
        id: 'child-parent-none',
        label: '顶层容器（无父）',
        shortcut: childParent ? undefined : '当前',
        onSelect: () => partitionUiActions.clearChildParent(),
      },
    ];
    if (parentChoices.length > 0) {
      items.push({ id: 'child-parent-separator', separator: true });
      for (const choice of parentChoices) {
        items.push({
          id: `child-parent-${choice.id}`,
          label: choice.title || '（未命名容器）',
          shortcut: doc ? containerNumber(doc, choice.id) : undefined,
          onSelect: () => partitionUiActions.setChildParent(choice.id),
        });
      }
    } else {
      items.push({
        id: 'child-parent-empty',
        label: '当前组还没有顶层容器',
        disabled: true,
      });
    }
    openContextMenu(rect.left, rect.bottom + 4, items);
  };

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

      <ToolButton
        label="父容器"
        title={
          childParent
            ? `新建的容器会成为「${childParent.title}」的子容器；点击更换/取消`
            : '新建容器的父容器；不选则为顶层容器'
        }
        active={Boolean(childParent)}
        onClick={showParentMenu}
      >
        <CornerDownRight size={18} />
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
        title={
          currentContainer
            ? '把落在容器内、还没关联的元素补进来（只增加；父容器跳过子容器范围）'
            : '先选中一个容器'
        }
        disabled={!currentContainer}
        onClick={refillCurrentContainer}
      >
        <RefreshCw size={18} />
      </ToolButton>

      <div className="qws-partition-tools__spacer" />

      <div className="qws-partition-tools__status">
        <span className="qws-partition-tools__status-line">{hint}</span>
        <span className="qws-partition-tools__status-line">{createHint}</span>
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
