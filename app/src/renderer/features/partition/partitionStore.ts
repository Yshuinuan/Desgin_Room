/**
 * 划分模块的本地 UI 状态（P2c 独占，不写进 P0 的 shared 契约）：
 * - 当前工具、结构树类别选中、检查器焦点、树的折叠状态；
 * - 品类配置的加载（`window.qws.kinds`，用于类别 kindId / 预设清单 / strict-loose）；
 * - 新建类别 / 删除类别两个弹层的开关。
 *
 * 容器选中沿用 P0 的 `selectionStore.containerIds`（切换模式时 P0 会清空）。
 */

import { create } from 'zustand';

import { requireKindsApi } from '../../../shared/ipc';
import type { KindConfig } from '../../../shared/types';
import { getQws, unwrap } from '../../stores/api';
import { useCharacterMeta } from '../../stores/characterStore';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { useWorkspaceModeStore } from '../../stores/workspaceModeStore';
import { resolveKindConfig, UNCATEGORIZED_KEY } from './partitionLogic';

export type PartitionTool = 'select' | 'rect' | 'polygon';

/** 检查器当前展示哪一态；选中对象消失时回退。 */
export type InspectorFocus = 'category' | 'container' | 'element' | 'overview';

export type KindsStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PartitionUiState {
  tool: PartitionTool;
  /** 结构树里选中的类别；`UNCATEGORIZED_KEY` 表示高亮「未分类」组。 */
  selectedCategoryId: string | null;
  focus: InspectorFocus;
  collapsedCategoryIds: string[];
  collapsedContainerIds: string[];
  uncategorizedCollapsed: boolean;
  /** 新建容器时作为父容器的顶层容器；null = 顶层。 */
  childParentId: string | null;
  kinds: KindConfig[] | null;
  kindsStatus: KindsStatus;
  kindsError: string | null;
  createCategoryOpen: boolean;
  deleteCategoryId: string | null;
}

const initialState: PartitionUiState = {
  tool: 'select',
  selectedCategoryId: null,
  focus: 'overview',
  collapsedCategoryIds: [],
  collapsedContainerIds: [],
  uncategorizedCollapsed: false,
  childParentId: null,
  kinds: null,
  kindsStatus: 'idle',
  kindsError: null,
  createCategoryOpen: false,
  deleteCategoryId: null,
};

export const usePartitionUiStore = create<PartitionUiState>(() => ({ ...initialState }));

