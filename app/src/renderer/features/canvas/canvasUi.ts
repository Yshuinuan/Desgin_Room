/**
 * 画布内部 UI 状态（P1 独占，不写进 P0 store）：
 * 当前工具、词条选择弹窗、原尺寸查看层、正在编辑的文本 / 箭头、新建文本草稿。
 */

import { create } from 'zustand';

import { createId } from '../../../shared/ids';
import type { Point, TextColor, TextSize } from '../../../shared/types';

export type CanvasTool = 'select' | 'arrow';

export interface DraftText {
  id: string;
  x: number;
  y: number;
  text: string;
  size: TextSize;
  bold: boolean;
  color: TextColor;
  width: number;
  height: number;
}

export interface CanvasUiState {
  tool: CanvasTool;
  termPickerOpen: boolean;
  lightboxImageId: string | null;
  /** 新建文本的草稿：提交前不写进文档，避免「新建 → 空 → 删除」产生两条撤销记录。 */
  draftText: DraftText | null;
  editingTextId: string | null;
  editingArrowId: string | null;
}

const initialState: CanvasUiState = {
  tool: 'select',
  termPickerOpen: false,
  lightboxImageId: null,
  draftText: null,
  editingTextId: null,
  editingArrowId: null,
};

export const useCanvasUiStore = create<CanvasUiState>(() => ({ ...initialState }));

export const canvasUiActions = {
  setTool(tool: CanvasTool): void {
    useCanvasUiStore.setState({ tool });
  },

  toggleTool(tool: CanvasTool): void {
    useCanvasUiStore.setState((state) => ({ tool: state.tool === tool ? 'select' : tool }));
  },

  openTermPicker(): void {
    useCanvasUiStore.setState({ termPickerOpen: true });
  },

  closeTermPicker(): void {
    useCanvasUiStore.setState({ termPickerOpen: false });
  },

  openLightbox(elementId: string): void {
    useCanvasUiStore.setState({ lightboxImageId: elementId });
  },

  closeLightbox(): void {
    useCanvasUiStore.setState({ lightboxImageId: null });
  },

  /** 新建文本：草稿先不落盘，提交时才 commit。 */
  beginNewText(position: Point): void {
    useCanvasUiStore.setState({
      draftText: {
        id: createId(12),
        x: Math.round(position.x),
        y: Math.round(position.y),
        text: '',
        size: 'body',
        bold: false,
        color: 'default',
        width: 220,
        height: 28,
      },
      editingTextId: null,
      editingArrowId: null,
      tool: 'select',
    });
  },

  updateDraftText(text: string): void {
    useCanvasUiStore.setState((state) =>
      state.draftText ? { draftText: { ...state.draftText, text } } : {},
    );
  },

  updateDraftStyle(patch: Partial<Pick<DraftText, 'size' | 'bold' | 'color'>>): void {
    useCanvasUiStore.setState((state) =>
      state.draftText ? { draftText: { ...state.draftText, ...patch } } : {},
    );
  },

  clearDraftText(): void {
    useCanvasUiStore.setState({ draftText: null });
  },

  beginEditText(elementId: string): void {
    useCanvasUiStore.setState({
      editingTextId: elementId,
      draftText: null,
      editingArrowId: null,
      tool: 'select',
    });
  },

  endEditText(): void {
    useCanvasUiStore.setState({ editingTextId: null });
  },

  beginEditArrowLabel(elementId: string): void {
    useCanvasUiStore.setState({
      editingArrowId: elementId,
      editingTextId: null,
      draftText: null,
      tool: 'select',
    });
  },

  endEditArrowLabel(): void {
    useCanvasUiStore.setState({ editingArrowId: null });
  },

  cancelDrawing(): void {
    useCanvasUiStore.setState((state) => ({
      tool: state.tool === 'arrow' ? 'select' : state.tool,
    }));
  },

  /** 切到划分态：取消未完成绘制、关闭弹层与编辑。 */
  resetForPartitionMode(): void {
    useCanvasUiStore.setState({
      tool: 'select',
      termPickerOpen: false,
      lightboxImageId: null,
      draftText: null,
      editingTextId: null,
      editingArrowId: null,
    });
  },

  /** 切换角色：回到初始状态，避免草稿 / 弹层串到另一个角色。 */
  resetForCharacter(): void {
    useCanvasUiStore.setState({ ...initialState });
  },
};
