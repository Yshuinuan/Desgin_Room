/**
 * 划分态左结构树（P2c）：按品类 categoryPresets 动态分组（character 服装套/动作条目，
 * 其他品类通常一组）+ 未分类组；类别与容器的选中、右键、预设组内拖拽与跨组移动（R2/R16/R17）。
 *
 * - 类别顺序 = 全局章序，但拖拽只允许在同一预设组内（R16）；
 * - 容器可拖到别的类别或未分类，落点标题查重失败时命令层拒绝并提示；
 * - `?category` / `?container` 与 URL 中途变化都会选中、展开、滚动到可见，不写数据。
 */

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactElement,
} from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  EyeOff,
  Plus,
} from 'lucide-react';

import { CONTAINER_COLORS } from '../../../shared/constants';
import { categoryKindId } from '../../../shared/kinds';
import type { Container } from '../../../shared/types';
import { useCharacterDoc, useCharacterStore } from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { openContextMenu, toast, type ContextMenuEntry } from '../../stores/uiStore';
import { IconButton, Input, isImeEnter } from '../../ui';
import {
  moveCategory,
  moveContainer,
  refillCurrentContainer,
  renameCategory,
  renameContainer,
  toggleCategoryDisabled,
  deleteContainer,
} from './partitionCommands';
import {
  buildPartitionTree,
  containerChildrenOf,
  containerDropRejection,
  containerParentOf,
  effectiveCategoryId,
  UNCATEGORIZED_KEY,
  validateCategoryName,
  validateContainerTitle,
  type CategoryTreeNode,
  type ContainerTreeNode,
  type DropPosition,
} from './partitionLogic';
import { partitionUiActions, useCurrentKind, usePartitionUiStore } from './partitionStore';
import { usePartitionSelectionSync } from './partitionSync';
import { CreateCategoryDialog } from './CreateCategoryDialog';
import { DeleteCategoryDialog } from './DeleteCategoryDialog';
import './partition.css';

type DragItem = { kind: 'category' | 'container'; id: string };

type ContainerDropPosition = 'inside' | 'before' | 'after' | 'end';

type DropTarget =
  | { kind: 'category'; id: string; position: DropPosition }
  | { kind: 'container'; id: string; position: ContainerDropPosition }
  | { kind: 'uncategorized'; position: 'end' };

interface RenameState {
  kind: 'category' | 'container';
  id: string;
  value: string;
  error: string | null;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

function diamondStyle(color: string | null): CSSProperties {
  return { '--qws-tree-color': color ?? 'var(--qws-color-border-strong)' } as CSSProperties;
}

export function CategoryTree() {
  const doc = useCharacterDoc();
  const characterId = useCharacterStore((state) => state.characterId);
  const containerIds = useSelectionStore((state) => state.containerIds);
  const selectedCategoryId = usePartitionUiStore((state) => state.selectedCategoryId);
  const collapsedCategoryIds = usePartitionUiStore((state) => state.collapsedCategoryIds);
  const collapsedContainerIds = usePartitionUiStore((state) => state.collapsedContainerIds);
  const uncategorizedCollapsed = usePartitionUiStore((state) => state.uncategorizedCollapsed);
  const navigate = useNavigate();
  const { kind, loading: kindsLoading, error: kindsError } = useCurrentKind();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const categoryParam = searchParams.get('category');
  const containerParam = searchParams.get('container');
  const [dragItem, setDragItem] = useState<DragItem | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);
  const [renaming, setRenaming] = useState<RenameState | null>(null);
  const dragRef = useRef<DragItem | null>(null);
  const appliedParamRef = useRef('');
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const previousCharacterRef = useRef<string | null>(null);
  const uncategorizedRef = useRef<HTMLDivElement | null>(null);

  usePartitionSelectionSync();

  const tree = useMemo(
    () => (doc ? buildPartitionTree(doc, kind) : null),
    [doc, kind],
  );
  const selectedContainerSet = useMemo(() => new Set(containerIds), [containerIds]);

