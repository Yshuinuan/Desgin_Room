/**
 * 画布命令层（P1）：所有数据修改都从这里走 `characterActions.commit`。
 *
 * 事件处理器只负责算几何 / 交互，真正落盘与撤销粒度由这里的命令决定：
 * - 一次拖动 / 一次缩放只在松手时调用一次 commit；
 * - 对象引用与容器关联的清理统一在这里做；
 * - 不直接改 store 里的 doc。
 */

import { ALLOWED_IMAGE_EXTENSIONS, MAX_IMAGE_BYTES } from '../../../shared/constants';
import { createId, fileExtension } from '../../../shared/ids';
import type { ImportedImage, ImportTarget } from '../../../shared/ipc';
import type {
  CanvasDoc,
  CanvasElement,
  ImageElement,
  Point,
  TermCardElement,
  TextElement,
} from '../../../shared/types';
import { characterActions, useCharacterStore } from '../../stores/characterStore';
import { importImageBlob, importImageFile, pickAndImportImages } from '../../stores/imageImport';
import { selectionActions, useSelectionStore } from '../../stores/selectionStore';
import { useTermStore, termActions } from '../../stores/termStore';
import { toast } from '../../stores/uiStore';
import { useViewportStore } from '../../stores/viewportStore';
import { useWorkspaceModeStore } from '../../stores/workspaceModeStore';
import { canvasUiActions, useCanvasUiStore } from './canvasUi';
import {
  applyPatches,
  buildArrowLabelResult,
  buildArrowStyleResult,
  buildDeleteResult,
  buildEndpointResult,
  buildLayerResult,
  buildMoveResult,
  buildResizeResult,
  buildTextResult,
  bottomZ,
  COPY_OFFSET,
  DEFAULT_ARROW_COLOR_INDEX,
  DEFAULT_ARROW_STROKE_WIDTH,
  duplicateElements,
  fitImageSize,
  nextZ,
  placeImage,
  withArrowGeometry,
  type ElementPatch,
  type LayerOperation,
  type TextUpdate,
} from './geometry';
import { measureTextBlock } from './textMeasure';

interface ClipboardState {
  characterId: string;
  elements: CanvasElement[];
  pasteCount: number;
}

let internalClipboard: ClipboardState | null = null;
let ensuringTerms = false;

/* ------------------------------------------------------------------ */
/* 当前文档与视口                                                      */
/* ------------------------------------------------------------------ */

function current(): { characterId: string; doc: CanvasDoc } | null {
  const state = useCharacterStore.getState();
  if (!state.characterId || !state.doc || state.status !== 'ready') return null;
  // 划分态元素只读（R5）：所有画布写入命令直接拒绝，避免异步导入等在切模式后落进来。
  if (useWorkspaceModeStore.getState().mode !== 'canvas') return null;
  return { characterId: state.characterId, doc: state.doc };
}

/** 可见区域中心对应的画布坐标。 */
export function viewportCenter(): Point {
  const { hostRect, scale, x, y } = useViewportStore.getState();
  if (hostRect.width <= 0 || hostRect.height <= 0 || scale <= 0) return { x: 0, y: 0 };
  return {
    x: (hostRect.width / 2 - x) / scale,
    y: (hostRect.height / 2 - y) / scale,
  };
}

/** 当前可见区域对应的画布尺寸（用于图片「不超过可见区域 80%」）。 */
export function visibleCanvasSize(): { width: number; height: number } {
  const { hostRect, scale } = useViewportStore.getState();
  if (hostRect.width <= 0 || hostRect.height <= 0 || scale <= 0) {
    return { width: 0, height: 0 };
  }
  return { width: hostRect.width / scale, height: hostRect.height / scale };
}

function commitElements(elements: CanvasElement[]): void {
  characterActions.commit((draft) => {
    draft.elements = elements;
  });
}