let kindsPromise: Promise<KindConfig[] | null> | null = null;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const partitionUiActions = {
  setTool(tool: PartitionTool): void {
    usePartitionUiStore.setState({ tool });
  },

  toggleTool(tool: PartitionTool): void {
    usePartitionUiStore.setState((state) => ({ tool: state.tool === tool ? 'select' : tool }));
  },

  setFocus(focus: InspectorFocus): void {
    usePartitionUiStore.setState({ focus });
  },

  /** 选中对象消失 / 模式切换后按现有选择回退焦点。 */
  fallbackFocus(): void {
    const selection = useSelectionStore.getState();
    const { selectedCategoryId } = usePartitionUiStore.getState();
    let focus: InspectorFocus = 'overview';
    if (selection.elementIds.length > 0) focus = 'element';
    else if (selection.containerIds.length > 0) focus = 'container';
    else if (selectedCategoryId) focus = 'category';
    usePartitionUiStore.setState({ focus });
  },

  /** 树里点类别：清掉容器与元素选择，检查器切类别。 */
  selectCategory(categoryId: string): void {
    selectionActions.clearContainers();
    selectionActions.clearElements();
    usePartitionUiStore.setState({
      selectedCategoryId: categoryId,
      focus: 'category',
      childParentId: null,
    });
  },

  /** 选中容器：保留元素选择，便于「元素先选 → 关联到当前容器」。 */
  selectContainer(containerId: string, categoryContext?: string | null): void {
    selectionActions.setContainers([containerId]);
    usePartitionUiStore.setState((state) => ({
      selectedCategoryId:
        categoryContext === undefined ? state.selectedCategoryId : categoryContext ?? UNCATEGORIZED_KEY,
      focus: 'container',
      uncategorizedCollapsed:
        categoryContext === null ? false : state.uncategorizedCollapsed,
    }));
  },

  expandUncategorized(): void {
    usePartitionUiStore.setState({ uncategorizedCollapsed: false });
  },

  selectUncategorizedGroup(): void {
    usePartitionUiStore.setState({ selectedCategoryId: UNCATEGORIZED_KEY, focus: 'category' });
  },

  setSelectedCategoryId(categoryId: string | null): void {
    usePartitionUiStore.setState({ selectedCategoryId: categoryId });
  },

  clearTreeSelection(): void {
    usePartitionUiStore.setState({ selectedCategoryId: null });
  },

  toggleCategoryCollapsed(categoryId: string): void {
    usePartitionUiStore.setState((state) => ({
      collapsedCategoryIds: state.collapsedCategoryIds.includes(categoryId)
        ? state.collapsedCategoryIds.filter((id) => id !== categoryId)
        : [...state.collapsedCategoryIds, categoryId],
    }));
  },

  expandCategory(categoryId: string): void {
    usePartitionUiStore.setState((state) =>
      state.collapsedCategoryIds.includes(categoryId)
        ? { collapsedCategoryIds: state.collapsedCategoryIds.filter((id) => id !== categoryId) }
        : {},
    );
  },

  collapseAllCategories(categoryIds: readonly string[]): void {
    usePartitionUiStore.setState({ collapsedCategoryIds: [...new Set(categoryIds)] });
  },

  expandAllCategories(): void {
    usePartitionUiStore.setState({ collapsedCategoryIds: [] });
  },

  toggleUncategorizedCollapsed(): void {
    usePartitionUiStore.setState((state) => ({ uncategorizedCollapsed: !state.uncategorizedCollapsed }));
  },

  toggleContainerCollapsed(containerId: string): void {
    usePartitionUiStore.setState((state) => ({
      collapsedContainerIds: state.collapsedContainerIds.includes(containerId)
        ? state.collapsedContainerIds.filter((id) => id !== containerId)
        : [...state.collapsedContainerIds, containerId],
    }));
  },

  expandContainer(containerId: string): void {
    usePartitionUiStore.setState((state) =>
      state.collapsedContainerIds.includes(containerId)
        ? { collapsedContainerIds: state.collapsedContainerIds.filter((id) => id !== containerId) }
        : {},
    );
  },

  setChildParent(parentId: string | null): void {
    usePartitionUiStore.setState({ childParentId: parentId });
  },

  clearChildParent(): void {
    usePartitionUiStore.setState({ childParentId: null });
  },

  /** 切到画布态：取消未完成绘制与子容器模式、清空容器选择后的焦点回退。 */
  resetForModeSwitch(): void {
    usePartitionUiStore.setState({ tool: 'select', childParentId: null });
    selectionActions.clearContainers();
    partitionUiActions.fallbackFocus();
  },

  resetForCharacter(): void {
    const { kinds, kindsStatus, kindsError } = usePartitionUiStore.getState();
    usePartitionUiStore.setState({
      ...initialState,
      kinds,
      kindsStatus,
      kindsError,
    });
  },

  openCreateCategory(): void {
    usePartitionUiStore.setState({ createCategoryOpen: true });
  },

  closeCreateCategory(): void {
    usePartitionUiStore.setState({ createCategoryOpen: false });
  },

  requestDeleteCategory(categoryId: string): void {
    usePartitionUiStore.setState({ deleteCategoryId: categoryId });
  },

  closeDeleteCategory(): void {
    usePartitionUiStore.setState({ deleteCategoryId: null });
  },

  /**
   * 读取品类配置（类别 kindId / 预设清单 / strict-loose）。
   * 并发调用复用同一个 Promise；切换回工作台时用 force 拿 P4c 设置页改过的最新值。
   */
  loadKinds(force = false): Promise<KindConfig[] | null> {
    const state = usePartitionUiStore.getState();
    if (!force && state.kindsStatus === 'ready' && state.kinds) {
      return Promise.resolve(state.kinds);
    }
    if (kindsPromise) return kindsPromise;
    usePartitionUiStore.setState({ kindsStatus: 'loading', kindsError: null });
    kindsPromise = (async () => {
      try {
        const kinds = unwrap(await requireKindsApi(getQws()).list());
        usePartitionUiStore.setState({
          kinds,
          kindsStatus: 'ready',
          kindsError: null,
        });
        return kinds;
      } catch (error) {
        usePartitionUiStore.setState({
          kindsStatus: 'error',
          kindsError: errorMessage(error),
        });
        return null;
      } finally {
        kindsPromise = null;
      }
    })();
    return kindsPromise;
  },
};

/* 当前收藏品的品类配置；kinds 未加载时对内置品类可同步兜底，自定义品类返回 null。 */
export interface CurrentKind {
  kindId: string;
  kind: KindConfig | null;
  loading: boolean;
  error: string | null;
}

export function useCurrentKind(): CurrentKind {
  const meta = useCharacterMeta();
  const kinds = usePartitionUiStore((state) => state.kinds);
  const status = usePartitionUiStore((state) => state.kindsStatus);
  const error = usePartitionUiStore((state) => state.kindsError);
  const kindId = meta?.kindId?.trim() || 'character';
  return {
    kindId,
    kind: resolveKindConfig(kinds, kindId),
    loading: status === 'loading' || (status === 'idle' && kinds === null),
    error,
  };
}

/* 离开划分态时取消未完成的绘制工具（R7）；元素选择保留。 */
useWorkspaceModeStore.subscribe((state, previous) => {
  if (previous.mode === 'partition' && state.mode !== 'partition') {
    partitionUiActions.resetForModeSwitch();
  }
});