  /* 品类配置：进入工作台时强制刷新一次，P4c 设置页改完预设返回能拿到最新值。 */
  useEffect(() => {
    void partitionUiActions.loadKinds(true);
  }, []);

  /* 切角色：清空本模块的 UI 选择（P0 已清元素 / 容器选择）。 */
  useEffect(() => {
    if (previousCharacterRef.current === null) {
      previousCharacterRef.current = characterId;
      return;
    }
    if (previousCharacterRef.current !== characterId) {
      previousCharacterRef.current = characterId;
      partitionUiActions.resetForCharacter();
      selectionActions.clearContainers();
    }
  }, [characterId]);

  /* R17：读取 ?category / ?container；URL 中途变化（含同值再次跳转）都重新应用。
     只选中与展开，不写数据。 */
  useEffect(() => {
    if (!doc) return;
    if (!categoryParam && !containerParam) {
      appliedParamRef.current = '';
      return;
    }
    const key = `${location.key}\u0000${categoryParam ?? ''}\u0000${containerParam ?? ''}`;
    if (appliedParamRef.current === key) return;
    appliedParamRef.current = key;

    partitionUiActions.setTool('select');
    if (categoryParam) {
      const category = doc.categories.find((item) => item.id === categoryParam);
      if (category) {
        partitionUiActions.selectCategory(category.id);
        partitionUiActions.expandCategory(category.id);
      }
    }
    if (containerParam) {
      const container = doc.containers.find((item) => item.id === containerParam);
      if (container) {
        const context = effectiveCategoryId(doc, container);
        if (context) partitionUiActions.expandCategory(context);
        const parent = containerParentOf(doc, container);
        if (parent) partitionUiActions.expandContainer(parent.id);
        partitionUiActions.selectContainer(container.id, context);
        partitionUiActions.setFocus('container');
      }
    }
  }, [categoryParam, containerParam, doc, location.key]);

  /* 选中的容器在折叠的类别里：自动展开；并滚动到可见（R17）。 */
  useEffect(() => {
    if (!doc) return;
    for (const id of containerIds) {
      const container = doc.containers.find((item) => item.id === id);
      if (!container) continue;
      const context = effectiveCategoryId(doc, container);
      if (context) partitionUiActions.expandCategory(context);
    }
  }, [containerIds, doc]);

  useEffect(() => {
    const targetId =
      containerIds.length > 0 ? containerIds[containerIds.length - 1] : selectedCategoryId;
    if (!targetId) return;
    const node =
      targetId === UNCATEGORIZED_KEY
        ? uncategorizedRef.current
        : rowRefs.current.get(targetId) ?? null;
    node?.scrollIntoView({ block: 'nearest' });
  }, [containerIds, selectedCategoryId, collapsedContainerIds, uncategorizedCollapsed]);

  const allCategoryIds = useMemo(
    () => (doc ? doc.categories.map((category) => category.id) : []),
    [doc],
  );

  const validateRename = (state: RenameState): string | null => {
    if (!doc) return '角色尚未加载完成';
    if (state.kind === 'category') {
      const result = validateCategoryName(doc.categories, state.value, state.id);
      return result.ok ? null : result.error;
    }
    const container = doc.containers.find((item) => item.id === state.id);
    if (!container) return '容器不存在';
    const result = validateContainerTitle(
      doc,
      effectiveCategoryId(doc, container),
      state.value,
      state.id,
    );
    return result.ok ? null : result.error;
  };

  const startRename = (kind: 'category' | 'container', id: string, value: string): void => {
    setRenaming({ kind, id, value, error: null });
  };

  const commitRename = (): void => {
    if (!renaming) return;
    const error = validateRename(renaming);
    if (error) {
      setRenaming({ ...renaming, error });
      return;
    }
    const result =
      renaming.kind === 'category'
        ? renameCategory(renaming.id, renaming.value)
        : renameContainer(renaming.id, renaming.value);
    if (!result.ok) {
      setRenaming({ ...renaming, error: result.error });
      return;
    }
    setRenaming(null);
  };