function commitElementsAndContainers(
  elements: CanvasElement[],
  containers: CanvasDoc['containers'],
): void {
  characterActions.commit((draft) => {
    draft.elements = elements;
    draft.containers = containers;
  });
}

/* ------------------------------------------------------------------ */
/* 词条数据                                                            */
/* ------------------------------------------------------------------ */

/** 画布挂载时确保词条列表已加载（幂等；词条页也会 load）。 */
export function ensureTermsLoaded(): void {
  const status = useTermStore.getState().status;
  if (status === 'ready' || status === 'loading' || ensuringTerms) return;
  ensuringTerms = true;
  void termActions.load().finally(() => {
    ensuringTerms = false;
  });
}

/* ------------------------------------------------------------------ */
/* 图片导入（R1）                                                      */
/* ------------------------------------------------------------------ */

export function isImageFileName(fileName: string): boolean {
  const extension = fileExtension(fileName);
  return ALLOWED_IMAGE_EXTENSIONS.some((allowed) => allowed === extension);
}

function targetFor(characterId: string): ImportTarget {
  return { kind: 'character', characterId };
}

function addImportedImage(imported: ImportedImage, expectedCharacterId?: string): string | null {
  const state = current();
  if (!state) return null;
  if (expectedCharacterId && state.characterId !== expectedCharacterId) return null;
  const visible = visibleCanvasSize();
  const size = fitImageSize(imported.pixelWidth, imported.pixelHeight, visible.width, visible.height);
  const position = placeImage(state.doc.elements, viewportCenter(), size);
  const element: ImageElement = {
    id: createId(12),
    type: 'image',
    x: Math.round(position.x),
    y: Math.round(position.y),
    width: size.width,
    height: size.height,
    z: nextZ(state.doc.elements),
    fileName: imported.fileName,
    originalName: imported.originalName,
    pixelWidth: imported.pixelWidth,
    pixelHeight: imported.pixelHeight,
    byteSize: imported.byteSize,
  };
  commitElements([...state.doc.elements, element]);
  selectionActions.setElements([element.id]);
  if (imported.oversize || imported.byteSize > MAX_IMAGE_BYTES) {
    toast(`「${imported.originalName}」超过 20MB，会让备份变大`, 'warning', 4000);
  }
  return element.id;
}

/** 工具栏「选图」：系统选择框 → 逐张入库 → 落在视口中心附近。 */
export async function pickCanvasImages(): Promise<void> {
  const state = current();
  if (!state) {
    toast('角色尚未加载完成，暂不能选图', 'warning');
    return;
  }
  const { imported, errors } = await pickAndImportImages(targetFor(state.characterId));
  for (const item of imported) addImportedImage(item, state.characterId);
  if (errors.length > 0) toast(errors.join('；'), 'error', 6000);
}

