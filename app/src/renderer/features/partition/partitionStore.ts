/**
 * 划分模块的本地 UI 状态（P2 独占，不写进 P0 的 shared 契约）：
 * - 当前工具、结构树类别选中、检查器焦点、树的折叠状态；
 * - 全局模板的加载 / 保存（模板不在角色文档里，不进撤销栈）；
 * - 新建类别 / 编辑模板 / 删除类别三个弹层的开关。
 *
 * 容器选中沿用 P0 的 `selectionStore.containerIds`（切换模式时 P0 会清空）。
 */

import { create } from 'zustand';

import type { CategoryKind, ChecklistTemplate } from '../../../shared/types';
import { getQws, unwrap } from '../../stores/api';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { useWorkspaceModeStore } from '../../stores/workspaceModeStore';
import { findTemplate, UNCATEGORIZED_KEY } from './partitionLogic';

export type PartitionTool = 'select' | 'rect' | 'polygon';

/** 检查器当前展示哪一态；选中对象消失时回退。 */
export type InspectorFocus = 'category' | 'container' | 'element' | 'overview';

export type TemplatesStatus = 'idle' | 'loading' | 'ready' | 'error';

export interface PartitionUiState {
  tool: PartitionTool;
  /** 结构树里选中的类别；`UNCATEGORIZED_KEY` 表示高亮「未分类」组。 */
  selectedCategoryId: string | null;
  focus: InspectorFocus;
  collapsedCategoryIds: string[];
  uncategorizedCollapsed: boolean;
  templates: ChecklistTemplate[] | null;
  templatesStatus: TemplatesStatus;
  templatesError: string | null;
  templateDialogOpen: boolean;
  createCategoryOpen: boolean;
  deleteCategoryId: string | null;
}

const initialState: PartitionUiState = {
  tool: 'select',
  selectedCategoryId: null,
  focus: 'overview',
  collapsedCategoryIds: [],
  uncategorizedCollapsed: false,
  templates: null,
  templatesStatus: 'idle',
  templatesError: null,
  templateDialogOpen: false,
  createCategoryOpen: false,
  deleteCategoryId: null,
};

export const usePartitionUiStore = create<PartitionUiState>(() => ({ ...initialState }));

let templatesPromise: Promise<ChecklistTemplate[] | null> | null = null;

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
    usePartitionUiStore.setState({ selectedCategoryId: categoryId, focus: 'category' });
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

  /** 切到画布态：取消未完成绘制、清空容器选择（P0 已做）后的焦点回退。 */
  resetForModeSwitch(): void {
    usePartitionUiStore.setState({ tool: 'select' });
    selectionActions.clearContainers();
    partitionUiActions.fallbackFocus();
  },

  resetForCharacter(): void {
    const { templates } = usePartitionUiStore.getState();
    usePartitionUiStore.setState({
      ...initialState,
      templates,
      templatesStatus: templates ? 'ready' : 'idle',
    });
  },

  openTemplateEditor(): void {
    usePartitionUiStore.setState({ templateDialogOpen: true });
  },

  closeTemplateEditor(): void {
    usePartitionUiStore.setState({ templateDialogOpen: false });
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

  /** 读取全局模板；并发调用复用同一个 Promise。失败时保留内置默认模板兜底。 */
  loadTemplates(force = false): Promise<ChecklistTemplate[] | null> {
    const state = usePartitionUiStore.getState();
    if (!force && state.templatesStatus === 'ready' && state.templates) {
      return Promise.resolve(state.templates);
    }
    if (templatesPromise) return templatesPromise;
    usePartitionUiStore.setState({ templatesStatus: 'loading', templatesError: null });
    templatesPromise = (async () => {
      try {
        const templates = unwrap(await getQws().templates.getAll());
        usePartitionUiStore.setState({
          templates,
          templatesStatus: 'ready',
          templatesError: null,
        });
        return templates;
      } catch (error) {
        usePartitionUiStore.setState({
          templatesStatus: 'error',
          templatesError: errorMessage(error),
        });
        return null;
      } finally {
        templatesPromise = null;
      }
    })();
    return templatesPromise;
  },

  /** 保存两套模板（写回 模板/服装.json、模板/动作.json）；已建类别不受影响。 */
  async saveTemplates(next: ChecklistTemplate[]): Promise<{ ok: boolean; error?: string }> {
    try {
      const saved: ChecklistTemplate[] = [];
      for (const template of next) {
        saved.push(unwrap(await getQws().templates.save(template)));
      }
      usePartitionUiStore.setState({
        templates: saved,
        templatesStatus: 'ready',
        templatesError: null,
      });
      return { ok: true };
    } catch (error) {
      usePartitionUiStore.setState({
        templatesStatus: 'error',
        templatesError: errorMessage(error),
      });
      return { ok: false, error: errorMessage(error) };
    }
  },

  templateFor(kind: CategoryKind): ChecklistTemplate {
    return findTemplate(usePartitionUiStore.getState().templates, kind);
  },
};

/* 离开划分态时取消未完成的绘制工具（R7）；元素选择保留。 */
useWorkspaceModeStore.subscribe((state, previous) => {
  if (previous.mode === 'partition' && state.mode !== 'partition') {
    partitionUiActions.resetForModeSwitch();
  }
});