  const cancelRename = (): void => setRenaming(null);

  const clearDrag = (): void => {
    dragRef.current = null;
    setDragItem(null);
    setDropTarget(null);
  };

  const beginDrag = (event: ReactDragEvent<HTMLElement>, item: DragItem): void => {
    if (isTypingTarget(event.target)) {
      event.preventDefault();
      return;
    }
    dragRef.current = item;
    setDragItem(item);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', `${item.kind}:${item.id}`);
  };

  const dropPositionOf = (event: ReactDragEvent<HTMLElement>): 'before' | 'after' => {
    const rect = event.currentTarget.getBoundingClientRect();
    return event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
  };

  const containerDropPositionOf = (event: ReactDragEvent<HTMLElement>): ContainerDropPosition => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientY - rect.top) / Math.max(rect.height, 1);
    if (ratio < 0.3) return 'before';
    if (ratio > 0.7) return 'after';
    return 'inside';
  };

  const draggedContainer = (): Container | null => {
    const dragged = dragRef.current;
    if (!dragged || dragged.kind !== 'container' || !doc) return null;
    return doc.containers.find((container) => container.id === dragged.id) ?? null;
  };

  const handleCategoryDragOver = (
    event: ReactDragEvent<HTMLElement>,
    node: CategoryTreeNode,
    allowCategoryDrag = true,
  ): void => {
    const dragged = dragRef.current;
    if (!dragged) return;
    if (dragged.kind === 'category') {
      if (!allowCategoryDrag) {
        setDropTarget(null);
        return;
      }
      const draggedCategory = doc?.categories.find((category) => category.id === dragged.id);
      if (!draggedCategory || categoryKindId(draggedCategory) !== categoryKindId(node.category)) return;
      if (dragged.id === node.category.id) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      setDropTarget({ kind: 'category', id: node.category.id, position: dropPositionOf(event) });
      return;
    }
    // 容器拖到类别行/空白：作为该类别顶层容器末尾；跨类别由命令层拒绝并提示。
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget({ kind: 'category', id: node.category.id, position: 'end' });
  };

  const handleContainerDragOver = (
    event: ReactDragEvent<HTMLElement>,
    node: ContainerTreeNode,
  ): void => {
    const dragged = draggedContainer();
    if (!dragged) return;
    event.stopPropagation();
    if (dragged.id === node.container.id) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget({
      kind: 'container',
      id: node.container.id,
      position: containerDropPositionOf(event),
    });
  };

  const handleUncategorizedDragOver = (event: ReactDragEvent<HTMLElement>): void => {
    const dragged = draggedContainer();
    if (!dragged) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget({ kind: 'uncategorized', position: 'end' });
  };

  const handleDrop = (event: ReactDragEvent<HTMLElement>): void => {
    const dragged = dragRef.current;
    const target = dropTarget;
    if (!dragged || !target || !doc) {
      clearDrag();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    clearDrag();

    if (dragged.kind === 'category') {
      if (target.kind !== 'category') return;
      if (target.id === dragged.id || target.position === 'end' || target.position === 'inside') return;
      void moveCategory(dragged.id, target.id, target.position);
      return;
    }

    if (target.kind === 'category') {
      if (!doc.categories.some((category) => category.id === target.id)) return;
      partitionUiActions.expandCategory(target.id);
      void moveContainer(dragged.id, target.id, null, 'end');
      return;
    }
    if (target.kind === 'container') {
      if (target.id === dragged.id) return;
      const targetContainer = doc.containers.find((item) => item.id === target.id);
      if (!targetContainer) return;
      void moveContainer(
        dragged.id,
        effectiveCategoryId(doc, targetContainer),
        target.id,
        target.position,
      );
      return;
    }
    void moveContainer(dragged.id, null, null, 'end');
  };

  const dropRejectionForContainer = (node: ContainerTreeNode): string | null => {
    if (!doc || dropTarget?.kind !== 'container' || dropTarget.id !== node.container.id) return null;
    const dragged = draggedContainer();
    if (!dragged) return null;
    return containerDropRejection(
      doc,
      dragged.id,
      effectiveCategoryId(doc, node.container),
      node.container.id,
      dropTarget.position,
    );
  };

  const dropRejectionForCategory = (categoryId: string): string | null => {
    if (!doc || dragItem?.kind !== 'container' || dropTarget?.kind !== 'category') return null;
    if (dropTarget.id !== categoryId) return null;
    return containerDropRejection(doc, dragItem.id, categoryId, null, 'end');
  };

  const dropRejectionForUncategorized = (): string | null => {
    if (!doc || dragItem?.kind !== 'container' || dropTarget?.kind !== 'uncategorized') return null;
    return containerDropRejection(doc, dragItem.id, null, null, 'end');
  };

  const categoryMenu = (event: ReactMouseEvent<HTMLElement>, node: CategoryTreeNode): void => {
    event.preventDefault();
    event.stopPropagation();
    const { category } = node;
    const items: ContextMenuEntry[] = [
      {
        id: 'select-category',
        label: '选中此类别',
        onSelect: () => partitionUiActions.selectCategory(category.id),
      },
      {
        id: 'rename-category',
        label: '重命名',
        onSelect: () => startRename('category', category.id, category.name),
      },
      {
        id: 'toggle-category',
        label: category.disabled ? '启用此类别' : '停用此类别',
        onSelect: () => toggleCategoryDisabled(category.id),
      },
      {
        id: 'edit-kind-presets',
        label: '编辑品类预设（设置）',
        onSelect: () => navigate('/settings'),
      },
      { id: 'separator', separator: true },
      {
        id: 'delete-category',
        label: '删除类别',
        danger: true,
        onSelect: () => partitionUiActions.requestDeleteCategory(category.id),
      },
    ];
    openContextMenu(event.clientX, event.clientY, items);
  };

  const containerMenu = (event: ReactMouseEvent<HTMLElement>, container: Container): void => {
    event.preventDefault();
    event.stopPropagation();
    const context = doc ? effectiveCategoryId(doc, container) : null;
    const child = doc ? containerParentOf(doc, container) !== null : false;
    const children = doc ? containerChildrenOf(doc, container.id).length : 0;
    const select = (): void => partitionUiActions.selectContainer(container.id, context);
    const items: ContextMenuEntry[] = [
      { id: 'select-container', label: '选中此容器', onSelect: select },
      {
        id: 'rename-container',
        label: '重命名',
        onSelect: () => startRename('container', container.id, container.title),
      },
      {
        id: 'refill-container',
        label: '补挂元素',
        onSelect: () => {
          select();
          refillCurrentContainer();
        },
      },
    ];
    if (child) {
      items.push({
        id: 'promote-container',
        label: '提为顶层容器',
        onSelect: () => {
          if (doc) {
            void moveContainer(container.id, effectiveCategoryId(doc, container), null, 'end');
          }
        },
      });
    }
    items.push(
      { id: 'separator', separator: true },
      {
        id: 'delete-container',
        label: children > 0 ? `删除容器（含 ${children} 个子容器）` : '删除容器',
        danger: true,
        onSelect: () => {
          select();
          void deleteContainer(container.id);
        },
      },
    );
    openContextMenu(event.clientX, event.clientY, items);
  };

  const renderRenameInput = (state: RenameState): ReactElement => (
    <span className="qws-tree__rename" onPointerDown={(event) => event.stopPropagation()}>
      <Input
        className="qws-tree__rename-input"
        value={state.value}
        autoFocus
        aria-label="重命名"
        onChange={(event) => {
          const value = event.target.value;
          setRenaming({ ...state, value, error: validateRename({ ...state, value }) });
        }}
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (isImeEnter(event)) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            commitRename();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            cancelRename();
          }
        }}
        onBlur={() => {
          const error = validateRename(state);
          if (error) {
            toast(`名称未保存：${error}`, 'warning');
            cancelRename();
            return;
          }
          commitRename();
        }}
      />
      {state.error && <span className="qws-tree__rename-error">{state.error}</span>}
    </span>
  );

  const renderContainerNode = (node: ContainerTreeNode): ReactElement => {
    const { container, number } = node;
    const selected = selectedContainerSet.has(container.id);
    const color = CONTAINER_COLORS[container.colorIndex] ?? CONTAINER_COLORS[0];
    const child = containerParentOf(doc!, container) !== null;
    const hasChildren = node.children.length > 0;
    const expanded = !collapsedContainerIds.includes(container.id);
    const isRenaming = renaming?.kind === 'container' && renaming.id === container.id;
    const dropPosition =
      dropTarget?.kind === 'container' && dropTarget.id === container.id
        ? dropTarget.position
        : null;
    const rejection = dropRejectionForContainer(node);
    const isDropBefore = dropPosition === 'before';
    const isDropAfter = dropPosition === 'after';
    const isDropInside = dropPosition === 'inside';

    return (
      <div className="qws-tree__container-block" key={container.id}>
        <div
          ref={(element) => {
            if (element) rowRefs.current.set(container.id, element);
            else rowRefs.current.delete(container.id);
          }}
          role="treeitem"
          aria-selected={selected}
          aria-level={child ? 2 : 1}
          aria-expanded={hasChildren ? expanded : undefined}
          data-container-child={child ? 'true' : undefined}
          className={[
            'qws-tree__container',
            child ? 'qws-tree__container--child' : '',
            selected ? 'is-selected' : '',
            dragItem?.kind === 'container' && dragItem.id === container.id ? 'is-dragging' : '',
            isDropBefore ? 'is-drop-before' : '',
            isDropAfter ? 'is-drop-after' : '',
            isDropInside ? 'is-drop-inside' : '',
            rejection ? 'is-drop-forbidden' : '',
            isRenaming ? 'is-renaming' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          draggable={!isRenaming}
          onClick={() => {
            if (isRenaming) return;
            const context = doc ? effectiveCategoryId(doc, container) : null;
            partitionUiActions.selectContainer(container.id, context);
          }}
          onDoubleClick={(event) => {
            event.stopPropagation();
            startRename('container', container.id, container.title);
          }}
          onContextMenu={(event) => containerMenu(event, container)}
          onDragStart={(event) => beginDrag(event, { kind: 'container', id: container.id })}
          onDragEnd={clearDrag}
          onDragOver={(event) => handleContainerDragOver(event, node)}
          onDrop={handleDrop}
        >
          {hasChildren ? (
            <button
              type="button"
              className="qws-tree__chevron qws-tree__container-chevron"
              aria-label={expanded ? '收起子容器' : '展开子容器'}
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation();
                partitionUiActions.toggleContainerCollapsed(container.id);
              }}
            >
              {expanded ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            </button>
          ) : (
            <span className="qws-tree__container-chevron qws-tree__container-chevron--empty" />
          )}
          <span className="qws-tree__container-number">{number}</span>
          <span className="qws-tree__container-dot" style={diamondStyle(color)} aria-hidden="true" />
          {isRenaming ? (
            renderRenameInput(renaming)
          ) : (
            <span className="qws-tree__container-title">{container.title || '（未命名容器）'}</span>
          )}
          {isDropInside && (
            <span className="qws-tree__drop-hint">{rejection ?? '放入容器'}</span>
          )}
          <span className="qws-tree__container-count" title="直接关联元素数">
            {container.elementIds.length}
          </span>
        </div>
        {hasChildren && expanded && (
          <div className="qws-tree__children">
            {node.children.map(renderContainerNode)}
          </div>
        )}
      </div>
    );
  };

  const renderCategory = (node: CategoryTreeNode): ReactElement => {
    const { category, progress } = node;
    const expanded = !collapsedCategoryIds.includes(category.id);
    const selected = selectedCategoryId === category.id;
    const complete = progress.total > 0 && progress.checked === progress.total;
    const firstColor =
      node.containers.length > 0
        ? CONTAINER_COLORS[node.containers[0].container.colorIndex] ?? CONTAINER_COLORS[0]
        : null;
    const isDropBefore =
      dropTarget?.kind === 'category' &&
      dropTarget.id === category.id &&
      (dropTarget.position === 'before' || dropTarget.position === 'end') &&
      dragItem?.kind === 'category';
    const isDropAfter =
      dropTarget?.kind === 'category' &&
      dropTarget.id === category.id &&
      (dropTarget.position === 'after' || dropTarget.position === 'end') &&
      dragItem?.kind === 'category';
    const isContainerDrop =
      dropTarget?.kind === 'category' && dropTarget.id === category.id && dragItem?.kind === 'container';
    const containerDropRejection = dropRejectionForCategory(category.id);
    const isRenaming = renaming?.kind === 'category' && renaming.id === category.id;

    return (
      <div className="qws-tree__category-block" key={category.id}>
        <div
          ref={(element) => {
            if (element) rowRefs.current.set(category.id, element);
            else rowRefs.current.delete(category.id);
          }}
          role="treeitem"
          aria-selected={selected}
          aria-expanded={expanded}
          className={[
            'qws-tree__category',
            selected ? 'is-selected' : '',
            category.disabled ? 'is-disabled' : '',
            dragItem?.kind === 'category' && dragItem.id === category.id ? 'is-dragging' : '',
            isDropBefore ? 'is-drop-before' : '',
            isDropAfter ? 'is-drop-after' : '',
            isContainerDrop ? 'is-drop-end' : '',
            isContainerDrop && containerDropRejection ? 'is-drop-forbidden' : '',
            isRenaming ? 'is-renaming' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          draggable={!isRenaming}
          onClick={() => {
            if (!isRenaming) partitionUiActions.selectCategory(category.id);
          }}
          onDoubleClick={(event) => {
            event.stopPropagation();
            startRename('category', category.id, category.name);
          }}
          onContextMenu={(event) => categoryMenu(event, node)}
          onDragStart={(event) => beginDrag(event, { kind: 'category', id: category.id })}
          onDragEnd={clearDrag}
          onDragOver={(event) => handleCategoryDragOver(event, node)}
          onDrop={handleDrop}
        >
          <button
            type="button"
            className="qws-tree__chevron"
            aria-label={expanded ? '收起容器' : '展开容器'}
            tabIndex={-1}
            onClick={(event) => {
              event.stopPropagation();
              partitionUiActions.toggleCategoryCollapsed(category.id);
            }}
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <span
            className={`qws-tree__category-dot${complete ? ' is-complete' : ''}`}
            style={diamondStyle(firstColor)}
            aria-hidden="true"
          />
          {isRenaming ? (
            renderRenameInput(renaming)
          ) : (
            <span className="qws-tree__category-name" title={category.name}>
              {category.name}
            </span>
          )}
          {category.disabled && (
            <span className="qws-tree__disabled" title="已停用：不进报告、不计总进度">
              <EyeOff size={12} />
            </span>
          )}
          {isContainerDrop && containerDropRejection && (
            <span className="qws-tree__drop-hint">{containerDropRejection}</span>
          )}
          <span className={`qws-tree__progress${complete ? ' is-complete' : ''}`}>
            {progress.checked}/{progress.total}
          </span>
        </div>
        {expanded && (
          <div
            className="qws-tree__containers"
            onDragOver={(event) => handleCategoryDragOver(event, node, false)}
            onDrop={handleDrop}
          >
            {node.containers.length === 0 ? (
              <div className="qws-tree__empty-row">还没有容器</div>
            ) : (
              node.containers.map(renderContainerNode)
            )}
          </div>
        )}
      </div>
    );
  };

  if (!doc || !tree) {
    return <div className="qws-tree qws-tree--loading">正在加载结构…</div>;
  }

  const uncategorizedOnly = tree.uncategorizedOnlyElementCount;
  const allCollapsed =
    allCategoryIds.length > 0 && allCategoryIds.every((id) => collapsedCategoryIds.includes(id));

  return (
    <div className="qws-tree">
      <div className="qws-tree__header">
        <span className="qws-tree__header-title">结构</span>
        <span className="qws-tree__header-count">
          {tree.categoryCount} 类 · {doc.containers.length} 容器
        </span>
        <IconButton
          label={allCollapsed ? '展开全部类别' : '折叠全部类别'}
          size="sm"
          onClick={() =>
            allCollapsed
              ? partitionUiActions.expandAllCategories()
              : partitionUiActions.collapseAllCategories(allCategoryIds)
          }
        >
          {allCollapsed ? <ChevronsUpDown size={14} /> : <ChevronsDownUp size={14} />}
        </IconButton>
      </div>

      {kindsError && (
        <div className="qws-tree__warning" role="status">
          品类配置读取失败，正在使用缓存或内置兜底：{kindsError}
        </div>
      )}

      <div
        className="qws-tree__body"
        onDragLeave={(event) => {
          if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
          setDropTarget(null);
        }}
      >
        {tree.groups.map((group) => (
          <section className="qws-tree__group" key={group.kindId}>
            <div className="qws-tree__group-title">
              <span>{group.name}</span>
              <span className="qws-tree__group-count">{group.nodes.length}</span>
            </div>
            {group.nodes.length === 0 ? (
              <div className="qws-tree__group-empty">
                {kindsLoading ? '正在读取品类配置…' : `还没有${group.name}类别`}
              </div>
            ) : (
              group.nodes.map(renderCategory)
            )}
          </section>
        ))}
        {tree.groups.length === 0 && (
          <div className="qws-tree__group-empty">
            {kindsLoading ? '正在读取品类配置…' : '还没有类别，先新建一个'}
          </div>
        )}

        {tree.uncategorized.length > 0 && (
          <section className="qws-tree__group qws-tree__group--uncategorized">
            <div
              ref={uncategorizedRef}
              className={[
                'qws-tree__group-title',
                'qws-tree__group-title--button',
                selectedCategoryId === UNCATEGORIZED_KEY ? 'is-selected' : '',
                dropTarget?.kind === 'uncategorized' ? 'is-drop-end' : '',
                dropRejectionForUncategorized() ? 'is-drop-forbidden' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => partitionUiActions.toggleUncategorizedCollapsed()}
              onDragOver={handleUncategorizedDragOver}
              onDrop={handleDrop}
            >
              <button
                type="button"
                className="qws-tree__chevron"
                aria-label={uncategorizedCollapsed ? '展开未分类' : '收起未分类'}
                tabIndex={-1}
                onClick={(event) => {
                  event.stopPropagation();
                  partitionUiActions.toggleUncategorizedCollapsed();
                }}
              >
                {uncategorizedCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
              </button>
              <span>未分类</span>
              <span className="qws-tree__group-count">
                {tree.uncategorizedContainerCount} 个容器
              </span>
              {dropRejectionForUncategorized() && (
                <span className="qws-tree__drop-hint">{dropRejectionForUncategorized()}</span>
              )}
              {uncategorizedOnly > 0 && (
                <span className="qws-tree__group-warn" title="只被未归类容器关联，不算未归档">
                  {uncategorizedOnly} 元素仅在此
                </span>
              )}
            </div>
            {!uncategorizedCollapsed && (
              <div
                className="qws-tree__containers"
                onDragOver={handleUncategorizedDragOver}
                onDrop={handleDrop}
              >
                {tree.uncategorized.map(renderContainerNode)}
              </div>
            )}
          </section>
        )}
      </div>

      <button type="button" className="qws-tree__new" onClick={() => partitionUiActions.openCreateCategory()}>
        <Plus size={14} aria-hidden="true" />
        新建类别
      </button>

      <CreateCategoryDialog />
      <DeleteCategoryDialog />
    </div>
  );
}