/** 拖文件到画布：只接受图片扩展名，逐张入库。 */
export async function importCanvasFiles(files: readonly File[]): Promise<void> {
  const state = current();
  if (!state || files.length === 0) return;
  const characterId = state.characterId;
  const target = targetFor(characterId);
  const images = files.filter((file) => isImageFileName(file.name));
  const errors: string[] = [];
  if (images.length < files.length) {
    errors.push(`已忽略 ${files.length - images.length} 个非图片文件`);
  }
  for (const file of images) {
    try {
      const result = await importImageFile(target, file);
      if (result.ok) addImportedImage(result.data, characterId);
      else errors.push(`${file.name}：${result.error.message}`);
    } catch (error) {
      errors.push(`${file.name}：${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (errors.length > 0) toast(errors.join('；'), 'error', 6000);
}

/** 粘贴剪贴板图片：入库后落在视口中心附近。 */
export async function pasteCanvasImage(blob: Blob, originalName: string): Promise<void> {
  const state = current();
  if (!state) return;
  const characterId = state.characterId;
  try {
    const result = await importImageBlob(
      targetFor(characterId),
      blob,
      originalName || '粘贴图片.png',
    );
    if (result.ok) addImportedImage(result.data, characterId);
    else toast(`粘贴图片失败：${result.error.message}`, 'error', 5000);
  } catch (error) {
    toast(`粘贴图片失败：${error instanceof Error ? error.message : String(error)}`, 'error', 5000);
  }
}

/* ------------------------------------------------------------------ */
/* 文本（R2）                                                          */
/* ------------------------------------------------------------------ */

/** 工具栏「加文本」：在视口中心新建并立即进入编辑。 */
export function beginNewTextAtViewportCenter(): void {
  const center = viewportCenter();
  canvasUiActions.beginNewText({ x: center.x - 110, y: center.y - 20 });
}

/** 新建文本提交：空内容不产生元素（避免多余撤销记录）。 */
export function commitNewText(text: string): void {
  const draft = useCanvasUiStore.getState().draftText;
  canvasUiActions.clearDraftText();
  if (!draft) return;
  if (text.trim() === '') return;
  const state = current();
  if (!state) return;
  const measured = measureTextBlock(text, draft.size, draft.bold);
  const element: TextElement = {
    id: draft.id,
    type: 'text',
    x: draft.x,
    y: draft.y,
    width: measured.width,
    height: measured.height,
    z: nextZ(state.doc.elements),
    text,
    size: draft.size,
    bold: draft.bold,
    color: draft.color,
  };
  commitElements([...state.doc.elements, element]);
  selectionActions.setElements([element.id]);
}

/** 编辑已有文本：空内容删除元素（可撤销）；尺寸按新内容重排。 */
export function commitTextEdit(elementId: string, text: string): void {
  canvasUiActions.endEditText();
  const state = current();
  if (!state) return;
  const element = state.doc.elements.find((item) => item.id === elementId);
  if (!element || element.type !== 'text') return;
  if (text.trim() === '') {
    deleteElements([elementId]);
    return;
  }
  const measured = measureTextBlock(text, element.size, element.bold);
  if (
    text === element.text &&
    measured.width === element.width &&
    measured.height === element.height
  ) {
    return;
  }
  const patches: Map<string, ElementPatch> = new Map([
    [elementId, { text, width: measured.width, height: measured.height }],
  ]);
  commitElements(applyPatches(state.doc.elements, patches));
}

/** 检查器改字号 / 粗体 / 颜色：字号与粗体会重排宽高并让绑定箭头跟随。 */
export function setTextStyle(elementId: string, update: TextUpdate): void {
  const state = current();
  if (!state) return;
  const element = state.doc.elements.find((item) => item.id === elementId);
  if (!element || element.type !== 'text') return;
  const size = update.size ?? element.size;
  const bold = update.bold ?? element.bold;
  const remeasure = update.size !== undefined || update.bold !== undefined;
  const measured = remeasure ? measureTextBlock(element.text, size, bold) : null;
  const nextUpdate: TextUpdate = {
    ...update,
    ...(measured ? { width: measured.width, height: measured.height } : {}),
  };
  let nextElements = state.doc.elements as CanvasElement[];
  if (measured) {
    nextElements = applyPatches(
      nextElements,
      new Map<string, ElementPatch>([
        [elementId, { width: measured.width, height: measured.height }],
      ]),
    );
  }
  nextElements = buildTextResult(nextElements, elementId, nextUpdate);
  if (nextElements === state.doc.elements) return;
  commitElements(nextElements);
}

/* ------------------------------------------------------------------ */
/* 箭头（R3）                                                          */
/* ------------------------------------------------------------------ */

/** 画箭头工具松手时调用：端点已吸附到目标元素时记录绑定 id。 */
export function addArrow(
  start: Point,
  end: Point,
  startElementId: string | null,
  endElementId: string | null,
): string | null {
  const state = current();
  if (!state) return null;
  const arrow = withArrowGeometry({
    id: createId(12),
    type: 'arrow',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    z: nextZ(state.doc.elements),
    start,
    end,
    label: '',
    startElementId,
    endElementId,
    strokeWidth: DEFAULT_ARROW_STROKE_WIDTH,
    colorIndex: DEFAULT_ARROW_COLOR_INDEX,
  });
  commitElements([...state.doc.elements, arrow]);
  selectionActions.setElements([arrow.id]);
  // P1b R1：画完自动回选择工具，避免用户点箭头时继续画新箭头。
  canvasUiActions.setTool('select');
  return arrow.id;
}

/** 改箭头粗细；normalize + 一次 commit，可撤销。 */
export function setArrowStrokeWidth(elementId: string, strokeWidth: number): void {
  const state = current();
  if (!state) return;
  const next = buildArrowStyleResult(state.doc.elements, elementId, { strokeWidth });
  if (next === state.doc.elements) return;
  commitElements(next);
}

/** 改箭头颜色索引；normalize + 一次 commit，可撤销。 */
export function setArrowColorIndex(elementId: string, colorIndex: number): void {
  const state = current();
  if (!state) return;
  const next = buildArrowStyleResult(state.doc.elements, elementId, { colorIndex });
  if (next === state.doc.elements) return;
  commitElements(next);
}

export function setArrowLabel(elementId: string, label: string): void {
  canvasUiActions.endEditArrowLabel();
  const state = current();
  if (!state) return;
  const element = state.doc.elements.find((item) => item.id === elementId);
  if (!element || element.type !== 'arrow' || element.label === label) return;
  commitElements(buildArrowLabelResult(state.doc.elements, elementId, label));
}

export function unbindArrowEndpoint(elementId: string, side: 'start' | 'end'): void {
  const state = current();
  if (!state) return;
  const element = state.doc.elements.find((item) => item.id === elementId);
  if (!element || element.type !== 'arrow') return;
  const binding = side === 'start' ? element.startElementId : element.endElementId;
  if (!binding) return;
  const patch: ElementPatch =
    side === 'start' ? { startElementId: null } : { endElementId: null };
  commitElements(applyPatches(state.doc.elements, new Map([[elementId, patch]])));
}

export function applyArrowEndpoint(
  elementId: string,
  side: 'start' | 'end',
  nextPoint: Point,
  snapElementId: string | null,
): void {
  const state = current();
  if (!state) return;
  commitElements(
    buildEndpointResult(state.doc.elements, elementId, side, nextPoint, snapElementId),
  );
}

/* ------------------------------------------------------------------ */
/* 词条卡（R4）                                                        */
/* ------------------------------------------------------------------ */

export function addTermCard(termId: string): string | null {
  const state = current();
  if (!state) return null;
  const size = { width: 200, height: 76 };
  const position = placeImage(state.doc.elements, viewportCenter(), size);
  const element: TermCardElement = {
    id: createId(12),
    type: 'termCard',
    x: Math.round(position.x),
    y: Math.round(position.y),
    width: size.width,
    height: size.height,
    z: bottomZ(state.doc.elements),
    termId,
  };
  commitElements([...state.doc.elements, element]);
  selectionActions.setElements([element.id]);
  canvasUiActions.closeTermPicker();
  return element.id;
}

/* ------------------------------------------------------------------ */
/* 移动 / 缩放 / 层级 / 删除                                           */
/* ------------------------------------------------------------------ */

export function moveElements(elementIds: readonly string[], dx: number, dy: number): void {
  if (elementIds.length === 0 || (dx === 0 && dy === 0)) return;
  const state = current();
  if (!state) return;
  const next = buildMoveResult(state.doc.elements, elementIds, dx, dy);
  if (next === state.doc.elements) return;
  commitElements(next);
}

/** 松手时提交缩放结果；文本只改宽度并按新宽度重排高度（口径见任务书确认）。 */
export function resizeElement(
  elementId: string,
  bounds: { x: number; y: number; width: number; height: number },
): void {
  const state = current();
  if (!state) return;
  const element = state.doc.elements.find((item) => item.id === elementId);
  if (!element || element.type === 'arrow') return;
  if (element.type === 'text') {
    const measured = measureTextBlock(element.text, element.size, element.bold, bounds.width);
    commitElements(
      buildResizeResult(state.doc.elements, elementId, {
        x: bounds.x,
        y: bounds.y,
        width: measured.width,
        height: measured.height,
      }),
    );
    return;
  }
  commitElements(buildResizeResult(state.doc.elements, elementId, bounds));
}

export function layerOperation(operation: LayerOperation): void {
  const state = current();
  if (!state) return;
  const ids = useSelectionStore.getState().elementIds;
  if (ids.length === 0) return;
  const next = buildLayerResult(state.doc.elements, ids, operation);
  if (next === state.doc.elements) return;
  commitElements(next);
}

/** 删除元素：同时清容器关联、解除箭头绑定（数据层规则）。 */
export function deleteElements(elementIds: readonly string[]): void {
  if (elementIds.length === 0) return;
  const state = current();
  if (!state) return;
  const result = buildDeleteResult(state.doc.elements, state.doc.containers, elementIds);
  if (result.elements === state.doc.elements && result.containers === state.doc.containers) return;
  commitElementsAndContainers(result.elements, result.containers);
  const removing = new Set(elementIds);
  const remaining = useSelectionStore.getState().elementIds.filter((id) => !removing.has(id));
  selectionActions.setElements(remaining);
  const ui = useCanvasUiStore.getState();
  if (ui.editingTextId && removing.has(ui.editingTextId)) canvasUiActions.endEditText();
  if (ui.editingArrowId && removing.has(ui.editingArrowId)) canvasUiActions.endEditArrowLabel();
}

export function deleteSelection(): void {
  deleteElements(useSelectionStore.getState().elementIds);
}

/* ------------------------------------------------------------------ */
/* 复制粘贴 / 全选 / 定位                                              */
/* ------------------------------------------------------------------ */

export function copySelection(): boolean {
  const state = current();
  if (!state) return false;
  const ids = new Set(useSelectionStore.getState().elementIds);
  const elements = state.doc.elements.filter((element) => ids.has(element.id));
  if (elements.length === 0) return false;
  internalClipboard = { characterId: state.characterId, elements, pasteCount: 0 };
  return true;
}

/** 粘贴内部复制的元素：副本偏移 16，连续粘贴递进偏移，成为新选择。 */
export function pasteElements(): boolean {
  const clipboard = internalClipboard;
  if (!clipboard) return false;
  const state = current();
  if (!state || state.characterId !== clipboard.characterId) return false;
  clipboard.pasteCount += 1;
  const offset = COPY_OFFSET * clipboard.pasteCount;
  const { elements, copies } = duplicateElements(state.doc.elements, clipboard.elements, offset);
  if (copies.length === 0) return false;
  commitElements(elements);
  selectionActions.setElements(copies.map((element) => element.id));
  return true;
}

export function selectAllElements(): void {
  const state = current();
  if (!state) return;
  selectionActions.setElements(state.doc.elements.map((element) => element.id));
}

export function focusElement(elementId: string): void {
  selectionActions.setElements([elementId]);
}

/** 仅供单测 / 切角色时清理内部剪贴板。 */
export function clearInternalClipboard(): void {
  internalClipboard = null;
}

/* ------------------------------------------------------------------ */
/* 其他                                                                */
/* ------------------------------------------------------------------ */

export function currentSelectionElements(): CanvasElement[] {
  const state = current();
  if (!state) return [];
  const ids = new Set(useSelectionStore.getState().elementIds);
  return state.doc.elements.filter((element) => ids.has(element.id));
}
